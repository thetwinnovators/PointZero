# Flow Agent Notification System Spec for Claude Code

## Goal

Build a daemon-backed notification system for Flow Agent that supports in-app and Telegram delivery, lets the user control which notifications are received, prevents duplicate Telegram sends, and makes task-completion alerts clearly identify the task or workflow that completed.

This spec assumes Flow Agent is local and already uses a daemon-backed architecture with Fastify, SQLite, auth, and SSE capability. The daemon should remain the source of truth for notification state, delivery, and logs.

## Product Scope

### V1 channels

Support only:

- in-app notifications
- Telegram notifications

Do not implement email in this phase.

### Main user problems to solve

1. The user needs a Notification Settings feature to control how notifications are received in Telegram and in-app, including on/off toggles by notification type.
2. Telegram notifications may be arriving twice, possibly because the app is open in multiple browsers or the same event is emitted more than once. Delivery must be deduplicated in the daemon.
3. Task-completed notifications currently show technical metadata like `scheduler / <id>` instead of the actual task title, so the user cannot tell which task completed.

## Product Principles

1. The daemon owns notification state, policy resolution, and channel delivery.
2. The browser owns rendering surfaces such as the bell tray, toasts, and the full alerts page.
3. Notification delivery must be idempotent for Telegram.
4. Every alert must have a human-readable display identity separate from its technical identity.
5. Delivery logs must show whether a notification was delivered, skipped, failed, or deduped.

## UI Surfaces

### Bell tray

The top bar bell remains the lightweight live surface for unread alerts, recent items, mark-read actions, and quick open behavior.

Responsibilities:

- unread count
- recent alerts
- mark read
- quick dismiss if supported later
- open related task, workflow, or detail page

### Alerts page

Add or preserve a dedicated `/alerts` page for:

- full history
- filters
- delivery log
- notification settings
- Telegram connection status
- per-event preference matrix

This split is already the preferred pattern because the bell tray is lightweight while `/alerts` handles operational depth.

## Settings Model

The notification settings feature should include both channel-level and event-level controls.

### Global channel toggles

- Enable in-app notifications
- Enable Telegram notifications

### Per-event preferences

Each supported event type should allow:

- in-app on/off
- Telegram on/off

### Suggested v1 event types

- `task.completed`
- `task.failed`
- `workflow.completed`
- `workflow.failed`
- `approval.required`
- `daemon.degraded`
- `daemon.recovered`
- `scheduler.failed`
- `job.completed`
- `job.failed`

### Settings UI matrix

| Event type | In-app | Telegram |
|---|---|---|
| Task completed | Toggle | Toggle |
| Task failed | Toggle | Toggle |
| Workflow completed | Toggle | Toggle |
| Workflow failed | Toggle | Toggle |
| Approval required | Toggle | Toggle |
| Daemon degraded | Toggle | Toggle |
| Daemon recovered | Toggle | Toggle |

The default matrix should favor usefulness without overwhelming the user. Failures and degraded states should default to enabled. Successful low-priority completions can be enabled but should remain easy to disable.

## Data Model

Store all notification state in the main daemon SQLite database, not localStorage.

### Tables

#### `notification_channels`

One row per supported channel.

Columns:

- `channel` text primary key, values: `in_app`, `telegram`
- `enabled` integer not null default 1
- `connected` integer not null default 0
- `config_json` text nullable
- `last_tested_at` text nullable
- `last_error` text nullable
- `created_at` text not null
- `updated_at` text not null

#### `notification_preferences`

Per-event channel preferences.

Columns:

- `id` text primary key
- `event_type` text not null
- `in_app_enabled` integer not null default 1
- `telegram_enabled` integer not null default 0
- `created_at` text not null
- `updated_at` text not null

Add unique index on `event_type`.

#### `notification_alerts`

Canonical alert record. One alert can produce multiple deliveries.

Columns:

- `id` text primary key
- `event_id` text nullable
- `event_type` text not null
- `source_type` text not null
- `source_id` text nullable
- `severity` text not null
- `title` text not null
- `body` text nullable
- `entity_title` text nullable
- `entity_subtitle` text nullable
- `source_label` text nullable
- `result_summary` text nullable
- `deep_link` text nullable
- `duration_ms` integer nullable
- `occurred_at` text not null
- `read_at` text nullable
- `created_at` text not null

Suggested indexes:

- `idx_notification_alerts_created_at`
- `idx_notification_alerts_event_type`
- `idx_notification_alerts_read_at`
- `idx_notification_alerts_source`
- optional unique index on `event_id` if event ids are stable globally

