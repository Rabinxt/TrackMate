# Gemini spike report

```json
{
  "date": "2026-12-22T07:17:05.387Z",
  "models": {
    "main": "gemini-3.6-flash",
    "light": "gemini-3.5-flash-lite"
  },
  "thinking": "low",
  "temperature": 1,
  "retryDelayMs": 20000,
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

| Prompt | Run | Step    | Result                                                                                                                                                                                                                                                | Calls | Calls by outcome                      | Latency (s) | Input tok | Output tok | Thinking tok | Errors seen |
| ------ | --- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------- | ----------- | --------- | ---------- | ------------ | ----------- |
| A      | 1   | intake  | valid                                                                                                                                                                                                                                                 | 1     | valid                                 | 1.8         | 522       | 215        | 0            | -           |
| A      | 1   | outline | _*provider:quota {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: <url> To monitor your current usage, head to: <url> \n* Quota exceeded f_* | 1     | error:quota                           | 0.0         | 0         | 0          | 0            | -           |
| B      | 1   | intake  | **provider:unavailable {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}**                                                  | 2     | error:unavailable → error:unavailable | 0.0         | 0         | 0          | 0            | -           |
| C      | 1   | intake  | valid                                                                                                                                                                                                                                                 | 1     | valid                                 | 8.2         | 510       | 189        | 0            | -           |
| C      | 1   | outline | _*provider:quota {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: <url> To monitor your current usage, head to: <url> \n* Quota exceeded f_* | 1     | error:quota                           | 0.0         | 0         | 0          | 0            | -           |
| D      | 1   | intake  | valid                                                                                                                                                                                                                                                 | 1     | valid                                 | 3.3         | 518       | 205        | 0            | -           |
| D      | 1   | outline | _*provider:quota {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: <url> To monitor your current usage, head to: <url> \n* Quota exceeded f_* | 1     | error:quota                           | 0.0         | 0         | 0          | 0            | -           |
| E      | 1   | intake  | valid                                                                                                                                                                                                                                                 | 1     | valid                                 | 6.2         | 511       | 111        | 0            | -           |
| E      | 1   | outline | _*provider:quota {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: <url> To monitor your current usage, head to: <url> \n* Quota exceeded f_* | 1     | error:quota                           | 0.0         | 0         | 0          | 0            | -           |
| F      | 1   | intake  | valid                                                                                                                                                                                                                                                 | 1     | valid                                 | 14.4        | 518       | 123        | 0            | -           |
| F      | 1   | outline | _*provider:quota {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: <url> To monitor your current usage, head to: <url> \n* Quota exceeded f_* | 1     | error:quota                           | 0.0         | 0         | 0          | 0            | -           |

## Totals

- Steps: 11; succeeded: 5; failed: 6
- **Validation failure rate** (model responses rejected by Zod/semantic checks): 0% (0/5)
- Steps that needed a repair call: 0/11
- **Provider error rate** (calls that got no response): 58% (7/12: quota, unavailable, unavailable, quota, quota, quota, quota)
- intake: avg latency 6.8 s (max 14.4 s), avg tokens in/out/thinking 516/169/0

## Expectations (§21 "Expected" bullets)

- **A Learning (cybersecurity)** (run 1): failed:outline; missed: category learning; plan module; weekly milestones (~26), got undefined; daily tasks across the window; practical exercises
- **B Project (Unreal open-world game)** (run 1): failed:intake; all met
- **C Habit (reading)** (run 1): failed:outline; missed: category habit; habit progress model; daily habit schedule; 90 days ≈ 13 weeks, got undefined
- **D Exam (IELTS)** (run 1): failed:outline; missed: category exam; all four skills; practice tests; revision milestones; daily activities
- **E Finance (save AUD 5,000)** (run 1): failed:outline; missed: category finance; metric_target progress; target 5000, got undefined; currency metric summed (contributions); 10 months ≈ 43-44 weeks, got undefined
- **F Custom (game dev log)** (run 1): failed:outline; missed: category custom, got undefined; hours metric; features metric; bugs metric; text metric for tomorrow plan; daily records

## Warnings

## Summaries

### A run 1

```json
{}
```

### B run 1

```json
{}
```

### C run 1

```json
{}
```

### D run 1

```json
{}
```

### E run 1

```json
{}
```

### F run 1

```json
{}
```
