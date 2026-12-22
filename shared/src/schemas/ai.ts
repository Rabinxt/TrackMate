import { z } from 'zod';
import { AiBriefSchema } from '../ai/schemas.js';
import { NewTrackerDraftSchema } from '../ai/draft.js';
import { CalendarDateSchema } from './common.js';

const instruction = z.string().trim().min(1).max(1000);

export const IntakeRequestSchema = z
  .object({
    prompt: z.string().trim().min(3, 'Describe your goal').max(4000),
    options: z
      .object({
        durationWeeks: z.number().int().min(1).max(104).optional(),
        minutesPerDay: z.number().int().min(5).max(720).optional(),
        studyDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
        startDate: CalendarDateSchema.optional(),
        extraInstructions: z.string().trim().max(1000).optional(),
      })
      .strict()
      .default({}),
    proposalId: z
      .string()
      .regex(/^[a-f\d]{24}$/i)
      .optional(),
    answers: z
      .array(
        z
          .object({ questionId: z.string().max(24), answer: z.string().trim().min(1).max(300) })
          .strict(),
      )
      .max(2)
      .optional(),
  })
  .strict();
export type IntakeRequest = z.infer<typeof IntakeRequestSchema>;

export const OutlineRequestSchema = z.object({ instruction: instruction.optional() }).strict();
export const RegenerateMilestoneSchema = z.object({ instruction: instruction.optional() }).strict();
export const ProposalPatchSchema = z
  .object({ draft: NewTrackerDraftSchema, revision: z.number().int().min(0) })
  .strict();
export const SaveFromProposalSchema = z
  .object({
    proposalId: z.string().regex(/^[a-f\d]{24}$/i),
    revision: z.number().int().min(0),
    draft: NewTrackerDraftSchema,
  })
  .strict();

export const ProposalStatusSchema = z.enum([
  'clarifying',
  'draft',
  'ready',
  'applying',
  'applied',
  'rejected',
  'failed',
]);

export const GENERATION_STEPS = ['outline', 'tasks'] as const;
export const GenerationSchema = z.object({
  state: z.enum(['idle', 'running', 'done', 'failed']),
  step: z.enum(GENERATION_STEPS).nullable(),
  startedAt: z.string().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type Generation = z.infer<typeof GenerationSchema>;

export const ProposalSchema = z.object({
  id: z.string(),
  status: ProposalStatusSchema,
  revision: z.number().int(),
  prompt: z.string(),
  questions: z.array(
    z.object({ id: z.string(), text: z.string(), suggestions: z.array(z.string()) }),
  ),
  brief: AiBriefSchema.nullable(),
  draft: NewTrackerDraftSchema.nullable(),
  /** True while the first batch of tasks still has to be generated. */
  needsTasks: z.boolean(),
  warnings: z.array(z.string()),
  expiresAt: z.string().nullable(),
  appliedTrackerId: z.string().nullable(),
  /** Server-side generation of the outline and first tasks (Phase 6): survives leaving the page. */
  generation: GenerationSchema.default({ state: 'idle', step: null, startedAt: null, error: null }),
});
export type Proposal = z.infer<typeof ProposalSchema>;

/** An in-progress plan for the "Drafts" list. */
export const ProposalSummarySchema = z.object({
  id: z.string(),
  status: ProposalStatusSchema,
  title: z.string().nullable(),
  prompt: z.string(),
  generation: GenerationSchema,
  updatedAt: z.string(),
  expiresAt: z.string().nullable(),
});
export type ProposalSummary = z.infer<typeof ProposalSummarySchema>;

export const AiUsageSummarySchema = z.object({
  windowHours: z.number(),
  /** `resetsAt`: when a slot frees again while at the limit (rolling 24 h); null below it. */
  generations: z.object({
    used: z.number(),
    limit: z.number(),
    resetsAt: z.string().nullable().default(null),
  }),
  requests: z.object({
    used: z.number(),
    limit: z.number(),
    resetsAt: z.string().nullable().default(null),
  }),
  provider: z.enum(['gemini', 'fake', 'none']),
});
export type AiUsageSummary = z.infer<typeof AiUsageSummarySchema>;
