/**
 * Prompt-to-tracker generation through the API with a scripted AI provider (real recorded outputs).
 * Covers the flow, edits, saving, "nothing invalid can be saved", proposal TTL rules (DATABASE §2.14),
 * AI-down / busy / quota paths and authorization.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import type { NewTrackerDraft } from '@trackmate/shared';
import {
  AiProposal,
  AiUsage,
  Habit,
  Milestone,
  Section,
  Task,
  Tracker,
} from '../../src/models/index.js';
import { saveFromProposal } from '../../src/services/ai/proposalService.js';
import { FakeProvider, type FakeReply } from '../../src/services/gemini/fakeProvider.js';
import { Planner } from '../../src/services/gemini/planner.js';
import { AiProviderError } from '../../src/services/gemini/provider.js';
import { client, makeApp, signUp, startDb, testClock, type Client } from '../helpers/api.js';

const FIX = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/ai/gemini-3.5-flash-lite/v2',
);
const fixture = (id: string, step: string) =>
  (
    JSON.parse(readFileSync(path.join(FIX, id, `${step}.json`), 'utf8')) as {
      output: Record<string, unknown>;
    }
  ).output;
const reply = (o: unknown): FakeReply => ({ text: JSON.stringify(o) });

const A = {
  intake: fixture('A', 'intake'),
  outline: fixture('A', 'outline'),
  tasks: fixture('A', 'tasks'),
};
const C = { intake: fixture('C', 'intake'), outline: fixture('C', 'outline') };
const PROMPT_A =
  'I want to learn cybersecurity from zero. I can study one hour every day. Create a six-month learning roadmap with practical exercises, weekly milestones and daily tasks.';

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('ai-proposals-test');
});
afterAll(async () => stop());

// Monday 4 Jan 2027, 09:00 in Sydney.
const clock = testClock('2027-01-03T22:00:00.000Z');

function appWith(provider: FakeProvider | null, quotas = { generations: 50, requests: 500 }) {
  const planner = provider
    ? new Planner(provider, {
        model: 'm-main',
        modelLight: 'm-light',
        timeoutMs: 45_000,
        thinking: 'low',
        temperature: 1,
        batchWeeks: { min: 2, max: 4 },
        retry: { delaysMs: [1, 1] },
      })
    : null;
  return makeApp({
    now: clock.now,
    ai: {
      planner,
      provider: provider ? 'fake' : 'none',
      quotas,
      burst: { windowMs: 60_000, limit: 1000 },
    },
  });
}

async function userOn(app: ReturnType<typeof appWith>): Promise<Client> {
  const c = client(app);
  await signUp(c, { timezone: 'Australia/Sydney' });
  return c;
}

/** Runs intake → outline → tasks for scenario A and returns the ready proposal. */
async function readyProposalA(c: Client) {
  const intake = (await c.post('/api/ai/intake', { prompt: PROMPT_A }).expect(200)).body.data;
  const outlined = (await c.post(`/api/ai/proposals/${intake.id}/outline`, {}).expect(200)).body
    .data;
  const ready = (await c.post(`/api/ai/proposals/${intake.id}/tasks`).expect(200)).body.data;
  return { intake, outlined, ready };
}

const providerA = () =>
  new FakeProvider({
    intake: [reply(A.intake)],
    outline: [reply(A.outline)],
    task_batch: [reply(A.tasks)],
  });

