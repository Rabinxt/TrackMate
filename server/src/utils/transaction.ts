import mongoose, { type ClientSession } from 'mongoose';

/** Runs `fn` in a MongoDB transaction (replica set required), retrying transient errors. */
export function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(fn);
}

/**
 * Runs independent reads together, each a database round trip, except inside a transaction:
 * a session must not run operations concurrently, so there they run one after another.
 */
export async function readTogether<T extends readonly unknown[]>(
  session: ClientSession | undefined,
  reads: { [K in keyof T]: () => Promise<T[K]> },
): Promise<T> {
  if (!session) return (await Promise.all(reads.map((r) => r()))) as unknown as T;
  const out: unknown[] = [];
  for (const r of reads) out.push(await r());
  return out as unknown as T;
}
