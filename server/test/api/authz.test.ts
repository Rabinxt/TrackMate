/**
 * Authorization matrix (DATABASE §4): every tracker-scoped route family, for a non-member, a viewer,
 * an editor and an anonymous client. Viewer/editor memberships are inserted directly because the
 * sharing API arrives in Phase 9.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import { TrackerMember } from '../../src/models/index.js';
import { client, makeApp, newTracker, signUp, startDb, type Client } from '../helpers/api.js';

let stop: () => Promise<void>;
const app = makeApp();
let owner: Client;
let stranger: Client;
let viewer: Client;
let editor: Client;
let ids: { tracker: string; section: string; milestone: string; task: string };

beforeAll(async () => {
  stop = await startDb('authz-test');
  owner = client(app);
  stranger = client(app);
  viewer = client(app);
  editor = client(app);
  await signUp(owner);
  await signUp(stranger);
  const v = await signUp(viewer);
  const e = await signUp(editor);
  const t = await newTracker(owner, { title: 'Private plan' });
  const section = (await owner.post(`/api/trackers/${t.id}/sections`, { title: 'S' })).body.data;
  const milestone = (await owner.post(`/api/trackers/${t.id}/milestones`, { title: 'M' })).body
    .data;
  const task = (
    await owner.post(`/api/trackers/${t.id}/tasks`, { title: 'T', dueDate: '2027-01-06' })
  ).body.data;
  ids = { tracker: t.id, section: section.id, milestone: milestone.id, task: task.id };
  await TrackerMember.create([
    { trackerId: new Types.ObjectId(t.id), userId: new Types.ObjectId(v.id), role: 'viewer' },
    { trackerId: new Types.ObjectId(t.id), userId: new Types.ObjectId(e.id), role: 'editor' },
  ]);
});
afterAll(async () => stop());

type Call = [label: string, run: (c: Client) => request.Test];
const reads = (): Call[] => [
  ['GET tracker', (c) => c.get(`/api/trackers/${ids.tracker}`)],
  ['GET progress', (c) => c.get(`/api/trackers/${ids.tracker}/progress`)],
  ['GET sections', (c) => c.get(`/api/trackers/${ids.tracker}/sections`)],
  ['GET milestones', (c) => c.get(`/api/trackers/${ids.tracker}/milestones`)],
  ['GET tasks', (c) => c.get(`/api/trackers/${ids.tracker}/tasks`)],
  ['GET task', (c) => c.get(`/api/tasks/${ids.task}`)],
];
const editorWrites = (): Call[] => [
  ['PATCH tracker title', (c) => c.patch(`/api/trackers/${ids.tracker}`, { title: 'Renamed' })],
  ['POST section', (c) => c.post(`/api/trackers/${ids.tracker}/sections`, { title: 'S2' })],
  ['PATCH section', (c) => c.patch(`/api/sections/${ids.section}`, { title: 'S!' })],
  ['POST milestone', (c) => c.post(`/api/trackers/${ids.tracker}/milestones`, { title: 'M2' })],
  ['PATCH milestone', (c) => c.patch(`/api/milestones/${ids.milestone}`, { title: 'M!' })],
  ['complete milestone', (c) => c.post(`/api/milestones/${ids.milestone}/complete`)],
  ['POST task', (c) => c.post(`/api/trackers/${ids.tracker}/tasks`, { title: 'T2' })],
  ['PATCH task', (c) => c.patch(`/api/tasks/${ids.task}`, { title: 'T!' })],
  ['complete task', (c) => c.post(`/api/tasks/${ids.task}/complete`)],
  ['reopen task', (c) => c.post(`/api/tasks/${ids.task}/reopen`)],
];
const destructive = (): Call[] => [
  ['DELETE task', (c) => c.delete(`/api/tasks/${ids.task}`)],
  ['DELETE milestone', (c) => c.delete(`/api/milestones/${ids.milestone}`)],
  ['DELETE section', (c) => c.delete(`/api/sections/${ids.section}`)],
];
const ownerOnly = (): Call[] => [
  ['PATCH tracker status', (c) => c.patch(`/api/trackers/${ids.tracker}`, { status: 'paused' })],
  [
    'PATCH progress settings',
    (c) => c.patch(`/api/trackers/${ids.tracker}`, { progress: { model: 'milestones' } }),
  ],
  ['DELETE tracker', (c) => c.delete(`/api/trackers/${ids.tracker}`)],
];

describe('non-member: 404 everywhere (no existence leak)', () => {
  it.each(
    [...reads(), ...editorWrites(), ...destructive(), ...ownerOnly()].map(
      ([l, f]) => [l, f] as const,
    ),
  )('%s', async (_l, run) => {
    const res = await run(stranger).expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('does not see the tracker in lists or today', async () => {
    expect((await stranger.get('/api/trackers').expect(200)).body.data).toEqual([]);
    expect((await stranger.get('/api/me/today').expect(200)).body.data.tasks).toEqual([]);
  });

  it('malformed ids are 404 too', async () => {
    await stranger.get('/api/trackers/not-an-id').expect(404);
    await stranger.patch('/api/tasks/123', { title: 'x' }).expect(404);
  });
});

describe('viewer: can read, cannot write (403)', () => {
  it.each(reads().map(([l, f]) => [l, f] as const))('%s → 200', async (_l, run) => {
    await run(viewer).expect(200);
  });
  it.each([...editorWrites(), ...destructive(), ...ownerOnly()].map(([l, f]) => [l, f] as const))(
    '%s → 403',
    async (_l, run) => {
      const res = await run(viewer).expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    },
  );
  it('sees the shared tracker with its role', async () => {
    const list = (await viewer.get('/api/trackers?scope=shared').expect(200)).body.data;
    expect(list.map((t: { id: string; role: string }) => [t.id, t.role])).toEqual([
      [ids.tracker, 'viewer'],
    ]);
    expect((await viewer.get('/api/trackers?scope=mine').expect(200)).body.data).toEqual([]);
  });
});

describe('editor: edits the plan, not owner settings', () => {
  it.each(editorWrites().map(([l, f]) => [l, f] as const))('%s → 2xx', async (_l, run) => {
    const res = await run(editor);
    expect(res.status).toBeLessThan(300);
  });
  it.each(ownerOnly().map(([l, f]) => [l, f] as const))('%s → 403', async (_l, run) => {
    await run(editor).expect(403);
  });
});

describe('owner and anonymous', () => {
  it('owner can do owner-only actions (status, then delete last)', async () => {
    await owner.patch(`/api/trackers/${ids.tracker}`, { status: 'paused' }).expect(200);
    for (const [, run] of destructive()) expect((await run(owner)).status).toBe(204);
    await owner.delete(`/api/trackers/${ids.tracker}`).expect(204);
  });

  it('anonymous requests get 401', async () => {
    const anon = request(app);
    await anon.get(`/api/trackers/${ids.tracker}`).expect(401);
    await anon.get('/api/me/today').expect(401);
    await anon.get(`/api/tasks/${ids.task}`).expect(401);
  });
});
