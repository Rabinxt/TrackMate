/**
 * AI_PROVIDER=fake: replays real Gemini outputs recorded by the spike
 * (server/test/fixtures/ai/<model>/<prompt set>/<A-F>/{intake,outline,tasks}.json), so the full
 * generation flow works offline and in end-to-end tests. Development and tests only.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AiProviderError,
  type AiProvider,
  type StructuredRequest,
  type StructuredResponse,
} from './provider.js';

/** Picks the recorded scenario closest to the request text (the six §21 prompts). */
export function scenarioFor(text: string): string {
  // Outline step: the input carries the structured brief; route on its fields, not its prose.
  const brief = /<brief>\s*([\s\S]*?)\s*<\/brief>/.exec(text)?.[1];
  if (brief) {
    try {
      const b = JSON.parse(brief) as { category?: string; needsDailyTasks?: boolean };
      const byCategory: Record<string, string> = {
        learning: 'A',
        exam: 'D',
        habit: 'C',
        finance: 'E',
        custom: 'F',
      };
      if (b.category === 'project') return b.needsDailyTasks ? 'B' : 'F';
      if (b.category && byCategory[b.category]) return byCategory[b.category]!;
    } catch {
      /* task-batch briefs are partial; fall through to keywords */
    }
  }
  const t = text.toLowerCase();
  // Most specific first: an exam plan mentions "reading", a game log mentions "game".
  if (/ielts|toefl|\bexam\b/.test(t)) return 'D';
  if (
    /development hours|bugs[ _]fixed|features[ _]completed|plan to do tomorrow|dev log|game dev(elopment)? log/.test(
      t,
    )
  )
    return 'F';
  if (/unreal|open-world|open world/.test(t)) return 'B';
  if (/\bsave\b|saving|\baud\b|\$\s?\d|contribution/.test(t)) return 'E';
  if (/\bread(ing)?\b|reading habit|streak|consisten/.test(t)) return 'C';
  if (/cyber|security/.test(t)) return 'A';
  if (/\bgame\b/.test(t)) return 'B';
  return 'A';
}

const FILE: Record<'intake' | 'outline' | 'task_batch', string> = {
  intake: 'intake.json',
  outline: 'outline.json',
  task_batch: 'tasks.json',
};

interface ContextTask {
  alias: string;
  milestone: string | null;
  title: string;
  due: number | null;
  status: string;
  estimate: number | null;
  locked: boolean;
}

/** Task lines from the AI context (format documented in services/ai/contextBuilder.ts). */
export function contextTasks(input: string): ContextTask[] {
  const out: ContextTask[] = [];
  const re =
    /^(T\d+) \| (M\d+|-) \| (.*?) \| (due today|due ([+-]?\d+)(?: \(overdue\))?|no date) \| (\w+) \| \w+ \| (\d+|\?) min( \| LOCKED)?$/gm;
  for (const m of input.matchAll(re)) {
    out.push({
      alias: m[1]!,
      milestone: m[2] === '-' ? null : m[2]!,
      title: m[3]!,
      due: m[4] === 'due today' ? 0 : m[5] !== undefined ? Number(m[5]) : null,
      status: m[6]!,
      estimate: m[7] === '?' ? null : Number(m[7]),
      locked: !!m[8],
    });
  }
  return out;
}

/**
 * Offline answers for assists and modifications (there are no recorded Gemini outputs for these):
 * small, deterministic and valid for the context they were given. Development and tests only.
 */
function offlineAnswer(req: StructuredRequest): unknown {
  const tasks = contextTasks(req.input).filter((t) => !t.locked);
  const firstFocus = /<focus_task>\n(T\d+) \| [^|]+ \| (.*?) \|/.exec(req.input)?.[2];
  if (req.task === 'assist') {
    const kind = /<request>\n(\w+)/.exec(req.input)?.[1] ?? '';
    const names = tasks.slice(0, 3).map((t) => t.title);
    return {
      title: firstFocus
        ? `About "${firstFocus}"`
        : kind.startsWith('Review')
          ? 'Your week'
          : 'Suggested next steps',
      markdown: firstFocus
        ? `**${firstFocus}** builds a foundation for the next tasks.\n\n- Read the overview\n- Try it hands-on\n- Write down what you learned`
        : 'Here is where to focus next, based on your open tasks and progress.',
      items: names.length ? names.map((n) => `Work on "${n}"`) : ['Add a task to get started'],
    };
  }
  const preset = /<request>\n(.*)/.exec(req.input)?.[1] ?? '';
  const ops: unknown[] = [];
  const base = {
    ref: null,
    milestoneRef: null,
    title: null,
    description: null,
    priority: null,
    estimatedMinutes: null,
    dueOffsetDays: null,
  };
  if (preset.startsWith('Some unfinished tasks are overdue')) {
    tasks
      .filter((t) => t.due !== null && t.due < 0)
      .slice(0, 10)
      .forEach((t, i) =>
        ops.push({
          ...base,
          op: 'update_task',
          ref: t.alias,
          dueOffsetDays: 1 + Math.floor(i / 2),
          reason: 'Moves overdue work into the next days, two a day.',
        }),
      );
  } else if (preset.startsWith('Make the remaining plan easier')) {
    tasks
      .filter((t) => (t.estimate ?? 0) >= 20)
      .slice(0, 3)
      .forEach((t) =>
        ops.push({
          ...base,
          op: 'update_task',
          ref: t.alias,
          estimatedMinutes: Math.max(10, Math.round((t.estimate ?? 30) / 2 / 5) * 5),
          reason: 'A shorter session is easier to keep up.',
        }),
      );
  } else {
    const t = tasks[0];
    if (t)
      ops.push({
        ...base,
        op: 'update_task',
        ref: t.alias,
        priority: 'high',
        reason: 'Do this first.',
      });
    ops.push({
      ...base,
      op: 'create_task',
      milestoneRef: t?.milestone ?? null,
      title: 'Stretch practice session',
      estimatedMinutes: 45,
      dueOffsetDays: 2,
      priority: 'medium',
      reason: 'Adds practice beyond the basics.',
    });
  }
  return {
    summary: ops.length ? 'Adjusts the plan as requested.' : 'No changes are needed.',
    operations: ops,
  };
}

export class FixtureProvider implements AiProvider {
  readonly name = 'fake' as const;

  constructor(private readonly dir: string) {}

  async generate(req: StructuredRequest): Promise<StructuredResponse> {
    if (req.task === 'assist' || req.task === 'modify') {
      return {
        text: JSON.stringify(offlineAnswer(req)),
        finishReason: 'STOP',
        latencyMs: 5,
        model: 'fixture:offline',
        usage: { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 },
      };
    }
    const scenario = scenarioFor(req.input);
    const file = path.join(this.dir, scenario, FILE[req.task]);
    if (!existsSync(file)) {
      throw new AiProviderError(
        'unavailable',
        `No recorded AI fixture for scenario ${scenario} (${req.task}).`,
      );
    }
    const { output } = JSON.parse(readFileSync(file, 'utf8')) as { output: unknown };
    return {
      text: JSON.stringify(output),
      finishReason: 'STOP',
      latencyMs: 5,
      model: `fixture:${scenario}`,
      usage: { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 },
    };
  }
}
