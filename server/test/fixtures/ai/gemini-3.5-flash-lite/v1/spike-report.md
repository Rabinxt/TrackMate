# Gemini spike report

```json
{
  "date": "2026-12-22T07:10:08.364Z",
  "models": {
    "main": "gemini-3.5-flash-lite",
    "light": "gemini-3.5-flash-lite"
  },
  "thinking": "low",
  "temperature": 1,
  "retryDelayMs": 10000,
  "timeoutMs": 90000,
  "runs": 1,
  "startDate": "2027-01-04",
  "promptVersions": {
    "intake": "intake-v1",
    "outline": "outline-v1",
    "task_batch": "task-batch-v1"
  }
}
```

| Prompt | Run | Step    | Result | Calls | Calls by outcome          | Latency (s) | Input tok | Output tok | Thinking tok | Errors seen |
| ------ | --- | ------- | ------ | ----- | ------------------------- | ----------- | --------- | ---------- | ------------ | ----------- |
| A      | 1   | intake  | valid  | 1     | valid                     | 2.1         | 522       | 200        | 0            | -           |
| A      | 1   | outline | valid  | 1     | valid                     | 9.8         | 842       | 4254       | 0            | -           |
| A      | 1   | tasks   | valid  | 1     | valid                     | 6.9         | 733       | 1998       | 0            | -           |
| B      | 1   | intake  | valid  | 1     | valid                     | 3.6         | 526       | 224        | 0            | -           |
| B      | 1   | outline | valid  | 1     | valid                     | 8.1         | 864       | 1454       | 0            | -           |
| B      | 1   | tasks   | valid  | 1     | valid                     | 17.8        | 644       | 2258       | 0            | -           |
| C      | 1   | intake  | valid  | 1     | valid                     | 4.1         | 510       | 182        | 0            | -           |
| C      | 1   | outline | valid  | 1     | valid                     | 7.0         | 810       | 1005       | 0            | -           |
| D      | 1   | intake  | valid  | 1     | valid                     | 5.4         | 518       | 224        | 0            | -           |
| D      | 1   | outline | valid  | 2     | error:unavailable → valid | 5.3         | 832       | 975        | 0            | -           |
| D      | 1   | tasks   | valid  | 2     | error:unavailable → valid | 8.8         | 636       | 1980       | 0            | -           |
| E      | 1   | intake  | valid  | 1     | valid                     | 4.8         | 511       | 196        | 0            | -           |
| E      | 1   | outline | valid  | 1     | valid                     | 18.3        | 818       | 894        | 0            | -           |
| F      | 1   | intake  | valid  | 1     | valid                     | 5.4         | 518       | 225        | 0            | -           |
| F      | 1   | outline | valid  | 1     | valid                     | 11.3        | 836       | 628        | 0            | -           |
| X      | 1   | intake  | valid  | 1     | valid                     | 3.5         | 495       | 317        | 0            | -           |

## Totals

- Steps: 16; succeeded: 16; failed: 0
- **Validation failure rate** (model responses rejected by Zod/semantic checks): 0% (0/16)
- Steps that needed a repair call: 0/16
- **Provider error rate** (calls that got no response): 11% (2/18: unavailable, unavailable)
- intake: avg latency 4.1 s (max 5.4 s), avg tokens in/out/thinking 514/224/0
- outline: avg latency 9.9 s (max 18.3 s), avg tokens in/out/thinking 834/1535/0
- tasks: avg latency 11.1 s (max 17.8 s), avg tokens in/out/thinking 671/2079/0

## Expectations (§21 "Expected" bullets)

- **A Learning (cybersecurity)** (run 1): ok; all met
- **B Project (Unreal open-world game)** (run 1): ok; all met
- **C Habit (reading)** (run 1): ok; all met
- **D Exam (IELTS)** (run 1): ok; all met
- **E Finance (save AUD 5,000)** (run 1): ok; all met
- **F Custom (game dev log)** (run 1): ok; all met
- **X Control: under-specified (should clarify)** (run 1): ok; asked: How much time can you spend per day? / What is the overall duration or deadline for your learning?; control

## Warnings

