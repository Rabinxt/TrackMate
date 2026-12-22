/**
 * Self-contained app for browser tests (accessibility checks): an in-memory MongoDB replica set,
 * the recorded AI fixtures (no network, no keys) and the built client, served on one port with
 * seeded data that reaches every page. Data is thrown away when the process stops.
 *
 *   npm run build -w @trackmate/client && npm run e2e:server -w @trackmate/server
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp, defaultApiConfig } from '../src/app.js';
import { DEFAULT_RATE_LIMITS } from '../src/middleware/security.js';
import { checkDb, connectDb } from '../src/config/db.js';
import { createLogger } from '../src/config/logger.js';
import { ensureModels } from '../src/models/index.js';
import { createServer } from 'node:http';
import { FixtureProvider } from '../src/services/gemini/fixtureProvider.js';
import {
  AiProviderError,
  type AiProvider,
  type StructuredRequest,
} from '../src/services/gemini/provider.js';
import { memoryMailer } from '../src/services/mail/mailer.js';
import { Planner, PROMPT_SET } from '../src/services/gemini/planner.js';

export const E2E_PORT = Number(process.env.E2E_PORT ?? 4173);
const ORIGIN = `http://localhost:${E2E_PORT}`;
const here = path.dirname(fileURLToPath(import.meta.url));
const logger = createLogger(process.env.LOG_LEVEL ?? 'warn');

const replSet = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
await connectDb(replSet.getUri('trackmate-e2e'), { requireReplicaSet: true, autoIndex: true });
await ensureModels();

/** The recorded fixtures, with a switch that makes the AI "temporarily unavailable" (§20.18). */
class SwitchableAi implements AiProvider {
  readonly name = 'fake' as const;
  down = false;
  constructor(private readonly inner: AiProvider) {}
  generate(req: StructuredRequest) {
    if (this.down)
      return Promise.reject(
        new AiProviderError('unavailable', 'Simulated outage (e2e): the AI service is down.'),
      );
    return this.inner.generate(req);
  }
}
const ai = new SwitchableAi(
  new FixtureProvider(path.resolve(here, '../test/fixtures/ai/gemini-3.5-flash-lite', PROMPT_SET)),
);
const mailer = memoryMailer();

const unlimited = { windowMs: 60_000, limit: 10_000 };
const app = createApp({
  logger,
  health: { checkDb, ai: { provider: 'fake', configured: true } },
  api: defaultApiConfig({
    appOrigin: ORIGIN,
    limits: {
      ...DEFAULT_RATE_LIMITS,
      global: unlimited,
      login: unlimited,
      register: unlimited,
      invitations: unlimited,
      passwordReset: unlimited,
    },
    ai: {
      planner: new Planner(ai, {
        model: 'fixture',
        modelLight: 'fixture',
        timeoutMs: 45_000,
        thinking: 'low',
        temperature: 1,
        batchWeeks: { min: 2, max: 4 },
        logger,
      }),
      provider: 'fake',
      quotas: { generations: 1000, requests: 10_000 },
      burst: unlimited,
    },
    mailer,
  }),
  clientDist: path.resolve(here, '../../client/dist'),
});
const server = app.listen(E2E_PORT);

/**
 * Test control, on its own port and loopback only (never part of the app): switch the simulated
 * AI outage, and read mail the app sent (password reset links).
 */
const control = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const reply = (body: unknown) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'POST' && url.pathname === '/ai/down')
    return reply({ down: (ai.down = true) });
  if (req.method === 'POST' && url.pathname === '/ai/up') return reply({ down: (ai.down = false) });
  if (req.method === 'GET' && url.pathname === '/mail')
    return reply(mailer.outbox.filter((m) => m.to === url.searchParams.get('to')));
  res.writeHead(404).end();
});
control.listen(E2E_PORT + 1, '127.0.0.1');

// ---------------------------------------------------------------- seed through the public API

let cookie = '';
const jars = new Map<string, string>();
/** Switch the seeding session (each user keeps their own cookie). */
function as(who: string) {
  jars.set(current, cookie);
  current = who;
  cookie = jars.get(who) ?? '';
}
let current = 'e2e';
async function call<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${ORIGIN}/api${url}`, {
    method,
    headers: {
      Origin: ORIGIN,
      'X-Requested-With': 'trackmate',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0]!;
  const json = (res.status === 204 ? {} : await res.json()) as {
    data: T;
    error?: { message: string };
  };
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${json.error?.message ?? ''}`);
  return json.data;
}
const today = new Date().toISOString().slice(0, 10);
const plus = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

