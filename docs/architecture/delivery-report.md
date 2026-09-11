# FlowAgent OS — Delivery Report

Against `docs/architecture/` plan, 2026-09-10, branch `v2-production`.

Per §35, this reports what is **built and running**, not what is designed. The
plan's own instruction governs the tone: *"Do not claim completion when
functionality is mocked, disconnected, unpersisted, unsafe, or only
conceptual."*

## 1. Status by phase

| Phase | State |
|---|---|
| 0 — Audit | **Done** — `phase-0-audit.md` |
| 1 — Shared contracts | **Done** |
| 2 — Persistence and repositories | **Done** |
| 3 — Event system | **Done** |
| 4 — FlowAI boundary | **Deferred** — see §8 |
| 5 — Orchestrator and Planner | **Done** |
| 6 — Agent and Tool registry | **Done** |
| 7 — Agent Watch | **Done** |
| 8 — Venture Flow vertical slice | **Not started** |
| 9 — Memory/decisions/outcomes/graph | **Partial** — records and memory lifecycle exist; the Context Graph is not yet written to by the OS |
| 10 — Migrate remaining modules | **Not started** |
| 11 — Proactive runtime (Flow Watch) | **Not started** — correctly gated by §29 |
| 12 — Stabilisation | **Partial** — tests green, no perf work |

**The headline: the runtime is real and no domain agent has been migrated onto
it yet.** One end-to-end loop runs — submit, plan, route, check authority,
block or execute, record, replan — but eight of nine agents are declared
`planned`, so in practice the loop currently ends at "no agent can take this
step". That is the truthful state and Agent Watch says so on its front tab.

## 2. Files created

```
docs/architecture/phase-0-audit.md
docs/architecture/delivery-report.md

daemon/src/core/contracts/{ids,goals,tasks,agents,events,approvals,learning,tools,index}.ts
daemon/src/core/store/{db,flowOsStore}.ts
daemon/src/core/events/eventBus.ts
daemon/src/core/planner/planner.ts
daemon/src/core/registry/{agentRegistry,toolRegistry}.ts
daemon/src/core/orchestrator/orchestrator.ts
daemon/src/core/{bootstrap,routes}.ts
daemon/src/core/**/__tests__/*.test.ts          (4 files, 213 tests)

src/agent-watch/AgentWatch.jsx
src/lib/daemon/osApi.js
```

## 3. Files changed

```
daemon/src/server.ts          + 2 imports, + 12 lines wiring the OS
src/App.jsx                   + 1 lazy import, + 1 route
src/components/layout/LeftRail.jsx   + 1 nav entry
```

## 4. Files intentionally unchanged

Every existing module. Nothing routes through the OS yet, so Flow Trade, Venture
Flow, Money Flow, the knowledge base, the producers, the task system and the
Context Graph behave exactly as they did before. This is §6.2 — no blind rewrite
— and it is why the daemon's 1092 tests still pass unmodified.

## 5. Agent registry inventory

| Agent | Category | Maturity | Implementation |
|---|---|---|---|
| `flow-orchestrator` | orchestrator | **prototype** | Yes — coordinates; declines delegated tasks |
| `flow-research` | learning | planned | No |
| `venture-flow` | domain | planned | No |
| `flow-critic` | learning | planned | No |
| `flow-lab` | learning | planned | No |
| `flow-money` | domain | planned | No |
| `flow-trade` | domain | planned | No |
| `operations` | domain | planned | No |
| `flow-watch` | proactive | planned | No |

`assertRegistrable` throws if an agent declares `active`/`validated`/
`restricted`/`deprecated` without an implementation, so this table cannot drift
into flattery without the daemon failing to boot. Understating is permitted;
overstating is not.

## 6. Tool registry and real connection status

Measured live on 2026-09-10 via `POST /os/tools/refresh`:

