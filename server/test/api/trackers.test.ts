import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import {
  ActivityLog,
  ProgressSnapshot,
  Task,
  Tracker,
  TrackerMember,
} from '../../src/models/index.js';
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
  stop = await startDb('trackers-test');
});
afterAll(async () => stop());

// 2027-01-06T10:00Z is 21:00 on 6 Jan in Sydney (UTC+11).
const clock = testClock('2027-01-06T10:00:00.000Z');
const app = makeApp({ now: clock.now });

async function user(): Promise<Client> {
  const c = client(app);
  await signUp(c, { timezone: 'Australia/Sydney' });
  return c;
}

describe('trackers', () => {
  it('creates a tracker with an owner membership and empty progress', async () => {
    const c = await user();
    const t = await newTracker(c, { targetDate: '2027-03-01', goal: 'Comfortable on the CLI' });
    expect(t).toMatchObject({
      role: 'owner',
      category: 'learning',
      status: 'active',
      progressConfig: { model: 'tasks', skipped: 'incomplete' },
      progress: { percent: 0, isEmpty: true },
    });
    expect(await TrackerMember.countDocuments({ trackerId: t.id, role: 'owner' })).toBe(1);
    expect(await ActivityLog.exists({ trackerId: t.id, action: 'tracker.created' })).toBeTruthy();
  });

  it('validates dates and categories', async () => {
    const c = await user();
    const bad = await c
      .post('/api/trackers', {
        title: 'X',
        category: 'learning',
        startDate: '2027-02-01',
        targetDate: '2027-01-01',
      })
      .expect(400);
    expect(bad.body.error.fieldErrors.targetDate).toBeDefined();
    await c
      .post('/api/trackers', { title: 'X', category: 'gardening', startDate: '2027-02-01' })
      .expect(400);
    await c
      .post('/api/trackers', { title: 'X', category: 'learning', startDate: '2027-02-30' })
      .expect(400);
  });

  it('lists with search, category filter, sorting and cursor pagination', async () => {
    const c = await user();
    await newTracker(c, { title: 'Alpha linux' });
    await newTracker(c, { title: 'Beta python', category: 'project' });
    await newTracker(c, { title: 'Gamma linux' });
    const search = await c.get('/api/trackers?q=LINUX&sort=title').expect(200);
    expect(search.body.data.map((t: { title: string }) => t.title)).toEqual([
      'Alpha linux',
      'Gamma linux',
    ]);
    const projects = await c.get('/api/trackers?category=project').expect(200);
    expect(projects.body.data).toHaveLength(1);
    const p1 = await c.get('/api/trackers?sort=title&limit=2').expect(200);
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.page.nextCursor).toBeTruthy();
    const p2 = await c
      .get(`/api/trackers?sort=title&limit=2&cursor=${p1.body.page.nextCursor}`)
      .expect(200);
    expect(p2.body.data.map((t: { title: string }) => t.title)).toEqual(['Gamma linux']);
    expect(p2.body.page.nextCursor).toBeNull();
    await c.get('/api/trackers?cursor=garbage').expect(400);
  });

  it('updates fields, status and progress settings; rejects models that need later modules', async () => {
    const c = await user();
    const t = await newTracker(c);
    const res = await c
      .patch(`/api/trackers/${t.id}`, {
        title: 'Linux basics',
        status: 'paused',
        progress: { skipped: 'excluded' },
      })
      .expect(200);
    expect(res.body.data).toMatchObject({
      title: 'Linux basics',
      status: 'paused',
      progressConfig: { skipped: 'excluded' },
    });
    await c.patch(`/api/trackers/${t.id}`, { progress: { model: 'habit' } }).expect(400);
    await c.patch(`/api/trackers/${t.id}`, { targetDate: '2026-12-01' }).expect(400); // before start
  });

  it('deletes a tracker and everything in it', async () => {
    const c = await user();
    const t = await newTracker(c);
    await c.post(`/api/trackers/${t.id}/tasks`, { title: 'One' }).expect(201);
    await c.delete(`/api/trackers/${t.id}`).expect(204);
    await c.get(`/api/trackers/${t.id}`).expect(404);
    const id = new Types.ObjectId(t.id);
    expect(await Task.countDocuments({ trackerId: id })).toBe(0);
    expect(await TrackerMember.countDocuments({ trackerId: id })).toBe(0);
    expect(await Tracker.exists({ _id: id })).toBeNull();
  });
});

