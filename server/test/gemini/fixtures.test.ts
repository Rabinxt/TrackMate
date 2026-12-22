/**
 * Real Gemini outputs recorded by the spike (npm run ai:spike) for the CURRENT prompt set must keep
 * passing the current schemas and semantic validators. Rejected attempts (invalid/) must keep failing.
 * Older prompt sets (e.g. v1) are covered by promptV2Regression.test.ts.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  hasErrors,
  IntakeOutputSchema,
  OutlineOutputSchema,
  TaskBatchOutputSchema,
  validateIntake,
  validateOutline,
  validateTaskBatch,
  type AiBrief,
  type PlanCalendar,
  type ValidationIssue,
} from '@trackmate/shared';

import { PROMPT_SET } from '../../src/services/gemini/planner.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/ai');
const read = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;
const errorCodes = (issues: { severity: string; code: string }[]) =>
  issues.filter((i) => i.severity === 'error').map((i) => i.code);

// <model>/<PROMPT_SET>/ folders that exist.
const models = existsSync(ROOT)
  ? readdirSync(ROOT, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(path.join(ROOT, d.name, PROMPT_SET)))
      .map((d) => d.name)
  : [];
const DIR_OF = (model: string) => path.join(ROOT, model, PROMPT_SET);

describe('recorded Gemini fixtures', () => {
  it('has fixtures for at least one model', () => {
    expect(models.some((m) => existsSync(path.join(DIR_OF(m), 'A', 'intake.json')))).toBe(true);
  });

  for (const model of models) {
    const prompts = readdirSync(DIR_OF(model), { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== 'invalid')
      .map((d) => d.name);
    // A model folder may hold only a report (e.g. a run that failed on quota): nothing to test.
    if (prompts.length === 0) continue;

    describe(`${model}/${PROMPT_SET}`, () => {
      for (const id of prompts) {
        const base = path.join(DIR_OF(model), id);
        it(`${id}: intake, outline and tasks pass validation`, () => {
          const intake = IntakeOutputSchema.parse(
            read<{ output: unknown }>(path.join(base, 'intake.json')).output,
          );
          expect(errorCodes(validateIntake(intake))).toEqual([]);

          const outlineFile = path.join(base, 'outline.json');
          if (!existsSync(outlineFile)) return; // the control prompt stops at intake
          const o = read<{ output: unknown; brief: AiBrief }>(outlineFile);
          const outline = OutlineOutputSchema.parse(o.output);
          expect(errorCodes(validateOutline(outline, o.brief))).toEqual([]);

          const tasksFile = path.join(base, 'tasks.json');
          if (!existsSync(tasksFile)) return;
          const t = read<{
            output: unknown;
            calendar: PlanCalendar;
            window: { fromWeek: number; toWeek: number };
            minutesPerDay: number | null;
          }>(tasksFile);
          const batch = TaskBatchOutputSchema.parse(t.output);
          const issues = validateTaskBatch(batch, {
            outline,
            calendar: t.calendar,
            window: t.window,
            minutesPerDay: t.minutesPerDay,
          });
          expect(errorCodes(issues)).toEqual([]);
        });
      }

      const invalidDir = path.join(DIR_OF(model), 'invalid');
      if (existsSync(invalidDir)) {
        for (const file of readdirSync(invalidDir)) {
          it(`invalid/${file} is still rejected`, () => {
            const { raw, issues } = read<{ raw: unknown; issues: ValidationIssue[] }>(
              path.join(invalidDir, file),
            );
            expect(hasErrors(issues)).toBe(true);
            const step = file.includes('-outline-')
              ? OutlineOutputSchema
              : file.includes('-tasks-')
                ? TaskBatchOutputSchema
                : IntakeOutputSchema;
            // Schema failures must still fail the schema; semantic failures are covered by the validator tests.
            if (issues.some((i) => i.code.startsWith('SCHEMA_') || i.code === 'INVALID_JSON')) {
              expect(step.safeParse(raw).success).toBe(false);
            }
          });
        }
      }
    });
  }
});
