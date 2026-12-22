/** Phase 10: password reset by email link. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ActivityLog, AuthToken, Session } from '../../src/models/index.js';
import { hashToken } from '../../src/services/auth/authService.js';
import { disabledMailer } from '../../src/services/mail/mailer.js';
import { client, makeApp, ORIGIN, signUp, startDb, testClock, testMailer } from '../helpers/api.js';

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('password-reset-test');
});
afterAll(async () => stop());
beforeEach(() => {
  testMailer.outbox.length = 0;
});

const clock = testClock('2027-01-06T10:00:00.000Z');
const app = makeApp({ now: clock.now });
const H = { Origin: ORIGIN, 'X-Requested-With': 'trackmate' };

/** The reset request finishes after the response; wait for its mail. */
async function mailFor(to: string) {
  for (let i = 0; i < 100; i++) {
    const m = testMailer.outbox.find((x) => x.to === to);
    if (m) return m;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`no mail for ${to}`);
}
const tokenIn = (text: string) => /\/reset-password#([A-Za-z0-9_-]{43})/.exec(text)![1]!;
const forgot = (email: string) =>
  request(app).post('/api/auth/password/forgot').set(H).send({ email });
const reset = (token: string, password: string) =>
  request(app).post('/api/auth/password/reset').set(H).send({ token, password });

describe('password reset', () => {
  it('emails a single-use link; the new password works, the old one and every session stop', async () => {
    clock.set('2027-01-06T10:00:00.000Z');
    const a = client(app);
    const u = await signUp(a);
    const b = client(app); // a second signed-in device
    await b.post('/api/auth/login', { email: u.email, password: u.password }).expect(200);

    const res = await forgot(u.email.toUpperCase()).expect(202);
    expect(res.body.data.message).toMatch(/If an account uses that email/);
    const mail = await mailFor(u.email);
    expect(mail.subject).toBe('Reset your TrackMate password');
    expect(mail.text).toContain(`${ORIGIN}/reset-password#`);
    const token = tokenIn(mail.text);
    // Only the hash is stored.
    const stored = await AuthToken.findOne({ tokenHash: hashToken(token) }).lean();
    expect(stored).toMatchObject({ purpose: 'password_reset', usedAt: null });
    expect(JSON.stringify(await AuthToken.find().lean())).not.toContain(token);

    await reset(token, 'a brand new password').expect(204);
    expect(await Session.countDocuments({ userId: stored!.userId })).toBe(0);
    await a.get('/api/auth/me').expect(401);
    await b.get('/api/auth/me').expect(401);
    await request(app)
      .post('/api/auth/login')
      .set(H)
      .send({ email: u.email, password: u.password })
      .expect(401);
    await request(app)
      .post('/api/auth/login')
      .set(H)
      .send({ email: u.email, password: 'a brand new password' })
      .expect(200);
    // Used once only.
    const again = await reset(token, 'yet another password').expect(400);
    expect(again.body.error.code).toBe('RESET_TOKEN_INVALID');
    expect(
      await ActivityLog.exists({ userId: stored!.userId, action: 'password.reset', audit: true }),
    ).toBeTruthy();
  });

  it('answers the same for unknown emails and sends nothing', async () => {
    const known = await signUp(client(app));
    const a = await forgot('nobody-here@example.com').expect(202);
    const b = await forgot(known.email).expect(202);
    expect(a.body).toEqual(b.body);
    await mailFor(known.email);
    await new Promise((r) => setTimeout(r, 100));
    expect(testMailer.outbox.map((m) => m.to)).toEqual([known.email]);
  });

  it('links expire after an hour, and a newer request replaces the older link', async () => {
    clock.set('2027-01-06T10:00:00.000Z');
    const u = await signUp(client(app));
    await forgot(u.email).expect(202);
    const first = tokenIn((await mailFor(u.email)).text);
    testMailer.outbox.length = 0;
    await forgot(u.email).expect(202);
    const second = tokenIn((await mailFor(u.email)).text);
    expect(second).not.toBe(first);
    expect((await reset(first, 'replaced password!').expect(400)).body.error.code).toBe(
      'RESET_TOKEN_INVALID',
    );
    clock.advance(61 * 60_000);
    expect((await reset(second, 'too late password').expect(400)).body.error.code).toBe(
      'RESET_TOKEN_INVALID',
    );
  });

  it('validates input strictly: weak passwords, malformed tokens, extra keys and operators', async () => {
    await reset('x'.repeat(43), 'short').expect(400);
    await reset('not-a-token', 'long enough password').expect(400);
    await request(app)
      .post('/api/auth/password/reset')
      .set(H)
      .send({ token: { $ne: null }, password: 'long enough password' })
      .expect(400);
    await request(app)
      .post('/api/auth/password/forgot')
      .set(H)
      .send({ email: 'a@example.com', admin: true })
      .expect(400);
    await request(app)
      .post('/api/auth/password/forgot')
      .set(H)
      .send({ email: { $gt: '' } })
      .expect(400);
    // CSRF rules apply too.
    await request(app)
      .post('/api/auth/password/forgot')
      .send({ email: 'a@example.com' })
      .expect(403);
  });

  it('is rate limited: per IP + email for requests, per IP for resets', async () => {
    const limited = makeApp({
      now: clock.now,
      limits: {
        global: { windowMs: 60_000, limit: 10_000 },
        login: { windowMs: 60_000, limit: 10_000 },
        register: { windowMs: 60_000, limit: 10_000 },
        invitations: { windowMs: 60_000, limit: 10_000 },
        passwordReset: { windowMs: 60_000, limit: 2 },
      },
    });
    const post = (path: string, body: object) =>
      request(limited).post(`/api/auth/password/${path}`).set(H).send(body);
    await post('forgot', { email: 'one@example.com' }).expect(202);
    await post('forgot', { email: 'one@example.com' }).expect(202);
    expect((await post('forgot', { email: 'one@example.com' }).expect(429)).body.error.code).toBe(
      'RATE_LIMITED',
    );
    await post('forgot', { email: 'two@example.com' }).expect(202); // a different inbox
    const guess = { token: 'Q'.repeat(43), password: 'long enough password' };
    await post('reset', guess).expect(400);
    await post('reset', guess).expect(400);
    await post('reset', guess).expect(429);
  });

  it('without email configured, says so clearly instead of pretending', async () => {
    const noMail = makeApp({ now: clock.now, mailer: disabledMailer });
    const res = await request(noMail)
      .post('/api/auth/password/forgot')
      .set(H)
      .send({ email: 'someone@example.com' })
      .expect(503);
    expect(res.body.error).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(res.body.error.message).toMatch(/isn't set up on this server/);
  });
});
