# Gemini spike report

```json
{
  "date": "2026-12-22T10:17:45.804Z",
  "models": {
    "main": "gemini-3.5-flash-lite",
    "light": "gemini-3.5-flash-lite"
  },
  "thinking": "low",
  "temperature": 1,
  "retryPolicy": "default (2 transient retries ~1s/~3s, 1 repair, step deadline = timeoutMs)",
  "timeoutMs": 45000,
  "runs": 2,
  "startDate": "2027-01-04",
  "promptSet": "v3",
  "promptVersions": {
    "intake": "intake-v2",
    "outline": "outline-v3",
    "task_batch": "task-batch-v1"
  }
}
```

| Prompt | Run | Step | Result | Calls | Calls by outcome | Latency (s) | Input tok | Output tok | Thinking tok | Errors seen |
|---|---|---|---|---|---|---|---|---|---|---|
| A | 1 | intake | valid | 2 | error:unavailable → valid | 1.4 | 584 | 201 | 0 | - |
| A | 1 | outline | valid | 2 | error:unavailable → valid | 8.1 | 1252 | 3554 | 0 | - |
| A | 1 | tasks | valid | 2 | error:unavailable → valid | 4.7 | 694 | 2094 | 0 | - |
| B | 1 | intake | valid | 1 | valid | 1.5 | 588 | 249 | 0 | - |
| B | 1 | outline | valid | 1 | valid | 5.3 | 1265 | 2169 | 0 | - |
| B | 1 | tasks | valid | 2 | error:unavailable → valid | 4.7 | 633 | 2072 | 0 | - |
| C | 1 | intake | valid | 1 | valid | 1.3 | 572 | 201 | 0 | - |
| C | 1 | outline | valid | 1 | valid | 1.8 | 1246 | 425 | 0 | - |
| D | 1 | intake | valid | 1 | valid | 1.5 | 580 | 242 | 0 | - |
| D | 1 | outline | **busy:retries_exhausted (last error: unavailable)** | 3 | error:unavailable → error:unavailable → error:unavailable | 0.0 | 0 | 0 | 0 | - |
| E | 1 | intake | valid | 1 | valid | 1.4 | 573 | 234 | 0 | - |
| E | 1 | outline | valid | 1 | valid | 2.3 | 1247 | 322 | 0 | - |
| F | 1 | intake | valid | 1 | valid | 1.3 | 580 | 224 | 0 | - |
| F | 1 | outline | valid | 2 | error:unavailable → valid | 2.3 | 1251 | 652 | 0 | - |
| A | 2 | intake | valid | 1 | valid | 2.4 | 584 | 231 | 0 | - |
| A | 2 | outline | valid | 3 | error:unavailable → error:unavailable → valid | 8.6 | 1258 | 3587 | 0 | - |
| A | 2 | tasks | valid | 2 | error:unavailable → valid | 4.9 | 712 | 1923 | 0 | - |
| B | 2 | intake | valid | 1 | valid | 1.6 | 588 | 250 | 0 | - |
| B | 2 | outline | valid | 1 | valid | 10.9 | 1266 | 1919 | 0 | - |
| B | 2 | tasks | valid | 1 | valid | 4.8 | 626 | 2046 | 0 | - |
| C | 2 | intake | valid | 1 | valid | 2.0 | 572 | 193 | 0 | - |
| C | 2 | outline | valid | 1 | valid | 2.0 | 1236 | 451 | 0 | - |
| D | 2 | intake | valid | 1 | valid | 3.6 | 580 | 230 | 0 | - |
| D | 2 | outline | **busy:deadline (last error: timeout)** | 2 | error:unavailable → error:timeout | 0.0 | 0 | 0 | 0 | - |
| E | 2 | intake | valid | 1 | valid | 1.4 | 573 | 208 | 0 | - |
| E | 2 | outline | valid | 1 | valid | 2.0 | 1222 | 420 | 0 | - |
| F | 2 | intake | valid | 1 | valid | 1.6 | 580 | 133 | 0 | - |
| F | 2 | outline | valid | 2 | error:unavailable → valid | 2.2 | 1261 | 640 | 0 | - |

