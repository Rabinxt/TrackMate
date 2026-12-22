import mongoose, { type ClientSession } from 'mongoose';

/** Runs `fn` in a MongoDB transaction (replica set required), retrying transient errors. */
export function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(fn);
}
