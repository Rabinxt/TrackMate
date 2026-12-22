/**
 * Phase 9 sharing: invitations by link and by username, roles, leaving, ownership transfer,
 * audit activity, and per-member habit progress.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Invitation } from '../../src/models/index.js';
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
beforeAll(async () => {
  stop = await startDb('sharing-test');
});
afterAll(async () => stop());

const clock = testClock('2027-01-03T22:00:00.000Z'); // Mon 4 Jan, 09:00 Sydney
const app = makeApp({ now: clock.now });

type U = Client & { id: string; username: string; name: string; email: string };
async function user(timezone = 'Australia/Sydney'): Promise<U> {
  const c = client(app);
  const u = await signUp(c, { timezone });
  return Object.assign(c, { id: u.id, username: u.username, name: u.name, email: u.email! });
}
const tokenOf = (url: string) => url.split('/invite/')[1]!;
const checkIn = (c: Client, habitId: string, date: string) =>
  c.agent
    .put(`/api/habits/${habitId}/checkins/${date}`)
    .set('Origin', ORIGIN)
    .set('X-Requested-With', 'trackmate')
    .send({ status: 'done' });

describe('invitation links', () => {
  it('single-use link: preview signed out, accept once, hash stored, audit logged', async () => {
    clock.set('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const t = await newTracker(owner, { title: 'Team plan' });
    const created = (
      await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'editor' }).expect(201)
    ).body.data;
    expect(created.url).toMatch(/^http:\/\/localhost:5173\/invite\/[A-Za-z0-9_-]{43}$/);
    expect(created.invitation).toMatchObject({
      kind: 'link',
      role: 'editor',
      status: 'pending',
      invitee: null,
    });
    const token = tokenOf(created.url);
    // Only the hash is stored.
    const stored = await Invitation.findById(created.invitation.id).lean();
    expect(stored!.tokenHash).not.toContain(token);
    expect(JSON.stringify(stored)).not.toContain(token);

    // Anyone with the link sees a minimal preview, even signed out.
    const preview = (await request(app).get(`/api/invitations/by-token/${token}`).expect(200)).body
      .data;
    expect(preview).toMatchObject({
      trackerTitle: 'Team plan',
      invitedBy: owner.name,
      role: 'editor',
      status: 'pending',
      alreadyMember: false,
    });
    await request(app)
      .post(`/api/invitations/by-token/${token}/accept`)
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'trackmate')
      .expect(401);

    const joiner = await user();
    expect(
      (await joiner.post(`/api/invitations/by-token/${token}/accept`, {}).expect(200)).body.data,
    ).toEqual({ trackerId: t.id });
    expect((await joiner.get(`/api/trackers/${t.id}`).expect(200)).body.data.tracker.role).toBe(
      'editor',
    );
    expect(
      (await joiner.get(`/api/invitations/by-token/${token}`).expect(200)).body.data,
    ).toMatchObject({ status: 'accepted', alreadyMember: true });
    // Single use.
    const late = await user();
    expect(
      (await late.post(`/api/invitations/by-token/${token}/accept`, {}).expect(410)).body.error
        .code,
    ).toBe('INVITATION_UNAVAILABLE');
    await joiner.post(`/api/invitations/by-token/${token}/accept`, {}).expect(409); // already a member

    const actions = (await owner.get(`/api/trackers/${t.id}/activity`).expect(200)).body.data.map(
      (a: { action: string }) => a.action,
    );
    expect(actions).toEqual(expect.arrayContaining(['member.invited', 'member.joined']));
    // Malformed and unknown tokens.
    await request(app).get('/api/invitations/by-token/short').expect(404);
    await request(app)
      .get(`/api/invitations/by-token/${'A'.repeat(43)}`)
      .expect(404);
  });

  it('expires after 7 days; revoked links stop working; only the owner manages invitations', async () => {
    clock.set('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const t = await newTracker(owner);
    const a = (
      await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer' }).expect(201)
    ).body.data;
    const b = (
      await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer' }).expect(201)
    ).body.data;
    const someone = await user();

    await owner.delete(`/api/invitations/${b.invitation.id}`).expect(204);
    await someone.post(`/api/invitations/by-token/${tokenOf(b.url)}/accept`, {}).expect(410);
    await owner.delete(`/api/invitations/${b.invitation.id}`).expect(409);

    clock.set('2027-01-10T22:00:01.000Z'); // 7 days later
    expect(
      (await someone.get(`/api/invitations/by-token/${tokenOf(a.url)}`).expect(200)).body.data
        .status,
    ).toBe('expired');
    await someone.post(`/api/invitations/by-token/${tokenOf(a.url)}/accept`, {}).expect(410);
    const list = (await owner.get(`/api/trackers/${t.id}/invitations`).expect(200)).body.data;
    expect(list.map((i: { status: string }) => i.status).sort()).toEqual(['expired', 'revoked']);

    // Editors can't invite or revoke; strangers see nothing.
    clock.set('2027-01-03T22:00:00.000Z');
    const c = (
      await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'editor' }).expect(201)
    ).body.data;
    const editor = await user();
    await editor.post(`/api/invitations/by-token/${tokenOf(c.url)}/accept`, {}).expect(200);
    await editor.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer' }).expect(403);
    await editor.get(`/api/trackers/${t.id}/invitations`).expect(403);
    await someone.delete(`/api/invitations/${a.invitation.id}`).expect(404);
    await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'owner' }).expect(400);
    await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer', extra: 1 }).expect(400);
  });
});

describe('invitations by username', () => {
  it('only the invitee sees and answers it; validation of the username', async () => {
    clock.set('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const invitee = await user();
    const other = await user();
    const t = await newTracker(owner, { title: 'Reading club' });
    expect(
      (await owner.get(`/api/users/by-username/${invitee.username}`).expect(200)).body.data,
    ).toEqual({ id: invitee.id, name: invitee.name, username: invitee.username });
    await owner.get('/api/users/by-username/nobody_here').expect(404);

    const created = (
      await owner
        .post(`/api/trackers/${t.id}/invitations`, { role: 'viewer', username: invitee.username })
        .expect(201)
    ).body.data;
    expect(created.url).toBeNull();
    expect(created.invitation).toMatchObject({
      kind: 'username',
      invitee: { username: invitee.username },
    });
    await owner
      .post(`/api/trackers/${t.id}/invitations`, { role: 'viewer', username: invitee.username })
      .expect(409);
    await owner
      .post(`/api/trackers/${t.id}/invitations`, { role: 'viewer', username: owner.username })
      .expect(400);
    expect(
      (
        await owner
          .post(`/api/trackers/${t.id}/invitations`, { role: 'viewer', username: 'nobody_here' })
          .expect(400)
      ).body.error.fieldErrors.username,
    ).toBeTruthy();

    expect((await invitee.get('/api/me/invitations').expect(200)).body.data).toEqual([
      expect.objectContaining({
        id: created.invitation.id,
        trackerTitle: 'Reading club',
        role: 'viewer',
      }),
    ]);
    expect((await other.get('/api/me/invitations').expect(200)).body.data).toEqual([]);
    await other.post(`/api/invitations/${created.invitation.id}/accept`, {}).expect(404);
    await invitee.post(`/api/invitations/${created.invitation.id}/accept`, {}).expect(200);
    expect((await invitee.get(`/api/trackers/${t.id}`).expect(200)).body.data.tracker.role).toBe(
      'viewer',
    );
    await owner
      .post(`/api/trackers/${t.id}/invitations`, { role: 'editor', username: invitee.username })
      .expect(409); // already a member

    const second = (
      await owner
        .post(`/api/trackers/${t.id}/invitations`, { role: 'editor', username: other.username })
        .expect(201)
    ).body.data;
    await other.post(`/api/invitations/${second.invitation.id}/decline`, {}).expect(200);
    await other.get(`/api/trackers/${t.id}`).expect(404);
    await other.post(`/api/invitations/${second.invitation.id}/accept`, {}).expect(410);
  });
});

describe('members and roles', () => {
  it('change roles, remove, leave and transfer ownership, with audit', async () => {
    clock.set('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const a = await user();
    const b = await user();
    const t = await newTracker(owner, { title: 'Shared' });
    for (const [u, role] of [
      [a, 'editor'],
      [b, 'viewer'],
    ] as const) {
      const inv = (
        await owner
          .post(`/api/trackers/${t.id}/invitations`, { role, username: u.username })
          .expect(201)
      ).body.data;
      await u.post(`/api/invitations/${inv.invitation.id}/accept`, {}).expect(200);
    }
    const members = (await b.get(`/api/trackers/${t.id}/members`).expect(200)).body.data;
    expect(members.map((m: { role: string; isMe: boolean }) => [m.role, m.isMe])).toEqual([
      ['owner', false],
      ['editor', false],
      ['viewer', true],
    ]);

    // Owner demotes the editor: now read-only.
    await owner.patch(`/api/trackers/${t.id}/members/${a.id}`, { role: 'viewer' }).expect(200);
    await a.post(`/api/trackers/${t.id}/tasks`, { title: 'x' }).expect(403);
    await owner.patch(`/api/trackers/${t.id}/members/${owner.id}`, { role: 'viewer' }).expect(409);
    await a.patch(`/api/trackers/${t.id}/members/${b.id}`, { role: 'editor' }).expect(403);
    await owner.patch(`/api/trackers/${t.id}/members/${a.id}`, { role: 'owner' }).expect(400);

    // Removing a member ends their access (404, no leak).
    await owner.delete(`/api/trackers/${t.id}/members/${a.id}`).expect(204);
    await a.get(`/api/trackers/${t.id}`).expect(404);
    await owner.delete(`/api/trackers/${t.id}/members/${owner.id}`).expect(409);

    // Members can leave; the owner must transfer first.
    await owner.post(`/api/trackers/${t.id}/leave`, {}).expect(409);
    await owner.post(`/api/trackers/${t.id}/transfer`, { userId: b.id }).expect(200);
    expect((await b.get(`/api/trackers/${t.id}`).expect(200)).body.data.tracker).toMatchObject({
      role: 'owner',
      ownerId: b.id,
    });
    expect((await owner.get(`/api/trackers/${t.id}`).expect(200)).body.data.tracker.role).toBe(
      'editor',
    );
    await owner.post(`/api/trackers/${t.id}/leave`, {}).expect(204);
    await owner.get(`/api/trackers/${t.id}`).expect(404);

    const audit = (
      await b.get(`/api/trackers/${t.id}/activity?limit=50`).expect(200)
    ).body.data.map((x: { action: string }) => x.action);
    expect(audit).toEqual(
      expect.arrayContaining([
        'member.role_changed',
        'member.removed',
        'ownership.transferred',
        'member.left',
      ]),
    );
    // Shared trackers appear under "shared" for members, "mine" for the owner.
    const shared = (await b.get('/api/trackers?scope=mine').expect(200)).body.data.map(
      (x: { id: string }) => x.id,
    );
    expect(shared).toContain(t.id);
  });
});

describe('per-member habit progress', () => {
  it('lists each participant; tracker progress pools owner and editors; viewers excluded', async () => {
    clock.set('2027-01-03T22:00:00.000Z'); // Mon 4 Jan in Sydney
    const owner = await user();
    const editor = await user('Europe/London'); // 22:00 on Sun 3 Jan there
    const viewer = await user();
    const t = await newTracker(owner, {
      title: 'Read together',
      category: 'habit',
      startDate: '2027-01-04',
      targetDate: '2027-01-13',
    });
    const habit = (
      await owner
        .post(`/api/trackers/${t.id}/habits`, {
          title: 'Read',
          schedule: { type: 'daily' },
          startDate: '2027-01-04',
        })
        .expect(201)
    ).body.data;
    await owner.patch(`/api/trackers/${t.id}`, { progress: { model: 'habit' } }).expect(200);
    for (const [u, role] of [
      [editor, 'editor'],
      [viewer, 'viewer'],
    ] as const) {
      const inv = (
        await owner
          .post(`/api/trackers/${t.id}/invitations`, { role, username: u.username })
          .expect(201)
      ).body.data;
      await u.post(`/api/invitations/${inv.invitation.id}/accept`, {}).expect(200);
    }
    // Wed 6 Jan 09:00 Sydney = Tue 5 Jan 22:00 London.
    clock.set('2027-01-05T22:00:00.000Z');
    await checkIn(owner, habit.id, '2027-01-04').expect(200);
    await checkIn(owner, habit.id, '2027-01-05').expect(200);
    await checkIn(editor, habit.id, '2027-01-04').expect(200);
    await checkIn(viewer, habit.id, '2027-01-05').expect(403);

    const rows = (await viewer.get(`/api/habits/${habit.id}/members-progress`).expect(200)).body
      .data;
    expect(
      rows.map(
        (r: { name: string; role: string; done: number; total: number; percent: number }) => [
          r.role,
          r.done,
          r.total,
          r.percent,
        ],
      ),
    ).toEqual([
      ['owner', 2, 10, 20],
      ['editor', 1, 10, 10],
    ]);
    // Tracker progress pools both participants: 3 of 20 check-ins.
    const p = (await owner.get(`/api/trackers/${t.id}`).expect(200)).body.data.tracker.progress;
    expect(p).toMatchObject({ completed: 3, eligible: 20, percent: 15 });
    // The editor's own card shows their own streak.
    expect((await editor.get(`/api/habits/${habit.id}/stats`).expect(200)).body.data).toMatchObject(
      { currentStreak: 1, today: '2027-01-05' },
    );

    const stranger = await user();
    await stranger.get(`/api/habits/${habit.id}/members-progress`).expect(404);
  });
});

describe('privacy: no emails in sharing responses', () => {
  it('members, invitations, previews, profiles and member progress show names and usernames only', async () => {
    clock.set('2027-01-03T22:00:00.000Z');
    const owner = await user();
    const editor = await user();
    const invitee = await user();
    const t = await newTracker(owner, { title: 'Private emails' });
    const habit = (
      await owner
        .post(`/api/trackers/${t.id}/habits`, {
          title: 'H',
          schedule: { type: 'daily' },
          startDate: '2027-01-04',
        })
        .expect(201)
    ).body.data;
    const inv = (
      await owner
        .post(`/api/trackers/${t.id}/invitations`, { role: 'editor', username: editor.username })
        .expect(201)
    ).body.data;
    await editor.post(`/api/invitations/${inv.invitation.id}/accept`, {}).expect(200);
    await owner
      .post(`/api/trackers/${t.id}/invitations`, { role: 'viewer', username: invitee.username })
      .expect(201);
    const link = (
      await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer' }).expect(201)
    ).body.data;
    const token = tokenOf(link.url);

    const bodies: [string, unknown][] = [
      ['members (owner)', (await owner.get(`/api/trackers/${t.id}/members`).expect(200)).body],
      ['members (editor)', (await editor.get(`/api/trackers/${t.id}/members`).expect(200)).body],
      [
        'invitations (owner)',
        (await owner.get(`/api/trackers/${t.id}/invitations`).expect(200)).body,
      ],
      ['my invitations', (await invitee.get('/api/me/invitations').expect(200)).body],
      ['invite created', link],
      [
        'preview signed in',
        (await invitee.get(`/api/invitations/by-token/${token}`).expect(200)).body,
      ],
      [
        'preview signed out',
        (await request(app).get(`/api/invitations/by-token/${token}`).expect(200)).body,
      ],
      ['profile', (await editor.get(`/api/users/by-username/${owner.username}`).expect(200)).body],
      [
        'member progress',
        (await editor.get(`/api/habits/${habit.id}/members-progress`).expect(200)).body,
      ],
      ['activity', (await editor.get(`/api/trackers/${t.id}/activity?limit=50`).expect(200)).body],
    ];
    const emails = [owner.email, editor.email, invitee.email];
    const hasEmailKey = (v: unknown): boolean =>
      Array.isArray(v)
        ? v.some(hasEmailKey)
        : !!v &&
          typeof v === 'object' &&
          Object.entries(v).some(([k, x]) => k.toLowerCase().includes('email') || hasEmailKey(x));
    for (const [what, body] of bodies) {
      const json = JSON.stringify(body);
      for (const e of emails) expect(json, `${what} contains an email`).not.toContain(e);
      expect(json, `${what} looks like it contains an email address`).not.toMatch(
        /[\w.+-]+@[\w-]+\.[\w.]+/,
      );
      expect(hasEmailKey(body), `${what} has an email field`).toBe(false);
    }
    // Names and usernames are what people see.
    const members = bodies[0]![1] as { data: { name: string; username: string }[] };
    expect(members.data.map((m) => m.username).sort()).toEqual(
      [editor.username, owner.username].sort(),
    );
  });
});

describe('rate limits on invitation answers', () => {
  it('preview and accept share a small per-IP budget; other routes are unaffected', async () => {
    clock.set('2027-01-03T22:00:00.000Z');
    const limited = makeApp({
      now: clock.now,
      limits: {
        global: { windowMs: 60_000, limit: 10_000 },
        login: { windowMs: 60_000, limit: 10_000 },
        register: { windowMs: 60_000, limit: 10_000 },
        invitations: { windowMs: 60_000, limit: 3 },
        passwordReset: { windowMs: 60_000, limit: 10_000 },
      },
    });
    const owner = client(limited);
    await signUp(owner);
    const t = await newTracker(owner);
    const link = (
      await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer' }).expect(201)
    ).body.data;
    const token = tokenOf(link.url);
    const guess = 'Z'.repeat(43);

    await request(limited).get(`/api/invitations/by-token/${token}`).expect(200);
    await request(limited).get(`/api/invitations/by-token/${guess}`).expect(404); // wrong guesses count too
    const joiner = client(limited);
    await signUp(joiner);
    await joiner.post(`/api/invitations/by-token/${guess}/accept`, {}).expect(404);
    const blocked = await request(limited).get(`/api/invitations/by-token/${token}`).expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['ratelimit-policy'] ?? blocked.headers['ratelimit']).toBeTruthy();
    expect(
      (await joiner.post(`/api/invitations/by-token/${token}/accept`, {}).expect(429)).body.error
        .code,
    ).toBe('RATE_LIMITED');
    await joiner.post('/api/invitations/000000000000000000000000/accept', {}).expect(429);
    // Everything else keeps working.
    await owner.get(`/api/trackers/${t.id}/members`).expect(200);
  });
});
