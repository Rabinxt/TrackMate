/**
 * Structured-call pipeline (ARCHITECTURE §5.2):
 * generate → JSON.parse → Zod → semantic checks → (one repair) → result.
 * At most `maxCalls` model calls per user action, shared between a transient retry and a repair.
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
  latencyMs: number;
}

export class AiInvalidOutputError extends Error {
  constructor(public readonly attempts: AttemptRecord[]) {
    super('The AI response could not be validated.');
    this.name = 'AiInvalidOutputError';
  }
}

/** Provider failure, with the attempts made before giving up. */
export class AiCallError extends Error {
  constructor(
    public readonly providerError: AiProviderError,
    public readonly attempts: AttemptRecord[],
  ) {
    super(providerError.message);
    this.name = 'AiCallError';
  }
}

export interface PipelineOptions<S extends z.ZodType> {
  provider: AiProvider;
  request: Omit<StructuredRequest, 'jsonSchema'>;
  schema: S;
  semantic: (data: z.infer<S>) => ValidationIssue[];
  maxCalls?: number;
  retryDelayMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

export async function runStructured<S extends z.ZodType>(
  opts: PipelineOptions<S>,
): Promise<PipelineResult<z.infer<S>>> {
  const maxCalls = opts.maxCalls ?? 2;
  const jsonSchema = toGeminiSchema(opts.schema);
  const attempts: AttemptRecord[] = [];
  let usage = emptyUsage();
  let latencyMs = 0;
  let input = opts.request.input;
  let kind: AttemptRecord['kind'] = 'initial';

  while (attempts.length < maxCalls) {
    let res;
    try {
      res = await opts.provider.generate({ ...opts.request, input, jsonSchema });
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
      if (e.retryable && attempts.length < maxCalls) {
        await sleep((opts.retryDelayMs ?? 2000) * (0.75 + Math.random() * 0.5));
        kind = 'retry';
        continue;
      }
      throw new AiCallError(e, attempts);
    }

    usage = addUsage(usage, res.usage);
    latencyMs += res.latencyMs;
    const truncated = res.finishReason === 'MAX_TOKENS';
    let issues: ValidationIssue[] = [];
    let data: z.infer<S> | undefined;

    if (truncated) {
      issues = [
        {
          severity: 'error',
          code: 'TRUNCATED',
          path: '(root)',
          message: 'output hit maxOutputTokens',
        },
      ];
    } else {
      let json: unknown;
      try {
        json = JSON.parse(res.text);
      } catch {
        issues = [
          {
            severity: 'error',
            code: 'INVALID_JSON',
            path: '(root)',
            message: 'response is not valid JSON',
          },
        ];
      }
      if (!issues.length) {
        const parsed = opts.schema.safeParse(json);
        if (!parsed.success) issues = zodIssues(parsed.error);
        else {
          data = parsed.data;
          issues = opts.semantic(parsed.data);
        }
      }
    }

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
      return { data, warnings: issues, attempts, usage, latencyMs };
    }
    // Invalid output: one repair attempt, if the call budget allows.
    input = repairInput(opts.request.input, res.text, issues, truncated);
    kind = 'repair';
  }
  throw new AiInvalidOutputError(attempts);
}