describe('tasks and progress', () => {
  it('complete and reopen update progress in the response, history and snapshots', async () => {
    const c = await user();
    const t = await newTracker(c);
    const a = (
      await c
        .post(`/api/trackers/${t.id}/tasks`, { title: 'Install a distro', estimatedMinutes: 60 })
        .expect(201)
    ).body.data;
    await c.post(`/api/trackers/${t.id}/tasks`, { title: 'Learn cd and ls' }).expect(201);

    const done = await c.post(`/api/tasks/${a.id}/complete`, { actualMinutes: 45 }).expect(200);
    expect(done.body.data.progress).toMatchObject({
      percent: 50,
      completed: 1,
      eligible: 2,
      isEmpty: false,
    });
    expect(done.body.data.task).toMatchObject({ status: 'completed', actualMinutes: 45 });
    // completedOn is the completer's calendar day: 10:00Z is 21:00 on 6 Jan in Sydney.
    expect(done.body.data.task.completedOn).toBe('2027-01-06');

    const reopened = await c.post(`/api/tasks/${a.id}/reopen`).expect(200);
    expect(reopened.body.data.progress.percent).toBe(0);
    expect(reopened.body.data.task).toMatchObject({
      status: 'not_started',
      completedAt: null,
      completedOn: null,
    });

    const actions = (
      await ActivityLog.find({ 'entity.id': new Types.ObjectId(a.id) })
        .sort({ createdAt: 1 })
        .lean()
    ).map((x) => x.action);
    expect(actions).toEqual(['task.completed', 'task.reopened']);
    const snap = await ProgressSnapshot.findOne({ trackerId: t.id, date: '2027-01-06' }).lean();
    expect(snap).toMatchObject({ percent: 0, eligible: 2 });
    const detail = await c.get(`/api/trackers/${t.id}`).expect(200);
    expect(detail.body.data.tracker.progress.percent).toBe(0);
  });

  it('uses the user timezone for completedOn across midnight', async () => {
    const c = await user();
    const t = await newTracker(c);
    const task = (
      await c.post(`/api/trackers/${t.id}/tasks`, { title: 'Late night study' }).expect(201)
    ).body.data;
    clock.set('2027-01-06T13:30:00.000Z'); // 00:30 on 7 Jan in Sydney, still 6 Jan in UTC
    const res = await c.post(`/api/tasks/${task.id}/complete`).expect(200);
    expect(res.body.data.task.completedOn).toBe('2027-01-07');
    clock.set('2027-01-06T10:00:00.000Z');
  });

  it('skipped counts as incomplete by default, and can be excluded per tracker', async () => {
    const c = await user();
    const t = await newTracker(c);
    const x = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'X' })).body.data;
    const y = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'Y' })).body.data;
    await c.post(`/api/tasks/${x.id}/complete`).expect(200);
    await c.patch(`/api/tasks/${y.id}`, { status: 'skipped' }).expect(200);
    expect((await c.get(`/api/trackers/${t.id}/progress`)).body.data.percent).toBe(50);
    await c.patch(`/api/trackers/${t.id}`, { progress: { skipped: 'excluded' } }).expect(200);
    expect((await c.get(`/api/trackers/${t.id}/progress`)).body.data.percent).toBe(100);
  });

  it('soft-deletes tasks: gone from lists and progress, history kept', async () => {
    const c = await user();
    const t = await newTracker(c);
    const keep = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'Keep' })).body.data;
    const drop = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'Drop' })).body.data;
    await c.post(`/api/tasks/${keep.id}/complete`).expect(200);
    await c.delete(`/api/tasks/${drop.id}`).expect(204);
    await c.get(`/api/tasks/${drop.id}`).expect(404);
    const list = await c.get(`/api/trackers/${t.id}/tasks`).expect(200);
    expect(list.body.data.map((x: { title: string }) => x.title)).toEqual(['Keep']);
    expect((await c.get(`/api/trackers/${t.id}/progress`)).body.data).toMatchObject({
      percent: 100,
      eligible: 1,
    });
    expect(await Task.exists({ _id: drop.id, deletedAt: { $ne: null } })).toBeTruthy();
    expect(
      await ActivityLog.exists({
        action: 'task.deleted',
        'entity.id': new Types.ObjectId(drop.id),
      }),
    ).toBeTruthy();
  });

  it('validates references and dependencies (same tracker, no self, no cycles)', async () => {
    const c = await user();
    const t = await newTracker(c);
    const other = await newTracker(c, { title: 'Other' });
    const foreign = (await c.post(`/api/trackers/${other.id}/tasks`, { title: 'Foreign' })).body
      .data;
    const foreignMilestone = (await c.post(`/api/trackers/${other.id}/milestones`, { title: 'M' }))
      .body.data;
    await c
      .post(`/api/trackers/${t.id}/tasks`, { title: 'Bad dep', dependencies: [foreign.id] })
      .expect(400);
    await c
      .post(`/api/trackers/${t.id}/tasks`, {
        title: 'Bad milestone',
        milestoneId: foreignMilestone.id,
      })
      .expect(400);

    const a = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'A' })).body.data;
    const b = (
      await c.post(`/api/trackers/${t.id}/tasks`, { title: 'B', dependencies: [a.id] }).expect(201)
    ).body.data;
    await c.patch(`/api/tasks/${a.id}`, { dependencies: [a.id] }).expect(400);
    const cycle = await c.patch(`/api/tasks/${a.id}`, { dependencies: [b.id] }).expect(422);
    expect(cycle.body.error.code).toBe('INVALID_STATE');
    // Dependencies on deleted tasks disappear from the view.
    await c.delete(`/api/tasks/${a.id}`).expect(204);
    expect((await c.get(`/api/tasks/${b.id}`)).body.data.dependencies).toEqual([]);
  });

  it('only allows http(s) resource links (no javascript: URLs)', async () => {
    const c = await user();
    const t = await newTracker(c);
    await c
      .post(`/api/trackers/${t.id}/tasks`, {
        title: 'X',
        resources: [{ title: 'evil', url: 'javascript:alert(1)' }],
      })
      .expect(400);
    await c
      .post(`/api/trackers/${t.id}/tasks`, {
        title: 'X',
        resources: [{ title: 'docs', url: 'https://linuxjourney.com' }],
      })
      .expect(201);
  });
});