## Totals

- Steps: 28; succeeded: 26; failed: 2
- **Validation failure rate** (model responses rejected by Zod/semantic checks): 0% (0/26)
- Steps that needed a repair call: 0/28
- **Provider error rate** (calls that got no response): 35% (14/40: unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, timeout, unavailable)
- intake: avg latency 1.8 s (max 3.6 s), avg tokens in/out/thinking 580/216/0
- outline: avg latency 4.6 s (max 10.9 s), avg tokens in/out/thinking 1250/1414/0
- tasks: avg latency 4.8 s (max 4.9 s), avg tokens in/out/thinking 666/2034/0

## Expectations (§21 "Expected" bullets)

- **A Learning (cybersecurity)** (run 1): ok; all met
- **B Project (Unreal open-world game)** (run 1): ok; all met
- **C Habit (reading)** (run 1): ok; all met
- **D Exam (IELTS)** (run 1): failed:outline; missed: category exam; all four skills; practice tests; revision milestones; daily activities
- **E Finance (save AUD 5,000)** (run 1): ok; all met
- **F Custom (game dev log)** (run 1): ok; all met
- **A Learning (cybersecurity)** (run 2): ok; all met
- **B Project (Unreal open-world game)** (run 2): ok; all met
- **C Habit (reading)** (run 2): ok; all met
- **D Exam (IELTS)** (run 2): failed:outline; missed: category exam; all four skills; practice tests; revision milestones; daily activities
- **E Finance (save AUD 5,000)** (run 2): ok; all met
- **F Custom (game dev log)** (run 2): ok; all met

## Warnings


## Summaries

