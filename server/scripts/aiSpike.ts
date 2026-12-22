/**
 * Phase 2 Gemini spike: runs the six PROJECT_PLAN §21 prompts through intake → outline → first batch
 * against the real Gemini API and records validation results, latency and token use.
 *
 *   npm run ai:spike -- [--runs 1] [--only A,C] [--thinking low|medium|high] [--model id] [--timeout ms (step deadline)] [--no-control] [--tag name]
 *
 * Writes server/test/fixtures/ai/<model>/<prompt set>/<id>/*.json (valid outputs from each prompt's
 * first fully successful run, used by offline tests), invalid/*.json (rejected attempts) and
 * spike-results[.tag].json + spike-report[.tag].md (`--tag` keeps a top-up run from overwriting).
 * `--report-only` regenerates the report from saved results without calling the API.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  sessionDate,
  type AiBrief,
  type OutlineOutput,
  type PlanCalendar,
  type TaskBatchOutput,
} from '@trackmate/shared';
import { GeminiProvider } from '../src/services/gemini/geminiProvider.js';
import {
  AiBusyError,
  AiCallError,
  AiInvalidOutputError,
  type AttemptRecord,
  type PipelineResult,
} from '../src/services/gemini/pipeline.js';
import { Planner, PROMPT_SET, PROMPT_VERSIONS } from '../src/services/gemini/planner.js';
import type { ThinkingLevel } from '../src/services/gemini/provider.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.resolve(root, '../test/fixtures/ai');
let OUT = FIXTURES; // set to FIXTURES/<main model>/<prompt set> in main()
const savedFixtures = new Set<string>();
const START_DATE = '2027-01-04'; // a Monday, fixed for reproducibility

interface SpikePrompt {
  id: string;
  name: string;
  prompt: string;
  expect: (r: { brief?: AiBrief; outline?: OutlineOutput; tasks?: TaskBatchOutput }) => string[];
}

const has = (cond: boolean, msg: string) => (cond ? [] : [msg]);
const metricLike = (o: OutlineOutput | undefined, re: RegExp) =>
  !!o?.metrics.some((m) => re.test(`${m.key} ${m.label}`));

// Prompts are verbatim from PROJECT_PLAN.md §21. `expect` encodes its "Expected" bullets.
const PROMPTS: SpikePrompt[] = [
  {
    id: 'A',
    name: 'Learning (cybersecurity)',
    prompt:
      'I want to learn cybersecurity from zero. I can study one hour every day. Create a six-month learning roadmap with practical exercises, weekly milestones and daily tasks.',
    expect: ({ brief, outline, tasks }) => [
      ...has(outline?.category === 'learning', 'category learning'),
      ...has(!!outline?.modules.plan, 'plan module'),
      ...has(
        (outline?.milestones.length ?? 0) >= 24,
        `weekly milestones (~26), got ${outline?.milestones.length}`,
      ),
      ...has(brief?.minutesPerDay === 60, `60 min/day, got ${brief?.minutesPerDay}`),
      ...has(
        !!tasks && new Set(tasks.tasks.map((t) => `${t.week}:${t.session}`)).size >= 12,
        'daily tasks across the window',
      ),
      ...has(
        !!tasks?.tasks.some((t) => t.kind === 'practice' || t.kind === 'build'),
        'practical exercises',
      ),
    ],
  },
  {
    id: 'B',
    name: 'Project (Unreal open-world game)',
    prompt:
      'I want to build a 3D open-world game in Unreal Engine. I am working alone and can spend two hours per day. Create a realistic six-month development tracker.',
    expect: ({ brief, outline, tasks }) => [
      ...has(outline?.category === 'project', 'category project'),
      ...has((outline?.sections.length ?? 0) >= 3, 'development phases'),
      ...has((outline?.milestones.length ?? 0) >= 6, 'milestones'),
      ...has(brief?.minutesPerDay === 120, `120 min/day, got ${brief?.minutesPerDay}`),
      ...has(!!tasks?.tasks.some((t) => t.dependsOn.length > 0), 'task dependencies'),
      ...has(new Set(tasks?.tasks.map((t) => t.priority)).size >= 2, 'varied priorities'),
    ],
  },
  {
    id: 'C',
    name: 'Habit (reading)',
    prompt: 'I want to read for 30 minutes every day and track my consistency for 90 days.',
    expect: ({ outline }) => [
      ...has(outline?.category === 'habit', 'category habit'),
      ...has(outline?.progressModel === 'habit', 'habit progress model'),
      ...has(
        outline?.habits.some((h) => h.scheduleType === 'daily') ?? false,
        'daily habit schedule',
      ),
      ...has((outline?.milestones.length ?? 0) <= 20, 'no per-day milestones'),
      ...has(outline?.durationWeeks === 13, `90 days ≈ 13 weeks, got ${outline?.durationWeeks}`),
    ],
  },
  {
    id: 'D',
    name: 'Exam (IELTS)',
    prompt:
      'I have four months to prepare for IELTS. Create a study tracker covering reading, listening, speaking and writing. I can study one hour daily.',
    expect: ({ outline, tasks }) => {
      const text = JSON.stringify(outline ?? {}).toLowerCase();
      return [
        ...has(outline?.category === 'exam', 'category exam'),
        ...has(
          ['reading', 'listening', 'speaking', 'writing'].every((s) => text.includes(s)),
          'all four skills',
        ),
        ...has(/practice test|mock test|mock exam|full test/.test(text), 'practice tests'),
        ...has(/revision|review/.test(text), 'revision milestones'),
        ...has((tasks?.tasks.length ?? 0) >= 14, 'daily activities'),
      ];
    },
  },
  {
    id: 'E',
    name: 'Finance (save AUD 5,000)',
    prompt: 'I want to save AUD 5,000 in ten months. Track my contributions and remaining target.',
    expect: ({ outline }) => {
      const m = outline?.metrics.find((x) => x.key === outline.progressMetricKey);
      return [
        ...has(outline?.category === 'finance', 'category finance'),
        ...has(outline?.progressModel === 'metric_target', 'metric_target progress'),
        ...has(m?.targetValue === 5000, `target 5000, got ${m?.targetValue}`),
        ...has(
          m?.kind === 'currency' && m.aggregation === 'sum',
          'currency metric summed (contributions)',
        ),
        ...has(
          outline?.durationWeeks === 43 || outline?.durationWeeks === 44,
          `10 months ≈ 43-44 weeks, got ${outline?.durationWeeks}`,
        ),
      ];
    },
  },
  {
    id: 'F',
    name: 'Custom (game dev log)',
    prompt:
      'I want to track my game development daily. I want to record development hours, features completed, bugs fixed and what I plan to do tomorrow.',
    expect: ({ outline }) => [
      ...has(
        outline?.category === 'custom' || outline?.category === 'project',
        `category custom, got ${outline?.category}`,
      ),
      ...has(metricLike(outline, /hour|minute|time/), 'hours metric'),
      ...has(metricLike(outline, /feature/), 'features metric'),
      ...has(metricLike(outline, /bug/), 'bugs metric'),
      ...has(!!outline?.metrics.some((m) => m.kind === 'text'), 'text metric for tomorrow plan'),
      ...has(!!outline?.modules.habits || !!outline?.modules.metrics, 'daily records'),
    ],
  },
];

const CONTROL: SpikePrompt = {
  id: 'X',
  name: 'Control: under-specified (should clarify)',
  prompt: 'I want to learn cybersecurity.',
  expect: () => [],
};

interface StepRecord {
  step: 'intake' | 'intake_answered' | 'outline' | 'tasks';
  ok: boolean;
  calls: number;
  firstAttemptValid: boolean;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  errorIssues: string[];
  warnings: string[];
  failure?: string;
  attempts: Omit<AttemptRecord, 'rawText'>[];
}

interface PromptRecord {
  id: string;
  name: string;
  run: number;
  status: string;
  clarificationQuestions: string[];
  steps: StepRecord[];
  expectationsFailed: string[];
  summary: Record<string, unknown>;
  /** Writes this run's fixtures if the prompt succeeded and none were saved yet (removed before saving results). */
  flush?: () => void;
}

