import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ValidationIssue } from '@trackmate/shared';
import { FakeProvider } from '../../src/services/gemini/fakeProvider.js';
import {
  AiBusyError,
  AiCallError,
  AiInvalidOutputError,
  runStructured,
  type PipelineClock,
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
};

/** Virtual clock: sleeping advances time instantly; records every sleep. */
function fakeClock(): PipelineClock & { sleeps: number[]; advance(ms: number): void } {
  let t = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: async (ms) => {
      sleeps.push(ms);
      t += ms;
    },
    advance: (ms) => {
      t += ms;
    },
  };
}

const run = (provider: FakeProvider, clock = fakeClock(), extra: { random?: () => number } = {}) =>
  runStructured({
    provider,
    request,
    schema: Schema,
    semantic,
    clock,
    random: extra.random ?? (() => 0.5),
  });

const ok = JSON.stringify({ items: ['a', 'b'], total: 2 });
const busy = () => ({ error: new AiProviderError('unavailable', '503 high demand', 503) });

describe('runStructured: validation and repair', () => {
  it('returns valid output after one call and sends the Zod-derived JSON schema', async () => {
    const p = new FakeProvider({ outline: [{ text: ok }] });
    const res = await run(p);
    expect(res.data).toEqual({ items: ['a', 'b'], total: 2 });
    expect(res).toMatchObject({ retries: 0, repairs: 0 });
    expect(p.calls[0]!.jsonSchema).toMatchObject({ type: 'object', required: ['items', 'total'] });
    expect(JSON.stringify(p.calls[0]!.jsonSchema)).not.toContain('maxItems');
  });

  it('repairs a semantically invalid response once, sending the errors back', async () => {
    const p = new FakeProvider({
      outline: [{ text: JSON.stringify({ items: ['a'], total: 5 }) }, { text: ok }],
    });
    const res = await run(p);
    expect(res.attempts.map((a) => `${a.kind}:${a.outcome}`)).toEqual([
      'initial:invalid',
      'repair:valid',
    ]);
    expect(res.repairs).toBe(1);
    expect(p.calls[1]!.input).toContain('<previous_response>');
    expect(p.calls[1]!.input).toContain('total: wrong total');
  });

  it('fails after the repair also fails (at most 2 model responses)', async () => {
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
  });
});

describe('runStructured: transient retries (separate budget)', () => {
  it('retries 503s up to twice with exponential backoff (~1s, ~3s)', async () => {
    const clock = fakeClock();
    const p = new FakeProvider({ outline: [busy(), busy(), { text: ok }] });
    const res = await run(p, clock);
    expect(res.retries).toBe(2);
    expect(clock.sleeps).toEqual([1000, 3000]); // random() = 0.5 → no jitter offset
    expect(res.attempts.map((a) => a.kind)).toEqual(['initial', 'retry', 'retry']);
  });

  it('applies ±25% jitter', async () => {
    const low = fakeClock();
    await run(new FakeProvider({ outline: [busy(), { text: ok }] }), low, { random: () => 0 });
    const high = fakeClock();
    await run(new FakeProvider({ outline: [busy(), { text: ok }] }), high, {
      random: () => 0.999999,
    });
    expect(low.sleeps).toEqual([750]);
    expect(high.sleeps[0]).toBeGreaterThan(1240);
    expect(high.sleeps[0]).toBeLessThanOrEqual(1250);
  });

  it('gives up with AiBusyError after the 2 retries are used', async () => {
    const p = new FakeProvider({ outline: [busy()] }); // repeats forever
    const err = await run(p).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiBusyError);
    expect((err as AiBusyError).reason).toBe('retries_exhausted');
    expect((err as AiBusyError).message).toMatch(/busy.*try again/i);
    expect(p.calls).toHaveLength(3);
  });

  it('keeps the repair even after transient retries', async () => {
    const bad = { text: JSON.stringify({ items: ['a'], total: 9 }) };
    const p = new FakeProvider({ outline: [busy(), bad, busy(), { text: ok }] });
    const res = await run(p);
    expect(res).toMatchObject({ retries: 2, repairs: 1 });
    expect(res.attempts.map((a) => `${a.kind}:${a.outcome}`)).toEqual([
      'initial:provider_error',
      'retry:invalid',
      'repair:provider_error',
      'retry:valid',
    ]);
    // The retry after the repair's 503 still carries the repair input.
    expect(p.calls[3]!.input).toContain('<validation_errors>');
  });

  it('retries timeouts and per-minute 429s', async () => {
    const p = new FakeProvider({
      outline: [
        { error: new AiProviderError('timeout', 't') },
        { error: new AiProviderError('rate_limited', '429 per minute', 429) },
        { text: ok },
      ],
    });
    expect((await run(p)).retries).toBe(2);
  });

  it('waits at least the server-suggested delay', async () => {
    const clock = fakeClock();
    const p = new FakeProvider({
      outline: [
        { error: new AiProviderError('rate_limited', 'retry in 5s', 429, 5000) },
        { text: ok },
      ],
    });
    await run(p, clock);
    expect(clock.sleeps).toEqual([5000]);
  });

  it('never retries daily quota, bad requests, auth or blocked responses', async () => {
    for (const kind of ['quota', 'bad_request', 'auth', 'blocked'] as const) {
      const p = new FakeProvider({
        outline: [{ error: new AiProviderError(kind, kind) }, { text: ok }],
      });
      const err = await run(p).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiCallError);
      expect((err as AiCallError).providerError.kind).toBe(kind);
      expect(p.calls).toHaveLength(1);
    }
  });
});