describe('milestones and sections', () => {
  it('milestone progress, manual completion, and the milestones progress model', async () => {
    const c = await user();
    const t = await newTracker(c);
    const section = (
      await c.post(`/api/trackers/${t.id}/sections`, { title: 'Basics' }).expect(201)
    ).body.data;
    const m1 = (
      await c
        .post(`/api/trackers/${t.id}/milestones`, {
          title: 'Shell',
          sectionId: section.id,
          weight: 3,
        })
        .expect(201)
    ).body.data;
    const m2 = (await c.post(`/api/trackers/${t.id}/milestones`, { title: 'Files' }).expect(201))
      .body.data;
    const t1 = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'cd', milestoneId: m1.id }))
      .body.data;
    await c.post(`/api/trackers/${t.id}/tasks`, { title: 'vim', milestoneId: m2.id });
    await c.post(`/api/tasks/${t1.id}/complete`).expect(200);

    await c.patch(`/api/trackers/${t.id}`, { progress: { model: 'milestones' } }).expect(200);
    const detail = (await c.get(`/api/trackers/${t.id}`).expect(200)).body.data;
    expect(
      detail.milestones.map(
        (m: { title: string; progress: { percent: number; status: string } }) => [
          m.title,
          m.progress.percent,
          m.progress.status,
        ],
      ),
    ).toEqual([
      ['Shell', 100, 'completed'],
      ['Files', 0, 'not_started'],
    ]);
    expect(detail.tracker.progress.percent).toBe(75); // (100×3 + 0×1) / 4
    expect(detail.sections[0].title).toBe('Basics');

    const manual = await c.post(`/api/milestones/${m2.id}/complete`).expect(200);
    expect(manual.body.data.progress).toMatchObject({ percent: 100, status: 'completed' });
    expect((await c.get(`/api/trackers/${t.id}/progress`)).body.data.percent).toBe(100);
    await c.post(`/api/milestones/${m2.id}/reopen`).expect(200);
    expect((await c.get(`/api/trackers/${t.id}/progress`)).body.data.percent).toBe(75);
  });

  it('caps a milestone at 99% until generated tasks cover its range (R1)', async () => {
    const c = await user();
    const t = await newTracker(c, { targetDate: '2027-02-28' });
    const m = (
      await c.post(`/api/trackers/${t.id}/milestones`, { title: 'Week 1-4', dueDate: '2027-01-31' })
    ).body.data;
    const task = (
      await c.post(`/api/trackers/${t.id}/tasks`, { title: 'Only batch-1 task', milestoneId: m.id })
    ).body.data;
    // Simulate an AI-planned tracker whose generated tasks reach only 17 Jan (batches arrive in Phase 4/5).
    await Tracker.updateOne(
      { _id: t.id },
      {
        planning: { generatedThrough: '2027-01-17', batchWeeks: 2 },
        'configuration.progress.model': 'milestones',
      },
    );
    await c.post(`/api/tasks/${task.id}/complete`).expect(200);
    let progress = (await c.get(`/api/trackers/${t.id}/progress`)).body.data;
    expect(progress.milestones[0]).toMatchObject({
      percent: 99,
      capped: true,
      fullyPlanned: false,
    });
    expect(progress.percent).toBe(99);
    // A later batch covers the milestone → it can reach 100.
    await Tracker.updateOne({ _id: t.id }, { 'planning.generatedThrough': '2027-01-31' });
    progress = (await c.get(`/api/trackers/${t.id}/progress`)).body.data;
    expect(progress.milestones[0]).toMatchObject({
      percent: 100,
      capped: false,
      fullyPlanned: true,
    });
  });

  it('deleting a milestone moves or detaches its tasks; deleting a section keeps its milestones', async () => {
    const c = await user();
    const t = await newTracker(c);
    const s = (await c.post(`/api/trackers/${t.id}/sections`, { title: 'S' })).body.data;
    const m1 = (await c.post(`/api/trackers/${t.id}/milestones`, { title: 'M1', sectionId: s.id }))
      .body.data;
    const m2 = (await c.post(`/api/trackers/${t.id}/milestones`, { title: 'M2' })).body.data;
    const task = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'T', milestoneId: m1.id }))
      .body.data;
    await c.delete(`/api/milestones/${m1.id}?moveTasksTo=${m1.id}`).expect(400);
    await c.delete(`/api/milestones/${m1.id}?moveTasksTo=${m2.id}`).expect(204);
    expect((await c.get(`/api/tasks/${task.id}`)).body.data.milestoneId).toBe(m2.id);
    await c.delete(`/api/sections/${s.id}`).expect(204);
    const detail = (await c.get(`/api/trackers/${t.id}`)).body.data;
    expect(detail.sections).toEqual([]);
    expect(detail.milestones.map((m: { title: string }) => m.title)).toEqual(['M2']);
  });
});

