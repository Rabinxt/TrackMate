/**
 * DATABASE §2.14 rule 4: with the real TTL monitor running (every second here), an expired,
 * unapplied proposal is deleted while an applied proposal (no expiresAt) survives.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { AiProposal } from '../../src/models/index.js';
import { startDb } from '../helpers/api.js';

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('proposal-ttl-test', ['--setParameter', 'ttlMonitorSleepSecs=1']);
});
afterAll(async () => stop());

const base = { userId: new Types.ObjectId(), kind: 'new_tracker' as const, input: { prompt: 'p' } };

describe('TTL index on aiProposals', () => {
  it('deletes expired unapplied proposals and never touches applied ones', async () => {
    const past = new Date(Date.now() - 60_000);
    const [expired, applied, live] = await AiProposal.create([
      { ...base, status: 'ready', expiresAt: past },
      { ...base, status: 'applied', appliedAt: new Date() }, // no expiresAt
      { ...base, status: 'ready', expiresAt: new Date(Date.now() + 86_400_000) },
    ]);

    const deadline = Date.now() + 20_000;
    while ((await AiProposal.exists({ _id: expired!._id })) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(await AiProposal.exists({ _id: expired!._id })).toBeNull();
    // Give the monitor a few more passes to be sure the others are left alone.
    await new Promise((r) => setTimeout(r, 2500));
    expect(await AiProposal.exists({ _id: applied!._id })).toBeTruthy();
    expect(await AiProposal.exists({ _id: live!._id })).toBeTruthy();
  }, 40_000);
});
