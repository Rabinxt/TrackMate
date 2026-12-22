# TrackMate AI — Database Design

Status: **Approved (Phase 0), with review changes applied 2026-12-22.** MongoDB via Mongoose: an Atlas free cluster in development, Atlas in production, and an in-memory replica set in tests. A replica set is used everywhere because transactions require one.

See also: [ARCHITECTURE.md](ARCHITECTURE.md) · [API.md](API.md)

---

## 1. Conventions

* **IDs:** `_id: ObjectId`, always generated server-side. AI temp IDs (`"m1"`, `"t7"`) and context aliases (`T3`) are never stored as identifiers.
* **Instants:** BSON `Date` (UTC): `createdAt`, `updatedAt`, `completedAt`, `expiresAt`, … Mongoose `timestamps: true` where noted.
* **Calendar dates:** `string` matching `^\d{4}-\d{2}-\d{2}$` and validated as a real date (shared `CalendarDate`). Used for `startDate`, `targetDate`, `dueDate`, `date`, `completedOn`. Range queries are lexicographic.
* **Money:** integer minor units (cents) plus an ISO 4217 `currency` on the metric definition.
* **Strings:** trimmed, with explicit `maxlength` on every field (limits in `shared/constants/limits.ts`).
* **Soft delete:** `deletedAt: Date | null` on tasks (history matters). Other entities are hard-deleted, or archived where noted.
* **Ownership:** every tracker-scoped document carries `trackerId`, and every query filters by it after the authorization check.
* **Derived data** (`progressCache`, `progressSnapshots`) can be rebuilt from source records and is never the source of truth.
* Mongoose global options: `strict: true`, `strictQuery: true` (not `sanitizeFilter`; see ARCHITECTURE §6). API shapes come from explicit DTO mappers (`server/src/utils/dto.ts`), not `toJSON` transforms, so no field leaks by accident.

### Enums (`shared/constants`)

```
TrackerCategory   learning | habit | project | fitness | exam | personal | finance | custom
TrackerStatus     active | paused | completed | archived
TaskStatus        not_started | in_progress | completed | skipped | blocked
Priority          low | medium | high | critical
MilestoneStatus   not_started | in_progress | completed        (derived unless manuallyCompleted)
Role              owner | editor | viewer
ProgressModel     tasks | milestones | habit | metric_target
MetricKind        number | count | duration_minutes | currency | rating_1_5 | boolean | text
Aggregation       sum | latest | max | min | avg | none
CheckInStatus     done | skipped
ScheduleRule      { type:'daily' }
                | { type:'weekdays', days: (1..7)[] }          ISO weekday, 1 = Monday
                | { type:'times_per_week', count: 1..7 }
                | { type:'every_n_days', interval: 2..30 }     anchored at habit.startDate
```

---

## 2. Collections

### 2.1 `users`
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | string ≤80 | display name |
| `username` | string 3–30, `[a-z0-9_]` | **added**: needed for "add friend by username" (§8). Stored lowercase |
| `email` | string ≤254 | stored lowercase |
| `emailVerifiedAt` | Date \| null | verification is non-blocking |
| `passwordHash` | string | argon2id; `select: false` |
| `avatarUrl` | string \| null | |
| `timezone` | IANA string | validated with `Intl.supportedValuesOf('timeZone')` |
| `preferences` | `{ theme: 'system'|'light'|'dark', weekStartsOn: 1|7, defaultView: 'grid'|'list' }` | |
| `aiSettings` | `{ includeNotesInContext: false }` | |
| `createdAt`, `updatedAt` | Date | |

Indexes: `{ email: 1 }` unique, `{ username: 1 }` unique.

### 2.2 `sessions`
| Field | Type | Notes |
|---|---|---|
| `tokenHash` | string | SHA-256 of the cookie token |
| `userId` | ObjectId → users | |
| `createdAt`, `lastUsedAt` | Date | `lastUsedAt` written at most once an hour |
| `expiresAt` | Date | rolling 30 days |
| `userAgent` | string ≤256 | for a "your sessions" list later |

Indexes: `{ tokenHash: 1 }` unique, `{ userId: 1 }`, `{ expiresAt: 1 }` TTL (`expireAfterSeconds: 0`).