### A run 1
```json
{
 "category": "learning",
 "modules": {
  "plan": true,
  "habits": false,
  "metrics": true
 },
 "progressModel": "milestones",
 "durationWeeks": 26,
 "minutesPerDay": 60,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 4,
 "milestones": 26,
 "habits": [],
 "metrics": [
  "study_minutes:duration_minutes/sum"
 ],
 "tasks": 14,
 "sampleTasks": [
  {
   "date": "2027-01-04",
   "title": "Study the CIA Triad",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-05",
   "title": "Explore the Threat Landscape",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-06",
   "title": "Understand Security Controls",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-07",
   "title": "Master Basic Cybersecurity Terminology",
   "minutes": 60,
   "milestone": "m1"
  }
 ]
}
```
### B run 1
```json
{
 "category": "project",
 "modules": {
  "plan": true,
  "habits": false,
  "metrics": true
 },
 "progressModel": "milestones",
 "durationWeeks": 26,
 "minutesPerDay": 120,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 3,
 "milestones": 13,
 "habits": [],
 "metrics": [
  "duration_minutes:duration_minutes/sum"
 ],
 "tasks": 14,
 "sampleTasks": [
  {
   "date": "2027-01-04",
   "title": "Install Unreal Engine",
   "minutes": 120,
   "milestone": "m1"
  },
  {
   "date": "2027-01-05",
   "title": "Explore Editor Layout",
   "minutes": 120,
   "milestone": "m1"
  },
  {
   "date": "2027-01-06",
   "title": "Configure Project Settings",
   "minutes": 120,
   "milestone": "m1"
  },
  {
   "date": "2027-01-07",
   "title": "Design Folder Structure",
   "minutes": 120,
   "milestone": "m1"
  }
 ]
}
```
### C run 1
```json
{
 "category": "habit",
 "modules": {
  "plan": false,
  "habits": true,
  "metrics": true
 },
 "progressModel": "habit",
 "durationWeeks": 13,
 "minutesPerDay": 30,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 0,
 "milestones": 0,
 "habits": [
  "Daily Reading (daily)"
 ],
 "metrics": [
  "reading_minutes:duration_minutes/sum"
 ],
 "tasks": 0
}
```
### D run 1
```json
{}
```
### E run 1
```json
{
 "category": "finance",
 "modules": {
  "plan": false,
  "habits": false,
  "metrics": true
 },
 "progressModel": "metric_target",
 "durationWeeks": 44,
 "minutesPerDay": null,
 "studyDays": [],
 "sections": 0,
 "milestones": 0,
 "habits": [],
 "metrics": [
  "amount_saved:currency/sum target 5000"
 ],
 "tasks": 0
}
```
### F run 1
```json
{
 "category": "project",
 "modules": {
  "plan": false,
  "habits": true,
  "metrics": true
 },
 "progressModel": "habit",
 "durationWeeks": null,
 "minutesPerDay": null,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 0,
 "milestones": 0,
 "habits": [
  "Daily Game Dev Log (daily)"
 ],
 "metrics": [
  "dev_hours:duration_minutes/sum",
  "features_completed:count/sum",
  "bugs_fixed:count/sum",
  "tomorrow_plan:text/none"
 ],
 "tasks": 0
}
```
### A run 2
```json
{
 "category": "learning",
 "modules": {
  "plan": true,
  "habits": false,
  "metrics": true
 },
 "progressModel": "milestones",
 "durationWeeks": 26,
 "minutesPerDay": 60,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 5,
 "milestones": 26,
 "habits": [],
 "metrics": [
  "study_minutes:duration_minutes/sum"
 ],
 "tasks": 14,
 "sampleTasks": [
  {
   "date": "2027-01-04",
   "title": "Study computer hardware basics",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-05",
   "title": "Explore operating system basics",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-06",
   "title": "Understand file systems",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-07",
   "title": "Introduction to command line",
   "minutes": 60,
   "milestone": "m1"
  }
 ]
}
```
### B run 2
```json
{
 "category": "project",
 "modules": {
  "plan": true,
  "habits": false,
  "metrics": true
 },
 "progressModel": "milestones",
 "durationWeeks": 26,
 "minutesPerDay": 120,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 3,
 "milestones": 13,
 "habits": [],
 "metrics": [
  "development_minutes:duration_minutes/sum"
 ],
 "tasks": 14,
 "sampleTasks": [
  {
   "date": "2027-01-04",
   "title": "Install Unreal Engine",
   "minutes": 120,
   "milestone": "m1"
  },
  {
   "date": "2027-01-05",
   "title": "Explore Editor Interface",
   "minutes": 120,
   "milestone": "m1"
  },
  {
   "date": "2027-01-06",
   "title": "Configure Basic Project Settings",
   "minutes": 120,
   "milestone": "m1"
  },
  {
   "date": "2027-01-07",
   "title": "Asset Management Basics",
   "minutes": 120,
   "milestone": "m1"
  }
 ]
}
```
### C run 2
```json
{
 "category": "habit",
 "modules": {
  "plan": false,
  "habits": true,
  "metrics": true
 },
 "progressModel": "habit",
 "durationWeeks": 13,
 "minutesPerDay": 30,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 0,
 "milestones": 0,
 "habits": [
  "Daily Reading (daily)"
 ],
 "metrics": [
  "reading_minutes:duration_minutes/sum"
 ],
 "tasks": 0
}
```
### D run 2
```json
{}
```
### E run 2
```json
{
 "category": "finance",
 "modules": {
  "plan": false,
  "habits": true,
  "metrics": true
 },
 "progressModel": "metric_target",
 "durationWeeks": 44,
 "minutesPerDay": null,
 "studyDays": [],
 "sections": 0,
 "milestones": 0,
 "habits": [
  "Log Contribution (times_per_week)"
 ],
 "metrics": [
  "amount_saved:currency/sum target 5000"
 ],
 "tasks": 0
}
```
### F run 2
```json
{
 "category": "project",
 "modules": {
  "plan": false,
  "habits": true,
  "metrics": true
 },
 "progressModel": "habit",
 "durationWeeks": null,
 "minutesPerDay": null,
 "studyDays": [
  1,
  2,
  3,
  4,
  5,
  6,
  7
 ],
 "sections": 0,
 "milestones": 0,
 "habits": [
  "Daily Game Dev Log (daily)"
 ],
 "metrics": [
  "dev_hours:number/sum",
  "features_completed:count/sum",
  "bugs_fixed:count/sum",
  "tomorrow_plan:text/none"
 ],
 "tasks": 0
}
```
