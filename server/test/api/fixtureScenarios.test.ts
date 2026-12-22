/**
 * The six PROJECT_PLAN §21 prompts end to end through the API with AI_PROVIDER=fake
 * (FixtureProvider replaying the recorded v3 Gemini outputs): intake → outline → tasks → save.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Habit, Milestone, Task, Tracker } from '../../src/models/index.js';
import { FixtureProvider, scenarioFor } from '../../src/services/gemini/fixtureProvider.js';
import { Planner, PROMPT_SET } from '../../src/services/gemini/planner.js';
import { client, makeApp, signUp, startDb, testClock } from '../helpers/api.js';

const dir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/ai/gemini-3.5-flash-lite',
  PROMPT_SET,
);

const PROMPTS: Record<string, string> = {
  A: 'I want to learn cybersecurity from zero. I can study one hour every day. Create a six-month learning roadmap with practical exercises, weekly milestones and daily tasks.',
  B: 'I want to build a 3D open-world game in Unreal Engine. I am working alone and can spend two hours per day. Create a realistic six-month development tracker.',
  C: 'I want to read for 30 minutes every day and track my consistency for 90 days.',
  D: 'I have four months to prepare for IELTS. Create a study tracker covering reading, listening, speaking and writing. I can study one hour daily.',
  E: 'I want to save AUD 5,000 in ten months. Track my contributions and remaining target.',
  F: 'I want to track my game development daily. I want to record development hours, features completed, bugs fixed and what I plan to do tomorrow.',
};

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('fixture-scenarios-test');
});
afterAll(async () => stop());

const clock = testClock('2027-01-03T22:00:00.000Z');
const app = makeApp({
  now: clock.now,
  ai: {
    planner: new Planner(new FixtureProvider(dir), {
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

describe('fixture scenario routing', () => {
  it.each(Object.entries(PROMPTS))('prompt %s routes to its own fixtures', (id, prompt) => {
    expect(scenarioFor(prompt)).toBe(id);
  });
});

describe('§21 prompts A–F: generate, preview, save (fake AI)', () => {
  it.each(Object.entries(PROMPTS))('%s', async (id, prompt) => {
    const c = client(app);
    await signUp(c, { timezone: 'Australia/Sydney' });
    let p = (await c.post('/api/ai/intake', { prompt }).expect(200)).body.data;
    expect(p.status).toBe('draft');
    p = (await c.post(`/api/ai/proposals/${p.id}/outline`, {}).expect(200)).body.data;
    if (p.needsTasks) p = (await c.post(`/api/ai/proposals/${p.id}/tasks`).expect(200)).body.data;
    expect(p.status).toBe('ready');

    const t = (
      await c
        .post('/api/trackers/from-proposal', {
          proposalId: p.id,
          revision: p.revision,
          draft: p.draft,
        })
        .expect(201)
    ).body.data;
    const [milestones, tasks, habits, doc] = await Promise.all([
      Milestone.countDocuments({ trackerId: t.id }),
      Task.countDocuments({ trackerId: t.id }),
      Habit.countDocuments({ trackerId: t.id }),
      Tracker.findById(t.id).lean(),
    ]);
    expect(milestones).toBe(p.draft.milestones.length);
    expect(tasks).toBe(p.draft.tasks.length);
    expect(habits).toBe(p.draft.habits.length);
    if (['A', 'B', 'D'].includes(id)) {
      expect(tasks).toBeGreaterThanOrEqual(14);
      expect(doc!.planning?.generatedThrough).toBeTruthy();
    }
    if (id === 'C') expect(milestones).toBe(0); // habit tracker: no plan (Phase 4 fix)
    if (id === 'E') {
      const metric = doc!.configuration!.metrics.find(
        (m) => m.key === doc!.configuration!.progress!.metricKey,
      )!;
      expect(metric).toMatchObject({
        kind: 'currency',
        currency: 'AUD',
        target: { value: 500_000 },
      }); // minor units
    }
    // The detail page loads for the new tracker.
    await c.get(`/api/trackers/${t.id}`).expect(200);
  });
});
