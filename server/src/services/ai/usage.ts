/** AI usage records and per-user quotas (ARCHITECTURE §5.8, spec §14). Pricing is never hardcoded. */
import type { Types } from 'mongoose';
import type { AiUsageSummary } from '@trackmate/shared';
import { AiUsage } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import {
  AiBusyError,
  AiCallError,
  AiInvalidOutputError,
  type PipelineResult,
} from '../gemini/pipeline.js';

export interface AiQuotas {
  /** Outline generations (new plans and "improve" revisions) per 24 h. */
  generations: number;
  /** All AI calls per 24 h. */
  requests: number;
}

const WINDOW_MS = 24 * 60 * 60_000;
/** Counted against the daily plan-generation limit: new plans and plan modifications. */
const GENERATION_TYPES = ['outline', 'modify'];

async function countSince(userId: Types.ObjectId, since: Date, types?: string[]) {
  return AiUsage.countDocuments({
    userId,
    createdAt: { $gte: since },
    ...(types ? { requestType: { $in: types } } : {}),
    // Failed provider calls that returned nothing don't count against the user.
    status: { $in: ['success', 'invalid_output'] },
  });
}

/**
 * When the rolling 24-hour window frees a slot again: the moment enough of the oldest counted
 * uses age out for the count to drop below the limit. null when below the limit already.
 */
async function nextSlotAt(
  userId: Types.ObjectId,
  since: Date,
  limit: number,
  types?: string[],
): Promise<Date | null> {
  const rows = await AiUsage.find({
    userId,
    createdAt: { $gte: since },
    ...(types ? { requestType: { $in: types } } : {}),
    status: { $in: ['success', 'invalid_output'] },
  })
    .sort({ createdAt: 1 })
    .select('createdAt')
    .lean();
  if (rows.length < limit) return null;
  const freeing = rows[rows.length - limit]!; // once this one ages out, used = limit - 1
  return new Date(freeing.createdAt.getTime() + WINDOW_MS);
}

/** "3:40 pm on Thu 24 Dec" in the user's timezone. */
export function formatLocal(at: Date, timeZone: string): string {
  const time = new Intl.DateTimeFormat('en-AU', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(at);
  const day = new Intl.DateTimeFormat('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  }).format(at);
  return `${time} on ${day}`;
}

export async function assertQuota(
  actor: Actor,
  quotas: AiQuotas,
  kind: 'generation' | 'request',
  now: Date,
) {
  const since = new Date(now.getTime() - WINDOW_MS);
  const requests = await countSince(actor.userId, since);
  if (requests >= quotas.requests) {
    const at =
      (await nextSlotAt(actor.userId, since, quotas.requests)) ??
      new Date(now.getTime() + WINDOW_MS);
    throw new AppError(
      'AI_QUOTA_EXCEEDED',
      429,
      `You've used all ${quotas.requests} AI requests for the last 24 hours. You can use AI again at ${formatLocal(at, actor.timezone)} (your time). Everything else keeps working.`,
      undefined,
      at,
    );
  }
  if (kind === 'generation') {
    const used = await countSince(actor.userId, since, GENERATION_TYPES);
    if (used >= quotas.generations) {
      const at =
        (await nextSlotAt(actor.userId, since, quotas.generations, GENERATION_TYPES)) ??
        new Date(now.getTime() + WINDOW_MS);
      throw new AppError(
        'AI_QUOTA_EXCEEDED',
        429,
        `You've used all ${quotas.generations} AI plans and plan changes for the last 24 hours. You can create another at ${formatLocal(at, actor.timezone)} (your time). You can still create and edit trackers by hand.`,
        undefined,
        at,
      );
    }
  }
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export async function usageSummary(
  actor: Actor,
  quotas: AiQuotas,
  provider: AiUsageSummary['provider'],
  now: Date,
): Promise<AiUsageSummary> {
  const since = new Date(now.getTime() - WINDOW_MS);
  return {
    windowHours: 24,
    generations: {
      used: await countSince(actor.userId, since, GENERATION_TYPES),
      limit: quotas.generations,
      resetsAt: iso(await nextSlotAt(actor.userId, since, quotas.generations, GENERATION_TYPES)),
    },
    requests: {
      used: await countSince(actor.userId, since),
      limit: quotas.requests,
      resetsAt: iso(await nextSlotAt(actor.userId, since, quotas.requests)),
    },
    provider,
  };
}

interface UsageContext {
  actor: Actor;
  proposalId: Types.ObjectId | null;
  requestType: string;
  model: string;
  promptVersion: string;
}

/** Records one pipeline step (success or failure) with token counts and retry/repair counts. */
export async function recordUsage(
  ctx: UsageContext,
  outcome: PipelineResult<unknown> | unknown,
  now: Date,
): Promise<void> {
  // createdAt comes from the app clock (quota windows use the same clock), not Mongoose's.
  const insert = (doc: Record<string, unknown>) =>
    AiUsage.create([{ ...doc, createdAt: now }], { timestamps: false });
  const base = {
    userId: ctx.actor.userId,
    proposalId: ctx.proposalId,
    requestType: ctx.requestType,
    model: ctx.model,
    promptVersion: ctx.promptVersion,
  };
  if (outcome && typeof outcome === 'object' && 'data' in outcome && 'attempts' in outcome) {
    const r = outcome as PipelineResult<unknown>;
    await insert({
      ...base,
      status: 'success',
      inputTokens: r.usage.inputTokens,
      outputTokens: r.usage.outputTokens,
      thinkingTokens: r.usage.thinkingTokens,
      attempts: r.attempts.length,
      retries: r.retries,
      repairs: r.repairs,
      latencyMs: r.latencyMs,
    });
    return;
  }
  const attempts =
    outcome instanceof AiInvalidOutputError ||
    outcome instanceof AiCallError ||
    outcome instanceof AiBusyError
      ? outcome.attempts
      : [];
  const sum = (k: 'inputTokens' | 'outputTokens' | 'thinkingTokens') =>
    attempts.reduce((s, a) => s + a.usage[k], 0);
  const status =
    outcome instanceof AiInvalidOutputError
      ? 'invalid_output'
      : outcome instanceof AiBusyError
        ? 'busy'
        : outcome instanceof AiCallError && outcome.providerError.kind === 'quota'
          ? 'quota'
          : 'error';
  await insert({
    ...base,
    status,
    errorCode:
      outcome instanceof AiCallError
        ? outcome.providerError.kind
        : outcome instanceof AiBusyError
          ? outcome.reason
          : null,
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
    thinkingTokens: sum('thinkingTokens'),
    attempts: attempts.length,
    retries: attempts.filter((a) => a.kind === 'retry').length,
    repairs: attempts.filter((a) => a.kind === 'repair').length,
    latencyMs: attempts.reduce((s, a) => s + a.latencyMs, 0),
  });
}
