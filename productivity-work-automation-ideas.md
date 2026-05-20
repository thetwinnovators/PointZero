# Productivity / Work Automations Spec

## Overview

Productivity / Work Automations should be a first-class workflow category inside Flow AI, not a miscellaneous bucket for generic assistant tasks.[cite:332][cite:334] Its purpose is to reduce manual work, keep execution moving, and turn notes, messages, signals, research, and calendar context into structured action.[cite:332]

This category matters because Flow AI is meant to do real work that helps make money or save money directly or indirectly, not just send alerts or display static workflow cards.[cite:129][cite:313] Productivity workflows should therefore be evaluated by how much time they save, how much follow-through they create, and how well they reduce dropped tasks, rework, and decision friction.[cite:334]

## Product goal

The goal of this category is to make Flow AI useful during normal working hours, not only during special workflows like trading reviews or Telegram digests.[cite:332] These automations should help manage inboxes, tasks, priorities, follow-ups, planning loops, and work conversion from idea to action.[cite:332][cite:226]

In practice, this category should make it easier to:

- capture work
- organize work
- prioritize work
- schedule work
- review work
- follow through on work
- log work automatically

## Position in Flow AI

Productivity / Work Automations should sit alongside Marketing, Presentations, Stocks, Venture Flow follow-ups, Messaging & Alerts, and Files & Data.[cite:332][cite:129] Unlike alert-style workflows, these automations should not be defined mainly by their notification output. They should be defined by the operational change they produce: creating tasks, updating task state, organizing a day, preparing a meeting, generating next steps, or creating a work brief.[cite:332]

## Core principles

### 1. Action over notification

A productivity workflow should usually create or update work, not just send a message.[cite:332] Notifications are secondary delivery mechanisms, not the core purpose of the workflow.

### 2. Context awareness

Flow AI should be context aware of its tools, use cases, inbox state, task state, calendar, and recent execution history before recommending or running a productivity workflow.[cite:332][cite:71] The same workflow should behave differently depending on whether the daemon is online, whether calendar access is connected, and whether related tasks already exist.[cite:332]

### 3. Logging by default

Every productivity workflow must create a clear execution record showing what triggered it, what context it used, what it changed, and what outputs it produced.[cite:332] Logging is especially important here because these workflows affect the user's working system directly.

### 4. Human-readable outputs

Outputs should be plain-English and operationally useful. They should read like a competent operator's work product, not like generic AI filler.[cite:381][cite:226]

### 5. Money relevance

Even if a workflow is not directly tied to revenue, it should still connect to savings, speed, follow-through, reduced waste, or better decision quality.[cite:129][cite:313]

## Supported workflow subgroups

| Subgroup | Purpose | Example outputs |
|---|---|---|
| Capture | Turn raw inputs into structured work | Tasks, reminders, tagged items |
| Planning | Build daily and weekly plans | Priority list, day brief, schedule plan |
| Task Management | Maintain clean work state | Rollover, cleanup, status updates |
| Follow-Up | Prevent dropped loops | Reminder, draft reply, action nudge |
| Meeting Prep | Prepare context before time-based work | Agenda, briefing, open questions |
| Review | Reflect and plan next actions | Recap, blockers, next-step summary |
| Research to Action | Convert information into execution | Tasks, briefs, decision options |
| Admin Ops | Handle recurring operational maintenance | Checklists, reviews, system reminders |

## 20 workflow ideas tailored to this setup

### 1. Daily Priority Planner

Collect data from the task inbox, calendar, pinned items, and recent unfinished work, then create a ranked list of the most important actions for the day.[cite:332] Output: top priorities, supporting tasks, and suggested execution order.

### 2. Inbox to Task

Take captured notes, messages, or raw ideas and convert them into structured tasks with title, description, tags, urgency, and optional due date.[cite:332] This workflow should be one of the most frequently used building blocks in the system.

### 3. Calendar Prep Brief

Before the day starts, summarize today's calendar, related tasks, pending preparation work, and items that need review beforehand.[cite:332] Output: a concise prep brief linked to calendar events and task objects.

### 4. End-of-Day Recap

