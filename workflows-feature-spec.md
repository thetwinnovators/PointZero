# Workflows Feature Spec and Implementation Plan

## Overview

The **Workflows** page is the main operating surface for Flow AI. It brings together reusable workflows, scheduled jobs, execution history, tools, and starter use cases into one system that is easier to understand and act on than separate pages for tools and examples.[cite:332][cite:338]

The page should be built around one core product principle: every workflow should help make money, save money, help make money indirectly, or help save money indirectly.[cite:129][cite:487] That keeps Flow AI aligned with the actual purpose of the product rather than drifting into generic assistant behavior.[cite:313]

App ideas should not be treated as a generic workflow category generated from scratch inside Workflows. In this system, app ideas are generated in Venture Flow, and Workflows should treat Venture Flow as the upstream source for idea-generation outputs, scoring, and build-oriented concept artifacts.[cite:72][cite:485]

## Product Goal

The Workflows page should help the user answer five questions quickly:[cite:332]

- What can Flow AI do right now?
- Which workflows are ready to run?
- Which workflows are scheduled?
- Which actions require approval?
- What happened in recent executions?

This page should position workflows as the executable unit, tools as the capabilities behind them, executions as the historical record, and use cases as curated examples.[cite:338][file:483]

Flow Agent / Flow AI should also be context aware of its tools and use cases. That means workflow suggestions, runnable states, approval behaviors, and explanatory text should be grounded in which tools are actually connected, healthy, and relevant to the selected use case instead of relying on static generic copy.[cite:332][file:483]

## Core Product Concept

A workflow is a reusable action system made from one or more tools, rules, permissions, and optional scheduling. Instead of asking the user to think in integrations, the product should present outcome-based workflows such as “Morning Market Brief,” “Weekly App Idea Scout,” or “Topic to Deck.”[file:483][cite:486]

That means the product hierarchy becomes:

- **Workflows**: what runs
- **Tools**: what powers the workflow
- **Scheduled**: what runs later
- **Executions**: what happened
- **Use Cases**: starter ideas and examples

## Information Architecture

The new top-level page should be called **Workflows**. Use Cases and Tools should move inside this page as tabs instead of remaining separate top-level concepts.[cite:72]

### Tabs

| Tab | Purpose | Primary user question |
|---|---|---|
| Workflows | Default tab for reusable and runnable workflows | What can I run now? |
| Scheduled | Future and recurring runs | What is set to run later? |
| Executions | History, logs, status, duration, outputs | What happened? |
| Tools | Tool registry grouped by integration | What powers these workflows? |
| Use Cases | Curated examples and starter ideas | What should I use this for? |

## Workflow Categories

The default Workflows tab should group workflows by financial or operational value, not by integration vendor.[cite:129][cite:485]

### Recommended categories

| Category | Primary value | Example workflows |
|---|---|---|
| Marketing | Make money indirectly | Weekly content ideas, research-to-social drafts, Telegram content review |
| Presentations | Make money indirectly | Topic to deck outline, report to slide draft, speaker notes generator |
| Stocks | Revenue support and risk reduction | Market open brief, paper trade review, permission-gated order action |
| App Ideas | Make money directly or indirectly | Pain point scanner, top app ideas digest, Venture Flow trigger |
| Messaging and Alerts | Save time and improve timing | Daily summary, trade closed alert, execution failure notice |
| Files and Data | Save time and reduce manual work | CSV analysis, local DB query, report assembly |
| Planning and Calendar | Save time indirectly | Workflow-linked calendar events, review reminders, scheduled planning loops |

## Money Impact Model

Every workflow should expose a money impact field so the user can immediately understand why it exists.[cite:129][cite:313]

### Money impact types

| Impact type | Meaning | Example |
|---|---|---|
| Revenue | Can directly generate income | App idea discovery workflow |
| Revenue support | Improves decisions or throughput tied to income | Market brief, content engine |
| Cost savings | Directly avoids waste or spend | Renewal reminder, duplicate work prevention |
| Efficiency savings | Saves time or reduces rework | Research digest, file automation |

Each workflow should also include:

- Estimated value level: High, Medium, Low
- Risk level: Low, Medium, High
- Approval mode: Auto, Approval required, Read only, Restricted

## Context Awareness Model