#### `notification_deliveries`

Per-channel delivery log.

Columns:

- `id` text primary key
- `alert_id` text not null
- `channel` text not null
- `status` text not null, values: `pending`, `delivered`, `failed`, `skipped`, `deduped`
- `dedupe_key` text nullable
- `provider_message_id` text nullable
- `failure_reason` text nullable
- `created_at` text not null
- `delivered_at` text nullable

Suggested indexes:

- `idx_notification_deliveries_alert_id`
- `idx_notification_deliveries_channel_status`
- `idx_notification_deliveries_created_at`
- unique index on `(channel, dedupe_key)` where `dedupe_key` is not null

## Policy Resolution

At emit time, the daemon resolves notification policy in this order:

1. Check that the channel exists and is enabled globally.
2. Check that the channel is connected if the channel requires connection, such as Telegram.
3. Check event-level preference for the event type.
4. If enabled, create the channel delivery row.
5. If disabled, create a `skipped` delivery row with a reason such as `channel_disabled` or `event_disabled`.

This keeps the audit trail complete even when nothing is actually sent.

## Delivery Architecture

### Core rule

Telegram delivery must happen only in the daemon. The browser must never send Telegram directly.

### Emit flow

1. Browser or daemon emits an alert intent.
2. Daemon enriches the alert with display metadata if needed.
3. Daemon creates the canonical alert row.
4. Daemon resolves channel policy.
5. Daemon creates delivery rows.
6. Telegram sender attempts delivery only for enabled Telegram deliveries.
7. In-app channel is represented by stored alert state plus optional in-app delivery row if consistency is desired.

## Deduplication and Idempotency

Duplicate Telegram messages are likely caused by the same event being emitted twice, potentially from multiple open browser tabs or from repeated browser-side transitions. The daemon must protect against this.

### Required approach

Implement daemon-side idempotency for Telegram delivery.

Each emitted alert should carry either:

- a stable `event_id`, or
- a stable `dedupe_key`

Recommended dedupe key shape:

- `eventType + sourceType + sourceId + logicalStateTransition`

Examples:

- `task.completed:task:12345:completed`
- `daemon.degraded:launcher:primary:degraded`

If an exact stable event UUID already exists, prefer that.

### Deduplication rules

1. Before Telegram send, compute or read the dedupe key.
2. Check whether a Telegram delivery already exists for that dedupe key.
3. If yes, write a `deduped` delivery row or mark the attempted row as `deduped`.
4. Skip the external Telegram API call.
5. If no, send and then store provider response metadata.

### Browser-side protection

Also add lighter browser guards:

- do not emit on every rerender
- emit only once per state transition
- do not let polling paths emit notifications
- if a browser-only source exists, consider single-active-tab coordination later

These browser protections are helpful, but the daemon must remain the final duplicate barrier.

## Notification Content and Title Resolution

Current task-completed notifications are unusable because they foreground technical metadata like `scheduler / 87cf4f9504ce4098` instead of the human-readable task name. This means the notification delivery system is surfacing source metadata instead of display identity, so the user cannot tell which actual task finished without cross-referencing internal ids.

### Product rule

Every alert has:

- technical identity: event id, source id, task id, workflow run id
- display identity: the title a human can recognize instantly

Display identity must be primary in Telegram and in-app rendering.

### Title resolution order

Use this deterministic resolver:

1. `task.title`
2. `workflow.name`
3. `run.title`
4. `alert.title` if already human-readable
5. synthesized fallback such as `Scheduled task #87cf4f95 completed`

Never show `sourceType / sourceId` as the main title if a readable display title exists.

### Required alert payload fields

When possible, emitted alerts should include:

- `taskTitle`
- `workflowName`
- `runTitle`
- `sourceLabel`
- `resultSummary`
- `durationMs`
- `deepLink`

### Telegram formatting

Task completed example:

```text
✅ Task completed
Weekly sales digest
Source: Scheduler
Duration: 18s
View in Flow Agent
```

Workflow completed example:

```text
✅ Workflow completed
Lead qualification routing
Trigger: Schedule
Result: 24 leads processed
View in Flow Agent
```

The display title must always appear near the top. Raw ids should not appear in the default message body.

### In-app formatting

Each alert card should render:

1. status label
2. display title
3. short metadata line such as `Scheduler • 18s`
4. optional result summary
5. action link to open task or workflow details

## Daemon Service Layer

Create or update a daemon notification service with responsibilities such as:

