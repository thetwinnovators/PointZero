# Alerts & Messaging — Notification Options and Preferences

## Goal

Create a proper FlowAI alerts and messaging system that supports multiple notification channels, preference controls, delivery logging, and escalation rules for important events such as task completion, failures, approvals, and system health changes.[cite:333][cite:332]

This should be framed as **Alerts & Messaging**, not just “notifications,” because the system needs to support in-app alerts, Telegram, email, and future channels in a structured way.[cite:131]

## Product framing

Alerts & Messaging is the communication layer for FlowAI. It translates system events into user-facing signals and gives the user control over which events should appear in-app, in Telegram, by email, or through future escalation channels.[cite:332][cite:334]

The system should support:
- event-based notifications,
- user preferences,
- channel-specific settings,
- delivery logging,
- fallback rules,
- digest options,
- and quiet hours.

## Notification options

### Core v1 channels

| Channel | Role | Why it matters |
|---|---|---|
| In-app | Default surface for all events | Fastest and cheapest base notification layer. |
| Telegram | Rich remote alerts and approvals | Better than SMS for interactive operator workflows and low-cost delivery. |
| Email | Summaries, confirmations, non-urgent alerts | Useful for durable written records and digest workflows. |

### Future channels

| Channel | Later use |
|---|---|
| SMS | Critical fallback only; high urgency alerts.[cite:333] |
| Desktop push | Local machine awareness for active sessions. |
| Webhook | Send FlowAI events into external systems. |
| Slack/Discord | Optional team-style integrations later. |

## Notification event types

Suggested event categories:
- task scheduled
- task started
- task completed
- task failed
- approval needed
- approval overdue
- daemon offline
- daemon degraded
- calendar reminder
- digest ready
- market/trade alert
- billing/subscription alert
- content operator output ready

Each event should have a severity:
- `info`
- `success`
- `warning`
- `critical`

## Channel strategy

A good default policy should be:
- in-app for almost everything,
- Telegram for important completions, failures, and approvals,
- email for summaries, digests, confirmations, and optional alerts,
- SMS later for critical fallback only.[cite:333]

This preserves cost efficiency and keeps the most expensive or interruptive channel from becoming the default path.

## User preferences UI

Create a dedicated **Alerts & Messaging** settings screen.

### Top-level sections

- Notification channels
- Event preferences
- Quiet hours
- Delivery history
- Test notifications
- Fallback rules

### 1. Notification channels

For each channel, show:
- enabled toggle
- connection state
- destination
- last test sent
- last delivery success/failure

#### In-app preferences
- Enable in-app alerts
- Show badges
- Show toast banners
- Persist alerts in notification center

#### Telegram preferences
- Enable Telegram
- Bot connected state
- Chat destination label
- Send approval-needed alerts
- Send task completion alerts
- Send task failure alerts
- Send digests
- Test Telegram message button

#### Email preferences
- Enable email
- Destination address
- Send summaries only or full alerts
- Daily digest toggle
- Weekly digest toggle
- Send failure alerts immediately
- Test email button

### 2. Event preferences

Allow per-event control with a matrix like this:

| Event type | In-app | Telegram | Email |
|---|---|---|---|
| Task completed | On | Optional | Optional |
| Task failed | On | On | Optional |
| Approval needed | On | On | Optional |
| Daemon offline | On | Optional | Optional |
| Digest ready | On | Optional | On |
| Billing alert | On | Optional | On |

### 3. Quiet hours

Settings:
- start time
- end time
- timezone
- allow critical alerts during quiet hours
- batch non-critical alerts until morning

### 4. Delivery history

Show a log with:
- timestamp
- event type
- channel
- destination label
- delivery status
- provider response summary

### 5. Test notifications

Buttons:
- Send test in-app alert
- Send test Telegram message
- Send test email

## Data model

### `notification_policies`

```sql
id TEXT PRIMARY KEY,
name TEXT NOT NULL,
in_app_enabled INTEGER NOT NULL DEFAULT 1,
telegram_enabled INTEGER NOT NULL DEFAULT 0,
email_enabled INTEGER NOT NULL DEFAULT 0,
quiet_hours_start TEXT,
quiet_hours_end TEXT,
timezone TEXT,
allow_critical_during_quiet_hours INTEGER NOT NULL DEFAULT 1,
created_at INTEGER NOT NULL,
updated_at INTEGER NOT NULL
```

### `notification_event_preferences`

```sql
id INTEGER PRIMARY KEY,
policy_id TEXT NOT NULL,
event_type TEXT NOT NULL,
in_app_enabled INTEGER NOT NULL DEFAULT 1,
telegram_enabled INTEGER NOT NULL DEFAULT 0,
email_enabled INTEGER NOT NULL DEFAULT 0,
severity_min TEXT
```

### `notification_deliveries`

```sql
id TEXT PRIMARY KEY,
event_type TEXT NOT NULL,
channel TEXT NOT NULL,
status TEXT NOT NULL,
destination_label TEXT,
provider_message_id TEXT,
error_message TEXT,
metadata_json TEXT,
created_at INTEGER NOT NULL,
sent_at INTEGER
```

### `notification_channels`

```sql
id TEXT PRIMARY KEY,
channel_type TEXT NOT NULL,
enabled INTEGER NOT NULL DEFAULT 0,
connection_state TEXT NOT NULL,
destination_ref TEXT,
last_test_at INTEGER,
created_at INTEGER NOT NULL,
updated_at INTEGER NOT NULL
```

## Provider model

Use a provider-agnostic notification service with adapters:

- `inAppProvider`
- `telegramProvider`
- `emailProvider`
- `smsProvider` later

The rest of FlowAI should emit normalized notification events into the notification service rather than calling Telegram or email directly.[cite:131]

## Delivery rules

- In-app is the default baseline channel.
- Telegram is preferred for fast remote actionability.
- Email is preferred for summaries and records.
- Critical events can escalate across multiple channels.
- Quiet hours should suppress non-critical events.
- Failed delivery should be logged and optionally fall back to another allowed channel.

## Example flows

### Task completed
- In-app alert recorded.
- Telegram message sent if enabled.
- Email skipped unless task or policy requires summary.

### Approval needed
- In-app alert recorded.
- Telegram sent immediately.
- Email optional if approval remains pending after a threshold.

### Daemon offline
- In-app alert shown when UI is connected.
- Telegram or email sent if daemon transition is detected by launcher/monitor service.

## Best v1 scope

Build first:
- in-app notification center
- Telegram preferences
- email preferences
- event preference matrix
- quiet hours
- delivery log
- test send actions
- provider adapter layer

Later:
- SMS fallback
- escalation ladders
- digest scheduling UI
- per-task custom overrides
- webhooks and Slack/Discord

## Success criteria

Alerts & Messaging is successful when FlowAI can emit important events through a consistent notification layer, the user can choose how and when they are notified, and every notification can be traced back to an event, a channel, and a delivery result in the UI.[cite:333][cite:332][cite:131]
