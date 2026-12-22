import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ValidationIssue } from '@trackmate/shared';
import { FakeProvider } from '../../src/services/gemini/fakeProvider.js';
import {
  AiCallError,
  AiInvalidOutputError,
  runStructured,
} from '../../src/services/gemini/pipeline.js';
import { AiProviderError } from '../../src/services/gemini/provider.js';

const Schema = z.object({ items: z.array(z.string()).max(3), total: z.number().int() });
// Semantic rule: total must equal the number of items.
const semantic = (d: z.infer<typeof Schema>): ValidationIssue[] =>
  d.total === d.items.length
    ? []
    : [{ severity: 'error', code: 'TOTAL_MISMATCH', path: 'total', message: 'wrong total' }];

const request = {
  task: 'outline' as const,
  model: 'm',
  system: 'sys',
  input: 'USER INPUT',
  maxOutputTokens: 100,
  temperature: 1,
  thinking: 'low' as const,
  timeoutMs: 1000,
};

const run = (provider: FakeProvider) =>
  runStructured({ provider, request, schema: Schema, semantic, retryDelayMs: 0 });

const ok = JSON.stringify({ items: ['a', 'b'], total: 2 });

describe('runStructured', () => {
  it('returns valid output after one call and sends the Zod-derived JSON schema', async () => {
    const p = new FakeProvider({ outline: [{ text: ok }] });
    const res = await run(p);
    expect(res.data).toEqual({ items: ['a', 'b'], total: 2 });
    expect(res.attempts.map((a) => a.outcome)).toEqual(['valid']);
    expect(p.calls[0]!.jsonSchema).toMatchObject({ type: 'object', required: ['items', 'total'] });
    expect(JSON.stringify(p.calls[0]!.jsonSchema)).not.toContain('maxItems'); // limits enforced locally
    expect(res.usage.totalTokens).toBe(20);
  });

  it('repairs a semantically invalid response once, sending the errors back', async () => {
    const bad = JSON.stringify({ items: ['a'], total: 5 });
    const p = new FakeProvider({ outline: [{ text: bad }, { text: ok }] });
    const res = await run(p);
    expect(res.attempts.map((a) => `${a.kind}:${a.outcome}`)).toEqual([
      'initial:invalid',
      'repair:valid',
    ]);
    const repairInput = p.calls[1]!.input;
    expect(repairInput).toContain('USER INPUT');
    expect(repairInput).toContain('<previous_response>');
    expect(repairInput).toContain('total: wrong total');
  });

  it('repairs schema violations (Zod) too', async () => {
    const p = new FakeProvider({
      outline: [{ text: JSON.stringify({ items: ['a', 'b', 'c', 'd'], total: 4 }) }, { text: ok }],
    });
    const res = await run(p);
    expect(res.attempts[0]!.issues[0]!.code).toMatch(/^SCHEMA_/);
    expect(res.data.total).toBe(2);
  });

  it('fails after the repair also fails (never more than 2 calls)', async () => {
    const p = new FakeProvider({
      outline: [{ text: 'not json' }, { text: JSON.stringify({ items: [], total: 1 }) }],
    });
    const err = await run(p).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiInvalidOutputError);
    expect((err as AiInvalidOutputError).attempts.map((a) => a.issues[0]?.code)).toEqual([
      'INVALID_JSON',
      'TOTAL_MISMATCH',
    ]);
    expect(p.calls).toHaveLength(2);
  });

  it('asks for a shorter response when output was truncated', async () => {
    const p = new FakeProvider({
      outline: [{ text: '{"items":["a"', finishReason: 'MAX_TOKENS' }, { text: ok }],
    });
    const res = await run(p);
    expect(res.attempts[0]!.issues[0]!.code).toBe('TRUNCATED');
    expect(p.calls[1]!.input).toContain('more concise');
    expect(p.calls[1]!.input).not.toContain('<previous_response>');
  });

  it('retries a transient provider error once', async () => {
    const p = new FakeProvider({
      outline: [{ error: new AiProviderError('unavailable', '503') }, { text: ok }],
    });
    const res = await run(p);
    expect(res.attempts.map((a) => `${a.kind}:${a.outcome}`)).toEqual([
      'initial:provider_error',
      'retry:valid',
    ]);
  });

  it('does not retry non-transient errors (quota, bad request)', async () => {
    for (const kind of ['quota', 'bad_request', 'auth'] as const) {
      const p = new FakeProvider({
        outline: [{ error: new AiProviderError(kind, kind) }, { text: ok }],
      });
      const err = await run(p).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiCallError);
      expect((err as AiCallError).providerError.kind).toBe(kind);
      expect(p.calls).toHaveLength(1);
    }
  });

  it('shares the 2-call budget: a retry leaves no room for a repair', async () => {
    const p = new FakeProvider({
      outline: [
        { error: new AiProviderError('timeout', 't') },
        { text: JSON.stringify({ items: [], total: 9 }) },
        { text: ok },
      ],
    });
    await expect(run(p)).rejects.toBeInstanceOf(AiInvalidOutputError);
    expect(p.calls).toHaveLength(2);
  });

  it('gives up after two transient errors', async () => {
    const p = new FakeProvider({ outline: [{ error: new AiProviderError('unavailable', '503') }] });
    const err = await run(p).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiCallError);
    expect((err as AiCallError).attempts).toHaveLength(2);
  });
});
