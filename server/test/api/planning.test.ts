/**
 * Phase 5b: notes, activity feed, manual habit/metric setup, and next-batch task generation
 * (preview → apply, staleness, expiry, access), on real §21 trackers (recorded AI outputs).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { AiProposal, Note, Task, TrackerMember } from '../../src/models/index.js';
import { FixtureProvider } from '../../src/services/gemini/fixtureProvider.js';
import { Planner, PROMPT_SET } from '../../src/services/gemini/planner.js';
import type { StructuredRequest, StructuredResponse } from '../../src/services/gemini/provider.js';
import {
  client,
  makeApp,
  newTracker,
  signUp,
  startDb,
  testClock,
  type Client,
} from '../helpers/api.js';

const dir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/ai/gemini-3.5-flash-lite',
  PROMPT_SET,
);

/**
 * Replays the recorded first batch, moved into the requested window: weeks +shift and milestone
 * mN → m(N+shift) (scenario A has one milestone per week), so later batches validate like real ones.
 */
class ShiftingFixtureProvider extends FixtureProvider {
  inputs: string[] = [];
  override async generate(req: StructuredRequest): Promise<StructuredResponse> {
    const res = await super.generate(req);
    if (req.task !== 'task_batch') return res;
    this.inputs.push(req.input);
    const [, from, to] = (/Generate tasks for weeks (\d+) to (\d+)/.exec(req.input) ?? []).map(
      Number,
    );
    const shift = (from ?? 1) - 1;
    const out = JSON.parse(res.text) as {
      tasks: { tempId: string; week: number; milestoneTempId: string; dependsOn: string[] }[];
    };
    for (const t of out.tasks) {
      t.week += shift;
      t.milestoneTempId = `m${Number(t.milestoneTempId.slice(1)) + shift}`;
    }
    out.tasks = out.tasks.filter((t) => t.week <= (to ?? t.week));
    const kept = new Set(out.tasks.map((t) => t.tempId));
    for (const t of out.tasks) t.dependsOn = t.dependsOn.filter((d) => kept.has(d));
    return { ...res, text: JSON.stringify(out) };
  }
}

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('planning-test');
});
afterAll(async () => stop());

const provider = new ShiftingFixtureProvider(dir);
// 2027-01-03T22:00Z = Monday 4 Jan, 09:00 in Sydney.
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
const at = (iso: string) => clock.set(iso);
const PROMPT_A =
  'I want to learn cybersecurity from beginner to job-ready in 6 months. I can study 2 hours per day on weekdays.';