Flow Agent should build workflow context from four layers before presenting or executing a workflow:[cite:332][cite:409]

1. **Tool awareness**: what tools are available, healthy, authenticated, and runnable now.[file:483]
2. **Use-case awareness**: what the user is trying to accomplish, such as marketing, presentations, stocks, alerts, or Venture Flow follow-up work.[cite:332][cite:129]
3. **State awareness**: what is already scheduled, in progress, blocked for approval, or recently failed.[cite:332]
4. **Memory awareness**: what long-term preferences, rules, and behavior patterns should shape workflow suggestions and outputs.[file:483]

This context model should affect:

- which workflows appear as suggested
- which actions are enabled or disabled
- how Flow AI explains what a workflow can do
- which tools are proposed for a task
- whether a workflow can run automatically or must wait for approval

### Venture Flow relationship

Venture Flow is the system that generates app ideas and related concept artifacts.[cite:72][cite:485] The Workflows page should not duplicate Venture Flow's role. Instead, it should consume Venture Flow outputs and offer follow-up workflows such as:

- Send top app ideas to Telegram
- Turn a selected idea into a build prompt
- Schedule a weekly Venture Flow scan
- Create a presentation from a Venture Flow concept
- Save a Venture Flow report into the user's working system


## Workflow Object Model

Each workflow should support these core fields:[cite:332][file:483]

| Field | Description |
|---|---|
| id | Unique workflow ID |
| name | Workflow title |
| slug | Stable internal key |
| description | One-sentence summary |
| category | Marketing, Stocks, App Ideas, etc. |
| moneyImpactType | Revenue, Revenue support, Cost savings, Efficiency savings |
| valueLevel | High, Medium, Low |
| riskLevel | Low, Medium, High |
| approvalMode | Auto, Approval required, Read only, Restricted |
| triggerType | Manual, Scheduled, Event-based |
| requiredTools | Array of tool IDs |
| requiredIntegrations | Array of integration keys |
| isRunnable | Whether it can run now |
| connectionState | Connected, Authenticated, Healthy, Runnable, Degraded, Offline |
| lastRunAt | Timestamp of last run |
| nextRunAt | Timestamp of next scheduled run |
| lastOutcome | Success, Failed, Partial, Waiting approval |
| createdBy | User or system |
| isTemplate | Whether it is a starter template |
| isPinned | Whether user pinned it |

## Workflow Row Design

The Workflows tab should use a clean list or table layout rather than a busy card marketplace, which matches the preference for a simple and trustworthy interface.[cite:72][cite:78]

Each workflow row should show:

- Workflow name
- Short description
- Category
- Required tools
- Trigger type
- Approval mode
- Money impact type
- Risk level
- Last run
- Next run if scheduled
- Status
- Actions: Run now, Edit, Schedule, Duplicate

## Default Workflows Tab

The Workflows tab should be the default entry point. It should begin with a small summary area and then a structured list of workflows.[cite:332]

### Suggested top sections

- **Suggested for you**: workflows surfaced from available integrations and past usage.[file:483]
- **Needs attention**: failed runs, approval-needed workflows, degraded tools, or offline integrations.[cite:131][cite:332]
- **Pinned workflows**: fast access to the most important workflows.

### Filters

Provide lightweight filters for:

- Category
- Money impact
- Approval mode
- Trigger type
- Connected tools
- Status
- Personal vs starter workflow

## Scheduled Tab

The Scheduled tab should show recurring and future workflow runs, with a calendar-friendly structure that fits the broader task and scheduling direction for Flow AI.[cite:332]

Each scheduled item should show:

- Workflow name
- Next run time
- Frequency
- Time zone
- Last run result
- Missed or failed state
- Pause / Resume action
- Edit schedule action

This view should support both a list and a calendar-linked interpretation later, but v1 can start as a structured list.

## Executions Tab

Executions is the audit surface for trust. It should show historical runs, outcomes, duration, tools used, logs, notifications sent, and any approval checkpoints.[cite:332][cite:131]

Each execution entry should include:

- Workflow name
- Started at / ended at
- Duration
- Tool sequence used
- Final status
- Notification method used
- Output summary
- Link to full detail view

This tab should make it easy to understand what happened and why a workflow succeeded or failed.

## Tools Tab

