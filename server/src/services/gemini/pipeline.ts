/**
 * Structured-call pipeline (ARCHITECTURE §5.2, §5.8):
 * generate → JSON.parse → Zod → semantic checks → (one repair) → result.
 *
 * Two independent budgets per step:
 * - model responses: at most 2 (the initial response + one repair of invalid output);
 * - transient provider errors (503/504/5xx, timeouts, per-minute 429): up to 2 retries with
 *   exponential backoff + jitter (~1 s, ~3 s). Daily quota and other 4xx are never retried.
 * Everything runs inside a step deadline (~45 s). If a retry cannot fit, the step fails with
 * AiBusyError ("AI is busy, try again").
 */
import type { z } from 'zod';
import type { ValidationIssue } from '@trackmate/shared';
import { toGeminiSchema } from './jsonSchema.js';
import {
  addUsage,
  AiProviderError,
  emptyUsage,
  type AiProvider,
  type StructuredRequest,
  type TokenUsage,
} from './provider.js';

export interface AttemptRecord {
  /** `retry` = re-sent after a transient error (the input may be a repair input). */
  kind: 'initial' | 'retry' | 'repair';
  outcome: 'valid' | 'invalid' | 'provider_error';
  latencyMs: number;
  usage: TokenUsage;
  finishReason?: string;
  errorKind?: string;
  issues: ValidationIssue[];
  rawText?: string;
}

export interface PipelineResult<T> {
  data: T;
  warnings: ValidationIssue[];
  attempts: AttemptRecord[];
  usage: TokenUsage;
  /** Sum of model latencies (excludes backoff waits). */
  latencyMs: number;
  /** Wall-clock time for the whole step, including backoff. */
  elapsedMs: number;
  retries: number;
  repairs: number;
}

export class AiInvalidOutputError extends Error {
  constructor(public readonly attempts: AttemptRecord[]) {
    super('The AI response could not be validated.');
    this.name = 'AiInvalidOutputError';
  }
}

/** Non-retryable provider failure (daily quota, bad request, auth, blocked), with attempts so far. */
export class AiCallError extends Error {
  constructor(
    public readonly providerError: AiProviderError,
    public readonly attempts: AttemptRecord[],
  ) {
    super(providerError.message);
    this.name = 'AiCallError';
  }
}

/** Transient failures outlasted the retry budget or the step deadline: "AI is busy, try again". */
export class AiBusyError extends Error {
  constructor(
    public readonly reason: 'retries_exhausted' | 'deadline',
    public readonly attempts: AttemptRecord[],
    public readonly lastError?: AiProviderError,
  ) {
    super('The AI is busy right now. Please try again in a moment.');
    this.name = 'AiBusyError';
  }
}

export interface RetryPolicy {
  /** Backoff before transient retry n (length = max transient retries). */
  delaysMs: number[];
  /** ± fraction applied to each delay. */
  jitter: number;
  /** Wall-clock budget for the whole step. */
  stepDeadlineMs: number;
  /** Don't start a call with less time left than this. */
  minCallMs: number;
  /** Model responses allowed per step (initial + repairs). */
  maxResponses: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  delaysMs: [1000, 3000],
  jitter: 0.25,
  stepDeadlineMs: 45_000,
  minCallMs: 3000,
  maxResponses: 2,
};

export interface PipelineClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: PipelineClock = {
  now: () => performance.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/** Minimal logger shape (pino-compatible). */
export interface AiLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
}

export interface PipelineOptions<S extends z.ZodType> {
  provider: AiProvider;
  request: Omit<StructuredRequest, 'jsonSchema' | 'timeoutMs'>;
  schema: S;
  semantic: (data: z.infer<S>) => ValidationIssue[];
  retry?: Partial<RetryPolicy>;
  clock?: PipelineClock;
  random?: () => number;
  logger?: AiLogger;
}

function zodIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.slice(0, 25).map((i) => ({
    severity: 'error' as const,
    code: `SCHEMA_${i.code.toUpperCase()}`,
    path: i.path.join('.') || '(root)',
    message: i.message,
  }));
}

function repairInput(
  original: string,
  rawText: string,
  issues: ValidationIssue[],
  truncated: boolean,
): string {
  const errors = issues
    .filter((i) => i.severity === 'error')
    .map((i) => `- ${i.path}: ${i.message}`)
    .join('\n');
  if (truncated) {
    return `${original}\n\n<previous_attempt_problem>\nYour previous response was cut off because it was too long. Produce a complete response that is more concise: shorter descriptions, fewer words per field, same structure and coverage.\n</previous_attempt_problem>`;
  }
  return `${original}\n\n<previous_response>\n${rawText}\n</previous_response>\n\n<validation_errors>\n${errors}\n</validation_errors>\n\nYour previous response failed the validation errors listed above. Return a corrected, complete response. Fix only those problems and keep everything else the same.`;
}

