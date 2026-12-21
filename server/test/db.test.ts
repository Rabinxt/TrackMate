import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { checkDb, connectDb, DbUnavailableError } from '../src/config/db.js';

// A standalone (non-replica-set) server: transactions would fail, so startup must refuse it.
let standalone: MongoMemoryServer;

beforeAll(async () => {
  standalone = await MongoMemoryServer.create();
});

afterAll(async () => {
  await mongoose.disconnect();
  await standalone?.stop();
});

describe('connectDb', () => {
  it('refuses a standalone server when a replica set is required, and disconnects', async () => {
    await expect(
      connectDb(standalone.getUri(), { requireReplicaSet: true, autoIndex: false }),
    ).rejects.toThrow(/not a replica set/);
    expect(mongoose.connection.readyState).toBe(0);
  });

  it('checkDb throws DbUnavailableError when not connected', async () => {
    await expect(checkDb()).rejects.toBeInstanceOf(DbUnavailableError);
  });

  it('reports replicaSet=false on a standalone server when not required', async () => {
    const status = await connectDb(standalone.getUri(), {
      requireReplicaSet: false,
      autoIndex: false,
    });
    expect(status.replicaSet).toBe(false);
  });
});
