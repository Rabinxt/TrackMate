/**
 * Regression tests for request-input safety:
 * 1. every request schema is a strict object (unknown keys rejected);
 * 2. no raw req.body / req.query / req.params outside utils/request.ts (source scan + lint rule);
 * 3. NoSQL-operator payloads (`?email[$ne]=x`, `{"email":{"$gt":""}}`) get 400, never reach a query.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  LoginSchema,
  MilestoneCreateSchema,
  MilestoneUpdateSchema,
  RegisterSchema,
  SectionCreateSchema,
  SectionUpdateSchema,
  TaskCompleteSchema,
  TaskCreateSchema,
  TaskListQuerySchema,
  TaskUpdateSchema,
  TrackerCreateSchema,
  TrackerListQuerySchema,
  TrackerUpdateSchema,
  UpdateMeSchema,
} from '@trackmate/shared';
import { Session, User } from '../../src/models/index.js';
import { IdParams, isStrictObject, NoInput, validated } from '../../src/utils/request.js';
import { client, makeApp, newTracker, ORIGIN, signUp, startDb } from '../helpers/api.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverSrc = path.resolve(here, '../../src');
const repoRoot = path.resolve(here, '../../..');

describe('1. strict schemas', () => {
  const REQUEST_SCHEMAS = {
    RegisterSchema,
    LoginSchema,
    UpdateMeSchema,
    TrackerCreateSchema,
    TrackerUpdateSchema,
    TrackerListQuerySchema,
    SectionCreateSchema,
    SectionUpdateSchema,
    MilestoneCreateSchema,
    MilestoneUpdateSchema,
    TaskCreateSchema,
    TaskUpdateSchema,
    TaskCompleteSchema,
    TaskListQuerySchema,
    IdParams,
    NoInput,
  };

  it.each(Object.entries(REQUEST_SCHEMAS))('%s rejects unknown keys', (_name, schema) => {
    expect(isStrictObject(schema)).toBe(true);
  });

  it('isStrictObject distinguishes strict from stripping objects', () => {
    expect(isStrictObject(z.object({ a: z.string() }).strict())).toBe(true);
    expect(isStrictObject(z.strictObject({ a: z.string() }))).toBe(true);
    expect(isStrictObject(z.object({ a: z.string() }))).toBe(false);
    expect(isStrictObject(z.object({ a: z.string() }).passthrough())).toBe(false);
    expect(isStrictObject(z.string())).toBe(false);
  });

  it('validated() refuses non-strict schemas at route definition time', () => {
    expect(() => validated({ body: z.object({ a: z.string() }) }, () => undefined)).toThrow(
      /strict/,
    );
    expect(() => validated({ query: z.object({}) }, () => undefined)).toThrow(/strict/);
    expect(() => validated({ params: z.object({ id: z.string() }) }, () => undefined)).toThrow(
      /strict/,
    );
  });

  it('building the app succeeds, so every route schema passed the strictness check', () => {
    expect(() => makeApp()).not.toThrow();
  });
});

describe('2. no raw request input outside utils/request.ts', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = path.join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });

  it('source scan finds no req.body / req.query / req.params elsewhere', () => {
    const offenders = files(serverSrc)
      .filter((f) => !f.endsWith(path.join('utils', 'request.ts')))
      .flatMap((f) =>
        readFileSync(f, 'utf8')
          .split('\n')
          .map((line, i) => ({ f: path.relative(serverSrc, f), i: i + 1, line }))
          .filter(({ line }) => /\breq(uest)?\s*\.\s*(body|query|params)\b/.test(line)),
      );
    expect(offenders).toEqual([]);
  });

  it('the lint rule flags raw access in server code', async () => {
    const eslint = new ESLint({ cwd: repoRoot });
    const [result] = await eslint.lintText(
      'export const f = (req: { body: unknown }) => req.body;\n',
      {
        filePath: path.join(serverSrc, 'routes', '__lint_probe__.ts'),
      },
    );
    expect(result!.messages.map((m) => m.ruleId)).toContain('no-restricted-syntax');
  });
});

describe('3. operator injection is rejected with 400', () => {
  let stop: () => Promise<void>;
  const app = makeApp();
  const user = { email: 'victim@example.com', password: 'victim password 123' };

  beforeAll(async () => {
    stop = await startDb('input-validation-test');
    await signUp(client(app), { ...user, username: 'victim_user' });
  });
  afterAll(async () => stop());

  const post = (url: string, body: unknown) =>
    request(app)
      .post(url)
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'trackmate')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(body));

  const expect400 = (res: request.Response) => {
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.headers['set-cookie']).toBeUndefined(); // never signed in
  };

  describe('login', () => {
    it.each([
      ['email operator', { email: { $gt: '' }, password: user.password }],
      ['email $ne', { email: { $ne: null }, password: user.password }],
      ['password operator', { email: user.email, password: { $ne: null } }],
      ['email array', { email: [user.email], password: user.password }],
      ['extra operator key', { email: user.email, password: user.password, $where: '1' }],
    ])('%s in body → 400', async (_l, body) => {
      expect400(await post('/api/auth/login', body));
    });

    it('?email[$ne]=x in the query → 400 (login takes no query)', async () => {
      expect400(await post('/api/auth/login?email[$ne]=x', user));
      expect400(await post('/api/auth/login?email=x', user));
    });

    it('the real credentials still work (sanity check)', async () => {
      expect((await post('/api/auth/login', user)).status).toBe(200);
    });
  });

  describe('register', () => {
    const valid = {
      name: 'Eve',
      username: 'eve_x',
      email: 'eve@example.com',
      password: 'eve password 123',
      timezone: 'UTC',
    };
    it.each([
      ['email operator', { ...valid, email: { $gt: '' } }],
      ['username operator', { ...valid, username: { $ne: null } }],
      ['timezone object', { ...valid, timezone: { $regex: '.*' } }],
      ['extra key', { ...valid, passwordHash: 'x' }],
    ])('%s in body → 400', async (_l, body) => {
      expect400(await post('/api/auth/register', body));
    });

    it('?email[$ne]=x in the query → 400', async () => {
      expect400(await post('/api/auth/register?email[$ne]=x', valid));
    });

    it('nothing was created by the rejected attempts', async () => {
      expect(await User.countDocuments({ username: { $in: ['eve_x'] } })).toBe(0);
    });
  });

  describe('tracker list', () => {
    let c: ReturnType<typeof client>;
    beforeAll(async () => {
      c = client(app);
      await signUp(c);
      await newTracker(c, { title: 'Mine' });
    });

    it.each([
      '?email[$ne]=x',
      '?q[$ne]=x',
      '?q[$regex]=.*',
      '?status[$ne]=archived',
      '?scope[$gt]=',
      '?ownerId=someone',
      '?q=a&q=b', // array → not a string
      '?limit[$gt]=0',
    ])('GET /api/trackers%s → 400', async (qs) => {
      const res = await c.get(`/api/trackers${qs}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('a normal search still works', async () => {
      const res = await c.get('/api/trackers?q=Mine&sort=title').expect(200);
      expect(res.body.data).toHaveLength(1);
    });
  });

  describe('other inputs', () => {
    it('rejects operators and unknown keys in bodies, queries and params elsewhere', async () => {
      const c = client(app);
      await signUp(c);
      const t = await newTracker(c);
      const task = (await c.post(`/api/trackers/${t.id}/tasks`, { title: 'T' }).expect(201)).body
        .data;

      await c.patch(`/api/tasks/${task.id}`, { $set: { status: 'completed' } }).expect(400);
      await c.patch(`/api/tasks/${task.id}`, { title: { $ne: '' } }).expect(400);
      await c.post(`/api/trackers/${t.id}/tasks`, { title: 'X', trackerId: 'other' }).expect(400);
      await c.patch(`/api/trackers/${t.id}`, { ownerId: '000000000000000000000000' }).expect(400);
      await c.post(`/api/tasks/${task.id}/complete?force=1`).expect(400);
      await c.post(`/api/tasks/${task.id}/reopen`, { status: 'completed' }).expect(400);
      await c.get(`/api/trackers/${t.id}/tasks?status[$ne]=completed`).expect(400);
      await c.get(`/api/trackers/${t.id}?extra=1`).expect(400);
      await c.get(`/api/me/today?date=2027-01-01`).expect(400);
      // Params are validated too: anything but a 24-hex id is a 404.
      await c.get(`/api/trackers/${encodeURIComponent('{"$ne":null}')}`).expect(404);
      await c.get('/api/tasks/[$ne]').expect(404);

      // Nothing changed.
      const after = (await c.get(`/api/tasks/${task.id}`).expect(200)).body.data;
      expect(after).toMatchObject({ title: 'T', status: 'not_started' });
      expect(await Session.countDocuments()).toBeGreaterThan(0);
    });
  });
});
