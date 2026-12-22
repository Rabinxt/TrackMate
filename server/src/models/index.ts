/**
 * Mongoose models for Phase 3 (DATABASE.md §2.18): users, sessions, trackers, trackerMembers,
 * sections, milestones, tasks, activityLogs, progressSnapshots.
 * Calendar dates are `YYYY-MM-DD` strings; instants are Date (UTC).
 */
import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';
import {
  AGGREGATIONS,
  METRIC_KINDS,
  SCHEDULE_TYPES,
  type Aggregation,
  type MetricKind,
  type ProgressModel,
  type SkippedHandling,
  type TrackerCategory,
  type TrackerStatus,
  PRIORITIES,
  PROGRESS_MODELS,
  ROLES,
  SKIPPED_HANDLING,
  TASK_STATUSES,
  TRACKER_CATEGORIES,
  TRACKER_STATUSES,
} from '@trackmate/shared';

const calendarDate = { type: String, match: /^\d{4}-\d{2}-\d{2}$/ };
const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name });

// ---------------------------------------------------------------- users & sessions

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    username: { type: String, required: true, lowercase: true, trim: true, maxlength: 30 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    timezone: { type: String, required: true, maxlength: 64 },
    emailVerifiedAt: { type: Date, default: null },
    avatarUrl: { type: String, default: null },
    preferences: {
      theme: { type: String, enum: ['system', 'light', 'dark'], default: 'system' },
      weekStartsOn: { type: Number, enum: [1, 7], default: 1 },
    },
  },
  { timestamps: true },
);
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ username: 1 }, { unique: true });

const sessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true },
    userId: { ...ref('User'), required: true },
    lastUsedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    userAgent: { type: String, maxlength: 256, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ userId: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Single-use tokens sent by email (Phase 10: password reset). Only the SHA-256 hash is stored;
 * the TTL index removes expired ones. `email_verify` joins when email verification is built.
 */
const authTokenSchema = new Schema(
  {
    userId: { ...ref('User'), required: true },
    purpose: { type: String, enum: ['password_reset'], required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ userId: 1, purpose: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// ---------------------------------------------------------------- trackers & members

const trackerSchema = new Schema(
  {
    ownerId: { ...ref('User'), required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 2000 },
    goal: { type: String, default: '', maxlength: 500 },
    category: { type: String, enum: TRACKER_CATEGORIES, required: true },
    status: { type: String, enum: TRACKER_STATUSES, default: 'active' },
    startDate: { ...calendarDate, required: true },
    targetDate: { ...calendarDate, default: null },
    configuration: {
      modules: {
        plan: { type: Boolean, default: true },
        habits: { type: Boolean, default: false },
        metrics: { type: Boolean, default: false },
      },
      progress: {
        model: { type: String, enum: PROGRESS_MODELS, default: 'tasks' },
        metricKey: { type: String, default: null },
        skipped: { type: String, enum: SKIPPED_HANDLING, default: 'incomplete' },
      },
      // Metric definitions (DATABASE §2.4). Stored from Phase 4; entries arrive in Phase 5.
      metrics: {
        type: [
          new Schema(
            {
              key: { type: String, required: true },
              label: { type: String, required: true },
              kind: { type: String, enum: METRIC_KINDS, required: true },
              unit: { type: String, default: null },
              currency: { type: String, default: null },
              aggregation: { type: String, enum: AGGREGATIONS, required: true },
              target: {
                type: new Schema(
                  { value: Number, direction: { type: String, enum: ['increase', 'decrease'] } },
                  { _id: false },
                ),
                default: null,
              },
              baseline: { type: Number, default: null },
              allowOverTarget: { type: Boolean, default: false },
              archivedAt: { type: Date, default: null },
            },
            { _id: false },
          ),
        ],
        default: [],
      },
    },
    // Present for AI-planned trackers (Phase 4/5). Null = manual tracker, no task batching.
    planning: {
      type: new Schema(
        {
          generatedThrough: { ...calendarDate, required: true },
          batchWeeks: { type: Number, default: 2 },
          // Normalised intake brief (no PII); steers later task batches (Phase 5).
          brief: { type: Schema.Types.Mixed, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    sharing: { visibility: { type: String, enum: ['private', 'shared'], default: 'private' } },
    planVersion: { type: Number, default: 0 },
    progressCache: {
      percent: { type: Number, default: 0 },
      completed: { type: Number, default: 0 },
      eligible: { type: Number, default: 0 },
      isEmpty: { type: Boolean, default: true },
      expectedPercent: { type: Number, default: null },
      computedAt: { type: Date, default: null },
    },
    source: {
      kind: { type: String, enum: ['manual', 'ai'], default: 'manual' },
      proposalId: { ...ref('AiProposal'), default: null },
    },
  },
  { timestamps: true },
);
trackerSchema.index({ ownerId: 1, status: 1, updatedAt: -1 });

const trackerMemberSchema = new Schema({
  trackerId: { ...ref('Tracker'), required: true },
  userId: { ...ref('User'), required: true },
  role: { type: String, enum: ROLES, required: true },
  invitedBy: { ...ref('User'), default: null },
  joinedAt: { type: Date, default: () => new Date() },
});
trackerMemberSchema.index({ trackerId: 1, userId: 1 }, { unique: true });
trackerMemberSchema.index({ userId: 1, role: 1 });

// ---------------------------------------------------------------- plan

const sectionSchema = new Schema(
  {
    trackerId: { ...ref('Tracker'), required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 1000 },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);
sectionSchema.index({ trackerId: 1, order: 1 });

const milestoneSchema = new Schema(
  {
    trackerId: { ...ref('Tracker'), required: true },
    sectionId: { ...ref('Section'), default: null },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 2000 },
    dueDate: { ...calendarDate, default: null },
    order: { type: Number, default: 0 },
    weight: { type: Number, default: 1, min: 0.1, max: 10 },
    completionCriteria: { type: String, default: '', maxlength: 1000 },
    plannedTopics: { type: [String], default: [] },
    manuallyCompletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
milestoneSchema.index({ trackerId: 1, order: 1 });
milestoneSchema.index({ trackerId: 1, dueDate: 1 });

const taskSchema = new Schema(
  {
    trackerId: { ...ref('Tracker'), required: true },
    sectionId: { ...ref('Section'), default: null },
    milestoneId: { ...ref('Milestone'), default: null },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 4000 },
    completionCriteria: { type: String, default: '', maxlength: 1000 },
    status: { type: String, enum: TASK_STATUSES, default: 'not_started' },
    priority: { type: String, enum: PRIORITIES, default: 'medium' },
    dueDate: { ...calendarDate, default: null },
    estimatedMinutes: { type: Number, default: null, min: 0, max: 1440 },
    actualMinutes: { type: Number, default: null, min: 0, max: 1440 },
    weight: { type: Number, default: 1, min: 0.1, max: 10 },
    order: { type: Number, default: 0 },
    dependencies: { type: [Schema.Types.ObjectId], default: [] },
    resources: { type: [{ _id: false, title: String, url: String }], default: [] },
    tags: { type: [String], default: [] },
    completedAt: { type: Date, default: null },
    completedOn: { ...calendarDate, default: null },
    completedBy: { ...ref('User'), default: null },
    source: {
      kind: { type: String, enum: ['manual', 'ai'], default: 'manual' },
      batchProposalId: { ...ref('AiProposal'), default: null },
    },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
taskSchema.index({ trackerId: 1, deletedAt: 1, dueDate: 1 });
taskSchema.index({ trackerId: 1, milestoneId: 1, order: 1 });
taskSchema.index({ trackerId: 1, status: 1 });
taskSchema.index({ trackerId: 1, completedOn: 1 });

// ---------------------------------------------------------------- history

const activityLogSchema = new Schema(
  {
    userId: { ...ref('User'), required: true },
    trackerId: { ...ref('Tracker'), default: null },
    action: { type: String, required: true, maxlength: 60 },
    entity: { type: { type: String, maxlength: 30 }, id: Schema.Types.ObjectId },
    description: { type: String, default: '', maxlength: 300 },
    metadata: { type: Schema.Types.Mixed, default: {} },
    audit: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
activityLogSchema.index({ trackerId: 1, createdAt: -1 });
activityLogSchema.index({ userId: 1, createdAt: -1 });

const progressSnapshotSchema = new Schema(
  {
    trackerId: { ...ref('Tracker'), required: true },
    date: { ...calendarDate, required: true },
    percent: { type: Number, required: true },
    completed: { type: Number, required: true },
    eligible: { type: Number, required: true },
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);
progressSnapshotSchema.index({ trackerId: 1, date: 1 }, { unique: true });

// ---------------------------------------------------------------- habits (DATABASE §2.9; check-ins in Phase 5)

const habitSchema = new Schema(
  {
    trackerId: { ...ref('Tracker'), required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 1000 },
    schedule: {
      type: { type: String, enum: SCHEDULE_TYPES, required: true },
      weekdays: { type: [Number], default: [] },
      timesPerWeek: { type: Number, default: null },
      intervalDays: { type: Number, default: null },
    },
    /**
     * Schedule versions (oldest first) once the schedule has been changed; empty = `schedule` from
     * `startDate`. `schedule` always mirrors the latest version. Past days are judged by the
     * version in force then (shared/schedule/habits.ts).
     */
    scheduleHistory: {
      type: [
        new Schema(
          {
            effectiveFrom: { ...calendarDate, required: true },
            schedule: {
              type: { type: String, enum: SCHEDULE_TYPES, required: true },
              weekdays: { type: [Number], default: [] },
              timesPerWeek: { type: Number, default: null },
              intervalDays: { type: Number, default: null },
            },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    startDate: { ...calendarDate, required: true },
    endDate: { ...calendarDate, default: null },
    metricKeys: { type: [String], default: [] },
    target: {
      type: new Schema(
        { metricKey: String, value: Number, period: { type: String, enum: ['day', 'week'] } },
        { _id: false },
      ),
      default: null,
    },
    order: { type: Number, default: 0 },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
habitSchema.index({ trackerId: 1, archivedAt: 1, order: 1 });

// ---------------------------------------------------------------- entries (check-ins + metric logs, DATABASE §2.10)

const entrySchema = new Schema(
  {
    trackerId: { ...ref('Tracker'), required: true },
    userId: { ...ref('User'), required: true },
    kind: { type: String, enum: ['checkin', 'log'], required: true },
    habitId: { ...ref('Habit'), default: null },
    taskId: { ...ref('Task'), default: null },
    date: { ...calendarDate, required: true },
    status: { type: String, enum: ['done', 'skipped', null], default: null },
    // Values are stored typed; currency in minor units (DATABASE §1).
    values: {
      type: [{ _id: false, metric: String, num: Number, text: String, bool: Boolean }],
      default: [],
    },
    note: { type: String, default: '', maxlength: 1000 },
    recordedAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);
// One check-in per habit, per user, per day (an idempotent PUT).
entrySchema.index(
  { habitId: 1, userId: 1, date: 1 },
  { unique: true, partialFilterExpression: { kind: 'checkin' } },
);
entrySchema.index({ trackerId: 1, date: 1 });
entrySchema.index({ trackerId: 1, 'values.metric': 1, date: 1 });

// ---------------------------------------------------------------- invitations (DATABASE §2.16, Phase 9)

const invitationSchema = new Schema(
  {
    trackerId: { ...ref('Tracker'), required: true },
    invitedBy: { ...ref('User'), required: true },
    role: { type: String, enum: ['editor', 'viewer'], required: true },
    /** SHA-256 of the link token (the token itself is shown once and never stored). */
    tokenHash: { type: String, required: true },
    /** Set for an invitation by username: only that user can accept it. */
    inviteeUserId: { ...ref('User'), default: null },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'declined', 'revoked'],
      default: 'pending',
    },
    acceptedBy: { ...ref('User'), default: null },
    respondedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
invitationSchema.index({ tokenHash: 1 }, { unique: true });
invitationSchema.index({ trackerId: 1, status: 1 });
invitationSchema.index({ inviteeUserId: 1, status: 1 });

// ---------------------------------------------------------------- notes (DATABASE §2.11)

const noteSchema = new Schema(
  {
    userId: { ...ref('User'), required: true }, // author; only the author edits or deletes
    trackerId: { ...ref('Tracker'), required: true },
    taskId: { ...ref('Task'), default: null },
    title: { type: String, default: '', maxlength: 160 },
    // Markdown as written; rendered without raw HTML on the client.
    content: { type: String, required: true, maxlength: 20_000 },
  },
  { timestamps: true },
);
noteSchema.index({ trackerId: 1, updatedAt: -1 });
noteSchema.index({ userId: 1, updatedAt: -1 });
noteSchema.index({ taskId: 1 });

// ---------------------------------------------------------------- AI proposals & usage

export const PROPOSAL_STATUSES = [
  'clarifying',
  'draft',
  'ready',
  'applying',
  'applied',
  'rejected',
  'failed',
] as const;

const aiProposalSchema = new Schema(
  {
    userId: { ...ref('User'), required: true },
    trackerId: { ...ref('Tracker'), default: null },
    kind: { type: String, enum: ['new_tracker', 'task_batch', 'modification'], required: true },
    status: { type: String, enum: PROPOSAL_STATUSES, required: true },
    input: {
      prompt: { type: String, maxlength: 4000, default: '' },
      options: { type: Schema.Types.Mixed, default: {} },
      questions: { type: Schema.Types.Mixed, default: [] },
      answers: { type: Schema.Types.Mixed, default: [] },
      instruction: { type: String, maxlength: 1000, default: '' },
    },
    startDate: { ...calendarDate, default: null },
    brief: { type: Schema.Types.Mixed, default: null },
    draft: { type: Schema.Types.Mixed, default: null },
    revision: { type: Number, default: 0 },
    appliedAt: { type: Date, default: null },
    appliedTrackerId: { ...ref('Tracker'), default: null },
    /** Background generation of the outline + first tasks (Phase 6; services/ai/generationJob.ts). */
    generation: {
      state: { type: String, enum: ['idle', 'running', 'done', 'failed'], default: 'idle' },
      step: { type: String, enum: ['outline', 'tasks', null], default: null },
      startedAt: { type: Date, default: null },
      updatedAt: { type: Date, default: null },
      error: { type: Schema.Types.Mixed, default: null },
    },
    // Present ONLY while unapplied; the TTL index ignores documents without it (DATABASE §2.14).
    expiresAt: { type: Date },
  },
  { timestamps: true, minimize: false },
);
aiProposalSchema.index({ userId: 1, status: 1, createdAt: -1 });
aiProposalSchema.index({ trackerId: 1, createdAt: -1 });
aiProposalSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/** Guard (DATABASE §2.14 rule 3): no write may put expiresAt on an applying/applied proposal. */
function rejectExpiryOnApplied(update: Record<string, unknown>, currentStatus?: string): void {
  const set = (update.$set ?? {}) as Record<string, unknown>;
  const settingExpiry = 'expiresAt' in update || 'expiresAt' in set;
  const status = (set.status ?? update.status ?? currentStatus) as string | undefined;
  if (settingExpiry && (status === 'applying' || status === 'applied')) {
    throw new Error('aiProposals: expiresAt must not be set on an applying/applied proposal');
  }
}
aiProposalSchema.pre('save', function () {
  if ((this.status === 'applying' || this.status === 'applied') && this.expiresAt) {
    throw new Error('aiProposals: expiresAt must not be set on an applying/applied proposal');
  }
});
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate'] as const) {
  aiProposalSchema.pre(op, async function () {
    const update = (this.getUpdate() ?? {}) as Record<string, unknown>;
    const set = (update.$set ?? {}) as Record<string, unknown>;
    if (!('expiresAt' in update) && !('expiresAt' in set)) return;
    rejectExpiryOnApplied(update);
    // Also check the status the matched document(s) have now (an update that only sets expiresAt).
    const current = await this.model.find(this.getFilter()).select('status').lean();
    for (const doc of current) rejectExpiryOnApplied(update, (doc as { status?: string }).status);
  });
}

const aiUsageSchema = new Schema(
  {
    userId: { ...ref('User'), required: true },
    proposalId: { ...ref('AiProposal'), default: null },
    trackerId: { ...ref('Tracker'), default: null },
    requestType: { type: String, required: true, maxlength: 40 },
    model: { type: String, default: '' },
    promptVersion: { type: String, default: '' },
    status: {
      type: String,
      enum: ['success', 'invalid_output', 'busy', 'quota', 'error'],
      required: true,
    },
    errorCode: { type: String, default: null },
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
    thinkingTokens: { type: Number, default: 0 },
    attempts: { type: Number, default: 0 },
    retries: { type: Number, default: 0 },
    repairs: { type: Number, default: 0 },
    latencyMs: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
aiUsageSchema.index({ userId: 1, requestType: 1, createdAt: -1 });
aiUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86_400 });

// ---------------------------------------------------------------- exports

type WithId<T> = T & { _id: Types.ObjectId };
export type UserDoc = WithId<InferSchemaType<typeof userSchema>>;
export interface TrackerMetric {
  key: string;
  label: string;
  kind: MetricKind;
  unit: string | null;
  currency: string | null;
  aggregation: Aggregation;
  target: { value: number; direction: 'increase' | 'decrease' } | null;
  baseline: number | null;
  allowOverTarget: boolean;
  archivedAt: Date | null;
}

/** Explicit shape (Mongoose infers nested objects as optional). Matches trackerSchema. */
export interface TrackerDoc {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  title: string;
  description: string;
  goal: string;
  category: TrackerCategory;
  status: TrackerStatus;
  startDate: string;
  targetDate: string | null;
  configuration: {
    modules: { plan: boolean; habits: boolean; metrics: boolean };
    progress: { model: ProgressModel; metricKey: string | null; skipped: SkippedHandling };
    metrics: TrackerMetric[];
  };
  planning: { generatedThrough: string; batchWeeks: number; brief: unknown } | null;
  sharing: { visibility: 'private' | 'shared' };
  planVersion: number;
  progressCache: {
    percent: number;
    completed: number;
    eligible: number;
    isEmpty: boolean;
    expectedPercent: number | null;
    computedAt: Date | null;
  };
  source: { kind: 'manual' | 'ai'; proposalId: Types.ObjectId | null };
  createdAt: Date;
  updatedAt: Date;
}
export type SectionDoc = WithId<InferSchemaType<typeof sectionSchema>>;
export type MilestoneDoc = WithId<InferSchemaType<typeof milestoneSchema>>;
export type TaskDoc = WithId<InferSchemaType<typeof taskSchema>>;

export const User = mongoose.model('User', userSchema);
export const Session = mongoose.model('Session', sessionSchema);
export const AuthToken = mongoose.model('AuthToken', authTokenSchema);
export const Tracker = mongoose.model('Tracker', trackerSchema);
export const TrackerMember = mongoose.model('TrackerMember', trackerMemberSchema);
export const Section = mongoose.model('Section', sectionSchema);
export const Milestone = mongoose.model('Milestone', milestoneSchema);
export const Task = mongoose.model('Task', taskSchema);
export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
export const ProgressSnapshot = mongoose.model('ProgressSnapshot', progressSnapshotSchema);
export const Habit = mongoose.model('Habit', habitSchema);
export const Entry = mongoose.model('Entry', entrySchema);
export const Note = mongoose.model('Note', noteSchema);
export const Invitation = mongoose.model('Invitation', invitationSchema);
export type InvitationDoc = WithId<InferSchemaType<typeof invitationSchema>>;
export type NoteDoc = WithId<InferSchemaType<typeof noteSchema>>;
export type EntryDoc = WithId<InferSchemaType<typeof entrySchema>>;
export const AiProposal = mongoose.model('AiProposal', aiProposalSchema);
export const AiUsage = mongoose.model('AiUsage', aiUsageSchema);
export type HabitDoc = WithId<InferSchemaType<typeof habitSchema>>;

/** Creates collections and indexes up front (transactions cannot create collections implicitly on all servers). */
export async function ensureModels(): Promise<void> {
  await Promise.all(
    [
      User,
      Session,
      AuthToken,
      Tracker,
      TrackerMember,
      Section,
      Milestone,
      Task,
      ActivityLog,
      ProgressSnapshot,
      Habit,
      Entry,
      Note,
      Invitation,
      AiProposal,
      AiUsage,
    ].map(async (m) => {
      await m.createCollection();
      await m.syncIndexes();
    }),
  );
}
