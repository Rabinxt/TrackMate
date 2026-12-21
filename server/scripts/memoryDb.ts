/**
 * Starts a throwaway single-node MongoDB replica set in memory, for working offline or before the
 * Atlas URI is configured. Data is lost when the process stops.
 *
 *   npm run db:memory
 *   MONGODB_URI=<printed uri> npm run dev
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const port = Number(process.env.MEMORY_DB_PORT ?? 27018);
const replSet = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
  instanceOpts: [{ port }],
});
const uri = replSet.getUri('trackmate');
console.log(`In-memory replica set ready.\nMONGODB_URI=${uri}\nPress Ctrl+C to stop.`);

const stop = async () => {
  await replSet.stop();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
