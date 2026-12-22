/**
 * Phase 8 analytics: every number comes from stored facts (snapshots, completion dates, check-ins,
 * entries); nothing is invented for days without data; access rules.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { TrackerMember } from '../../src/models/index.js';
import {
  client,
  makeApp,
  newTracker,
  signUp,
  startDb,
  testClock,
  type Client,
} from '../helpers/api.js';

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('analytics-test');
});
afterAll(async () => stop());

const clock = testClock('2027-01-03T22:00:00.000Z'); // Mon 4 Jan, 09:00 Sydney
const app = makeApp({ now: clock.now });
/** 09:00 Sydney on the given January 2027 day. */
const sydney9am = (day: number) =>
  clock.set(new Date(Date.UTC(2027, 0, day - 1, 22)).toISOString());

async function user(): Promise<Client & { id: string }> {
  const c = client(app);
  const u = await signUp(c, { timezone: 'Australia/Sydney' });
  return Object.assign(c, { id: u.id });
}

describe('tracker analytics', () => {
  it('builds every section from recorded facts only', async () => {
    sydney9am(4);
    const c = await user();
    const t = await newTracker(c, {
      title: 'Linux',
      startDate: '2027-01-04',
      targetDate: '2027-01-24',
    });
    const ms = (
      await c
        .post(`/api/trackers/${t.id}/milestones`, { title: 'Week 1', dueDate: '2027-01-06' })
        .expect(201)
    ).body.data;
    const ms2 = (
      await c
        .post(`/api/trackers/${t.id}/milestones`, { title: 'Week 2', dueDate: '2027-01-13' })
        .expect(201)
    ).body.data;
    const task = async (title: string, extra: Record<string, unknown>) =>
      (await c.post(`/api/trackers/${t.id}/tasks`, { title, ...extra }).expect(201)).body.data;
    const a = await task('A', { milestoneId: ms.id, dueDate: '2027-01-05', estimatedMinutes: 30 });
    const b = await task('B', { milestoneId: ms.id, dueDate: '2027-01-06', estimatedMinutes: 60 });
    const cTask = await task('C', { milestoneId: ms2.id, dueDate: '2027-01-08' });
    await task('D', { milestoneId: ms2.id, dueDate: '2027-01-12' });
    await c
      .post(`/api/trackers/${t.id}/metrics`, {
        label: 'Practice',
        kind: 'duration_minutes',
        aggregation: 'sum',
      })
      .expect(201);
    await c
      .post(`/api/trackers/${t.id}/metrics`, {
        label: 'Saved',
        kind: 'currency',
        currency: 'AUD',
        target: { value: 100, direction: 'increase' },
      })
      .expect(201);
    const habit = (
      await c
        .post(`/api/trackers/${t.id}/habits`, {
          title: 'Type',
          schedule: { type: 'daily' },
          startDate: '2027-01-04',
          metricKeys: ['practice'],
        })
        .expect(201)
    ).body.data;
    const checkIn = (date: string, status = 'done', minutes?: number) =>
      c.agent
        .put(`/api/habits/${habit.id}/checkins/${date}`)
        .set('Origin', 'http://localhost:5173')
        .set('X-Requested-With', 'trackmate')
        .send({ status, values: minutes ? [{ metric: 'practice', value: minutes }] : [] })
        .expect(200);

    // Mon 4: check in 20 min. Tue 5: complete A (40 min actual). Wed 6: skip habit, log A$12.50.
    await checkIn('2027-01-04', 'done', 20);
    sydney9am(5);
    await c.post(`/api/tasks/${a.id}/complete`, { actualMinutes: 40 }).expect(200);
    sydney9am(6);
    await checkIn('2027-01-06', 'skipped');
    await c
      .post(`/api/trackers/${t.id}/entries`, {
        date: '2027-01-06',
        values: [{ metric: 'saved', value: 12.5 }],
      })
      .expect(201);
    // Fri 8: complete B late (due 6th) with 50 min; milestone 1 completes late. Log A$7.50.
    sydney9am(8);
    await c.post(`/api/tasks/${b.id}/complete`, { actualMinutes: 50 }).expect(200);
    await c
      .post(`/api/trackers/${t.id}/entries`, {
        date: '2027-01-08',
        values: [{ metric: 'saved', value: 7.5 }],
      })
      .expect(201);
    // Sun 10: complete C on time? (due 8th → late). Today = Sun 10.
    sydney9am(10);
    await c.post(`/api/tasks/${cTask.id}/complete`, {}).expect(200);

    const an = (await c.get(`/api/trackers/${t.id}/analytics?range=7d`).expect(200)).body.data;
    expect(an.range).toEqual({
      key: '7d',
      from: '2027-01-04',
      to: '2027-01-10',
      today: '2027-01-10',
    });

    // Progress: snapshots on 4th (setup, 0%), 5th (25%), 8th (50%), 10th (75%), carried between.
    expect(an.progress.points.map((p: { percent: number | null }) => p.percent)).toEqual([
      0, 25, 25, 25, 50, 50, 75,
    ]);
    expect(an.progress.firstRecorded).toBe('2027-01-04');
    // Expected: 20-day plan (4th → 24th): day n → n/20.
    expect(an.progress.points.map((p: { expected: number }) => p.expected)).toEqual([
      0, 5, 10, 15, 20, 25, 30,
    ]);

    // Activity by the user's calendar day.
    const act = Object.fromEntries(
      an.activity.days.map((d: { date: string; tasks: number; checkIns: number; logs: number }) => [
        d.date,
        [d.tasks, d.checkIns, d.logs],
      ]),
    );
    expect(act).toMatchObject({
      '2027-01-04': [0, 1, 0],
      '2027-01-05': [1, 0, 0],
      '2027-01-06': [0, 0, 1], // a skip is not a check-in done
      '2027-01-08': [1, 0, 1],
      '2027-01-10': [1, 0, 0],
    });
    // Monday weeks: 4–10 Jan in one week.
    expect(an.activity.weeks).toEqual([
      { weekStart: '2027-01-04', tasks: 3, checkIns: 1, logs: 2 },
    ]);

    // Time: task minutes and minutes logged through the duration metric, separately.
    const time = Object.fromEntries(
      an.time.days.map((d: { date: string; taskMinutes: number; loggedMinutes: number }) => [
        d.date,
        [d.taskMinutes, d.loggedMinutes],
      ]),
    );
    expect(time['2027-01-04']).toEqual([0, 20]);
    expect(time['2027-01-05']).toEqual([40, 0]);
    expect(time['2027-01-08']).toEqual([50, 0]);
    expect(an.time.estimates).toEqual({ tasks: 2, estimated: 90, actual: 90 });

    expect(an.summary).toEqual({
      tasksCompleted: 3,
      tasksCompletedTotal: 3,
      onTimeRate: 33.3, // A on time; B and C late
      taskMinutes: 90,
      loggedMinutes: 20,
      checkInsDone: 1,
      activeDays: 5,
    });

    // Milestones: Week 1 completed on the 8th, after its due date (6th).
    expect(an.milestones).toEqual([
      expect.objectContaining({
        title: 'Week 1',
        status: 'completed',
        percent: 100,
        completedOn: '2027-01-08',
        onTime: false,
      }),
      expect.objectContaining({
        title: 'Week 2',
        status: 'in_progress',
        percent: 50,
        completedOn: null,
        onTime: null,
      }),
    ]);

    // Metrics: running totals in display units (currency), target in display units.
    const saved = an.metrics.find((m: { key: string }) => m.key === 'saved');
    expect(saved).toMatchObject({
      series: 'total',
      target: 100,
      points: [
        { date: '2027-01-06', value: 12.5 },
        { date: '2027-01-08', value: 20 },
      ],
    });
    const practice = an.metrics.find((m: { key: string }) => m.key === 'practice');
    expect(practice.points).toEqual([{ date: '2027-01-04', value: 20 }]);

    // Habit heatmap: 26 weeks of days; states by the schedule in force.
    const h = an.habits[0];
    expect(h.days).toHaveLength(182);
    const st = Object.fromEntries(
      h.days.map((d: { date: string; state: string }) => [d.date, d.state]),
    );
    expect([
      st['2027-01-03'],
      st['2027-01-04'],
      st['2027-01-05'],
      st['2027-01-06'],
      st['2027-01-10'],
    ]).toEqual(['before_start', 'done', 'missed', 'skipped', 'pending']);
    expect(h).toMatchObject({ unit: 'days', currentStreak: 0, longestStreak: 1 });
  });

  it('an empty tracker has zeros and no invented history; access and validation', async () => {
    sydney9am(10);
    const c = await user();
    const t = await newTracker(c, { title: 'Empty', startDate: '2027-01-10' });
    const an = (await c.get(`/api/trackers/${t.id}/analytics?range=30d`).expect(200)).body.data;
    expect(an.range.from).toBe('2026-12-12');
    // Before the tracker existed there is no recorded progress.
    expect(
      an.progress.points
        .filter((p: { percent: number | null }) => p.percent !== null)
        .map((p: { date: string }) => p.date),
    ).toEqual(['2027-01-10']);
    expect(an.progress.points.every((p: { expected: number | null }) => p.expected === null)).toBe(
      true,
    ); // no target date
    expect(an.summary).toMatchObject({
      tasksCompleted: 0,
      onTimeRate: null,
      taskMinutes: 0,
      activeDays: 0,
    });
    expect(an.milestones).toEqual([]);
    expect(an.metrics).toEqual([]);
    expect(an.habits).toEqual([]);
    // "all" starts at the tracker's start date.
    expect(
      (await c.get(`/api/trackers/${t.id}/analytics?range=all`).expect(200)).body.data.range.from,
    ).toBe('2027-01-10');

    await c.get(`/api/trackers/${t.id}/analytics?range=1y`).expect(400);
    await c.get(`/api/trackers/${t.id}/analytics?range=7d&x=1`).expect(400);
    const viewer = await user();
    await TrackerMember.create({
      trackerId: new Types.ObjectId(t.id),
      userId: new Types.ObjectId(viewer.id),
      role: 'viewer',
    });
    await viewer.get(`/api/trackers/${t.id}/analytics`).expect(200);
    const stranger = await user();
    await stranger.get(`/api/trackers/${t.id}/analytics`).expect(404);
  });
});

