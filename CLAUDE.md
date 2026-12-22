# CLAUDE.md — TrackMate AI

Read [PROJECT_STATUS.md](PROJECT_STATUS.md) first: it holds the current phase, the roadmap, open questions, decisions and the change log.

Docs: [PROJECT_PLAN.md](PROJECT_PLAN.md) (product spec) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/AI_SPIKE.md](docs/AI_SPIKE.md) · [docs/DATABASE.md](docs/DATABASE.md) · [docs/API.md](docs/API.md) · [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)

## Standing rules
1. **Never edit PROJECT_PLAN.md.** Where the spec says to update it, update PROJECT_STATUS.md (roadmap, completed/pending/blocked, decisions, change log) instead.
2. Decisions D1–D5 in PROJECT_STATUS override the spec where they differ.
3. Work **one phase at a time**. At the end of a phase: run the tests, run the real flow, update the docs and PROJECT_STATUS, report back (see DEVELOPMENT §6), then stop for review.
4. Never claim something works without testing it. Report failures with their output.
5. The AI provider inside the app is **Google Gemini via `@google/genai`, backend only**. No Anthropic or OpenAI APIs in the product.
6. Gemini proposes; the app decides. AI output is validated (Zod + semantic checks), previewed and approved by the user before any write. AI never deletes, never edits completed work, never touches notes.
7. Progress, streaks and analytics are computed by the app (`shared/progress`, `shared/schedule`), never by Gemini or React components.
8. Dates: UTC `Date` for instants. `YYYY-MM-DD` strings for due dates, check-ins and tracker dates. "Today" = `todayIn(user.timezone)` on the server.
9. Every tracker-scoped route is authorized server-side (`requireTrackerRole`). Non-members get 404. Add tests for it.
10. Validate every request with the shared Zod schemas. No `any`, no swallowed errors, no stack traces in responses, no secrets in the client or in git.
11. No dead buttons, fake data or placeholder features presented as finished. Don't add dependencies or scope without a stated reason.
12. Development is on Windows: keep scripts cross-platform.
