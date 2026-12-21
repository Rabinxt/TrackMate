import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { pino } from 'pino';
import { ApiErrorBodySchema, HealthSchema, ReadinessSchema } from '@trackmate/shared';
import { createApp } from '../src/app.js';
import { checkDb, connectDb, disconnectDb } from '../src/config/db.js';

const logger = pino({ level: 'silent' });
const ai = { provider: 'fake' as const, configured: true };

let replSet: MongoMemoryReplSet;

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDb(replSet.getUri('trackmate-test'), { requireReplicaSet: true, autoIndex: true });
});

afterAll(async () => {
  await disconnectDb();
  await replSet?.stop();
});

describe('GET /api/health', () => {
  it('returns liveness in the success envelope', async () => {
    const app = createApp({ logger, health: { checkDb, ai } });
    const res = await request(app).get('/api/health').expect(200);
    expect(HealthSchema.parse(res.body.data).status).toBe('ok');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sets security headers and hides the framework', async () => {
    const app = createApp({ logger, health: { checkDb, ai } });
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });
});

describe('GET /api/health/ready', () => {
  it('reports a connected replica set', async () => {
    const app = createApp({ logger, health: { checkDb, ai } });
    const res = await request(app).get('/api/health/ready').expect(200);
    const data = ReadinessSchema.parse(res.body.data);
    expect(data.db).toMatchObject({ ok: true, replicaSet: true });
    expect(data.ai).toEqual(ai);
  });

  it('returns a 503 envelope when the database is down', async () => {
    const failing = async () => {
      const { DbUnavailableError } = await import('../src/config/db.js');
      throw new DbUnavailableError();
    };
    const app = createApp({ logger, health: { checkDb: failing, ai } });
    const res = await request(app).get('/api/health/ready').expect(503);
    expect(ApiErrorBodySchema.parse(res.body).error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('hides internal errors and stack traces', async () => {
    const broken = async (): Promise<never> => {
      throw new Error('secret internal detail');
    };
    const app = createApp({ logger, health: { checkDb: broken, ai } });
    const res = await request(app).get('/api/health/ready').expect(500);
    const body = ApiErrorBodySchema.parse(res.body);
    expect(body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
    expect(JSON.stringify(res.body)).not.toContain('at ');
    expect(body.error.requestId).toBe(res.headers['x-request-id']);
  });
});

describe('API error handling', () => {
  const app = createApp({ logger, health: { checkDb, ai } });

  it('returns a JSON 404 for unknown API routes', async () => {
    const res = await request(app).get('/api/nope').expect(404);
    expect(ApiErrorBodySchema.parse(res.body).error.code).toBe('NOT_FOUND');
  });

  it('rejects malformed JSON with a validation error', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects bodies over 100 kB', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ big: 'x'.repeat(110_000) }))
      .expect(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
