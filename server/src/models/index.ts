/**
 * Mongoose models for Phase 3 (DATABASE.md §2.18): users, sessions, trackers, trackerMembers,
 * sections, milestones, tasks, activityLogs, progressSnapshots.
 * Calendar dates are `YYYY-MM-DD` strings; instants are Date (UTC).
 */
import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';
import {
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
    },
    // Present for AI-planned trackers (Phase 4/5). Null = manual tracker, no task batching.
    planning: {
      type: new Schema(
        {
          generatedThrough: { ...calendarDate, required: true },
          batchWeeks: { type: Number, default: 2 },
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
    source: { kind: { type: String, enum: ['manual', 'ai'], default: 'manual' } },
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
    source: { kind: { type: String, enum: ['manual', 'ai'], default: 'manual' } },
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

// ---------------------------------------------------------------- exports

type WithId<T> = T & { _id: Types.ObjectId };
export type UserDoc = WithId<InferSchemaType<typeof userSchema>>;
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
  };
  planning: { generatedThrough: string; batchWeeks: number } | null;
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
  source: { kind: 'manual' | 'ai' };
  createdAt: Date;
  updatedAt: Date;
}
export type SectionDoc = WithId<InferSchemaType<typeof sectionSchema>>;
export type MilestoneDoc = WithId<InferSchemaType<typeof milestoneSchema>>;
export type TaskDoc = WithId<InferSchemaType<typeof taskSchema>>;

export const User = mongoose.model('User', userSchema);
export const Session = mongoose.model('Session', sessionSchema);
export const Tracker = mongoose.model('Tracker', trackerSchema);
export const TrackerMember = mongoose.model('TrackerMember', trackerMemberSchema);
export const Section = mongoose.model('Section', sectionSchema);
export const Milestone = mongoose.model('Milestone', milestoneSchema);
export const Task = mongoose.model('Task', taskSchema);
export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
export const ProgressSnapshot = mongoose.model('ProgressSnapshot', progressSnapshotSchema);

/** Creates collections and indexes up front (transactions cannot create collections implicitly on all servers). */
export async function ensureModels(): Promise<void> {
  await Promise.all(
    [
      User,
      Session,
      Tracker,
      TrackerMember,
      Section,
      Milestone,
      Task,
      ActivityLog,
      ProgressSnapshot,
    ].map(async (m) => {
      await m.createCollection();
      await m.syncIndexes();
    }),
  );
}
