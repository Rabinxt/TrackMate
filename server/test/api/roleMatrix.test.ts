/**
 * Phase 9 exit criterion: the role matrix (DATABASE §4) for every tracker-scoped route family.
 * Each request is valid, so only authorization can refuse it. Expected: non-members 404, members
 * below the required role 403, others pass authorization (any status other than 401/403/404).
 * Memberships are created through real invitations.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  client,
  makeApp,
  newTracker,
  ORIGIN,
  signUp,
  startDb,
  testClock,
  type Client,
} from '../helpers/api.js';

let stop: () => Promise<void>;
const clock = testClock('2027-01-03T22:00:00.000Z');
const app = makeApp({ now: clock.now });
type Role = 'stranger' | 'viewer' | 'editor' | 'owner';
const c: Record<Role, Client> = {} as Record<Role, Client>;
const id: Record<string, string> = {};

beforeAll(async () => {
  stop = await startDb('role-matrix-test');
  for (const r of ['owner', 'editor', 'viewer', 'stranger'] as Role[]) c[r] = client(app);
  const users: Record<string, { username: string; id: string }> = {};
  for (const r of ['owner', 'editor', 'viewer', 'stranger'] as Role[])
    users[r] = await signUp(c[r]);
  const t = await newTracker(c.owner, {
    title: 'Matrix',
    startDate: '2027-01-01',
    targetDate: '2027-03-01',
  });
  id.tracker = t.id;
  for (const r of ['editor', 'viewer'] as const) {
    const inv = (
      await c.owner
        .post(`/api/trackers/${t.id}/invitations`, { role: r, username: users[r]!.username })
        .expect(201)
    ).body.data;
    await c[r].post(`/api/invitations/${inv.invitation.id}/accept`, {}).expect(200);
  }
  id.section = (
    await c.owner.post(`/api/trackers/${t.id}/sections`, { title: 'S' }).expect(201)
  ).body.data.id;
  id.milestone = (
    await c.owner.post(`/api/trackers/${t.id}/milestones`, { title: 'M' }).expect(201)
  ).body.data.id;
  id.task = (
    await c.owner
      .post(`/api/trackers/${t.id}/tasks`, { title: 'T', dueDate: '2027-01-06' })
      .expect(201)
  ).body.data.id;
  await c.owner
    .post(`/api/trackers/${t.id}/metrics`, { label: 'Minutes', kind: 'duration_minutes' })
    .expect(201);
  id.habit = (
    await c.owner
      .post(`/api/trackers/${t.id}/habits`, {
        title: 'H',
        schedule: { type: 'daily' },
        startDate: '2027-01-01',
      })
      .expect(201)
  ).body.data.id;
  id.entry = (
    await c.owner
      .post(`/api/trackers/${t.id}/entries`, {
        date: '2027-01-03',
        values: [{ metric: 'minutes', value: 10 }],
      })
      .expect(201)
  ).body.data.id;
  id.note = (
    await c.owner.post(`/api/trackers/${t.id}/notes`, { content: 'owner note' }).expect(201)
  ).body.data.id;
  id.invitation = (
    await c.owner.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer' }).expect(201)
  ).body.data.invitation.id;
  id.editorUser = users.editor!.id;
  id.viewerUser = users.viewer!.id;
});
afterAll(async () => stop());

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Case {
  family: string;
  method: Method;
  path: () => string;
  body?: object;
  /** Lowest role that passes authorization. */
  min: Exclude<Role, 'stranger'>;
  /** Destructive for the owner: only check that lower roles are refused. */
  ownerSkip?: boolean;
}
const T = () => `/api/trackers/${id.tracker}`;
const CASES: Case[] = [
  { family: 'tracker', method: 'get', path: T, min: 'viewer' },
  { family: 'tracker', method: 'get', path: () => `${T()}/progress`, min: 'viewer' },
  { family: 'tracker', method: 'patch', path: T, body: { title: 'Matrix plan' }, min: 'editor' },
  {
    family: 'tracker settings',
    method: 'patch',
    path: T,
    body: { status: 'active' },
    min: 'owner',
  },
  { family: 'tracker', method: 'delete', path: T, min: 'owner', ownerSkip: true },
  { family: 'sections', method: 'get', path: () => `${T()}/sections`, min: 'viewer' },
  {
    family: 'sections',
    method: 'post',
    path: () => `${T()}/sections`,
    body: { title: 'S2' },
    min: 'editor',
  },
  {
    family: 'sections',
    method: 'patch',
    path: () => `/api/sections/${id.section}`,
    body: { title: 'S!' },
    min: 'editor',
  },
  { family: 'milestones', method: 'get', path: () => `${T()}/milestones`, min: 'viewer' },
  {
    family: 'milestones',
    method: 'post',
    path: () => `${T()}/milestones`,
    body: { title: 'M2' },
    min: 'editor',
  },
  {
    family: 'milestones',
    method: 'patch',
    path: () => `/api/milestones/${id.milestone}`,
    body: { title: 'M!' },
    min: 'editor',
  },
  { family: 'tasks', method: 'get', path: () => `${T()}/tasks`, min: 'viewer' },
  {
    family: 'tasks',
    method: 'post',
    path: () => `${T()}/tasks`,
    body: { title: 'T2' },
    min: 'editor',
  },
  {
    family: 'tasks',
    method: 'patch',
    path: () => `/api/tasks/${id.task}`,
    body: { priority: 'high' },
    min: 'editor',
  },
  {
    family: 'tasks',
    method: 'post',
    path: () => `/api/tasks/${id.task}/reopen`,
    body: {},
    min: 'editor',
  },
  { family: 'habits', method: 'get', path: () => `/api/habits/${id.habit}/stats`, min: 'viewer' },
  {
    family: 'habits',
    method: 'get',
    path: () => `/api/habits/${id.habit}/members-progress`,
    min: 'viewer',
  },
  {
    family: 'check-ins',
    method: 'put',
    path: () => `/api/habits/${id.habit}/checkins/2027-01-04`,
    body: { status: 'done' },
    min: 'editor',
  },
  {
    family: 'habits admin',
    method: 'post',
    path: () => `${T()}/habits`,
    body: { title: 'H2', schedule: { type: 'daily' } },
    min: 'editor',
  },
  {
    family: 'habits admin',
    method: 'patch',
    path: () => `/api/habits/${id.habit}`,
    body: { title: 'H!' },
    min: 'editor',
  },
  {
    family: 'metrics',
    method: 'post',
    path: () => `${T()}/metrics`,
    body: { label: 'Pages', kind: 'count' },
    min: 'owner',
  },
  {
    family: 'metrics',
    method: 'patch',
    path: () => `${T()}/metrics/minutes`,
    body: { label: 'Mins' },
    min: 'owner',
  },
  { family: 'entries', method: 'get', path: () => `${T()}/entries`, min: 'viewer' },
  {
    family: 'entries',
    method: 'post',
    path: () => `${T()}/entries`,
    body: { date: '2027-01-04', values: [{ metric: 'minutes', value: 5 }] },
    min: 'editor',
  },
  { family: 'notes', method: 'get', path: () => `${T()}/notes`, min: 'viewer' },
  {
    family: 'notes',
    method: 'post',
    path: () => `${T()}/notes`,
    body: { content: 'hi' },
    min: 'editor',
  },
  { family: 'activity', method: 'get', path: () => `${T()}/activity`, min: 'viewer' },
  {
    family: 'calendar',
    method: 'get',
    path: () => `/api/me/calendar?from=2027-01-01&to=2027-01-10&trackerId=${id.tracker}`,
    min: 'viewer',
  },
  { family: 'analytics', method: 'get', path: () => `${T()}/analytics?range=7d`, min: 'viewer' },
  {
    family: 'AI assist',
    method: 'post',
    path: () => `${T()}/ai/assist`,
    body: { kind: 'next_steps' },
    min: 'viewer',
  },
  {
    family: 'AI modify',
    method: 'post',
    path: () => `${T()}/ai/modify`,
    body: { preset: 'simplify' },
    min: 'editor',
  },
  {
    family: 'AI next batch',
    method: 'post',
    path: () => `${T()}/ai/task-batch`,
    body: {},
    min: 'editor',
  },
  { family: 'members', method: 'get', path: () => `${T()}/members`, min: 'viewer' },
  {
    family: 'members',
    method: 'patch',
    path: () => `${T()}/members/${id.viewerUser}`,
    body: { role: 'viewer' },
    min: 'owner',
  },
  {
    family: 'members',
    method: 'delete',
    path: () => `${T()}/members/${id.viewerUser}`,
    min: 'owner',
    ownerSkip: true,
  },
  {
    family: 'ownership',
    method: 'post',
    path: () => `${T()}/transfer`,
    body: { userId: '000000000000000000000000' },
    min: 'owner',
    ownerSkip: true,
  },
  { family: 'invitations', method: 'get', path: () => `${T()}/invitations`, min: 'owner' },
  {
    family: 'invitations',
    method: 'post',
    path: () => `${T()}/invitations`,
    body: { role: 'viewer' },
    min: 'owner',
  },
  {
    family: 'invitations',
    method: 'delete',
    path: () => `/api/invitations/${id.invitation}`,
    min: 'owner',
    ownerSkip: true,
  },
];