The Tools tab should present the tool registry grouped by integration, not as the main product surface but as supporting infrastructure.[file:483][cite:338]

### Tool groupings currently visible in the provided inventory

- Telegram tools for sending messages, summaries, and documents.[file:483]
- Higgsfield AI tools for image and video generation.[file:483]
- Fal.ai tools for text-to-video, image-to-video, and job polling.[file:483]
- Local daemon capabilities for positions, P&L, orders, watchlist, and scans.[file:483]
- Docker MCP tools for web search, file I/O, code execution, DB queries, and broader actions.[file:483]
- Google Workspace / Calendar / Drive tools for docs, sheets, email, and events.[file:483]

### Tool fields

| Field | Description |
|---|---|
| Tool name | Human-readable tool label |
| Integration | Telegram, Fal.ai, Higgsfield, Daemon, etc. |
| Action type | Read, Write, Publish |
| Approval behavior | Auto or Approval required |
| Health state | Connected, Authenticated, Healthy, Runnable, Degraded, Offline |
| Last success | Most recent successful use |
| Last error | Most recent error snippet |
| Used by workflows | Linked workflows that depend on it |

A tool should not look “working” just because it is listed. The UI should clearly distinguish listed from healthy and runnable.[file:483]

## Use Cases Tab

Use Cases should become curated starter workflows instead of a long integration-by-integration reference. The current “What can it do for you?” content contains valuable examples, but it should be reorganized by outcome and mapped to executable workflows.[file:483]

### Example starter workflows

| Starter workflow | Category | Core tools |
|---|---|---|
| Morning Market Brief | Stocks | Daemon, research, Telegram |
| Weekly App Idea Scout | App Ideas | Search, reasoning, memory, Telegram |
| Topic to Deck | Presentations | Research, file generation, Drive, Telegram |
| Research to Content Draft | Marketing | Research, summary, image/video generation, Telegram |
| Trade Closed Alert | Messaging and Alerts | Daemon, Telegram |
| CSV P&L Analyzer | Files and Data | File I/O, code execution |

## Permissions and Safety Model

Workflows must remain inspectable and safe, especially for trading and outbound messaging.[cite:129][cite:131]

### Approval levels

| Level | Meaning | Example |
|---|---|---|
| Read only | No state change | Check positions, list events |
| Auto | Safe action can run automatically | Daily research digest generation |
| Approval required | User must approve before action | Send Telegram summary, cancel order |
| Restricted | Hidden behind stricter future controls | Any live-trading action beyond paper trading |

### Stock-specific rules

The Stocks category should stay paper-trading-first and permission-gated for actions that create, cancel, or modify orders.[cite:129][cite:336][cite:488]

Recommended v1 split:

- Read-only: positions, watchlist, P&L, order explanation
- Approval required: cancel pending order, trigger scan, submit paper trade
- Restricted: live money trading beyond approved paper-trading milestones

## Health and Connection Model

Connections should expose more than a generic “connected” badge, especially because tools like Fal.ai may be registered without actually being healthy.[file:483]

### Health states

- Connected
- Authenticated
- Healthy
- Runnable
- Degraded
- Offline

Each integration page or tool row should support:

- Last successful run
- Last failed run
- Last error
- Health check result
- Test action button

## Example High-Value Workflows

### Marketing workflows

- Weekly Content Engine: generate content ideas from recent research signals and send drafts to Telegram for review.[cite:129][cite:484]
- Research to Social Draft: summarize a topic, create caption variants, and optionally generate an image or promo clip.[file:483]
- Campaign Prep Brief: create a concise message pack for a launch, including summary, hero copy, and reminder schedule.

### Presentation workflows

- Topic to Deck: turn a research topic into a slide outline and talking points.[file:483]
- Report to Presentation Draft: turn a report or digest into a presentation structure with sections and key bullets.
- Weekly Briefing Pack: produce a short presentation-ready summary for review or sharing.

### Stock workflows

- Market Open Brief: review watchlist, open positions, pending orders, and research notes.[file:483]
- Paper Trade Review: summarize the day, explain wins and misses, and send a Telegram recap.[cite:129]
- Permission-Gated Order Action: explain a pending action, request approval, then execute only after confirmation.[cite:131]

### App idea workflows