function checkOutput<S extends z.ZodType>(
  text: string,
  finishReason: string,
  schema: S,
  semantic: (data: z.infer<S>) => ValidationIssue[],
): { issues: ValidationIssue[]; data?: z.infer<S>; truncated: boolean } {
  const error = (code: string, message: string): ValidationIssue[] => [
    { severity: 'error', code, path: '(root)', message },
  ];
  if (finishReason === 'MAX_TOKENS') {
    return { issues: error('TRUNCATED', 'output hit maxOutputTokens'), truncated: true };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { issues: error('INVALID_JSON', 'response is not valid JSON'), truncated: false };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return { issues: zodIssues(parsed.error), truncated: false };
  return { issues: semantic(parsed.data), data: parsed.data, truncated: false };
}

export async function runStructured<S extends z.ZodType>(
  opts: PipelineOptions<S>,
): Promise<PipelineResult<z.infer<S>>> {
  const policy = { ...DEFAULT_RETRY_POLICY, ...opts.retry };
  const clock = opts.clock ?? realClock;
  const random = opts.random ?? Math.random;
  const jsonSchema = toGeminiSchema(opts.schema);
  const started = clock.now();
  const elapsed = () => clock.now() - started;
  const remaining = () => policy.stepDeadlineMs - elapsed();

  const attempts: AttemptRecord[] = [];
  let usage = emptyUsage();
  let latencyMs = 0;
  let input = opts.request.input;
  let kind: AttemptRecord['kind'] = 'initial';
  let responses = 0;
  let retries = 0;
  let repairs = 0;
  const logBase = { task: opts.request.task, model: opts.request.model };

  const summary = (outcome: string, extra: Record<string, unknown> = {}) =>
    opts.logger?.[outcome === 'valid' ? 'info' : 'warn'](
      {
        ...logBase,
        outcome,
        retries,
        repairs,
        responses,
        elapsedMs: Math.round(elapsed()),
        latencyMs,
        ...extra,
      },
      'ai step finished',
    );

  for (;;) {
    if (remaining() < policy.minCallMs) {
      summary('busy', { reason: 'deadline' });
      throw new AiBusyError('deadline', attempts);
    }

    let res;
    try {
      res = await opts.provider.generate({
        ...opts.request,
        input,
        jsonSchema,
        timeoutMs: Math.max(1, Math.floor(remaining())),
      });
    } catch (err) {
      const e = err instanceof AiProviderError ? err : new AiProviderError('unknown', String(err));
      attempts.push({
        kind,
        outcome: 'provider_error',
        latencyMs: 0,
        usage: emptyUsage(),
        errorKind: e.kind,
        issues: [],
      });
      if (!e.retryable) {
        summary('provider_error', { errorKind: e.kind });
        throw new AiCallError(e, attempts);
      }
      const base = policy.delaysMs[retries];
      if (base === undefined) {
        summary('busy', { reason: 'retries_exhausted', errorKind: e.kind });
        throw new AiBusyError('retries_exhausted', attempts, e);
      }
      const jittered = base * (1 + policy.jitter * (2 * random() - 1));
      const delay = Math.round(Math.max(jittered, e.retryAfterMs ?? 0));
      if (elapsed() + delay + policy.minCallMs > policy.stepDeadlineMs) {
        summary('busy', { reason: 'deadline', errorKind: e.kind });
        throw new AiBusyError('deadline', attempts, e);
      }
      retries += 1;
      opts.logger?.warn(
        {
          ...logBase,
          retry: retries,
          maxRetries: policy.delaysMs.length,
          delayMs: delay,
          errorKind: e.kind,
          status: e.status,
        },
        'ai transient error, retrying',
      );
      await clock.sleep(delay);
      kind = 'retry';
      continue;
    }

    responses += 1;
    usage = addUsage(usage, res.usage);
    latencyMs += res.latencyMs;
    const { issues, data, truncated } = checkOutput(
      res.text,
      res.finishReason,
      opts.schema,
      opts.semantic,
    );
    const failed = issues.some((i) => i.severity === 'error');
    attempts.push({
      kind,
      outcome: failed ? 'invalid' : 'valid',
      latencyMs: res.latencyMs,
      usage: res.usage,
      finishReason: res.finishReason,
      issues,
      rawText: res.text,
    });

    if (!failed && data !== undefined) {
      summary('valid');
      return {
        data,
        warnings: issues,
        attempts,
        usage,
        latencyMs,
        elapsedMs: Math.round(elapsed()),
        retries,
        repairs,
      };
    }
    if (responses >= policy.maxResponses) {
      summary('invalid_output', { codes: [...new Set(issues.map((i) => i.code))] });
      throw new AiInvalidOutputError(attempts);
    }
    // One repair of invalid output (separate from transient retries).
    input = repairInput(opts.request.input, res.text, issues, truncated);
    kind = 'repair';
    repairs += 1;
  }
}
