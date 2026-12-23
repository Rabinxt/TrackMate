# TrackMate AI — Project Status

The living record of what has been done, what is next, and why. Read this first in every session.
Spec: [PROJECT_PLAN.md](PROJECT_PLAN.md) (not edited; this file replaces the "update PROJECT_PLAN.md" steps). Design: [docs/](docs/).

**Current phase:** Tracker creation rework (manual first, JSON import, AI optional), in progress. Phase 11 (deployment) **paused by the user**, prepared up to the first real deploy (accounts still to be created). The live "Recover missed days" check runs after 10:32 UTC 23 Dec (separate report).
**Last updated:** 2026-12-22

---

## Roadmap

The order follows decision D4 rather than the spec's §17 numbering (the spec put the full frontend before auth and the DB). Each phase ends with tests, a manual run of the real flow, a status update and a stop for review.

| # | Phase | Scope | Exit criteria | Status |
|---|---|---|---|---|
| 0 | Architecture | ARCHITECTURE, DATABASE, API, DEVELOPMENT docs; this file; CLAUDE.md | Docs reviewed and open questions answered | ✅ |
| 1 | Foundation | git init; npm workspaces (client/server/shared); TS, ESLint, Prettier, Vitest; Express app with env validation, logger, error envelope, helmet, `/api/health`(+ready); Mongoose connection (replica set); shared package with `CalendarDate`/`todayIn`; Vite + Tailwind + shadcn base; `/api` proxy; minimal app shell; `.env.example`, README | `npm run dev` serves the client, the client shows live `/api/health/ready`, and the tests pass on Windows | ✅ |
| 2 | Gemini spike | `GeminiProvider` + `FakeProvider`; intake/outline/task-batch schemas (Zod → JSON Schema) and prompts v1; semantic validator; offset→date mapping; `npm run ai:spike` over the **six §21 prompts** | Each prompt yields a valid brief, outline and (where applicable) first batch, with ≤1 repair; latency and token report written; fixtures saved; schema/prompt problems recorded below | ✅ (Phase 2 committed `dd0ce58`; prompt v2 🟡 review) |
| 3 | Vertical slice | Auth (register/login/logout/logout-all/me, sessions, CSRF, rate limits); trackers (manual create from a preset, list, get, patch, delete); sections, milestones, tasks CRUD; complete/reopen; **progress engine** (`tasks` + `milestones` models) with full tests, **including the milestone 99% cap cases (ARCHITECTURE §2.2)**; `/me/today` (tasks); authorization middleware + matrix tests; **plain but real UI**: login/register, tracker list, tracker page with milestones + tasks + progress | A user registers, creates a tracker, adds and completes tasks, sees correct progress, logs out and back in; a second user gets 404; all tests pass | ✅ |
| 4 | AI tracker generation | intake/clarify → outline → first batch → preview editor (draft reducer, autosave, revise, regenerate milestone) → save from proposal (transaction, ID mapping); `aiUsage` + quotas; error/timeout/quota UX; manual-create fallback when AI is down; **outline prompt: give the milestone range only for plans with daily tasks (`needsDailyTasks`), so habit trackers stop getting a plan module (AI_SPIKE.md § Prompt v2, finding 2)** | §21 prompts A–F work through the UI; nothing invalid can be saved; Gemini-down path works; proposal TTL tests pass (DATABASE §2.14) | ✅ |
| 5 | Habits & metrics | Check-ins (done/skip, values), timezone-aware streaks and completion rates, metric logging (entries) with aggregation and targets, `habit` and `metric_target` progress models, habits in `/me/today`, interactive habit/metric UI | Tests C, E and F usable day to day; streak/date rules covered by tests | ✅ |
| 5b | Notes, activity, next batch, manual habits | Notes (safe markdown); activity feed; **next-batch AI task generation** (preview → apply, staleness check); **manual habit and metric create/edit** (and choosing habit/target progress on manual trackers) | A 6-month plan can be extended batch by batch; notes and activity usable; habits and metrics can be set up by hand | ✅ |
| 6 | Full UI and design system | landing page; app shell + collapsible sidebar; dashboard (summary, cards, search/filter/sort, grid/list); tracker detail tabs; task drawer; calendar; light/dark; responsive; skeletons, empty states, toasts, confirm dialogs; settings pages; **generation progress by step** (Understanding your goal → Building milestones → Planning first tasks) with a **"Still working, Google's AI is busy"** message after 20 s; **leave the page and come back to a finished draft** (generation continues server-side; the draft is resumable from a list of in-progress plans) | Every visible control works; mobile + desktop pass a manual check | ✅ |
| 7 | Advanced AI | modify proposals (op vocabulary, per-op diff/apply), simplify/harder, recover missed days, explain task, review questions, weekly review, next steps | Every change goes through preview + confirm; completed work can't be altered by AI (tests) | ✅ |
| 8 | Analytics | progress over time (snapshots), daily/weekly activity, time invested, milestones, category-specific metrics, habit heatmap | Charts only show real data, with honest empty states | ✅ |
| 9 | Sharing and friends | usernames/profiles, friend requests, invitations (link + username), members/roles, shared views, activity feed, audit; creates the deferred `invitations`, `friendships`, `authTokens` (email verification); **per-member habit progress on shared trackers** | Role matrix tests pass for every route family | ✅ committed `11a7e81` (friends deferred) |
| 10 | Hardening | password reset (`authTokens.password_reset`, console mail until a provider is chosen); Playwright §20 suite; a11y pass; performance; error-handling review; security review | §20 acceptance criteria all pass | 🟡 review (all met) |
| 11 | Deployment | single Render service + Atlas; email provider (B1) and paid Gemini key (B2); env, HTTPS, secure cookies, health checks, logging, error monitoring, deployment guide | Production smoke test of the §20 flow | 🔵 prepared; waiting for accounts |

Legend: ⚪ not started · 🔵 in progress · 🟡 awaiting review · ✅ done (tested) · 🔴 blocked

---

## Completed
* **Phase 0** ✅ (approved 2026-12-22, with review changes R1–R3): architecture, database, API and development docs; this file; CLAUDE.md.
* **Phase 1** ✅ (approved 2026-12-22; first commit `d1a8c97`):
  * `git init` (branch `main`, no commits yet); npm workspaces `shared`, `server`, `client`; strict TS 6.0 base config; ESLint 10 flat config; Prettier.
  * **shared**: calendar-date helpers (`isCalendarDate`, `addDays`, `diffDays`, `isoWeekday`, `calendarDateIn`, `todayIn`, `isValidTimeZone`); Zod `CalendarDateSchema`, `TimeZoneSchema`, `ObjectIdStringSchema`, error codes and envelope; health/readiness schemas. Consumed as TS source in dev through a `source` export condition, and as `dist` in production.
  * **server**: Zod env validation (fails fast without leaking secrets; Gemini key required only when `AI_PROVIDER=gemini`); pino logging with redaction and request IDs; helmet; 100 kB JSON limit; uniform error envelope (no stack traces); JSON 404 for unknown `/api`; `GET /api/health` (liveness) and `GET /api/health/ready` (DB ping, replica-set flag, AI config); Mongoose with `strictQuery` + `sanitizeFilter`; **refuses to start on a non-replica-set DB**; graceful shutdown; single-service static serving of `client/dist` with SPA fallback and immutable hashed assets; `npm run db:memory`.
  * **client**: Vite 8 + React 19 + Tailwind 4 + shadcn-style tokens (light/dark following the system) + Button; React Router 7; TanStack Query; typed `apiRequest` client (envelope unwrapping, schema validation, `ApiError`, CSRF header); a minimal shell and a System status page showing live API, DB and AI status; 404 page; configurable branding (`config/brand.ts`).
  * README, `server/.env.example`.
* **Phase 2** ✅ (approved; committed `dd0ce58`). Full results: [docs/AI_SPIKE.md](docs/AI_SPIKE.md).
  * Atlas dev cluster verified: connects as a replica set (≈250 ms ping), readiness green through the Vite proxy.
  * Models: **`gemini-3.5-flash-lite` for every step during development** (review decision, option 3); `GEMINI_MODEL` stays configurable.
  * **shared**: model-form Zod schemas (intake brief, outline, task batch); week/session → calendar date mapping; first-batch window (D1); semantic validators (ids, references, ordering, ranges, modules ↔ content, progress model, habit schedules, dependencies + cycles, daily capacity, coverage).
  * **server**: `AiProvider` interface; `GeminiProvider` (`@google/genai` 3.12) with error classification; `FakeProvider`; pipeline (JSON → Zod → semantic → one repair, ≤2 calls, single transient retry); shape-only response schemas; prompts v1 (intake, outline, task batch); `Planner`; `npm run ai:spike`.
  * Spike on Flash-Lite: **16/16 steps valid, 0% validation failures, 0 repairs, all §21 expectations met**; 11% provider 503s (all recovered by the retry); intake ~4 s, outline ~10 s, tasks ~11 s.
  * Fixtures recorded in `server/test/fixtures/ai/gemini-3.5-flash-lite/` and tested offline.
