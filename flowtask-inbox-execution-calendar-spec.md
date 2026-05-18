# FlowTask — Inbox, Details, Execution Engine, and Calendar

## Goal

Create a FlowAI module for scheduled executable tasks that combines a calendar, task inbox, execution engine, checklist tracking, run history, and detailed execution audit views into one operator system.[cite:332][cite:131]

FlowTask is not a simple to-do list. It is the layer where planned work becomes executable work, where the daemon runs scheduled tasks, and where the UI shows what was scheduled, what ran, what tools were used, how long it took, and how completion notifications were sent.[cite:332][cite:335]

## Product framing

FlowTask should be framed as **Scheduled Ops** or **FlowTask**, a system that blends planning, execution, observability, and review.[cite:334]

The module should connect:
- calendar planning,
- inbox triage,
- executable workflows,
- checklist completion,
- notification delivery,
- and execution replay.

## Module structure

| Surface | Purpose |
|---|---|
| Calendar | Shows upcoming tasks, recurring schedules, execution windows, and completion markers.[cite:332] |
| Inbox | Operational list of tasks and runs by state, priority, schedule, and outcome.[cite:332] |
| Task Details | Deep inspection of a task and its past/current runs.[cite:332] |
| Execution Engine | Daemon runtime that schedules, queues, runs, retries, and logs tasks.[cite:131][cite:335] |
| Checklist Engine | Marks task steps complete as execution milestones succeed.[cite:332][cite:334] |

## Core architecture

- Frontend: React views for inbox, calendar, task editor, and task detail panel.
- Daemon: authoritative scheduler and execution runtime.[cite:131][cite:335]
- SQLite: durable store for task definitions, run history, checklist state, logs, and notifications.[cite:223][cite:332]
- Notification layer: sends in-app, Telegram, and email alerts when task states change.[cite:333]

The daemon must remain authoritative because scheduled tasks cannot depend on whether the UI tab is open.[cite:131][cite:335]

## Primary objects

### 1. Task definition

A reusable task template.

```json
{
  "id": "task_123",
  "title": "Generate weekly venture digest",
  "description": "Collect signals, summarize trends, and send digest",
  "goal": "Deliver weekly opportunity summary",
  "scheduleType": "weekly",
  "cronExpr": "0 9 * * 1",
  "timezone": "America/New_York",
  "enabled": true,
  "requiresApproval": false,
  "notificationPolicyId": "notif_default",
  "toolPlan": ["web_research", "file_write", "telegram_notify"],
  "expectedDurationSec": 420
}
```

### 2. Task run

A specific execution instance.

```json
{
  "runId": "run_987",
  "taskId": "task_123",
  "status": "completed",
  "startedAt": 1715920000000,
  "completedAt": 1715920368000,
  "durationMs": 368000,
  "toolsUsed": ["search", "browser", "telegram"],
  "notificationChannels": ["in_app", "telegram"],
  "resultSummary": "Digest created and delivered",
  "errorMessage": null
}
```

### 3. Checklist item

A milestone or step in a task execution flow.

```json
{
  "id": "step_1",
  "taskId": "task_123",
  "label": "Collect source material",
  "status": "completed",
  "orderIndex": 1,
  "completedAt": 1715920100000,
  "toolRef": "browser"
}
```

## Inbox design

The inbox should be the main operating list, not just a storage view.[cite:332]

Each row should show:
- title,
- short description,
- status,
- scheduled time,
- recurrence,
- latest run result,
- runtime if completed,
- approval-needed badge,
- notification indicator,
- and quick actions.

Recommended tabs:
- Today
- Upcoming
- Running
- Awaiting approval
- Completed
- Failed
- All

Recommended row actions:
- Open details
- Run now
- Pause
- Disable schedule
- Retry last run
- Snooze

## Calendar design

The calendar should support:
- agenda view,
- week view,
- month overview,
- and upcoming queue.

Each calendar item should indicate:
- task title,
- planned time,
- recurrence,
- current state,
- and completion outcome.

Color semantics:
- neutral = scheduled
- teal/green = completed
- amber = awaiting approval or delayed
- red = failed
- muted = skipped or disabled

Agenda and week views should be prioritized for v1 because they are more useful for operational workflows than month-first planning.[cite:332]

## Task detail view

When a user clicks a task, the detail view should show a durable, inspectable execution record.

### Overview section
- title
- description
- goal
- owner
- recurrence/schedule
- enabled/disabled
- approval mode
- next scheduled run

### Execution section
- current status
- started at
- completed at
- duration
- expected duration vs actual
- result summary