- Weekly App Idea Scout: scan pain-point signals, rank patterns, generate top app ideas, and send the top ideas through Telegram.[cite:485][file:483]
- Venture Flow Trigger: take one promising idea and open the Venture Flow pipeline for scoring and concept analysis.[cite:72]
- Build Prompt Generator: convert an approved app idea into a build plan and implementation prompt.[cite:485]

## UX Principles

The Workflows page should feel like an operator workspace rather than a gallery or template marketplace.[cite:72][cite:78]

### UX direction

- Prefer clean list layouts over dense card walls.
- Use plain-English naming.
- Keep decorative color minimal.
- Avoid excessive pills and ornamental status chips.
- Make actions obvious and trust-building.
- Show what is runnable, what is scheduled, and what requires approval without forcing the user to open every detail view.

## Technical Architecture

The Workflows feature should sit on top of the standalone daemon and tool-registry direction already established for Flow AI.[cite:131][cite:338]

### Core layers

1. **Workflow registry**
   - Stores workflow definitions and metadata.
2. **Tool registry**
   - Stores tool schemas, approval behavior, health, and integration bindings.[cite:338]
3. **Execution engine**
   - Runs workflow steps, records status, and handles retries or approval waits.[cite:332]
4. **Scheduler**
   - Triggers recurring and future workflow runs.[cite:332]
5. **Approval layer**
   - Blocks permission-gated actions until approval is granted.[cite:131]
6. **Notification layer**
   - Sends Telegram and future messaging alerts for outcomes or approval prompts.[file:483][cite:333]
7. **Audit and history store**
   - Stores execution records, tool calls, timestamps, duration, and notification history.[cite:332]

## Suggested Data Model

### workflows

| Column | Type |
|---|---|
| id | text |
| name | text |
| slug | text |
| description | text |
| category | text |
| money_impact_type | text |
| value_level | text |
| risk_level | text |
| approval_mode | text |
| trigger_type | text |
| is_template | boolean |
| is_pinned | boolean |
| created_at | datetime |
| updated_at | datetime |

### workflow_steps

| Column | Type |
|---|---|
| id | text |
| workflow_id | text |
| step_index | integer |
| step_type | text |
| tool_id | text |
| config_json | json |
| approval_required | boolean |
| retry_policy | json |

### workflow_schedules

| Column | Type |
|---|---|
| id | text |
| workflow_id | text |
| schedule_type | text |
| cron_expr | text |
| timezone | text |
| next_run_at | datetime |
| is_paused | boolean |

### workflow_runs

| Column | Type |
|---|---|
| id | text |
| workflow_id | text |
| started_at | datetime |
| ended_at | datetime |
| status | text |
| duration_ms | integer |
| trigger_source | text |
| approval_state | text |
| output_summary | text |
| notification_summary | text |

### workflow_run_steps

| Column | Type |
|---|---|
| id | text |
| run_id | text |
| workflow_step_id | text |
| tool_id | text |
| started_at | datetime |
| ended_at | datetime |
| status | text |
| raw_result_json | json |
| error_text | text |

## Workflow Logging Requirements

Workflows must be logged as first-class operational records, not just as transient UI events.[cite:332][cite:490] Logging is necessary for trust, debugging, approvals, auditability, and understanding whether Flow AI is truly helping the user make or save money.[cite:129]

### Each workflow run should log

- workflow ID and name
- trigger source, such as manual, scheduled, event-based, or Venture Flow generated
- selected use case category
- tools considered
- tools actually used
- start time and end time
- total duration
- approval checkpoints
- final status
- output summary
- notification method used
- error details if any
- user-visible reasoning or explanation when relevant

### Each workflow step should log

- step order
- tool ID
- input summary
- output summary
- duration
- status
- retry count
- error text

### Logging UX requirements

The execution detail view should expose logs in a readable way, including task description, tools used, timestamps, duration, notifications sent, and approval events.[cite:332] This should align with the broader task inbox and detail-view direction already established for Flow AI.[cite:332]

### Recommended event fields

| Field | Purpose |
|---|---|
| run_id | Unique run identifier |
| workflow_id | Workflow reference |
| source_context | Manual, Scheduled, Signal, Venture Flow, etc. |
| use_case | Marketing, Stocks, App Ideas follow-up, Presentations, etc. |
| tool_candidates | Tools available at decision time |
| tool_selection_reason | Why a given tool was chosen |
| approval_state | Whether approval was required, granted, or denied |
| run_status | Success, Failed, Partial, Waiting approval |
| output_ref | Optional artifact or message reference |
| notification_ref | Optional notification linkage |
| error_ref | Linked error or diagnostic event |