function summariseIssues(attempts: AttemptRecord[]) {
  return attempts.flatMap((a, i) =>
    a.issues
      .filter((x) => x.severity === 'error')
      .map((x) => `#${i + 1} ${x.code} ${x.path}: ${x.message}`),
  );
}

function stepFrom<T>(step: StepRecord['step'], res: PipelineResult<T>): StepRecord {
  return {
    step,
    ok: true,
    calls: res.attempts.length,
    firstAttemptValid: res.attempts[0]?.outcome === 'valid',
    latencyMs: res.latencyMs,
    inputTokens: res.usage.inputTokens,
    outputTokens: res.usage.outputTokens,
    thinkingTokens: res.usage.thinkingTokens,
    errorIssues: summariseIssues(res.attempts),
    warnings: res.warnings.map((w) => `${w.code} ${w.path}: ${w.message}`),
    attempts: res.attempts.map(({ rawText: _r, ...a }) => a),
  };
}

function stepFromError(step: StepRecord['step'], err: unknown): StepRecord {
  const attempts =
    err instanceof AiInvalidOutputError || err instanceof AiCallError || err instanceof AiBusyError
      ? err.attempts
      : [];
  const sum = (k: 'inputTokens' | 'outputTokens' | 'thinkingTokens') =>
    attempts.reduce((s, a) => s + a.usage[k], 0);
  return {
    step,
    ok: false,
    calls: attempts.length,
    firstAttemptValid: false,
    latencyMs: attempts.reduce((s, a) => s + a.latencyMs, 0),
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
    thinkingTokens: sum('thinkingTokens'),
    errorIssues: summariseIssues(attempts),
    warnings: [],
    failure:
      err instanceof AiCallError
        ? `provider:${err.providerError.kind} ${err.providerError.message.replace(/https?:\/\/\S+/g, '<url>').slice(0, 400)}`
        : err instanceof AiBusyError
          ? `busy:${err.reason} (last error: ${err.lastError?.kind ?? 'n/a'})`
          : err instanceof AiInvalidOutputError
            ? 'invalid output after repair'
            : String(err),
    attempts: attempts.map(({ rawText: _r, ...a }) => a),
  };
}