- F/intake: READY_WITHOUT_TIME brief.minutesPerDay: plan needs tasks but time per day is unknown

## Summaries

### A run 1

```json
{
  "category": "learning",
  "modules": {
    "plan": true,
    "habits": true,
    "metrics": true
  },
  "progressModel": "milestones",
  "durationWeeks": 26,
  "minutesPerDay": 60,
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 4,
  "milestones": 26,
  "habits": ["Daily Cybersecurity Study (daily)"],
  "metrics": ["study_minutes:duration_minutes/sum target 10920"],
  "tasks": 14,
  "sampleTasks": [
    {
      "date": "2027-01-04",
      "title": "Study OSI and TCP/IP models",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-05",
      "title": "Practice IP addressing and subnetting",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-06",
      "title": "Learn common ports and protocols",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-07",
      "title": "Introduction to Wireshark",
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
    "habits": true,
    "metrics": true
  },
  "progressModel": "milestones",
  "durationWeeks": 26,
  "minutesPerDay": 120,
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 6,
  "habits": ["Daily Game Dev Session (daily)"],
  "metrics": ["dev_minutes:duration_minutes/sum"],
  "tasks": 14,
  "sampleTasks": [
    {
      "date": "2027-01-04",
      "title": "Explore Unreal Engine Editor Interface",
      "minutes": 120,
      "milestone": "m1"
    },
    {
      "date": "2027-01-05",
      "title": "Learn Blueprint Scripting Basics",
      "minutes": 120,
      "milestone": "m1"
    },
    {
      "date": "2027-01-06",
      "title": "Practice Blueprint Functions and Conditionals",
      "minutes": 120,
      "milestone": "m1"
    },
    {
      "date": "2027-01-07",
      "title": "Understand Asset Management",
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
    "plan": true,
    "habits": true,
    "metrics": true
  },
  "progressModel": "habit",
  "durationWeeks": 13,
  "minutesPerDay": 30,
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 3,
  "habits": ["Daily Reading (daily)"],
  "metrics": ["reading_minutes:duration_minutes/sum target 30"],
  "tasks": 0
}
```

### D run 1

```json
{
  "category": "exam",
  "modules": {
    "plan": true,
    "habits": true,
    "metrics": true
  },
  "progressModel": "milestones",
  "durationWeeks": 17,
  "minutesPerDay": 60,
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 3,
  "milestones": 3,
  "habits": ["Daily IELTS Study (daily)"],
  "metrics": ["study_minutes:duration_minutes/sum target 7140"],
  "tasks": 14,
  "sampleTasks": [
    {
      "date": "2027-01-04",
      "title": "Review reading format",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-05",
      "title": "Practice reading skimming techniques",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-06",
      "title": "Review listening format",
      "minutes": 60,
      "milestone": "m1"
    },
    {
      "date": "2027-01-07",
      "title": "Practice listening section 1",
      "minutes": 60,
      "milestone": "m1"
    }
  ]
}
```

### E run 1

```json
{
  "category": "finance",
  "modules": {
    "plan": true,
    "habits": true,
    "metrics": true
  },
  "progressModel": "metric_target",
  "durationWeeks": 44,
  "minutesPerDay": null,
  "studyDays": [],
  "sections": 2,
  "milestones": 3,
  "habits": ["Weekly Budget Review (times_per_week)"],
  "metrics": ["amount_saved:currency/sum target 5000"],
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
  "studyDays": [1, 2, 3, 4, 5, 6, 7],
  "sections": 0,
  "milestones": 0,
  "habits": ["Daily Game Dev Log (daily)"],
  "metrics": [
    "development_hours:number/sum",
    "features_completed:count/sum",
    "bugs_fixed:count/sum",
    "tomorrows_plan:text/none"
  ],
  "tasks": 0
}
```

### X run 1

```json
{
  "questions": [
    {
      "id": "q1",
      "text": "How much time can you spend per day?",
      "suggestions": ["30 minutes", "1 hour", "2 hours"]
    },
    {
      "id": "q2",
      "text": "What is the overall duration or deadline for your learning?",
      "suggestions": ["1 month", "3 months", "6 months"]
    }
  ]
}
```
