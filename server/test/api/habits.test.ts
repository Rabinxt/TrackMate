/**
 * Phase 5: habit check-ins, streaks (user's timezone), metric logging and habit/metric progress,
 * on the real §21 C, E and F trackers created through the generation flow (recorded AI outputs).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { Entry, TrackerMember } from '../../src/models/index.js';
import { FixtureProvider } from '../../src/services/gemini/fixtureProvider.js';
import { Planner, PROMPT_SET } from '../../src/services/gemini/planner.js';
import { client, makeApp, signUp, startDb, testClock, type Client } from '../helpers/api.js';

const dir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/ai/gemini-3.5-flash-lite',
  PROMPT_SET,
);
const PROMPTS = {
  C: 'I want to read for 30 minutes every day and track my consistency for 90 days.',
  E: 'I want to save AUD 5,000 in ten months. Track my contributions and remaining target.',
  F: 'I want to track my game development daily. I want to record development hours, features completed, bugs fixed and what I plan to do tomorrow.',
};

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('habits-test');
});
afterAll(async () => stop());

// 2027-01-03T22:00Z = Monday 4 Jan, 09:00 in Sydney.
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
const at = (iso: string) => clock.set(iso);

async function scenario(c: Client, id: keyof typeof PROMPTS) {
  let p = (await c.post('/api/ai/intake', { prompt: PROMPTS[id] }).expect(200)).body.data;
  p = (await c.post(`/api/ai/proposals/${p.id}/outline`, {}).expect(200)).body.data;
  const t = (
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: p.id,
        revision: p.revision,
        draft: p.draft,
      })
      .expect(201)
  ).body.data;
  return (await c.get(`/api/trackers/${t.id}`).expect(200)).body.data;
}

async function sydneyUser(): Promise<Client> {
  const c = client(app);
  await signUp(c, { timezone: 'Australia/Sydney' });
  return c;
}

describe('habit check-ins and streaks (C: read 30 minutes a day)', () => {
  it('check in, streaks, skips, misses, undo, progress, and today', async () => {
    at('2027-01-03T22:00:00.000Z');
    const c = await sydneyUser();
    const detail = await scenario(c, 'C');
    const habit = detail.habits[0];
    const metric = habit.metricKeys[0];
    expect(detail.tracker.startDate).toBe('2027-01-04');
    expect(detail.tracker.progress.isEmpty).toBe(true);

    let stats = (await c.get(`/api/habits/${habit.id}/stats`).expect(200)).body.data;
    expect(stats).toMatchObject({
      today: '2027-01-04',
      todayStatus: 'pending',
      currentStreak: 0,
      unit: 'days',
    });
    expect(stats.days).toHaveLength(84);

    // Today shows the habit as due.
    let today = (await c.get('/api/me/today').expect(200)).body.data;
    expect(today.habits).toMatchObject([
      { habitId: habit.id, status: 'pending', target: { value: 30, period: 'day' } },
    ]);

    // Done with 30 minutes; repeating the PUT updates the same check-in (idempotent).
    await c.agent
      .put(`/api/habits/${habit.id}/checkins/2027-01-04`)
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'trackmate')
      .send({ status: 'done', values: [{ metric, value: 30 }] })
      .expect(200);
    const again = await c.agent
      .put(`/api/habits/${habit.id}/checkins/2027-01-04`)
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'trackmate')
      .send({ status: 'done', values: [{ metric, value: 45 }], note: 'Great chapter' })
      .expect(200);
    expect(again.body.data).toMatchObject({
      status: 'done',
      values: [{ metric, value: 45 }],
      note: 'Great chapter',
    });
    expect(await Entry.countDocuments({ habitId: new Types.ObjectId(habit.id) })).toBe(1);

    stats = (await c.get(`/api/habits/${habit.id}/stats`).expect(200)).body.data;
    expect(stats).toMatchObject({ currentStreak: 1, todayStatus: 'done' });
    expect(stats.todayCheckIn.values).toEqual([{ metric, value: 45 }]);
    let progress = (await c.get(`/api/trackers/${detail.tracker.id}/progress`).expect(200)).body
      .data;
    expect(progress.isEmpty).toBe(false);
    expect(progress.percent).toBeGreaterThan(0); // 1 of ~91 days
    today = (await c.get('/api/me/today').expect(200)).body.data;
    expect(today.habits[0]).toMatchObject({ status: 'done', currentStreak: 1 });
    // Metric totals include check-in values.
    const metrics = (await c.get(`/api/trackers/${detail.tracker.id}`).expect(200)).body.data
      .metrics;
    expect(metrics.find((m: { key: string }) => m.key === metric).current).toBe(45);

    // Day 2 done, day 3 skipped (doesn't break), day 4 missed, day 5 today → streak broken but day 5 pending.
    const put = (date: string, body: object) =>
      c.agent
        .put(`/api/habits/${habit.id}/checkins/${date}`)
        .set('Origin', 'http://localhost:5173')
        .set('X-Requested-With', 'trackmate')
        .send(body);
    at('2027-01-05T22:00:00.000Z'); // 6 Jan in Sydney
    await put('2027-01-05', { status: 'done', values: [{ metric, value: 30 }] }).expect(200);
    const skip = await put('2027-01-06', {
      status: 'skipped',
      values: [{ metric, value: 99 }],
    }).expect(200);
    expect(skip.body.data.values).toEqual([]); // skips carry no values
    at('2027-01-07T22:00:00.000Z'); // 8 Jan in Sydney; 7 Jan was missed
    stats = (await c.get(`/api/habits/${habit.id}/stats`).expect(200)).body.data;
    expect(stats).toMatchObject({
      today: '2027-01-08',
      currentStreak: 0,
      longestStreak: 2,
      missed: 1,
      skipped: 1,
      todayStatus: 'pending',
    });
    expect(stats.days.at(-1)).toEqual({ date: '2027-01-08', state: 'pending' });
    expect(stats.days.at(-2)).toEqual({ date: '2027-01-07', state: 'missed' });
    expect(stats.days.at(-3)).toEqual({ date: '2027-01-06', state: 'skipped' });
    await put('2027-01-08', { status: 'done', values: [] }).expect(200);
    expect((await c.get(`/api/habits/${habit.id}/stats`)).body.data).toMatchObject({
      currentStreak: 1,
      longestStreak: 2,
    });

    // Undo today's check-in.
    await c.delete(`/api/habits/${habit.id}/checkins/2027-01-08`).expect(204);
    await c.delete(`/api/habits/${habit.id}/checkins/2027-01-08`).expect(404);
    expect((await c.get(`/api/habits/${habit.id}/stats`)).body.data.todayStatus).toBe('pending');
    progress = (await c.get(`/api/trackers/${detail.tracker.id}/progress`)).body.data;
    expect(progress.completed).toBe(2);
  });

  it('judges "today" in the user’s timezone and refuses future or pre-start days', async () => {
    at('2027-01-03T22:00:00.000Z');
    const c = await sydneyUser();
    const detail = await scenario(c, 'C');
    const habit = detail.habits[0];
    const put = (date: string, body: object = { status: 'done', values: [] }) =>
      c.agent
        .put(`/api/habits/${habit.id}/checkins/${date}`)
        .set('Origin', 'http://localhost:5173')
        .set('X-Requested-With', 'trackmate')
        .send(body);

    at('2027-01-04T12:30:00.000Z'); // 23:30 on 4 Jan in Sydney
    const future = await put('2027-01-05').expect(400);
    expect(future.body.error.fieldErrors.date).toBeDefined();
    at('2027-01-04T13:30:00.000Z'); // 00:30 on 5 Jan in Sydney (still 4 Jan in UTC)
    await put('2027-01-05').expect(200);
    await put('2027-01-03').expect(400); // before the habit started
  });

  it('validates check-in values against the habit’s metrics', async () => {
    at('2027-01-03T22:00:00.000Z');
    const c = await sydneyUser();
    const detail = await scenario(c, 'C');
    const habit = detail.habits[0];
    const metric = habit.metricKeys[0];
    const put = (body: object) =>
      c.agent
        .put(`/api/habits/${habit.id}/checkins/2027-01-04`)
        .set('Origin', 'http://localhost:5173')
        .set('X-Requested-With', 'trackmate')
        .send(body);
    await put({ status: 'done', values: [{ metric: 'nope', value: 1 }] }).expect(400);
    await put({ status: 'done', values: [{ metric, value: 'thirty' }] }).expect(400);
    await put({ status: 'done', values: [{ metric, value: 5000 }] }).expect(400); // > 1440 minutes
    await put({
      status: 'done',
      values: [
        { metric, value: 1 },
        { metric, value: 2 },
      ],
    }).expect(400);
    await put({ status: 'maybe' }).expect(400);
    await put({ status: 'done', extra: 1 }).expect(400);
  });

  it('viewers can see stats but not check in; strangers get 404', async () => {
    at('2027-01-03T22:00:00.000Z');
    const owner = await sydneyUser();
    const detail = await scenario(owner, 'C');
    const habit = detail.habits[0];
    const viewer = client(app);
    const v = await signUp(viewer);
    await TrackerMember.create({
      trackerId: new Types.ObjectId(detail.tracker.id),
      userId: new Types.ObjectId(v.id),
      role: 'viewer',
    });
    const stranger = client(app);
    await signUp(stranger);
    const put = (c: Client) =>
      c.agent
        .put(`/api/habits/${habit.id}/checkins/2027-01-04`)
        .set('Origin', 'http://localhost:5173')
        .set('X-Requested-With', 'trackmate')
        .send({ status: 'done' });
    await viewer.get(`/api/habits/${habit.id}/stats`).expect(200);
    await put(viewer).expect(403);
    await stranger.get(`/api/habits/${habit.id}/stats`).expect(404);
    await put(stranger).expect(404);
    await stranger.get(`/api/trackers/${detail.tracker.id}/entries`).expect(404);
  });
});

describe('metric logging and target progress (E: save AUD 5,000)', () => {
  it('logs contributions in currency, totals them and tracks the target', async () => {
    at('2027-01-03T22:00:00.000Z');
    const c = await sydneyUser();
    const detail = await scenario(c, 'E');
    const key = detail.metrics.find((m: { kind: string }) => m.kind === 'currency').key;
    expect(detail.metrics[0]).toMatchObject({
      currency: 'AUD',
      target: { value: 5000 },
      current: null,
      progress: null,
    });
    expect(detail.tracker.progress.isEmpty).toBe(true);

    const entry = (
      await c
        .post(`/api/trackers/${detail.tracker.id}/entries`, {
          date: '2027-01-04',
          values: [{ metric: key, value: 250.5 }],
          note: 'First pay',
        })
        .expect(201)
    ).body.data;
    expect(entry.values).toEqual([{ metric: key, value: 250.5 }]);
    expect((await Entry.findById(entry.id).lean())!.values[0]!.num).toBe(25050); // minor units

    let d = (await c.get(`/api/trackers/${detail.tracker.id}`).expect(200)).body.data;
    expect(d.metrics[0]).toMatchObject({ current: 250.5, progress: 5 });
    expect(d.tracker.progress).toMatchObject({ percent: 5, isEmpty: false });

    at('2027-01-10T22:00:00.000Z');
    await c
      .post(`/api/trackers/${detail.tracker.id}/entries`, {
        date: '2027-01-11',
        values: [{ metric: key, value: 249.5 }],
      })
      .expect(201);
    d = (await c.get(`/api/trackers/${detail.tracker.id}`)).body.data;
    expect(d.metrics[0]).toMatchObject({ current: 500, progress: 10 });

    const list = (await c.get(`/api/trackers/${detail.tracker.id}/entries`).expect(200)).body;
    expect(list.data.map((e: { date: string }) => e.date)).toEqual(['2027-01-11', '2027-01-04']);
    await c
      .patch(`/api/entries/${entry.id}`, { values: [{ metric: key, value: 750.5 }] })
      .expect(200);
    expect((await c.get(`/api/trackers/${detail.tracker.id}`)).body.data.metrics[0].current).toBe(
      1000,
    );
    await c.delete(`/api/entries/${entry.id}`).expect(204);
    expect((await c.get(`/api/trackers/${detail.tracker.id}/progress`)).body.data.percent).toBe(5);

    // Validation: future dates, before the start, unknown metrics, wrong types, empty values.
    const post = (body: object) => c.post(`/api/trackers/${detail.tracker.id}/entries`, body);
    await post({ date: '2027-01-12', values: [{ metric: key, value: 1 }] }).expect(400); // tomorrow in Sydney
    await post({ date: '2027-01-01', values: [{ metric: key, value: 1 }] }).expect(400); // before start
    await post({ date: '2027-01-11', values: [{ metric: 'nope', value: 1 }] }).expect(400);
    await post({ date: '2027-01-11', values: [{ metric: key, value: '100' }] }).expect(400);
    await post({ date: '2027-01-11', values: [] }).expect(400);
  });

  it('editors change only their own entries; the owner can remove any', async () => {
    at('2027-01-03T22:00:00.000Z');
    const owner = await sydneyUser();
    const detail = await scenario(owner, 'E');
    const key = detail.metrics[0].key;
    const editor = client(app);
    const e = await signUp(editor, { timezone: 'Australia/Sydney' });
    await TrackerMember.create({
      trackerId: new Types.ObjectId(detail.tracker.id),
      userId: new Types.ObjectId(e.id),
      role: 'editor',
    });
    const mine = (
      await editor
        .post(`/api/trackers/${detail.tracker.id}/entries`, {
          date: '2027-01-04',
          values: [{ metric: key, value: 10 }],
        })
        .expect(201)
    ).body.data;
    const owners = (
      await owner
        .post(`/api/trackers/${detail.tracker.id}/entries`, {
          date: '2027-01-04',
          values: [{ metric: key, value: 20 }],
        })
        .expect(201)
    ).body.data;
    await editor.patch(`/api/entries/${owners.id}`, { note: 'x' }).expect(403);
    await editor.delete(`/api/entries/${owners.id}`).expect(403);
    await editor.patch(`/api/entries/${mine.id}`, { note: 'mine' }).expect(200);
    await owner.delete(`/api/entries/${mine.id}`).expect(204);
    // Shared totals include every member's contributions.
    expect(
      (await owner.get(`/api/trackers/${detail.tracker.id}`)).body.data.metrics[0].current,
    ).toBe(20);
  });
});

describe('daily log with several metrics (F: game dev log)', () => {
  it('records numbers and text in one check-in and aggregates the numbers', async () => {
    at('2027-01-03T22:00:00.000Z');
    const c = await sydneyUser();
    const detail = await scenario(c, 'F');
    const habit = detail.habits[0];
    const byKind = (kind: string) =>
      detail.metrics
        .filter((m: { kind: string }) => m.kind === kind)
        .map((m: { key: string }) => m.key);
    const [text] = byKind('text');
    const numbers = detail.metrics
      .filter((m: { kind: string }) => m.kind !== 'text')
      .map((m: { key: string }) => m.key);
    const values = [
      ...numbers.map((k: string, i: number) => ({ metric: k, value: i + 1 })),
      { metric: text, value: 'Fix the jump bug' },
    ];
    const res = await c.agent
      .put(`/api/habits/${habit.id}/checkins/2027-01-04`)
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'trackmate')
      .send({ status: 'done', values })
      .expect(200);
    expect(res.body.data.values).toEqual(values);
    const d = (await c.get(`/api/trackers/${detail.tracker.id}`)).body.data;
    expect(d.metrics.find((m: { key: string }) => m.key === numbers[0]).current).toBe(1);
    expect(d.metrics.find((m: { key: string }) => m.key === text).current).toBeNull();
    expect(d.tracker.progress.isEmpty).toBe(false);
  });
});
