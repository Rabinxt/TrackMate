# Gemini spike report

```json
{
  "date": "2026-12-22T09:10:08.456Z",
  "models": {
    "main": "gemini-3.5-flash-lite",
    "light": "gemini-3.5-flash-lite"
  },
  "thinking": "low",
  "temperature": 1,
  "retryDelayMs": 10000,
  "timeoutMs": 90000,
  "runs": 2,
  "startDate": "2027-01-04",
  "promptSet": "v2",
  "promptVersions": {
    "intake": "intake-v2",
    "outline": "outline-v2",
    "task_batch": "task-batch-v1"
  }
}
```

| Prompt | Run | Step    | Result                                                                                                                                                                                               | Calls | Calls by outcome                      | Latency (s) | Input tok | Output tok | Thinking tok | Errors seen |
| ------ | --- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------- | ----------- | --------- | ---------- | ------------ | ----------- |
| D      | 1   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 9.8         | 580       | 242        | 0            | -           |
| D      | 1   | outline | valid                                                                                                                                                                                                | 2     | error:unavailable → valid             | 12.8        | 1222      | 1963       | 0            | -           |
| D      | 1   | tasks   | **provider:unavailable {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}** | 2     | error:unavailable → error:unavailable | 0.0         | 0         | 0          | 0            | -           |
| D      | 2   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 1.2         | 580       | 209        | 0            | -           |
| D      | 2   | outline | valid                                                                                                                                                                                                | 1     | valid                                 | 5.3         | 1215      | 1697       | 0            | -           |
| D      | 2   | tasks   | **provider:unavailable {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}** | 2     | error:unavailable → error:unavailable | 0.0         | 0         | 0          | 0            | -           |

## Totals

- Steps: 6; succeeded: 4; failed: 2
- **Validation failure rate** (model responses rejected by Zod/semantic checks): 0% (0/4)
- Steps that needed a repair call: 0/6
- **Provider error rate** (calls that got no response): 56% (5/9: unavailable, unavailable, unavailable, unavailable, unavailable)
- intake: avg latency 5.5 s (max 9.8 s), avg tokens in/out/thinking 580/226/0
- outline: avg latency 9.0 s (max 12.8 s), avg tokens in/out/thinking 1219/1830/0

## Expectations (§21 "Expected" bullets)

- **D Exam (IELTS)** (run 1): failed:tasks; missed: daily activities
- **D Exam (IELTS)** (run 2): failed:tasks; missed: daily activities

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
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 10,
  "habits": [],
  "metrics": ["study_minutes:duration_minutes/sum"],
  "tasks": 0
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
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 9,
  "habits": [],
  "metrics": ["study_minutes:duration_minutes/sum"],
  "tasks": 0
}
```
