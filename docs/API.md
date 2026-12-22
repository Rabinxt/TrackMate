# TrackMate AI — API Design

Status: **Approved (Phase 0), with review changes applied 2026-12-22.** REST + JSON under `/api`, same origin as the frontend (D5). Request and response schemas are the Zod schemas in `shared/src/schemas` (see [DATABASE.md §6](DATABASE.md#6-shared-zod-schemas-sharedsrcschemas)).

---

## 1. Conventions

**Auth:** session cookie `__Host-tm_session` (dev: `tm_session`). Every endpoint requires it unless marked 🌐 public.
**CSRF:** non-GET requests must send `X-Requested-With: trackmate` and a matching `Origin`. Bodies are `application/json` only.
**Dates:** instants are ISO-8601 UTC (`2026-12-22T09:30:00.000Z`). Calendar dates are `YYYY-MM-DD`.
**IDs:** 24-hex strings, exposed as `id`.

**Success**
```json
{ "data": { ... } }
{ "data": [ ... ], "page": { "nextCursor": "opaque-or-null", "limit": 50 } }
```
**Error**
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human-readable", "fieldErrors": { "title": ["Required"] }, "requestId": "..." } }
```

| HTTP | code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Zod failure on body/params/query |
| 401 | `UNAUTHENTICATED` | no or expired session |
| 403 | `FORBIDDEN` | member without the required role (non-members get 404) |
| 403 | `CSRF_REJECTED` | bad Origin or missing header |
| 404 | `NOT_FOUND` | missing **or not visible to you** |
| 409 | `CONFLICT` / `PROPOSAL_STALE` / `USERNAME_TAKEN` / `EMAIL_TAKEN` | |
| 410 | `PROPOSAL_EXPIRED` | proposal expired, or is within 5 minutes of expiring (regenerate) |
| 413 | `PAYLOAD_TOO_LARGE` | |
| 422 | `INVALID_STATE` | e.g. dependency cycle, completing a blocked task's dependent |
| 429 | `RATE_LIMITED` / `AI_QUOTA_EXCEEDED` | our rate limit, or the provider's **daily** AI quota (never retried); includes `retryAfterSeconds` when known |
| 502 | `AI_INVALID_OUTPUT` | model output failed validation after the repair attempt |
| 503 | `AI_UNAVAILABLE` | Gemini busy (transient errors outlasted 2 retries or the ~45 s step deadline: "The AI is busy right now. Please try again in a moment.") or otherwise unavailable |
| 500 | `INTERNAL` | never includes a stack |

**Lists:** cursor pagination (`?limit=1..100&cursor=`), with `sort` and filters per endpoint. Small bounded lists (sections, milestones, habits, metrics) are returned whole.

**Phase tags** below show when each endpoint lands (see the PROJECT_STATUS roadmap).

---

## 2. Endpoints

### Health
| Method | Path | | Phase |
|---|---|---|---|
| GET | `/api/health` | 🌐 liveness `{status:'ok', version}` | 1 |
| GET | `/api/health/ready` | 🌐 DB ping (and AI config present, not called) | 1 |

### Auth and account
| Method | Path | Body / notes | Phase |
|---|---|---|---|
| POST | `/api/auth/register` 🌐 | `{name, username, email, password, timezone}` → 201 user + sets cookie | 3 |
| POST | `/api/auth/login` 🌐 | `{email, password}` → user + cookie. Generic error on failure | 3 |
| POST | `/api/auth/logout` | deletes the current session, clears the cookie | 3 |
| POST | `/api/auth/logout-all` | deletes all of the user's sessions | 3 |
| GET | `/api/auth/me` | current user (401 if none) | 3 |
| POST | `/api/auth/password/forgot` 🌐 | `{email}` → always 202 `{message}` (same answer whether or not the account exists; the email is sent after the response). The link is `APP_ORIGIN/reset-password#<token>`: single use, 60 minutes, a newer request replaces older links. With `MAIL_TRANSPORT=disabled`: 503 `SERVICE_UNAVAILABLE` saying reset isn't set up | 10 ✅ |
| POST | `/api/auth/password/reset` 🌐 | `{token, password}` → 204; signs out every session; audit `password.reset`. Unknown, used or expired token: 400 `RESET_TOKEN_INVALID` | 10 ✅ |
| POST | `/api/auth/verify-email` 🌐 | `{token}` (deferred with `authTokens`) | 9 |
| POST | `/api/auth/resend-verification` | (deferred with `authTokens`) | 9 |
| PATCH | `/api/users/me` | `{name?, timezone?, preferences?: {theme?: system\|light\|dark, weekStartsOn?: 1\|7}}`; a partial `preferences` keeps the other values. The user DTO includes `preferences`. Username changes and `aiSettings` are not offered yet | 3 (tz), 6 ✅ |
| POST | `/api/users/me/password` | `{currentPassword, newPassword}` → `{signedOut}`: other sessions are revoked, this one stays. Wrong current password: 400 with `fieldErrors.currentPassword`. Audit activity `password.changed` | 6 ✅ |

### Me / dashboard (cross-tracker; "today" = server-side `todayIn(user.timezone)`)
| Method | Path | Returns | Phase |
|---|---|---|---|
| GET | `/api/me/today` | tasks due today and overdue, habits scheduled today with check-in state, grouped by tracker | 3 (tasks), 5 (habits) |
| GET | `/api/me/summary` | active tracker count, completed this week, overall progress, upcoming deadlines, current streaks, recent trackers | 6 |
| GET | `/api/me/calendar?from&to&trackerId?` | `{from, to, today, tasks:[{id, trackerId, trackerTitle, milestoneId, title, dueDate, status, priority}], habits:[{habitId, trackerId, trackerTitle, title, days:[{date, state: done\|skipped\|missed\|pending\|upcoming}]}]}` for your trackers (or one; non-members 404). Range ≤ 62 days; habit days use your check-ins, judged by the schedule in force on each day | 6 ✅ |
| GET | `/api/me/activity` | paginated feed | 6 |
| GET | `/api/me/analytics?range=30d` | cross-tracker analytics | 8 |
| GET | `/api/me/ai-usage` | `{windowHours, generations:{used,limit,resetsAt}, requests:{used,limit,resetsAt}, provider}`. Limits are a rolling 24 h; `resetsAt` (ISO, null below the limit) is when the next use frees up. A `429 AI_QUOTA_EXCEEDED` names that time in the user's timezone and carries `error.retryAt` |

### Trackers
| Method | Path | Notes | Role | Phase |
|---|---|---|---|---|
| GET | `/api/trackers` | `?scope=mine|shared|all&status&category&q&sort=updated|deadline|progress|title&limit&cursor` | — | 3 |
| POST | `/api/trackers` | manual create: `{title, category, description?, goal?, startDate, targetDate?, configuration?}` (category preset fills the defaults) | — | 3 |
| GET | `/api/trackers/:id` | tracker + sections + milestones (with derived status/progress) + habits + progress + your role | viewer | 3 |
| PATCH | `/api/trackers/:id` | meta (editor). `configuration`/`status` (owner) | editor/owner | 3 |
| DELETE | `/api/trackers/:id` | hard delete in a transaction. The client confirms with the typed title | owner | 3 |
| GET | `/api/trackers/:id/progress` | full breakdown: overall, per milestone, expected-by-today, metric progress | viewer | 3 |
| GET | `/api/trackers/:id/activity` | paginated | viewer | 5 |
| GET | `/api/trackers/:id/analytics?range` | only the metrics relevant to its modules | viewer | 8 |

### Metrics and habits (manual setup) ✅ Phase 5b
| Method | Path | Notes | Role | Phase |
|---|---|---|---|---|
| POST | `/api/trackers/:id/metrics` | `{label, kind, key?, unit?, currency?, aggregation?, target?:{value, direction}, baseline?}` → Metric (201). `key` is derived from the label when omitted (`distance`, then `distance_2`); an explicit duplicate key is 400. Currency needs `currency`; text/yes-no metrics can't have a target. Values in display units (currency stored in minor units) | owner | 5b |
| PATCH | `/api/trackers/:id/metrics/:key` | `{label?, unit?, target?, baseline?}`. `key` and `kind` never change. Removing the target of the metric that drives target progress is 409 | owner | 5b |
| POST | `/api/trackers/:id/metrics/:key/archive` | archive (never delete; history keeps its meaning). 409 while it drives progress or a habit records it | owner | 5b |
| POST | `/api/trackers/:id/habits` | `{title, schedule:{type, weekdays, timesPerWeek, intervalDays}, description?, startDate?, endDate?, metricKeys?, target?:{metricKey, value, period}}` → Habit (201). `startDate` defaults to today (actor's timezone, not before the tracker start). `endDate` omitted → ends with the tracker; `null` → open-ended (30-day rolling progress). Max 10 live habits | editor | 5b |
| PATCH | `/api/habits/:id` | same fields except `startDate`. A schedule change takes effect from today (editor's timezone); earlier days keep the schedule in force then. Habit DTOs include `scheduleHistory [{effectiveFrom, schedule}]` | editor | 5b |
| POST | `/api/habits/:id/archive` | 204; check-ins are kept. 409 for the last habit while progress is habit-based | editor | 5b |

`PATCH /api/trackers/:id` (owner) accepts `progress: {model: 'habit'}` once the tracker has a habit, and `progress: {model: 'metric_target', metricKey}` for a metric with a target (400 otherwise). The tracker DTO's `progressConfig` includes `metricKey`.

### Sections and milestones
| Method | Path | Role | Phase |
|---|---|---|---|
| GET / POST | `/api/trackers/:id/sections` | viewer / editor | 3 |
| PATCH / DELETE | `/api/sections/:sectionId` (delete moves its milestones to "no section") | editor | 3 |
| POST | `/api/trackers/:id/sections/reorder` `{ids[]}` | editor | 6 |
| GET / POST | `/api/trackers/:id/milestones` | viewer / editor | 3 |
| PATCH | `/api/milestones/:milestoneId` | editor | 3 |
| DELETE | `/api/milestones/:milestoneId?moveTasksTo=<id>|none` | editor | 3 |
| POST | `/api/milestones/:milestoneId/complete` · `/reopen` | editor | 3 |

### Tasks
| Method | Path | Notes | Role | Phase |
|---|---|---|---|---|
| GET | `/api/trackers/:id/tasks` | `?status&milestoneId&sectionId&dueFrom&dueTo&q&sort=order|dueDate|priority&limit&cursor` | viewer | 3 |
| POST | `/api/trackers/:id/tasks` | create | editor | 3 |
| GET | `/api/tasks/:taskId` | full detail + dependency summaries + notes count | viewer | 3 |
| PATCH | `/api/tasks/:taskId` | any editable field. A `status` change goes through the same service as complete/reopen | editor | 3 |
| DELETE | `/api/tasks/:taskId` | soft delete | editor | 3 |
| POST | `/api/tasks/:taskId/complete` | `{actualMinutes?}` → `{task, progress, milestones:[{id, progress}]}` (Phase 6: milestone percentages update with the tracker's). The understanding rating is not built yet | editor | 3 |
| POST | `/api/tasks/:taskId/reopen` | → task + progress | editor | 3 |
| POST | `/api/trackers/:id/tasks/reorder` | `{milestoneId, ids[]}` | editor | 6 |

The complete and reopen responses include `progress` so the UI can update without refetching.

### Habits, check-ins and entries ✅ Phase 5
Values travel in display units (`{metric, value: number | string | boolean}`; currency in major units, stored as minor units). "Today" is the acting user's calendar day: future dates → 400.

| Method | Path | Notes | Role |
|---|---|---|---|
| GET | `/api/habits/:id/stats` | the viewer's own check-ins in the viewer's timezone: `{today, unit: days/weeks, currentStreak, longestStreak, completionRate, done, skipped, missed, todayScheduled, todayStatus, todayCheckIn, thisWeek, days[84]}` | viewer |
| GET | `/api/habits/:id/checkins?from&to` | the viewer's check-ins | viewer |
| PUT | `/api/habits/:id/checkins/:date` | idempotent `{status: done/skipped, values?, note?}`. Refuses future days, days before start or after end (400), and unscheduled days (422). Values must be the habit's metrics; skips carry none | editor |
| DELETE | `/api/habits/:id/checkins/:date` | undo (404 if none) | editor |
| GET | `/api/trackers/:id/entries?from&to&metric&kind&limit&cursor` | newest first | viewer |
| POST | `/api/trackers/:id/entries` | `{date, values[1..], note?, taskId?}`. Date between the tracker start and today | editor |
| PATCH / DELETE | `/api/entries/:id` | own entries (the owner can change any); logs only | editor |

Tracker detail `metrics[]` include `current` (aggregated: logs + done check-ins, all members) and `progress` (toward the target). `/api/me/today` includes `habits[]` due today with status and streak. Habit creation and editing for manual trackers: later (habits come from AI plans for now).

### Notes and activity ✅ Phase 5b
| Method | Path | Notes | Role | Phase |
|---|---|---|---|---|
| GET | `/api/notes?trackerId&taskId&q&limit&cursor` | all notes you can see, newest first. `q` matches title or content (case-insensitive, literal text, not a regex) | — | 5b |
| GET / POST | `/api/trackers/:id/notes` | `?taskId&q` filters. POST `{title?, content, taskId?}` → Note (201); `taskId` must belong to the tracker. Note: `{id, trackerId, taskId, title, content, author:{id,name}, mine, createdAt, updatedAt}` | viewer / editor | 5b |
| PATCH / DELETE | `/api/notes/:noteId` | `{title?, content?}`. **Author only** (others 403; non-members 404) | editor | 5b |
| GET | `/api/trackers/:id/activity?limit&cursor` | `{id, action, description, trackerId, actor:{id,name}, createdAt}[]`, newest first | viewer | 5b |
| GET | `/api/me/activity?limit&cursor` | activity on every tracker you belong to, plus your account events | — | 5b |

Content is markdown stored as written. The client renders it with a small built-in renderer that creates React elements only (no HTML), and links only `http(s)` URLs.

### AI: new tracker generation (D1; ARCHITECTURE §5.3) ✅ Phase 4
All responses are a `Proposal`: `{id, status: clarifying|draft|ready|applying|applied|rejected|failed, revision, prompt, questions[], brief, draft, needsTasks, warnings[], expiresAt, appliedTrackerId}`. Proposals belong to their creator (others get 404). They expire 7 days after the last change.

| Method | Path | Body → Response |
|---|---|---|
| POST | `/api/ai/intake` | `{prompt, options?:{durationWeeks?, minutesPerDay?, studyDays?, startDate?, extraInstructions?}, proposalId?, answers?:[{questionId, answer}]}` → proposal `clarifying` (≤2 questions) or `draft` (brief ready). After one round of answers it always proceeds |
| POST | `/api/ai/proposals/:id/outline` | `{instruction?}` → all sections, milestones, habits and metrics as a dated draft (`needsTasks` true when a first batch is due). With `instruction` this is **"Ask AI to improve"**: it regenerates the outline and replaces the draft |
| POST | `/api/ai/proposals/:id/tasks` | → first-batch tasks (2–4 weeks) added; status `ready` |
| POST | `/api/ai/proposals/:id/milestones/:ref/regenerate` | `{instruction?}` → replaces that milestone's tasks (only inside the planned window; otherwise 422) |
| GET | `/api/ai/proposals` | ✅ Phase 6: your in-progress plans (not saved or discarded), newest first, ≤ 20: `{id, status, title, prompt, generation, updatedAt, expiresAt}` |
| POST | `/api/ai/proposals/:id/generate` | ✅ Phase 6: 202; starts the outline and first tasks **on the server** and returns at once. Poll `GET /api/ai/proposals/:id`: `generation {state: idle\|running\|done\|failed, step: outline\|tasks\|null, startedAt, error:{code, message}}`. One run per proposal (repeated calls join it); a run with no progress for 3 minutes reports `failed` / `INTERRUPTED` and can be started again. 422 while questions are unanswered |
| GET | `/api/ai/proposals/:id` | resume a draft (includes `generation`) |
| PATCH | `/api/ai/proposals/:id` | `{draft, revision}` autosave: strict schema + `validateDraft`; 400 on invalid, 409 on a revision mismatch |
| POST | `/api/ai/proposals/:id/reject` | discard (204) |
| POST | `/api/trackers/from-proposal` | `{proposalId, revision, draft}` → 201 tracker. **The only path that persists AI output**: full re-validation, atomic claim (410 if within 5 min of expiry, 409 if stale or already saved), one transaction, server-generated ids |
| GET | `/api/me/ai-usage` | `{windowHours, generations:{used,limit}, requests:{used,limit}, provider}` |

AI errors: `503 AI_UNAVAILABLE` (busy after retries / not configured, with the message offering manual creation), `429 AI_QUOTA_EXCEEDED` (our daily quota or the provider's), `502 AI_INVALID_OUTPUT`, `429 RATE_LIMITED` (per-user burst, 10/min). A per-op diff view for "improve" is deferred to Phase 7 (modification proposals); the UI asks for confirmation before replacing the draft.

### AI: existing trackers (all produce proposals; nothing changes until apply)
| Method | Path | Body → Response | Role | Phase |
|---|---|---|---|---|
| POST | `/api/trackers/:id/ai/task-batch` | Allowed only while `plannedThrough` is less than 4 weeks after today (user's timezone); otherwise 422 naming the date it opens. Tracker detail: `nextBatch {status: available\|too_early\|complete, opensOn}`. `{weeks?: 1..4, instruction?}` → `TaskBatchProposal {id, trackerId, status, window:{from,to}, tasks:[{ref, milestoneId, title, description, dueDate, estimatedMinutes, priority}], warnings[], expiresAt}`. Plans the weeks after `plannedThrough` from the current milestones and a numbers-only progress summary (due/completed/skipped/open, time vs estimates). 422 for manual trackers or when every week already has tasks. Counts as an AI generation for quotas | editor | 5b ✅ |
| GET | `/api/trackers/:id/ai/task-batch` | your latest open (`ready`) batch for the tracker, or `null`, so a preview survives a reload or leaving the page | editor | 5b ✅ |
| GET | `/api/ai/batches/:id` | one batch (creator only; others 404) | editor | 5b ✅ |
| POST | `/api/ai/batches/:id/apply` | `{acceptedRefs[], edits?: {[ref]: {title?, dueDate?}}}` → `{applied, plannedThrough}`. One transaction: atomic claim (410 `PROPOSAL_EXPIRED` inside the 5-minute margin, 409 if already applied/rejected), 409 `PROPOSAL_STALE` if the plan changed (`planVersion`), tasks inserted with `source.batchProposalId`, `planning.generatedThrough` moved to the window end (even if some tasks were declined), activity `plan.changed`, progress refreshed | editor | 5b ✅ |
| POST | `/api/ai/batches/:id/reject` | 204 | editor | 5b ✅ |
| POST | `/api/trackers/:id/ai/modify` | `{preset: custom\|simplify\|harder\|recover_missed, instruction? (required for custom), milestoneId?, includeNotes?}` → `ModificationProposal {id, trackerId, status, preset, instruction, summary, warnings[], expiresAt, operations:[{id, op: update_task\|create_task\|update_milestone\|create_milestone\|propose_remove_task, removal, target:{kind,id,title}\|null, before, after, reason, requires[]}]}`. `before`/`after` hold only the changed fields (title, description, dueDate, priority, estimatedMinutes, milestone title) for the side-by-side diff. No-op suggestions are dropped (warning; if all are, the summary says the plan already matches). Model output that touches completed/skipped work, deletes anything, uses unknown aliases or dates outside the tracker is refused (one repair, then `502 AI_INVALID_OUTPUT`). Aliases in the summary/reasons are replaced by titles. Counts as a plan generation for quotas | editor | 7 ✅ |
| GET | `/api/ai/modifications/:id` | the proposal (creator only; others 404) | editor | 7 ✅ |
| POST | `/api/ai/modifications/:id/apply` | `{acceptedOperationIds[]}` → `{applied, created, updated, removed}`. One transaction: atomic claim (410 inside the expiry margin, 409 if already applied/rejected), `409 PROPOSAL_STALE` if the plan version or any targeted task/milestone changed since the proposal, re-check that no completed/skipped/deleted work is touched, dates inside the tracker; a task in a new milestone needs that milestone selected (400). Removals are soft deletes and happen only for selected removal operations. Activity `plan.changed` | editor | 7 ✅ |
| POST | `/api/ai/modifications/:id/reject` | 204 | editor | 7 ✅ |
| POST | `/api/trackers/:id/ai/assist` | `{kind: explain_task\|review_questions\|weekly_review\|next_steps, taskId? (explain_task), milestoneId? or taskId (review_questions), question?, includeNotes?=false}` → `{kind, title, markdown, items[]}`. **Read-only**: writes nothing but the usage row; "Save as note" uses the Notes API | viewer | 7 ✅ |

Task batches (Phase 5b) and modifications (Phase 7) have their own routes (`/api/ai/batches/*`, `/api/ai/modifications/*`) instead of a generic `/api/ai/proposals/:id/apply`. Proposed changes are selected or skipped; they are not edited inline before applying.

### Analytics ✅ Phase 8
| Method | Path | Notes | Role |
|---|---|---|---|
| GET | `/api/trackers/:id/analytics?range=7d\|30d\|90d\|all` | `{range:{key,from,to,today}, summary:{tasksCompleted, tasksCompletedTotal, onTimeRate, taskMinutes, loggedMinutes, checkInsDone, activeDays}, progress:{points:[{date, percent\|null, expected\|null}], firstRecorded}, activity:{days, weeks}, time:{days, weeks, estimates}, milestones:[{id,title,percent,status,dueDate,completedOn,onTime}], metrics:[{key,label,kind,unit,currency,aggregation,series: total\|value,target,points}], habits:[{habitId,title,unit,currentStreak,longestStreak,completionRate,days[182]}]}`. Dates in the viewer's timezone; weeks start on the viewer's preference; `all` starts at the tracker start (max 400 days). Progress before the first recorded snapshot is `null`, never 0 | viewer |
| GET | `/api/me/analytics?range=…` | `{range, summary:{tasksCompleted, checkInsDone, taskMinutes, loggedMinutes (duration metrics; never added to taskMinutes), activeDays}, activity:{days, weeks}, trackers:[{id,title,category,percent,expectedPercent,isEmpty,tasksCompleted,taskMinutes,loggedMinutes}]}` across your non-archived trackers | — |

### Sharing ✅ Phase 9 (friends deferred)
| Method | Path | Notes | Role |
|---|---|---|---|
| GET | `/api/trackers/:id/members` | `[{userId, name, username, role, joinedAt, isMe}]` (owner first) | viewer |
| PATCH | `/api/trackers/:id/members/:userId` | `{role: editor\|viewer}`; the owner's role can't change (409) | owner |
| DELETE | `/api/trackers/:id/members/:userId` | remove (their check-ins, entries and notes stay); not yourself (409) | owner |
| POST | `/api/trackers/:id/leave` | 204; the owner must transfer first (409) | viewer/editor |
| POST | `/api/trackers/:id/transfer` | `{userId}` (a member) → they become owner, you become editor | owner |
| POST | `/api/trackers/:id/invitations` | `{role: editor\|viewer, username?}` → 201 `{invitation, url}`. Without `username`: a **single-use link**, `url` shown once (only its SHA-256 hash is stored). With `username`: an invitation only that user can see and answer (`url` null); unknown username / yourself → 400, already a member or already invited → 409. Expires after 7 days; max 20 open per tracker | owner |
| GET | `/api/trackers/:id/invitations` | last 50 with status `pending\|accepted\|declined\|revoked\|expired` | owner |
| DELETE | `/api/invitations/:id` | revoke an open invitation | owner |
| GET | `/api/me/invitations` | open invitations sent to me by username | — |
| POST | `/api/invitations/:id/accept` · `/decline` | invitee only (others 404) → `{trackerId}`; not open → 410 `INVITATION_UNAVAILABLE` | — |
| GET | `/api/invitations/by-token/:token` 🌐 | preview, also signed out: `{trackerTitle, invitedBy, role, status, expiresAt, alreadyMember}`; unknown or username-only → 404 | — |
| POST | `/api/invitations/by-token/:token/accept` | joins with the invitation's role (atomic single use); already a member 409; used/expired/revoked 410 | — |
| GET | `/api/users/by-username/:username` | `{id, name, username}` | — |
| GET | `/api/habits/:id/members-progress` | each participant (owner and editors): `{userId, name, role, isMe, done, total, percent, unit, currentStreak, completionRate}` | viewer |

Invitation previews, accepts and declines share one rate limit per IP (30 per 15 minutes, 429 `RATE_LIMITED`), counting wrong tokens too. No sharing response contains an email address: people appear by display name and username only (tested).

All membership changes are written to the tracker's activity (`member.invited`, `member.joined`, `member.role_changed`, `member.removed`, `member.left`, `ownership.transferred`, `invitation.revoked`, `invitation.declined`). Friend requests and public profiles are deferred (review decision).
---

## 3. Mapping from the spec's §11 endpoints

| Spec | Here | Why |
|---|---|---|
| `POST /api/ai/clarify` | `POST /api/ai/intake` | Clarification and readiness come from one call that also creates the draft |
| `POST /api/ai/generate-tracker` | `…/proposals/:id/outline` + `…/proposals/:id/tasks` | Split per D1 and to keep each request short (timeouts, progressive preview) |
| *(implicit save)* | `POST /api/trackers/from-proposal` | Explicit approval step, full re-validation |
| `POST /api/ai/modify-tracker` | `POST /api/trackers/:id/ai/modify` + `…/proposals/:id/apply` | Preview-then-apply (spec §5.3). Tracker-scoped for authorization |
| `POST /api/ai/generate-tasks` | `POST /api/trackers/:id/ai/task-batch` (+ the modify instruction "add Linux exercises") | |
| `POST /api/ai/explain-task`, `review-progress`, `weekly-review` | `POST /api/trackers/:id/ai/assist` with `kind` | One read-only endpoint, one quota family |
| `GET/POST /api/trackers/:id/progress` | GET kept (computed breakdown). POST → `POST /api/trackers/:id/entries` | Progress is computed and never posted. Measurements are entries |
| `POST /api/tasks/:id/complete` | kept, plus `/reopen` | Reopen needs to be explicit |
| *(missing)* | sections, habits/check-ins, metrics, `/me/*`, reopen, invitations accept, friends | Needed by spec features (§3.2, §4.3, §8) |

## 4. Rate limits and quotas (defaults, env-configurable)

| Scope | Limit |
|---|---|
| `POST /auth/login` | 10 / 15 min per IP+email |
| `POST /auth/register` | 5 / hour per IP |
| `POST /auth/password/forgot` | 5 / hour per IP+email (Phase 10) |
| `POST /auth/password/reset` | 5 / hour per IP (Phase 10) |
| `POST /users/me/password` | 10 / 15 min per account (Phase 10; uses the login limit) |
| Invitation preview / accept / decline | 30 / 15 min per IP, shared (Phase 9) |
| All `/api/ai/*` and `/trackers/:id/ai/*` | 10 / min per user (burst) |
| Generation sessions (intake that reaches `ready`) | 10 / 24 h per user (`AI_QUOTA_GENERATIONS`) |
| Task batches | 20 / 24 h (`AI_QUOTA_BATCHES`) |
| Modifications + revises | 30 / 24 h (`AI_QUOTA_MODIFY`) |
| Assists | 50 / 24 h (`AI_QUOTA_ASSIST`) |
| Global backstop | 300 / min per IP |
