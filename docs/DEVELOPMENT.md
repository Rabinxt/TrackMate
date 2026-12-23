# TrackMate AI — Development Guide

Status: **Phase 1 (foundation) implemented.** Commands marked ✅ were run and verified on 2026-12-22 (Windows 11, Node 22.17.1, npm 11.1).

---

## 1. Prerequisites

* Node.js **≥ 22.12** (verified on 22.17.1; Node 24 LTS recommended, see §8), npm 10+
* Git (the repo was initialised in Phase 1, branch `main`, no commits yet)
* MongoDB **replica set** (transactions require one). The server refuses to start on a standalone server.
  * **Development: MongoDB Atlas free cluster** (decided). Put its `mongodb+srv://` URI in `server/.env`.
  * Offline / before Atlas is set up: `npm run db:memory` ✅ starts an in-memory single-node replica set on port 27018 and prints its URI. Data is lost when it stops. Stop it with **Ctrl+C** (a hard kill can leave an orphan `mongod-x64-win32-*.exe` running).
  * A plain local MongoDB service (standalone) will **not** work unless it is configured as a replica set.
* A Gemini API key from Google AI Studio is only needed for real AI calls (from Phase 2). `AI_PROVIDER=fake` (the default) needs none. Use the free tier for solo development only, and a paid key before real users.

Development happens on Windows, so all scripts must be cross-platform: no bash-only syntax in `package.json`, and paths built with `node:path`.

### Quick start
```sh
npm install                       # ✅
cp server/.env.example server/.env  # then set MONGODB_URI (Atlas)
npm run dev                       # ✅ API on :5000, client on http://localhost:5173 (proxies /api)
```
Open http://localhost:5173. The System status card should show API, Database (replica set) and AI provider all green.

## 2. Environment variables

`.env` lives in `server/` (git-ignored). `server/.env.example` is committed. The server loads `.env` only outside production (`process.loadEnvFile`; Render supplies real env vars), validates everything at boot with Zod (`server/src/config/env.ts`), and exits with a clear message that never echoes secret values. Empty values (`KEY=`) count as unset. Implemented in Phase 1: everything below except `AI_TASK_BATCH_*`, `AI_QUOTA_*` and `AI_PRICING_JSON`, which arrive with the features that use them. `SERVE_CLIENT` (default `true` in production) makes Express serve `client/dist`.

