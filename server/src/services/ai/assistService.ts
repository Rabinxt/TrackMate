/**
 * Read-only AI assists on a tracker (ARCHITECTURE §5.7): explain a task, review questions, weekly
 * review, next steps. Writes nothing (apart from the aiUsage row); "Save as note" is the client
 * calling the normal Notes API. Viewers may use it: it only reads what they can already see.
 */
import { Types } from 'mongoose';
import type { AssistRequest, AssistResult } from '@trackmate/shared';
import { Milestone, Task } from '../../models/index.js';
import type { Actor } from '../../types/express.js';
import { AppError } from '../../utils/appError.js';
import { requireTrackerRole } from '../tracker/access.js';
import { buildTrackerContext } from './contextBuilder.js';
import { aiStep, type AiServiceDeps } from './proposalService.js';

export async function runAssist(
  deps: AiServiceDeps,
  actor: Actor,
  trackerId: Types.ObjectId,
  input: AssistRequest,
  now: Date,
): Promise<AssistResult> {
  const { tracker } = await requireTrackerRole(actor, trackerId, 'viewer');
  const taskId = input.taskId ? new Types.ObjectId(input.taskId) : undefined;
  const milestoneId = input.milestoneId ? new Types.ObjectId(input.milestoneId) : undefined;
  if (taskId && !(await Task.exists({ _id: taskId, trackerId, deletedAt: null })))
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown task.', {
      taskId: ['Not a task of this tracker'],
    });
  if (milestoneId && !(await Milestone.exists({ _id: milestoneId, trackerId })))
    throw new AppError('VALIDATION_ERROR', 400, 'Unknown milestone.', {
      milestoneId: ['Not a milestone of this tracker'],
    });
  const ctx = await buildTrackerContext(actor, tracker, now, {
    focusTaskId: taskId,
    focusMilestoneId: input.kind === 'review_questions' ? milestoneId : undefined,
    includeNotes: input.includeNotes,
    weeklyStats: input.kind === 'weekly_review',
  });
  const result = await aiStep(deps, actor, null, 'assist', now, (planner) =>
    planner.assist({ kind: input.kind, context: ctx.text, question: input.question }),
  );
  // Aliases are never shown to the user, even if the model slips one in.
  const h = ctx.humanize;
  return {
    kind: input.kind,
    title: h(result.data.title),
    markdown: h(result.data.markdown),
    items: result.data.items.map(h),
  };
}