async function planA(c: Client) {
  let p = (await c.post('/api/ai/intake', { prompt: PROMPT_A }).expect(200)).body.data;
  p = (await c.post(`/api/ai/proposals/${p.id}/outline`, {}).expect(200)).body.data;
  p = (await c.post(`/api/ai/proposals/${p.id}/tasks`, {}).expect(200)).body.data;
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

async function user(): Promise<Client & { id: string }> {
  const c = client(app);
  const u = await signUp(c, { timezone: 'Australia/Sydney' });
  return Object.assign(c, { id: u.id });
}

async function addMember(trackerId: string, userId: string, role: 'editor' | 'viewer') {
  await TrackerMember.create({
    trackerId: new Types.ObjectId(trackerId),
    userId: new Types.ObjectId(userId),
    role,
  });
}

describe('notes', () => {
  it('create, list, search, edit and delete; only the author changes a note', async () => {
    at('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const t = await newTracker(owner);
    const task = (
      await owner.post(`/api/trackers/${t.id}/tasks`, { title: 'Install Ubuntu' }).expect(201)
    ).body.data;

    const n1 = (
      await owner
        .post(`/api/trackers/${t.id}/notes`, {
          title: 'Setup',
          content: '# Day 1\nUsed **VirtualBox**',
          taskId: task.id,
        })
        .expect(201)
    ).body.data;
    expect(n1).toMatchObject({
      title: 'Setup',
      taskId: task.id,
      mine: true,
      content: '# Day 1\nUsed **VirtualBox**',
    });
    await owner.post(`/api/trackers/${t.id}/notes`, { content: 'Grep cheatsheet' }).expect(201);

    let list = (await owner.get(`/api/trackers/${t.id}/notes`).expect(200)).body;
    expect(list.data.map((n: { content: string }) => n.content)).toEqual([
      'Grep cheatsheet',
      '# Day 1\nUsed **VirtualBox**',
    ]);
    // Search matches title or content, case-insensitively; regex characters are literal.
    list = (await owner.get(`/api/notes?q=virtualbox`).expect(200)).body;
    expect(list.data).toHaveLength(1);
    expect((await owner.get(`/api/notes?q=.*`).expect(200)).body.data).toHaveLength(0);
    expect((await owner.get(`/api/notes?taskId=${task.id}`).expect(200)).body.data).toHaveLength(1);

    // An editor can add notes but cannot edit or delete the owner's note.
    const editor = await user();
    await addMember(t.id, editor.id, 'editor');
    await editor.post(`/api/trackers/${t.id}/notes`, { content: 'Editor note' }).expect(201);
    await editor.patch(`/api/notes/${n1.id}`, { content: 'overwritten' }).expect(403);
    await editor.delete(`/api/notes/${n1.id}`).expect(403);
    const seen = (await editor.get(`/api/trackers/${t.id}/notes`).expect(200)).body.data;
    expect(seen.find((n: { id: string }) => n.id === n1.id)).toMatchObject({ mine: false });

    // Viewers read but cannot write; strangers see nothing (404).
    const viewer = await user();
    await addMember(t.id, viewer.id, 'viewer');
    expect((await viewer.get(`/api/trackers/${t.id}/notes`).expect(200)).body.data).toHaveLength(3);
    await viewer.post(`/api/trackers/${t.id}/notes`, { content: 'x' }).expect(403);
    const stranger = await user();
    await stranger.get(`/api/trackers/${t.id}/notes`).expect(404);
    await stranger.patch(`/api/notes/${n1.id}`, { content: 'x' }).expect(404);
    expect((await stranger.get('/api/notes').expect(200)).body.data).toHaveLength(0);

    const edited = (await owner.patch(`/api/notes/${n1.id}`, { content: 'Day 1 done' }).expect(200))
      .body.data;
    expect(edited.content).toBe('Day 1 done');
    await owner.delete(`/api/notes/${n1.id}`).expect(204);
    await owner.delete(`/api/notes/${n1.id}`).expect(404);

    // Validation: strict bodies, a task from another tracker is refused, empty content refused.
    await owner.post(`/api/trackers/${t.id}/notes`, { content: 'x', pinned: true }).expect(400);
    await owner.post(`/api/trackers/${t.id}/notes`, { content: '   ' }).expect(400);
    const other = await newTracker(owner, { title: 'Other' });
    await owner
      .post(`/api/trackers/${other.id}/notes`, { content: 'x', taskId: task.id })
      .expect(400);
    await owner.get('/api/notes?q[$ne]=x').expect(400);

    // Deleting the tracker deletes its notes.
    await owner.delete(`/api/trackers/${t.id}`).expect(204);
    expect(await Note.countDocuments({ trackerId: new Types.ObjectId(t.id) })).toBe(0);
  });
});

describe('activity feed', () => {
  it('tracker activity for members, newest first; personal feed spans trackers', async () => {
    at('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const t = await newTracker(owner);
    const task = (
      await owner.post(`/api/trackers/${t.id}/tasks`, { title: 'Read man pages' }).expect(201)
    ).body.data;
    at('2027-01-03T22:05:00.000Z');
    await owner.post(`/api/tasks/${task.id}/complete`, {}).expect(200);
    at('2027-01-03T22:10:00.000Z');
    await owner.post(`/api/trackers/${t.id}/notes`, { title: 'Notes', content: 'x' }).expect(201);

    const feed = (await owner.get(`/api/trackers/${t.id}/activity`).expect(200)).body;
    const actions = feed.data.map((a: { action: string }) => a.action);
    expect(actions[0]).toBe('note.created');
    expect(actions).toContain('task.completed');
    expect(actions).toContain('tracker.created');
    expect(feed.data[0]).toMatchObject({ description: 'Added a note "Notes"', trackerId: t.id });

    // Paging.
    const p1 = (await owner.get(`/api/trackers/${t.id}/activity?limit=1`).expect(200)).body;
    expect(p1.data).toHaveLength(1);
    expect(p1.page.nextCursor).toBeTruthy();
    const p2 = (
      await owner
        .get(`/api/trackers/${t.id}/activity?limit=1&cursor=${p1.page.nextCursor}`)
        .expect(200)
    ).body;
    expect(p2.data[0].id).not.toBe(p1.data[0].id);

    const viewer = await user();
    await addMember(t.id, viewer.id, 'viewer');
    await viewer.get(`/api/trackers/${t.id}/activity`).expect(200);
    const mine = (await viewer.get('/api/me/activity').expect(200)).body.data;
    expect(mine.some((a: { trackerId: string }) => a.trackerId === t.id)).toBe(true);

    const stranger = await user();
    await stranger.get(`/api/trackers/${t.id}/activity`).expect(404);
    const strangerFeed = (await stranger.get('/api/me/activity').expect(200)).body.data;
    expect(strangerFeed.some((a: { trackerId: string | null }) => a.trackerId === t.id)).toBe(
      false,
    );
    await owner.get(`/api/trackers/${t.id}/activity?limit=500`).expect(400);
  });
});

describe('manual habits and metrics', () => {
  it('a manual tracker gets a metric, a habit, check-ins and habit progress', async () => {
    at('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const t = await newTracker(owner, {
      title: 'Run',
      category: 'fitness',
      targetDate: '2027-01-31',
    });

    // Habit progress needs a habit first.
    await owner.patch(`/api/trackers/${t.id}`, { progress: { model: 'habit' } }).expect(400);

    const km = (
      await owner
        .post(`/api/trackers/${t.id}/metrics`, {
          label: 'Distance',
          kind: 'number',
          unit: 'km',
          aggregation: 'sum',
        })
        .expect(201)
    ).body.data;
    expect(km).toMatchObject({
      key: 'distance',
      label: 'Distance',
      unit: 'km',
      aggregation: 'sum',
      current: null,
    });
    // Same label again gets a fresh key; an explicit duplicate key is refused.
    expect(
      (
        await owner
          .post(`/api/trackers/${t.id}/metrics`, { label: 'Distance', kind: 'number' })
          .expect(201)
      ).body.data.key,
    ).toBe('distance_2');
    await owner
      .post(`/api/trackers/${t.id}/metrics`, { key: 'distance', label: 'D', kind: 'number' })
      .expect(400);
    await owner
      .post(`/api/trackers/${t.id}/metrics`, {
        label: 'Mood',
        kind: 'text',
        target: { value: 1, direction: 'increase' },
      })
      .expect(400);
    await owner
      .post(`/api/trackers/${t.id}/metrics`, { label: 'Cost', kind: 'currency' })
      .expect(400);

    // Habit validation: unknown metric, target metric not on the habit, bad schedule.
    const base = { title: 'Run', schedule: { type: 'weekdays', weekdays: [1, 3, 5] } };
    await owner.post(`/api/trackers/${t.id}/habits`, { ...base, metricKeys: ['nope'] }).expect(400);
    await owner
      .post(`/api/trackers/${t.id}/habits`, {
        ...base,
        target: { metricKey: 'distance', value: 5, period: 'day' },
      })
      .expect(400);
    await owner
      .post(`/api/trackers/${t.id}/habits`, { title: 'Run', schedule: { type: 'weekdays' } })
      .expect(400);
    await owner.post(`/api/trackers/${t.id}/habits`, { ...base, colour: 'red' }).expect(400);

    const habit = (
      await owner
        .post(`/api/trackers/${t.id}/habits`, {
          ...base,
          metricKeys: ['distance'],
          target: { metricKey: 'distance', value: 5, period: 'day' },
        })
        .expect(201)
    ).body.data;
    expect(habit).toMatchObject({
      title: 'Run',
      startDate: '2027-01-04',
      metricKeys: ['distance'],
    });

    // The habit is checkable and appears in today's list.
    await owner.agent
      .put(`/api/habits/${habit.id}/checkins/2027-01-04`)
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'trackmate')
      .send({ status: 'done', values: [{ metric: 'distance', value: 6 }] })
      .expect(200);
    const today = (await owner.get('/api/me/today').expect(200)).body.data;
    expect(today.habits.find((h: { habitId: string }) => h.habitId === habit.id)).toMatchObject({
      status: 'done',
    });

    // Switch the tracker to habit progress: 1 of 12 scheduled days (M/W/F, 4–31 Jan).
    const updated = (
      await owner.patch(`/api/trackers/${t.id}`, { progress: { model: 'habit' } }).expect(200)
    ).body.data;
    expect(updated.progress).toMatchObject({ percent: 8.3, completed: 1 });

    // Edit: Tuesdays and Thursdays instead → 4 Jan is no longer scheduled; progress re-judged.
    const edited = (
      await owner
        .patch(`/api/habits/${habit.id}`, { schedule: { type: 'weekdays', weekdays: [2, 4] } })
        .expect(200)
    ).body.data;
    expect(edited.schedule.weekdays).toEqual([2, 4]);

    // Metrics used by a habit can't be archived; the last habit can't be archived under habit progress.
    await owner.post(`/api/trackers/${t.id}/metrics/distance/archive`, {}).expect(409);
    await owner.post(`/api/habits/${habit.id}/archive`, {}).expect(409);

    // Editors can manage habits but not metrics (tracker configuration is owner-only).
    const editor = await user();
    await addMember(t.id, editor.id, 'editor');
    await editor
      .post(`/api/trackers/${t.id}/metrics`, { label: 'Pace', kind: 'number' })
      .expect(403);
    const h2 = (
      await editor
        .post(`/api/trackers/${t.id}/habits`, { title: 'Stretch', schedule: { type: 'daily' } })
        .expect(201)
    ).body.data;
    await editor.post(`/api/habits/${habit.id}/archive`, {}).expect(204); // h2 remains
    const viewer = await user();
    await addMember(t.id, viewer.id, 'viewer');
    await viewer.patch(`/api/habits/${h2.id}`, { title: 'x' }).expect(403);
    const stranger = await user();
    await stranger.patch(`/api/habits/${h2.id}`, { title: 'x' }).expect(404);
    await stranger
      .post(`/api/trackers/${t.id}/metrics`, { label: 'x', kind: 'number' })
      .expect(404);

    const detail = (await owner.get(`/api/trackers/${t.id}`).expect(200)).body.data;
    expect(detail.habits.map((h: { title: string }) => h.title)).toEqual(['Stretch']);

    // Target progress on a manual tracker: needs a metric with a target.
    await owner
      .patch(`/api/trackers/${t.id}`, {
        progress: { model: 'metric_target', metricKey: 'distance' },
      })
      .expect(400);
    await owner
      .patch(`/api/trackers/${t.id}/metrics/distance`, {
        target: { value: 100, direction: 'increase' },
      })
      .expect(200);
    const target = (
      await owner
        .patch(`/api/trackers/${t.id}`, {
          progress: { model: 'metric_target', metricKey: 'distance' },
        })
        .expect(200)
    ).body.data;
    expect(target.progress).toMatchObject({ percent: 6 }); // 6 of 100 km
    await owner.patch(`/api/trackers/${t.id}/metrics/distance`, { target: null }).expect(409);
  });
});

describe('next-batch task generation', () => {
  it('generates, previews, applies chosen tasks and moves the planned-through date', async () => {
    at('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const detail = await planA(owner);
    const trackerId = detail.tracker.id;
    const before = await Task.countDocuments({ trackerId: new Types.ObjectId(trackerId) });
    expect(detail.plannedThrough).toBe('2027-01-17');

    const batch = (await owner.post(`/api/trackers/${trackerId}/ai/task-batch`, {}).expect(200))
      .body.data;
    expect(batch).toMatchObject({
      status: 'ready',
      window: { from: '2027-01-18', to: '2027-01-31' },
    });
    expect(batch.tasks.length).toBeGreaterThan(5);
    for (const t of batch.tasks) {
      expect(t.dueDate >= '2027-01-18' && t.dueDate <= '2027-01-31', t.dueDate).toBe(true);
      expect(t.milestoneId).toBeTruthy();
    }
    // The model is told how the plan is going.
    expect(provider.inputs.at(-1)).toContain('<progress_so_far>');

    // Nothing is written before approval; the open batch survives a reload.
    expect(await Task.countDocuments({ trackerId: new Types.ObjectId(trackerId) })).toBe(before);
    expect(
      (await owner.get(`/api/trackers/${trackerId}/ai/task-batch`).expect(200)).body.data.id,
    ).toBe(batch.id);

    // Apply all but one, renaming one.
    const [first, dropped, ...rest] = batch.tasks;
    const applied = (
      await owner
        .post(`/api/ai/batches/${batch.id}/apply`, {
          acceptedRefs: [first.ref, ...rest.map((t: { ref: string }) => t.ref)],
          edits: { [first.ref]: { title: 'Renamed task' } },
        })
        .expect(200)
    ).body.data;
    expect(applied).toEqual({ applied: batch.tasks.length - 1, plannedThrough: '2027-01-31' });
    const tasks = await Task.find({
      trackerId: new Types.ObjectId(trackerId),
      'source.batchProposalId': new Types.ObjectId(batch.id),
    }).lean();
    expect(tasks).toHaveLength(batch.tasks.length - 1);
    expect(tasks.map((t) => t.title)).toContain('Renamed task');
    expect(tasks.map((t) => t.title)).not.toContain(dropped.title);
    const after = (await owner.get(`/api/trackers/${trackerId}`).expect(200)).body.data;
    expect(after.plannedThrough).toBe('2027-01-31');

    // Applying twice is refused; the next batch continues from week 5.
    await owner.post(`/api/ai/batches/${batch.id}/apply`, { acceptedRefs: [] }).expect(409);
    const next = (
      await owner.post(`/api/trackers/${trackerId}/ai/task-batch`, { weeks: 1 }).expect(200)
    ).body.data;
    expect(next.window).toEqual({ from: '2027-02-01', to: '2027-02-07' });

    // Planned through 31 Jan is 27 days ahead of 4 Jan: still open. After this batch (7 Feb) it closes
    // until 11 Jan, and the server refuses early requests too.
    expect((await owner.get(`/api/trackers/${trackerId}`).expect(200)).body.data.nextBatch).toEqual(
      {
        status: 'available',
        opensOn: null,
      },
    );
    await owner
      .post(`/api/ai/batches/${next.id}/apply`, {
        acceptedRefs: next.tasks.map((t: { ref: string }) => t.ref),
      })
      .expect(200);
    expect((await owner.get(`/api/trackers/${trackerId}`).expect(200)).body.data.nextBatch).toEqual(
      {
        status: 'too_early',
        opensOn: '2027-01-11',
      },
    );
    const early = await owner.post(`/api/trackers/${trackerId}/ai/task-batch`, {}).expect(422);
    expect(early.body.error.message).toContain('from 2027-01-11');
    at('2027-01-10T13:30:00.000Z'); // 00:30 on 11 Jan in Sydney
    expect(
      (await owner.get(`/api/trackers/${trackerId}`).expect(200)).body.data.nextBatch.status,
    ).toBe('available');
    at('2027-01-03T22:00:00.000Z');

    // Activity records the change.
    const feed = (await owner.get(`/api/trackers/${trackerId}/activity`).expect(200)).body.data;
    expect(feed[0]).toMatchObject({ action: 'plan.changed' });
  });

  it('stale, expired, rejected and unauthorised batches are refused', async () => {
    at('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const detail = await planA(owner);
    const trackerId = detail.tracker.id;

    // Stale: the plan changed (a milestone edit) after generation.
    const b1 = (await owner.post(`/api/trackers/${trackerId}/ai/task-batch`, {}).expect(200)).body
      .data;
    const milestoneId = detail.milestones[0].id;
    await owner.patch(`/api/milestones/${milestoneId}`, { title: 'Renamed milestone' }).expect(200);
    const stale = await owner
      .post(`/api/ai/batches/${b1.id}/apply`, { acceptedRefs: [b1.tasks[0].ref] })
      .expect(409);
    expect(stale.body.error.code).toBe('PROPOSAL_STALE');
    // The failed apply left nothing behind and the batch is still open (the claim rolled back).
    expect(await Task.countDocuments({ 'source.batchProposalId': new Types.ObjectId(b1.id) })).toBe(
      0,
    );
    expect((await AiProposal.findById(b1.id).lean())?.status).toBe('ready');

    // Unknown refs are refused.
    const b2 = (await owner.post(`/api/trackers/${trackerId}/ai/task-batch`, {}).expect(200)).body
      .data;
    await owner.post(`/api/ai/batches/${b2.id}/apply`, { acceptedRefs: ['nope'] }).expect(400);
    await owner.post(`/api/ai/batches/${b2.id}/apply`, { acceptedRefs: [], extra: 1 }).expect(400);

    // Other users can't see or apply it; viewers can't generate.
    const viewer = await user();
    await addMember(trackerId, viewer.id, 'viewer');
    await viewer.post(`/api/trackers/${trackerId}/ai/task-batch`, {}).expect(403);
    await viewer.get(`/api/ai/batches/${b2.id}`).expect(404);
    const stranger = await user();
    await stranger.post(`/api/trackers/${trackerId}/ai/task-batch`, {}).expect(404);
    await stranger.post(`/api/ai/batches/${b2.id}/apply`, { acceptedRefs: [] }).expect(404);

    // Rejected batches can't be applied.
    await owner.post(`/api/ai/batches/${b2.id}/reject`, {}).expect(204);
    await owner.post(`/api/ai/batches/${b2.id}/apply`, { acceptedRefs: [] }).expect(409);

    // Expired (inside the safety margin): 410, nothing written.
    const b3 = (await owner.post(`/api/trackers/${trackerId}/ai/task-batch`, {}).expect(200)).body
      .data;
    at(new Date(new Date(b3.expiresAt).getTime() - 60_000).toISOString());
    const expired = await owner
      .post(`/api/ai/batches/${b3.id}/apply`, { acceptedRefs: [b3.tasks[0].ref] })
      .expect(410);
    expect(expired.body.error.code).toBe('PROPOSAL_EXPIRED');

    // Manual trackers have no AI plan to extend.
    const manual = await newTracker(owner);
    await owner.post(`/api/trackers/${manual.id}/ai/task-batch`, {}).expect(422);
  });
});

describe('habit schedule changes take effect from the change date', () => {
  it('keeps the past under the old schedule for streaks, check-ins and progress', async () => {
    at('2027-01-03T22:00:00.000Z'); // Mon 4 Jan, Sydney
    const owner = await user();
    const t = await newTracker(owner, {
      title: 'Stretch',
      category: 'fitness',
      targetDate: '2027-01-17',
    });
    const habit = (
      await owner
        .post(`/api/trackers/${t.id}/habits`, { title: 'Stretch', schedule: { type: 'daily' } })
        .expect(201)
    ).body.data;
    const put = (date: string, status = 'done') =>
      owner.agent
        .put(`/api/habits/${habit.id}/checkins/${date}`)
        .set('Origin', 'http://localhost:5173')
        .set('X-Requested-With', 'trackmate')
        .send({ status });
    await put('2027-01-04').expect(200);
    await owner.patch(`/api/trackers/${t.id}`, { progress: { model: 'habit' } }).expect(200);

    // Wed 6 Jan: switch to Mon/Wed/Fri. Tue 5 Jan was missed under the daily schedule.
    at('2027-01-05T22:00:00.000Z');
    const mwf = { type: 'weekdays', weekdays: [1, 3, 5] };
    let h = (await owner.patch(`/api/habits/${habit.id}`, { schedule: mwf }).expect(200)).body.data;
    expect(h.schedule.weekdays).toEqual([1, 3, 5]);
    expect(h.scheduleHistory).toEqual([
      {
        effectiveFrom: '2027-01-04',
        schedule: { type: 'daily', weekdays: [], timesPerWeek: null, intervalDays: null },
      },
      {
        effectiveFrom: '2027-01-06',
        schedule: { type: 'weekdays', weekdays: [1, 3, 5], timesPerWeek: null, intervalDays: null },
      },
    ]);
    // A second edit the same day replaces today's version; changing back removes it.
    h = (
      await owner
        .patch(`/api/habits/${habit.id}`, { schedule: { type: 'weekdays', weekdays: [1, 3] } })
        .expect(200)
    ).body.data;
    expect(h.scheduleHistory).toHaveLength(2);
    h = (await owner.patch(`/api/habits/${habit.id}`, { schedule: { type: 'daily' } }).expect(200))
      .body.data;
    expect(h.scheduleHistory).toEqual([]);
    h = (await owner.patch(`/api/habits/${habit.id}`, { schedule: mwf }).expect(200)).body.data;
    expect(h.scheduleHistory).toHaveLength(2);

    await put('2027-01-06').expect(200);
    // Tue 5 Jan was due under the old schedule: a late check-in is still accepted…
    // …but Thu 7 Jan is not due under the new one.
    at('2027-01-08T22:00:00.000Z'); // Sat 9 Jan
    await put('2027-01-07').expect(422);
    await put('2027-01-08').expect(200);

    const stats = (await owner.get(`/api/habits/${habit.id}/stats`).expect(200)).body.data;
    expect(stats).toMatchObject({
      currentStreak: 2,
      longestStreak: 2,
      missed: 1,
      completionRate: 0.75,
    });
    const days = new Map(stats.days.map((d: { date: string; state: string }) => [d.date, d.state]));
    expect(days.get('2027-01-05')).toBe('missed'); // not re-judged as unscheduled
    expect(days.get('2027-01-07')).toBe('not_scheduled');

    // Progress over 4–17 Jan: 4, 5 (daily) + 6, 8, 11, 13, 15 (MWF) = 7 required, 3 done.
    const detail = (await owner.get(`/api/trackers/${t.id}`).expect(200)).body.data;
    expect(detail.tracker.progress).toMatchObject({ completed: 3, eligible: 7, percent: 42.9 });

    // The late check-in for Tue 5 Jan counts.
    await put('2027-01-05').expect(200);
    const after = (await owner.get(`/api/habits/${habit.id}/stats`).expect(200)).body.data;
    expect(after).toMatchObject({ currentStreak: 4, missed: 0 });
  });
});

describe('calendar feed', () => {
  it('tasks due in range across trackers, habit day states, access and limits', async () => {
    at('2027-01-05T22:00:00.000Z'); // Wed 6 Jan, Sydney
    const owner = await user();
    const a = await newTracker(owner, { title: 'Linux', startDate: '2027-01-04' });
    const b = await newTracker(owner, {
      title: 'Run',
      category: 'fitness',
      startDate: '2027-01-04',
    });
    await owner
      .post(`/api/trackers/${a.id}/tasks`, { title: 'Grep', dueDate: '2027-01-07' })
      .expect(201);
    await owner
      .post(`/api/trackers/${a.id}/tasks`, { title: 'Later', dueDate: '2027-03-01' })
      .expect(201);
    await owner
      .post(`/api/trackers/${b.id}/tasks`, { title: 'Buy shoes', dueDate: '2027-01-04' })
      .expect(201);
    const habit = (
      await owner
        .post(`/api/trackers/${b.id}/habits`, {
          title: 'Run',
          schedule: { type: 'weekdays', weekdays: [1, 3, 5] },
          startDate: '2027-01-04',
        })
        .expect(201)
    ).body.data;
    await owner.agent
      .put(`/api/habits/${habit.id}/checkins/2027-01-04`)
      .set('Origin', 'http://localhost:5173')
      .set('X-Requested-With', 'trackmate')
      .send({ status: 'done' })
      .expect(200);

    const cal = (await owner.get('/api/me/calendar?from=2027-01-01&to=2027-01-10').expect(200)).body
      .data;
    expect(cal.today).toBe('2027-01-06');
    expect(
      cal.tasks.map(
        (t: { title: string; trackerTitle: string }) => `${t.trackerTitle}: ${t.title}`,
      ),
    ).toEqual(['Run: Buy shoes', 'Linux: Grep']);
    expect(cal.habits).toEqual([
      expect.objectContaining({
        habitId: habit.id,
        trackerTitle: 'Run',
        days: [
          { date: '2027-01-04', state: 'done' },
          { date: '2027-01-06', state: 'pending' },
          { date: '2027-01-08', state: 'upcoming' },
        ],
      }),
    ]);
    const one = (
      await owner
        .get(`/api/me/calendar?from=2027-01-01&to=2027-01-10&trackerId=${a.id}`)
        .expect(200)
    ).body.data;
    expect(one.tasks).toHaveLength(1);
    expect(one.habits).toHaveLength(0);

    const stranger = await user();
    await stranger
      .get(`/api/me/calendar?from=2027-01-01&to=2027-01-10&trackerId=${a.id}`)
      .expect(404);
    expect(
      (await stranger.get('/api/me/calendar?from=2027-01-01&to=2027-01-10').expect(200)).body.data
        .tasks,
    ).toEqual([]);
    await owner.get('/api/me/calendar?from=2027-01-01&to=2027-04-01').expect(400);
    await owner.get('/api/me/calendar?from=2027-01-10&to=2027-01-01').expect(400);
    await owner.get('/api/me/calendar?from=2027-01-01').expect(400);
    await owner.get('/api/me/calendar?from=2027-01-01&to=2027-01-10&x=1').expect(400);
  });
});

describe('offline AI (fixture provider) for assists and modifications', () => {
  it('produces valid answers from the real context', async () => {
    at('2027-01-05T22:00:00.000Z'); // Wed 6 Jan, Sydney
    const owner = await user();
    const t = await newTracker(owner, {
      title: 'Linux',
      startDate: '2027-01-01',
      targetDate: '2027-03-01',
    });
    const late = (
      await owner
        .post(`/api/trackers/${t.id}/tasks`, {
          title: 'Overdue one',
          dueDate: '2027-01-03',
          estimatedMinutes: 60,
        })
        .expect(201)
    ).body.data;
    await owner
      .post(`/api/trackers/${t.id}/tasks`, {
        title: 'Next one',
        dueDate: '2027-01-08',
        estimatedMinutes: 40,
      })
      .expect(201);

    const assist = (
      await owner
        .post(`/api/trackers/${t.id}/ai/assist`, { kind: 'explain_task', taskId: late.id })
        .expect(200)
    ).body.data;
    expect(assist).toMatchObject({ kind: 'explain_task', title: 'About "Overdue one"' });

    const p = (
      await owner.post(`/api/trackers/${t.id}/ai/modify`, { preset: 'recover_missed' }).expect(200)
    ).body.data;
    expect(p.operations).toEqual([
      expect.objectContaining({
        op: 'update_task',
        before: { dueDate: '2027-01-03' },
        after: { dueDate: '2027-01-07' },
      }),
    ]);
    const simp = (
      await owner.post(`/api/trackers/${t.id}/ai/modify`, { preset: 'simplify' }).expect(200)
    ).body.data;
    expect(
      simp.operations.map((o: { after: { estimatedMinutes: number } }) => o.after.estimatedMinutes),
    ).toEqual([30, 20]);
  });
});
