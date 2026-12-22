/**
 * Phase 7: read-only assists and modification proposals (preview → select → apply), with the
 * safety rules: completed work is never changed, removals only when selected, staleness, access,
 * and what the model is (not) shown.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import {
  ActivityLog,
  AiProposal,
  Milestone,
  Note,
  Task,
  Tracker,
  TrackerMember,
} from '../../src/models/index.js';
import { Planner } from '../../src/services/gemini/planner.js';
import type {
  AiProvider,
  StructuredRequest,
  StructuredResponse,
} from '../../src/services/gemini/provider.js';
import { client, makeApp, signUp, startDb, testClock, type Client } from '../helpers/api.js';

/** Returns queued outputs per task and records every request. */
class ScriptedProvider implements AiProvider {
  readonly name = 'fake' as const;
  requests: StructuredRequest[] = [];
  queue: Partial<Record<StructuredRequest['task'], unknown[]>> = {};
  async generate(req: StructuredRequest): Promise<StructuredResponse> {
    this.requests.push(req);
    const next = this.queue[req.task]?.shift();
    if (next === undefined) throw new Error(`no scripted output for ${req.task}`);
    return {
      text: JSON.stringify(next),
      finishReason: 'STOP',
      latencyMs: 1,
      model: 'scripted',
      usage: { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 },
    };
  }
}

let stop: () => Promise<void>;
beforeAll(async () => {
  stop = await startDb('assist-modify-test');
});
afterAll(async () => stop());

const provider = new ScriptedProvider();
// Wednesday 6 Jan 2027, 09:00 in Sydney.
const clock = testClock('2027-01-05T22:00:00.000Z');
const app = makeApp({
  now: clock.now,
  ai: {
    planner: new Planner(provider, {
      model: 'm',
      modelLight: 'l',
      timeoutMs: 45_000,
      thinking: 'low',
      temperature: 1,
      batchWeeks: { min: 2, max: 4 },
      retry: { delaysMs: [] },
    }),
    provider: 'fake',
    quotas: { generations: 100, requests: 1000 },
    burst: { windowMs: 60_000, limit: 1000 },
  },
});

const op = (o: Record<string, unknown>) => ({
  ref: null,
  milestoneRef: null,
  title: null,
  description: null,
  priority: null,
  estimatedMinutes: null,
  dueOffsetDays: null,
  reason: 'Helps.',
  ...o,
});

async function setup() {
  const c = client(app);
  const u = await signUp(c, { timezone: 'Australia/Sydney' });
  const t = (
    await c
      .post('/api/trackers', {
        title: 'Learn Linux',
        category: 'learning',
        goal: 'CLI confidence',
        startDate: '2026-12-30',
        targetDate: '2027-02-28',
      })
      .expect(201)
  ).body.data;
  const ms = (
    await c
      .post(`/api/trackers/${t.id}/milestones`, { title: 'Week 1: Shell', dueDate: '2027-01-10' })
      .expect(201)
  ).body.data;
  const task = async (title: string, extra: Record<string, unknown> = {}) =>
    (
      await c
        .post(`/api/trackers/${t.id}/tasks`, {
          title,
          milestoneId: ms.id,
          estimatedMinutes: 60,
          ...extra,
        })
        .expect(201)
    ).body.data;
  const done = await task('Install a distro', { dueDate: '2027-01-01' });
  const overdue = await task('Learn cd and ls', { dueDate: '2027-01-04' });
  const started = await task('Practise grep', { dueDate: '2027-01-08' });
  const later = await task('Optional: vim basics', { dueDate: '2027-01-09' });
  await c.post(`/api/tasks/${done.id}/complete`, {}).expect(200);
  await c.patch(`/api/tasks/${started.id}`, { status: 'in_progress' }).expect(200);
  await c
    .post(`/api/trackers/${t.id}/notes`, { title: 'Private', content: 'my secret diary entry' })
    .expect(201);
  return { c, u, t, ms, done, overdue, started, later };
}
/** Alias of a task in the last prompt (T#), read from the context lines. */
const aliasOf = (title: string) => {
  const input = provider.requests.at(-1)!.input;
  const m = new RegExp(
    `^(T\\d+) \\| [^|]+ \\| ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\|`,
    'm',
  ).exec(input);
  if (!m) throw new Error(`alias for ${title} not found in prompt`);
  return m[1]!;
};

