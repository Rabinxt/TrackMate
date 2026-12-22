/**
 * Server-side generation of a new tracker's outline and first tasks (Phase 6). The request returns
 * at once; the steps run in the background and record their progress on the proposal, so the user
 * can watch the steps, leave the page and come back to a finished draft. One run per proposal
 * (atomic claim); a run that stops making progress (server restart) is reported as interrupted and
 * can be started again. Each step is the same as the step endpoints (quota, usage, validation).
 */
import type { Types } from 'mongoose';
import type { Logger } from 'pino';
import type { Proposal } from '@trackmate/shared';
import { AiProposal } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import {
  assertEditable,
  GENERATION_STALE_MS,
  generateFirstTasks,
  generateOutline,
  loadOwn,
  needsTasks,
  toProposalDto,
  type AiServiceDeps,
} from './proposalService.js';

const running = new Map<string, Promise<void>>();

/** Resolves when every background run has finished (tests and graceful shutdown). */
export async function generationsSettled(): Promise<void> {
  while (running.size) await Promise.allSettled([...running.values()]);
}

export async function startGeneration(
  deps: AiServiceDeps,
  actor: Actor,
  id: Types.ObjectId,
  clock: () => Date,
  logger: Logger,
): Promise<Proposal> {
  const now = clock();
  const p = await loadOwn(actor, id);
  assertEditable(p);
  if (!p.brief || p.status === 'clarifying')
    throw new AppError('INVALID_STATE', 422, 'Answer the questions first.');
  const firstStep = !p.draft ? 'outline' : needsTasks(p) ? 'tasks' : null;
  if (!firstStep) return toProposalDto(p, now); // already complete

  const claimed = await AiProposal.findOneAndUpdate(
    {
      _id: id,
      userId: actor.userId,
      $or: [
        { 'generation.state': { $ne: 'running' } },
        { 'generation.updatedAt': { $lt: new Date(now.getTime() - GENERATION_STALE_MS) } },
      ],
    },
    {
      $set: {
        generation: {
          state: 'running',
          step: firstStep,
          startedAt: now,
          updatedAt: now,
          error: null,
        },
      },
    },
    { new: true },
  ).lean();
  if (!claimed) return toProposalDto(await loadOwn(actor, id), now); // already running

  const job = run(deps, actor, id, clock, logger).finally(() => running.delete(id.toHexString()));
  running.set(id.toHexString(), job);
  return toProposalDto(await loadOwn(actor, id), now);
}

async function run(
  deps: AiServiceDeps,
  actor: Actor,
  id: Types.ObjectId,
  clock: () => Date,
  logger: Logger,
): Promise<void> {
  const mark = (set: Record<string, unknown>) =>
    AiProposal.updateOne({ _id: id }, { $set: { ...set, 'generation.updatedAt': clock() } });
  try {
    let p = await loadOwn(actor, id);
    if (!p.draft) {
      await mark({ 'generation.step': 'outline' });
      await generateOutline(deps, actor, id, undefined, clock());
      p = await loadOwn(actor, id);
    }
    if (needsTasks(p)) {
      await mark({ 'generation.step': 'tasks' });
      await generateFirstTasks(deps, actor, id, clock());
    }
    await mark({ 'generation.state': 'done', 'generation.step': null });
  } catch (err) {
    const known = err instanceof AppError;
    if (!known) logger.error({ err, proposalId: id.toHexString() }, 'background generation failed');
    await mark({
      'generation.state': 'failed',
      'generation.error': known
        ? { code: err.code, message: err.message }
        : { code: 'INTERNAL', message: 'Something went wrong while planning. Please try again.' },
    }).catch((e: unknown) =>
      logger.error({ err: e, proposalId: id.toHexString() }, 'could not record generation failure'),
    );
  }
}