/** Test-only credentials for this throwaway in-memory database. */
export const E2E_USER = { email: 'e2e@example.com', password: 'e2e password 1234' };
await call('POST', '/auth/register', {
  name: 'Eve Tester',
  username: 'eve_tester',
  email: E2E_USER.email,
  password: E2E_USER.password,
  timezone: 'UTC',
});

const manual = await call<{ id: string }>('POST', '/trackers', {
  title: 'Learn Linux',
  category: 'learning',
  goal: 'Comfortable on the command line',
  startDate: plus(-7),
  targetDate: plus(60),
});
const ms = await call<{ id: string }>('POST', `/trackers/${manual.id}/milestones`, {
  title: 'Week 1: Shell basics',
  dueDate: plus(7),
});
const t1 = await call<{ id: string }>('POST', `/trackers/${manual.id}/tasks`, {
  title: 'Install a distro',
  milestoneId: ms.id,
  dueDate: plus(-2),
  priority: 'high',
});
await call('POST', `/trackers/${manual.id}/tasks`, {
  title: 'Learn cd and ls',
  milestoneId: ms.id,
  dueDate: today,
});
await call('POST', `/trackers/${manual.id}/tasks`, { title: 'Practise grep', dueDate: plus(3) });
await call('POST', `/tasks/${t1.id}/complete`, {});
await call('POST', `/trackers/${manual.id}/metrics`, {
  label: 'Practice time',
  kind: 'duration_minutes',
  target: { value: 600, direction: 'increase' },
});
const habit = await call<{ id: string }>('POST', `/trackers/${manual.id}/habits`, {
  title: 'Terminal practice',
  schedule: { type: 'daily' },
  startDate: plus(-7),
  metricKeys: ['practice_time'],
  target: { metricKey: 'practice_time', value: 20, period: 'day' },
});
await call('PUT', `/habits/${habit.id}/checkins/${plus(-1)}`, {
  status: 'done',
  values: [{ metric: 'practice_time', value: 25 }],
});
await call('POST', `/trackers/${manual.id}/notes`, {
  title: 'Useful commands',
  content: '# Grep\nUse `grep -rn` to search **recursively**.\n- one\n- two',
});

// An AI-planned tracker (recorded outputs) and an unsaved draft for the Drafts list.
async function generate(prompt: string): Promise<{ id: string; revision: number; draft: unknown }> {
  const p = await call<{ id: string }>('POST', '/ai/intake', { prompt });
  await call('POST', `/ai/proposals/${p.id}/generate`);
  for (let i = 0; i < 100; i++) {
    const cur = await call<{
      id: string;
      revision: number;
      draft: unknown;
      generation: { state: string };
    }>('GET', `/ai/proposals/${p.id}`);
    if (cur.generation.state !== 'running') return cur;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('generation did not finish');
}
const planned = await generate(
  'I want to learn cybersecurity from zero. I can study one hour every day for six months.',
);
await call('POST', '/trackers/from-proposal', {
  proposalId: planned.id,
  revision: planned.revision,
  draft: planned.draft,
});
await generate('I want to read for 30 minutes every day and track my consistency for 90 days.');

// Sharing (Phase 9): a friend who edits "Learn Linux", and an invitation waiting for the main user.
as('friend');
await call('POST', '/auth/register', {
  name: 'Fran Friend',
  username: 'fran_friend',
  email: 'friend@example.com',
  password: E2E_USER.password,
  timezone: 'UTC',
});
const friendTracker = await call<{ id: string }>('POST', '/trackers', {
  title: 'Book club',
  category: 'habit',
  startDate: today,
});
as('e2e');
const toFriend = await call<{ invitation: { id: string } }>(
  'POST',
  `/trackers/${manual.id}/invitations`,
  { role: 'editor', username: 'fran_friend' },
);
await call('POST', `/trackers/${manual.id}/invitations`, { role: 'viewer' }); // an open link invitation
as('friend');
await call('POST', `/invitations/${toFriend.invitation.id}/accept`);
await call('POST', `/trackers/${friendTracker.id}/invitations`, {
  role: 'viewer',
  username: 'eve_tester',
});
as('e2e');

console.log(`E2E app ready on ${ORIGIN}`);

const stop = async () => {
  server.close();
  control.close();
  await replSet.stop();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
