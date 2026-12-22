import mongoose from 'mongoose';

mongoose.set('strictQuery', true);
// Not `sanitizeFilter`: it rewrites our own server-built operators ($gt, $in, ...) into literals.
// Injection is prevented upstream: every filter is built from Zod-validated primitives (ARCHITECTURE §6).

export interface DbStatus {
  replicaSet: boolean;
  latencyMs: number;
}

export class DbUnavailableError extends Error {
  constructor(message = 'Database is not connected') {
    super(message);
    this.name = 'DbUnavailableError';
  }
}

/** Pings the database and reports whether it is a replica set (needed for transactions). */
export async function checkDb(): Promise<DbStatus> {
  const db = mongoose.connection.db;
  if (mongoose.connection.readyState !== 1 || !db) throw new DbUnavailableError();
  const started = performance.now();
  const hello = (await db.admin().command({ hello: 1 })) as { setName?: string };
  return {
    replicaSet: typeof hello.setName === 'string',
    latencyMs: Math.round(performance.now() - started),
  };
}

export interface ConnectOptions {
  requireReplicaSet: boolean;
  autoIndex: boolean;
}

export async function connectDb(uri: string, opts: ConnectOptions): Promise<DbStatus> {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    autoIndex: opts.autoIndex,
  });
  const status = await checkDb();
  if (opts.requireReplicaSet && !status.replicaSet) {
    await mongoose.disconnect();
    throw new Error(
      'MongoDB is not a replica set. Transactions need one: use the Atlas cluster, or `npm run db:memory` for a local in-memory replica set.',
    );
  }
  return status;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
