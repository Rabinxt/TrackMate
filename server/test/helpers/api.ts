/** Test harness: in-memory replica set, app with a controllable clock, CSRF-correct agents. */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import type { Test } from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { createApp, defaultApiConfig, type ApiConfig } from '../../src/app.js';
import { createLogger } from '../../src/config/logger.js';
import { checkDb, connectDb, disconnectDb } from '../../src/config/db.js';
import { ensureModels } from '../../src/models/index.js';
import { memoryMailer } from '../../src/services/mail/mailer.js';
import type { Logger } from 'pino';
import { DEFAULT_RATE_LIMITS } from '../../src/middleware/security.js';

export const ORIGIN = 'http://localhost:5173';

export async function startDb(
  name: string,
  mongodArgs: string[] = [],
): Promise<() => Promise<void>> {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    ...(mongodArgs.length ? { instanceOpts: [{ args: mongodArgs }] } : {}),
  });
  await connectDb(replSet.getUri(name), { requireReplicaSet: true, autoIndex: true });
  await ensureModels();
  return async () => {
    await disconnectDb();
    await replSet.stop();
  };
}

/** Mutable clock shared by the app under test. */
export function testClock(start = '2027-01-06T10:00:00.000Z') {
  let t = new Date(start).getTime();
  return {
    now: () => new Date(t),
    set: (iso: string) => {
      t = new Date(iso).getTime();
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
}

/** Mail sent by any test app (cleared by tests that read it). */
export const testMailer = memoryMailer();

export function makeApp(overrides: Partial<ApiConfig> = {}, logger?: Logger) {
  const generous = { windowMs: 60_000, limit: 10_000 };
  return createApp({
    // Same redacting logger as production, so test output never shows cookies or passwords.
    logger: logger ?? createLogger(process.env.TEST_LOG ?? 'silent'),
    health: { checkDb, ai: { provider: 'fake', configured: true } },
    api: defaultApiConfig({
      appOrigin: ORIGIN,
      limits: {
        ...DEFAULT_RATE_LIMITS,
        global: generous,
        login: generous,
        register: generous,
        invitations: generous,
        passwordReset: generous,
      },
      mailer: testMailer,
      ...overrides,
    }),
  });
}

type Agent = InstanceType<typeof TestAgent>;

/** A browser-like client: keeps cookies and sends the CSRF headers on every request. */
export function client(app: ReturnType<typeof makeApp>) {
  const agent: Agent = request.agent(app);
  const withHeaders = (t: Test) => t.set('Origin', ORIGIN).set('X-Requested-With', 'trackmate');
  return {
    agent,
    get: (url: string) => withHeaders(agent.get(url)),
    post: (url: string, body?: object) => withHeaders(agent.post(url)).send(body ?? {}),
    patch: (url: string, body: object) => withHeaders(agent.patch(url)).send(body),
    delete: (url: string) => withHeaders(agent.delete(url)),
  };
}
export type Client = ReturnType<typeof client>;

let seq = 0;
export async function signUp(c: Client, overrides: Partial<Record<string, string>> = {}) {
  seq += 1;
  const body = {
    name: `User ${seq}`,
    username: `user_${seq}_${Math.random().toString(36).slice(2, 7)}`,
    email: `user${seq}.${Math.random().toString(36).slice(2, 7)}@example.com`,
    password: 'correct horse battery',
    timezone: 'Australia/Sydney',
    ...overrides,
  };
  const res = await c.post('/api/auth/register', body).expect(201);
  return { ...body, id: res.body.data.id as string };
}

export async function newTracker(c: Client, overrides: Record<string, unknown> = {}) {
  const res = await c
    .post('/api/trackers', {
      title: 'Learn Linux',
      category: 'learning',
      startDate: '2027-01-04',
      ...overrides,
    })
    .expect(201);
  return res.body.data as { id: string; [k: string]: unknown };
}
