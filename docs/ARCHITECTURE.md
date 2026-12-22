# TrackMate AI — Architecture

Status: **Approved (Phase 0), with review changes applied 2026-12-22.** Product requirements live in [`../PROJECT_PLAN.md`](../PROJECT_PLAN.md) (the spec, not edited). Progress, the roadmap and decisions live in [`../PROJECT_STATUS.md`](../PROJECT_STATUS.md).

Companion docs: [DATABASE.md](DATABASE.md) · [API.md](API.md) · [DEVELOPMENT.md](DEVELOPMENT.md)

This document covers the FIRST TASK items: 1 (architecture), 4 (frontend), 5 (Gemini), 6 (security) and 8 (risks). Item 2 is in DATABASE.md, item 3 in API.md, and item 7 (roadmap) in PROJECT_STATUS.md.

---

## 0. Governing decisions

These override the spec where the two differ (decided 2026-12-22):

| # | Decision | Where it shows up |
|---|----------|-------------------|
| D1 | AI generates **all phases and milestones up front**, but detailed daily tasks only for the **first 2–4 weeks**. Later tasks are generated in batches, previewed, and approved. | §5.3, DATABASE `trackers.planning`, `aiProposals` |
| D2 | Habits are a **schedule rule plus dated check-ins**, never one task per day. Each tracker **defines its own metrics**. | DATABASE `habits`, `entries`, `trackers.configuration.metrics` |
| D3 | **UTC `Date` for timestamps**. **Plain `YYYY-MM-DD` strings** for due dates, check-ins and tracker dates. The user's IANA timezone decides "today". | §2.4, DATABASE §1 |
| D4 | After the foundation: **auth → one tracker → tasks → progress, end to end** before the full UI. Run the **six §21 prompts against Gemini early**. | PROJECT_STATUS roadmap |
| D5 | In production the **API is served through the frontend's domain**, so auth cookies are first-party. | §2.5, §6 |

The core principle from the spec: **Gemini proposes structured data. The application owns persistence, completion state, permissions, progress and analytics.** No AI output reaches the database without Zod validation, semantic validation and explicit user approval.

---

## 1. System overview

```
 Browser (React SPA)
   │  same-origin requests to /api/*  (HTTP-only session cookie)
   ▼
 One Render web service: Express serves client/dist + /api (dev: Vite proxies /api)
                                       Express API (Node, TypeScript)
                                         │
                       ┌─────────────────┼───────────────────┐
                       ▼                 ▼                   ▼
                  MongoDB (Atlas)   AI provider adapter   Mail adapter
                  via Mongoose      (Gemini / fake)       (console / SMTP-API)
```

