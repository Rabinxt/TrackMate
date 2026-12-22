/**
 * Phase 7: AI on existing trackers (ARCHITECTURE §5.5–5.7).
 * - Assists (explain a task, review questions, weekly review, next steps) are read-only text.
 * - Modifications are typed operations on aliases (T1, M2, new milestones NM1…). The validator
 *   enforces the safety rules: completed work is locked, nothing is deleted (a removal is only a
 *   proposal for a not-started task), dates stay inside the tracker and never go into the past,
 *   and Gemini never does calendar maths: dates are day offsets from today.
 */
import { z } from 'zod';
import { PRIORITIES } from '../constants/enums.js';
import type { ValidationIssue } from '../planning/validate.js';
import { ObjectIdStringSchema } from '../schemas/common.js';

// ---------------------------------------------------------------- assists

export const ASSIST_KINDS = [
  'explain_task',
  'review_questions',
  'weekly_review',
  'next_steps',
] as const;
export type AssistKind = (typeof ASSIST_KINDS)[number];

export const AssistRequestSchema = z
  .object({
    kind: z.enum(ASSIST_KINDS),
    taskId: ObjectIdStringSchema.optional(),
    milestoneId: ObjectIdStringSchema.optional(),
    question: z.string().trim().max(500).optional(),
    /** Notes are sent to the AI only when the user asks for it (ARCHITECTURE §5.5). */
    includeNotes: z.boolean().default(false),
  })
  .strict()
  .refine((r) => r.kind !== 'explain_task' || !!r.taskId, {
    path: ['taskId'],
    message: 'Choose a task to explain',
  })
  .refine((r) => r.kind !== 'review_questions' || !!r.taskId || !!r.milestoneId, {
    path: ['milestoneId'],
    message: 'Choose a task or milestone',
  });
export type AssistRequest = z.infer<typeof AssistRequestSchema>;

/** Model output (shape sent to Gemini) and API response. */
export const AssistOutputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  markdown: z
    .string()
    .trim()
    .min(1)
    .max(6000)
    .describe(
      'The answer in simple markdown: short paragraphs, "-" lists, **bold**. No HTML, no links to unknown sites.',
    ),
  items: z
    .array(z.string().trim().min(1).max(300))
    .max(10)
    .describe('Optional short list (questions, next steps). Empty when not needed.'),
});
export type AssistOutput = z.infer<typeof AssistOutputSchema>;
export const AssistResultSchema = AssistOutputSchema.extend({ kind: z.enum(ASSIST_KINDS) });
export type AssistResult = z.infer<typeof AssistResultSchema>;

// ---------------------------------------------------------------- modifications

export const MODIFY_PRESETS = ['custom', 'simplify', 'harder', 'recover_missed'] as const;
export type ModifyPreset = (typeof MODIFY_PRESETS)[number];

export const ModifyRequestSchema = z
  .object({
    preset: z.enum(MODIFY_PRESETS),
    instruction: z.string().trim().max(1000).optional(),
    /** Limit the change to one milestone's tasks. */
    milestoneId: ObjectIdStringSchema.optional(),
    includeNotes: z.boolean().default(false),
  })
  .strict()
  .refine((r) => r.preset !== 'custom' || (r.instruction?.length ?? 0) >= 3, {
    path: ['instruction'],
    message: 'Describe the change you want',
  });
export type ModifyRequest = z.infer<typeof ModifyRequestSchema>;

export const MODIFY_OPS = [
  'update_task',
  'create_task',
  'update_milestone',
  'create_milestone',
  'propose_remove_task',
] as const;
export type ModifyOp = (typeof MODIFY_OPS)[number];

const alias = z.string().trim().max(8);
export const ModifyOperationSchema = z.object({
  op: z.enum(MODIFY_OPS),
  ref: alias
    .nullable()
    .describe(
      'Target alias: T# for update_task/propose_remove_task, M# for update_milestone, a new NM# for create_milestone, null for create_task.',
    ),
  milestoneRef: alias
    .nullable()
    .describe('M# or NM# the task belongs to (create_task/update_task), else null.'),
  title: z.string().trim().min(1).max(200).nullable(),
  description: z.string().trim().max(1200).nullable(),
  priority: z.enum(PRIORITIES).nullable(),
  estimatedMinutes: z.number().int().min(5).max(480).nullable(),
  dueOffsetDays: z
    .number()
    .int()
    .min(0)
    .max(1000)
    .nullable()
    .describe(
      'New due date as days from today (0 = today). Never negative. null = unchanged / no date.',
    ),
  reason: z.string().trim().min(1).max(300).describe('One sentence: why this change helps.'),
});
export type ModifyOperation = z.infer<typeof ModifyOperationSchema>;

export const ModifyOutputSchema = z.object({
  summary: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('Two sentences: what changes overall and why.'),
  operations: z.array(ModifyOperationSchema).max(40),
});
export type ModifyOutput = z.infer<typeof ModifyOutputSchema>;

/** What the validator knows about the aliases it showed the model. */
export interface ModifyContext {
  tasks: Map<string, { status: string }>;
  milestones: Map<string, { completed: boolean }>;
  /** Allowed due offsets (days from today): the tracker's remaining range. */
  maxOffset: number | null;
}

