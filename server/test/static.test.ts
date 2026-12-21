import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pino } from 'pino';
import { createApp } from '../src/app.js';

// Single-service deploy (Q1): Express serves client/dist alongside /api.
let dist: string;
const logger = pino({ level: 'silent' });
const health = {
  checkDb: async () => ({ replicaSet: true, latencyMs: 1 }),
  ai: { provider: 'fake' as const, configured: true },
};

beforeAll(() => {
  dist = mkdtempSync(path.join(tmpdir(), 'tm-dist-'));
  mkdirSync(path.join(dist, 'assets'));
  writeFileSync(path.join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
  writeFileSync(path.join(dist, 'favicon.svg'), '<svg/>');
});

afterAll(() => rmSync(dist, { recursive: true, force: true }));

describe('client serving', () => {
  const app = () => createApp({ logger, health, clientDist: dist });

  it('serves index.html for client routes (SPA fallback) without caching', async () => {
    const res = await request(app())
      .get('/app/trackers/123')
      .set('Accept', 'text/html')
      .expect(200);
    expect(res.text).toContain('id="root"');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('serves hashed assets as immutable', async () => {
    const res = await request(app()).get('/assets/app-abc123.js').expect(200);
    expect(res.headers['cache-control']).toContain('immutable');
  });

  it('404s for missing assets instead of returning index.html', async () => {
    await request(app()).get('/assets/missing.js').expect(404);
  });

  it('serves other static files', async () => {
    await request(app()).get('/favicon.svg').expect(200);
  });

  it('keeps unknown /api routes as JSON 404s', async () => {
    const res = await request(app()).get('/api/unknown').set('Accept', 'text/html').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('does nothing when clientDist is not set', async () => {
    await request(createApp({ logger, health })).get('/').set('Accept', 'text/html').expect(404);
  });
});
