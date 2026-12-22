/**
 * Prompt-to-tracker generation steps (ARCHITECTURE §5.3): intake → outline → first task batch.
 * Each step is one short, validated structured call. Nothing here touches the database.
 */
import {
  firstBatchWeeks,
  IntakeOutputSchema,
  OutlineOutputSchema,
  sessionsPerWeek,
  TaskBatchOutputSchema,
  validateIntake,
  validateOutline,
  validateTaskBatch,
  type AiBrief,
  type IntakeOutput,
  type OutlineOutput,
  type PlanCalendar,
  type TaskBatchOutput,
} from '@trackmate/shared';
import { runStructured, type AiLogger, type PipelineResult, type RetryPolicy } from './pipeline.js';
import type { AiProvider, ThinkingLevel } from './provider.js';
import {
  buildIntakeInput,
  INTAKE_PROMPT_VERSION,
  INTAKE_SYSTEM,
  type IntakeInput,
} from './prompts/intake.js';
import { buildOutlineInput, OUTLINE_PROMPT_VERSION, OUTLINE_SYSTEM } from './prompts/outline.js';
import {
  buildTaskBatchInput,
  TASK_BATCH_PROMPT_VERSION,
  TASK_BATCH_SYSTEM,
} from './prompts/taskBatch.js';

export interface PlannerConfig {
  model: string;
  modelLight: string;
  /** Wall-clock budget per step, including retries (AI_TIMEOUT_MS, ~45 s). */
  timeoutMs: number;
  thinking: ThinkingLevel;
  temperature: number;
  batchWeeks: { min: number; max: number };
  /** Overrides for the transient-retry policy (defaults: 2 retries at ~1 s, ~3 s). */
  retry?: Partial<RetryPolicy>;
  logger?: AiLogger;
}

/** Fixture folder name for the current prompt set (server/test/fixtures/ai/<model>/<set>). */
export const PROMPT_SET = 'v2';

export const PROMPT_VERSIONS = {
  intake: INTAKE_PROMPT_VERSION,
  outline: OUTLINE_PROMPT_VERSION,
  task_batch: TASK_BATCH_PROMPT_VERSION,
} as const;

export class Planner {
  constructor(
    private readonly provider: AiProvider,
    private readonly config: PlannerConfig,
  ) {}

  intake(input: IntakeInput): Promise<PipelineResult<IntakeOutput>> {
    return runStructured({
      retry: { ...this.config.retry, stepDeadlineMs: this.config.timeoutMs },
      logger: this.config.logger,
      provider: this.provider,
      schema: IntakeOutputSchema,
      semantic: validateIntake,
      request: {
        task: 'intake',
        model: this.config.modelLight,
        system: INTAKE_SYSTEM,
        input: buildIntakeInput(input),
        maxOutputTokens: 2048,
        temperature: this.config.temperature,
        thinking: 'low',
      },
    });
  }

  outline(brief: AiBrief): Promise<PipelineResult<OutlineOutput>> {
    return runStructured({
      retry: { ...this.config.retry, stepDeadlineMs: this.config.timeoutMs },
      logger: this.config.logger,
      provider: this.provider,
      schema: OutlineOutputSchema,
      semantic: (o) => validateOutline(o, brief),
      request: {
        task: 'outline',
        model: this.config.model,
        system: OUTLINE_SYSTEM,
        input: buildOutlineInput(brief, brief.durationWeeks),
        maxOutputTokens: 16_384,
        temperature: this.config.temperature,
        thinking: this.config.thinking,
      },
    });
  }

  /** The first 2-4 weeks of tasks (D1). Returns the window used alongside the result. */
  async firstBatch(
    brief: AiBrief,
    outline: OutlineOutput,
    calendar: PlanCalendar,
  ): Promise<PipelineResult<TaskBatchOutput> & { window: { fromWeek: number; toWeek: number } }> {
    const window = {
      fromWeek: 1,
      toWeek: firstBatchWeeks(calendar, outline.durationWeeks, this.config.batchWeeks),
    };
    const minutesPerDay = brief.minutesPerDay;
    const result = await runStructured({
      retry: { ...this.config.retry, stepDeadlineMs: this.config.timeoutMs },
      logger: this.config.logger,
      provider: this.provider,
      schema: TaskBatchOutputSchema,
      semantic: (b) => validateTaskBatch(b, { outline, calendar, window, minutesPerDay }),
      request: {
        task: 'task_batch',
        model: this.config.model,
        system: TASK_BATCH_SYSTEM,
        input: buildTaskBatchInput({
          brief,
          outline,
          window,
          sessionsPerWeek: sessionsPerWeek(calendar),
          minutesPerDay,
        }),
        maxOutputTokens: 16_384,
        temperature: this.config.temperature,
        thinking: this.config.thinking,
      },
    });
    return { ...result, window };
  }
}