* **client/**: React + TypeScript + Vite SPA. Talks only to `/api`. Holds no secrets.
* **server/**: Express 5 + TypeScript. Owns auth, authorization, validation, business rules, progress computation and every Gemini call.
* **shared/**: framework-free TypeScript: Zod schemas, enums and constants, plus pure domain logic (calendar dates, schedule rules, streaks, progress). Imported by both sides; it has no I/O.

### 1.1 Monorepo layout

npm workspaces (no extra tooling). ESM everywhere (`"type": "module"`). Node ≥ 22.12 LTS (the dev machine runs 22; 24 LTS also works).

```
trackmate-ai/
├── client/                      # @trackmate/client
│   └── src/
│       ├── app/                 # router, providers, query client, error boundary
│       ├── config/brand.ts      # configurable name/logo/colours (spec §1)
│       ├── components/
│       │   ├── ui/              # shadcn/ui primitives (owned copies)
│       │   ├── layout/          # AppShell, Sidebar, TopBar, PageHeader
│       │   ├── dashboard/       # TodayList, SummaryStats, TrackerCard, TrackerGrid
│       │   ├── trackers/        # TrackerHeader, ProgressRing, SectionList, MilestoneList
│       │   ├── tasks/           # TaskRow, TaskList, TaskDrawer, TaskForm, StatusControl
│       │   ├── habits/          # HabitRow, CheckInButton, HabitCalendar, StreakBadge
│       │   ├── entries/         # MetricEntryForm, EntryTable
│       │   ├── notes/           # NoteEditor, NoteList, SafeMarkdown
│       │   ├── analytics/       # chart wrappers (Recharts), Heatmap
│       │   └── ai/              # PromptComposer, ClarifyStep, GenerationProgress,
│       │                        # DraftEditor, ProposalDiff, AssistPanel
│       ├── pages/               # one file per route; composes components, no business logic
│       ├── hooks/               # useAuth, useToday, query/mutation hooks per resource
│       ├── services/api/        # typed fetch client + one module per resource
│       ├── context/             # ThemeContext (auth state comes from a query, not context)
│       ├── utils/draft/         # pure draft-editing ops for the generation preview (tested)
│       ├── types/               # client-only view types
│       └── styles/              # Tailwind entry, CSS variables / theme tokens
├── server/                      # @trackmate/server
│   ├── src/
│   │   ├── config/              # env parsing (Zod), logger, db connection
│   │   ├── middleware/          # auth, requireTrackerRole, validate, rateLimit, errors, origin check
│   │   ├── routes/              # route tables only
│   │   ├── controllers/         # HTTP ↔ service mapping; no Mongo queries
│   │   ├── services/
│   │   │   ├── auth/            # sessions, password hashing, tokens
│   │   │   ├── tracker/         # trackers, sections, milestones, tasks, habits, entries
│   │   │   ├── progress/        # loads records → shared progress engine → caches/snapshots
│   │   │   ├── planning/        # draft→tracker materialisation, batch application, ID mapping
│   │   │   ├── gemini/          # provider adapter, prompts, context builder, validators
│   │   │   ├── sharing/         # members, invitations, friends (Phase 9)
│   │   │   └── mail/            # console + real transport
│   │   ├── models/              # Mongoose schemas + indexes
│   │   ├── validators/          # request schemas (mostly re-exported from shared)
│   │   ├── utils/
│   │   ├── types/
│   │   ├── app.ts               # builds the Express app (testable, no listen)
│   │   └── server.ts            # listen + graceful shutdown
│   ├── scripts/ai-spike.ts      # runs the six §21 prompts (Phase 2)
│   └── test/fixtures/ai/        # recorded Gemini outputs used by tests
├── shared/                      # @trackmate/shared
│   └── src/
│       ├── schemas/             # Zod: api envelope, auth, tracker, task, habit, entry, note, ai/*
│       ├── constants/           # enums, limits, role matrix
│       ├── dates/               # CalendarDate helpers, todayIn(tz), week ranges
│       ├── schedule/            # schedule-rule evaluation, streaks
│       └── progress/            # pure progress engine
├── docs/  ├── PROJECT_PLAN.md  ├── PROJECT_STATUS.md  ├── CLAUDE.md
├── .env.example  ├── README.md  └── package.json
```

This keeps the spec's §10 structure. The additions are `shared/src/{dates,schedule,progress}`, `client/src/{app,config,utils/draft}` and the extra component folders.

**How `shared` is consumed:** it is built with `tsc -b` to `shared/dist` and exposed through `package.json` `exports`. Vite and Vitest resolve the TS source directly through a path alias for fast HMR. The server build depends on `shared` being built first, which the root `build` script enforces.

### 1.2 Server layering

`route → middleware (auth, validate, role) → controller → service → model`

* **Controllers** parse validated input, call one service function and shape the response envelope. They live as thin handler functions inside the route modules (`server/src/routes/*.ts`) rather than in a separate `controllers/` folder, because a second file per route added no value (Phase 3).
* **Services** hold business rules and transactions. They take an explicit `actor` (`{ userId, timezone }`) so authorization and "today" never come from globals.
* **Models** are Mongoose schemas. There is no generic repository layer: services call models directly, and a query helper only appears where a query is reused. (The spec says "where it improves maintainability"; at this scale a repository layer would mostly add indirection.)
* **Pure logic** (dates, schedule, progress, plan validation) lives in `shared` and has no Mongo or Express imports, so it can be unit-tested exhaustively.

### 1.3 Key libraries

| Concern | Choice | Note |
|---|---|---|
| HTTP | Express 5 | native async error propagation |
| DB | Mongoose (current major) | `strict`, `strictQuery` on; `sanitizeFilter` deliberately off (see §6) |
| Validation | Zod 4 | `z.toJSONSchema()` feeds Gemini's response schema (one source of truth) |
| Password hashing | `argon2` (argon2id) | prebuilt binaries cover Windows/Linux |
| Security headers | `helmet` | |
| Rate limiting | `express-rate-limit` | memory store (single instance); swap the store if we scale out |
| Logging | `pino` + `pino-http` | redacts cookies, passwords, tokens |
| AI | `@google/genai` | backend only |
| Client data | TanStack Query v5 | all server state |
| Routing | React Router (current, SPA/data mode) | |
| Forms | React Hook Form + `@hookform/resolvers/zod` | shared schemas |
| UI | Tailwind CSS v4, shadcn/ui, Lucide, Recharts | |
| Markdown | `react-markdown` without `rehype-raw` | no raw HTML → XSS-safe |
| Tests | Vitest, RTL, Supertest, `mongodb-memory-server` (replica set), Playwright | |

Exact versions are pinned at install time in Phase 1, and every new dependency must be justified (spec §18.18).

---

## 2. Cross-cutting design

### 2.1 Universal tracker engine

There is one tracker model whose behaviour is driven by **configuration**, not by category. A category (learning, habit, project, fitness, exam, personal, finance, custom) is a **preset**: it picks default modules, the default progress model, labels and which analytics to show. Nothing in the code branches on category for core behaviour.

A tracker is composed of optional **modules**:

| Module | Entities | Used by (typical) |
|---|---|---|
| Plan | Sections → Milestones → Tasks | learning, project, exam, personal |
| Habits | Habit (schedule rule) + check-in entries | habit, fitness, learning routines |
| Metrics | Metric definitions + dated entries | finance, fitness, custom, exam scores |
| Notes / Activity | Notes, ActivityLogs | all |

Examples:
* **Test A (cybersecurity)**: Plan module (phases → weekly milestones → daily tasks) plus metric `study_minutes`.
* **Test C (reading)**: one Habit `daily`, check-ins with metric `minutes`.
* **Test E (save AUD 5,000)**: metric `saved` (currency, sum, target 500000 cents), progress model `metric_target`.
* **Test F (game dev log)**: metrics `dev_hours` (duration), `features_completed` (count), `bugs_fixed` (count), `plan_tomorrow` (text), plus a daily habit "Log today" whose check-ins carry those values.
* **Fitness**: habit "Workout" (`times_per_week: 3`) plus metrics such as `squat_kg` (max), `body_weight_kg` (latest, decrease toward target).

### 2.2 Progress engine

`shared/src/progress` is pure and has 100% branch coverage as a target. The server loads the records, calls the engine, and returns or caches the result. Gemini never computes authoritative progress, and neither does the client.

Progress models (per tracker, `configuration.progress.model`):

| Model | Formula | Default for |
|---|---|---|
| `tasks` | Σ weight(completed) / Σ weight(eligible) | small manual task lists |
| `milestones` | Weighted average of milestone progress. A milestone's progress = its task fraction, 100% if manually completed, 0 if it has no tasks yet, **capped below 100% until it is fully planned** (see below) | **AI-generated plans** (learning, project, exam) |
| `habit` | Average over habits of done / scheduled occurrences across the habit's **whole period** (e.g. 9 of 91 days of a 90-day challenge), skips excused; without an end date, a **30-day rolling completion rate** (done / (done + missed) over the last 30 days, today pending, anchored to the habit's real start). Uses the owner's check-ins and "today" | habit trackers |
| `metric_target` | (current − baseline) / (target − baseline) using the metric's aggregation and direction. For "decrease" goals without a baseline, the first recorded value is the baseline. Totals include every member's logs and done check-ins | finance, measurable goals |

**Why `milestones` is the default for AI plans:** under D1 only 2–4 weeks of tasks exist at first. With the `tasks` model, finishing week 1 of a six-month plan would show ~50% progress. Weighting by milestones (all generated up front) keeps the percentage honest while tasks arrive in batches.

**Partially planned milestones are capped.** A milestone is *fully planned* when generated tasks cover its whole date range: `trackers.planning` is null (a manual tracker, so no batching), or `planning.generatedThrough ≥ milestone range end`. The range end is `milestone.dueDate`, falling back to `tracker.targetDate`; with neither date, the milestone counts as fully planned. Until then, a milestone's **derived** progress is capped at `MILESTONE_UNPLANNED_CAP = 99` (%). Finishing the first batch of a milestone's tasks therefore never shows it as complete while later tasks are still to come. A **manual completion** (`manuallyCompletedAt`) overrides the cap and gives 100%. Coverage is decided by the pure helper `isMilestoneFullyPlanned(milestone, tracker)` in `shared/progress`, and the engine receives it as an input. Required tests (Phase 3, `shared/progress`):
* all of a milestone's tasks completed, but `generatedThrough` before its due date → 99, not 100;
* the same milestone after a batch extends `generatedThrough` to or past its due date → 100;
* uncovered but manually completed → 100;
* uncovered, partly complete (e.g. 3/4 = 75) → 75, so the cap only bites at the top;
* manual tracker (`planning` null) with all tasks done → 100;
* milestone without `dueDate` falls back to `targetDate`; with neither date it counts as fully planned;
* tracker-level `milestones` progress can't reach 100 while any milestone is capped.

Rules from spec §7, enforced in the engine and covered by tests:
* **Eligible** = not soft-deleted. `skipped` counts as *not completed*. By default it stays in the denominator (`configuration.progress.skipped = "incomplete"`); a tracker may choose `"excluded"`. (See PROJECT_STATUS open question Q3.)
* Reopening a task removes it from completed immediately, because progress is recomputed on every write.
* Division by zero returns `0` with `isEmpty: true` so the UI shows an empty state instead of "0%".
* Values are clamped to [0, 100] unless the metric sets `allowOverTarget`.
* Time-based progress (elapsed / total duration) is returned **beside** real progress as "expected by today". It is never mixed into it.

The current progress is cached on `trackers.progressCache` for fast dashboard lists. A daily point is upserted into `progressSnapshots` for the "progress over time" charts. Both are derived and can be rebuilt by `scripts/recompute-progress.ts`.

### 2.3 Habits and streaks

A schedule rule (`daily`, `weekdays [1..7]`, `times_per_week n`, `every_n_days n` anchored to the start date) plus check-ins keyed by `(habitId, userId, date)`. A per-period amount ("30 minutes a day") is the habit's `target {metricKey, value, period: day|week}`. Metric `targetValue` is only for cumulative totals.

`shared/src/schedule` provides `isScheduled(rule, date)`, `occurrences(rule, from, to)` and `streaks(rule, checkIns, today)`:
* An unscheduled day never breaks a streak (spec §3.2).
* **Today** counts as pending, not missed, until the day is over in the user's timezone.
* Check-in status `done` counts. `skipped` (an intentional rest) neither counts nor breaks the streak, in keeping with "consistency without guilt". A scheduled past date with no check-in is `missed` and breaks the streak.
* For `times_per_week`, streaks are measured in weeks (target met in each consecutive week, using the user's `weekStartsOn`).
* **Schedule changes take effect from the change date** (the editor's today; review after 5b). The habit keeps schedule versions (`scheduleHistory`, each with `effectiveFrom`), and every day is judged by the version in force then, for streaks, the grid, check-in validation (a late check-in on a day that was due is accepted), period progress and the 30-day rolling rate. An every-N-days version counts from its own `effectiveFrom`; a weekly version's first and last weeks need only the days it covers. Streaks continue across a change within the same unit (e.g. daily → Mon/Wed/Fri) and restart when switching between day-based and weekly schedules. A change before the habit starts, or changing back the same day, leaves a single version. Implementation: `scheduleSegments` + one ordered list of periods (`shared/src/schedule/habits.ts`).
* **Next batches** are offered only while planned-through is less than 4 weeks (28 days) after today in the user's timezone (`nextBatchState`, `PLAN_AHEAD_LIMIT_DAYS`); the tracker detail returns `nextBatch {status, opensOn}` and the server refuses early requests (422).

### 2.4 Dates and time (D3)

* **Instants** (createdAt, completedAt, recordedAt, session expiry) are BSON `Date` in UTC and serialised as ISO-8601 with `Z`.
* **Calendar dates** (task `dueDate`, milestone `dueDate`, tracker `startDate`/`targetDate`, check-in/entry `date`, snapshot `date`) are `string` `YYYY-MM-DD`, validated by a shared `CalendarDate` Zod schema. They sort and compare lexicographically, which keeps indexes and range queries simple. A calendar date has no timezone and never shifts when a user travels.
* **"Today"** = `todayIn(user.timezone)`, computed on the **server** for authoritative operations (due-today lists, streaks, "completed this week"). The client uses the same helper for display.
* `task.completedOn` (calendar date in the completer's timezone) is stored alongside `completedAt` (instant). Daily and weekly analytics group by `completedOn`, so they don't depend on the viewer's timezone.
* Users pick an IANA timezone at signup (defaulted from the browser) and can change it in settings. Shared trackers keep plain calendar dates, and each viewer's "today" uses their own timezone.
* Date maths uses `Intl.DateTimeFormat` with `timeZone` plus small hand-written calendar helpers in `shared/src/dates`, tested across DST transitions. A date library is only added if those helpers get out of hand.

### 2.5 Deployment topology (D5)

The browser only ever talks to the frontend origin. In **dev**, Vite proxies `/api` to `localhost:5000`. In **prod** (decided, Q1 = Option B): a **single Render web service**. Express serves `client/dist` (static files with long-cache hashed assets, plus an SPA fallback to `index.html` for non-`/api` GETs) and `/api`, giving one origin, one deploy and no proxy timeout. Unknown `/api/*` paths return a JSON 404 and never fall through to the SPA. Render free instances cold-start, which is acceptable for solo development; a paid instance or a keep-warm ping comes before real users. (The rejected Option A, Vercel with a rewrite to Render, would add a proxy timeout on AI calls.)

The session cookie is therefore first-party: `__Host-tm_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`. CORS is effectively unused in production; a strict allowlist (`CLIENT_URL`) remains for development tools. `app.set('trust proxy', 1)` lets rate limiting see real client IPs.

### 2.6 Errors and responses

A uniform envelope (see API.md §1). Services throw typed `AppError(code, status, message, details?)`. The error middleware maps Zod errors, Mongoose cast errors and AI errors to the envelope, logs the stack with a `requestId`, and **never** returns stack traces to clients.

---

## 3. Domain workflows

### 3.1 Task lifecycle

`not_started → in_progress → completed | skipped | blocked`. Any state can return to `not_started` or `in_progress` (reopen). Every transition goes through `taskService.setStatus`, which:
1. checks the actor's role is `editor` or higher on the tracker;
2. sets or clears `completedAt` / `completedOn` / `completedBy`;
3. writes an ActivityLog event (`task.completed`, `task.reopened`, …), which is the durable completion history;
4. recomputes progress, then updates `progressCache` and today's snapshot.

Steps 2–4 run in one transaction.

Deleting a task is a **soft delete** (`deletedAt`). It drops out of eligibility, but its history stays in the activity log and in past snapshots.

### 3.2 Plan changes are recorded

Any structural change from AI (batch applied, modification applied) stores the applied `aiProposals` document (operations, before/after values) and logs `plan.changed` with a summary. Manual edits log normal activity events. This meets "retain a clear record of what changed" (§18).

### 3.3 Optimistic concurrency

`trackers.planVersion` increments on every structural change. AI proposals record the `planVersion` they were based on, plus the `updatedAt` of each entity they touch. On apply, if any touched entity changed since, the server returns `409 PROPOSAL_STALE` and the client offers to regenerate. Ordinary edits are last-write-wins at field level, which is acceptable at this scale.

---

## 4. Frontend architecture (FIRST TASK item 4)

### 4.1 Principles
* **Server state belongs to TanStack Query.** No duplicate client stores. The auth state is the `['me']` query, and a 401 from any request clears it and redirects to `/login`.
* **Pages compose, components render, hooks fetch, utils compute.** Business rules (progress, streaks, schedule) come from `@trackmate/shared` or from the server, never from inline component code.
* **One API client** (`services/api/client.ts`) on `fetch` with `credentials: 'same-origin'`, JSON, a custom `X-Requested-With` header, envelope unwrapping and a typed `ApiError`. One module per resource returns typed data parsed with the shared response schemas in dev builds.
* Mutations use targeted invalidation (`['tracker', id]`, `['tasks', trackerId]`, `['today']`). Optimistic updates are used only for task complete/reopen and check-ins, which get the fast feedback that daily use needs.
* Every control is wired to a real action. Nothing ships as a placeholder (spec §9).

### 4.2 Routes

| Path | Page | Auth |
|---|---|---|
| `/` | Landing | public |
| `/login`, `/register`, `/forgot-password`, `/reset-password` | Auth pages | public-only |
| `/invite/:token` | Invitation preview/accept | public → login → accept |
| `/app` | Overview: welcome, PromptComposer, Today, summary, recent trackers | protected |
| `/app/new` | Generation flow (prompt → clarify → outline → tasks → preview) | protected |
| `/app/new/:proposalId` | Resume a draft preview | protected |
| `/app/trackers` | My trackers (search, filter, sort, grid/list) | protected |
| `/app/shared` | Shared with me | protected |
| `/app/trackers/:id` → tabs `overview · tasks · milestones · habits · calendar · notes · analytics · assistant` | Tracker detail. Tabs appear only when that module is enabled | protected |
| `/app/trackers/:id/tasks/:taskId` | Task drawer over the tasks tab | protected |
| `/app/calendar`, `/app/analytics`, `/app/notes`, `/app/activity`, `/app/friends` | Workspace/personal pages | protected |
| `/app/settings/profile`, `/preferences`, `/ai` | Settings | protected |
| `*` | 404 | — |

Pages are code-split with lazy routes. The sidebar groups match spec §9, but a sidebar item only appears once its phase ships ("no dead links").

### 4.3 Prompt-to-tracker UI (the differentiator)

`PromptComposer` (large textarea, example chips, optional "duration / time per day / days" disclosure) → `ClarifyStep` (one or two questions with suggested answers as chips) → `GenerationProgress`. The outline appears first: phases and milestones render as soon as step 2 returns, then the tasks fill in (§5.3). Then `DraftEditor`:
* Inline edits for title, description, dates, sections, milestones, tasks, priorities and durations.
* Changing the start date shifts all dates by the same delta (shared helper).
* "Regenerate this milestone" and "Ask AI to improve" ask for confirmation, then replace the affected part of the draft with the server's regenerated version. A per-operation diff view (`ProposalDiff`) arrives with modification proposals in Phase 7, where completed work makes diffs essential.
* Draft state lives in a `useReducer` over the pure ops in `client/src/utils/draft.ts` (unit-tested), autosaved to the server proposal (debounced) so a refresh doesn't lose work.
* Footer: **Save Tracker** (server re-validates everything) and **Ask AI to Improve**.

### 4.4 Design system
Tailwind v4 with CSS-variable tokens (shadcn convention) for light/dark. Brand name, logo and colours come from `config/brand.ts` and the tokens. The layout uses a collapsible sidebar, which becomes a sheet on mobile. Loading states use skeletons, empty states are meaningful, destructive actions get confirmation dialogs, and toasts use `sonner` from shadcn. Detailed visual design is Phase 6.

---

### 4.5 As built (Phase 6)
* **Routes:** `/` landing, `/login`, `/register`, `/status`, and under `/app`: overview (index), `trackers` (search/filter/sort in the URL, applied by the server; grid/list remembered per browser; `?create=manual` opens the manual dialog), `new` and `new/:id`, `trackers/:id` with tab routes `tasks`, `tasks/:taskId` (drawer), `milestones`, `habits`, `calendar`, `notes`, `activity`, `settings`, plus `calendar`, `notes`, `activity` and `settings/{profile,preferences,security,ai}`. Pages are lazy routes. The sidebar shows only shipped sections (no shared, friends or analytics yet).
* **Shell:** collapsible sidebar (icons only when collapsed, remembered per browser); below `lg` a top bar with a menu button opens the sidebar as a left sheet, which closes on navigation.
* **Design system** (`components/ui`): Button (default/outline/ghost/destructive; sm/lg/icon), Field/Input/Select/Textarea, Card, Badge, Skeleton/LoadingRows, EmptyState, PageHeader, TabNav (route-backed tabs), Segmented, Modal (dialog or side sheet: portal, `aria-modal`, focus moved in, Tab trapped, Escape/backdrop close, focus restored) and FeedbackProvider (`useToast`, `useConfirm`; no `window.confirm` left). Built in-house rather than adding Radix/sonner: the components are small, and jsdom lacks `<dialog>.showModal`. Tokens in `styles/index.css` (light/dark, plus `warning`).
* **Theme:** light / dark / system, applied before render from `localStorage` and synced with `preferences.theme` once signed in (the account wins on load; changes are saved to the account).
* **Generation progress:** intake runs in the page ("Understanding your goal"); the outline and first tasks run on the server (`POST /ai/proposals/:id/generate`), and `/app/new/:id` polls every 1.5 s showing "Building milestones" → "Planning first tasks", with "Still working, Google's AI is busy." once the run has taken 20 s. The user can leave; Drafts (overview and new-plan page) lists in-progress plans with their state and opens the right step.
* **Feedback:** toasts after saves, completions and deletions; confirm dialogs for deletes, archive and sign out everywhere; skeletons while loading; empty states with a next step.

## 5. Gemini integration (FIRST TASK item 5)

### 5.1 Provider adapter

```ts
interface AiProvider {
  generateStructured<T>(req: {
    task: AiTaskType;               // 'intake' | 'outline' | 'task_batch' | 'revise' | 'modify' | 'assist'
    system: string;                 // versioned prompt template
    input: string;                  // assembled, delimited context
    schema: z.ZodType<T>;           // Zod → JSON Schema for responseJsonSchema
    model: string;                  // per task, from env
    maxOutputTokens: number;
    timeoutMs: number;
  }): Promise<{ data: T; usage: TokenUsage; latencyMs: number; attempts: number }>;
}
```

* `GeminiProvider` (`server/src/services/gemini/geminiProvider.ts`) wraps `@google/genai` 3.x `models.generateContent` with `responseMimeType: 'application/json'`, `responseJsonSchema` (from the Zod schema), `systemInstruction`, `maxOutputTokens`, temperature 1.0 (Gemini 3 default), `thinkingConfig.thinkingLevel: LOW`, and an abort signal plus `httpOptions.timeout`. Verified in the Phase 2 spike ([AI_SPIKE.md](AI_SPIKE.md)).
* `FakeProvider` returns recorded fixtures (from the spike) keyed by task. It is used by unit, API and E2E tests and by `AI_PROVIDER=fake` local runs, so tests never hit the network or quota.
* Models are configurable per task: `GEMINI_MODEL` (outline, batches; `gemini-3.5-flash-lite` during development, a Flash model to be benchmarked before real users) and `GEMINI_MODEL_LIGHT` (intake; currently `gemini-3.5-flash-lite`). Pricing is never hardcoded (§14).
* **The Gemini response schema is shape-only** (`toGeminiSchema`): types, properties, required, enums, nullable `anyOf`, items and descriptions. Patterns, length limits, numeric bounds and `maxItems` are stripped, because they made Gemini reject the outline schema with 400 "too many states for serving" (Phase 2). Zod and the semantic validators enforce all of them locally, followed by the one repair attempt.

### 5.2 Validation pipeline (every structured call)

1. **Schema-constrained generation** (Gemini structured output).
2. **Zod parse** (strict: unknown keys stripped, lengths capped).
3. **Semantic validation** (pure functions in `shared` and `server/services/gemini/validate`): unique temp IDs, every milestone/section/dependency reference resolves, no dependency cycles, offsets within the plan duration, milestone order consistent with offsets, task counts within limits, daily estimated minutes ≤ 1.5× the stated capacity, priorities and statuses valid.
4. **Normalisation**: trim strings, dedupe, convert relative offsets → calendar dates (§5.4), clamp minutes.
5. If 2–3 fail: **one controlled repair attempt** that sends the validation errors back to the model ("fix only these problems"). If that also fails, return `502 AI_INVALID_OUTPUT` with a friendly message. **At most 2 model responses per step** (initial + repair). Transient provider errors have their own retry budget (§5.8). Nothing is saved.

### 5.3 Prompt-to-tracker flow (D1)

Each step is one short request, so every call stays well inside the proxy and timeout limits, and the UI can show progress.

| Step | Endpoint | Model | Output |
|---|---|---|---|
| 1 Intake | `POST /api/ai/intake` | light | `needs_clarification` (≤2 questions, each with suggested answers) **or** `ready` + normalised **brief** (goal, category, level, minutesPerDay, studyDays, durationWeeks, startDate, focus topics, constraints). Creates an `aiProposals` draft. |
| 2 Outline | `POST /api/ai/proposals/:id/outline` | default | Tracker meta, modules, metrics, habits, **all sections and milestones** (each with `endWeek`, completion criteria and a short `plannedTopics` list), progress model, recommendations. |
| 3 First batch | `POST /api/ai/proposals/:id/tasks` | default | Tasks for the first 2–4 weeks (14–28 days, capped ~40 tasks), each linked to a milestone temp ID. |
| Preview/edit | `PATCH /api/ai/proposals/:id` | — | User edits are autosaved and re-validated. |
| Improve / regenerate | `POST /api/ai/proposals/:id/outline` with `{instruction}` (whole plan), `POST /api/ai/proposals/:id/milestones/:ref/regenerate` (one milestone's tasks) | default | The user's request is passed as delimited data (`<user_change_request>`). Regeneration uses the *edited* draft (`draftToOutline`), not the original outline. Safe because nothing is saved yet. |
| Save | `POST /api/trackers/from-proposal` | — | Full re-validation, then a transaction creates the tracker, owner membership, sections, milestones, tasks, habits and metrics with **server-generated ObjectIds**. Temp IDs are mapped and dependencies rewritten. |

Batch window: 2 weeks by default for daily plans and 4 weeks when there are ≤3 study days a week (`AI_TASK_BATCH_WEEKS_MIN/MAX`). `trackers.planning.generatedThrough` records the last date covered.

**Next batches:** when fewer than 7 days of generated tasks remain, the tracker shows "Plan the next 2 weeks". `POST /api/trackers/:id/ai/task-batch` sends the outline for the upcoming milestones, completion stats (done/skipped/overdue counts per milestone, average actual vs estimated minutes) and any titles of unfinished tasks. Gemini returns new tasks as a `task_batch` proposal, the user previews it (and can edit or deselect tasks) and approves it, and it is applied in a transaction. Later batches can therefore adapt to real pace, which a single up-front generation can't.

*As built (Phase 5b):* the "AI plan" panel is always available to editors while weeks remain unplanned (not only in the last 7 days), with a choice of 1–4 weeks. The server sends the tracker's current milestones (as `m1…mN` aliases mapped back to ids), the window, and a numbers-only `<progress_so_far>` summary: tasks due, completed, skipped and still open, the actual/estimated time ratio, and a "keep it lighter" hint when more than 3 are open. Unfinished task titles are not sent yet. The batch is stored as an `aiProposals` document (kind `task_batch`, 7-day TTL), shown until applied or discarded, so the user can leave and come back. Apply uses the same atomic claim as save-from-proposal plus a `planVersion` staleness check (milestone and section edits bump it). The UI shows "Still working, Google's AI is busy." after 20 s.

Habit and metric-only trackers (Tests C, E, F) skip step 3: the outline already contains everything.

### 5.4 Gemini never does calendar maths

The model outputs **relative positions**: `dayOffset` (0-based day in the plan) or `weekIndex` + `dayOfWeek`. The server maps these onto real calendar dates using the start date and the user's study days, skipping non-study days. This removes a whole class of hallucinated or invalid dates, and means "change the start date" is a pure shift.

### 5.5 Context-aware calls on existing trackers (Phase 7)

`contextBuilder` assembles a **minimal, token-budgeted** view, and only from records the actor can read:
* tracker meta (title, goal, dates, category, progress numbers from the engine);
* the relevant slice: for a task explanation, that task, its milestone and its dependencies; for rescheduling, the unfinished tasks in the window; for a weekly review, the computed weekly stats;
* entities referenced by **short aliases** (`T1`, `M3`), mapped to ObjectIds server-side. The model can only reference what it was shown, and never sees database IDs;
* **never**: email, passwords, tokens, other members' details, or notes unless the user explicitly includes them (a per-request toggle).

### 5.6 Modification proposals (spec §5.3 safety flow)

Gemini returns a list of typed operations:
`update_task {ref, changes:{dueDate?, title?, description?, priority?, estimatedMinutes?, milestoneRef?}}`, `create_task {...}`, `update_milestone {...}`, `create_milestone {...}`, `propose_remove_task {ref, reason}`.

The server validator **rejects** any operation that:
* touches a `completed` task's status or completion fields, or edits completed tasks at all unless the user explicitly asked to (re-dating completed work is refused);
* deletes anything. `propose_remove_task` (Q7, approved) is allowed only for `not_started` tasks and is applied as a soft delete **only if the user ticks that item individually**. These operations are never pre-ticked, and a "select all" control skips them;
* references an unknown alias, introduces a dependency cycle or puts a date outside the tracker range;
* modifies notes (they are never part of the operation vocabulary).

The UI shows a per-operation diff (old → new) with checkboxes. Apply runs the accepted subset in one transaction with the staleness check (§3.3), then logs `plan.changed`. The first step of that transaction atomically claims the proposal and removes its `expiresAt`, so the TTL index can never delete an applied (or in-flight) proposal (DATABASE §2.14).

### 5.7 Read-only assists

Explain task, review questions, weekly review and next steps go through `POST /api/trackers/:id/ai/assist` with a `kind`. They return structured text (`title`, `markdown`, optional `items`) and **write nothing**. The user can "Save as note", which goes through the normal Notes API. Weekly review gets server-computed stats as input; Gemini interprets the numbers but never calculates them. The MVP is **single-turn and read-only**, with no stored chat history (Q5, decided).

### 5.7a As built (Phase 7)
* **Context** (`services/ai/contextBuilder.ts`): tracker meta and engine numbers, milestones (`M#`), up to 60 open tasks and 15 recent completed ones marked `LOCKED` (`T#`), a focus task or milestone, app-computed weekly stats for the weekly review, and notes only with `includeNotes`. Dates are offsets from the user's today ("due +3", "due -2 (overdue)"). Aliases map to ids on the server; any alias left in model text shown to the user is replaced with the item's title (`humanize`).
* **Prompts:** `assist-v1` (light model) and `modify-v1` (main model). User text is wrapped as data (`<user_question>`, `<user_instruction>`, `<notes>`).
* **Validation** (`shared/ai/assist.ts`, `validateModification`): locked work, removals only for not-started tasks, unknown aliases, no-op updates, duplicate targets, dates past the target, new-milestone refs. Errors get one repair, then 502.
* **Apply** (`services/ai/modifyService.ts`): one transaction with the claim, plan-version and per-entity `updatedAt` staleness checks, a re-check of locked work, and the date range; new milestones are created first so tasks can join them.
* **UI:** an "AI assistant" tab (ask for help: every member; "Change the plan": editors) and "Explain this task" / "Review questions" in the task drawer. The review shows each change as **Current | Proposed** side by side (stacked on phones); removals are never pre-selected and "Select all" skips them; a task in a new milestone selects that milestone.
* **Offline:** `AI_PROVIDER=fake` answers assists and modifications deterministically from the context (the e2e server and local dev use it).

### 5.7b Analytics as built (Phase 8)
* **Server-computed** (`services/analytics/analyticsService.ts`, helpers in `shared/analytics/series.ts`): progress from daily `progressSnapshots` carried forward between writes and `null` before the first; expected progress from the engine's `expectedProgress`; activity by `completedOn` (tasks), check-in date (done only) and entry date; time as task `actualMinutes` and minutes logged via duration metrics, kept as separate series; metric points in display units (running totals for `sum`); habit heatmap = the viewer's check-ins judged by the schedule in force.
* **Charts** (`client/components/charts/Charts.tsx`, no dependency): line, stacked column, habit heatmap, stat tiles. One y-axis; 2px lines; ≤24px columns with 4px rounded tops and 2px gaps; hairline grid; legend for 2+ series; hover and arrow-key tooltip; a table view on every chart; empty states that say what would fill them. Series colours `--chart-1..3` in fixed order, validated with the dataviz checker for colour-vision separation in light and dark (light orange/aqua sit below 3:1 on white: relief = legend + table view).
* Weekly bars for 90 days and all time; daily otherwise. The range is in the URL.

### 5.7c Sharing as built (Phase 9)
* **Roles** come only from `trackerMembers` (owner/editor/viewer) through `requireTrackerRole`; the role-matrix test exercises every route family as stranger, viewer, editor and owner (`server/test/api/roleMatrix.test.ts`).
* **Invitations:** single-use links (token shown once, hash stored, preview works signed out; login/sign-up return to the link) or by username (an inbox under "Shared with me", accept or decline). Owners revoke; 7-day expiry.
* **Members:** owners change roles, remove members and transfer ownership; others leave. Every change is audited in the tracker activity.
* **Habit progress on shared trackers:** each participant (owner and editors) is judged by their own check-ins, today and week start; habit cards show progress by member; the tracker headline pools participants (done and due check-ins added up), so a one-person tracker is unchanged.

### 5.7d Performance as built (Phase 10)
Measured against Atlas from development (about 235 ms per database round trip), the cost of a request is its number of *sequential* round trips. Reduced by: one aggregation for session + user on every signed-in request; membership and tracker read together in `requireTrackerRole`; check-ins for many habits and people in one query (`checkInMaps`, replacing a query per habit per person); independent reads run together (`readTogether`, which runs them one after another inside a transaction, where a session can't run operations concurrently). Results (sequential round trips → time from development): today 10 → 5 (2.4 s → 1.2 s), tracker detail 12 → 6 (2.9 → 1.5 s), tracker analytics 14 → 7 (3.4 → 1.7 s), task list 5 → 3. In production the API must run in the same region as the Atlas cluster, where a round trip is a millisecond or two. All hot queries use indexes (checked with `explain`). The client splits framework code into long-cached chunks (`react` 98 kB gzip, `data` 35 kB, `vendor` 17 kB); the app's own entry chunk is 9 kB gzip, and pages load lazily.

### 5.8 Reliability and cost

* **Retry policy** (decided after Phase 2, when 31–37% of free-tier calls got 503s; `server/src/services/gemini/pipeline.ts`):
  * **Transient** errors (503/504/other 5xx, timeouts, network errors, and **per-minute** 429s) get **up to 2 retries** with exponential backoff plus ±25% jitter: ~1 s, then ~3 s. If Google suggests a wait ("retry in Ns"), the delay is at least that long. 503s return no tokens, so retries cost only time.
  * **Never retried:** **daily-quota** 429s (they won't clear within a request; `429 AI_QUOTA_EXCEEDED`), other 4xx (bad request, schema rejected, auth), and blocked prompts.
  * This budget is **separate from the single repair** of invalid output. A step therefore makes at most 2 model *responses* and at most 2 transient retries.
  * **Step deadline:** `AI_TIMEOUT_MS` (default 45 s) is the wall-clock budget for the whole step, retries included. Each call's timeout is the time remaining. If a retry plus a minimum 3 s call would not fit, the step stops with `AiBusyError` → `503 AI_UNAVAILABLE` "The AI is busy right now. Please try again in a moment."
  * **Logging:** each retry logs a warning (`task`, `model`, `retry`, `delayMs`, `errorKind`, `status`), and each step logs a summary (`outcome`, `retries`, `repairs`, `responses`, `elapsedMs`). `aiUsage` records the same counts from Phase 4.
  * Error mapping for the API: `server/src/services/gemini/errors.ts`.
* Per-user quotas (counted from `aiUsage`, rolling 24 h): generation sessions, batches, modifications, assists, all configurable through env. Plus a burst rate limit per user.
* Every call writes `aiUsage` (type, model, tokens from `usageMetadata`, latency, attempts, outcome, error code). Cost is estimated only if a pricing table is configured, never hardcoded.
* Prompt templates are versioned files (`services/gemini/prompts/*.ts`), and `aiUsage.promptVersion` records which one was used.
* **Graceful degradation:** all non-AI features work when Gemini is down. AI endpoints return `503 AI_UNAVAILABLE` and the UI offers "Create manually" from the category preset (spec §1.8, §20.18).

### 5.9 Prompt-injection posture

User text goes inside clearly delimited blocks and is described to the model as data. The model has **no tools** and no database access. Its output can only be one of our schemas, and every value is validated, authorised (the aliases only cover records the actor may see) and approved by the user before it is written. The worst a successful injection can do is produce a bad proposal that the user then rejects.

---

## 6. Security plan (FIRST TASK item 6)

| Area | Measure |
|---|---|
| Mail | `MAIL_TRANSPORT=console` prints mail in development. **Production refuses `console`** (it would log reset links); until a provider is chosen (B1) production runs `disabled`, and "Forgot password" answers 503 saying it isn't set up. |
| Tokens in URLs | Reset tokens travel in a `#fragment` (never sent to a server). Request logs mask any 32+ character path segment (invitation links) and drop `Referer`; `Referrer-Policy: no-referrer`. (Phase 10 review) |
| Client IP | `trust proxy` comes from `TRUST_PROXY` (1 in production behind Render, 0 otherwise), so `X-Forwarded-For` can't be forged to dodge rate limits when nothing sits in front. (Phase 10 review) |
| Crashes | `unhandledRejection` / `uncaughtException` are logged as fatal and the process exits for the host to restart. The client shows a route error page (never a stack); a chunk that fails after a release offers a reload. |
| Passwords | argon2id (library defaults ≥ OWASP minimums). Minimum length 10, maximum 128. Checked against a small common-password list. No composition rules. |
| Sessions | Opaque 256-bit random token in cookie `__Host-tm_session` (`HttpOnly; Secure; SameSite=Lax; Path=/`). Only its **SHA-256 hash** is stored in `sessions`. 30-day rolling expiry with a TTL index. Logout deletes the session; "log out everywhere" and password reset delete them all. No tokens in localStorage. |
| CSRF | SameSite=Lax **plus** an origin check on every non-GET (`Origin`/`Referer` must equal the app origin), plus a required `X-Requested-With` header and a JSON-only body parser. |
| Authorization | `requireAuth` on all `/api` except public auth and health. `requireTrackerRole('viewer'|'editor'|'owner')` resolves the tracker from the route (directly, or via the task/milestone/note's `trackerId`) and checks `trackerMembers`. Every query is then scoped by `trackerId`. Inaccessible trackers return **404**, not 403, so their existence doesn't leak. Role matrix in DATABASE.md §4. Frontend button-hiding is cosmetic only. |
| Input | **All request input goes through `validated({ body, query, params }, handler)`** (`server/src/utils/request.ts`). Every route declares strict Zod schemas for all three, and undeclared parts default to a strict empty object, so unknown query keys like `?email[$ne]=x` or body fields like `{"$set":…}` get 400. Route registration throws if a schema isn't strict, so building the app proves it. Handlers only see parsed values. An ESLint rule plus a source-scan test forbid raw `req.body/query/params` anywhere else. Express uses the `simple` query parser, so no nested objects. Malformed ObjectIds return 404. All Mongo filters are built server-side from those validated primitives, so `$`-operator injection can't reach a query. Mongoose `strictQuery` is on. Global `sanitizeFilter` is **off**: it rewrote our own server-built operators (`$gt`, `$in`) into literals and broke session lookup (Phase 3). `express-mongo-sanitize` is also not used (it conflicts with Express 5's read-only `req.query`). Body limit 100 kB. Lists capped (`limit ≤ 100`, tasks ≤ 500). |
| Output / XSS | React escaping. Markdown rendered without raw HTML. Resource URLs restricted to `http(s):`, rendered with `rel="noopener noreferrer"`. `helmet` CSP (`default-src 'self'`, no inline scripts). |
| Rate limits | Login: 10 per 15 min per IP+email. Register: 5/h per IP. Forgot password: 5/h per IP+email; reset: 5/h per IP. Change password: 10 per 15 min per account. Invitation answers: 30 per 15 min per IP. AI: per-user burst + daily quotas. Global per-IP backstop. |
| Enumeration | Login and forgot-password return the same generic responses and timing regardless of whether the account exists. |
| Secrets | Env only, validated at boot (the server refuses to start if any are missing). `.env` git-ignored, `.env.example` committed. Gemini key backend-only. Logs redact secrets. |
| Audit | ActivityLog (`audit: true`) for membership, role, invitation, ownership and session-revocation events. |
| AI | §5.2, §5.6, §5.9. Minimal context (§5.5). Usage limits. |
| Transport | HTTPS only in prod (host-terminated). HSTS through helmet. |
| Errors | No stack traces in responses. `requestId` returned for support. |

---

## 7. Roadmap (FIRST TASK item 7)

The phase-by-phase roadmap with exit criteria is in [PROJECT_STATUS.md](../PROJECT_STATUS.md#roadmap). In short: Foundation → Gemini spike → vertical slice (auth, one tracker, tasks, progress) → AI generation → engine breadth (habits, metrics, notes, batches) → full UI → advanced AI → analytics → sharing → hardening → deployment.

---

## 8. Technical risks (FIRST TASK item 8)

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | LLM date arithmetic is unreliable | wrong or invalid schedules | Model outputs relative offsets; server computes dates (§5.4) |
| R2 | Long plans truncate or time out (180 daily tasks in one response) | invalid JSON, slow UX, proxy timeouts | D1 batching, a separate outline call, output caps, `maxOutputTokens`, per-step requests |
| R3 | Structured output still violates semantic rules | broken trackers | Zod + semantic validation, one repair, never save invalid data; spike measures failure rates |
| R4 | Gemini JSON-schema subset differs from Zod | drift, unsupported schema | Single source (Zod → JSON Schema); AI schemas kept flat; spike validates each schema |
| R5 | Progress misleading with partial task generation | users distrust numbers | `milestones` progress model for AI plans (§2.2) |
| R6 | Timezone/DST and "today" bugs | wrong streaks and due-today lists | Calendar-date strings, server-side `todayIn(tz)`, DST test matrix |
| R7 | Streak edge cases | users feel cheated | Pure, exhaustively tested schedule module; unscheduled days and today never break streaks |
| R8 | Transactions need a replica set | dev failures, or atomicity bugs if skipped | Atlas (replica set) or a local single-node replica set; `mongodb-memory-server` replset in tests (DEVELOPMENT.md) |
| R9 | AI overwrites or deletes completed work | data loss, broken trust | Operation vocabulary without deletes; validator refuses completed-task edits; per-op approval; staleness check |
| R10 | Prompt injection via user text | bad proposals | No tools, schema-only output, alias-scoped references, user approval (§5.9) |
| R11 | Quota, cost or rate-limit exhaustion (free tier is small) | AI features fail | Per-user quotas, light model for intake, usage tracking, graceful 503/429 UX |
| R12 | Gemini **free tier** terms allow Google to use prompts to improve its products | privacy of friends' data | Free tier for solo development only; **paid key before any real users** (Q6, decided); disclosed in AI settings; minimal context |
| R13 | Cold starts on Render free | slow first request after idle | Single service (no proxy timeout); short per-step AI calls; a paid instance or keep-warm ping before real users |
| R20 | TTL index deletes a proposal mid-apply or after apply | lost change record, half-applied change | `expiresAt` exists only on unapplied proposals; apply atomically claims the proposal and unsets `expiresAt` as its first step; a safety margin before expiry (DATABASE §2.14) |
| R14 | In-memory rate limiter on multiple instances | limits bypassed | Single instance for now; documented swap to a Mongo-backed store |
| R15 | Email delivery (reset/verify) needs a provider | password reset blocked | Console transport in dev; provider decision before Phase 10 (Q4); verification non-blocking |
| R16 | Scope creep (social, analytics) before the core works | nothing ships | D4 build order; each phase has exit criteria; PROJECT_STATUS gates |
| R17 | Draft editor complexity (large client state) | bugs, lost edits | Pure tested reducer ops, server autosave, re-validation on save |
| R18 | Mongo floats for money | rounding errors | Currency metrics stored as integer minor units |
| R19 | Metric definition changes orphan data | broken history | Metric keys immutable; metrics archived, never deleted, while entries reference them |