### 2.3 `authTokens` ✅ Phase 10 (password reset; email verification deferred)
`userId`, `purpose: 'password_reset'` (`email_verify` joins when email verification is built; `users.emailVerifiedAt` stays null until then), `tokenHash` (SHA-256 of 32 random bytes; the token itself only travels in the emailed link's `#fragment`), `expiresAt` (60 minutes), `usedAt` (set by an atomic claim: single use), `createdAt`. A new request deletes the account's unused reset tokens; a reset deletes them all and every session.
Indexes: `{ tokenHash: 1 }` unique, `{ userId: 1, purpose: 1 }`, `{ expiresAt: 1 }` TTL.

### 2.4 `trackers`
| Field | Type | Notes |
|---|---|---|
| `ownerId` | ObjectId → users | mirrors the owner membership; used for "my trackers" |
| `title` ≤120, `description` ≤2000, `goal` ≤500 | string | |
| `category` | TrackerCategory | a preset only. **No separate `trackerType`**: behaviour comes from `configuration` |
| `status` | TrackerStatus | |
| `startDate` | CalendarDate | |
| `targetDate` | CalendarDate \| null | null for open-ended habits |
| `configuration` | object (below) | |
| `planning` | object (below) \| null | present for AI-planned trackers |
| `sharing` | `{ visibility: 'private'|'shared' }` | private by default; membership is the real access control |
| `planVersion` | int | incremented on every structural change (concurrency, §3.3 of ARCHITECTURE) |
| `progressCache` | `{ percent, completed, eligible, isEmpty, expectedPercent, computedAt }` | derived |
| `source` | `{ kind: 'manual'|'ai', proposalId? }` | |
| `createdAt`, `updatedAt` | Date | |

```ts
configuration: {
  modules: { plan: boolean; habits: boolean; metrics: boolean };
  progress: {
    model: ProgressModel;
    metricKey?: string;                 // for metric_target
    skipped: 'incomplete' | 'excluded'; // default 'incomplete'
  };
  schedule?: { minutesPerDay?: number; studyDays: (1..7)[] };  // capacity, used for dating tasks
  metrics: MetricDefinition[];         // ≤ 20
}

MetricDefinition: {
  key: string;            // slug, unique in tracker, IMMUTABLE once created
  label: string; kind: MetricKind; unit?: string; currency?: string;
  aggregation: Aggregation;
  target?: { value: number; direction: 'increase' | 'decrease' };
  baseline?: number;
  allowOverTarget: boolean;
  archivedAt: Date | null;  // never deleted while entries reference it
}

planning: {
  brief: AiBrief;                  // normalised intake (no PII), used to steer later batches
  batchWeeks: 2 | 3 | 4;
  generatedThrough: CalendarDate;  // last date covered by generated tasks
  lastBatchProposalId?: ObjectId;
}
```

Indexes: `{ ownerId: 1, status: 1, updatedAt: -1 }`, plus a text index on `{ title, description }` for search. Listing trackers shared with a user goes through `trackerMembers`.

### 2.5 `trackerMembers`
| Field | Type | Notes |
|---|---|---|
| `trackerId` | ObjectId | |
| `userId` | ObjectId | |
| `role` | Role | the **owner has a row too**, so every access check is one lookup |
| `invitedBy` | ObjectId \| null | |
| `joinedAt` | Date | |

Indexes: `{ trackerId: 1, userId: 1 }` unique, `{ userId: 1, role: 1 }`.
The spec's `permissions` field is dropped: permissions come from `role` through a fixed matrix (§4). Per-member overrides can be added later if needed.

### 2.6 `sections`
`trackerId`, `title` ≤120, `description` ≤1000, `order` (int), `createdAt`, `updatedAt`.
Index: `{ trackerId: 1, order: 1 }`.

### 2.7 `milestones`
| Field | Type | Notes |
|---|---|---|
| `trackerId`, `sectionId` (nullable) | ObjectId | |
| `title` ≤160, `description` ≤2000 | string | |
| `dueDate` | CalendarDate \| null | |
| `order` | int | within section |
| `weight` | number 0.1–10, default 1 | for the `milestones` progress model |
| `completionCriteria` | string ≤1000 | |
| `plannedTopics` | string[] ≤15 | the AI outline, which steers later task batches (D1) |
| `manuallyCompletedAt` | Date \| null | manual "mark complete" overrides the derived status |
| `createdAt`, `updatedAt` | Date | |

Status is derived (no stored `status`, so it can't drift). Whether a milestone is **fully planned** is also derived, never stored: `planning === null || planning.generatedThrough >= (milestone.dueDate ?? tracker.targetDate)`. A milestone with neither date counts as fully planned. Until it is fully planned, its derived progress is capped at 99% unless it is manually completed (ARCHITECTURE §2.2). Indexes: `{ trackerId: 1, order: 1 }`, `{ trackerId: 1, dueDate: 1 }`.

### 2.8 `tasks`
| Field | Type | Notes |
|---|---|---|
| `trackerId` | ObjectId | |
| `sectionId`, `milestoneId` | ObjectId \| null | |
| `title` ≤200, `description` ≤4000, `completionCriteria` ≤1000 | string | |
| `status` | TaskStatus | |
| `priority` | Priority | |
| `dueDate` | CalendarDate \| null | |
| `estimatedMinutes`, `actualMinutes` | int 0–1440 \| null | |
| `weight` | number, default 1 | for the `tasks` model |
| `order` | int | within milestone (or tracker) |
| `dependencies` | ObjectId[] ≤10 | same tracker only, acyclic (validated in service) |
| `resources` | `{ title ≤120, url (http/https) }[]` ≤10 | |
| `difficulty` | 1–5 \| null | learning fields from spec §3.1 |
| `understanding` | 1–5 \| null | the "understanding rating" |
| `tags` | string[] ≤10 | subject/topic |
| `completedAt` | Date \| null | |
| `completedOn` | CalendarDate \| null | in the completer's timezone (analytics grouping) |
| `completedBy` | ObjectId \| null | |
| `source` | `'manual' | 'ai'` + `batchProposalId?` | |
| `deletedAt` | Date \| null | soft delete |
| `createdAt`, `updatedAt` | Date | |

The spec's free-form `metadata` is replaced by the typed fields above. An unvalidated bag would undermine the "no arbitrary AI JSON" rule. Category-specific numeric data goes into metric **entries** linked to the task.

Indexes: `{ trackerId: 1, deletedAt: 1, dueDate: 1 }`, `{ trackerId: 1, milestoneId: 1, order: 1 }`, `{ trackerId: 1, status: 1 }`, `{ trackerId: 1, completedOn: 1 }`.
Cross-tracker "due today" query: memberships → trackerIds → `{ trackerId: { $in }, dueDate: today, status: { $nin: [completed, skipped] }, deletedAt: null }`.

### 2.9 `habits` (D2)
| Field | Type | Notes |
|---|---|---|
| `trackerId` | ObjectId | |
| `title` ≤120, `description` ≤1000 | string | |
| `schedule` | ScheduleRule | the schedule in force now (mirrors the latest version) |
| `scheduleHistory` | `{ effectiveFrom: CalendarDate, schedule: ScheduleRule }[]` | schedule versions, oldest first; empty until the schedule changes after the habit started. Past days are judged by the version in force then |
| `startDate` | CalendarDate | |
| `endDate` | CalendarDate \| null | e.g. 90-day challenge |
| `metricKeys` | string[] | which tracker metrics a check-in asks for (e.g. `minutes`) |
| `target` | `{ metricKey, value, period: 'day' \| 'week' }` \| null | per-day/per-week amount, e.g. "30 minutes a day" = `{ reading_minutes, 30, 'day' }`. Never stored as a metric total (prompt v2) |
| `order` | int | |
| `archivedAt` | Date \| null | |
| `createdAt`, `updatedAt` | Date | |

Index: `{ trackerId: 1, archivedAt: 1, order: 1 }`. Streaks are **computed** from the rule and the check-ins (shared/schedule), not stored. If needed, a cached `streakCache` can be added later.

### 2.10 `entries` (check-ins + metric logs; the spec's ProgressRecords)

One collection for every dated measurement, so analytics can sum `minutes` whether they came from a habit check-in or a free log.

| Field | Type | Notes |
|---|---|---|
| `trackerId`, `userId` | ObjectId | `userId` = who recorded it |
| `kind` | `'checkin' | 'log'` | |
| `habitId` | ObjectId \| null | required when kind=checkin |
| `taskId` | ObjectId \| null | optional link (e.g. a workout task) |
| `date` | CalendarDate | the day it applies to |
| `status` | CheckInStatus \| null | check-ins only |
| `values` | `{ metric: string, num?: number, text?: string ≤2000, bool?: boolean }[]` ≤20 | validated against the tracker's metric definitions (kind, archived) |
| `note` | string ≤1000 | |
| `recordedAt` | Date | |
| `updatedAt` | Date | |

Indexes:
* `{ habitId: 1, userId: 1, date: 1 }` **unique, partial** (`kind: 'checkin'`): one check-in per habit, per user, per day (an idempotent PUT).
* `{ trackerId: 1, date: 1 }`, `{ trackerId: 1, 'values.metric': 1, date: 1 }`.

Limitation (accepted for MVP): per-set fitness detail (e.g. 3×5 @ 100 kg) is stored as metric values per session (`squat_kg` max, `squat_reps` sum), not as nested set rows. Nested rows can be added later as `values[].sets`.

### 2.11 `notes`
`userId` (author), `trackerId`, `taskId` (nullable), `title` ≤160, `content` (markdown) ≤20,000, `createdAt`, `updatedAt`.
Indexes: `{ trackerId: 1, updatedAt: -1 }`, `{ userId: 1, updatedAt: -1 }`, `{ taskId: 1 }`.
Only the author can edit or delete a note ("do not overwrite user-written notes"). An owner can delete notes on their tracker only by deleting the tracker. ✅ Phase 5b. Search (`q`) is a case-insensitive regex on title/content built from escaped user text; fine at this scale, and a text index is the upgrade path.

### 2.12 `activityLogs`
| Field | Type | Notes |
|---|---|---|
| `userId` (actor), `trackerId` (nullable) | ObjectId | |
| `action` | string enum: `tracker.created`, `task.completed`, `task.reopened`, `task.status_changed`, `task.deleted`, `checkin.recorded`, `plan.changed`, `member.added`, `member.role_changed`, `member.removed`, `invitation.created`, `invitation.revoked`, `session.revoked_all`, … | |
| `entity` | `{ type, id }` | |
| `description` | string ≤300 | human-readable, generated server-side |
| `metadata` | small typed object per action (e.g. `{ from, to }`, `{ proposalId, opCount }`) | |
| `audit` | boolean | true for sharing/permission/security events |
| `createdAt` | Date | |

Indexes: `{ trackerId: 1, createdAt: -1 }`, `{ userId: 1, createdAt: -1 }`. Append-only. Audit rows are never deleted while the tracker exists.

### 2.13 `progressSnapshots` (derived)
`trackerId`, `date` (CalendarDate in the owner's timezone), `percent`, `completed`, `eligible`, `metricValue?`, `updatedAt`.
Index: `{ trackerId: 1, date: 1 }` unique. Upserted after every progress-changing write. This powers "progress over time" without replaying history.

### 2.14 `aiProposals`
A draft or proposal produced by AI and awaiting user approval.

| Field | Type | Notes |
|---|---|---|
| `userId` | ObjectId | creator; only they can view, edit or apply it |
| `trackerId` | ObjectId \| null | null for `new_tracker` |
| `kind` | `'new_tracker' | 'task_batch' | 'modification'` | |
| `status` | `'clarifying' | 'draft' | 'ready' | 'applying' | 'applied' | 'rejected' | 'failed'` | `applying` exists only inside the save transaction (the atomic claim); expired proposals are simply deleted by the TTL index |
| `input` | `{ prompt ≤4000, options, answers[] }` | kept for regenerate/revise; expires with the doc |
| `brief` | AiBrief | |
| `draft` | NewTrackerDraft (validated) | `new_tracker` only; editable by the user |
| `draft` (modification) | `{preset, instruction, summary, operations:[{id, op, target:{kind,id,title}\|null, newRef, changes, before, reason}], warnings[], basePlanVersion, entityVersions:{[id]: updatedAt}}` | ✅ Phase 7: resolved operations (ids, never aliases) and the staleness snapshot |
| `draft` (task_batch) | `{window:{from,to}, generatedThrough, basePlanVersion, tasks:[{ref, milestoneId, title, description, dueDate, estimatedMinutes, priority, completionCriteria, dependsOn[], resources[]}], warnings[]}` | ✅ Phase 5b: the batch's tasks, keyed by `ref`; `basePlanVersion` is the staleness check |
| `basePlanVersion` | int | staleness check |
| `entityVersions` | `{ id, updatedAt }[]` | staleness check |
| `revision` | int | increments on revise/edit |
| `generation` | `{ state: idle\|running\|done\|failed, step: outline\|tasks\|null, startedAt, updatedAt, error }` | ✅ Phase 6: background outline + first-tasks run (`services/ai/generationJob.ts`); `updatedAt` is the heartbeat (running with no update for 3 min = interrupted) |
| `appliedAt` | Date \| null | |
| `expiresAt` | Date \| **absent** | present **only** while the proposal is unapplied (`clarifying`/`draft`/`ready`/`rejected`/`failed`). Set to now + 7 days and slid forward on each edit or revise |
| `createdAt`, `updatedAt` | Date | |

Indexes: `{ userId: 1, status: 1, createdAt: -1 }`, `{ trackerId: 1, createdAt: -1 }`, `{ expiresAt: 1 }` TTL (`expireAfterSeconds: 0`).

**TTL can never delete an applied proposal.** A TTL index only removes documents whose indexed field holds a date in the past. Documents without `expiresAt` are never touched. The rules:
1. **Atomic claim.** Apply (and save-from-proposal) starts, inside its transaction, with
   `findOneAndUpdate({ _id, userId, status: 'ready', expiresAt: { $gt: now + 5 min } }, { $set: { status: 'applying' }, $unset: { expiresAt: 1 } })`.
   If this matches nothing, the request fails with `410 PROPOSAL_EXPIRED` (or `409` if the status is wrong) **before** anything is written. The 5-minute margin covers the TTL monitor's ~60 s cycle and the transaction's duration.
2. The same transaction writes the changes and sets `status: 'applied'`, `appliedAt`. If it aborts, the claim is rolled back too (the proposal returns to `ready` with its original `expiresAt`).
3. No code path ever sets `expiresAt` on a document whose status is `applying` or `applied`. The model enforces this with a pre-save/pre-update guard, which throws.
4. Required tests (Phase 4/5): applied proposal has no `expiresAt`; a proposal expiring within the margin can't be applied; an aborted apply leaves the proposal `ready`; the guard rejects re-adding `expiresAt` to an applied proposal; an integration test with an already-passed `expiresAt` on a ready proposal, and a manually triggered expiry check, shows the applied sibling survives.

### 2.15 `aiUsage`
`userId`, `trackerId?`, `proposalId?`, `requestType` (`intake|outline|task_batch|revise|modify|assist:<kind>`), `model`, `promptVersion`, `status` (`success|invalid_output|error|quota|timeout|rate_limited`), `errorCode?`, `inputTokens?`, `outputTokens?`, `thinkingTokens?`, `attempts`, `latencyMs`, `estimatedCostMicros?` (only if a pricing table is configured), `createdAt`.
Indexes: `{ userId: 1, requestType: 1, createdAt: -1 }` (quota counting), `{ createdAt: 1 }` TTL 180 days.

### 2.16 `invitations` ✅ Phase 9
`trackerId`, `invitedBy`, `role` (editor|viewer), `tokenHash` (SHA-256 of a 32-byte token; every invitation has one, only link invitations show it), `inviteeUserId?` (for an invite by username), `status` (`pending|accepted|declined|revoked`; `expired` is computed from `expiresAt`), `acceptedBy?`, `respondedAt?`, `expiresAt` (7 days), timestamps. Single use is enforced by an atomic `pending → accepted` claim. No TTL index: invitations stay as an audit record.
Indexes: `{ tokenHash: 1 }` unique, `{ trackerId: 1, status: 1 }`, `{ inviteeUserId: 1, status: 1 }`.

### 2.17 `friendships` ⏸ deferred to Phase 9 (documented, not created yet)
`requesterId`, `addresseeId`, `pairKey` (sorted `"idA:idB"`), `status` (`pending|accepted|declined`), `createdAt`, `respondedAt`.
Indexes: `{ pairKey: 1 }` unique, `{ addresseeId: 1, status: 1 }`, `{ requesterId: 1, status: 1 }`.

### 2.18 When each model is created

| Phase | Collections |
|---|---|
| 1 Foundation | none (connection + health ping only) |
| 3 Vertical slice ✅ | `users`, `sessions`, `trackers`, `trackerMembers` (owner rows), `sections`, `milestones`, `tasks`, `activityLogs`, `progressSnapshots` (created with indexes at startup by `ensureModels()`). `trackers.planning` holds only `{ generatedThrough, batchWeeks }` until Phase 4 adds `brief` |
| 4 AI generation ✅ | `aiProposals`, `aiUsage`, plus **`habits`** (definitions only) and `trackers.configuration.metrics`, pulled forward from Phase 5 so habit and metric trackers (§21 C, E, F) can be saved |
| 5 Habits & metrics ✅ | `entries` (check-ins + logs; unique partial index for one check-in per habit/user/day) |
| 5b | `notes` ✅; `tasks.source.batchProposalId`; `aiProposals` of kind `task_batch` (draft holds the batch); habits/metrics created by hand |
| 9 Sharing | `invitations`, `friendships`, `authTokens` (`email_verify`) |
| 10 Hardening | `authTokens` gains `password_reset` |

---

## 3. Relationships

```
users 1─* sessions, authTokens, aiUsage, aiProposals
users *─* trackers        via trackerMembers (owner row included)
trackers 1─* sections 1─* milestones 1─* tasks
trackers 1─* milestones (sectionId nullable) · trackers 1─* tasks (milestoneId nullable)
tasks *─* tasks           via dependencies (same tracker, acyclic)
trackers 1─* habits 1─* entries(kind=checkin)
trackers 1─* entries(kind=log) · trackers 1─* notes · trackers 1─* activityLogs · trackers 1─* progressSnapshots
```

The children are kept in separate collections (not embedded) because tasks are queried across trackers (today, calendar), updated individually and in high volume, and grow in batches over time.

---

## 4. Authorization matrix

Enforced server-side by `requireTrackerRole` plus service checks.

| Action | viewer | editor | owner |
|---|:-:|:-:|:-:|
| Read tracker, plan, progress, analytics, activity, notes | ✓ | ✓ | ✓ |
| Create/edit/complete tasks, milestones, sections; check-ins; entries | | ✓ | ✓ |
| Create notes; edit/delete **own** notes | | ✓ | ✓ |
| Create, edit and archive habits | | ✓ | ✓ |
| Edit tracker title/description/dates/goal | | ✓ | ✓ |
| Edit configuration (modules, progress model, metrics), status, archive | | | ✓ |
| AI: assist (read-only) | ✓ | ✓ | ✓ |
| AI: task batches, modification proposals; apply | | ✓ | ✓ |
| Invite, change roles, remove members, delete tracker | | | ✓ |
| Leave tracker | ✓ | ✓ | (must transfer or delete) |

Unknown or non-member requests return **404**.

---

## 5. Multi-document operations (transactions)

Run with `session.withTransaction()`. A replica set is required (see DEVELOPMENT.md).
* Save tracker from proposal: tracker + owner membership + sections + milestones + tasks + habits + activity + proposal status.
* Task status change: task + activity + progressCache + snapshot.
* Apply a batch or modification proposal: operations + planVersion + `planning.generatedThrough` + activity + proposal status.
* Delete tracker: tracker and all children (members, sections, milestones, tasks, habits, entries, notes, snapshots, invitations, proposals). Its activity rows are deleted as well, apart from a single tombstone audit row on the user's feed.
* Accept invitation: membership + invitation status + audit.

---

## 6. Shared Zod schemas (`shared/src/schemas`)

| File | Contents |
|---|---|
| `common.ts` | `ObjectIdString`, `CalendarDate`, `IsoInstant`, `Timezone`, pagination query/response, API envelope, error codes |
| `auth.ts` | Register, Login, ForgotPassword, ResetPassword, UpdateProfile, ChangePassword, Me |
| `tracker.ts` | Category, Status, Configuration, MetricDefinition, ProgressConfig, CreateTracker, UpdateTracker, TrackerDto, TrackerListQuery |
| `plan.ts` | Section, Milestone, Task create/update/DTOs, TaskStatus, Priority, Resource, TaskListQuery |
| `habit.ts` | ScheduleRule, Habit create/update/DTO, CheckInUpsert, CheckInDto, HabitStats |
| `entry.ts` | EntryValue, EntryCreate/Update/DTO, EntryListQuery |
| `note.ts`, `activity.ts`, `progress.ts`, `analytics.ts` | DTOs and queries |
| `ai/brief.ts` | AiBrief, IntakeRequest, IntakeResponse (`needs_clarification` / `ready`) |
| `ai/outline.ts` | Gemini outline schema (temp IDs, offsets) + NewTrackerDraft (dated, editable) |
| `ai/taskBatch.ts` | Gemini task-batch schema + dated draft tasks |
| `ai/operations.ts` | Modification operation union + ProposalDto |
| `ai/assist.ts` | AssistRequest (kind), AssistResponse |
| `sharing.ts` | Invitation, Member, Friend DTOs |

Each AI schema has two forms: the **model form** (flat, temp IDs, relative offsets, fed to Gemini as JSON Schema) and the **draft form** (calendar dates, editable, validated on save). The conversion lives in `shared/src/planning`.