describe('workspace analytics', () => {
  it('sums activity across the user’s trackers only', async () => {
    sydney9am(4);
    const c = await user();
    const t1 = await newTracker(c, { title: 'One', startDate: '2027-01-01' });
    const t2 = await newTracker(c, { title: 'Two', startDate: '2027-01-01' });
    const x = (await c.post(`/api/trackers/${t1.id}/tasks`, { title: 'x' }).expect(201)).body.data;
    const y = (await c.post(`/api/trackers/${t2.id}/tasks`, { title: 'y' }).expect(201)).body.data;
    await c.post(`/api/tasks/${x.id}/complete`, { actualMinutes: 25 }).expect(200);
    await c
      .post(`/api/trackers/${t1.id}/metrics`, {
        label: 'Practice',
        kind: 'duration_minutes',
        aggregation: 'sum',
      })
      .expect(201);
    await c
      .post(`/api/trackers/${t1.id}/entries`, {
        date: '2027-01-04',
        values: [{ metric: 'practice', value: 15 }],
      })
      .expect(201);
    sydney9am(5);
    await c.post(`/api/tasks/${y.id}/complete`, {}).expect(200);
    const other = await user();
    const t3 = await newTracker(other, { title: 'Not mine', startDate: '2027-01-01' });
    const z = (await other.post(`/api/trackers/${t3.id}/tasks`, { title: 'z' }).expect(201)).body
      .data;
    await other.post(`/api/tasks/${z.id}/complete`, {}).expect(200);

    const w = (await c.get('/api/me/analytics?range=7d').expect(200)).body.data;
    // Logged minutes are their own figure: task time stays 25, never 25 + 15.
    expect(w.summary).toMatchObject({
      tasksCompleted: 2,
      taskMinutes: 25,
      loggedMinutes: 15,
      activeDays: 2,
    });
    expect(w.trackers.map((t: { title: string }) => t.title).sort()).toEqual(['One', 'Two']);
    expect(w.trackers.find((t: { title: string }) => t.title === 'One')).toMatchObject({
      tasksCompleted: 1,
      taskMinutes: 25,
      percent: 100,
    });
    const days = Object.fromEntries(
      w.activity.days.map((d: { date: string; tasks: number }) => [d.date, d.tasks]),
    );
    expect([days['2027-01-04'], days['2027-01-05']]).toEqual([1, 1]);
  });
});
