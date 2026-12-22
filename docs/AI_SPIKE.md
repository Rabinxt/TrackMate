# Phase 2 — Gemini spike results

Date: 2026-12-22. Prompts: the six PROJECT_PLAN §21 prompts verbatim, plus one under-specified control prompt.
Raw data: `server/test/fixtures/ai/<model>/spike-results.json` and `spike-report.md`. Rerun: `npm run ai:spike -- --model <id>` (see DEVELOPMENT §3).

## Summary

* The pipeline works end to end against real Gemini: intake → outline → first task batch, with every response checked by Zod and the semantic validators.
* **Flash-Lite (`gemini-3.5-flash-lite`) run: 16/16 steps valid, 0% validation failures, no repairs needed, and every §21 "Expected" bullet met.** The control prompt correctly asked two questions (time per day, duration).
* **Flash could not be measured today.** On the free tier:
  * `gemini-3.8-flash` (the first choice) was **overloaded**: 503 "high demand" and 504 "deadline exceeded" on every outline call, and 20–38 s even for trivial requests.
  * `gemini-3.6-flash` was faster when available, but its free-tier limit is **20 requests/day per model**, which probes and earlier attempts used up. Every outline call then got 429 "requests per day".
* Two design changes came out of the spike (below): the Gemini response schema is now **shape-only**, and the retry/timeout settings were confirmed.

## Per-prompt results: `gemini-3.5-flash-lite` (intake and all steps), prompt v1, thinking LOW, temperature 1.0

Latency is per successful model call, excluding the 10 s wait before a retry. Tokens: input / output (thinking tokens were 0 at LOW).

| Prompt | Intake | Outline | First batch | Calls | Validation failures | Provider errors | Total time | Total tokens in / out |
|---|---|---|---|---|---|---|---|---|
| A Learning (cybersecurity) | 2.1 s · 522/200 | 9.8 s · 842/4,254 | 6.9 s · 733/1,998 (14 tasks) | 3 | 0 | 0 | 18.8 s | 2,097 / 6,452 |
| B Project (Unreal game) | 3.6 s · 526/224 | 8.1 s · 864/1,454 | 17.8 s · 644/2,258 (14 tasks) | 3 | 0 | 0 | 29.5 s | 2,034 / 3,936 |
| C Habit (reading) | 4.1 s · 510/182 | 7.0 s · 810/1,005 | n/a (habit) | 2 | 0 | 0 | 11.1 s | 1,320 / 1,187 |
| D Exam (IELTS) | 5.4 s · 518/224 | 5.3 s · 832/975 | 8.8 s · 636/1,980 (14 tasks) | 5 | 0 | 2 × 503, both retried OK | 19.5 s (+2 retry waits) | 1,986 / 3,179 |
| E Finance (AUD 5,000) | 4.8 s · 511/196 | 18.3 s · 818/894 | n/a (metric) | 2 | 0 | 0 | 23.1 s | 1,329 / 1,090 |
| F Custom (game dev log) | 5.4 s · 518/225 | 11.3 s · 836/628 | n/a (log) | 2 | 0 | 0 | 16.7 s | 1,354 / 853 |
| X Control ("I want to learn cybersecurity.") | 3.5 s · 495/317 | — | — | 1 | 0 | 0 | 3.5 s | 495 / 317 |

Totals: 18 calls, **0/16 model responses failed validation (0%)**, 0 repairs, 2/18 calls (11%) got provider 503s and both succeeded on the single retry. Average latency: intake 4.1 s, outline 9.9 s (max 18.3), tasks 11.1 s (max 17.8). End-to-end generation: 11–30 s.
At the price on Google's model page (as reported by the docs fetch, not hardcoded in the app), a full generation costs roughly US$0.005–0.02 on Flash-Lite.

### What was generated (checked against §21 "Expected")

