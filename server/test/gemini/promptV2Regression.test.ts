/**
 * Prompt v2 regression: the real v1 outputs recorded in Phase 2 had three known quality problems.
 * The v2 semantic checks must flag exactly those (and nothing new on the outputs that were fine).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OutlineOutputSchema, validateOutline, type AiBrief } from '@trackmate/shared';

const V1 = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/ai/gemini-3.5-flash-lite/v1',
);

/** v1 outlines predate habit.target; treat a missing target as null. */
function loadV1(id: string) {
  const raw = JSON.parse(readFileSync(path.join(V1, id, 'outline.json'), 'utf8')) as {
    output: { habits: Record<string, unknown>[] };
    brief: AiBrief;
  };
  raw.output.habits = raw.output.habits.map((h) => ({ target: null, ...h }));
  const outline = OutlineOutputSchema.parse(raw.output);
  const errors = validateOutline(outline, raw.brief)
    .filter((i) => i.severity === 'error')
    .map((i) => i.code);
  return { outline, errors };
}

describe('v2 checks on real v1 outputs', () => {
  it('A (cybersecurity): flags the redundant daily study habit, density is fine', () => {
    const { outline, errors } = loadV1('A');
    expect(outline.habits.map((h) => h.title)).toEqual(['Daily Cybersecurity Study']);
    expect(errors).toEqual(['REDUNDANT_STUDY_HABIT']);
  });

  it('B (Unreal game): flags the redundant dev-session habit and 6 milestones over 26 weeks', () => {
    const { errors } = loadV1('B');
    expect(errors.sort()).toEqual(['MILESTONES_TOO_SPARSE', 'REDUNDANT_STUDY_HABIT']);
  });

  it('C (reading 30 min/day): flags the per-day amount stored as a total, and the missing per-day target', () => {
    const { outline, errors } = loadV1('C');
    expect(outline.metrics.find((m) => m.key === 'reading_minutes')?.targetValue).toBe(30);
    expect(errors.sort()).toEqual(['HABIT_TARGET_MISSING', 'PER_PERIOD_AS_TOTAL']);
  });

  it('D (IELTS): flags 3 milestones over 17 weeks and the redundant study habit', () => {
    const { outline, errors } = loadV1('D');
    expect(outline.milestones).toHaveLength(3);
    expect(errors.sort()).toEqual(['MILESTONES_TOO_SPARSE', 'REDUNDANT_STUDY_HABIT']);
  });

  it.each(['E', 'F'])('%s: still passes (no false positives)', (id) => {
    expect(loadV1(id).errors).toEqual([]);
  });
});