describe('GET /api/me/today', () => {
  it("returns tasks due today and overdue (user's timezone), across active trackers only", async () => {
    clock.set('2027-01-06T14:00:00.000Z'); // 01:00 on 7 Jan in Sydney
    const c = await user();
    const t1 = await newTracker(c, { title: 'T1' });
    const t2 = await newTracker(c, { title: 'T2' });
    const paused = await newTracker(c, { title: 'Paused' });
    await c.post(`/api/trackers/${t1.id}/tasks`, { title: 'Due today', dueDate: '2027-01-07' });
    await c.post(`/api/trackers/${t2.id}/tasks`, { title: 'Overdue', dueDate: '2027-01-05' });
    await c.post(`/api/trackers/${t1.id}/tasks`, { title: 'Tomorrow', dueDate: '2027-01-08' });
    await c.post(`/api/trackers/${t1.id}/tasks`, { title: 'No date' });
    const doneTask = (
      await c.post(`/api/trackers/${t1.id}/tasks`, { title: 'Done', dueDate: '2027-01-07' })
    ).body.data;
    await c.post(`/api/tasks/${doneTask.id}/complete`);
    await c.post(`/api/trackers/${paused.id}/tasks`, {
      title: 'Paused task',
      dueDate: '2027-01-07',
    });
    await c.patch(`/api/trackers/${paused.id}`, { status: 'paused' });

    const res = await c.get('/api/me/today').expect(200);
    expect(res.body.data.date).toBe('2027-01-07');
    expect(
      res.body.data.tasks.map(
        (x: { task: { title: string }; overdue: boolean; tracker: { title: string } }) => [
          x.task.title,
          x.overdue,
          x.tracker.title,
        ],
      ),
    ).toEqual([
      ['Overdue', true, 'T2'],
      ['Due today', false, 'T1'],
    ]);
    clock.set('2027-01-06T10:00:00.000Z');
  });
});
