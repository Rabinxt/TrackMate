import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Session, User } from '../../src/models/index.js';
import { hashToken } from '../../src/services/auth/authService.js';
import { client, makeApp, ORIGIN, signUp, startDb, testClock } from '../helpers/api.js';

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('auth-test');
});
afterAll(async () => stop());

const cookieOf = (res: request.Response) => {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith('tm_session='));
};

describe('register', () => {
  const app = makeApp();

  it('creates the account, signs in with an HTTP-only session cookie, never returns the hash', async () => {
    const c = client(app);
    const res = await c
      .post('/api/auth/register', {
        name: 'Ada',
        username: 'Ada_L',
        email: 'ADA@Example.com',
        password: 'correct horse battery',
        timezone: 'Australia/Sydney',
      })
      .expect(201);
    expect(res.body.data).toMatchObject({
      name: 'Ada',
      username: 'ada_l',
      email: 'ada@example.com',
      timezone: 'Australia/Sydney',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    const cookie = cookieOf(res)!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/); // dev/test over http; production uses __Host- + Secure
    await c.get('/api/auth/me').expect(200);

    const stored = await User.findOne({ email: 'ada@example.com' }).select('+passwordHash').lean();
    expect(stored!.passwordHash).toMatch(/^\$argon2id\$/);
    // Only a hash of the session token is stored.
    const token = cookie.split(';')[0]!.split('=')[1]!;
    expect(await Session.exists({ tokenHash: hashToken(decodeURIComponent(token)) })).toBeTruthy();
    expect(await Session.exists({ tokenHash: token })).toBeFalsy();
  });

  it('rejects duplicate email and username', async () => {
    const c = client(app);
    const { id: _id, ...u } = await signUp(c);
    const dupEmail = await client(app)
      .post('/api/auth/register', { ...u, username: 'someone_else' })
      .expect(409);
    expect(dupEmail.body.error.code).toBe('EMAIL_TAKEN');
    const dupUser = await client(app)
      .post('/api/auth/register', { ...u, email: 'other@example.com' })
      .expect(409);
    expect(dupUser.body.error.code).toBe('USERNAME_TAKEN');
  });

  it('validates input with field errors', async () => {
    const res = await client(app)
      .post('/api/auth/register', {
        name: '',
        username: 'a',
        email: 'nope',
        password: 'short',
        timezone: 'Mars/Base',
      })
      .expect(400);
    expect(Object.keys(res.body.error.fieldErrors).sort()).toEqual([
      'email',
      'name',
      'password',
      'timezone',
      'username',
    ]);
  });

  it('rejects unknown fields (strict bodies)', async () => {
    const c = client(app);
    const res = await c
      .post('/api/auth/register', {
        name: 'X',
        username: 'x_strict',
        email: 'x.strict@example.com',
        password: 'correct horse battery',
        timezone: 'UTC',
        role: 'admin',
      })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('login, logout, sessions', () => {
  const clock = testClock();
  const app = makeApp({ now: clock.now });

  it('uses one generic error for wrong password and unknown email', async () => {
    const u = await signUp(client(app));
    const wrong = await client(app)
      .post('/api/auth/login', { email: u.email, password: 'wrong password!!' })
      .expect(401);
    const unknown = await client(app)
      .post('/api/auth/login', { email: 'nobody@example.com', password: 'whatever123' })
      .expect(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
    expect(wrong.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('logs in, then logout revokes the session server-side (a replayed cookie stops working)', async () => {
    const u = await signUp(client(app));
    const c = client(app);
    const res = await c
      .post('/api/auth/login', { email: u.email.toUpperCase(), password: u.password })
      .expect(200);
    const cookie = cookieOf(res)!.split(';')[0]!;
    await c.get('/api/auth/me').expect(200);
    const out = await c.post('/api/auth/logout').expect(204);
    expect(cookieOf(out)).toMatch(/tm_session=;/);
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
  });

  it('logout-all ends every session of the user', async () => {
    const u = await signUp(client(app));
    const a = client(app);
    const b = client(app);
    await a.post('/api/auth/login', { email: u.email, password: u.password }).expect(200);
    await b.post('/api/auth/login', { email: u.email, password: u.password }).expect(200);
    await a.post('/api/auth/logout-all').expect(204);
    await b.get('/api/auth/me').expect(401);
    await a.get('/api/auth/me').expect(401);
  });

  it('expires sessions after the TTL and refreshes the rolling expiry on use', async () => {
    clock.set('2027-01-06T10:00:00Z');
    const c = client(app);
    await signUp(c);
    clock.advance(2 * 60 * 60_000); // 2 h later: refresh is due
    const refreshed = await c.get('/api/auth/me').expect(200);
    expect(cookieOf(refreshed)).toBeDefined();
    clock.advance(29 * 86_400_000); // still within 30 days of the refresh
    await c.get('/api/auth/me').expect(200);
    clock.advance(31 * 86_400_000); // past expiry
    await c.get('/api/auth/me').expect(401);
  });

  it('requires a session for protected routes', async () => {
    const res = await request(app).get('/api/auth/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    await request(app).get('/api/trackers').expect(401);
  });

  it('updates the profile timezone (validated)', async () => {
    const c = client(app);
    await signUp(c);
    const res = await c.patch('/api/users/me', { timezone: 'Asia/Kathmandu' }).expect(200);
    expect(res.body.data.timezone).toBe('Asia/Kathmandu');
    await c.patch('/api/users/me', { timezone: 'Nowhere/Land' }).expect(400);
  });
});

describe('CSRF protection', () => {
  const app = makeApp();
  const body = { email: 'a@example.com', password: 'whatever123' };

  it('rejects state-changing requests without the X-Requested-With header', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .send(body)
      .expect(403);
    expect(res.body.error.code).toBe('CSRF_REJECTED');
  });

  it('rejects requests from another origin, or with no origin at all', async () => {
    await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .set('X-Requested-With', 'trackmate')
      .send(body)
      .expect(403);
    await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'trackmate')
      .send(body)
      .expect(403);
  });

  it('accepts a matching Referer when Origin is absent, and leaves GETs alone', async () => {
    await request(app)
      .post('/api/auth/login')
      .set('Referer', `${ORIGIN}/login`)
      .set('X-Requested-With', 'trackmate')
      .send(body)
      .expect(401);
    await request(app).get('/api/health').expect(200);
  });
});

describe('rate limiting', () => {
  it('limits login attempts per IP + email', async () => {
    const app = makeApp({
      limits: {
        global: { windowMs: 60_000, limit: 1000 },
        login: { windowMs: 60_000, limit: 2 },
        register: { windowMs: 60_000, limit: 1000 },
        invitations: { windowMs: 60_000, limit: 1000 },
        passwordReset: { windowMs: 60_000, limit: 10_000 },
      },
    });
    const c = client(app);
    const body = { email: 'victim@example.com', password: 'guess-guess-1' };
    await c.post('/api/auth/login', body).expect(401);
    await c.post('/api/auth/login', body).expect(401);
    const limited = await c.post('/api/auth/login', body).expect(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    // A different email from the same IP is a different bucket.
    await c.post('/api/auth/login', { ...body, email: 'other@example.com' }).expect(401);
  });
});

describe('account settings (Phase 6)', () => {
  const app = makeApp();

  it('updates preferences partially and validates them', async () => {
    const c = client(app);
    await signUp(c);
    const me = (await c.get('/api/auth/me').expect(200)).body.data;
    expect(me.preferences).toEqual({ theme: 'system', weekStartsOn: 1 });
    let res = await c.patch('/api/users/me', { preferences: { theme: 'dark' } }).expect(200);
    expect(res.body.data.preferences).toEqual({ theme: 'dark', weekStartsOn: 1 });
    res = await c
      .patch('/api/users/me', { preferences: { weekStartsOn: 7 }, name: 'Ada L' })
      .expect(200);
    expect(res.body.data).toMatchObject({
      name: 'Ada L',
      preferences: { theme: 'dark', weekStartsOn: 7 },
    });
    await c.patch('/api/users/me', { preferences: { theme: 'neon' } }).expect(400);
    await c.patch('/api/users/me', { preferences: { weekStartsOn: 3 } }).expect(400);
    await c.patch('/api/users/me', { preferences: { theme: 'dark', fontSize: 2 } }).expect(400);
    await c.patch('/api/users/me', { timezone: 'Mars/Olympus' }).expect(400);
  });

  it('changes the password, signs out other sessions and keeps this one', async () => {
    const a = client(app);
    const u = await signUp(a, { password: 'old password 123' });
    const b = client(app);
    await b.post('/api/auth/login', { email: u.email, password: 'old password 123' }).expect(200);

    const wrong = await a
      .post('/api/users/me/password', { currentPassword: 'nope', newPassword: 'new password 456' })
      .expect(400);
    expect(wrong.body.error.fieldErrors.currentPassword).toBeTruthy();
    await a
      .post('/api/users/me/password', { currentPassword: 'old password 123', newPassword: 'short' })
      .expect(400);

    const ok = await a
      .post('/api/users/me/password', {
        currentPassword: 'old password 123',
        newPassword: 'new password 456',
      })
      .expect(200);
    expect(ok.body.data).toEqual({ signedOut: 1 });
    await a.get('/api/auth/me').expect(200); // this session survives
    await b.get('/api/auth/me').expect(401); // the other one is gone

    const fresh = client(app);
    await fresh
      .post('/api/auth/login', { email: u.email, password: 'old password 123' })
      .expect(401);
    await fresh
      .post('/api/auth/login', { email: u.email, password: 'new password 456' })
      .expect(200);
    const user = await User.findOne({ email: u.email }).select('+passwordHash').lean();
    expect(user!.passwordHash).not.toContain('new password');
    expect(await Session.countDocuments({ userId: user!._id })).toBe(2);
  });
});
