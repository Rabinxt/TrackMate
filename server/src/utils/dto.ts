/** Maps documents to the API shapes defined in @trackmate/shared (explicit, so nothing leaks). */
import type {
  Habit,
  Metric,
  Milestone,
  MilestoneProgress,
  ProgressSummary,
  Role,
  Section,
  Task,
  Tracker,
  User,
} from '@trackmate/shared';
import type {
  HabitDoc,
  MilestoneDoc,
  SectionDoc,
  TaskDoc,
  TrackerDoc,
  TrackerMetric,
  UserDoc,
} from '../models/index.js';
import { idStr } from './ids.js';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toUserDto(u: UserDoc): User {
  return {
    id: u._id.toHexString(),
    name: u.name,
    username: u.username,
    email: u.email,
    timezone: u.timezone,
    createdAt: u.createdAt.toISOString(),
  };
}

export function toTrackerDto(
  t: TrackerDoc,
  role: Role,
  progress?: ProgressSummary & { expectedPercent: number | null },
): Tracker {
  const p = progress ?? t.progressCache;
  return {
    id: t._id.toHexString(),
    title: t.title,
    description: t.description,
    goal: t.goal,
    category: t.category,
    status: t.status,
    startDate: t.startDate,
    targetDate: t.targetDate ?? null,
    progressConfig: {
      model: t.configuration.progress.model,
      skipped: t.configuration.progress.skipped,
    },
    progress: {
      percent: p.percent,
      completed: p.completed,
      eligible: p.eligible,
      isEmpty: p.isEmpty,
      expectedPercent: p.expectedPercent ?? null,
    },
    role,
    ownerId: t.ownerId.toHexString(),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function toSectionDto(s: SectionDoc): Section {
  return {
    id: s._id.toHexString(),
    trackerId: s.trackerId.toHexString(),
    title: s.title,
    description: s.description,
    order: s.order,
  };
}

export function toMilestoneDto(m: MilestoneDoc, progress: MilestoneProgress): Milestone {
  return {
    id: m._id.toHexString(),
    trackerId: m.trackerId.toHexString(),
    sectionId: idStr(m.sectionId),
    title: m.title,
    description: m.description,
    dueDate: m.dueDate ?? null,
    weight: m.weight,
    order: m.order,
    completionCriteria: m.completionCriteria,
    manuallyCompletedAt: iso(m.manuallyCompletedAt),
    progress: {
      percent: progress.percent,
      completed: progress.completed,
      eligible: progress.eligible,
      capped: progress.capped,
      fullyPlanned: progress.fullyPlanned,
      status: progress.status,
    },
  };
}

export function toTaskDto(t: TaskDoc, liveTaskIds?: Set<string>): Task {
  const deps = t.dependencies.map((d) => d.toHexString());
  return {
    id: t._id.toHexString(),
    trackerId: t.trackerId.toHexString(),
    milestoneId: idStr(t.milestoneId),
    sectionId: idStr(t.sectionId),
    title: t.title,
    description: t.description,
    completionCriteria: t.completionCriteria,
    status: t.status,
    priority: t.priority,
    dueDate: t.dueDate ?? null,
    estimatedMinutes: t.estimatedMinutes ?? null,
    actualMinutes: t.actualMinutes ?? null,
    weight: t.weight,
    order: t.order,
    // Dependencies on deleted tasks are dropped from the view (history stays in the document).
    dependencies: liveTaskIds ? deps.filter((d) => liveTaskIds.has(d)) : deps,
    resources: t.resources.map((r) => ({ title: r.title ?? '', url: r.url ?? '' })),
    tags: t.tags,
    completedAt: iso(t.completedAt),
    completedOn: t.completedOn ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function toHabitDto(h: HabitDoc): Habit {
  return {
    id: h._id.toHexString(),
    title: h.title,
    description: h.description,
    schedule: {
      type: h.schedule!.type,
      weekdays: h.schedule!.weekdays,
      timesPerWeek: h.schedule!.timesPerWeek ?? null,
      intervalDays: h.schedule!.intervalDays ?? null,
    },
    metricKeys: h.metricKeys,
    target: h.target
      ? {
          metricKey: h.target.metricKey ?? '',
          value: h.target.value ?? 0,
          period: h.target.period ?? 'day',
        }
      : null,
  };
}

export function toMetricDto(m: TrackerMetric): Metric {
  const scale = m.kind === 'currency' ? 100 : 1; // money is stored in minor units
  return {
    key: m.key,
    label: m.label,
    kind: m.kind,
    unit: m.unit,
    currency: m.currency,
    aggregation: m.aggregation,
    target: m.target ? { value: m.target.value / scale, direction: m.target.direction } : null,
  };
}
