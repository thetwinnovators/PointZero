# Workflows — Engine Review & Redesign

Date: 2026-07-17. Grounded in a full code audit of `daemon/src/workflows/**`, `daemon/src/flowtask/**`,
`daemon/src/queue/**`, `src/views/workflows/**`.

## 1. What exists today (short form)

Three partially-connected systems. The **daemon** stores workflow metadata and runs a 60s scheduler that
creates `workflow_runs` rows ('pending') and emits notifications — **it never executes a step**. The
**browser** is the only executor (`workflowExecutor.js`): sequential steps, Ollama for `ai`, MCP/Desktop
Commander tools, Telegram send, approval modal. **FlowTask** is a third system whose "execution" is a
synchronous simulation that marks every checklist item completed without invoking anything. Truth is split
across a static 27-workflow JS array, daemon SQLite, and 3+ localStorage keys.

## 2. Critical flaws

1. **Scheduled runs are stranded**: daemon-created 'pending' runs never transition; nothing consumes them;
   `lastRunAt/lastOutcome` stay null from scheduled fires.
2. **System workflows can never cron-fire**: no seed path sets `cronExpr` → `next_run_at` is null for all;
   every "Scheduled" toggle/string in the UI is cosmetic.
3. **No scheduled AI work happens with the browser closed** (daemon has no LLM access — see cross-app spec).
4. **Simulated-success masking**: `compute` always succeeds; `ai` succeeds with a stub when Ollama is down;
   `send` succeeds with "no Telegram connected"; a **failed** `execute_command` falls through to a simulated
   "executed" success.
5. **`exec` runs the last fenced code block from LLM output** through Desktop Commander, gated only by the
   generic write-tool dialog.
6. Step-type schema mismatch (daemon `search/action/notify` + `toolRef` vs frontend `compute/send/exec` +
   `toolId`); steps stored unvalidated.
7. No retries, no per-step timeouts, no restart recovery (pending/running rows persist forever), no
   duplicate-run guard, notification deep-link `?run=` ignored, editor-created workflows invisible to the
   list UI, `wf_notes_to_tasks` 400s silently (missing `scheduleType`), FlowTask statuses
   'awaiting_approval'/'failed' nearly unreachable.

## 3. Redesign

### 3.1 One canonical rule format — event → conditions → actions

```json
{
  "id": "wf_daily_brief",
  "trigger":    { "type": "cron", "expr": "0 8 * * 1-5", "tz": "Europe/London" },
  "conditions": [ { "field": "market.isOpen", "op": "==", "value": true } ],
  "steps": [
    { "id": "s1", "type": "tool",    "tool": "flowtrade.scorecard_summary", "input": {},
      "timeout_s": 30, "retry": { "max": 2, "backoff_s": 10 }, "on_error": "abort" },
    { "id": "s2", "type": "ai",      "prompt_ref": "daily_brief", "input_from": ["s1"],
      "timeout_s": 120, "retry": { "max": 1 }, "on_error": "continue" },
    { "id": "s3", "type": "approval","message_from": "s2", "timeout_s": 86400, "on_timeout": "abort" },
    { "id": "s4", "type": "notify",  "channel": "telegram", "body_from": "s2" }
  ]
}
```

- Trigger types: `manual | cron | once | event` (event becomes real — §3.3). Conditions are typed field
  comparators evaluated by the engine, never free text ("optimize this workflow" is banned as an instruction).
- Step types collapse to four: `tool` (anything in the daemon registry / MCP), `ai`, `approval`, `notify`.
  The frontend's `read/compute/send/exec` map onto `tool`. **One schema, validated on write** (reject
  unknown types/fields at `POST/PUT /workflows`).
- Every step declares `timeout_s`, `retry {max, backoff_s}`, `on_error: abort|continue|fallback_step_id`.

### 3.2 Daemon becomes the executor

- A `WorkflowExecutor` service claims 'pending' runs (single-writer via
  `UPDATE ... SET status='running' WHERE status='pending'` guard), executes steps through the existing job
  queue + tool registry, writes **per-step records** (`workflow_step_runs`: run_id, step_id, status,
  started/ended, input_digest, output_digest, error), transitions the run, emits the existing
  completed/failed notifications. `ai` steps use the daemon LLM bridge (cross-app spec) — this is the
  piece that makes "scheduled" real.
- Browser keeps: the run modal (now subscribing to run SSE), approvals (an `approval` step parks the run
  'awaiting_approval'; notification deep-link opens the approval — and the `?run=` param gets handled),
  and manual triggering. localStorage execution history is retired; the Executions tab reads
  `GET /workflows/:id/runs`.
- **Boot recovery**: on daemon start, 'running' runs older than a heartbeat window → 'failure'
  (error "daemon restart"); 'pending' older than 24h → 'cancelled'.

### 3.3 Event triggers (make the dead enum real)

Minimal daemon event bus (see cross-app spec): modules publish typed events —
`trade.position_closed`, `trade.breaker_tripped`, `money.large_transaction`, `venture.sprint_complete`,
`media.job_done`. A workflow with `trigger.type='event'` subscribes by event name + optional condition on
the payload. This is also the sanctioned **cross-app write path**: apps react to each other via workflows,
never by calling each other's mutators directly.

### 3.4 Safeguards (hard rules)

```
WHEN a run is requested AND the same workflow already has an active run   THEN reject (one active run per workflow)
WHEN a workflow has fired ≥ 6 times in 60 min                             THEN auto-disable + notify (runaway guard)
WHEN an event-triggered workflow would emit the event type it subscribes to THEN reject at save time (cycle check)
WHEN an ai step's output would be executed as code                         THEN require an explicit approval step
                                                                            AND an allowlisted interpreter — no default path
WHEN a step's integration is unavailable                                   THEN status 'skipped_no_integration',
                                                                            never fake success; run outcome = 'partial'
```

Honest outcomes: `success | partial | failure | cancelled`. The run modal shows skipped/failed steps as such.

### 3.5 FlowTask disposition

FlowTask's simulated execution is misleading. Either (a) fold it into workflows — a task = a one-step or
checklist workflow with a `once|cron` trigger, keeping its calendar/inbox UI over workflow runs — or
(b) demote it explicitly to a reminder system (no "execution" claims, checklist is manual). Recommendation:
**(a)**; its events-timeline table becomes the per-step log UI pattern for all runs.

### 3.6 Fix list (ordered)

1. Canonical step schema + write-validation; reconcile the 27 seeds; seed real `cronExpr` for scheduled ones.
2. Daemon `WorkflowExecutor` + `workflow_step_runs` + boot recovery + run SSE.
3. Safeguards (§3.4) + honest outcomes; remove all simulated-success fallthroughs.
4. Event bus + event triggers; `wf_notes_to_tasks` fixed (send `scheduleType`).
5. Retire localStorage executions; Executions/Scheduled tabs read daemon; editor-created workflows appear
   in the list (merge daemon rows with seeds).

## 4. Observability guidelines (for any new workflow the AI proposes)

Every proposed workflow must declare: what triggers it, worst-case frequency, which steps write/publish
(and therefore need approval), and what "done" looks like (the artifact/notification). Every run must be
reconstructable from `workflow_runs` + `workflow_step_runs` alone — if a step's effect isn't visible there,
the step logs an output digest. No silent caps, no silent skips.