describe('generation flow (scenario A: learning plan)', () => {
  it('intake → outline (all milestones) → first tasks → edit → save creates the tracker', async () => {
    const app = appWith(providerA());
    const c = await userOn(app);
    const { intake, outlined, ready } = await readyProposalA(c);

    expect(intake).toMatchObject({ status: 'draft', needsTasks: false, draft: null });
    expect(intake.brief.minutesPerDay).toBe(60);
    expect(outlined.status).toBe('draft');
    expect(outlined.needsTasks).toBe(true);
    expect(outlined.draft.milestones).toHaveLength(26);
    expect(outlined.draft.startDate).toBe('2027-01-04'); // today in Sydney
    expect(outlined.draft.milestones[0].dueDate).toBe('2027-01-10');
    expect(outlined.draft.targetDate).toBe('2027-07-04');

    expect(ready.status).toBe('ready');
    expect(ready.needsTasks).toBe(false);
    expect(ready.draft.tasks).toHaveLength(14);
    expect(ready.draft.tasks[0].dueDate).toBe('2027-01-04');
    expect(ready.draft.generatedThrough).toBe('2027-01-17'); // 2-week first batch (D1)

    // Edit in the preview: rename the plan and a task, move a task, then autosave.
    const draft: NewTrackerDraft = structuredClone(ready.draft);
    draft.title = 'My security roadmap';
    draft.tasks[0]!.title = 'Set up a home lab VM';
    draft.tasks[1]!.dueDate = '2027-01-06';
    const saved = (
      await c
        .patch(`/api/ai/proposals/${ready.id}`, { draft, revision: ready.revision })
        .expect(200)
    ).body.data;
    expect(saved.revision).toBe(ready.revision + 1);

    const tracker = (
      await c
        .post('/api/trackers/from-proposal', {
          proposalId: ready.id,
          revision: saved.revision,
          draft,
        })
        .expect(201)
    ).body.data;
    expect(tracker).toMatchObject({
      title: 'My security roadmap',
      role: 'owner',
      progressConfig: { model: 'milestones' },
    });

    const tid = new Types.ObjectId(tracker.id);
    const doc = await Tracker.findById(tid).lean();
    expect(doc!.source).toMatchObject({ kind: 'ai' });
    expect(doc!.planning).toMatchObject({ generatedThrough: '2027-01-17', batchWeeks: 2 });
    expect(await Milestone.countDocuments({ trackerId: tid })).toBe(26);
    expect(await Section.countDocuments({ trackerId: tid })).toBe(draft.sections.length);
    const tasks = await Task.find({ trackerId: tid }).sort({ dueDate: 1, order: 1 }).lean();
    expect(tasks).toHaveLength(14);
    expect(tasks.map((t) => t.title)).toContain('Set up a home lab VM');
    // Server-generated ids; dependencies remapped from refs to ObjectIds of this tracker.
    const ids = new Set(tasks.map((t) => t._id.toHexString()));
    for (const t of tasks)
      for (const d of t.dependencies) expect(ids.has(d.toHexString())).toBe(true);

    // Proposal applied, no expiry left for the TTL index (DATABASE §2.14).
    const p = await AiProposal.findById(ready.id).lean();
    expect(p).toMatchObject({ status: 'applied' });
    expect(p!.expiresAt).toBeUndefined();
    expect(p!.appliedTrackerId!.toHexString()).toBe(tracker.id);

    // Milestones beyond the generated window are capped (R1): milestone 3 isn't fully planned yet.
    const progress = (await c.get(`/api/trackers/${tracker.id}/progress`).expect(200)).body.data;
    expect(progress.milestones[2]).toMatchObject({ fullyPlanned: false });
    expect(progress.milestones[0]).toMatchObject({ fullyPlanned: true });

    // Usage recorded for the three calls.
    const usage = await AiUsage.find({ proposalId: p!._id }).lean();
    expect(usage.map((u) => [u.requestType, u.status]).sort()).toEqual([
      ['intake', 'success'],
      ['outline', 'success'],
      ['task_batch', 'success'],
    ]);
    // A second save of the same proposal is refused.
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: saved.revision,
        draft,
      })
      .expect(409);
  });

  it('asks clarifying questions, then proceeds with the answers', async () => {
    const clarify = {
      status: 'needs_clarification',
      questions: [
        { id: 'q1', text: 'How much time per day?', suggestions: ['30 minutes', '1 hour'] },
      ],
      brief: { ...(A.intake.brief as object), minutesPerDay: null },
    };
    const app = appWith(new FakeProvider({ intake: [reply(clarify), reply(A.intake)] }));
    const c = await userOn(app);
    const first = (
      await c.post('/api/ai/intake', { prompt: 'I want to learn cybersecurity.' }).expect(200)
    ).body.data;
    expect(first.status).toBe('clarifying');
    expect(first.questions).toEqual(clarify.questions);
    await c.post(`/api/ai/proposals/${first.id}/outline`, {}).expect(422); // answer first
    const second = (
      await c
        .post('/api/ai/intake', {
          prompt: 'ignored',
          proposalId: first.id,
          answers: [{ questionId: 'q1', answer: '1 hour' }],
        })
        .expect(200)
    ).body.data;
    expect(second).toMatchObject({ id: first.id, status: 'draft', questions: [] });
    expect(second.brief.minutesPerDay).toBe(60);
  });

  it('regenerates the tasks of one milestone only, and refuses milestones beyond the planned window', async () => {
    const provider = providerA();
    const app = appWith(provider);
    const c = await userOn(app);
    const { ready } = await readyProposalA(c);
    const m1 = ready.draft.milestones[0].ref as string;
    const others = ready.draft.tasks.filter(
      (t: { milestoneRef: string }) => t.milestoneRef !== m1,
    ).length;
    const m1Tasks = (A.tasks.tasks as { milestoneTempId: string; week: number }[]).filter(
      (t) => t.milestoneTempId === m1 && t.week === 1,
    );
    provider.enqueue(
      'task_batch',
      reply({ tasks: m1Tasks.map((t, i) => ({ ...t, tempId: `t${i + 1}`, dependsOn: [] })) }),
    );
    const regen = (
      await c
        .post(`/api/ai/proposals/${ready.id}/milestones/${m1}/regenerate`, {
          instruction: 'More hands-on',
        })
        .expect(200)
    ).body.data;
    const regenM1 = regen.draft.tasks.filter(
      (t: { milestoneRef: string }) => t.milestoneRef === m1,
    );
    expect(regenM1.length).toBe(m1Tasks.length);
    expect(regenM1.every((t: { ref: string }) => t.ref.startsWith('r'))).toBe(true);
    expect(regen.draft.tasks.length - regenM1.length).toBe(others);
    expect(regen.draft.generatedThrough).toBe(ready.draft.generatedThrough);
    expect(provider.calls.at(-1)!.input).toContain('More hands-on');

    const late = ready.draft.milestones[10].ref as string;
    await c.post(`/api/ai/proposals/${ready.id}/milestones/${late}/regenerate`, {}).expect(422);
  });
});