* **Prompt v2** ✅ (approved; committed `3f9fbba`). Details: AI_SPIKE.md § Prompt v2.
  * Rules: (1) no study habit duplicating daily tasks; (2) milestone count about one every 1-2 weeks (explicit range), plus a new brief field `milestoneCadence` so "weekly milestones" yields exactly one per week; (3) per-day/per-week amounts in a new `habit.target {metricKey, value, period}`, with metric `targetValue` for cumulative totals only.
  * Semantic checks: `REDUNDANT_STUDY_HABIT`, `MILESTONES_TOO_SPARSE` (+ `MILESTONE_GAP`, `MILESTONES_TOO_DENSE` warnings), `PER_PERIOD_AS_TOTAL`, `HABIT_TARGET_MISSING`, `HABIT_TARGET_METRIC`. Unit tests, plus a regression test proving they flag exactly the known v1 problems.
  * Rerun A/C/D (3 runs + 2 D top-ups): all three fixes hold in every valid output; validation failures 1/22 (4.5%, caught); provider 503s 13/35 (37%) caused every failed step.
* **Phase 3** ✅ (approved; committed). Exit criteria verified in the browser against the Atlas dev DB and by 266 automated tests.
  * **Auth:** register / login / logout / logout-all / me; argon2id; DB sessions (SHA-256 token hash, 30-day rolling expiry, TTL index); `tm_session` cookie (HttpOnly, SameSite=Lax; `__Host-` + Secure in production); generic login errors with equalised timing; CSRF (Origin/Referer + `X-Requested-With`); rate limits (global, login per IP+email, register per IP); `PATCH /users/me`.
  * **Trackers:** manual create from category preset (owner membership, in a transaction), list (scope/status/category/search/sort/cursor), detail (sections + milestones with live progress), update (editor fields; owner-only status and progress settings), delete (cascade, in a transaction, audit tombstone).
  * **Plan:** sections and milestones (create/update/delete, manual complete/reopen); tasks (create/update/soft delete, complete/reopen, dependency validation incl. cycles, http(s)-only resources). Each status change updates completion fields (`completedOn` in the completer's timezone), activity history, progress cache and the daily snapshot in one transaction.
  * **Progress engine** (`shared/src/progress`): `tasks` and `milestones` models, weights, skipped handling, empty state, clamping, expected-by-today, and the **99% milestone cap** with all required cases tested.
  * **`/me/today`:** due today + overdue across active trackers, in the user's timezone.
  * **Access control:** `requireTrackerRole` on every tracker-scoped route; matrix tests: non-member 404 ×22 routes, viewer read-only (403 on 16 writes), editor vs owner-only, anonymous 401.
  * **UI (plain but real):** login, register (browser timezone), tracker list + today + create form, tracker page (progress with expected marker, milestones, tasks grouped by milestone, optimistic complete/reopen, add/delete task, add milestone, delete tracker with confirm), logout, auth guard with return path, `/status` page.
* **Phase 4** ✅ (approved; committed `de1e53f`). Details: AI_SPIKE.md § Prompt v3 + Phase 4.
  * **Flow:** `POST /api/ai/intake` (≤2 questions, one round) → `/outline` (all phases and milestones) → `/tasks` (first 2–4 weeks) → preview editor with autosave (`PATCH`, revision-checked) → `POST /api/trackers/from-proposal` (re-validated, one transaction, server ids, dependencies remapped). "Ask AI to improve" = outline with an instruction; "Regenerate tasks" per milestone (inside the planned window only). Discard rejects.
  * **Nothing invalid can be saved:** strict schemas + `validateDraft` (dates in range, references, cycles, progress-model consistency) on every autosave and save; the UI disables Save while the shared validator reports errors.
  * **Proposal TTL (DATABASE §2.14):** `expiresAt` only on unapplied proposals; atomic claim + unset in the save transaction (5-min margin → 410); aborted save rolls the claim back; model guard refuses re-adding `expiresAt` to applied; real TTL-monitor test (expired deleted, applied kept).
  * **Usage & limits:** `aiUsage` per call (tokens, retries, repairs, latency, outcome); per-user 24 h quotas (`AI_QUOTA_GENERATIONS`, `AI_QUOTA_REQUESTS`) → 429; per-user burst limit; `GET /api/me/ai-usage`.
  * **AI down/busy:** 503 "AI is busy, try again" after retries; UI offers "Try again" (resumes where it stopped, never regenerating a finished outline) and "Create the tracker manually instead".
  * **Habit-tracker milestone fix:** outline-v3 + `MILESTONES_ON_HABIT_TRACKER`; C now has no plan module (was 3–13 milestones).
  * **Pulled forward from Phase 5:** `habits` collection and `trackers.configuration.metrics` (definitions only), so C/E/F can be saved; tracker page shows them read-only, labelled "check-ins open in the next update".
  * **Offline mode:** `AI_PROVIDER=fake` replays the recorded v3 outputs (`FixtureProvider`), used by tests for all six scenarios.
* **Phase 5** ✅ (approved; committed `0949320`).
  * **Shared:** `schedule/habits.ts` (`isScheduled`, `weekStart`, `dayState`, `habitStats` with daily and weekly streaks, `habitPeriodProgress`); `progress/metrics.ts` (`aggregateMetric`, `metricTargetProgress`); the progress engine handles the `habit` and `metric_target` models; strict schemas for check-ins, entries and stats.
  * **Server:** `entries` collection (check-ins + logs, unique per habit/user/day); `habitService` (idempotent check-ins with date rules, undo, stats in the viewer's timezone and week start, entries CRUD with author/owner rules); `trackingData` (value validation per metric kind, currency in minor units, metric summaries); progress for habit/metric trackers; habits in `/me/today`; tracker detail metrics include `current` and `progress`; tracker delete removes entries.
  * **Client:** `HabitCard` (today's check-in with the per-day target prefilled, Done / Skip / Undo, streak, best, completion rate, weekly progress, 12-week grid), `MetricsPanel` (totals vs target, log form for metrics not recorded by habits, recent entries with delete), target-tracker headline ("A$250.50 of A$5,000.00"), "Habits today" with one-click Done.
  * **Exit check (browser, Atlas, Sydney timezone):** C check-in → streak 1, 1/91 days (1.1%); E logged A$250.50 → 5%; F one check-in with hours, features, bugs and text → totals updated; Today shows both habits done; logged out at the end.
  * **Review follow-up (in 5b):** habits without an end date use a **30-day rolling completion rate** for progress (`rollingCompletion`, `ROLLING_WINDOW_DAYS`; 5 tests: window drop-off, skips/today pending, young habits, every-N-days anchor, weekly habits).
* **Phase 5b** ✅ (approved; committed `2339242`).
  * **Review fixes:** (1) habit schedule versions: changes apply from the change date and past days keep their schedule (streaks, grid, check-ins, period and rolling progress); (2) "Plan next weeks" only while planned-through is less than 4 weeks ahead of today (server-enforced, `nextBatch` in the tracker detail).
  * **Notes:** `notes` collection; create/list/search/edit/delete with author-only edits, task links checked against the tracker, cascade on tracker delete. Client `NotesPanel` with a small safe markdown renderer (React elements only, http(s) links only; no new dependency).
  * **Activity:** `GET /trackers/:id/activity` and `/me/activity` (paged, newest first); `ActivityPanel` on the tracker page.
  * **Manual habits & metrics:** metrics (owner; key from label, kinds, currency, total target; archive with guards) and habits (editor; schedule, metric + daily target, end date = tracker end unless "no end date"); edit and archive; owner chooses progress (tasks, milestones, habit check-ins, a metric target). `progressConfig.metricKey` and habit `startDate`/`endDate` now in the API.
  * **Next batch:** `nextBatchService` plans the weeks after `plannedThrough` from the live milestones plus a progress summary, stores a `task_batch` proposal, and applies chosen/renamed tasks in one transaction (atomic claim, expiry margin, `planVersion` staleness, `source.batchProposalId`, activity, progress). `NextBatchPanel`: weeks picker, step message, "Still working, Google's AI is busy." after 20 s, "Stop waiting" (the server finishes and the batch waits on the page), preview with untick/rename, Add / Discard; the preview survives a reload.
  * **Exit check (browser, Atlas, live Gemini, Sydney timezone, `phase3.tester`):** on the 6-month cybersecurity plan, "Plan next weeks" (2) returned 14 tasks for 5–18 Jan in 11 s; after a reload the preview was still there; unticked one, renamed one → 13 tasks added, planned through 18 Jan, activity "Added 13 AI-planned tasks…". A markdown note rendered bold, code, list and link, and showed `<script>` as text. A new manual tracker got a metric (count, target 200) and a daily habit recording it (target 10 prefilled); check-in → 1-day streak, habit progress 100% (1/1, rolling); edited to weekdays; switched to target progress → "10 of 200" (5%). Logged out at the end. The check found one bug (editing a daily habit to chosen days started with no days ticked), fixed with a regression test.
* **Phase 6** ✅ (approved; committed `3a62181`).
  * **Accessibility checks (review follow-up):** `npm run test:a11y` (Playwright + `@axe-core/playwright`, dev dependencies; reason: automated WCAG checks in a real browser) over the main public and app pages, open dialogs (create tracker, with validation errors, confirm), the task drawer, a toast and the mobile menu, in light and dark themes, against a self-contained e2e server (`server/scripts/e2eServer.ts`). First run: 33 serious/critical findings, all fixed: calendar grid structure (rows + gridcells, accessible names that include the visible text), contrast of success/warning badge text (new `*-strong` tokens), the dark-theme destructive button (`destructive-foreground`), calendar chips in dark mode, colour-only links in text (now underlined), an invalid `<dl>` in the drawer. The run also found that toasts were lost when the list that started a mutation unmounted (e.g. completing the last open task of a milestone); fixed with `useNotify` (toasts on the `mutateAsync` promise, failures as error toasts). Now 8/8 pass with no serious/critical violations.
  * **Design system** (`components/ui`, no new dependencies): Button variants, Field/Input/Select/Textarea, Card, Badge, Skeleton/LoadingRows, EmptyState, PageHeader, route-backed TabNav, Segmented, accessible Modal (dialog and side sheet) and FeedbackProvider (toasts, promise-based confirm; every `window.confirm` replaced). Light/dark/system theme saved to the account.
  * **Pages:** landing; app shell with collapsible sidebar (mobile sheet); Overview (quick AI prompt, summary, Today with tick-to-complete and one-click habits, Drafts, recent trackers); Trackers (search/filter/sort via the server, grid/list, manual create dialog); tracker detail tabs (overview, tasks with filters and a **task drawer** at `/tasks/:taskId`, milestones with edit/complete/delete, habits & metrics, calendar, notes, activity, settings incl. delete); Calendar, Notes, Activity pages (Load more); Settings (profile, preferences, security with password change and sign-out-everywhere, AI usage); 404s.
  * **Queued items done:** generation progress by step ("Understanding your goal → Building milestones → Planning first tasks") with "Still working, Google's AI is busy." after 20 s; outline + first tasks now run **server-side** (`POST /ai/proposals/:id/generate`, polled), so the user can leave and resume from Drafts (`GET /ai/proposals`); milestone % updates together with tracker % (task status responses include milestone progress); the add-task milestone dropdown preselects a new milestone; "Load more" for notes and activity; pre-start habit days stay blank by design (noted below).
  * **Server additions:** background generation job (atomic claim, heartbeat, interrupted-run detection), open-proposals list, `preferences` in `PATCH /users/me`, `POST /users/me/password`, `GET /me/calendar`.
  * **Manual check (live Gemini, Atlas, Sydney, `phase3.tester`, isolated contexts, logged out):** desktop 1280×800: landing → login → quick prompt → generation started, page left at once; the run built the outline, Gemini was busy on the tasks step (shown as "Stopped" with the reason), **Try again** resumed at the tasks step (outline kept) and finished in 9 s (2 milestones, 14 tasks); every tracker tab, the drawer (edit + save + close), milestones, calendar (13 days with tasks), notes, activity, settings tabs, theme (saved to the account and back), sidebar collapse: no console errors, no horizontal overflow. Mobile 390×844 (touch): 17 pages with no horizontal overflow, menu sheet closes on navigation, full-width drawer, dialogs fit, logout from the menu.
  * **Bugs the check found (fixed, with tests):** Escape could be missed right after a dialog opened (listener attached after paint) and was ignored after saving in the drawer (focus fell out of the dialog) → key handling on the dialog plus a document fallback, focus moved before paint; Drafts titles truncated in the narrow column; Today task titles truncated on phones.
* **Phase 7** ✅ (approved; committed `5b384a5`).
  * **Daily-limit message (review follow-up; committed `8fcd2e3`):** limits are a rolling 24 h; the server now works out when the next use frees up (`resetsAt` in `/me/ai-usage`, `retryAt` on `429 AI_QUOTA_EXCEEDED`) and the 429 message names that time in the user's timezone. The new-plan page, the assistant and the AI plan panel show a notice before the user tries ("…available at 9:32 pm on Wed 23 Dec (Australia/Sydney time)") and disable the AI buttons that would fail; Settings → AI usage shows the same. Tests: server quota test (+retryAt, resetsAt, local-time message), client notice test.
  * **Pending live check:** one live "Recover missed days" with a genuinely overdue task, partially applied and confirmed in the UI and activity log, when `phase3.tester`'s limit frees up (10:32 UTC 23 Dec = 9:32 pm Sydney).
  * **Assists (read-only):** explain a task, review questions (task or milestone), weekly review (app-computed stats), next steps; optional question; notes only when ticked. Viewers can use them; "Save as note" for editors. In the AI assistant tab and the task drawer.
  * **Modifications:** presets (recover missed days, simplify, make it harder) or a custom instruction, optionally scoped to a milestone. Vocabulary: update/create task, update/create milestone, propose removal. Reviewed **side by side** (Current | Proposed) with per-change checkboxes; removals never pre-selected and skipped by "Select all"; a task in a new milestone pulls that milestone in. Applied in one transaction with staleness and locked-work re-checks.
  * **Safety (tests):** completed/skipped work can't be changed (validator → one repair → 502; re-checked at apply time, e.g. a task completed after the proposal → 409, nothing changed); nothing is deleted except selected removals (soft delete); no ids, emails or (unless asked) notes in prompts; aliases never shown to users; viewers get 403 for changes, strangers 404.
  * **Exit check:** live Gemini (Atlas, Sydney, `phase3.tester`): "Explain this task" in the drawer (11 s) and a weekly review (5 s) that reflected a task completed minutes earlier. A live "Recover missed days" ran after the only overdue task had been completed: Gemini proposed 5 moves that all matched the plan, and the server dropped them as no-ops. That exposed issues, now fixed with tests: the summary still described those changes and named a task by its alias ("T1"); explanations said "focus task". The account's daily plan-generation quota (10) was then used up, so the apply flow was checked in the browser against the offline e2e server: side-by-side review (desktop and 390 px, no overflow), 2 changes applied, the completed task unchanged, activity logged. Accessibility checks now include the assistant tab, an answer and an open review: 10/10 pass in light and dark.
* **Phase 8** ✅ (approved; committed `52319cd`).
  * **Review follow-up:** the workspace page shows minutes logged through metrics as its own figure ("Logged as minutes", and per tracker "… logged") beside task time, never summed (`summary.loggedMinutes`, `trackers[].loggedMinutes`).
  * **Tracker analytics tab** and **workspace Analytics page** (sidebar): range 7/30/90 days or all time; summary tiles (tasks completed, done by the due date, time invested, active days); progress over time with the expected pace; daily or weekly activity (tasks, check-ins, entries); time invested (task minutes and logged minutes, plus estimate vs actual); milestones (completion date, on time or late); each metric (running total or daily value, with its target); each habit's 26-week heatmap with streaks. Workspace: summary, activity and per-tracker progress with links.
  * **Honesty:** every number is computed by the server from stored facts; progress before the first recorded day is shown as no data ("—" in tables, "Recorded since …"), never 0; each chart has a table view and an empty state that says what fills it.
  * **Check:** real data on Atlas (`phase3.tester`): workspace, cybersecurity (the one completed task was late, so "done by the due date" 0%), savings (A$250.50 running total against A$5,000), reading habit (30 logged minutes, heatmap). The phone check found two bugs, fixed: the metric chart grid stretched to 640 px (the page zoomed out to 689 px), and the mobile menu's navigation covered "Log out" after the Analytics item was added. Also fixed: count axes labelled "0, 1, 1", currency shown as "$" instead of "A$" in charts. Accessibility suite covers both analytics views: 10/10 in light and dark.
* **Phase 9** ✅ committed `11a7e81`. Scope (review decision): sharing core; friend requests, public profiles and email verification deferred.
  * **Invitations** by single-use link or username; invite page (signed out → log in / sign up and come back); "Shared with me" with an inbox; overview nudge for open invitations.
  * **Members tab:** list, role changes, remove, transfer ownership, leave; open invitations with revoke. Audit entries for every change.
  * **Per-member habit progress:** habit cards show each participant; the tracker headline pools owner and editors.
  * **Privacy and abuse:** no sharing response carries an email (members, invitations, previews, profiles, member progress, activity; tested). Invitation preview/accept/decline share a per-IP rate limit (30 / 15 min; tested).
  * **Role matrix:** 40 route checks × 4 roles across every route family (tracker, sections, milestones, tasks, habits, check-ins, habit admin, metrics, entries, notes, activity, calendar, analytics, AI assist/modify/batch, members, ownership, invitations), plus author-only notes/entries; verified to fail on a wrong expectation.
  * **Live check (Atlas, both test accounts, Sydney):** `phase3.tester` invited `@phase3_other` to "Daily Reading Habit" as editor; the overview showed the invitation; accepted from Shared with me; checked in; both saw progress by member and the pooled headline (2/182 days); demoted to viewer, then removed: access ended ("Tracker not found"), headline back to the owner's 1/91; audit log has every step. Found and fixed: the "removed" toast was lost when the member's row unmounted (now on the `mutateAsync` promise for all member actions). Both accounts signed out at the end (the owner with "sign out everywhere", because one browser tab had closed during the run).
* **Phase 10** 🟡 (awaiting review; not committed). Exit criterion: all PROJECT_PLAN §20 acceptance criteria pass.
  * **§20 suite** (`npm run test:e2e`, `e2e/acceptance.spec.ts`): every criterion is a named step, on desktop and a Pixel 7 phone viewport; **6/6 pass**. Criteria 1–17 in one real-world flow; 18 with a simulated AI outage (generation and the assistant say so and point to manual creation; manual tracker, tasks and progress keep working); 19 by running everything on both viewports; 20 as the sum of the steps plus no page or unexpected console errors. Verified to fail when the draft-validation fix below is removed.
  * **Live §20 run on real Gemini** (Atlas, `phase3.other`, Sydney time): Test D (IELTS) prompt → "IELTS Exam Preparation Tracker", 10 milestones, 14 first tasks in 37 s; an emptied title blocked saving ("Title is required"); renamed a task, saved, completed it (0% → 1.4%, 1/14), added a note, analytics showed 1 completed / 100% on time / 1 active day; logged out and in: title, progress and note intact; no page errors. Used 1 generation and 3 requests of that account's quota; signed out at the end.
  * **Found by the suite and fixed:** the draft editor let an emptied title through (autosave got a 400 and Save stayed enabled): `validateDraft` now applies the same field rules as the server's draft schema, with readable messages ("Title is required", "Task 2 title is too long"). A reset link pasted into a tab already on the reset page was ignored (now read from the fragment whenever present). Error-box text contrast 4.42:1 (new `destructive-strong` token).
  * **Password reset:** `authTokens` (hash only, 60 min, single use, newer request replaces older links), `POST /auth/password/forgot` (same answer for unknown emails, sent after the response) and `/auth/password/reset` (signs out every session, audit `password.reset`); token in the link's `#fragment`, removed from the address bar; rate limited. Pages: Forgot password (from login), Choose a new password, success notice on login. Mail: console in development; production refuses console and runs `disabled` (503 "isn't set up on this server") until B1.
  * **Security review** (fixed, each with a test that fails without the fix): invitation tokens were written to request logs (now masked; `Referer` dropped); `trust proxy` was hard-coded, so `X-Forwarded-For` could be forged to dodge rate limits without a proxy (now `TRUST_PROXY`); change password had no limit beyond the global one (now per account); production cookie flags and security headers pinned by tests. Checked and fine: `npm audit` 0 vulnerabilities, no secrets in the built client, no raw HTML rendering, search regexes escaped, strict schemas everywhere (Phase 3), no emails in sharing responses (Phase 9).
  * **Error handling:** server exits cleanly on unhandled rejections/exceptions (logged as fatal); client route error page (inside the layout, never a stack; "A new version is available → Reload" when a chunk fails after a release); reviewed every `catch` (all deliberate fallbacks).
  * **Performance** (ARCHITECTURE §5.7d): sequential database round trips per request roughly halved (today 2.4 → 1.2 s, tracker detail 2.9 → 1.5 s, analytics 3.4 → 1.7 s from development, where a round trip to Atlas is 235 ms); all hot queries use indexes; framework code in separate long-cached chunks (app entry 9 kB gzip, was one 544 kB chunk).
  * **Accessibility:** password pages (also with errors) added to the axe suite: 14/14 pass, light and dark.
  * **Client test stability:** waits for lazy pages raised to 8 s, at most half the CPU cores for test files (0 failures in 8 runs on this machine, which has under 2 GB free memory).
* **Visual redesign, direction B "Line"** (user's choice; mockups in `docs/design/`). Rule kept: a milestone station looks reached only when the milestone is complete.
  * **Stage 1** (tokens, fonts, motion): Line palette tuned separately for light and dark (text ≥ 4.5:1, meaningful strokes and focus ring ≥ 3:1, both themes); six per-tracker line colours (fixed by tracker id); departures-board tokens; chart palette moved off indigo to the line hues and re-validated for colour-vision separation; type scale and an 8px spacing rule; one 3px focus ring everywhere; self-hosted Overpass (headings) and Atkinson Hyperlegible Next (body). Motion presets (`lib/motion.ts`: critically damped springs ≈140–200 ms, tweens 150–400 ms) with `useMotionPresets()` turning every transition off under reduced motion; `MotionProvider`; `CountUp`. Buttons (ink, signal yellow, outline), fields (3:1 borders), badges, empty state, tabs (sliding indicator), dialogs and drawer (spring in/out, inert and click-through while leaving), toasts (rise in, slide out, stack closes up).
  * **Stage 2** (Overview, tracker page, Today): Today is a departures board (ticking a task sends it off the board; the last one fades out with the list before "Nothing due today"); count-up summary tiles; "Where your lines are" with a line diagram per active tracker (draws in; the done segment grows; pace tick; stations by due date, ticks when dense); tracker header with bullet, count-up percentage and the line diagram; Stations list (today in date order; a station pulses once when its milestone completes); task lists animate removals and reorders; page and tab transitions (tabs and the task drawer keep their state); app shell with "Your lines" legend and the line mark (favicon too). All animation is transform/opacity only.
  * **Verified:** in a real browser, lines draw in, a ticked task leaves the board, a station arrives only when its milestone completes, reduced motion renders final states at once, no horizontal scroll on desktop or phone, no console errors. Tests: 505 (shared 133, server 296, client 76, +4 line tests); accessibility 14/14; e2e 6/6 on desktop and phone with motion on. Screenshots: `docs/design/stage2/` (not committed).
  * **Stage 3** (every other page): headings, weights and dates on every page (no raw ISO dates in the UI); charts animate in (line charts revealed left to right, columns grow from the baseline; transform only) and number tiles count up; progress bars are short lines (outlined track, line colour, pace tick, transform growth); tracker cards carry the line bullet and colour; the Milestones tab is one vertical line in date order (stations filled only when complete; no card grid); chips, drafts, the draft editor (sticky save bar inside the main column), landing page and auth pages restyled. The tracker header says "It starts today" / "It starts on …" instead of "pace 0%".
  * **3D landing hero** (`three@0.187.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `@types/three` pinned by an npm override): tracker lines as a transit network that draws in and slowly turns, in the Line palette for both themes (colours read from the theme tokens, updated on theme change). Lazy: only `/` loads it, and only when the device qualifies; prefers-reduced-motion, no WebGL, ≤2 CPU cores, ≤2 GB memory or Save-Data get the static SVG map of the same network (also the loading fallback); persistent slow frames switch to the SVG too. Renders only while on screen and while the tab is visible (measured: 61 frames/s visible, 0 off screen, 0 with the tab hidden); pixel ratio capped at 2 (measured 2.0 on a 2.625 screen) and dropped to 1 if frames slow down; 60 fps with the CPU throttled 4× and 6× on a phone viewport (p95 frame 16.8 ms; the GPU isn't throttled by that emulation). The picture is aria-hidden; the hero text carries the meaning.
  * **Bundle** (gzip): every page 237.3 → 222.2 kB (−15.1 kB: the catch-all vendor chunk was removed, so pages no longer load libraries they don't use); the 3D scene is its own lazy chunk of 240.7 kB (917.6 kB raw), downloaded only on the landing page by capable devices; landing page 2.3 → 3.5 kB; total 297.6 → 546.5 kB. No eager chunk contains Three.js (checked in the build and by watching requests on other pages).
  * **Verified:** 505 tests; accessibility 14/14; e2e 6/6 (desktop and phone, motion on); typecheck, lint, format clean; no horizontal scroll on any captured page; no page errors. Screenshots: `docs/design/stage2/` and `docs/design/stage3/` (not committed).
* **Phase 11** ⏸ paused by the user (prepared, not deployed; committed).
  * `render.yaml` blueprint: one Starter web service in Singapore (pair Atlas AWS ap-southeast-1), build `npm ci --include=dev && npm run build`, start `npm start`, health check `/api/health/ready`, `autoDeploy: false`; secrets `sync: false` (entered in Render, never in git); `.node-version` 22 and `engines`.
  * SMTP email (`nodemailer@10.6.4`, provider-neutral: Resend, Postmark, Brevo, SES…): `MAIL_TRANSPORT=smtp` + `SMTP_*`/`MAIL_FROM`, validated at boot, connection verified at startup (warning only). Tests with nodemailer's JSON transport.
  * Compression (`compression@1.8.2`): brotli/gzip for API and assets (the lazy 3D chunk 918 → ~241 kB on the wire); tested.
  * The §20 suite runs against any URL (`E2E_BASE_URL`), for the production smoke test (exit criterion).
  * **Verified locally in production mode** (compiled server, `NODE_ENV=production`, in-memory replica set, fake AI, mail disabled): health ready; CSP/HSTS headers; `__Host-` Secure HttpOnly SameSite=Lax cookie; immutable assets with brotli; §20 flow passed on desktop and phone.
  * `docs/DEPLOYMENT.md`: accounts, settings table, Atlas access via Render's outbound IPs, first deploy and smoke test, rollback, logs, costs.
  * **Owner to do before the first deploy:** Render account; Atlas production project + cluster (ap-southeast-1) + least-privilege user + network access; paid Gemini key (B2); email provider with a verified domain (B1). Decisions: Render plan (Starter recommended), error monitoring (logs only vs an error tracker), custom domain.

## Pending (next up)
* **Benchmark Flash vs Flash-Lite on a paid key (3+ runs each) before real users.**
* Phase 7: advanced AI (modification proposals, assists).

## Blocked / awaiting decision
| ID | Item | Blocks |
|---|---|---|
| B1 | Email provider still to be chosen (console mail until then) | Before Phase 11 deploy |
| B2 | Paid Gemini key needed before any real users | Before Phase 11 / first friend sign-ups |
| B3 | Flash benchmark needs a paid key (free tier: 20 requests/day per Flash model; 3.8 Flash overloaded). Development uses Flash-Lite meanwhile | Before real users (with B2) |

## Resolved questions (2026-12-22 review)
| ID | Question | Answer |
|---|---|---|
| Q1 | Production hosting | **Single Render service** (Option B): Express serves `client/dist` + `/api` |
| Q2 | Auth mechanism | **DB-backed opaque sessions** (no JWT) |
| Q3 | Skipped tasks in progress | Count as **incomplete** by default; configurable per tracker (`excluded`) |
| Q4 | Email provider | **Console mail** for now; provider chosen before deploy |
| Q5 | AI assistant | **Single-turn, read-only** assists |
| Q6 | Gemini key tier | **Free tier for solo dev**; paid key before real users |
| Q7 | AI proposing task removal | **Approved**, applied only on **per-item ticking** |
| — | Dev database | **MongoDB Atlas free cluster** |

---

## Decision log
| ID | Date | Decision | Source |
|---|---|---|---|
| D1 | 2026-12-22 | All phases and milestones up front; daily tasks for the first 2–4 weeks; later tasks in previewed, approved batches | User |
| D2 | 2026-12-22 | Habits = schedule rule + dated check-ins; per-tracker metric definitions | User |
| D3 | 2026-12-22 | UTC instants; `YYYY-MM-DD` calendar dates for due dates and check-ins; user timezone decides "today" | User (overrides spec §6 "all dates UTC") |
| D4 | 2026-12-22 | After the foundation: login → one tracker → tasks → progress end to end before the full UI; Gemini tested early with the six §21 prompts | User (overrides spec §17 order) |
| D5 | 2026-12-22 | API served through the frontend's domain in production (first-party cookies) | User |
| A1 | 2026-12-22 | One configurable tracker engine (modules: plan, habits, metrics). Category is a preset; the spec's `trackerType` is dropped | Phase 0 |
| A2 | 2026-12-22 | AI-generated plans default to the milestone-weighted progress model, so partial task generation (D1) doesn't inflate progress | Phase 0 |
| A3 | 2026-12-22 | Gemini outputs relative day/week offsets; the server converts them to calendar dates | Phase 0 |
| A4 | 2026-12-22 | Generation split into intake → outline → first-batch calls (short requests, progressive preview) | Phase 0 |
| A5 | 2026-12-22 | Check-ins and metric logs share one `entries` collection (the spec's ProgressRecords) | Phase 0 |
| A6 | 2026-12-22 | Task `metadata` bag replaced by typed fields; tasks soft-deleted | Phase 0 |
| A7 | 2026-12-22 | All AI drafts and proposals stored server-side in `aiProposals`; applied ones kept as the plan-change record | Phase 0 |
| A8 | 2026-12-22 | `username` added to users (needed for friends by username) | Phase 0 |
| R1 | 2026-12-22 | A milestone's derived progress is capped at 99% until generated tasks cover its whole date range (`generatedThrough ≥ dueDate ?? targetDate`), unless manually completed. Required tests listed in ARCHITECTURE §2.2 | Review |
| R2 | 2026-12-22 | `invitations`, `friendships` and `authTokens` (email-verify) are documented but deferred to Phase 9; `password_reset` follows in Phase 10 | Review |
| D11a | 2026-12-23 | Email through SMTP (provider-neutral) rather than one provider's SDK | Phase 11 |
| D11b | 2026-12-23 | Render Singapore + Atlas ap-southeast-1 (same region; closest to Sydney); Starter plan recommended (no cold starts) | Phase 11 (owner to confirm) |
| R2 | 2026-12-23 | One 3D piece only (landing hero, Three.js via R3F/drei, lazy and capability-gated); app charts stay SVG + Motion | User |
| R1 | 2026-12-23 | Redesign direction B "Line"; Motion (`motion@15.0.2`, pinned to a release over two weeks old) for animation; fonts self-hosted via `@fontsource-variable` (no third-party requests, CSP stays 'self'); the accessibility suite runs with reduced motion (checks settled pages), the e2e suite with motion on | User / redesign |
| P10a | 2026-12-23 | Production never uses console mail (it would log reset links). Until an email provider is chosen (B1) production runs `MAIL_TRANSPORT=disabled`: "Forgot password" says it isn't set up | Phase 10 |
| P10b | 2026-12-23 | Reset links: 60 min, single use, token in the `#fragment`; a reset signs out every session; the user then logs in (no automatic sign-in) | Phase 10 |
| P10c | 2026-12-23 | `TRUST_PROXY` (1 in production, 0 otherwise) instead of a fixed `trust proxy` | Phase 10 |
| P10d | 2026-12-23 | Deploy the API in the same region as the Atlas cluster (each round trip is ~235 ms from Sydney today) | Phase 10 → 11 |
| P9a | 2026-12-23 | Phase 9 = sharing core; friends, profiles and email verification deferred | User |
| P9b | 2026-12-23 | Shared habit trackers: headline progress pools owner and editors (sum of done / due check-ins); per-member breakdown on habit cards | Phase 9 |
| P9c | 2026-12-23 | Owners transfer ownership before leaving; removed members' records stay; invitations are kept as audit records (no TTL) | Phase 9 |
| P8a | 2026-12-23 | Hand-built SVG charts instead of Recharts (small set of forms, our tokens, table views and keyboard tooltips built in) | Phase 8 |
| P8b | 2026-12-23 | Progress history = daily snapshots carried forward between changes, no history before the first; time invested = task actual minutes and duration-metric minutes as separate series | Phase 8 |
| P7a | 2026-12-23 | Modifications count against the daily plan-generation quota; assists against requests | Phase 7 |
| P7b | 2026-12-23 | Modifications have their own routes (`/api/ai/modifications/*`); changes are selected or skipped, not edited inline | Phase 7 |
| P7c | 2026-12-23 | Model text shown to users has aliases replaced by titles on the server; all-no-op proposals say the plan already matches | Phase 7 |
| P6a | 2026-12-23 | Outline + first tasks run as a server-side job polled by the client (resumable drafts); intake stays a request | Phase 6 |
| P6b | 2026-12-23 | Own small design-system components (modal, toasts, confirm) instead of Radix/sonner; route-backed tabs; task drawer as a route | Phase 6 |
| P6c | 2026-12-23 | Password change keeps the current session and revokes the others | Phase 6 |
| P5h | 2026-12-23 | Habit schedule changes take effect from the editor's today; schedule versions with `effectiveFrom`; streaks continue within the same unit and restart when switching between day- and week-based schedules | Review |
| P5i | 2026-12-23 | Next batch only while planned-through < today + 28 days (user's timezone), enforced by the server | Review |
| P5e | 2026-12-23 | New manual habits end with their tracker unless "no end date" is chosen (then 30-day rolling progress). Habits are editor-managed like milestones; metrics stay owner-only (tracker configuration) | Phase 5b |
| P5f | 2026-12-23 | Task batches get their own routes (`/api/ai/batches/:id/apply`, task `ref`s) instead of the generic operations format; applying moves `plannedThrough` to the window end even if some tasks were declined | Phase 5b |
| P5g | 2026-12-23 | Notes markdown via a ~120-line built-in renderer instead of a dependency (no HTML ever rendered) | Phase 5b |
| P5d | 2026-12-22 | Habits without an end date: progress = 30-day rolling completion rate (anchored schedules) | Review |
| P5a | 2026-12-22 | Habit progress = done / scheduled over the habit's whole period (skips excused); completion rate to date shown separately. Tracker-level habit progress uses the owner's check-ins; metric totals count every member | Phase 5 |
| P5b | 2026-12-22 | Check-ins on unscheduled days are refused (422); times-per-week habits accept any day | Phase 5 |
| P5c | 2026-12-22 | Values in display units over the API; currency stored as integer minor units | Phase 5 |
| P4a | 2026-12-22 | `habits` + metric definitions pulled into Phase 4 (definitions only) so habit/metric trackers can be saved; check-ins/entries stay in Phase 5 | Phase 4 |
| P4b | 2026-12-22 | "Ask AI to improve" reuses the outline step with an instruction; per-op diff view deferred to Phase 7; UI confirms before replacing | Phase 4 |
| P4c | 2026-12-22 | Task batches with more than half the study days empty are rejected (`LOW_COVERAGE`) and repaired | Phase 4 |
| P3d | 2026-12-22 | All request input through `validated()` with strict schemas (body, query, params); raw `req.*` banned by lint and test | Review |
| P3a | 2026-12-22 | Global Mongoose `sanitizeFilter` off: it broke server-built operators; injection is prevented by strict Zod parsing + server-built filters | Phase 3 |
| P3b | 2026-12-22 | Manual trackers default to the `tasks` progress model for every category until habits/metrics exist (Phase 5); AI plans will use `milestones` | Phase 3 |
| P3c | 2026-12-22 | Phase 3 forms use plain controlled/uncontrolled inputs validated with the shared Zod schemas; React Hook Form arrives with the design system (Phase 6) | Phase 3 |
| P2f | 2026-12-22 | AI retry policy: transient errors (503/504/5xx, timeouts, per-minute 429) get up to 2 retries with exponential backoff + jitter (~1 s, ~3 s), separate from the single repair; daily-quota 429 and other 4xx never retried; 45 s step deadline → "AI is busy, try again"; retry counts logged | Review (ARCHITECTURE §5.8) |
| P2e | 2026-12-22 | Prompt v2: no redundant study habit; milestone density with explicit `milestoneCadence` override; `habit.target {value, period}` vs cumulative metric totals | Review |
| P2d | 2026-12-22 | Development uses `gemini-3.5-flash-lite` for all steps; Flash benchmark (paid key, 3+ runs each) before real users | Review |
| P2a | 2026-12-22 | Gemini response schemas are shape-only; limits enforced by Zod + semantic validators (fixes 400 "too many states") | Phase 2 |
| P2b | 2026-12-22 | Thinking LOW, temperature 1.0; one transient retry; daily-quota 429s never retried | Phase 2 |
| P2c | 2026-12-22 | Model output uses week + session (not dates); task resources are names only (no URLs, to avoid invented links) | Phase 2 |
| R3 | 2026-12-22 | `aiProposals.expiresAt` exists only while unapplied; apply atomically claims the proposal and unsets it (5-min margin), so the TTL can never delete an applied proposal | Review |

## Known issues / notes
* Test accounts `phase3.tester@example.com` and `phase3.other@example.com` (and one tracker) were created on the **Atlas dev DB** during the browser check. Safe to keep or delete.
* Gemini free-tier capacity: 35% of calls got 503s during the v3 spike; generation still completes thanks to retries and the UI's "Try again", but one A run took 149 s.
* The 5b exit check added 13 AI-planned tasks and a note to `phase3.tester`'s "Cybersecurity Mastery Roadmap" (`6b2a5427…`), and created a manual tracker "Terminal practice (5b check)" on Atlas.
* Next-batch: unfinished task titles are not yet sent to Gemini (only counts). Notes list and activity show the first 100/30 items (no "load more" yet; Phase 6).
* In tests, a batch that fails validation can't be repaired by the fixture provider and surfaces as 503 "busy"; real Gemini repairs normally (Phase 4 behaviour).
* **Per-member habit progress for shared trackers: Phase 9 (sharing).** Until then tracker-level habit progress uses the owner's check-ins.
* The exit check added a check-in, a contribution and a dev-log entry to `phase3.tester`'s C, E and F trackers on Atlas.
* The 12-week habit grid leaves days before a habit started blank (deliberate: they are not misses).
* Not built yet (later phases, no dead links): shared/friends (9), analytics (8), AI assist/modify (7), username change, notification settings, task understanding rating.
* The Phase 7 live check completed "Study the CIA Triad" on `phase3.tester`'s first cybersecurity tracker and used that account's plan-generation quota for the day.
* The API dev server on port 5000 that nobody in this session started was `npm run dev -w @trackmate/server` from an Antigravity IDE terminal (started 22 Dec 23:42 local); stopped on request on 23 Dec. During Phase 10 another `npm run dev -w @trackmate/client` (Vite, PID 34324, started 03:39 local from an Antigravity IDE terminal) was serving port 5173; it was left running and the live check used it.
* The Phase 10 live check created "IELTS Exam Preparation Tracker" (`6b2ac361…`, one task completed, one note) for `phase3.other` on Atlas.
* The Phase 6 check left a "Touch Typing Mastery" draft (ready, unsaved; it expires in 7 days) on `phase3.tester`.
* Task dependencies are informational in Phase 3: completing a task with unfinished dependencies is allowed.
* Atlas ping is ≈250 ms (the cluster region is probably far from Sydney). Worth checking the region before Phase 3 adds real queries.
* Gemini latency on the free tier is high and variable (outline up to 18 s on Flash-Lite; 20–38 s for trivial calls on overloaded Flash models). The UI must show progress per step (planned in ARCHITECTURE §4.3).
* Dev machine runs Node 22.17.1, so TypeScript 6.0, React Router 7 and jsdom 29 are pinned (DEVELOPMENT §8). Upgrading to Node 24 LTS is recommended but not required.
* `npm run dev` needs `C:\Windows\System32` on PATH (`concurrently` spawns `cmd.exe`). It was missing in the agent sandbox only.
* The milestone-cap and proposal-TTL tests are specified (ARCHITECTURE §2.2, DATABASE §2.14) but not written yet: the code they test belongs to Phases 3 and 4/5.

---

## Change log
### 2026-12-23, Phase 10 (hardening)
* Shared: `ForgotPasswordSchema`, `ResetPasswordSchema`, `PASSWORD_RESET_TTL_MINUTES`, error code `RESET_TOKEN_INVALID`; `validateDraft` applies the draft schema's field rules.
* Server: `AuthToken` model; `services/mail/mailer.ts` (console, disabled, memory); reset in `authService`; routes `/auth/password/forgot|reset`; limiters for forgot, reset, change password; `MAIL_TRANSPORT=disabled`, production refuses console; `TRUST_PROXY`; URL masking in request logs; fatal handlers; `checkInMaps`, `readTogether`, single-round-trip session lookup, parallel reads in today, detail, analytics, progress, role check.
* Client: Forgot / reset password pages and the login link; `RouteError` boundaries; `destructive-strong` token; vendor chunks (`react`, `data`, `vendor`); test setup waits and worker limit.
* E2E: `e2e/acceptance.spec.ts`, Playwright projects `a11y`, `desktop`, `mobile`, `npm run test:e2e`; the e2e server gained a switchable AI outage, a mail outbox and a loopback control port.
* Tests: **501 unit/API tests**: shared 133 (+1), server 296 (+6 reset, +6 security, +1 env), client 72 (+6 reset, +3 route errors); e2e 6/6 (desktop + mobile); accessibility 14/14. Typecheck, lint and format clean.

### 2026-12-23, Phase 9 (sharing)
* Shared: `schemas/sharing.ts`; error code `INVITATION_UNAVAILABLE`.
* Server: `Invitation` model, `services/tracker/sharingService.ts`, `routes/sharing.ts`, `optionalAuth` middleware, pooled habit progress (`habitParticipants`), e2e seed with a second user.
* Client: `components/sharing/MembersPanel.tsx`, `pages/SharingPages.tsx` (invite page, Shared with me), `hooks/useSharing.ts`, `services/api/sharing.ts`, habit card member progress, overview nudge, sidebar item, members tab; login/sign-up return only to in-app paths.
* Tests: **478 passing**: shared 132, server 283 (+7 sharing, +5 role matrix), client 63 (+7); accessibility 12/12 (members, Shared with me, invite page signed in/out). Typecheck, lint and format clean.
* Flaky client tests fixed (the cause was not the dev server, as first suspected): findBy/waitFor waited only 1 s while lazy route chunks load in parallel test files (now 4 s; test timeout 20 s), and the generation test could match the draft page's "planned through" text just before it unmounted (now checked inside the tracker's own panel). 0 failures in 10 full runs and 20 solo runs.

### 2026-12-23, Phase 8 (analytics)
* Shared: `analytics/series.ts` (`dateRange`, `carryForward`, `groupByWeek`, `cumulative`, `countByDate`), `schemas/analytics.ts`.
* Server: `services/analytics/analyticsService.ts`, routes `GET /trackers/:id/analytics`, `GET /me/analytics`; `scaleOf` exported.
* Client: `components/charts/Charts.tsx`, `components/analytics/AnalyticsPanels.tsx`, `services/api/analytics.ts`, analytics tab and page, sidebar item, chart colour tokens; fixes to the mobile menu and chart widths.
* Tests: **459 passing**: shared 132 (+3), server 271 (+3), client 56 (+3); accessibility 10/10 (analytics pages added). Typecheck, lint and format clean.

### 2026-12-23, Phase 7 (AI assist and modify)
* Shared: `ai/assist.ts` (assist/modify request and output schemas, `validateModification`, proposal DTO, apply schema).
* Server: `services/ai/{contextBuilder,assistService,modifyService}.ts`, prompts `assist-v1`/`modify-v1`, planner `assist`/`modify`, `aiStep` steps (modify counts as a generation), routes in `routes/planning.ts` (with the AI burst limit, also added to task batches), offline answers in `FixtureProvider`, `metricSummaries` moved to `trackingData`.
* Client: `components/ai/{AssistantPanel,ModificationReview}.tsx`, `hooks/useAssistant.ts`, `services/api/assistant.ts`, AI assistant tab, drawer "AI help".
* Tests: **449 passing**: shared 129 (+4 safety rules), server 268 (+8 assists/modifications incl. alias and no-op handling, +1 offline AI), client 52 (+5); accessibility 10/10. Typecheck, lint and format clean.

### 2026-12-23, Accessibility checks (after Phase 6)
* Added `@playwright/test` 1.66.1 and `@axe-core/playwright` 4.14.1 (root dev dependencies), `playwright.config.ts`, `e2e/a11y.spec.ts`, `e2e/tsconfig.json` (part of `npm run typecheck`), `server/scripts/e2eServer.ts` (`npm run e2e:server`), root `npm run test:a11y`.
* Fixes: `MonthCalendar` (rows/gridcells, sr-only day names), colour tokens (`success-strong`, `warning-strong`, `destructive-foreground`), underlined in-text links, drawer markup, `useNotify` for mutation toasts.
* Tests: 432 unit/API passing; 8 accessibility tests passing.

### 2026-12-23, Phase 6 (design system and full UI)
* Server: `services/ai/generationJob.ts`, `proposalService` (`generation`, `listOpenProposals`), routes `GET /ai/proposals`, `POST /ai/proposals/:id/generate`, `PATCH /users/me` preferences, `POST /users/me/password` (`authService.changePassword`), `GET /me/calendar` (`calendarService.ts`), task status responses with milestone progress; models: `aiProposals.generation`.
* Shared: `GenerationSchema`, `ProposalSummarySchema`, `PreferencesSchema`/`THEMES`/`ChangePasswordSchema`, calendar schemas, `TaskWithProgressSchema.milestones`.
* Client: `components/ui/{modal,feedback,primitives}.tsx`, layouts (`AppShell.tsx`), `app/theme.ts`, `app/router.tsx` (lazy routes); pages Landing, Overview, TrackersList, tracker/{TrackerLayout,TrackerTabs}, Workspace (calendar/notes/activity), Settings; components ai/{GenerationProgress,DraftsList}, calendar/MonthCalendar, tasks/Tasks (list, add form, drawer), today/TodayPanel, trackers/TrackerCard, habits/HabitsSection; `apiPage` + infinite queries. Removed the Phase 3 `TrackerPage`/`TrackersPage`.
* Tests: **432 passing**: shared 125, server 260 (+4 background generation, +2 account settings, +1 calendar), client 47 (+10 Phase 6: shell/theme, mobile menu, overview, trackers filters + create dialog, task drawer + confirm + focus-loss Escape, calendar, settings, landing, 20 s busy message, load more; older tests moved to the new tabs and server-side generation). Typecheck, lint, format and build are clean.
* Docs: API.md (generation, drafts, users, calendar, task status), DATABASE §2.14 `generation`, ARCHITECTURE §4.5 (as built).

### 2026-12-23, Phase 5b review fixes
* (1) Schedule versions: shared `schedule/habits.ts` rewritten around `scheduleSegments` and one ordered list of periods (`scheduleOn`, version-aware `isScheduled`/`dayState`/`habitStats`/`habitPeriodProgress`/`rollingCompletion`); `habits.scheduleHistory`; `nextScheduleHistory` in `habitAdminService`; habit DTO `scheduleHistory`; the habit card shows "since <date>".
* (2) Plan-ahead limit: shared `schedule/batches.ts` (`nextBatchState`, `PLAN_AHEAD_LIMIT_DAYS`); tracker detail `nextBatch`; 422 in `generateNextBatch`; `NextBatchPanel` explains when planning opens.
* Tests: **415 passing**: shared 125 (+6 schedule-change: same-unit streak across a change, every-N-days anchor, daily → weekly mid-week, period progress, rolling rate, first-version edge; +1 plan-ahead states), server 253 (+1 schedule change end to end incl. late check-ins and progress; batch test extended past the limit and across the Sydney midnight it opens), client 37 (+1 too-early message).

### 2026-12-23, Phase 5b (notes, activity, next batch, manual habits) + 30-day rolling rate
* Files: shared `schemas/notes.ts` (notes, activity, habit/metric create/update, batch request/proposal/apply), `schedule/habits.ts` (`rollingCompletion`), tracker schema (`progressConfig.metricKey`, habit dates, progress update `metricKey`); server `models` (`Note`, `tasks.source.batchProposalId`), `services/tracker/{noteService,habitAdminService}.ts`, `services/ai/nextBatchService.ts`, `trackerService.ts` (habit/target progress for manual trackers; delete cascades notes and proposals), `utils/dto.ts`, `routes/planning.ts`, `app.ts`; client `components/{notes/NotesPanel,activity/ActivityPanel,planning/NextBatchPanel,habits/HabitSetup}.tsx`, `utils/markdown.tsx`, `hooks/usePlanning.ts`, `services/api/planning.ts`, `TrackerPage.tsx`.
* Tests: **406 passing**: shared 118 (+5 rolling-rate), server 252 (+5: notes, activity, manual habits/metrics, batch generate/apply, batch stale/expired/rejected/unauthorised), client 36 (+6: safe markdown, notes, batch preview/apply, viewer read-only, add habit, edit-habit weekdays; the older tracker-page tests now mock the new notes/activity/batch requests, and the first Habits card wait is 5 s because it timed out under full-suite load). Typecheck, lint and format are clean.
* Docs: API.md (notes & activity, metrics & habits, task batches), DATABASE §2.11/§2.14/§2.18 + authorization row, ARCHITECTURE §2.2 (rolling rate) and §5.3 (batches as built).

### 2026-12-22, Phase 5 (habits & metrics)
* Files: shared `schedule/habits.ts`, `progress/metrics.ts`, `schemas/habits.ts`, engine + tracker schema updates; server `models` (`Entry`), `services/tracker/{habitService,trackingData,todayService}.ts`, `progressService.ts`, `trackerService.ts`, `routes/habits.ts`, `app.ts`; client `components/habits/{HabitCard,MetricsPanel,MetricInput}.tsx`, `hooks/useHabits.ts`, `services/api/habits.ts`, `utils/metricValues.ts`, `TrackerPage.tsx`, `TrackersPage.tsx`.
* Database: `entries` (+ indexes). API: habit stats/check-ins, entries CRUD, `metrics[].current/progress`, `today.habits`.
* Tests: **390 passing**: shared 113 (+19 schedule/streak/metric tests incl. a timezone case), server 247 (+7 habit/entry API tests incl. the Sydney midnight boundary, idempotency, value validation, viewer/stranger access, shared totals), client 30 (+4: check-in, viewer read-only, metric logging, Today quick Done). Typecheck, lint and format are clean.
* Docs: API.md (habits/entries), ARCHITECTURE §2.2 (habit/metric models), DATABASE §2.18.

### 2026-12-22, Phase 4 follow-up
* Investigated the prompt-A generation under `phase3_other` during the Phase 4 check: it used that account's only session, created 09:47:38 UTC during the Phase 3 browser check and still in the Playwright browser profile (that check closed the browser without logging out). At 10:30:10 the agent's login script navigated that tab, which redirected to `/app` on the old session; at 10:30:31 someone in that visible window chose example prompt A and pressed Generate (new proposal, not a retry; outline 503 after 2 retries). None of the agent's scripted runs used that session. Lesson: browser checks log out at the end and use isolated contexts.
* Test logger switched to the redacting production logger (test output had shown session cookies).
* Phase 4 committed `de1e53f`. Phase 5 split into 5 (habits & metrics) and 5b (notes, activity, next batch), as decided at review. Phase 6 gains step-by-step generation progress, a "Google's AI is busy" message after 20 s, and resumable drafts.

### 2026-12-22, Phase 4 (AI tracker generation)
* Shared: `ai/draft.ts` (`NewTrackerDraftSchema`, `outlineToDraft`, `applyBatch`, `shiftDraftDates`, `draftToOutline`, `weekOf`, `validateDraft`); `schemas/ai.ts` (strict request schemas, `ProposalSchema`, `AiUsageSummarySchema`); `planning/validate.ts` (`MILESTONES_ON_HABIT_TRACKER`, `LOW_COVERAGE`); tracker detail gains `habits`, `metrics`, `plannedThrough`, `source`.
* Server: models `Habit`, `AiProposal` (TTL guard), `AiUsage`; `trackers.configuration.metrics`, `planning.brief`, `source.proposalId`; `services/ai/{proposalService,usage}.ts`; `services/gemini/fixtureProvider.ts`; planner instructions + windowed batches; outline prompt v3 (`PROMPT_SET` v3); `routes/ai.ts`; env `AI_QUOTA_GENERATIONS`, `AI_QUOTA_REQUESTS`, `AI_FIXTURES_DIR`; provider selection in `server.ts`.
* Client: `/app/new` (prompt composer, examples, options, questions, step progress, retry, manual fallback), `/app/new/:id` (preview editor with autosave, validation, improve, regenerate, discard, save), `utils/draft.ts`, `hooks/useGeneration.ts`, `services/api/ai.ts`; tracker page shows habits/metrics/plan window; "Create with AI" entry point; `/app?create=manual`.
* Fixtures: v3 recorded for A–F (Flash-Lite).
* Tests: **360 passing**: shared 94, server 240 (incl. AI proposals 15, real TTL monitor 1, A–F fixture scenarios 12), client 26 (draft ops, generation flow, invalid-draft blocking, AI-down fallback). Typecheck, lint and format are clean.
* Manual: all six §21 prompts via the UI with live Gemini → saved trackers on Atlas (AI_SPIKE.md table).
* `server/.env`: `AI_PROVIDER=gemini` (was `fake`) so the dev app uses live Gemini.
* Docs: API.md AI section, ARCHITECTURE §4.3/§5.3, DATABASE §2.14/§2.18, DEVELOPMENT env, AI_SPIKE.md v3.

### 2026-12-22, Input-validation hardening (before the Phase 3 commit)
* `server/src/utils/request.ts`: `validated()` parses body, query and params with strict Zod schemas (undeclared = strict empty), throws at definition for non-strict schemas, maps bad params to 404; `bodyStringField` for the login rate-limit key. All routes (auth, me, users, trackers, items, health) converted; `TrackerListQuerySchema`, `TaskListQuerySchema` and the milestone-delete query made strict.
* ESLint `no-restricted-syntax` rule bans raw `req.body/query/params` in `server/src` outside `utils/request.ts`.
* `server/test/api/inputValidation.test.ts` (44 tests): every request schema strict; non-strict schemas refused; source scan; lint rule fires; `{"email":{"$gt":""}}`, `?email[$ne]=x` and similar → 400 on login, register and the tracker list (no cookie, no records created), plus operator/unknown-key rejection on task, tracker and today routes, and operator-shaped ids → 404.
* Tests: **310 passing** (shared 84, server 209, client 17).

### 2026-12-22, Phase 3 (vertical slice)
* Dependencies: `argon2` (password hashing, planned), `express-rate-limit` (planned).
* Server: `models/index.ts` (9 Phase 3 collections + `ensureModels`); `services/auth/authService.ts`; `services/tracker/{access,activity,trackerService,planService,taskService,todayService}.ts`; `services/progress/progressService.ts`; `middleware/{auth,security}.ts`; `routes/{auth,trackers}.ts`; `utils/{dto,ids,cookies,transaction,pagination}.ts`; `types/express.d.ts`; `app.ts` (`ApiConfig`, injectable clock); `server.ts`; `config/db.ts` (no global `sanitizeFilter`).
* Shared: `schemas/{auth,tracker}.ts`, `progress/engine.ts`, `constants/presets.ts`, new enums (`TASK_STATUSES`, `ROLES`, `roleAtLeast`, …), error codes `EMAIL_TAKEN` / `USERNAME_TAKEN`.
* Client: `services/api/{auth,trackers}.ts`, `hooks/{useAuth,useTrackers}.ts`, `pages/{AuthPages,TrackersPage,TrackerPage}.tsx`, `components/{auth/RequireAuth,trackers/ProgressBar,ui/field}.tsx`, `lib/errors.ts`, router and shell updates; query client handles a mid-session 401.
* Database: the 9 Phase 3 collections and their indexes (created on startup). API: as in API.md, Phase 3 rows.
* Tests: **266 passing**: shared 84 (incl. 25 progress-engine tests), server 165 (auth 14, trackers/tasks/milestones/today 15, authorization matrix 62, plus earlier suites), client 17 (auth pages, tracker page incl. viewer read-only, status page). Typecheck, lint and format are clean.
* Manual (browser, Atlas): register → create tracker → milestone → 2 tasks → complete one → 50% (tracker and milestone) → logout → protected URL redirects to login → login returns to the tracker with data intact → second user sees "Tracker not found" (API 404). Console shows only the expected 401/404 resource errors.
* Docs: ARCHITECTURE §1.2 (controllers inside route modules), §1.3/§6 (`sanitizeFilter` off, reason); DATABASE conventions + §2.18; API complete body; DEVELOPMENT (`TEST_LOG`).

### 2026-12-22, AI retry policy
* `pipeline.ts`: separate transient-retry budget (2 retries, ~1 s/~3 s ± 25% jitter, honours "retry in Ns"), single repair kept, 45 s step deadline with per-call remaining-time timeouts, `AiBusyError`, structured retry/summary logging; injectable clock/random/logger.
* `geminiProvider.ts`: injectable client; daily vs per-minute 429 classification; all 4xx non-retryable; `parseRetryAfterMs`.
* `errors.ts` (new): AI errors → API envelope (`AI_UNAVAILABLE` "busy, try again", `AI_QUOTA_EXCEEDED`, `AI_INVALID_OUTPUT`).
* Tests: `pipeline.test.ts` rewritten (fake clock: backoff schedule, jitter bounds, budgets, deadline, logging) and `geminiProvider.test.ts` (new; mocked `generateContent` with real-shaped 503/504/429 errors). Server: 74 tests.
* Docs: ARCHITECTURE §5.2 and §5.8, API error table, DEVELOPMENT (`AI_TIMEOUT_MS`). Phase 4 gains the habit-tracker milestone item.

### 2026-12-22, Prompt v2
* Development model set to `gemini-3.5-flash-lite` for every step; pending item added: benchmark Flash vs Flash-Lite on a paid key (3+ runs each) before real users. Phase 2 committed as `dd0ce58`.
* Files: `shared/src/ai/schemas.ts` (`habit.target`, `milestoneCadence`, metric target wording), `shared/src/constants/enums.ts` (`MILESTONE_CADENCES`), `shared/src/planning/validate.ts` (three v2 checks, `milestoneCountRange`), `server/src/services/gemini/prompts/{intake,outline}.ts` (v2), `planner.ts` (`PROMPT_SET`), `scripts/aiSpike.ts` (per-prompt-set folders, fixtures from first fully successful run, `--tag`); tests `shared/test/validate.test.ts` (+15), `server/test/gemini/promptV2Regression.test.ts` (new), `fixtures.test.ts` (current prompt set only).
* Fixtures reorganised: `server/test/fixtures/ai/<model>/<v1|v2>/`.
* Tests: **120 passing** (shared 63, server 48, client 9); typecheck, lint and format are clean.
* Docs: AI_SPIKE.md (Prompt v2 section), DATABASE (`habits.target.period`), ARCHITECTURE §2.3.

### 2026-12-22, Phase 2 (Gemini spike)
* First commit `d1a8c97` (Phase 0 docs + Phase 1), after confirming `.env` is ignored and the staged files contain no secrets. Added `.gitattributes` (LF line endings).
* Verified Atlas: `npm run dev` connected as a replica set; readiness OK via the proxy.
* Models chosen from the live model list (`GET /v1beta/models`) and Google's model pages: 3.5 Flash-Lite (light), 3.6 Flash (main). Reasons and evidence are in AI_SPIKE.md.
* Files: `shared/src/{constants/enums.ts, ai/schemas.ts, planning/dates.ts, planning/validate.ts}`; `server/src/services/gemini/{provider,geminiProvider,fakeProvider,pipeline,jsonSchema,planner}.ts` and `prompts/{intake,outline,taskBatch}.ts`; `server/scripts/aiSpike.ts`; tests `shared/test/{planningDates,validate}.test.ts`, `server/test/gemini/{pipeline,jsonSchema,fixtures}.test.ts`; fixtures `server/test/fixtures/ai/`; `docs/AI_SPIKE.md`.
* Dependency added: `@google/genai` ^3.12 (the spec's AI SDK).
* Database: none. API: none (endpoints come in Phase 4).
* Tests: **104 passing** (shared 49, server 46, client 9); typecheck, lint and format are clean.
* Docs: ARCHITECTURE §5.1 (provider config, shape-only schema), DEVELOPMENT (models, `ai:spike`), AI_SPIKE.md (new).

### 2026-12-22, Phase 1 (Foundation)
* Files: root `package.json`, `package-lock.json`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.gitignore`, `README.md`; `shared/**`; `server/**` (src: `app.ts`, `server.ts`, `config/{env,db,logger}.ts`, `middleware/errors.ts`, `routes/health.ts`, `utils/{appError,version}.ts`; `scripts/memoryDb.ts`; `.env.example`); `client/**` (Vite config, `index.html`, `src/{main.tsx, app/*, components/{ui/button,layout/AppShell}.tsx, pages/{SystemStatusPage,NotFoundPage}.tsx, services/api/{client,health}.ts, hooks/useSystemStatus.ts, config/brand.ts, lib/utils.ts, styles/index.css}`).
* Database: no collections; connection + `hello` ping only.
* API: `GET /api/health`, `GET /api/health/ready`; JSON 404 for unknown `/api/*`.
* Dependencies added (each in the planned stack, ARCHITECTURE §1.3): express, helmet, mongoose, pino, pino-http, zod; react, react-dom, react-router, @tanstack/react-query, tailwindcss, @tailwindcss/vite, clsx, tailwind-merge, class-variance-authority, @radix-ui/react-slot, lucide-react; dev: typescript, tsx, vitest, supertest, mongodb-memory-server, @testing-library/*, jsdom, eslint, typescript-eslint, eslint-plugin-react-hooks, prettier, **concurrently** (runs server + client together in `npm run dev`).
* Tests: **61 passing**. shared 28 (calendar dates incl. leap years, DST, timezone midnight edges; schemas); server 24 (env validation, health/readiness, 503 on DB down, no stack leakage, JSON 404, malformed JSON 400, 413 over 100 kB, security headers, replica-set refusal, static/SPA serving); client 9 (API client envelope, errors, network failures; status page success, DB-down and 404 route). `typecheck`, `lint` and `format:check` are clean.
* Manual verification: `npm run dev` against the in-memory replica set, then the browser at :5173 showed API, Database (replica set) and AI all green with no console errors; `/api/*` reached the server through the Vite proxy. Production mode (`npm run build && npm start`, `NODE_ENV=production`) served the SPA and the API from :5000; deep links returned index.html; a missing asset and an unknown API route gave 404 JSON; the page rendered under helmet's CSP with no console errors. After the DB was stopped, `/api/health/ready` returned the 503 envelope while `/api/health` stayed 200.
* Docs: DEVELOPMENT updated (verified commands, Atlas, `db:memory`, version pins, environment notes); ARCHITECTURE Node version.

### 2026-12-22, Phase 0 review changes
* Phase 0 approved. Q1–Q7 resolved (see the table above); dev DB = Atlas free cluster.
* ARCHITECTURE §2.2: milestone progress cap + required tests. §2.5: single Render service. §5.6: per-item ticking and atomic proposal claim. Risk R20 added.
* DATABASE: removed stored `milestones.tasksGenerated` (coverage is derived); `aiProposals` TTL rules (§2.14); deferred `authTokens`, `invitations`, `friendships`; added the model creation schedule (§2.18).
* API: `410 PROPOSAL_EXPIRED`; email verification moved to Phase 9.

### 2026-12-22, Phase 0
* Inspected the repository: only `PROJECT_PLAN.md`; not a git repository.
* Added `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/API.md`, `docs/DEVELOPMENT.md`, `PROJECT_STATUS.md`, `CLAUDE.md`.
* No application code, no dependencies installed.