export function validateModification(out: ModifyOutput, ctx: ModifyContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (code: string, i: number, message: string) =>
    issues.push({ severity: 'error', code, path: `operations[${i}]`, message });
  const warn = (code: string, i: number, message: string) =>
    issues.push({ severity: 'warning', code, path: `operations[${i}]`, message });
  const newMilestones = new Set(
    out.operations.filter((o) => o.op === 'create_milestone' && o.ref).map((o) => o.ref!),
  );
  const seen = new Set<string>();
  out.operations.forEach((o, i) => {
    if (o.ref && o.op !== 'create_task') {
      if (seen.has(o.ref))
        err('DUPLICATE_TARGET', i, `${o.ref} is changed twice; combine the changes.`);
      seen.add(o.ref);
    }
    if (o.dueOffsetDays !== null && ctx.maxOffset !== null && o.dueOffsetDays > ctx.maxOffset)
      err(
        'DUE_OUTSIDE_TRACKER',
        i,
        `dueOffsetDays ${o.dueOffsetDays} is after the tracker's target date (max ${ctx.maxOffset}).`,
      );
    if (o.milestoneRef && !ctx.milestones.has(o.milestoneRef) && !newMilestones.has(o.milestoneRef))
      err('UNKNOWN_MILESTONE', i, `Unknown milestone ${o.milestoneRef}.`);
    if (o.milestoneRef && ctx.milestones.get(o.milestoneRef)?.completed)
      err(
        'MILESTONE_COMPLETED',
        i,
        `${o.milestoneRef} is completed; don't add or move tasks into it.`,
      );
    switch (o.op) {
      case 'update_task':
      case 'propose_remove_task': {
        const t = o.ref ? ctx.tasks.get(o.ref) : undefined;
        if (!t) {
          err('UNKNOWN_TASK', i, `Unknown task ${o.ref ?? '(none)'}. Use a T# from the list.`);
          break;
        }
        if (t.status === 'completed' || t.status === 'skipped')
          err('COMPLETED_LOCKED', i, `${o.ref} is ${t.status}; completed work can't be changed.`);
        if (o.op === 'propose_remove_task') {
          if (t.status !== 'not_started')
            err(
              'REMOVE_ONLY_NOT_STARTED',
              i,
              `${o.ref} has been started; only not-started tasks can be proposed for removal.`,
            );
        } else if (
          o.title === null &&
          o.description === null &&
          o.priority === null &&
          o.estimatedMinutes === null &&
          o.dueOffsetDays === null &&
          o.milestoneRef === null
        ) {
          err('NO_CHANGE', i, `update_task ${o.ref} changes nothing.`);
        }
        break;
      }
      case 'create_task':
        if (!o.title) err('TITLE_REQUIRED', i, 'create_task needs a title.');
        if (o.ref) warn('REF_IGNORED', i, 'create_task ref is ignored.');
        break;
      case 'update_milestone': {
        const m = o.ref ? ctx.milestones.get(o.ref) : undefined;
        if (!m)
          err(
            'UNKNOWN_MILESTONE',
            i,
            `Unknown milestone ${o.ref ?? '(none)'}. Use an M# from the list.`,
          );
        else if (m.completed)
          err('COMPLETED_LOCKED', i, `${o.ref} is completed; it can't be changed.`);
        else if (o.title === null && o.description === null && o.dueOffsetDays === null)
          err('NO_CHANGE', i, `update_milestone ${o.ref} changes nothing.`);
        if (o.priority !== null || o.estimatedMinutes !== null || o.milestoneRef !== null)
          warn(
            'FIELD_IGNORED',
            i,
            'Milestones have no priority, estimate or parent; those fields are ignored.',
          );
        break;
      }
      case 'create_milestone':
        if (!o.ref || !/^NM\d+$/.test(o.ref))
          err('NEW_MILESTONE_REF', i, 'create_milestone needs a new ref like NM1.');
        if (!o.title) err('TITLE_REQUIRED', i, 'create_milestone needs a title.');
        break;
    }
  });
  return issues;
}

// ---------------------------------------------------------------- proposal DTO and apply

const FieldsSchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  priority: z.enum(PRIORITIES).optional(),
  estimatedMinutes: z.number().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  /** Milestone title (for tasks). */
  milestone: z.string().nullable().optional(),
});
export type ChangeFields = z.infer<typeof FieldsSchema>;

export const ModificationOperationDtoSchema = z.object({
  id: z.string(),
  op: z.enum(MODIFY_OPS),
  /** Removal proposals are never pre-selected and are skipped by "select all". */
  removal: z.boolean(),
  target: z
    .object({ kind: z.enum(['task', 'milestone']), id: z.string().nullable(), title: z.string() })
    .nullable(),
  before: FieldsSchema.nullable(),
  after: FieldsSchema,
  reason: z.string(),
  /** Other operation ids this one needs (a task in a new milestone needs that milestone). */
  requires: z.array(z.string()),
});
export type ModificationOperationDto = z.infer<typeof ModificationOperationDtoSchema>;

export const ModificationProposalSchema = z.object({
  id: z.string(),
  trackerId: z.string(),
  status: z.enum(['ready', 'applying', 'applied', 'rejected', 'failed']),
  preset: z.enum(MODIFY_PRESETS),
  instruction: z.string(),
  summary: z.string(),
  operations: z.array(ModificationOperationDtoSchema),
  warnings: z.array(z.string()),
  expiresAt: z.string().nullable(),
});
export type ModificationProposal = z.infer<typeof ModificationProposalSchema>;

export const ApplyModificationSchema = z
  .object({ acceptedOperationIds: z.array(z.string().max(40)).max(60) })
  .strict();

export const ModificationAppliedSchema = z.object({
  applied: z.number(),
  created: z.number(),
  updated: z.number(),
  removed: z.number(),
});
