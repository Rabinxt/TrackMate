# Gemini spike report

```json
{
  "date": "2026-12-22T09:06:41.515Z",
  "models": {
    "main": "gemini-3.5-flash-lite",
    "light": "gemini-3.5-flash-lite"
  },
  "thinking": "low",
  "temperature": 1,
  "retryDelayMs": 10000,
  "timeoutMs": 90000,
  "runs": 3,
  "startDate": "2027-01-04",
  "promptSet": "v2",
  "promptVersions": {
    "intake": "intake-v2",
    "outline": "outline-v2",
    "task_batch": "task-batch-v1"
  }
}
```

| Prompt | Run | Step    | Result                                                                                                                                                                                               | Calls | Calls by outcome                      | Latency (s) | Input tok | Output tok | Thinking tok | Errors seen                                                                                                         |
| ------ | --- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------- | ----------- | --------- | ---------- | ------------ | ------------------------------------------------------------------------------------------------------------------- |
| A      | 1   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 7.6         | 584       | 243        | 0            | -                                                                                                                   |
| A      | 1   | outline | valid                                                                                                                                                                                                | 1     | valid                                 | 15.1        | 1228      | 3533       | 0            | -                                                                                                                   |
| A      | 1   | tasks   | valid                                                                                                                                                                                                | 1     | valid                                 | 8.5         | 724       | 2145       | 0            | -                                                                                                                   |
| C      | 1   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 5.7         | 572       | 201        | 0            | -                                                                                                                   |
| C      | 1   | outline | valid                                                                                                                                                                                                | 1     | valid                                 | 9.6         | 1203      | 2049       | 0            | -                                                                                                                   |
| D      | 1   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 7.1         | 580       | 210        | 0            | -                                                                                                                   |
| D      | 1   | outline | **provider:unavailable {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}** | 2     | invalid → error:unavailable           | 10.2        | 1216      | 1482       | 0            | #1 MILESTONES_TOO_SPARSE milestones: 7 milestones for 17 weeks; create between 9 and 17 (about one every 1-2 weeks) |
| A      | 2   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 5.2         | 584       | 224        | 0            | -                                                                                                                   |
| A      | 2   | outline | **provider:unavailable {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}** | 2     | error:unavailable → error:unavailable | 0.0         | 0         | 0          | 0            | -                                                                                                                   |
| C      | 2   | intake  | **provider:unavailable {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}** | 2     | error:unavailable → error:unavailable | 0.0         | 0         | 0          | 0            | -                                                                                                                   |
| D      | 2   | intake  | valid                                                                                                                                                                                                | 2     | error:unavailable → valid             | 1.5         | 580       | 138        | 0            | -                                                                                                                   |
| D      | 2   | outline | valid                                                                                                                                                                                                | 1     | valid                                 | 5.9         | 1222      | 1611       | 0            | -                                                                                                                   |
| D      | 2   | tasks   | valid                                                                                                                                                                                                | 1     | valid                                 | 8.6         | 616       | 1293       | 0            | -                                                                                                                   |
| A      | 3   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 1.5         | 584       | 229        | 0            | -                                                                                                                   |
| A      | 3   | outline | valid                                                                                                                                                                                                | 1     | valid                                 | 11.5        | 1214      | 3500       | 0            | -                                                                                                                   |
| A      | 3   | tasks   | valid                                                                                                                                                                                                | 1     | valid                                 | 9.1         | 705       | 1304       | 0            | -                                                                                                                   |
| C      | 3   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 2.4         | 572       | 196        | 0            | -                                                                                                                   |
| C      | 3   | outline | valid                                                                                                                                                                                                | 1     | valid                                 | 11.6        | 1195      | 1776       | 0            | -                                                                                                                   |
| D      | 3   | intake  | valid                                                                                                                                                                                                | 1     | valid                                 | 5.0         | 580       | 176        | 0            | -                                                                                                                   |
| D      | 3   | outline | valid                                                                                                                                                                                                | 1     | valid                                 | 8.8         | 1221      | 1676       | 0            | -                                                                                                                   |
| D      | 3   | tasks   | **provider:unavailable {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}** | 2     | error:unavailable → error:unavailable | 0.0         | 0         | 0          | 0            | -                                                                                                                   |