describe('runStructured: step deadline (~45 s)', () => {
  it('gives each call only the time left in the step', async () => {
    const clock = fakeClock();
    const p = new FakeProvider({ outline: [busy(), { text: ok }] });
    await run(p, clock);
    expect(p.calls[0]!.timeoutMs).toBe(45_000);
    expect(p.calls[1]!.timeoutMs).toBe(44_000); // after the 1 s backoff
  });

  it('stops with AiBusyError when a retry would not fit in the deadline', async () => {
    const clock = fakeClock();
    // Each failing call takes 20 s of wall time.
    const provider = {
      name: 'fake' as const,
      calls: 0,
      async generate(): Promise<never> {
        this.calls += 1;
        clock.advance(20_000);
        throw new AiProviderError('unavailable', '504', 504);
      },
    };
    const err = await runStructured({
      provider,
      request,
      schema: Schema,
      semantic,
      clock,
      random: () => 0.5,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiBusyError);
    expect((err as AiBusyError).reason).toBe('deadline');
    // 20 s + 1 s backoff + 20 s = 41 s; another 3 s backoff + 3 s minimum call would exceed 45 s.
    expect(provider.calls).toBe(2);
  });

  it('a server-suggested wait longer than the deadline fails fast', async () => {
    const clock = fakeClock();
    const p = new FakeProvider({
      outline: [
        { error: new AiProviderError('rate_limited', 'retry in 60s', 429, 60_000) },
        { text: ok },
      ],
    });
    const err = await run(p, clock).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiBusyError);
    expect(clock.sleeps).toEqual([]);
  });
});

describe('runStructured: logging', () => {
  it('logs each retry and a summary with retry and repair counts', async () => {
    const lines: { level: string; obj: Record<string, unknown>; msg: string }[] = [];
    const logger = {
      info: (obj: Record<string, unknown>, msg: string) => lines.push({ level: 'info', obj, msg }),
      warn: (obj: Record<string, unknown>, msg: string) => lines.push({ level: 'warn', obj, msg }),
    };
    const p = new FakeProvider({
      outline: [busy(), { text: JSON.stringify({ items: [], total: 3 }) }, { text: ok }],
    });
    await runStructured({
      provider: p,
      request,
      schema: Schema,
      semantic,
      clock: fakeClock(),
      random: () => 0.5,
      logger,
    });
    const retryLine = lines.find((l) => l.msg === 'ai transient error, retrying');
    expect(retryLine?.obj).toMatchObject({
      task: 'outline',
      retry: 1,
      maxRetries: 2,
      delayMs: 1000,
      errorKind: 'unavailable',
      status: 503,
    });
    const summary = lines.at(-1)!;
    expect(summary).toMatchObject({ level: 'info', msg: 'ai step finished' });
    expect(summary.obj).toMatchObject({ outcome: 'valid', retries: 1, repairs: 1, responses: 2 });
  });

  it('logs busy failures as warnings with the reason', async () => {
    const lines: Record<string, unknown>[] = [];
    const logger = {
      info: () => undefined,
      warn: (obj: Record<string, unknown>) => lines.push(obj),
    };
    const p = new FakeProvider({ outline: [busy()] });
    await runStructured({
      provider: p,
      request,
      schema: Schema,
      semantic,
      clock: fakeClock(),
      random: () => 0.5,
      logger,
    }).catch(() => undefined);
    expect(lines.at(-1)).toMatchObject({
      outcome: 'busy',
      reason: 'retries_exhausted',
      retries: 2,
    });
  });
});
