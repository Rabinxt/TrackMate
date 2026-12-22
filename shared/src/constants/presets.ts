import type { ProgressModel, SkippedHandling, TrackerCategory } from './enums.js';

export interface CategoryPreset {
  label: string;
  progress: { model: ProgressModel; skipped: SkippedHandling };
}

/**
 * Defaults for manually created trackers. A category is a preset, not behaviour (ARCHITECTURE §2.1).
 * Phase 3 ships the plan module only, so every preset uses task-based progress; habits and metrics
 * presets (habit / metric_target models) arrive in Phase 5. AI-generated plans use `milestones`.
 */
export const CATEGORY_PRESETS: Record<TrackerCategory, CategoryPreset> = {
  learning: { label: 'Learning', progress: { model: 'tasks', skipped: 'incomplete' } },
  habit: { label: 'Habit', progress: { model: 'tasks', skipped: 'incomplete' } },
  project: { label: 'Project', progress: { model: 'tasks', skipped: 'incomplete' } },
  fitness: { label: 'Fitness', progress: { model: 'tasks', skipped: 'incomplete' } },
  exam: { label: 'Exam preparation', progress: { model: 'tasks', skipped: 'incomplete' } },
  personal: { label: 'Personal goal', progress: { model: 'tasks', skipped: 'incomplete' } },
  finance: { label: 'Finance & savings', progress: { model: 'tasks', skipped: 'incomplete' } },
  custom: { label: 'Custom', progress: { model: 'tasks', skipped: 'incomplete' } },
};
