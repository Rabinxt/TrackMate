/**
 * Pure editing operations for the generation preview (no React, unit-tested).
 * The draft is validated with the shared validator before autosave and save.
 */
import {
  shiftDraftDates,
  weekOf,
  type DraftMilestone,
  type DraftTask,
  type NewTrackerDraft,
} from '@trackmate/shared';

export type DraftAction =
  | { type: 'replace'; draft: NewTrackerDraft }
  | { type: 'setField'; field: 'title' | 'description' | 'goal'; value: string }
  | { type: 'setStartDate'; date: string }
  | { type: 'setTargetDate'; date: string | null }
  | {
      type: 'updateMilestone';
      ref: string;
      patch: Partial<Pick<DraftMilestone, 'title' | 'dueDate'>>;
    }
  | { type: 'addMilestone'; title: string; dueDate: string | null }
  | { type: 'removeMilestone'; ref: string }
  | {
      type: 'updateTask';
      ref: string;
      patch: Partial<Pick<DraftTask, 'title' | 'dueDate' | 'estimatedMinutes' | 'priority'>>;
    }
  | { type: 'addTask'; milestoneRef: string | null; title: string; dueDate: string | null }
  | { type: 'removeTask'; ref: string };

/** A ref not used anywhere in the draft. */
export function newRef(draft: NewTrackerDraft, prefix: string): string {
  const used = new Set([
    ...draft.sections.map((s) => s.ref),
    ...draft.milestones.map((m) => m.ref),
    ...draft.tasks.map((t) => t.ref),
    ...draft.habits.map((h) => h.ref),
  ]);
  let i = 1;
  while (used.has(`${prefix}${i}`)) i += 1;
  return `${prefix}${i}`;
}

export function draftReducer(draft: NewTrackerDraft, action: DraftAction): NewTrackerDraft {
  switch (action.type) {
    case 'replace':
      return action.draft;
    case 'setField':
      return { ...draft, [action.field]: action.value };
    case 'setStartDate':
      return shiftDraftDates(draft, action.date);
    case 'setTargetDate':
      return { ...draft, targetDate: action.date };
    case 'updateMilestone':
      return {
        ...draft,
        milestones: draft.milestones.map((m) =>
          m.ref === action.ref ? { ...m, ...action.patch } : m,
        ),
      };
    case 'addMilestone':
      return {
        ...draft,
        milestones: [
          ...draft.milestones,
          {
            ref: newRef(draft, 'um'),
            sectionRef: draft.milestones.at(-1)?.sectionRef ?? null,
            title: action.title,
            description: '',
            dueDate: action.dueDate,
            weight: 1,
            completionCriteria: '',
            plannedTopics: [],
          },
        ],
      };
    case 'removeMilestone':
      // Its tasks stay in the plan, without a milestone.
      return {
        ...draft,
        milestones: draft.milestones.filter((m) => m.ref !== action.ref),
        tasks: draft.tasks.map((t) =>
          t.milestoneRef === action.ref ? { ...t, milestoneRef: null } : t,
        ),
      };
    case 'updateTask':
      return {
        ...draft,
        tasks: draft.tasks.map((t) => (t.ref === action.ref ? { ...t, ...action.patch } : t)),
      };
    case 'addTask':
      return {
        ...draft,
        tasks: [
          ...draft.tasks,
          {
            ref: newRef(draft, 'ut'),
            milestoneRef: action.milestoneRef,
            title: action.title,
            description: '',
            dueDate: action.dueDate,
            estimatedMinutes: null,
            priority: 'medium',
            completionCriteria: '',
            dependsOn: [],
            resources: [],
          },
        ],
      };
    case 'removeTask':
      return {
        ...draft,
        tasks: draft.tasks
          .filter((t) => t.ref !== action.ref)
          .map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => d !== action.ref) })),
      };
  }
}

/** Whether a milestone's period overlaps the already-planned window (so its tasks can be regenerated). */
export function canRegenerate(draft: NewTrackerDraft, ref: string): boolean {
  if (!draft.generatedThrough) return false;
  const index = draft.milestones.findIndex((m) => m.ref === ref);
  if (index < 0) return false;
  const prev = draft.milestones[index - 1];
  const startWeek = prev?.dueDate ? weekOf(draft.startDate, prev.dueDate) + 1 : 1;
  return startWeek <= weekOf(draft.startDate, draft.generatedThrough);
}