Summarize what was completed, what remains open, what slipped, and what should carry into tomorrow.[cite:332] This creates continuity and reduces restart friction the next day.

### 5. Weekly Review Reset

Create a weekly review covering completed work, unfinished tasks, blockers, new priorities, and recommended focus areas for the next week.[cite:332][cite:334] This should feel like an operator review, not a motivational summary.

### 6. Task Rollover Manager

Find overdue or unfinished tasks and move them forward intelligently by updating due dates, reducing clutter, and grouping related unfinished work.[cite:332] This prevents the task system from becoming stale.

### 7. Follow-Up Reminder Generator

Identify tasks, leads, research items, or conversations that have gone quiet and create follow-up reminders or draft next-step messages.[cite:129][cite:332] This is useful for revenue support and decision momentum.

### 8. Research to Action Plan

Take a research output, summary, or signal digest and turn it into a concrete task list or action plan with categories, priorities, and recommended next steps.[cite:129][cite:332]

### 9. Telegram Message to Task

Convert selected Telegram messages or digests into task items, review items, or notes so inbound information does not stay trapped inside chat.[cite:332] This fits your existing Telegram integration direction.

### 10. Idea to Execution Checklist

Take a rough idea and turn it into a practical checklist with initial steps, dependencies, and recommended next action.[cite:226] This is useful for product, marketing, and research work.

### 11. Meeting Agenda Builder

Create an agenda from related tasks, recent notes, and open decisions before a meeting or review session.[cite:332] Output: agenda sections, discussion points, and unresolved items.

### 12. Meeting Follow-Up Generator

After a meeting, turn notes or a recap into tasks, owners, deadlines, and pending questions.[cite:332] This should reduce the manual work of post-meeting cleanup.

### 13. Work Session Starter

Generate a focused start-of-session brief that answers: what matters now, what dependencies exist, what can be completed in the current time block, and what to ignore.[cite:334] This is a good bridge between planning and execution.

### 14. Decision Queue Builder

Collect unresolved items requiring user input and present them in a compact queue with background context, urgency, and recommendation.[cite:334] This is valuable for approval-based systems and operator workflows.

### 15. Open Loop Detector

Find work that was started but not clearly closed, such as partial tasks, unsent drafts, unfinished reviews, or workflows waiting for approval.[cite:332] Then turn those into actionable review items.

### 16. Project Status Snapshot

Generate a short operational snapshot for a project using current tasks, upcoming deadlines, blockers, and recent changes.[cite:332] This is useful for fast status awareness without opening multiple screens.

### 17. Deadline Risk Watcher

Scan tasks and calendar items for upcoming deadlines with insufficient progress and produce a risk brief with suggested interventions.[cite:332] This helps save time indirectly by preventing deadline failure and last-minute rework.

### 18. File to Task Extractor

Turn notes, markdown docs, research files, or pasted text into tasks, reminders, or follow-up actions.[cite:332] This is useful because much of your working context exists in documents and generated artifacts.

### 19. Admin Checklist Runner

Run recurring operational checklists such as review pending automations, inspect failed runs, verify daemon health, confirm tool connections, and clear work blockers.[cite:332] This supports the operator layer directly.

### 20. Friday Shutdown / Monday Restart

Provide a structured weekly handoff by summarizing what to close on Friday and what to pick back up on Monday.[cite:332] This is especially useful when multiple products and workstreams are active at once.

## High-priority v1 starter set

A strong first version should launch with a smaller set that covers daily usefulness and cross-system leverage.[cite:332]

| Workflow | Why it belongs in v1 |
|---|---|
| Daily Priority Planner | Daily usefulness and high visibility |
| Inbox to Task | Core capture mechanic |
| Calendar Prep Brief | Connects tasks with calendar |
| Research to Action Plan | Bridges insights into execution |
| End-of-Day Recap | Improves continuity |
| Weekly Review Reset | Strong planning loop |
| Telegram Message to Task | Uses existing messaging direction |
| Task Rollover Manager | Keeps system clean |

## Workflow card requirements

Productivity workflows should not appear as static “notification” cards.[cite:332] Each workflow item should show real operational state.