### Checklist section
- ordered steps
- completed/active/failed/skipped states
- timestamps per step
- linked tool for each step

### Tools used section
- shell/file/browser/AI/API tools used in this run.[cite:190][cite:335]
- count of tool calls
- tool durations where available
- error source if tool failure occurred

### Notifications section
- channels attempted
- sent timestamps
- delivery results
- fallback used or not used
- user acknowledgment where relevant.[cite:333]

### Timeline section
- created
- queued
- started
- checkpoint events
- retried
- completed/failed/cancelled

### Logs section
- structured run logs
- warnings
- stack/error details
- replay metadata

## Execution engine

The execution engine should run in the daemon and own:
- schedule evaluation,
- queueing,
- approval gating,
- tool orchestration,
- checklist milestone updates,
- run finalization,
- retries,
- and notification dispatch.[cite:131][cite:335]

### Lifecycle states

- `draft`
- `scheduled`
- `queued`
- `awaiting_approval`
- `running`
- `completed`
- `failed`
- `cancelled`
- `skipped`
- `paused`

### Execution rules

- Only daemon can advance run state.
- Approval-required tasks must pause before sensitive steps.[cite:334][cite:336]
- Checklist items should auto-complete based on real milestones, not manual ticking alone.[cite:332]
- Runs should be resumable or retryable from the failed step where possible.
- All transitions should be timestamped and logged.[cite:335]

## SQLite schema

### `flow_tasks`

```sql
id TEXT PRIMARY KEY,
title TEXT NOT NULL,
description TEXT,
goal TEXT,
schedule_type TEXT NOT NULL,
cron_expr TEXT,
scheduled_at INTEGER,
timezone TEXT NOT NULL,
enabled INTEGER NOT NULL DEFAULT 1,
requires_approval INTEGER NOT NULL DEFAULT 0,
notification_policy_id TEXT,
expected_duration_sec INTEGER,
created_at INTEGER NOT NULL,
updated_at INTEGER NOT NULL
```

### `flow_task_runs`

```sql
id TEXT PRIMARY KEY,
task_id TEXT NOT NULL,
status TEXT NOT NULL,
started_at INTEGER,
completed_at INTEGER,
duration_ms INTEGER,
result_summary TEXT,
error_message TEXT,
trigger_type TEXT,
notification_channels_json TEXT,
created_at INTEGER NOT NULL,
updated_at INTEGER NOT NULL
```

### `flow_task_checklist_items`

```sql
id TEXT PRIMARY KEY,
task_id TEXT NOT NULL,
run_id TEXT,
label TEXT NOT NULL,
order_index INTEGER NOT NULL,
status TEXT NOT NULL,
tool_ref TEXT,
completed_at INTEGER,
created_at INTEGER NOT NULL
```

### `flow_task_events`

```sql
id INTEGER PRIMARY KEY,
run_id TEXT NOT NULL,
event_type TEXT NOT NULL,
message TEXT NOT NULL,
metadata_json TEXT,
created_at INTEGER NOT NULL
```

## API endpoints

| Endpoint | Method | Purpose |
|---|---|---|
| `/tasks` | `GET` | List task definitions. |
| `/tasks` | `POST` | Create task. |
| `/tasks/:id` | `GET` | Get task definition + summary. |
| `/tasks/:id` | `PATCH` | Update task. |
| `/tasks/:id/enable` | `POST` | Enable task. |
| `/tasks/:id/disable` | `POST` | Disable task. |
| `/tasks/:id/run-now` | `POST` | Queue immediate run. |
| `/task-runs/:id` | `GET` | Get run detail. |
| `/task-runs/:id/retry` | `POST` | Retry run. |
| `/calendar/tasks` | `GET` | Fetch scheduled items for date range. |
| `/tasks/inbox` | `GET` | Fetch inbox list with filters. |

## Best v1 features

Build first:
- recurring scheduled tasks
- inbox list with tabs
- task detail drawer
- week + agenda calendar
- daemon execution engine
- checklist auto-marking
- notifications on completion/failure
- run history
- retry last run

Later:
- dependencies between tasks
- drag-and-drop planning
- natural-language schedule parser
- multi-task orchestration chains
- SLA analytics and lateness scoring

## Success criteria

FlowTask is successful when the user can schedule work, view it in a calendar, see it appear in an inbox, inspect exactly what happened in each run, understand which tools were used and how long they took, and trust the daemon to execute and log tasks even when the UI is closed.[cite:332][cite:131][cite:335]
