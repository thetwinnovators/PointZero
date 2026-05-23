# Task Notification Title Patch Spec for Claude Code

## Goal

Improve Flow Agent task-completion notifications so the user can immediately identify which task or workflow completed. Current Telegram alerts show only a generic status and technical identifiers such as `scheduler / <id>`, which makes them hard to use operationally.

The patch should update both Telegram and in-app notifications to prioritize human-readable task titles, workflow names, and short summaries, while keeping technical ids available only as secondary metadata.

## Problem Statement

The current completion messages appear as repeated notifications saying only `Task completed` followed by lines such as `Source: scheduler / 87cf4f9504ce4098`. This means the notification delivery system is surfacing source metadata instead of display identity, so the user cannot tell which actual task finished without cross-referencing internal ids.

This weakens the purpose of completion alerts. Completion alerts should tell the user what finished, not merely that something finished.

## Product Rule

Every task or workflow notification must distinguish between:

- technical identity: event id, source id, task id, workflow run id
- display identity: the title a human can recognize instantly

Delivery channels must prioritize display identity. Technical identity should be used for logging, drill-down, or a small secondary line only.

## Required Output Format

### Telegram task-completed format

Use a message structure like this:

```text
✅ Task completed
Weekly sales digest
Source: Scheduler
Duration: 18s
View in Flow Agent
```

If the event is a workflow run rather than a discrete task, use:

```text
✅ Workflow completed
Lead qualification routing
Trigger: Schedule
Result: 24 leads processed
View in Flow Agent
```

The human-readable title must always be the second line. The raw source id must never be the primary visible identifier.

### In-app alert card format

Use this order:

1. status label
2. task or workflow title
3. short metadata line
4. optional short result summary
5. action link to open details

Example:

- Status: Completed
- Title: Weekly content report
- Meta: Scheduler • 12s
- Summary: Posted to LinkedIn and saved in reports
- CTA: Open task

## Title Resolution Rules

Claude should implement a deterministic title-resolution function for any emitted alert.

Resolution priority:

1. `task.title`
2. `workflow.name`
3. `run.title`
4. `alert.title` if already human-readable
5. synthesized fallback such as `Task #a29b726 completed`

The daemon should never send a completion notification with only `sourceType / sourceId` if a more human-readable title exists.

### Suggested resolver shape

```ts
function resolveNotificationDisplayTitle(input: {
  taskTitle?: string | null;
  workflowName?: string | null;
  runTitle?: string | null;
  alertTitle?: string | null;
  sourceType: string;
  sourceId?: string | null;
  eventType: string;
}): string
```

### Fallback rule

If no title exists, synthesize one from the entity type and a short id:

- `Scheduled task #87cf4f95 completed`
- `Workflow run #c0bbf3d7 completed`

This is still better than showing `scheduler / 87cf4f9504ce4098` as the main identity.

## Emitter Changes

The notification emitter should stop relying on minimal event metadata alone. When task completion is emitted, it should attempt to include:

- `taskTitle`
- `workflowName`
- `runTitle`
- `sourceLabel`
- `durationMs`
- `resultSummary`
- `deepLink`

Example payload:

```ts
notificationService.emit({
  eventType: 'task.completed',
  sourceType: 'scheduler',
  sourceId: task.id,
  taskTitle: task.title,
  workflowName: task.workflowName ?? null,
  durationMs: task.durationMs ?? null,
  resultSummary: task.resultSummary ?? null,
  deepLink: `/tasks/${task.id}`,
  occurredAt: new Date().toISOString(),
});
```

If the scheduler or job system currently emits only id-based metadata, Claude should enrich the payload by joining task or workflow data before formatting the alert.

## Daemon Formatting Changes

Notification formatting should happen in one place in the daemon so all channels stay consistent.

Claude should add channel formatter functions such as:

- `formatTelegramNotification(alert)`
- `formatInAppNotification(alert)`

These formatters should use:

- resolved display title
- source label
- optional duration
- optional result summary
- optional deep link

They should not build messages directly from `sourceType` and `sourceId` unless everything else is absent.

## Data Model Adjustments

If the alert schema does not already support richer display metadata, add fields such as:

- `entity_title`
- `entity_subtitle` nullable
- `source_label`
- `result_summary` nullable
- `deep_link` nullable
- `duration_ms` nullable

This allows alert rendering to be stable even if the underlying task record later changes.

## UI Requirements

### Telegram

- second line must be the resolved display title
- duration and result summary are optional
- raw ids should be omitted from the visible body in normal mode
- ids can still appear in delivery logs or admin/debug views

### In-app alerts

- list view shows title prominently
- subtitle/meta line should use friendly labels such as `Scheduler`, not raw `sourceType/sourceId`
- detail drawer or expanded view can expose technical ids for debugging

This keeps alerts useful for operators while preserving traceability.

## Logging and Debugging

The system still needs technical traceability, but it should live in the right place.

Keep these values in the alert or delivery records:

- `event_id`
- `source_type`
- `source_id`
- `task_id` or `run_id`
- `delivery_id`
- `telegram_message_id` if applicable

Expose them in:

- alert detail view
- task detail view
- delivery log

Do not foreground them in the default Telegram body.

## Acceptance Criteria

The patch is complete only when all of the following are true:

- Telegram completion alerts identify the actual task or workflow by human-readable name.
- In-app alerts identify the completed entity by title, not by raw source id.
- The formatter uses deterministic title-resolution logic with clear fallback behavior.
- Scheduler-originated notifications no longer render `scheduler / <full-id>` as the main visible identity.
- Technical ids remain available in logs or details for debugging.

## Suggested Implementation Order

1. Add title-resolution helper.
2. Enrich emitted completion payloads with task and workflow display metadata.
3. Update daemon channel formatter functions.
4. Update Telegram template.
5. Update in-app alert card rendering.
6. Verify task completion, workflow completion, and fallback cases.
7. Check old notifications remain readable in history.

## Non-Goals

This patch does not need to solve:

- notification channel preference matrix
- duplicate-delivery prevention
- quiet hours
- alert archival lifecycle

Those can be handled separately. This patch is specifically for making completion alerts identify the finished task clearly.