describe('habit tracker (scenario C) and the milestone fix', () => {
  it('repairs an outline that adds milestones to a habit tracker, and saves habits + metrics', async () => {
    const habitOutlineWithMilestones = C.outline; // recorded v2 output: plan module with milestones
    const fixed = {
      ...C.outline,
      modules: { ...(C.outline.modules as object), plan: false },
      sections: [],
      milestones: [],
    };
    const provider = new FakeProvider({
      intake: [reply(C.intake)],
      outline: [reply(habitOutlineWithMilestones), reply(fixed)],
    });
    const app = appWith(provider);
    const c = await userOn(app);
    const intake = (
      await c
        .post('/api/ai/intake', {
          prompt: 'I want to read for 30 minutes every day and track my consistency for 90 days.',
        })
        .expect(200)
    ).body.data;
    const outlined = (await c.post(`/api/ai/proposals/${intake.id}/outline`, {}).expect(200)).body
      .data;
    expect(provider.calls[2]!.input).toContain('a habit tracker needs no milestones'); // the repair prompt
    expect(outlined).toMatchObject({ status: 'ready', needsTasks: false });
    expect(outlined.draft.milestones).toEqual([]);
    expect(outlined.draft.habits[0].target).toMatchObject({ value: 30, period: 'day' });

    const tracker = (
      await c
        .post('/api/trackers/from-proposal', {
          proposalId: intake.id,
          revision: outlined.revision,
          draft: outlined.draft,
        })
        .expect(201)
    ).body.data;
    expect(tracker.progressConfig.model).toBe('habit');
    const habits = await Habit.find({ trackerId: tracker.id }).lean();
    expect(habits).toHaveLength(1);
    expect(habits[0]).toMatchObject({
      schedule: { type: 'daily' },
      target: { value: 30, period: 'day' },
    });
    const doc = await Tracker.findById(tracker.id).lean();
    expect(doc!.configuration!.metrics.map((m) => m.key)).toContain('reading_minutes');
    expect(doc!.planning).toBeNull(); // no task plan, no batching
  });
});