- `emit(input)`
- `resolvePolicy(eventType)`
- `resolveDisplayTitle(input)`
- `createAlert(input)`
- `createDeliveries(alert)`
- `deliverTelegram(delivery)`
- `markRead(alertId)`
- `markAllRead()`
- `listAlerts(query)`
- `listDeliveries(query)`
- `getPreferences()`
- `updatePreferences(payload)`
- `getChannels()`
- `updateChannel(payload)`
- `testTelegramConnection()`

This service should be the only place that formats and sends Telegram notifications.

## Daemon Routes

Mount under `/notifications`.

Suggested routes:

- `GET /notifications/alerts`
- `GET /notifications/alerts/:id`
- `POST /notifications/alerts/:id/read`
- `POST /notifications/alerts/read-all`
- `GET /notifications/deliveries`
- `GET /notifications/preferences`
- `PUT /notifications/preferences`
- `GET /notifications/channels`
- `PUT /notifications/channels/:channel`
- `POST /notifications/channels/telegram/test`
- `POST /notifications/emit` for controlled internal or browser-originated emit paths only

### Query contract

List routes must support pagination and filtering.

`GET /notifications/alerts`

Query params:

- `limit`
- `cursor`
- `eventType`
- `channel`
- `read`
- `severity`
- `sourceType`

`GET /notifications/deliveries`

Query params:

- `limit`
- `cursor`
- `channel`
- `status`
- `eventType`
- `alertId`

Do not return unlimited delivery or alert history in one response.

## Frontend Requirements

### Shared notification hook

Create or update a client hook such as `useNotifications()` to handle:

- fetch unread count
- fetch tray alerts
- fetch full alerts page data
- mark read
- mark all read
- read channel settings
- update preferences
- read delivery log

Keep presentation state like tray open/closed local to components, not in global daemon state.

### Settings page UI

On `/alerts`, add a settings section with:

- channel cards for In-app and Telegram
- connected/disconnected state
- master enable toggle
- per-event matrix
- test Telegram button
- note that email and quiet hours are not part of v1.

### Tray behavior

The bell tray should:

- show unread count
- show only recent alerts
- never trigger Telegram sends
- poll or refresh read-only data only

### Alert cards

Alert cards must show human-readable task and workflow names, not raw ids.

## Suggested Default Preferences

Use sane v1 defaults such as:

| Event type | In-app default | Telegram default |
|---|---|---|
| Task completed | On | On |
| Task failed | On | On |
| Workflow completed | On | On |
| Workflow failed | On | On |
| Approval required | On | On |
| Daemon degraded | On | On |
| Daemon recovered | On | Off |
| Job completed | On | Off |
| Job failed | On | On |

This gives value immediately while letting the user quiet noisy successful events if desired.

## Logging and Debugging

Technical ids still matter, but they belong in the right place.

Keep these in logs and detail views:

- alert id
- event id
- source type
- source id
- task id
- run id
- workflow id
- delivery id
- Telegram provider message id

Expose them in:

- alert detail view
- task detail view
- delivery log

Do not foreground them in the user-facing notification body.

## Failure Handling

If Telegram is disabled or disconnected:

- do not attempt send
- create a `skipped` delivery row with a clear reason such as `telegram_disabled` or `telegram_not_connected`.

If Telegram send fails:

- mark delivery as `failed`
- store failure reason
- keep the in-app alert available

If dedupe blocks delivery:

- record `deduped` so duplicates can be diagnosed later

## Acceptance Criteria

The implementation is complete only when all of the following are true:

- The user can enable or disable Telegram and in-app notifications independently.
- The user can control notification delivery by event type through a visible settings matrix.
- Telegram delivery is daemon-only.
- Duplicate Telegram sends are blocked by daemon-side deduplication.
- Alerts and Telegram messages clearly identify the completed task or workflow by name.
- Alerts history and delivery logs are queryable and paginated.
- The bell tray remains lightweight and the `/alerts` page holds the full operational surface.

## Implementation Order

1. Create or migrate SQLite tables and indexes.
2. Build notification service policy resolution and emit pipeline.
3. Add Telegram delivery with dedupe protection.
4. Add notification settings routes.
5. Add alerts and deliveries list routes with pagination.
6. Implement title resolution and richer alert formatting.
7. Update bell tray and `/alerts` page UI.
8. Add Telegram test-send action.
9. Verify multi-browser duplicate protection.
10. Verify task completion messages are readable and useful.

## Non-Goals for V1

Do not include in this phase:

- email notifications
- quiet hours
- advanced suppression schedules
- encrypted secrets redesign beyond current channel config handling
- complex archival lifecycle beyond read/unread unless already easy to support
