import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, defaultApiConfig } from './app.js';
import { ensureModels } from './models/index.js';
import { checkDb, connectDb, disconnectDb } from './config/db.js';
import { EnvError, loadEnv } from './config/env.js';
import { createLogger } from './config/logger.js';

async function main(): Promise<void> {
  let env;
  try {
    env = loadEnv();
  } catch (err) {
    if (err instanceof EnvError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger(env.LOG_LEVEL);

  try {
    const db = await connectDb(env.MONGODB_URI, {
      requireReplicaSet: true,
      autoIndex: env.NODE_ENV !== 'production',
    });
    logger.info({ replicaSet: db.replicaSet, latencyMs: db.latencyMs }, 'connected to MongoDB');
    await ensureModels();
  } catch (err) {
    logger.fatal({ err }, 'could not connect to MongoDB');
    process.exit(1);
  }

  const serverDir = path.dirname(fileURLToPath(import.meta.url));
  const app = createApp({
    logger,
    health: {
      checkDb,
      ai: {
        provider: env.AI_PROVIDER,
        configured: env.AI_PROVIDER === 'fake' || Boolean(env.GEMINI_API_KEY),
      },
    },
    api: defaultApiConfig({
      appOrigin: env.APP_ORIGIN,
      auth: {
        cookieName: env.NODE_ENV === 'production' ? '__Host-tm_session' : 'tm_session',
        cookieSecure: env.NODE_ENV === 'production',
        ttlDays: env.SESSION_TTL_DAYS,
        touchIntervalMs: 60 * 60_000,
      },
    }),
    clientDist: env.SERVE_CLIENT ? path.resolve(serverDir, '../../client/dist') : undefined,
  });

  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, serveClient: env.SERVE_CLIENT },
      'API listening',
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(() => {
      disconnectDb()
        .catch((err: unknown) => logger.error({ err }, 'error while disconnecting'))
        .finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main();