Each workflow card or list row should include:

- workflow name
- one-line purpose
- subgroup
- tools used
- trigger type
- approval mode
- last run
- next run
- latest result
- output type
- log link
- money impact

## Required integrations and dependencies

These workflows should be built to use whatever is actually available rather than assuming every service is connected.[cite:332]

### Relevant context sources

- task inbox
- task detail records
- calendar events
- workflow execution history
- Telegram messages or digests
- notes and markdown files
- memory or saved preferences
- daemon health state

### Example supporting tools

- task creation / update tools
- calendar read tools
- note or file parsing tools
- Telegram read / send tools
- summarization tools
- logging service
- scheduling service

## Data model additions

### productivity_workflow_context

| Field | Purpose |
|---|---|
| id | Context record ID |
| workflow_id | Workflow reference |
| task_refs | Related tasks |
| calendar_refs | Related events |
| message_refs | Related message IDs |
| file_refs | Related files |
| memory_refs | Related memory items |
| created_at | Timestamp |

### productivity_outputs

| Field | Purpose |
|---|---|
| id | Output ID |
| run_id | Workflow run reference |
| output_type | Task list, recap, brief, reminder, checklist |
| summary | Short output summary |
| linked_task_ids | Any tasks created or updated |
| linked_event_ids | Any events referenced |
| destination | Inbox, calendar, Telegram, detail view |
| created_at | Timestamp |

## Logging requirements

Every productivity workflow run should log:[cite:332]

- run ID
- workflow name
- source trigger
- context sources used
- tasks created or updated
- events referenced
- files or notes parsed
- outputs generated
- notifications sent
- duration
- final status
- errors or skipped steps

The execution detail view should make it easy to see what changed in the work system after the workflow completed.[cite:332]

## UX recommendations

The UI should stay plain, compact, and practical.[cite:72][cite:381] Avoid over-designed card galleries and overly decorative status chips. A clean list view with strong filtering and useful detail panels will fit this category better than a visual marketplace.

Recommended filters:

- subgroup
- trigger type
- approval mode
- money impact
- uses calendar
- uses Telegram
- recently run
- has failures

## Suggested phased implementation

### Phase 1: Core capture and planning

Build the most frequently useful workflows first.[cite:332]

Deliver:

- Inbox to Task
- Daily Priority Planner
- End-of-Day Recap
- Task Rollover Manager
- basic logging and execution history

### Phase 2: Calendar and review layer

Add calendar-connected planning and review workflows.[cite:332]

Deliver:

- Calendar Prep Brief
- Weekly Review Reset
- Meeting Agenda Builder
- Meeting Follow-Up Generator

### Phase 3: Messaging and research conversion

Turn external inputs into actionable work.[cite:332][cite:129]

Deliver:

- Telegram Message to Task
- Research to Action Plan
- File to Task Extractor
- Follow-Up Reminder Generator

### Phase 4: Operator intelligence layer

Add context-aware work management workflows that feel more agentic without becoming opaque.[cite:334][cite:71]

Deliver:

- Open Loop Detector
- Decision Queue Builder
- Deadline Risk Watcher
- Project Status Snapshot
- Friday Shutdown / Monday Restart

## Success criteria

This category is working if Flow AI becomes more useful between big workflows, not just during special reports or scheduled alerts.[cite:332] Good signs include more tasks being captured automatically, fewer dropped follow-ups, faster daily planning, and stronger continuity from one work session to the next.[cite:334]

### Success metrics

- number of productivity workflow runs per week
- tasks created automatically from messages or notes
- tasks updated automatically from reviews or recaps
- number of users actions replaced by workflow actions
- reduced overdue task count
- reduced restart friction at the start of the day
- increased use of logs and execution detail views

## Recommendation

Productivity / Work Automations should become one of the highest-priority workflow categories in Flow AI because it creates daily utility, strengthens the inbox and calendar model, and makes the system feel like a real operator rather than a set of static alerts.[cite:332][cite:129]

The best first move is to ship a compact v1 around capture, prioritization, review, and rollover, then expand into calendar prep, follow-up management, and research-to-action workflows.[cite:332]