describe('read-only assists', () => {
  it('explains a task from a minimal context and writes nothing', async () => {
    const s = await setup();
    const before = await Promise.all([
      Task.countDocuments(),
      Note.countDocuments(),
      AiProposal.countDocuments(),
      ActivityLog.countDocuments(),
    ]);
    provider.queue.assist = [
      {
        title: 'About cd and ls',
        markdown: '**cd** changes directory.',
        items: ['Open a terminal', 'Run ls'],
      },
    ];
    const res = await s.c
      .post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'explain_task', taskId: s.overdue.id })
      .expect(200);
    expect(res.body.data).toEqual({
      kind: 'explain_task',
      title: 'About cd and ls',
      markdown: '**cd** changes directory.',
      items: ['Open a terminal', 'Run ls'],
    });
    expect(
      await Promise.all([
        Task.countDocuments(),
        Note.countDocuments(),
        AiProposal.countDocuments(),
        ActivityLog.countDocuments(),
      ]),
    ).toEqual(before);

    const input = provider.requests.at(-1)!.input;
    expect(input).toContain('<focus_task>');
    expect(input).toContain('Learn cd and ls');
    expect(input).toMatch(/due -2 \(overdue\)/); // dates as offsets from the user's today (6 Jan)
    expect(input).not.toMatch(/[a-f0-9]{24}/); // no database ids
    expect(input).not.toContain(s.u.email);
    expect(input).not.toContain('secret diary'); // notes only on request
    expect(input).toContain('Install a distro | due -5 | completed | medium | 60 min | LOCKED');
  });

  it('notes only when asked; weekly review gets app-computed stats; validation and access', async () => {
    const s = await setup();
    provider.queue.assist = [{ title: 'Week', markdown: 'Good week.', items: [] }];
    await s.c
      .post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'weekly_review', includeNotes: true })
      .expect(200);
    const input = provider.requests.at(-1)!.input;
    expect(input).toContain('secret diary');
    expect(input).toContain('<weekly_stats');
    expect(input).toContain('tasks completed: 1');

    await s.c.post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'explain_task' }).expect(400);
    await s.c
      .post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'next_steps', extra: 1 })
      .expect(400);
    const other = await setup();
    await s.c
      .post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'explain_task', taskId: other.overdue.id })
      .expect(400);

    // Viewers may ask (read-only); strangers get 404.
    const viewer = client(app);
    const v = await signUp(viewer);
    await TrackerMember.create({
      trackerId: new Types.ObjectId(s.t.id),
      userId: new Types.ObjectId(v.id),
      role: 'viewer',
    });
    provider.queue.assist = [{ title: 'Next', markdown: 'Do grep.', items: ['grep'] }];
    await viewer.post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'next_steps' }).expect(200);
    await other.c.post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'next_steps' }).expect(404);
  });
});