describe('nothing invalid can be saved', () => {
  it('rejects invalid drafts on autosave and on save, leaving the proposal untouched', async () => {
    const app = appWith(providerA());
    const c = await userOn(app);
    const { ready } = await readyProposalA(c);
    const base: NewTrackerDraft = ready.draft;

    const outOfRange = structuredClone(base);
    outOfRange.tasks[0]!.dueDate = '2026-12-01'; // before the start date
    const r1 = await c
      .patch(`/api/ai/proposals/${ready.id}`, { draft: outOfRange, revision: ready.revision })
      .expect(400);
    expect(r1.body.error.code).toBe('VALIDATION_ERROR');

    const cycle = structuredClone(base);
    cycle.tasks[0]!.dependsOn = [cycle.tasks[1]!.ref];
    cycle.tasks[1]!.dependsOn = [cycle.tasks[0]!.ref];
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: cycle,
      })
      .expect(400);

    const unknownMilestone = structuredClone(base);
    unknownMilestone.tasks[0]!.milestoneRef = 'nope';
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: unknownMilestone,
      })
      .expect(400);

    const extraKey = { ...structuredClone(base), ownerId: 'x' };
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: extraKey,
      })
      .expect(400);

    const badModel = structuredClone(base);
    badModel.progressModel = 'metric_target';
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: badModel,
      })
      .expect(400);

    expect(
      await Tracker.countDocuments({ 'source.proposalId': new Types.ObjectId(ready.id) }),
    ).toBe(0);
    const p = await AiProposal.findById(ready.id).lean();
    expect(p).toMatchObject({ status: 'ready', revision: ready.revision });
    expect(p!.expiresAt).toBeInstanceOf(Date);
  });

  it('refuses stale revisions (another tab) with 409', async () => {
    const app = appWith(providerA());
    const c = await userOn(app);
    const { ready } = await readyProposalA(c);
    await c
      .patch(`/api/ai/proposals/${ready.id}`, { draft: ready.draft, revision: ready.revision })
      .expect(200);
    await c
      .patch(`/api/ai/proposals/${ready.id}`, { draft: ready.draft, revision: ready.revision })
      .expect(409);
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: ready.draft,
      })
      .expect(409);
  });
});

describe('proposal TTL rules (DATABASE §2.14)', () => {
  it('a proposal within 5 minutes of expiry cannot be applied (410) and is left as it was', async () => {
    const app = appWith(providerA());
    const c = await userOn(app);
    const { ready } = await readyProposalA(c);
    const soon = new Date(clock.now().getTime() + 4 * 60_000);
    await AiProposal.updateOne({ _id: ready.id }, { $set: { expiresAt: soon } });
    const res = await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: ready.draft,
      })
      .expect(410);
    expect(res.body.error.code).toBe('PROPOSAL_EXPIRED');
    const p = await AiProposal.findById(ready.id).lean();
    expect(p).toMatchObject({ status: 'ready' });
    expect(p!.expiresAt!.getTime()).toBe(soon.getTime());
  });

  it('an aborted apply rolls back the claim: proposal back to ready with its expiresAt, no tracker', async () => {
    const app = appWith(providerA());
    const c = await userOn(app);
    const { ready } = await readyProposalA(c);
    const before = await AiProposal.findById(ready.id).lean();
    const me = await c.get('/api/auth/me').expect(200);
    const actor = {
      userId: new Types.ObjectId(me.body.data.id),
      timezone: 'Australia/Sydney',
      sessionId: new Types.ObjectId(),
    };
    await expect(
      saveFromProposal(
        actor,
        { proposalId: ready.id, revision: ready.revision, draft: ready.draft },
        clock.now(),
        {
          beforeCommit: async () => {
            throw new Error('simulated crash before commit');
          },
        },
      ),
    ).rejects.toThrow('simulated crash');
    const after = await AiProposal.findById(ready.id).lean();
    expect(after).toMatchObject({ status: 'ready', revision: before!.revision });
    expect(after!.expiresAt!.getTime()).toBe(before!.expiresAt!.getTime());
    expect(
      await Tracker.countDocuments({ 'source.proposalId': new Types.ObjectId(ready.id) }),
    ).toBe(0);
    expect(await Task.countDocuments({ title: ready.draft.tasks[0].title })).toBe(0);
  });

  it('the model guard refuses to put expiresAt back on an applied proposal', async () => {
    const app = appWith(providerA());
    const c = await userOn(app);
    const { ready } = await readyProposalA(c);
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: ready.draft,
      })
      .expect(201);
    await expect(
      AiProposal.updateOne({ _id: ready.id }, { $set: { expiresAt: new Date() } }),
    ).rejects.toThrow(/expiresAt/);
    await expect(
      AiProposal.findOneAndUpdate({ _id: ready.id }, { expiresAt: new Date(), status: 'applied' }),
    ).rejects.toThrow(/expiresAt/);
    const doc = await AiProposal.findById(ready.id);
    doc!.expiresAt = new Date();
    await expect(doc!.save()).rejects.toThrow(/expiresAt/);
  });
});

