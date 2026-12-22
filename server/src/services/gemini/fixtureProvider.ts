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

const FILE: Record<StructuredRequest['task'], string> = {
  intake: 'intake.json',
  outline: 'outline.json',
  task_batch: 'tasks.json',
};

export class FixtureProvider implements AiProvider {
  readonly name = 'fake' as const;

  constructor(private readonly dir: string) {}

  async generate(req: StructuredRequest): Promise<StructuredResponse> {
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
