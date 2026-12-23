import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, defaultApiConfig } from './app.js';
import nodemailer from 'nodemailer';
import { consoleMailer, disabledMailer, smtpMailer, type Mailer } from './services/mail/mailer.js';
import { FixtureProvider } from './services/gemini/fixtureProvider.js';
import { GeminiProvider } from './services/gemini/geminiProvider.js';
import { Planner, PROMPT_SET } from './services/gemini/planner.js';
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
  // Last resort: log, then exit so the host restarts a clean process (state may be corrupt).
  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'unhandled promise rejection');
    process.exit(1);
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'uncaught exception');
    process.exit(1);
  });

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

  let mailer: Mailer = env.MAIL_TRANSPORT === 'console' ? consoleMailer() : disabledMailer;
  if (env.MAIL_TRANSPORT === 'smtp') {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST!,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465, // 465: TLS from the start; 587: STARTTLS
      requireTLS: env.SMTP_PORT !== 465,
      auth: { user: env.SMTP_USER!, pass: env.SMTP_PASS! },
    });
    mailer = smtpMailer(transport, env.MAIL_FROM!);
    // Report a bad configuration at startup without blocking it (mail is not on the hot path).
    transport.verify().then(
      () => logger.info({ host: env.SMTP_HOST }, 'SMTP connection verified'),
      (err: unknown) => logger.warn({ err, host: env.SMTP_HOST }, 'SMTP connection check failed'),
    );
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
      ai: {
        planner: new Planner(
          env.AI_PROVIDER === 'gemini'
            ? new GeminiProvider(env.GEMINI_API_KEY!)
            : new FixtureProvider(
                env.AI_FIXTURES_DIR ??
                  path.resolve(serverDir, '../test/fixtures/ai/gemini-3.5-flash-lite', PROMPT_SET),
              ),
          {
            model: env.GEMINI_MODEL ?? 'fixture',
            modelLight: env.GEMINI_MODEL_LIGHT ?? env.GEMINI_MODEL ?? 'fixture',
            timeoutMs: env.AI_TIMEOUT_MS,
            thinking: 'low',
            temperature: 1,
            batchWeeks: { min: 2, max: 4 },
            logger,
          },
        ),
        provider: env.AI_PROVIDER,
        quotas: { generations: env.AI_QUOTA_GENERATIONS, requests: env.AI_QUOTA_REQUESTS },
        burst: { windowMs: 60_000, limit: 10 },
      },
      appOrigin: env.APP_ORIGIN,
      mailer,
      trustProxy: env.TRUST_PROXY || false,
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