## API / Service Endpoints

Suggested endpoints:

- `GET /api/workflows`
- `GET /api/workflows/:id`
- `POST /api/workflows`
- `PATCH /api/workflows/:id`
- `POST /api/workflows/:id/run`
- `POST /api/workflows/:id/schedule`
- `GET /api/workflow-runs`
- `GET /api/workflow-runs/:id`
- `POST /api/workflow-runs/:id/approve`
- `GET /api/tools`
- `GET /api/tools/health`
- `POST /api/tools/:id/test`

## Implementation Plan

### Phase 1: Foundations

Build the shell of the Workflows page and move Use Cases and Tools into it.[cite:72]

Deliverables:

- New Workflows top-level nav item
- Tabs: Workflows, Scheduled, Executions, Tools, Use Cases
- Placeholder or seed data for workflows
- Basic workflow list UI
- Filter bar
- Tool registry read view

### Phase 2: Data and wiring

Connect the page to real data sources and existing tool inventory.[file:483][cite:338]

Deliverables:

- Workflow definition storage
- Tool registry mapping
- Integration health states
- Linked workflow-to-tool relationships
- Execution record table and list view

### Phase 3: Run and inspect

Enable running workflows manually and inspecting the results.[cite:332]

Deliverables:

- Run now action
- Execution detail panel
- Step-by-step status display
- Success / failure / partial / waiting approval states
- Output summaries and logs

### Phase 4: Scheduling and approvals

Add recurring automation and safe approval gates.[cite:332][cite:131]

Deliverables:

- Schedule creation and editing
- Scheduled tab
- Approval queue state
- Approve / reject action flow
- Telegram notification support for approvals or outcomes

### Phase 5: High-value starter workflows

Seed the product with workflows tied to the main value goals of Flow AI.[cite:129][cite:485]

Deliverables:

- Marketing starter workflows
- Presentation starter workflows
- Stock research and paper-trading support workflows
- App idea discovery and Telegram digest workflows

## Suggested v1 Starter Workflow Set

| Workflow | Category | Approval | Value |
|---|---|---|---|
| Morning Market Brief | Stocks | Read only / Auto | High |
| Paper Trade Review | Stocks | Approval required for sensitive actions | High |
| Venture Flow Top Ideas to Telegram | App Ideas follow-up | Approval required for Telegram send | High |
| Research to Social Draft | Marketing | Approval required for outbound send | Medium |
| Topic to Deck Outline | Presentations | Approval required for export/share | Medium |
| Daily Research Digest to Telegram | Messaging and Alerts | Approval required | Medium |

## Success Metrics

The Workflows feature should be judged by whether it becomes the main place where useful work gets done.[cite:313][cite:332]

### Product metrics

- Number of workflow runs per week
- Number of scheduled workflows created
- Share of runs completed successfully
- Time saved versus manual execution
- Number of approvals granted / rejected
- Number of workflows with clear money impact tags
- Retention of pinned or frequently reused workflows

### Quality metrics

- Time to understand what a workflow does
- Time to run a workflow from page load
- Failure transparency
- Tool health visibility
- Trust in approval gating

## Risks and Mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| Too generic | Workflows page becomes another tool list | Keep outcome-first grouping and money impact labels |
| Too cluttered | Page becomes hard to scan | Use list-first UI and lightweight filters only |
| False trust in connections | Listed tools may not be healthy | Expose health states and test actions clearly |
| Unsafe actions | High-risk actions could run too freely | Enforce approval model and paper-trading-first policy |
| Weak starter set | Page feels empty or abstract | Seed with high-value workflows tied to revenue or savings |

## Recommendation

The Workflows page should become the operational center of Flow AI. It should unify tools, schedules, executions, and starter use cases into a single system built around real financial and operational value.[cite:129][cite:332]

The strongest v1 direction is to launch with a clean list-based Workflows tab, a real execution history view, visible approval states, and a starter workflow set focused on marketing, presentations, stocks, and app idea generation.[cite:485][file:483]