| Prompt | Result |
|---|---|
| A | learning · `milestones` progress · 26 weeks · **26 weekly milestones** in 4 sections · 14 daily 60-min tasks dated 2027-01-04 onward (OSI/TCP-IP → subnetting → ports → Wireshark…) · `study_minutes` metric |
| B | project · 3 phases, 6 milestones · 14 daily 120-min tasks with dependencies and mixed priorities |
| C | habit · `habit` progress · daily habit "Daily Reading" · 13 weeks (90 days) · `reading_minutes` metric |
| D | exam · all four skills, practice tests, revision · 14 daily tasks · 17 weeks |
| E | finance · `metric_target` on `amount_saved` (currency, sum, target 5000) · 44 weeks |
| F | habit progress (category "project") · daily log habit with `development_hours`, `features_completed`, `bugs_fixed`, `tomorrows_plan` (text) |

## Failures seen across all runs (including the Flash attempts)

| Failure | Where | Cause | Handling |
|---|---|---|---|
| 400 "schema produces a constraint that has too many states for serving" | `gemini-3.6-flash` outline (B, C) | Response schema too complex: regex patterns, min/max lengths and bounds, maxItems | **Fixed:** `toGeminiSchema` now sends only the shape; Zod enforces every limit locally (ARCHITECTURE §5.1) |
| 503 "high demand" / 504 "deadline exceeded" | 3.8 Flash (all outlines), 3.6 Flash, 3.5 Flash-Lite (occasional) | Free-tier capacity | Single retry after a delay (as designed); succeeded for Flash-Lite, not for 3.8 Flash |
| 429 "requests per day" (limit 20) | `gemini-3.6-flash` | Free-tier daily quota per model | Not retried (correct); surfaces as `AI_QUOTA_EXCEEDED` |
| Client timeout at 45 s | 3.8 Flash outline | Overloaded model | Timeout honoured; counted as transient |
| Thinking level `MINIMAL` rejected | 3.8 Flash | Not supported by that model | Use `LOW` (0 thinking tokens observed) |

## Content-quality findings (for prompt v2, before Phase 4)

All of these passed validation; they are quality issues, not errors.
1. **Redundant study habit.** A, B and D each added a "Daily … Study" habit in addition to daily tasks, which would double-count effort. v2: no study habit when the plan already schedules daily tasks; time is recorded on task completion.
2. **Sparse milestones.** D (IELTS) had only 3 milestones over 17 weeks, against the 1–4-week rule. v2: stronger wording, and a semantic **warning** when the average gap is over 4 weeks (possibly an error later).
3. **Per-check-in targets modelled as metric targets.** C put "30 minutes" as a target on a *summed* metric. v2: a daily amount belongs on the habit (`habit.target`), and metric targets only for cumulative goals. Add a warning for sum metrics with small targets on habit trackers.
4. **Habit trackers also got a plan module.** C produced 3 sections and 3 milestones besides the habit. Harmless, but v2 should keep pure habits plan-free unless asked.
5. **Invented totals.** A and D set targets such as `study_minutes` 10,920 (26 × 7 × 60). Plausible, but not asked for. v2: targets only when the user states one.
6. **Category drift.** F was labelled "project" instead of "custom". The engine behaves the same, so this is acceptable.

## Decisions taken in this phase

* **Models (decided at review, option 3):** `gemini-3.5-flash-lite` for **every step** during development (`GEMINI_MODEL` and `GEMINI_MODEL_LIGHT`). `GEMINI_MODEL` stays configurable. Flash (3.6 or 3.8) gets benchmarked against Flash-Lite on a paid key, with 3+ runs each, before real users. No `-latest` aliases, because they change silently.
* **Response schema = shape only** (types, enums, required, nullable `anyOf`, descriptions). Limits live in Zod and the semantic validator.
* **Thinking `LOW`, temperature 1.0** (Gemini 3 default). `MEDIUM` made a trivial call take 25 s on 3.8 Flash.
* **Retry policy confirmed:** one retry only for 429-rate/5xx/timeouts, never for daily quota, and at most 2 calls per step.

## Open items

* **Flash measurement is blocked by the free-tier quota (20 requests/day per Flash model).** Options: (a) rerun one pass after the daily reset, about 10–14 Flash calls, with no room for repeated runs; (b) a paid key, so the spike can do 3+ runs per model (a few US cents); (c) make Flash-Lite the default model for all steps during development, given today's results, and revisit Flash before real users.
* Prompt v2 (findings above) plus a second measurement run, best done once (a) or (b) is settled.