describe('AI unavailable, busy and quota', () => {
  it('with no AI configured, AI routes return 503 and manual creation still works', async () => {
    const app = appWith(null);
    const c = await userOn(app);
    const res = await c.post('/api/ai/intake', { prompt: PROMPT_A }).expect(503);
    expect(res.body.error).toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(res.body.error.message).toMatch(/manually/);
    await c
      .post('/api/trackers', { title: 'Manual', category: 'learning', startDate: '2027-01-04' })
      .expect(201);
  });

  it('persistent 503s → "AI is busy, try again" (after retries), recorded as busy usage', async () => {
    const busy = { error: new AiProviderError('unavailable', '503 high demand', 503) };
    const app = appWith(new FakeProvider({ intake: [busy] }));
    const c = await userOn(app);
    const res = await c.post('/api/ai/intake', { prompt: PROMPT_A }).expect(503);
    expect(res.body.error.message).toMatch(/busy.*try again/i);
    const u = await AiUsage.findOne({ requestType: 'intake', status: 'busy' })
      .sort({ createdAt: -1 })
      .lean();
    expect(u).toMatchObject({ retries: 2, errorCode: 'retries_exhausted' });
  });

  it('enforces the per-user daily quota (429) and reports usage', async () => {
    const app = appWith(providerA(), { generations: 1, requests: 2 });
    const c = await userOn(app);
    const intake = (await c.post('/api/ai/intake', { prompt: PROMPT_A }).expect(200)).body.data;
    await c.post(`/api/ai/proposals/${intake.id}/outline`, {}).expect(200);
    const limited = await c.post(`/api/ai/proposals/${intake.id}/tasks`).expect(429);
    expect(limited.body.error.code).toBe('AI_QUOTA_EXCEEDED');
    const usage = (await c.get('/api/me/ai-usage').expect(200)).body.data;
    expect(usage).toMatchObject({
      requests: { used: 2, limit: 2 },
      generations: { used: 1, limit: 1 },
      provider: 'fake',
    });

    // When it frees up: the oldest counted use + 24 h (rolling window), shown in the user's
    // timezone (Australia/Sydney) in the message and as an instant for the UI.
    const me = (await c.get('/api/auth/me').expect(200)).body.data;
    const users = await AiUsage.find({ userId: me.id, status: 'success' })
      .sort({ createdAt: 1 })
      .lean();
    const resetsAt = new Date(users[0]!.createdAt.getTime() + 24 * 3600_000).toISOString();
    expect(limited.body.error.retryAt).toBe(resetsAt);
    expect(usage.requests.resetsAt).toBe(resetsAt);
    const local = new Intl.DateTimeFormat('en-AU', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Australia/Sydney',
    }).format(new Date(resetsAt));
    expect(limited.body.error.message).toContain(`You can use AI again at ${local} on`);
    expect(limited.body.error.message).toContain('(your time)');
  });

  it("the provider's daily-quota error becomes 429 AI_QUOTA_EXCEEDED (not retried)", async () => {
    const provider = new FakeProvider({
      intake: [{ error: new AiProviderError('quota', 'requests per day exceeded', 429) }],
    });
    const app = appWith(provider);
    const c = await userOn(app);
    const res = await c.post('/api/ai/intake', { prompt: PROMPT_A }).expect(429);
    expect(res.body.error.code).toBe('AI_QUOTA_EXCEEDED');
    expect(provider.calls).toHaveLength(1);
  });
});

describe('authorization', () => {
  it("users cannot see, edit, save or discard someone else's proposal", async () => {
    const app = appWith(providerA());
    const owner = await userOn(app);
    const other = await userOn(app);
    const { ready } = await readyProposalA(owner);
    await other.get(`/api/ai/proposals/${ready.id}`).expect(404);
    await other
      .patch(`/api/ai/proposals/${ready.id}`, { draft: ready.draft, revision: ready.revision })
      .expect(404);
    await other.post(`/api/ai/proposals/${ready.id}/outline`, {}).expect(404);
    await other.post(`/api/ai/proposals/${ready.id}/reject`).expect(404);
    await other
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: ready.draft,
      })
      .expect(404);
    expect((await AiProposal.findById(ready.id).lean())!.status).toBe('ready');
  });

  it('a discarded proposal cannot be saved', async () => {
    const app = appWith(providerA());
    const c = await userOn(app);
    const { ready } = await readyProposalA(c);
    await c.post(`/api/ai/proposals/${ready.id}/reject`).expect(204);
    await c
      .post('/api/trackers/from-proposal', {
        proposalId: ready.id,
        revision: ready.revision,
        draft: ready.draft,
      })
      .expect(409);
  });
});