function save(rel: string, data: unknown) {
  const file = path.join(OUT, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function saveInvalid(id: string, run: number, step: string, attempts: AttemptRecord[]) {
  attempts.forEach((a, i) => {
    if (a.outcome !== 'invalid') return;
    let raw: unknown = a.rawText;
    try {
      raw = JSON.parse(a.rawText ?? '');
    } catch {
      /* keep raw text */
    }
    save(`invalid/${id}-run${run}-${step}-attempt${i + 1}.json`, {
      issues: a.issues,
      finishReason: a.finishReason,
      raw,
    });
  });
}

async function runPrompt(
  planner: Planner,
  p: SpikePrompt,
  run: number,
  model: Record<string, string>,
): Promise<PromptRecord> {
  const rec: PromptRecord = {
    id: p.id,
    name: p.name,
    run,
    status: 'ok',
    clarificationQuestions: [],
    steps: [],
    expectationsFailed: [],
    summary: {},
  };
  // Fixtures come from the first run of this prompt that succeeds end to end.
  const pending: [string, unknown][] = [];
  const fixture = (step: string, data: unknown, extra: Record<string, unknown> = {}) => {
    pending.push([
      `${p.id}/${step}.json`,
      {
        promptVersion:
          PROMPT_VERSIONS[step === 'tasks' ? 'task_batch' : (step as 'intake' | 'outline')],
        model: step === 'intake' ? model.light : model.main,
        ...extra,
        output: data,
      },
    ]);
  };
  rec.flush = () => {
    if (rec.status !== 'ok' || savedFixtures.has(p.id)) return;
    savedFixtures.add(p.id);
    rmSync(path.join(OUT, p.id), { recursive: true, force: true });
    for (const [file, data] of pending) save(file, data);
  };

  // 1. Intake
  let brief: AiBrief;
  try {
    const intake = await planner.intake({ prompt: p.prompt });
    rec.steps.push(stepFrom('intake', intake));
    saveInvalid(p.id, run, 'intake', intake.attempts);
    fixture('intake', intake.data, { prompt: p.prompt });
    brief = intake.data.brief;
    if (intake.data.status === 'needs_clarification') {
      rec.clarificationQuestions = intake.data.questions.map((q) => q.text);
      if (p.id === 'X') {
        rec.summary = { questions: intake.data.questions };
        return rec; // the control prompt only tests intake
      }
      // Unexpected for the §21 prompts: answer with the first suggestion and continue.
      const answered = await planner.intake({
        prompt: p.prompt,
        answers: intake.data.questions.map((q) => ({
          question: q.text,
          answer: q.suggestions[0] ?? 'Use a sensible default',
        })),
      });
      rec.steps.push(stepFrom('intake_answered', answered));
      brief = answered.data.brief;
    } else if (p.id === 'X') {
      rec.summary = { note: 'did not ask for clarification', brief };
      return rec;
    }
  } catch (err) {
    rec.steps.push(stepFromError('intake', err));
    rec.status = 'failed:intake';
    return rec;
  }

  // 2. Outline
  let outline: OutlineOutput;
  try {
    const res = await planner.outline(brief);
    rec.steps.push(stepFrom('outline', res));
    saveInvalid(p.id, run, 'outline', res.attempts);
    fixture('outline', res.data, { brief });
    outline = res.data;
  } catch (err) {
    rec.steps.push(stepFromError('outline', err));
    if (err instanceof AiInvalidOutputError) saveInvalid(p.id, run, 'outline', err.attempts);
    rec.status = 'failed:outline';
    rec.expectationsFailed = p.expect({ brief });
    return rec;
  }

  // 3. First task batch (only for plans that need tasks)
  let tasks: TaskBatchOutput | undefined;
  const calendar: PlanCalendar = { startDate: START_DATE, studyDays: brief.studyDays };
  if (outline.modules.plan && brief.needsDailyTasks) {
    try {
      const res = await planner.firstBatch(brief, outline, calendar);
      rec.steps.push(stepFrom('tasks', res));
      saveInvalid(p.id, run, 'tasks', res.attempts);
      fixture('tasks', res.data, {
        brief,
        calendar,
        window: res.window,
        minutesPerDay: brief.minutesPerDay,
      });
      tasks = res.data;
    } catch (err) {
      rec.steps.push(stepFromError('tasks', err));
      if (err instanceof AiInvalidOutputError) saveInvalid(p.id, run, 'tasks', err.attempts);
      rec.status = 'failed:tasks';
    }
  }

  rec.expectationsFailed = p.expect({ brief, outline, tasks });
  rec.summary = {
    category: outline.category,
    modules: outline.modules,
    progressModel: outline.progressModel,
    durationWeeks: outline.durationWeeks,
    minutesPerDay: brief.minutesPerDay,
    studyDays: brief.studyDays,
    sections: outline.sections.length,
    milestones: outline.milestones.length,
    habits: outline.habits.map((h) => `${h.title} (${h.scheduleType})`),
    metrics: outline.metrics.map(
      (m) =>
        `${m.key}:${m.kind}/${m.aggregation}${m.targetValue !== null ? ` target ${m.targetValue}` : ''}`,
    ),
    tasks: tasks?.tasks.length ?? 0,
    sampleTasks: tasks?.tasks.slice(0, 4).map((t) => ({
      date: sessionDate(calendar, t.week, t.session),
      title: t.title,
      minutes: t.estimatedMinutes,
      milestone: t.milestoneTempId,
    })),
  };
  return rec;
}

function pct(n: number, d: number) {
  return d ? `${Math.round((n / d) * 100)}%` : 'n/a';
}

function report(records: PromptRecord[], meta: Record<string, unknown>): string {
  const lines: string[] = [];
  lines.push('# Gemini spike report', '', '```json', JSON.stringify(meta, null, 2), '```', '');
  lines.push(
    '| Prompt | Run | Step | Result | Calls | Calls by outcome | Latency (s) | Input tok | Output tok | Thinking tok | Errors seen |',
  );
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of records) {
    for (const s of r.steps) {
      lines.push(
        `| ${r.id} | ${r.run} | ${s.step} | ${s.ok ? 'valid' : `**${s.failure}**`} | ${s.calls} | ${s.attempts.map((a) => (a.outcome === 'provider_error' ? `error:${a.errorKind}` : a.outcome)).join(' → ')} | ${(s.latencyMs / 1000).toFixed(1)} | ${s.inputTokens} | ${s.outputTokens} | ${s.thinkingTokens} | ${s.errorIssues.length ? s.errorIssues.slice(0, 3).join('<br>').replace(/\|/g, '/') : '-'} |`,
      );
    }
  }
  const steps = records.flatMap((r) => r.steps);
  const calls = steps.flatMap((s) => s.attempts);
  const responses = calls.filter((a) => a.outcome !== 'provider_error');
  const invalid = responses.filter((a) => a.outcome === 'invalid');
  const providerErrors = calls.filter((a) => a.outcome === 'provider_error');
  const repaired = steps.filter((s) => s.attempts.some((a) => a.kind === 'repair'));
  lines.push('', '## Totals', '');
  lines.push(
    `- Steps: ${steps.length}; succeeded: ${steps.filter((s) => s.ok).length}; failed: ${steps.filter((s) => !s.ok).length}`,
  );
  lines.push(
    `- **Validation failure rate** (model responses rejected by Zod/semantic checks): ${pct(invalid.length, responses.length)} (${invalid.length}/${responses.length})`,
  );
  lines.push(`- Steps that needed a repair call: ${repaired.length}/${steps.length}`);
  lines.push(
    `- **Provider error rate** (calls that got no response): ${pct(providerErrors.length, calls.length)} (${providerErrors.length}/${calls.length}: ${providerErrors.map((a) => a.errorKind).join(', ') || 'none'})`,
  );
  const byStep = (name: string) => steps.filter((s) => s.step === name && s.ok);
  for (const name of ['intake', 'outline', 'tasks']) {
    const xs = byStep(name);
    if (!xs.length) continue;
    const avg = (f: (s: StepRecord) => number) =>
      Math.round(xs.reduce((a, s) => a + f(s), 0) / xs.length);
    lines.push(
      `- ${name}: avg latency ${(avg((s) => s.latencyMs) / 1000).toFixed(1)} s (max ${(Math.max(...xs.map((s) => s.latencyMs)) / 1000).toFixed(1)} s), avg tokens in/out/thinking ${avg((s) => s.inputTokens)}/${avg((s) => s.outputTokens)}/${avg((s) => s.thinkingTokens)}`,
    );
  }
  lines.push('', '## Expectations (§21 "Expected" bullets)', '');
  for (const r of records) {
    lines.push(
      `- **${r.id} ${r.name}** (run ${r.run}): ${r.status}${r.clarificationQuestions.length ? `; asked: ${r.clarificationQuestions.join(' / ')}` : ''}; ${r.expectationsFailed.length ? `missed: ${r.expectationsFailed.join('; ')}` : r.id === 'X' ? 'control' : 'all met'}`,
    );
  }
  lines.push('', '## Warnings', '');
  for (const r of records)
    for (const s of r.steps)
      if (s.warnings.length)
        lines.push(
          `- ${r.id}/${s.step}: ${s.warnings.slice(0, 6).join('; ')}${s.warnings.length > 6 ? ` (+${s.warnings.length - 6} more)` : ''}`,
        );
  lines.push('', '## Summaries', '');
  for (const r of records)
    lines.push(`### ${r.id} run ${r.run}`, '```json', JSON.stringify(r.summary, null, 1), '```');
  return `${lines.join('\n')}\n`;
}

async function main() {
  const { values } = parseArgs({
    options: {
      runs: { type: 'string', default: '1' },
      only: { type: 'string' },
      thinking: { type: 'string', default: 'low' },
      'no-control': { type: 'boolean', default: false },
      model: { type: 'string' },
      timeout: { type: 'string' },
      pause: { type: 'string', default: '5000' },
      'report-only': { type: 'boolean', default: false },
      tag: { type: 'string' },
    },
  });
  process.loadEnvFile(path.resolve(root, '../.env'));
  const apiKey = process.env.GEMINI_API_KEY;
  const main = values.model ?? process.env.GEMINI_MODEL;
  const light = process.env.GEMINI_MODEL_LIGHT;
  if (!main) throw new Error('Set GEMINI_MODEL or pass --model');
  OUT = path.join(FIXTURES, main, PROMPT_SET);
  if (values['report-only']) {
    const saved = JSON.parse(readFileSync(path.join(OUT, 'spike-results.json'), 'utf8')) as {
      meta: Record<string, unknown>;
      records: PromptRecord[];
    };
    writeFileSync(path.join(OUT, 'spike-report.md'), report(saved.records, saved.meta));
    console.log(`Report regenerated: ${path.join(OUT, 'spike-report.md')}`);
    return;
  }
  if (!apiKey || !light)
    throw new Error(
      'GEMINI_API_KEY, GEMINI_MODEL and GEMINI_MODEL_LIGHT must be set in server/.env',
    );

  const planner = new Planner(new GeminiProvider(apiKey), {
    model: main,
    modelLight: light,
    timeoutMs: Number(values.timeout ?? process.env.AI_TIMEOUT_MS ?? 45_000),
    thinking: values.thinking as ThinkingLevel,
    temperature: 1,
    batchWeeks: { min: 2, max: 4 },
  });

  const only = values.only?.split(',').map((s) => s.trim().toUpperCase());
  const selected = [...PROMPTS, ...(values['no-control'] ? [] : [CONTROL])].filter(
    (p) => !only || only.includes(p.id),
  );
  const runs = Number(values.runs);
  const records: PromptRecord[] = [];
  for (let run = 1; run <= runs; run++) {
    for (const p of selected) {
      process.stdout.write(`run ${run} ${p.id} ${p.name} … `);
      const rec = await runPrompt(planner, p, run, { main, light });
      rec.flush?.();
      delete rec.flush;
      records.push(rec);
      await new Promise((r) => setTimeout(r, Number(values.pause)));
      console.log(
        `${rec.status} | ${rec.steps.map((s) => `${s.step}:${s.ok ? 'ok' : 'FAIL'}(${s.calls} call, ${(s.latencyMs / 1000).toFixed(1)}s)`).join(' ')}${rec.expectationsFailed.length ? ` | missed: ${rec.expectationsFailed.join('; ')}` : ''}`,
      );
    }
  }
  const meta = {
    date: new Date().toISOString(),
    models: { main, light },
    thinking: values.thinking,
    temperature: 1,
    retryPolicy: 'default (2 transient retries ~1s/~3s, 1 repair, step deadline = timeoutMs)',
    timeoutMs: Number(values.timeout ?? process.env.AI_TIMEOUT_MS ?? 45_000),
    runs,
    startDate: START_DATE,
    promptSet: PROMPT_SET,
    promptVersions: PROMPT_VERSIONS,
  };
  const suffix = values.tag ? `.${values.tag}` : '';
  save(`spike-results${suffix}.json`, { meta, records });
  writeFileSync(path.join(OUT, `spike-report${suffix}.md`), report(records, meta));
  console.log(`\nReport: ${path.join(OUT, `spike-report${suffix}.md`)}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
