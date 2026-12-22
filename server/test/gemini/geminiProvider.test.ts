/**
 * GeminiProvider with a mocked @google/genai client: error classification and the retry policy
 * end to end, using errors shaped like the ones seen from the real API in Phase 2.
 */
import { describe, expect, it, vi } from 'vitest';
import type { GenerateContentResponse } from '@google/genai';
import { z } from 'zod';
import {
  classifyGeminiError,
  GeminiProvider,
  parseRetryAfterMs,
  type GenerateContentClient,
} from '../../src/services/gemini/geminiProvider.js';
import { aiErrorToAppError } from '../../src/services/gemini/errors.js';
import {
  AiBusyError,
  AiCallError,
  AiInvalidOutputError,
  runStructured,
} from '../../src/services/gemini/pipeline.js';

/** Builds an SDK-like ApiError (the SDK throws errors with a numeric `status`). */
function apiError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

const E503 = () =>
  apiError(
    503,
    '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}',
  );
const E504 = () =>
  apiError(
    504,
    '{"error":{"code":504,"message":"Deadline expired before operation could complete.","status":"DEADLINE_EXCEEDED"}}',
  );
const DAILY_429 = () =>
  apiError(
    429,
    'You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, description: Generate content requests per day limit exceeded on Free Tier. Please retry in 53m20.46s.',
  );
const MINUTE_429 = () =>
  apiError(
    429,
    'You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests per minute, limit: 10. Please retry in 2.5s.',
  );

function response(text: string): GenerateContentResponse {
  return {
    candidates: [{ finishReason: 'STOP' }],
    text,
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 },
    modelVersion: 'gemini-test',
  } as unknown as GenerateContentResponse;
}

function mockClient(
  ...steps: (Error | string)[]
): GenerateContentClient & { generateContent: ReturnType<typeof vi.fn> } {
  const generateContent = vi.fn();
  for (const s of steps) {
    if (typeof s === 'string') generateContent.mockResolvedValueOnce(response(s));
    else generateContent.mockRejectedValueOnce(s);
  }
  return { models: { generateContent }, generateContent };
}

const Schema = z.object({ answer: z.string() });
const ok = JSON.stringify({ answer: 'yes' });
const request = {
  task: 'intake' as const,
  model: 'gemini-test',
  system: 's',
  input: 'i',
  maxOutputTokens: 100,
  temperature: 1,
  thinking: 'low' as const,
};
const clock = () => {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
};
const run = (client: GenerateContentClient) =>
  runStructured({
    provider: new GeminiProvider(client),
    request,
    schema: Schema,
    semantic: () => [],
    clock: clock(),
    random: () => 0.5,
  });

describe('classifyGeminiError', () => {
  it.each([
    [E503(), 'unavailable', true],
    [E504(), 'unavailable', true],
    [MINUTE_429(), 'rate_limited', true],
    [DAILY_429(), 'quota', false],
    [apiError(400, 'schema produces a constraint that has too many states'), 'bad_request', false],
    [apiError(404, 'model not found'), 'bad_request', false],
    [apiError(403, 'API key not valid: AIzaSECRET'), 'auth', false],
    [
      Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }),
      'timeout',
      true,
    ],
    [new Error('fetch failed: ECONNRESET'), 'unavailable', true],
  ])('%s → %s (retryable %s)', (err, kind, retryable) => {
    const e = classifyGeminiError(err);
    expect(e.kind).toBe(kind);
    expect(e.retryable).toBe(retryable);
  });

  it('never echoes the provider message for auth errors', () => {
    expect(classifyGeminiError(apiError(403, 'API key AIzaSECRET invalid')).message).not.toContain(
      'AIza',
    );
  });

  it('parses server-suggested retry delays', () => {
    expect(parseRetryAfterMs('Please retry in 2.5s.')).toBe(2500);
    expect(parseRetryAfterMs('retry in 53m20.46s')).toBe(3_200_460);
    expect(parseRetryAfterMs('no hint')).toBeUndefined();
    expect(classifyGeminiError(MINUTE_429()).retryAfterMs).toBe(2500);
  });
});

describe('GeminiProvider + retry policy (mocked client)', () => {
  it('sends structured-output config and maps usage', async () => {
    const client = mockClient(ok);
    const res = await run(client);
    expect(res.data).toEqual({ answer: 'yes' });
    expect(res.usage).toMatchObject({ inputTokens: 100, outputTokens: 50, totalTokens: 150 });
    const params = client.generateContent.mock.calls[0]![0] as { config: Record<string, unknown> };
    expect(params.config).toMatchObject({
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: 'LOW' },
      httpOptions: { timeout: 45_000 },
    });
    expect(params.config.responseJsonSchema).toMatchObject({ type: 'object' });
  });

  it('recovers from 503, 504 with two retries', async () => {
    const client = mockClient(E503(), E504(), ok);
    const res = await run(client);
    expect(res.retries).toBe(2);
    expect(client.generateContent).toHaveBeenCalledTimes(3);
  });

  it('three 503s in a row → AiBusyError → 503 "AI is busy, try again"', async () => {
    const client = mockClient(E503(), E503(), E503(), ok);
    const err = await run(client).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiBusyError);
    expect(client.generateContent).toHaveBeenCalledTimes(3);
    const appError = aiErrorToAppError(err);
    expect(appError).toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
    expect(appError.message).toMatch(/busy.*try again/i);
  });

  it('retries a per-minute 429 after the suggested delay', async () => {
    const client = mockClient(MINUTE_429(), ok);
    expect((await run(client)).retries).toBe(1);
  });

  it('does not retry a daily-quota 429 → 429 AI_QUOTA_EXCEEDED', async () => {
    const client = mockClient(DAILY_429(), ok);
    const err = await run(client).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiCallError);
    expect(client.generateContent).toHaveBeenCalledTimes(1);
    expect(aiErrorToAppError(err)).toMatchObject({ status: 429, code: 'AI_QUOTA_EXCEEDED' });
  });

  it('does not retry 4xx request errors', async () => {
    const client = mockClient(apiError(400, 'too many states for serving'), ok);
    const err = await run(client).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiCallError);
    expect(client.generateContent).toHaveBeenCalledTimes(1);
    expect(aiErrorToAppError(err)).toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
  });

  it('invalid output twice → 502 AI_INVALID_OUTPUT', async () => {
    const client = mockClient('{}', '{"nope":1}');
    const err = await run(client).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiInvalidOutputError);
    expect(aiErrorToAppError(err)).toMatchObject({ status: 502, code: 'AI_INVALID_OUTPUT' });
  });

  it('treats a blocked prompt as non-retryable', async () => {
    const generateContent = vi
      .fn()
      .mockResolvedValue({ candidates: [], promptFeedback: { blockReason: 'SAFETY' } });
    const err = await run({ models: { generateContent } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiCallError);
    expect((err as AiCallError).providerError.kind).toBe('blocked');
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
});
