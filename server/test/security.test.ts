/** Phase 10 security review: findings fixed here stay fixed. */
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createLogger, redactUrl } from '../src/config/logger.js';
import { client, makeApp, newTracker, ORIGIN, signUp, startDb, testClock } from './helpers/api.js';

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('security-test');
});
afterAll(async () => stop());
const H = { Origin: ORIGIN, 'X-Requested-With': 'trackmate' };
const strictLimits = (login: number) => ({
  global: { windowMs: 60_000, limit: 10_000 },
  login: { windowMs: 60_000, limit: login },
  register: { windowMs: 60_000, limit: 10_000 },
  invitations: { windowMs: 60_000, limit: 10_000 },
  passwordReset: { windowMs: 60_000, limit: 10_000 },
});

describe('logs never contain secrets', () => {
  it('masks tokens in request URLs (invitation links), keeps ids and words', () => {
    const t = 'A'.repeat(20) + '_-' + 'b'.repeat(21);
    expect(redactUrl(`/api/invitations/by-token/${t}`)).toBe(
      '/api/invitations/by-token/[redacted]',
    );
    expect(redactUrl(`/api/invitations/by-token/${t}/accept`)).toBe(
      '/api/invitations/by-token/[redacted]/accept',
    );
    expect(redactUrl(`/invite/${t}?x=1`)).toBe('/invite/[redacted]?x=1');
    expect(redactUrl('/api/trackers/6b2a53334e51d3538f168666/tasks')).toBe(
      '/api/trackers/6b2a53334e51d3538f168666/tasks',
    );
  });

  it('a real request log shows neither the invitation token, the cookie nor the password', async () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _e, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const clock = testClock('2027-01-03T22:00:00.000Z');
    const app = makeApp({ now: clock.now }, createLogger('info', sink));
    const owner = client(app);
    const u = await signUp(owner);
    const t = await newTracker(owner);
    const link = (
      await owner.post(`/api/trackers/${t.id}/invitations`, { role: 'viewer' }).expect(201)
    ).body.data.url as string;
    const token = link.split('/invite/')[1]!;
    await request(app).get(`/api/invitations/by-token/${token}`).expect(200);
    await owner.post(`/api/invitations/by-token/${token}/accept`, {}).expect(409);
    await request(app)
      .post('/api/auth/login')
      .set(H)
      .send({ email: u.email, password: u.password })
      .expect(200);
    const log = lines.join('');
    expect(log).toContain('/api/invitations/by-token/[redacted]');
    expect(log).not.toContain(token);
    expect(log).not.toContain(u.password);
    expect(log).not.toMatch(/tm_session=[A-Za-z0-9_-]{20}/);
  });
});

describe('client IP for rate limits', () => {
  it('ignores X-Forwarded-For unless a proxy is configured, so the header cannot dodge limits', async () => {
    const direct = makeApp({ limits: strictLimits(2) });
    const login = (app: typeof direct, ip: string) =>
      request(app)
        .post('/api/auth/login')
        .set(H)
        .set('X-Forwarded-For', ip)
        .send({ email: 'x@example.com', password: 'wrong password' });
    await login(direct, '10.0.0.1').expect(401);
    await login(direct, '10.0.0.2').expect(401);
    await login(direct, '10.0.0.3').expect(429); // a new fake IP doesn't help

    const proxied = makeApp({ limits: strictLimits(2), trustProxy: 1 });
    await login(proxied, '10.0.0.1').expect(401);
    await login(proxied, '10.0.0.1').expect(401);
    await login(proxied, '10.0.0.1').expect(429);
    await login(proxied, '10.0.0.9').expect(401); // behind a real proxy: per real client
  });
});

describe('change password', () => {
  it('limits guesses at the current password per account', async () => {
    const app = makeApp({ limits: strictLimits(2) });
    const c = client(app);
    await signUp(c);
    const attempt = () =>
      c.post('/api/users/me/password', {
        currentPassword: 'not it at all',
        newPassword: 'whatever password',
      });
    await attempt().expect(400);
    await attempt().expect(400);
    expect((await attempt().expect(429)).body.error.code).toBe('RATE_LIMITED');
  });
});

describe('headers and cookies', () => {
  it('sends security headers on API responses', async () => {
    const res = await request(makeApp()).get('/api/health');
    expect(res.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'self'/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['strict-transport-security']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('production cookies are __Host-, Secure, HttpOnly and SameSite=Lax', async () => {
    const app = makeApp({
      auth: {
        cookieName: '__Host-tm_session',
        cookieSecure: true,
        ttlDays: 30,
        touchIntervalMs: 3_600_000,
      },
    });
    const res = await request(app)
      .post('/api/auth/register')
      .set(H)
      .send({
        name: 'Prod',
        username: `prod_${Date.now() % 100000}`,
        email: `prod${Date.now()}@example.com`,
        password: 'correct horse battery',
        timezone: 'UTC',
      })
      .expect(201);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]!;
    expect(cookie).toMatch(/^__Host-tm_session=/);
    for (const attr of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/'])
      expect(cookie).toContain(attr);
    expect(cookie).not.toMatch(/Domain=/i);
  });
});
