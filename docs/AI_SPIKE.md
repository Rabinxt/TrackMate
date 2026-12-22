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

---

# Prompt v2 (2026-12-22, after Phase 2 review)

Changes: `outline-v2` and `intake-v2` (task batch unchanged). Development model: `gemini-3.5-flash-lite` for every step.

| # | Rule | Prompt change | Semantic check (error → one repair) |
|---|---|---|---|
| 1 | No "daily study" habit when daily tasks cover it | Explicit rule for plans with `needsDailyTasks` | `REDUNDANT_STUDY_HABIT`: plan with daily tasks + habit on the same cadence named like a study/practice/dev session |
| 2 | Milestone count scales with duration | `plan_facts` states the exact range: ⌈weeks/2⌉ to weeks (about one every 1-2 weeks) | `MILESTONES_TOO_SPARSE` below the range (milestone-progress plans); warnings `MILESTONE_GAP` (> 3 weeks) and `MILESTONES_TOO_DENSE` |
| 2b | An explicit cadence wins | New brief field `milestoneCadence` (`weekly` / `every_2_weeks` / `monthly` / `unspecified`); "weekly" yields an exact count | Range follows the cadence (weekly = weeks-1 to weeks) |
| 3 | Per-day/per-period targets ≠ totals | New `habit.target {metricKey, value, period: day/week}`; metric `targetValue` = stated cumulative totals only | `PER_PERIOD_AS_TOTAL` (total ≤ one week of the habit target, or ≤ 7 × minutes/day); `HABIT_TARGET_MISSING` (stated daily amount on a habit tracker without a per-day target); `HABIT_TARGET_METRIC` |

Rule 2b was added during this pass. The first v2 run cut A from 26 weekly milestones to 13, because the brief never recorded that the user had asked for weekly milestones.

Tests: 13 new unit tests (shared) and a **regression test on the real v1 outputs**. The checks flag exactly the known v1 problems (A/B/D redundant habit; B and D too sparse; C per-day stored as a total, with no per-day target) and nothing on E or F.

## Results: A, C, D × 3 runs, plus a top-up of D × 2

| Run | A Learning | C Habit | D Exam |
|---|---|---|---|
| 1 | ✅ 26 weekly milestones, 0 habits, 14 daily tasks · 31 s | ✅ daily habit, target 30 min/**day**, no metric total · 15 s | ❌ outline: 7 milestones (caught: `MILESTONES_TOO_SPARSE`), repair blocked by a 503 |
| 2 | ❌ outline: 503 × 2 | ❌ intake: 503 × 2 | ✅ 9 milestones, 0 habits, 14 tasks · 16 s |
| 3 | ✅ 26 milestones, 0 habits, 14 tasks · 22 s | ✅ target 30 min/day · 14 s | outline ✅ 9 milestones · tasks ❌ 503 × 2 |
| top-up 1 / 2 | | | outline ✅ 10 / ✅ 9 milestones · tasks ❌ 503 × 2 both times |

* **Validation failure rate: 1/22 model responses (4.5%)**: one D outline with 7 milestones, correctly rejected.
* **Provider error rate: 13/35 calls (37%)**, all 503 "high demand". **Every failed step was a provider failure**; none was a validation failure that survived its repair.
* Latency (successful calls): intake avg 4.5 s, outline avg 10.4 s (max 15.1), tasks avg 8.7 s. Outline input grew from ~830 to ~1,210 tokens because the v2 prompt is longer.

| Fix | v1 | v2 (valid outputs) |
|---|---|---|
| 1. Redundant study habit | 3/3 plan outlines (A, B, D) | **0/6** (A × 2, D × 4) |
| 2. Milestones, D (17 weeks) | 3 | **9, 9, 10, 9** (a 7 was rejected) |
| 2b. A weekly milestones | 26 | **26, 26** |
| 3. C "30 minutes a day" | metric total = 30 | **habit.target 30/day, no total** (2/2) |

## Findings for review

1. **Provider capacity is now the main failure source** (31-37% 503s on Flash-Lite today). With the current 2-call budget shared between one transient retry and one repair, about 10-14% of steps fail outright, so a 3-step generation fails about 1 time in 3. **Recommendation:** give transient retries (503/504/timeout) their own budget of up to 2, with exponential backoff. 503s return no tokens and cost nothing. Keep the single repair. This changes ARCHITECTURE §5.8 ("≤ 2 calls"), so it needs your OK.
2. **Habit trackers still sometimes get a plan module**: C produced 13 and 10 milestones alongside the habit. This is harmless (progress uses the habit model), but the milestone range in `plan_facts` probably encourages it. Possible fix: give the range only when `needsDailyTasks` is true.
3. D's v2 fixture has only the intake step: every D task-batch call in the last 5 attempts got 503s. D's task batch passed in run 2, so this is load, not the prompt.

---

# Prompt v3 + Phase 4 (2026-12-22)

Changes: `outline-v3` gives the milestone range only to plans with daily tasks (or an explicit cadence) and tells habit/logging trackers to skip the plan module. Two new semantic checks:
* `MILESTONES_ON_HABIT_TRACKER`: habit-progress trackers may not have milestones unless the user asked for checkpoints.
* `LOW_COVERAGE`: a task batch that leaves more than half the study days empty is an error, so it gets repaired. Added after a live A run returned 6 tasks for 14 days.

**Spike on Flash-Lite (A–F × 2, plus a D top-up × 3):** validation failures **0/31 responses**, 0 repairs, all §21 expectations met in every successful run. Provider 503/timeout rate **35%**; both D failures in the main run were outline 503s and recovered in the top-up. Fixtures: `server/test/fixtures/ai/gemini-3.5-flash-lite/v3/`.

| Scenario | Outline (v3) |
|---|---|
| A | learning · 26 weekly milestones · 14 daily tasks |
| B | project · 13–14 milestones (was 6 in v1) · 14 tasks with dependencies |
| C | habit · **no plan module, no milestones** (was 3–13) · daily habit, target 30/day |
| D | exam · 9 milestones · 14 tasks |
| E | finance · `metric_target` AUD 5,000 · no milestones |
| F | daily log habit · hours / features / bugs / text plan |

**Exit check: all six prompts through the UI with live Gemini, saved to the Atlas dev DB** (fresh browser context, account `phase3.tester`):

| Prompt | Result | Time to preview | UI "Try again" needed |
|---|---|---|---|
| A | 26 milestones, 6 tasks → after `LOW_COVERAGE`: **14 tasks** (re-run) | 149 s (4 × busy) → 41 s | 4 → 0 |
| B | 14 milestones, 14 tasks | 38 s | 0 |
| C | habit, 30 min/day, no milestones | 13 s | 0 |
| D | 9 milestones, 14 tasks | 23 s | 0 |
| E | AUD 5,000 target (stored as 500000 minor units) | 18 s | 0 |
| F | log habit + 4 metrics | 12 s | 0 |