| Tool | Status | Note |
|---|---|---|
| `web_research` | **connected** | Real probe: asks SearXNG for results, not a heartbeat |
| `knowledge_base` | available | No health check yet |
| `context_graph` | available | `propose_edge` requires approval |
| `task_system` | available | Read-only for `operations` |
| `alpaca_paper` | **unavailable** | Empty agent allow-list, by design |

`connected` cannot be declared by a definition — only granted by a check that
ran. The web-research probe deliberately asks for results because the failure
this system actually hits is SearXNG answering 200 with every engine blocked,
which a liveness check calls healthy.

## 7. What is enforced, not just documented

- **Approved actions are fingerprinted.** The action is hashed at approval time
  and re-checked before execution. Approve "sell 10", execute "sell 1000", and
  the hash differs and the execution is refused.
- **Agents cannot act.** They return proposals; `recordAgentResult` is the only
  thing that enacts any of them. A proposed memory becomes a candidate plus an
  approval request — never durable memory.
- **Autosave is refused** for anything strategic, financial or inferred.
- **Flow Trade and Flow Money have empty writable scopes.** There is nothing for
  them to change. The Alpaca tool has an empty agent allow-list, and a test
  asserts no registered agent can reach it, by name, one at a time.
- **Events and audit are append-only.** No update or delete exists for either in
  the repository layer. Event metadata is redacted on write, because an
  append-only row cannot have a secret taken back out.
- **Illegal task transitions are refused at the write**, not at whichever call
  site remembered to check.
- **Tasks cannot be stranded.** Every exit from a run settles the task, and a
  boot sweep fails anything left running by a dead process.

## 8. Deliberate deferrals

**Phase 4 (FlowAI boundary).** The existing model layer works. §6.2 says not to
disturb working functionality without need, and the orchestrator does not
require a model — the planner is deterministic.

**Planner is rules-based, not model-driven.** Partly principle, mostly this
machine: `numCtx` is capped at 4096 by VRAM, and exceeding it hangs every AI
feature. A planner that needs a model can stall or produce a different shape of
work each run, and plans are what the user reads to understand intent.

**No domain agent migrated.** Registering a shim that forwards to Venture Flow
and calling it `active` would be precisely the fabricated agent activity §33
forbids. The honest move is to leave them `planned` until they are behind the
contract.

## 9. Tests

| Suite | Result |
|---|---|
| Daemon | **1092 passed / 1092** (213 new) |
| Frontend | 2201 passed, 48 failed, 3 skipped |

The 48 frontend failures are **pre-existing**. Verified by checking out
`3be3e83` (the commit before this work) into a separate worktree and diffing the
failing-file lists: 20 files fail at baseline, the same 20 fail now, and the set
introduced by this work is empty.

## 10. Known limitations

1. The loop cannot complete a plan end to end, because no domain agent is
   implemented. It plans, routes, checks authority, and blocks honestly.
2. The OS does not write to the Context Graph yet. `context_graph` is registered
   with `propose_edge` gated behind approval, but nothing proposes edges.
3. `os_tasks` is separate from the existing `flow_tasks`. Merging them would
   mean migrating live rows onto a different status vocabulary; they are bridged
   by `fromLegacyStatus`/`toLegacyStatus` instead, and nothing uses that bridge
   yet.
4. Goals can be created via the API but have no UI.
5. `advance` runs one step per call. There is no background driver, so planned
   work progresses only when something calls it.
6. No performance work. Task and event queries are capped and indexed, but
   nothing has been measured under load.

## 11. Recommended next steps

In order, because each depends on the last:

1. **Implement `flow-research` against the contract**, wrapping the existing
   research producer. It is the first step of the venture template, it has a
   connected tool, and it is the smallest change that makes the loop produce
   something.
2. **Then `venture-flow` and `flow-critic`**, which completes enough of the
   template to reach a real approval request.
3. **A background driver** that advances runnable tasks, so work progresses
   without a UI click.
4. **Context Graph writes**, closing evidence → graph.
5. **Then Phase 8's full vertical slice**, which will at that point be a matter
   of connecting existing parts rather than building new ones.
