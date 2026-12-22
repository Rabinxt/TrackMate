import { Router } from 'express';
import type { Health, Readiness } from '@trackmate/shared';
import type { DbStatus } from '../config/db.js';
import { validated } from '../utils/request.js';
import { APP_VERSION } from '../utils/version.js';

export interface HealthDeps {
  checkDb: () => Promise<DbStatus>;
  ai: Readiness['ai'];
}

export function healthRouter(deps: HealthDeps): Router {
  const router = Router();

  // Liveness: the process is up. No dependencies, so the platform health check stays cheap.
  router.get(
    '/',
    validated({}, (_input, _req, res) => {
      const data: Health = {
        status: 'ok',
        version: APP_VERSION,
        uptimeSeconds: Math.round(process.uptime()),
        time: new Date().toISOString(),
      };
      res.set('Cache-Control', 'no-store').json({ data });
    }),
  );

  // Readiness: the database answers. AI is reported as configured or not, never called.
  router.get(
    '/ready',
    validated({}, async (_input, _req, res) => {
      const db = await deps.checkDb(); // throws DbUnavailableError → 503 envelope
      const data: Readiness = { status: 'ready', db: { ok: true, ...db }, ai: deps.ai };
      res.set('Cache-Control', 'no-store').json({ data });
    }),
  );

  return router;
}