const rank: Record<Role, number> = { stranger: 0, viewer: 1, editor: 2, owner: 3 };
function call(who: Client, k: Case) {
  const r = who.agent[k.method](k.path())
    .set('Origin', ORIGIN)
    .set('X-Requested-With', 'trackmate');
  return k.body ? r.send(k.body) : r;
}

describe('role matrix: every route family', () => {
  it.each(['stranger', 'viewer', 'editor', 'owner'] as Role[])('as %s', async (role) => {
    const problems: string[] = [];
    for (const k of CASES) {
      if (role === 'owner' && k.ownerSkip) continue;
      // Members-progress and per-entity routes answer 404 for strangers (no existence leak).
      const expected = role === 'stranger' ? 404 : rank[role] < rank[k.min] ? 403 : 'pass';
      const res = await call(c[role], k);
      const ok =
        expected === 'pass' ? ![401, 403, 404].includes(res.status) : res.status === expected;
      if (!ok)
        problems.push(
          `${k.family} ${k.method.toUpperCase()} ${k.path()} → ${res.status} (expected ${expected}) ${res.body?.error?.message ?? ''}`,
        );
    }
    expect(problems).toEqual([]);
  });

  it('notes and entries: only their author (or the owner for entries) can change them', async () => {
    const editorNote = (await c.editor.post(`${T()}/notes`, { content: 'mine' }).expect(201)).body
      .data.id;
    await c.owner.patch(`/api/notes/${editorNote}`, { content: 'x' }).expect(403); // even the owner
    await c.viewer.patch(`/api/notes/${editorNote}`, { content: 'x' }).expect(403);
    await c.stranger.patch(`/api/notes/${editorNote}`, { content: 'x' }).expect(404);
    await c.editor.patch(`/api/notes/${id.note}`, { content: 'x' }).expect(403);
    await c.editor.patch(`/api/notes/${editorNote}`, { content: 'edited' }).expect(200);
    await c.editor.patch(`/api/entries/${id.entry}`, { note: 'x' }).expect(403);
    await c.viewer.delete(`/api/entries/${id.entry}`).expect(403);
    await c.stranger.delete(`/api/entries/${id.entry}`).expect(404);
  });
});