describe('modification proposals', () => {
  it('previews a diff; applies only the selected changes in one transaction', async () => {
    const s = await setup();
    // First call builds the context; script the answer from the aliases it contained.
    provider.queue.modify = [];
    const ask = () => s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'recover_missed' });
    // Peek at the context by asking once with an empty answer.
    provider.queue.modify.push({ summary: 'Nothing to do.', operations: [] });
    expect((await ask().expect(200)).body.data.operations).toEqual([]);
    const tOver = aliasOf('Learn cd and ls');
    const tStarted = aliasOf('Practise grep');
    const tLater = aliasOf('Optional: vim basics');
    provider.queue.modify.push({
      summary: 'Catch up this week.',
      operations: [
        op({ op: 'update_task', ref: tOver, dueOffsetDays: 1 }),
        op({ op: 'update_task', ref: tStarted, priority: 'medium' }), // already medium: dropped
        op({ op: 'create_milestone', ref: 'NM1', title: 'Catch-up week', dueOffsetDays: 7 }),
        op({
          op: 'create_task',
          milestoneRef: 'NM1',
          title: 'Review week 1',
          dueOffsetDays: 2,
          estimatedMinutes: 30,
        }),
        op({ op: 'propose_remove_task', ref: tLater, reason: 'Optional and the plan is behind.' }),
      ],
    });
    const p = (await ask().expect(200)).body.data;
    expect(p.summary).toBe('Catch up this week.');
    expect(p.warnings.join(' ')).toMatch(/left out/);
    expect(p.operations).toHaveLength(4);
    const [ms, upd, create, removal] = [
      p.operations.find((o: { op: string }) => o.op === 'create_milestone'),
      p.operations.find((o: { op: string }) => o.op === 'update_task'),
      p.operations.find((o: { op: string }) => o.op === 'create_task'),
      p.operations.find((o: { op: string }) => o.op === 'propose_remove_task'),
    ];
    expect(upd).toMatchObject({
      target: { kind: 'task', title: 'Learn cd and ls' },
      before: { dueDate: '2027-01-04' },
      after: { dueDate: '2027-01-07' },
      removal: false,
    });
    expect(create).toMatchObject({
      before: null,
      after: { title: 'Review week 1', dueDate: '2027-01-08', milestone: 'Catch-up week' },
      requires: [ms.id],
    });
    expect(removal).toMatchObject({ removal: true, target: { title: 'Optional: vim basics' } });
    // Nothing written yet.
    expect((await Task.findById(s.overdue.id).lean())!.dueDate).toBe('2027-01-04');

    // A task in a new milestone needs that milestone selected too.
    await s.c
      .post(`/api/ai/modifications/${p.id}/apply`, { acceptedOperationIds: [create.id] })
      .expect(400);
    const planVersion = (await Tracker.findById(s.t.id).lean())!.planVersion;
    const applied = (
      await s.c
        .post(`/api/ai/modifications/${p.id}/apply`, {
          acceptedOperationIds: [upd.id, ms.id, create.id],
        })
        .expect(200)
    ).body.data;
    expect(applied).toEqual({ applied: 3, created: 2, updated: 1, removed: 0 });
    expect((await Task.findById(s.overdue.id).lean())!.dueDate).toBe('2027-01-07');
    const newMs = await Milestone.findOne({ trackerId: s.t.id, title: 'Catch-up week' }).lean();
    expect(
      await Task.findOne({ title: 'Review week 1', milestoneId: newMs!._id }).lean(),
    ).toMatchObject({ dueDate: '2027-01-08', estimatedMinutes: 30 });
    expect((await Task.findById(s.later.id).lean())!.deletedAt).toBeNull(); // removal not selected
    expect((await Tracker.findById(s.t.id).lean())!.planVersion).toBe(planVersion + 1);
    const feed = (await s.c.get(`/api/trackers/${s.t.id}/activity`).expect(200)).body.data;
    expect(feed[0]).toMatchObject({
      action: 'plan.changed',
      description: 'Applied 3 AI-suggested changes',
    });
    await s.c.post(`/api/ai/modifications/${p.id}/apply`, { acceptedOperationIds: [] }).expect(409);
  });

  it('removes a task only when that removal is selected (soft delete)', async () => {
    const s = await setup();
    provider.queue.modify = [{ summary: 'x', operations: [] }];
    await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'simplify' }).expect(200);
    provider.queue.modify = [
      {
        summary: 'Trim.',
        operations: [op({ op: 'propose_remove_task', ref: aliasOf('Optional: vim basics') })],
      },
    ];
    const p = (
      await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'simplify' }).expect(200)
    ).body.data;
    await s.c
      .post(`/api/ai/modifications/${p.id}/apply`, { acceptedOperationIds: [p.operations[0].id] })
      .expect(200);
    expect((await Task.findById(s.later.id).lean())!.deletedAt).not.toBeNull();
    const list = (await s.c.get(`/api/trackers/${s.t.id}/tasks`).expect(200)).body.data;
    expect(list.map((t: { title: string }) => t.title)).not.toContain('Optional: vim basics');
  });

  it('never changes completed work: refused by validation (with one repair) and at apply time', async () => {
    const s = await setup();
    provider.queue.modify = [{ summary: 'x', operations: [] }];
    await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'harder' }).expect(200);
    const tDone = aliasOf('Install a distro');
    const tOver = aliasOf('Learn cd and ls');
    const bad = {
      summary: 'Redo.',
      operations: [op({ op: 'update_task', ref: tDone, title: 'Install Arch' })],
    };
    // Invalid twice → 502, nothing stored or changed.
    provider.queue.modify = [bad, bad];
    const count = await AiProposal.countDocuments({ kind: 'modification' });
    const res = await s.c
      .post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'harder' })
      .expect(502);
    expect(res.body.error.code).toBe('AI_INVALID_OUTPUT');
    expect(provider.requests.at(-1)!.input).toMatch(
      /COMPLETED_LOCKED|completed work can't be changed/,
    );
    expect(await AiProposal.countDocuments({ kind: 'modification' })).toBe(count);
    expect((await Task.findById(s.done.id).lean())!.title).toBe('Install a distro');

    // Invalid, then repaired → a valid proposal.
    provider.queue.modify = [
      bad,
      { summary: 'Fixed.', operations: [op({ op: 'update_task', ref: tOver, priority: 'high' })] },
    ];
    const p = (
      await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'harder' }).expect(200)
    ).body.data;
    expect(p.operations).toHaveLength(1);

    // The task gets completed before applying: refused (stale), nothing changed.
    await s.c.post(`/api/tasks/${s.overdue.id}/complete`, {}).expect(200);
    const stale = await s.c
      .post(`/api/ai/modifications/${p.id}/apply`, { acceptedOperationIds: [p.operations[0].id] })
      .expect(409);
    expect(stale.body.error.code).toBe('PROPOSAL_STALE');
    expect((await Task.findById(s.overdue.id).lean())!.priority).toBe('medium');
    expect((await AiProposal.findById(p.id).lean())!.status).toBe('ready'); // claim rolled back
  });

  it('stale after a manual edit, expired, rejected; access rules', async () => {
    const s = await setup();
    provider.queue.modify = [{ summary: 'x', operations: [] }];
    await s.c
      .post(`/api/trackers/${s.t.id}/ai/modify`, {
        preset: 'custom',
        instruction: 'Make grep high priority',
      })
      .expect(200);
    const tStarted = aliasOf('Practise grep');
    expect(provider.requests.at(-1)!.input).toContain(
      '<user_instruction>\nMake grep high priority',
    );
    const one = {
      summary: 'Prioritise.',
      operations: [op({ op: 'update_task', ref: tStarted, priority: 'high' })],
    };

    provider.queue.modify = [one];
    const p1 = (
      await s.c
        .post(`/api/trackers/${s.t.id}/ai/modify`, {
          preset: 'custom',
          instruction: 'Make grep high priority',
        })
        .expect(200)
    ).body.data;
    await s.c.patch(`/api/tasks/${s.started.id}`, { title: 'Practise grep and find' }).expect(200);
    const stale = await s.c
      .post(`/api/ai/modifications/${p1.id}/apply`, { acceptedOperationIds: [p1.operations[0].id] })
      .expect(409);
    expect(stale.body.error.code).toBe('PROPOSAL_STALE');

    provider.queue.modify = [
      { ...one, operations: [op({ op: 'update_task', ref: tStarted, priority: 'low' })] },
    ];
    const p2 = (
      await s.c
        .post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'custom', instruction: 'Lower it' })
        .expect(200)
    ).body.data;
    await s.c.post(`/api/ai/modifications/${p2.id}/reject`, {}).expect(204);
    await s.c
      .post(`/api/ai/modifications/${p2.id}/apply`, { acceptedOperationIds: [] })
      .expect(409);

    provider.queue.modify = [
      { ...one, operations: [op({ op: 'update_task', ref: tStarted, priority: 'low' })] },
    ];
    const p3 = (
      await s.c
        .post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'custom', instruction: 'Lower it' })
        .expect(200)
    ).body.data;
    clock.set(new Date(new Date(p3.expiresAt).getTime() - 60_000).toISOString());
    await s.c
      .post(`/api/ai/modifications/${p3.id}/apply`, { acceptedOperationIds: [p3.operations[0].id] })
      .expect(410);
    clock.set('2027-01-05T22:00:00.000Z');

    // Validation of the request; viewers can't modify; others see nothing.
    await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'custom' }).expect(400);
    await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'simplify', foo: 1 }).expect(400);
    const viewer = client(app);
    const v = await signUp(viewer);
    await TrackerMember.create({
      trackerId: new Types.ObjectId(s.t.id),
      userId: new Types.ObjectId(v.id),
      role: 'viewer',
    });
    await viewer.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'simplify' }).expect(403);
    await viewer.get(`/api/ai/modifications/${p1.id}`).expect(404);
    const other: Client = client(app);
    await signUp(other);
    await other.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'simplify' }).expect(404);
    await other
      .post(`/api/ai/modifications/${p1.id}/apply`, { acceptedOperationIds: [] })
      .expect(404);
  });
});

