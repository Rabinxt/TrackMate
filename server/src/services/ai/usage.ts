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

export async function assertQuota(
  actor: Actor,
  quotas: AiQuotas,
  kind: 'generation' | 'request',
  now: Date,
) {
  const since = new Date(now.getTime() - WINDOW_MS);
  const requests = await countSince(actor.userId, since);
  if (requests >= quotas.requests) {
    throw new AppError(
      'AI_QUOTA_EXCEEDED',
      429,
      "You've used today's AI requests. Please try again tomorrow, or create the tracker manually.",
    );
  }
  if (
    kind === 'generation' &&
    (await countSince(actor.userId, since, GENERATION_TYPES)) >= quotas.generations
  ) {
    throw new AppError(
      'AI_QUOTA_EXCEEDED',
      429,
      "You've reached today's limit for AI-generated plans. Please try again tomorrow, or create the tracker manually.",
    );
  }
}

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
    },
    requests: { used: await countSince(actor.userId, since), limit: quotas.requests },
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
