# Gemini spike report

```json
{
  "date": "2026-12-22T10:19:50.088Z",
  "models": {
    "main": "gemini-3.5-flash-lite",
    "light": "gemini-3.5-flash-lite"
  },
  "thinking": "low",
  "temperature": 1,
  "retryPolicy": "default (2 transient retries ~1s/~3s, 1 repair, step deadline = timeoutMs)",
  "timeoutMs": 45000,
  "runs": 3,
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
| D | 1 | intake | valid | 2 | error:unavailable → valid | 1.4 | 580 | 216 | 0 | - |
| D | 1 | outline | valid | 2 | error:unavailable → valid | 5.1 | 1259 | 1798 | 0 | - |
| D | 1 | tasks | valid | 2 | error:unavailable → valid | 5.2 | 648 | 2188 | 0 | - |
| D | 2 | intake | valid | 1 | valid | 4.0 | 580 | 222 | 0 | - |
| D | 2 | outline | valid | 2 | error:unavailable → valid | 5.7 | 1265 | 1996 | 0 | - |
| D | 2 | tasks | valid | 2 | error:unavailable → valid | 5.3 | 738 | 2142 | 0 | - |
| D | 3 | intake | valid | 1 | valid | 1.5 | 580 | 232 | 0 | - |
| D | 3 | outline | valid | 1 | valid | 5.5 | 1247 | 2172 | 0 | - |
| D | 3 | tasks | valid | 3 | error:unavailable → error:unavailable → valid | 4.2 | 712 | 1970 | 0 | - |

## Totals

- Steps: 9; succeeded: 9; failed: 0
- **Validation failure rate** (model responses rejected by Zod/semantic checks): 0% (0/9)
- Steps that needed a repair call: 0/9
- **Provider error rate** (calls that got no response): 44% (7/16: unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable)
- intake: avg latency 2.3 s (max 4.0 s), avg tokens in/out/thinking 580/223/0
- outline: avg latency 5.4 s (max 5.7 s), avg tokens in/out/thinking 1257/1989/0
- tasks: avg latency 4.9 s (max 5.3 s), avg tokens in/out/thinking 699/2100/0

## Expectations (§21 "Expected" bullets)

- **D Exam (IELTS)** (run 1): ok; all met
- **D Exam (IELTS)** (run 2): ok; all met
- **D Exam (IELTS)** (run 3): ok; all met

## Warnings


## Summaries

### D run 1
```json
{
 "category": "exam",
 "modules": {
  "plan": true,
  "habits": false,
  "metrics": true
 },
 "progressModel": "milestones",
 "durationWeeks": 17,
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
 "sections": 3,
 "milestones": 9,
 "habits": [],
 "metrics": [
  "study_minutes:duration_minutes/sum"
 ],
 "tasks": 14,
 "sampleTasks": [
  {
   "date": "2027-01-04",
   "title": "Study IELTS Listening Overview",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-05",
   "title": "Practice Listening Section 1",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-06",
   "title": "Study IELTS Reading Overview",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-07",
   "title": "Practice Reading Skimming Techniques",
   "minutes": 60,
   "milestone": "m1"
  }
 ]
}
```
### D run 2
```json
{
 "category": "exam",
 "modules": {
  "plan": true,
  "habits": false,
  "metrics": true
 },
 "progressModel": "milestones",
 "durationWeeks": 17,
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
 "sections": 3,
 "milestones": 11,
 "habits": [],
 "metrics": [
  "study_minutes:duration_minutes/sum"
 ],
 "tasks": 14,
 "sampleTasks": [
  {
   "date": "2027-01-04",
   "title": "Review IELTS Test Format",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-05",
   "title": "Take Diagnostic Reading Test",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-06",
   "title": "Take Diagnostic Listening Test",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-07",
   "title": "Review Assessment Criteria",
   "minutes": 60,
   "milestone": "m1"
  }
 ]
}
```
### D run 3
```json
{
 "category": "exam",
 "modules": {
  "plan": true,
  "habits": false,
  "metrics": true
 },
 "progressModel": "milestones",
 "durationWeeks": 17,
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
 "sections": 3,
 "milestones": 13,
 "habits": [],
 "metrics": [
  "study_minutes:duration_minutes/sum"
 ],
 "tasks": 14,
 "sampleTasks": [
  {
   "date": "2027-01-04",
   "title": "Study Reading format overview",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-05",
   "title": "Study Listening format overview",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-06",
   "title": "Study Speaking format overview",
   "minutes": 60,
   "milestone": "m1"
  },
  {
   "date": "2027-01-07",
   "title": "Study Writing format overview",
   "minutes": 60,
   "milestone": "m1"
  }
 ]
}
```