describe('what the user sees from the model', () => {
  it('never shows aliases, and says so when every suggestion matches the plan already', async () => {
    const s = await setup();
    provider.queue.modify = [{ summary: 'x', operations: [] }];
    await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'recover_missed' }).expect(200);
    const tOver = aliasOf('Learn cd and ls');

    provider.queue.assist = [
      {
        title: `About ${tOver}`,
        markdown: `Start with ${tOver}; T99 is not a task.`,
        items: [`Finish ${tOver}`],
      },
    ];
    const a = (
      await s.c.post(`/api/trackers/${s.t.id}/ai/assist`, { kind: 'next_steps' }).expect(200)
    ).body.data;
    expect(a).toMatchObject({
      title: 'About "Learn cd and ls"',
      markdown: 'Start with "Learn cd and ls"; T99 is not a task.',
      items: ['Finish "Learn cd and ls"'],
    });

    // All suggested changes equal the current plan: nothing to apply, and the summary says so.
    provider.queue.modify = [
      {
        summary: `Keeps ${tOver} as it is.`,
        operations: [
          op({ op: 'update_task', ref: tOver, priority: 'medium', reason: `Keep ${tOver}.` }),
        ],
      },
    ];
    const p = (
      await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'recover_missed' }).expect(200)
    ).body.data;
    expect(p.operations).toEqual([]);
    expect(p.summary).toBe(
      'Your plan already matches these suggestions, so there is nothing to change.',
    );

    provider.queue.modify = [
      {
        summary: `Moves ${tOver} to tomorrow.`,
        operations: [
          op({ op: 'update_task', ref: tOver, dueOffsetDays: 1, reason: `${tOver} is overdue.` }),
        ],
      },
    ];
    const q = (
      await s.c.post(`/api/trackers/${s.t.id}/ai/modify`, { preset: 'recover_missed' }).expect(200)
    ).body.data;
    expect(q.summary).toBe('Moves "Learn cd and ls" to tomorrow.');
    expect(q.operations[0].reason).toBe('"Learn cd and ls" is overdue.');
  });
});
