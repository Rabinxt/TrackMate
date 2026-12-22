/**
 * Phase 6: background generation (outline + first tasks run server-side; the client polls) and the
 * list of in-progress drafts.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { AiProposal, AiUsage } from '../../src/models/index.js';
import { generationsSettled } from '../../src/services/ai/generationJob.js';
import { FixtureProvider } from '../../src/services/gemini/fixtureProvider.js';
import { Planner, PROMPT_SET } from '../../src/services/gemini/planner.js';
import {
  AiProviderError,
  type AiProvider,
  type StructuredRequest,
  type StructuredResponse,
} from '../../src/services/gemini/provider.js';
import { client, makeApp, signUp, startDb, testClock, type Client } from '../helpers/api.js';

const dir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/ai/gemini-3.5-flash-lite',
  PROMPT_SET,
);

/** Replays fixtures; can be told to fail the outline step (quota: not retried, so tests stay fast). */
class SwitchableProvider implements AiProvider {
  readonly name = 'fake' as const;
  failOutline = false;
  private readonly inner = new FixtureProvider(dir);
  async generate(req: StructuredRequest): Promise<StructuredResponse> {
    if (this.failOutline && req.task === 'outline')
      throw new AiProviderError('quota', 'Daily quota reached');
    return this.inner.generate(req);
  }
}

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('generation-test');
});
afterAll(async () => {
  await generationsSettled();
  await stop();
});

const provider = new SwitchableProvider();
const clock = testClock('2027-01-03T22:00:00.000Z');
const app = makeApp({
  now: clock.now,
  ai: {
    planner: new Planner(provider, {
      model: 'fixture',
      modelLight: 'fixture',
      timeoutMs: 45_000,
      thinking: 'low',
      temperature: 1,
      batchWeeks: { min: 2, max: 4 },
    }),
    provider: 'fake',
    quotas: { generations: 100, requests: 1000 },
    burst: { windowMs: 60_000, limit: 1000 },
  },
});
const PROMPT_A =
  'I want to learn cybersecurity from beginner to job-ready in 6 months. I can study 2 hours per day on weekdays.';

async function user(): Promise<Client> {
  const c = client(app);
  await signUp(c);
  return c;
}
const intake = async (c: Client) =>
  (await c.post('/api/ai/intake', { prompt: PROMPT_A }).expect(200)).body.data as {
    id: string;
    status: string;
  };

describe('background generation', () => {
  it('runs outline then first tasks server-side; the draft is waiting when the user comes back', async () => {
    const c = await user();
    const p = await intake(c);
    const started = await c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202);
    expect(started.body.data.generation).toMatchObject({
      state: 'running',
      step: 'outline',
      error: null,
    });

    // Repeated or concurrent starts don't start a second run.
    await Promise.all([
      c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202),
      c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202),
    ]);
    await generationsSettled();

    const done = (await c.get(`/api/ai/proposals/${p.id}`).expect(200)).body.data;
    expect(done).toMatchObject({
      status: 'ready',
      needsTasks: false,
      generation: { state: 'done', step: null },
    });
    expect(done.draft.milestones.length).toBeGreaterThan(0);
    expect(done.draft.generatedThrough).toBeTruthy();
    const calls = await AiUsage.find({ proposalId: new Types.ObjectId(p.id) }).lean();
    expect(calls.filter((u) => u.requestType === 'outline')).toHaveLength(1);
    expect(calls.filter((u) => u.requestType === 'task_batch')).toHaveLength(1);

    // Listed as an in-progress plan until saved.
    const list = (await c.get('/api/ai/proposals').expect(200)).body.data;
    expect(list).toEqual([
      expect.objectContaining({
        id: p.id,
        status: 'ready',
        title: done.draft.title,
        generation: expect.objectContaining({ state: 'done' }),
      }),
    ]);
    // Starting again when everything is generated is a no-op.
    expect(
      (await c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202)).body.data.generation
        .state,
    ).toBe('done');

    // Saving it removes it from the list.
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: p.id,
        revision: done.revision,
        draft: done.draft,
      })
      .expect(201);
    expect((await c.get('/api/ai/proposals').expect(200)).body.data).toEqual([]);
  });

  it('records a failure with a user-facing message; trying again resumes', async () => {
    const c = await user();
    const p = await intake(c);
    provider.failOutline = true;
    await c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202);
    await generationsSettled();
    provider.failOutline = false;
    const failed = (await c.get(`/api/ai/proposals/${p.id}`).expect(200)).body.data;
    expect(failed.generation).toMatchObject({
      state: 'failed',
      error: { code: 'AI_QUOTA_EXCEEDED' },
    });
    expect(failed.generation.error.message).toMatch(/limit/i);
    expect(failed.draft).toBeNull();

    await c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202);
    await generationsSettled();
    expect((await c.get(`/api/ai/proposals/${p.id}`).expect(200)).body.data.generation.state).toBe(
      'done',
    );
  });

  it('a run with no progress for 3 minutes is reported as interrupted and can be restarted', async () => {
    const c = await user();
    const p = await intake(c);
    await AiProposal.updateOne(
      { _id: p.id },
      {
        $set: {
          generation: {
            state: 'running',
            step: 'outline',
            startedAt: clock.now(),
            updatedAt: clock.now(),
            error: null,
          },
        },
      },
    );
    // Still fresh: a new start does nothing.
    expect(
      (await c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202)).body.data.generation
        .state,
    ).toBe('running');
    await generationsSettled();
    expect(
      await AiUsage.countDocuments({
        proposalId: new Types.ObjectId(p.id),
        requestType: 'outline',
      }),
    ).toBe(0);

    clock.set('2027-01-03T22:04:00.000Z');
    const stale = (await c.get(`/api/ai/proposals/${p.id}`).expect(200)).body.data;
    expect(stale.generation).toMatchObject({ state: 'failed', error: { code: 'INTERRUPTED' } });
    await c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(202);
    await generationsSettled();
    expect((await c.get(`/api/ai/proposals/${p.id}`).expect(200)).body.data.status).toBe('ready');
    clock.set('2027-01-03T22:00:00.000Z');
  });

  it('only the creator can start or see it; questions must be answered first', async () => {
    const c = await user();
    const p = await intake(c);
    const other = await user();
    await other.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(404);
    expect((await other.get('/api/ai/proposals').expect(200)).body.data).toEqual([]);
    await c.post(`/api/ai/proposals/${p.id}/generate`, { extra: 1 }).expect(400);
    await AiProposal.updateOne({ _id: p.id }, { $set: { status: 'clarifying' } });
    await c.post(`/api/ai/proposals/${p.id}/generate`, {}).expect(422);
    await c.post(`/api/ai/proposals/not-an-id/generate`, {}).expect(404);
  });
});