| Variable | Example / default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | |
| `PORT` | `5000` | |
| `APP_ORIGIN` | `http://localhost:5173` | the browser-facing origin; used for the Origin check and links in emails (replaces the spec's `CLIENT_URL`, which is kept as an alias) |
| `MONGODB_URI` | — | must point at a replica set |
| `SESSION_TTL_DAYS` | `30` | replaces the spec's `JWT_SECRET` (opaque sessions; see PROJECT_STATUS Q2) |
| `AI_PROVIDER` | `gemini` \| `fake` | `fake` replays fixtures |
| `GEMINI_API_KEY` | — | required when `AI_PROVIDER=gemini` |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` (dev) | outline, batches, modify, assist. Configurable; Flash to be benchmarked before real users (AI_SPIKE.md) |
| `GEMINI_MODEL_LIGHT` | `gemini-3.5-flash-lite` | intake |
| `AI_TIMEOUT_MS` | `45000` | wall-clock budget per AI step, including transient retries (ARCHITECTURE §5.8) |
| `AI_TASK_BATCH_WEEKS_MIN` / `_MAX` | `2` / `4` | D1 |
| `AI_QUOTA_GENERATIONS` / `AI_QUOTA_REQUESTS` | `10` / `60` | per user per rolling 24 h: outline generations (new plans and "improve") / all AI calls. Failed calls with no response don't count |
| `AI_FIXTURES_DIR` | unset | `AI_PROVIDER=fake` replays recorded Gemini outputs; defaults to `server/test/fixtures/ai/gemini-3.5-flash-lite/<current prompt set>` |
| `AI_PRICING_JSON` | unset | optional; enables cost estimates |
| `MAIL_TRANSPORT` | `console` | `console` prints emails (password-reset links) to the terminal: development only, production refuses it. `smtp` sends through any provider's SMTP relay (`SMTP_HOST`, `SMTP_PORT` 587, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, all required with smtp). `disabled` turns password reset off with a clear message |
| `TRUST_PROXY` | 1 in production, else 0 | Proxy hops in front of the API (Render: 1). With 0, `X-Forwarded-For` is ignored for rate limits |
| `LOG_LEVEL` | `info` | |

The client has no secrets. Its only env is `VITE_APP_NAME` (branding), and the API base is always the relative `/api`.

## 3. Scripts (root `package.json`, npm workspaces)

| Command | Does | |
|---|---|---|
| `npm install` | installs all workspaces | ✅ |
| `npm run dev` | server via `tsx watch` + client via Vite (proxy `/api` → `:5000`), using `concurrently` | ✅ |
| `npm run build` | `shared` (tsc → `dist`) → `server` (tsc → `dist`) → `client` (typecheck + `vite build`) | ✅ |
| `npm start` | runs the built server; with `NODE_ENV=production` it also serves `client/dist` (single service, Q1) | ✅ |
| `npm test` | Vitest in each workspace. Server API tests use an in-memory replica set and a pinned clock (`server/test/helpers/api.ts`). Set `TEST_LOG=error` to see server logs from failing API tests | ✅ |
| `npm run typecheck` / `lint` / `format` / `format:check` | `tsc --noEmit` per workspace, ESLint, Prettier | ✅ |
| `npm run db:memory` | in-memory replica set for offline dev | ✅ |
| `E2E_BASE_URL=https://… npm run test:e2e` | The same §20 flow against a running app (production smoke test); tests that need the local e2e server's control port are skipped | ✅ |
| `npm run test:e2e` | Playwright: the PROJECT_PLAN §20 acceptance flow (register → log in → prompt → preview → edit → save → reopen → complete a task → progress → note → analytics → log out and in → another user gets 404), the app with the AI down (simulated outage), and password reset by email, on **desktop and a Pixel 7 phone viewport**. Fails on page errors and unexpected console errors. Same self-contained server as below; its test-only control port (:4174, loopback) switches the outage and exposes sent mail | ✅ |
| `npm run test:a11y` | Playwright + axe (WCAG 2.1 A/AA): builds the client, starts `npm run e2e:server -w @trackmate/server` (built client + API on :4173, in-memory replica set, recorded AI fixtures, seeded data) and checks the main pages (including members, Shared with me, the invite page and the password pages, also with errors), dialogs, the task drawer, a toast and the mobile menu in light and dark themes. Fails on serious/critical violations. One-time setup: `npx playwright install chromium --only-shell` | ✅ |
| `npm run test:e2e` | full acceptance flow in Playwright (same e2e server) | later |
| `npm run ai:spike -- [--model id] [--runs n] [--only A,C] [--thinking low] [--timeout ms] [--retry-delay ms] [--report-only]` | runs the six §21 prompts (+ a control) against real Gemini; writes `server/test/fixtures/ai/<model>/` fixtures, `spike-results.json` and `spike-report.md`. Uses real quota (free tier: 20 requests/day per Flash model) | ✅ |
| `npm run db:recompute-progress` | rebuilds `progressCache` and snapshots | Phase 3+ |

**How `@trackmate/shared` resolves.** Its `package.json` export has a custom `source` condition that points at `src/index.ts`. Vite, Vitest and `tsx --conditions=source` use the TypeScript source directly, so dev needs no shared build step. TypeScript uses `customConditions: ["source"]` for typechecking. The production server build (`tsconfig.build.json`) clears that condition and resolves `shared/dist`, which `npm run build` builds first.

## 4. Conventions

* **TypeScript strict**, `noUncheckedIndexedAccess`. No `any` (use `unknown` and narrow). ESLint `no-explicit-any` set to error.
* **Validation at the edges:** every route wraps its handler in `validated({ body, query, params }, …)` with **strict** schemas (shared ones from `@trackmate/shared`). Never read `req.body`, `req.query` or `req.params` directly: lint fails, and `test/api/inputValidation.test.ts` fails. Every AI response goes through the ARCHITECTURE §5.2 pipeline.
* **Dates:** use `CalendarDate` strings for days and `Date` for instants. Never use `new Date('YYYY-MM-DD')` for calendar logic (it parses as UTC midnight); use the `shared/dates` helpers. "Today" always comes from `todayIn(actor.timezone)`.
* **Authorization:** every tracker-scoped route uses `requireTrackerRole(...)`, and every service query includes `trackerId`. A PR that adds a route without an authorization test is incomplete.
* **Business logic:** in `shared` (pure) or server services. React components call hooks; hooks call `services/api`.
* **Errors:** throw `AppError`. Never swallow; log with context. User-facing messages are friendly and generic.
* **Naming:** files `camelCase.ts`, React components `PascalCase.tsx`, Mongo collections plural camelCase, API JSON camelCase.
* **Dependencies:** each new one needs a one-line justification in the PR / PROJECT_STATUS change log.
* **Mock data:** the D4 build order means real APIs exist before the full UI, so mocks should rarely be needed. If they are, they live under `client/src/dev/` and are excluded from production builds.

## 5. Testing strategy

| Layer | Tool | What |
|---|---|---|
| Pure domain (`shared`) | Vitest | progress engine (every rule in spec §7), schedule/streaks (unscheduled days, today pending, DST, week boundaries, every rule type), calendar helpers, offset→date mapping, plan semantic validator |
| Server services + API | Vitest + Supertest + `mongodb-memory-server` **replica set** | auth flows, session expiry/revocation, CSRF/origin rejection, **authorization matrix (each role × each route family, including the non-member → 404 case)**, transactions roll back on failure, AI pipeline with `FakeProvider` (valid, invalid → repair, invalid twice → 502, timeout → 503, quota → 429) |
| AI fixtures | Vitest | recorded Gemini outputs from the spike must pass the validators. Hand-made malformed fixtures must fail with the expected errors |
| Client | Vitest + React Testing Library | draft reducer ops, forms, key components (TaskRow status control, CheckInButton, ProposalDiff) |
| Accessibility | Playwright + `@axe-core/playwright` (`e2e/a11y.spec.ts`) | every main page, open dialogs, drawer, toast and mobile menu, light and dark: no serious/critical axe violations |
| End to end | Playwright (fake AI) | spec §20 acceptance flow: register → generate → preview edit → save → complete task → progress → note → logout/login → second user denied |
| Live AI (manual / on demand) | `npm run ai:spike` | quality, latency, token use on the six §21 prompts. Never in CI |

Coverage target: `shared/progress` and `shared/schedule` ≥ 95% branches.

## 6. Phase workflow (every phase)

1. Read `PROJECT_STATUS.md` and the docs relevant to the phase. Inspect the current code.
2. Implement the phase scope only.
3. `npm run typecheck && npm run lint && npm test` (plus `test:e2e` once it exists).
4. Run the app and walk the real user flow for the phase in a browser.
5. Fix what breaks. Never mark something done because code was generated.
6. Update the docs (ARCHITECTURE/DATABASE/API/DEVELOPMENT) if anything diverged from the design.
7. Update `PROJECT_STATUS.md`: phase status, completed/pending/blocked, decisions, and a change-log entry.
8. Report back: implemented, files, DB changes, API changes, tests run (with results), known issues, remaining work, next phase. Then **stop for review** before starting the next phase.

### Definition of done (feature)
* Works through the real UI against the real API and DB.
* Has tests for its rules and its authorization.
* Has loading, empty and error states.
* No dead controls, no stack traces in responses, no `console.log` debugging left.
* Docs and PROJECT_STATUS are updated.

## 7. Git

* Initialised in Phase 1 (`main`), with a `.gitignore` covering `node_modules`, `dist`, `.env*` except `.env.example`, coverage, Playwright artifacts and `*.tsbuildinfo`. **No commit has been made yet**; the first commit waits for your go-ahead.
* One branch per phase (`phase-1-foundation`, …), merged after review.
* Never commit `.env` or keys. A pre-commit check (`git diff --cached` grep for `AIza`/`mongodb+srv://`) may be added in Phase 1.

## 8. Toolchain versions and known notes

Installed 2026-12-22 (latest at the time unless noted). Exact versions are in `package-lock.json`.

| Package | Version | Note |
|---|---|---|
| TypeScript | **6.0.x** (not 7.x) | typescript-eslint 8.x supports TS `<6.1` only |
| React Router | **7.18.x** (not 8.x) | v8 requires Node ≥ 22.22 |
| jsdom | **29.x** (not 30+) | v30+ requires Node ≥ 22.22 |
| Express 5.3, Mongoose 9.13, Zod 4.6, helmet 9, pino 10 / pino-http 11 | latest | |
| Vite 8.4, Vitest 5.1, Tailwind 4.3, React 19.3, TanStack Query 5, ESLint 10 | latest | |

* **Upgrading to Node 24 LTS** would let React Router 8 and jsdom 30+ be used, and would silence one `EBADENGINE` warning (`hookified`/`hashery`, deep inside ESLint's cache; harmless because lint runs without `--cache`).
* `npm run dev` uses `concurrently`, which spawns `cmd.exe`, so `C:\Windows\System32` must be on PATH (it is on a normal Windows PATH).
* The client bundle is ~148 kB gzipped (React, React Router, TanStack Query, Zod). Route-level code splitting comes with the real pages (Phase 6).
