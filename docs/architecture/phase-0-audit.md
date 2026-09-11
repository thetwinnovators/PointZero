# Phase 0 — Repository and Architecture Audit

Inspected 2026-09-10 against `v2-production` @ `344fd36`. This is a map of what
**exists**, not of what is planned. Every row was read, not inferred.

## 1. Runtime boundaries

| Boundary | Location | Owns |
|---|---|---|
| Daemon (Node, tsx, Fastify) | `daemon/src/` | All persistence, schedules, external I/O, domain services |
| Frontend (React, Vite) | `src/` | UI, localStorage-only view state, MCP client |
| Desktop shell | Electron wrapper | Window + launcher only |

The daemon is the only writer of durable state. The frontend holds
localStorage, which is **per-origin/port** and has been lost before by serving a
different build on the user's port.

**Consequence for this migration:** the FlowAgent OS runtime belongs in
`daemon/src/core/`, not `src/core/`. The plan marks its paths "suggested"; §6.3
says prefer existing conventions. Agent Watch UI goes in `src/agent-watch/`.

## 2. Persistence map

One SQLite file per domain under `~/.flowagent/`, each opened by its own service
in `daemon/src/server.ts`:

| File | Service | Contents |
|---|---|---|
| `flow-trade.db` | `FlowTradeModule` | positions, signals, scorecard, scorecard_trades |
| `flow-memory.db` | `MemoryService` | durable memory records |
| `venture-intel.db` | `VentureIntelService` | signals, clusters, problems, solutions, recommendations, outcomes, audit |
| `learning-graph.db` | `LearningGraphService` | graph nodes, edges, evidence, event log |
| `knowledge.db` | `KnowledgeService` | documents, folders |
| `jobs.db` | task + venture flow | `flow_tasks`, `flow_task_runs`, `flow_task_checklist_items`, `flow_task_events`, `venture_flow_items` |
| `agent-memory.db` | agent memory | agent-scoped memory |
| `producers.db` / `research.db` | producers | observation dedup, research cursors |
| `schedules.json` | `DurableScheduler` | `lastRunAt` per background job |

**Migration convention in use** (`daemon/src/flowtask/db.ts`): a `TABLES` array
of `CREATE TABLE IF NOT EXISTS`, an `INDEXES` array, and a `MIGRATIONS` array of
`ALTER TABLE … ADD COLUMN` executed in `try/catch` — SQLite raises "duplicate
column name" when already applied. No `user_version` stepping. New core tables
must follow this.

## 3. What the target architecture already has

This is the most important finding: **most of §13's records exist in some form.**
§6.1 forbids adding a new abstraction where an existing one can be adapted.

| Target concept | Exists as | Verdict |
|---|---|---|
| Tasks | `daemon/src/flowtask/` — `FlowTask`, `FlowTaskRun`, `ChecklistItem`, `TaskEvent`, persisted, scheduled, with routes | **Adapt.** Real and in use. |
| Agent runs | `FlowTaskRun` | **Adapt** — needs `agentId`, `toolsUsed`, `permissionChecks`. |
| Events | `flow_task_events` (run-scoped only) | **Extend** — needs a system-wide bus + store. |
| Context Graph | `daemon/src/learning-graph/` — nodes, edges, evidence, append-only event log, provenance, confidence | **Reuse as-is.** Already models §19.4 states (`strengthened`, `weakened`, `contradicted`, `pending_review`, `archived`). |
| Memory | `daemon/src/flow-memory/` | **Adapt** to candidate→approved lifecycle. |
| Evidence | `venture-intel` signals + graph evidence rows | **Adapt.** |
| Permissions | `src/mcp/services/mcpPermissionService.ts` (frontend, MCP-scoped) | **Extract + move** to a daemon-side guardrails service. |
| Tool registry | `src/mcp/` providers + `localMCPStorage` | **Adapt.** Already tracks real connection status. |
| Agent loop | `src/flow-ai/services/agentLoopService.ts` | **Adapt** — single-agent loop, needs registry-driven routing. |
| Approvals | `requiresApproval` boolean on `FlowTask` | **Replace** with `ApprovalRequest` records. |
| Goals | free-text `goal` column on `FlowTask` | **Build.** No first-class record. |
| Plans | `ChecklistItem` (ordered, statused, `toolRef`) | **Adapt** — closest existing thing to `FlowPlanStep`. |
| Decisions / Outcomes / Lessons | — | **Build.** |
| Agent registry | — | **Build.** |
| Audit | per-domain (`venture_intel_audit`) | **Build** a shared one. |
| Agent Watch | — | **Build.** |

## 4. Gaps in the existing task model vs `AgentTask`

`FlowTask` is missing: `assignedAgentId`, `parentTaskId`/`childTaskIds`,
`goalIds` (has free-text `goal`), `objective`, `type`, `requestedBy`,
`priority`, `inputs`/`outputs`, `requiredPermissions`, `approvalRequestId`,
`progress`, `dependencies`, structured `error`.

Status vocabularies also differ:

```
existing: draft scheduled queued awaiting_approval running completed failed cancelled skipped paused
target:   queued planning running waiting_for_approval blocked completed failed cancelled
```

`awaiting_approval` ↔ `waiting_for_approval` and `paused`/`skipped` ↔ `blocked`
need a translation layer, not a destructive rename — existing rows carry the old
values and the scheduler reads them.

## 5. Fragile / business-critical areas

- **Flow Trade autopilot ladder** — prove-first promotion is deliberate. Agents must not touch risk policy, stops, or targets. Real-money execution stays off.
- **Alpaca feed** — dies above 30 subscribed symbols.
- **Ollama context ceiling** — `numCtx = 4096` is a hard VRAM limit on this machine; exceeding it hangs every AI feature. Any orchestrator prompt assembly must respect it.
- **Frontend localStorage** — per-port, easily destroyed.
- **Daemon lifecycle** — runs `tsx` from this worktree via the `FlowAgentDaemon` scheduled task; commits must land on `v2-production` and the daemon restarted to take effect.

## 6. Duplicate / conflicting abstractions found

- Two Flow.AI trees: `src/lib/flowAI/` (43 files, action registry) and `src/flow-ai/` (22 files, agent loop + RAG). Two parallel tool vocabularies already caused a bug where the agent loop could not see Flow.AI actions.
- Task events exist only under a run; there is no system-wide event record.
- Permission logic lives frontend-side, so daemon-initiated work currently bypasses it.

## 7. Migration sequence adopted

Foundation first, in the plan's own order, because everything else depends on it:

1. **Phase 1** — shared contracts (`daemon/src/core/contracts/`)
2. **Phase 2** — persistence + repositories (`flow-os.db`)
3. **Phase 3** — typed event bus + event store
4. **Phase 5/6** — orchestrator, planner, agent + tool registries
5. **Phase 7** — Agent Watch on real runtime state
6. **Phase 8** — Venture Flow vertical slice

Phase 4 (FlowAI boundary) is deferred behind the orchestrator: the existing model
layer works, and §6.2 says not to disturb working functionality without need.