## Totals

- Steps: 21; succeeded: 17; failed: 4
- **Validation failure rate** (model responses rejected by Zod/semantic checks): 6% (1/18)
- Steps that needed a repair call: 1/21
- **Provider error rate** (calls that got no response): 31% (8/26: unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable, unavailable)
- intake: avg latency 4.5 s (max 7.6 s), avg tokens in/out/thinking 580/202/0
- outline: avg latency 10.4 s (max 15.1 s), avg tokens in/out/thinking 1214/2358/0
- tasks: avg latency 8.7 s (max 9.1 s), avg tokens in/out/thinking 682/1581/0

## Expectations (§21 "Expected" bullets)

- **A Learning (cybersecurity)** (run 1): ok; all met
- **C Habit (reading)** (run 1): ok; all met
- **D Exam (IELTS)** (run 1): failed:outline; missed: category exam; all four skills; practice tests; revision milestones; daily activities
- **A Learning (cybersecurity)** (run 2): failed:outline; missed: category learning; plan module; weekly milestones (~26), got undefined; daily tasks across the window; practical exercises
- **C Habit (reading)** (run 2): failed:intake; all met
- **D Exam (IELTS)** (run 2): ok; all met
- **A Learning (cybersecurity)** (run 3): ok; all met
- **C Habit (reading)** (run 3): ok; all met
- **D Exam (IELTS)** (run 3): failed:tasks; missed: daily activities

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
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 4,
  "milestones": 26,
  "habits": [],
  "metrics": ["study_minutes:duration_minutes/sum"],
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
      "title": "Explore Threat Actors",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-06",
      "title": "Investigate Attack Vectors",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-07",
      "title": "Master Basic Security Terminology",
      "minutes": 60,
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
    "plan": true,
    "habits": true,
    "metrics": true
  },
  "progressModel": "habit",
  "durationWeeks": 13,
  "minutesPerDay": 30,
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 13,
  "habits": ["Daily Reading (daily)"],
  "metrics": ["reading_minutes:duration_minutes/sum"],
  "tasks": 0
}
```

### D run 1

```json
{}
```

### A run 2

```json
{}
```

### C run 2

```json
{}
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
  "sections": 2,
  "milestones": 9,
  "habits": [],
  "metrics": ["study_minutes:duration_minutes/sum"],
  "tasks": 14,
  "sampleTasks": [
    {
      "date": "2027-01-04",
      "title": "Understand the IELTS exam structure",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-05",
      "title": "Explore reading question types",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-06",
      "title": "Practice skimming techniques",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-07",
      "title": "Practice scanning techniques",
      "minutes": 60,
      "milestone": "m1"
    }
  ]
}
```

### A run 3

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
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 4,
  "milestones": 26,
  "habits": [],
  "metrics": ["study_minutes:duration_minutes/sum"],
  "tasks": 14,
  "sampleTasks": [
    {
      "date": "2027-01-04",
      "title": "Learn CIA Triad and Basic Security Roles",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-05",
      "title": "Explore Security Terminology and Threat Landscape",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-06",
      "title": "Review Week 1 Security Concepts",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-07",
      "title": "Introduction to Threat Intelligence Basics",
      "minutes": 60,
      "milestone": "m1"
    }
  ]
}
```

### C run 3

```json
{
  "category": "habit",
  "modules": {
    "plan": true,
    "habits": true,
    "metrics": true
  },
  "progressModel": "habit",
  "durationWeeks": 13,
  "minutesPerDay": 30,
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 10,
  "habits": ["Daily Reading (daily)"],
  "metrics": ["reading_minutes:duration_minutes/sum"],
  "tasks": 0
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
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 9,
  "habits": [],
  "metrics": ["study_minutes:duration_minutes/sum"],
  "tasks": 0
}
```
