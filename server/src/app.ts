import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import { redactUrl } from './config/logger.js';
import type { AuthConfig } from './middleware/auth.js';
import { apiNotFound, errorHandler } from './middleware/errors.js';
import {
  csrfProtection,
  DEFAULT_RATE_LIMITS,
  globalLimiter,
  type RateLimits,
} from './middleware/security.js';
import { aiRouter, aiUsageRouter, fromProposalRouter, type AiRouteDeps } from './routes/ai.js';
import { authRouter, meRouter, usersRouter } from './routes/auth.js';
import { consoleMailer, type Mailer } from './services/mail/mailer.js';
import { habitsRouter } from './routes/habits.js';
import { planningRouter } from './routes/planning.js';
import { sharingRouter } from './routes/sharing.js';
import { healthRouter, type HealthDeps } from './routes/health.js';
import { itemsRouter, trackersRouter } from './routes/trackers.js';

export interface ApiConfig {
  /** Browser-facing origin; state-changing requests must come from it (CSRF check). */
  appOrigin: string;
  auth: AuthConfig;
  limits: RateLimits;
  /** Injectable clock (tests pin "today"). */
  now: () => Date;
  ai: AiRouteDeps['ai'];
  /** Outgoing email (password reset). */
  mailer: Mailer;
  /**
   * Proxy hops in front of the app (Render: 1). `false` when clients connect directly: then
   * X-Forwarded-For is ignored, so a client can't fake its IP to dodge rate limits.
   */
  trustProxy: number | false;
}

export function defaultApiConfig(overrides: Partial<ApiConfig> = {}): ApiConfig {
  return {
    appOrigin: 'http://localhost:5173',
    auth: {
      cookieName: 'tm_session',
      cookieSecure: false,
      ttlDays: 30,
      touchIntervalMs: 60 * 60_000,
    },
    limits: DEFAULT_RATE_LIMITS,
    now: () => new Date(),
    mailer: consoleMailer(),
    trustProxy: false,
    ai: {
      planner: null,
      provider: 'none',
      quotas: { generations: 10, requests: 60 },
      burst: { windowMs: 60_000, limit: 10 },
    },
    ...overrides,
  };
}

export interface AppDeps {
  logger: Logger;
  health: HealthDeps;
  api?: ApiConfig;
  /** Absolute path to client/dist. When set, Express serves the SPA (single-service deploy). */
  clientDist?: string | undefined;
}

/** Builds the Express app without listening, so tests can drive it with Supertest. */
export function createApp(deps: AppDeps): Express {
  const app = express();

  const cfg = deps.api ?? defaultApiConfig();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.trustProxy);
  app.set('query parser', 'simple');

  app.use(
    pinoHttp({
      logger: deps.logger,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Tokens in paths (invitation links) never reach the logs.
      serializers: {
        req: (req: { url?: string }) => Object.assign(req, { url: redactUrl(req.url) }),
      },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    }),
  );
  app.use(helmet());
  // gzip/brotli-negotiated compression for API JSON and the built client (the 3D hero chunk is
  // ~918 kB raw, ~241 kB compressed). Small responses (<1 kB) are left alone.
  app.use(compression());

  const routeDeps = { auth: cfg.auth, limits: cfg.limits, now: cfg.now };
  const api = express.Router();
  api.use(globalLimiter(cfg.limits.global));
  api.use(express.json({ limit: '100kb' }));
  api.use(csrfProtection(cfg.appOrigin));
  api.use('/health', healthRouter(deps.health));
  api.use('/auth', authRouter({ ...routeDeps, mailer: cfg.mailer, appOrigin: cfg.appOrigin }));
  api.use('/me', meRouter(routeDeps));
  api.use('/users', usersRouter(routeDeps));
  const aiDeps = { ...routeDeps, ai: cfg.ai };
  api.use('/ai', aiRouter(aiDeps));
  api.use('/me', aiUsageRouter(aiDeps));
  api.use('/trackers', fromProposalRouter(aiDeps));
  // Before trackersRouter: it requires auth for everything under /trackers.
  api.use('/', habitsRouter(routeDeps));
  api.use('/', planningRouter(aiDeps));
  api.use('/', sharingRouter({ ...routeDeps, appOrigin: cfg.appOrigin }));
  api.use('/trackers', trackersRouter(routeDeps));
  api.use('/', itemsRouter(routeDeps));
  api.use(apiNotFound);
  app.use('/api', api);

  if (deps.clientDist) mountClient(app, deps.clientDist, deps.logger);

  app.use(errorHandler);
  return app;
}

function mountClient(app: Express, clientDist: string, logger: Logger): void {
  const indexHtml = path.join(clientDist, 'index.html');
  if (!existsSync(indexHtml)) {
    logger.warn(
      { clientDist },
      'SERVE_CLIENT is on but client/dist/index.html is missing; run `npm run build`',
    );
    return;
  }
  // Hashed build assets can be cached forever; everything else revalidates.
  app.use(
    '/assets',
    express.static(path.join(clientDist, 'assets'), {
      immutable: true,
      maxAge: '1y',
      fallthrough: false,
    }),
  );
  app.use(express.static(clientDist, { index: false, maxAge: 0 }));
  // SPA fallback: any other GET that accepts HTML gets index.html (the client router handles it).
  app.get(/.*/, (req, res, next) => {
    if (!req.accepts('html')) {
      next();
      return;
    }
    res.set('Cache-Control', 'no-cache').sendFile(indexHtml);
  });
}
