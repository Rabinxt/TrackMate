/** Provider-neutral contract for structured generation (ARCHITECTURE §5.1). */

export type AiTask = 'intake' | 'outline' | 'task_batch' | 'assist' | 'modify';

export type ThinkingLevel = 'low' | 'medium' | 'high';

export interface StructuredRequest {
  task: AiTask;
  model: string;
  system: string;
  input: string;
  /** JSON Schema (generated from the Zod schema) sent as the response schema. */
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  temperature: number;
  thinking: ThinkingLevel;
  timeoutMs: number;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface StructuredResponse {
  /** Raw text from the model (expected to be JSON). */
  text: string;
  finishReason: string;
  usage: TokenUsage;
  latencyMs: number;
  model: string;
}

export type AiErrorKind =
  | 'timeout'
  | 'rate_limited'
  | 'quota'
  | 'unavailable'
  | 'blocked'
  | 'bad_request'
  | 'auth'
  | 'unknown';

/**
 * `rate_limited` = a short-window 429 (per minute), retryable.
 * `quota` = a daily-quota 429, never retried (it won't clear within a request).
 */
export class AiProviderError extends Error {
  constructor(
    public readonly kind: AiErrorKind,
    message: string,
    public readonly status?: number,
    /** Server-suggested wait before retrying (from "retry in Ns"), if any. */
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }

  /** Transient errors (503/504/5xx, timeouts, per-minute 429) may be retried with backoff. */
  get retryable(): boolean {
    return this.kind === 'timeout' || this.kind === 'rate_limited' || this.kind === 'unavailable';
  }
}

export interface AiProvider {
  readonly name: 'gemini' | 'fake';
  generate(req: StructuredRequest): Promise<StructuredResponse>;
}

export const emptyUsage = (): TokenUsage => ({
  inputTokens: 0,
  outputTokens: 0,
  thinkingTokens: 0,
  totalTokens: 0,
});

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    thinkingTokens: a.thinkingTokens + b.thinkingTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}
