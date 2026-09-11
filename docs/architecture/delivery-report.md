# FlowAgent OS — Delivery Report

Against the architecture plan. Updated 2026-09-11, branch `v2-production`.

Per §35, this reports what is **built and running**, not what is designed:
*"Do not claim completion when functionality is mocked, disconnected,
unpersisted, unsafe, or only conceptual."*

## 1. Status by section

| § | | State |
|---|---|---|
| 1–6 | Direction, definitions, separation, loop, architecture, principles | Constraints complied with |
| 7 | FlowAI layer | **Deferred** — existing model layer works; §6.2 says do not disturb it |
| 8 | Flow Orchestrator | **Done** |
| 9 | Planner | **Done** — deterministic |
| 10 | Agent Registry | **Done** — maturity enforced at registration |
| 11 | Agent Contract | **Done** — six capabilities implement it |
| 12 | Tool Registry | **Done** — `connected` only from a real probe |
| 13–16 | Shared records, Goals, Tasks, Events | **Done** |
| 17 | Decision System | **Done** — critic reviews and decisions are written by the loop |
| 18 | Evidence, Memory, Learning | **Done** — candidate → approved lifecycle, autosave policy |
| 19 | Context Graph integration | **Done** — agents propose, the graph's own gate decides |
| 20 | Permissions & Approvals | **Done** — centralised in `guardrails/permissions.ts` |
| 21 | Audit & Observability | **Done** — append-only audit, §21.3 metrics |
| 22 | Domain Agents | **Partial** — Venture built; Money, Trade, Operations still `planned` |
| 23 | Learning Agents | **Done** — Research, Lab, Critic all built |
| 24 | Flow Watch | **Done** — with the attention budget §29 required first |
| 25 | Agent Watch | **Done** — seven tabs, real data |
| 26 | Agent Detail View | **Done** |
| 27 | Task Detail View | **Done** |
| 28 | Vertical Slice | **Done** — end to end, proven by test |
| 29 | Migration | **11 of 12 phases** (Phase 4 deferred) |
| 30–31 | Errors, idempotency | **Partial** — retry counts, attempt ceilings, crash recovery; no idempotency keys for external actions |
| 32 | Testing | **Done** — including §32.8 end-to-end |
| 33 | Guardrails | Complied with |
| 34 | Definition of Done | **Mostly met** — see §6 below |
| 35 | This report | **Done** |
| 36 | Final instruction | Adding an agent is now: define → register → declare scopes → implement contract → test |

## 2. Agent registry — what is actually built

| Agent | Category | Maturity | Built |
|---|---|---|---|
| `flow-orchestrator` | orchestrator | prototype | Yes (coordinates; declines delegated tasks) |
| `flow-research` | learning | prototype | **Yes** |
| `venture-flow` | domain | prototype | **Yes** |
| `flow-critic` | learning | prototype | **Yes** |
| `flow-lab` | learning | prototype | **Yes** |
| `flow-watch` | proactive | prototype | **Yes** |
| `flow-money` | domain | planned | No |
| `flow-trade` | domain | planned | No |
| `operations` | domain | planned | No |

Six of nine, up from one. All six are `prototype`: they run real work and have
not been proven across enough real objectives to claim `active`.
`assertRegistrable` throws on any definition that claims more than it has, so
this table cannot drift into flattery without the daemon failing to boot.

## 3. Each capability is defined by what it refuses

- **Research** reports a dead search as a dead search. Every engine refusing is
  not an empty web, and the two must never render alike — that is the bug this
  system actually shipped. It keeps disagreeing sources and flags unanimity as a
  risk, because an agent that gathers only agreement is a search engine for a
  conclusion someone already reached.
- **Venture** refuses to state a hypothesis with no evidence, and weighs
  disagreement by source reliability rather than counting heads.
- **Critic** is mechanical on purpose. A critic that asks a model "is this
  sound?" inherits the model's agreeableness. Five named checks mean a "proceed"
  says what was verified.
- **Lab** will not design an experiment that cannot fail, and honours a
  `do_not_proceed` review instead of designing around it.
- **Watch** surfaces at most three things a day, deduplicates over 24h, and
  reports what it held back so "quiet" can be told from "filtered".

## 4. The vertical slice (§28)

Proven end to end by `daemon/src/core/__tests__/endToEnd.test.ts`, using the
real store, bus, registries, orchestrator and agents:

```
Goal → Plan(4 steps) → Task → Research → 3 evidence records (one disagreeing)
     → Venture → hypothesis → Critic → review → Lab → experiment
     → approval request → approve → outcome → lesson → Agent Watch
```

**Only the network is stubbed.** A test that depends on a third party's CAPTCHA
fails for reasons having nothing to do with this code — which is not
hypothetical: that is exactly what blocked the live run.

**Live status:** the same slice run against the daemon reaches Research and
blocks, because SearXNG's engines are CAPTCHA-blocked upstream and survive a
container restart. The pipeline is correct; the web is refusing. Agent Watch
reports it as *"Search is not working — every engine refused"*, which is the
right answer.

## 5. Three bugs found by running it

- A **blocked run was recorded as failed**, so Agent Watch showed Flow Research
  as errored while the fault was a dead tool. Runs now carry `blocked`, and only
  `failed` marks an agent as erroring.
- A **memory-promotion approval halted a four-step plan**. Wrong twice: it
  stalls work, and it spends attention on a question that did not need answering
  now. Approvals are now blocking or not.
- **Venture's threshold failed at its own documented boundary** —
  0.6/0.6/0.3 gives a contradicting share of 0.39999999999999997, which is not
  `>= 0.4`, and the wrong side of that line is "pursue".

## 6. Definition of Done (§34) — what is and is not met

Met: FlowAI separated from the orchestrator; multi-step work; explicit plans;
registry-driven routing; persistent tasks; traceable events; recorded agent
runs; approval pause and resume; visible recoverable errors; replanning; one
shared contract; derived agent status; evidence distinct from memory; decisions,
outcomes and lessons as first-class records; critic review; measurable
experiments; policy-aware memory promotion; provenance preserved;
`/agent-watch` on real state with agent and task detail; centralised
permissions; real-money trading disabled; risk policy unchangeable by agents;
Flow Watch cannot execute; no chain-of-thought exposed; attention budget.

**Not met:**

1. Four domain modules (Money, Trade, Operations) are not migrated — §34 asks
   that "existing modules are migrated or adapted".
2. No idempotency keys for external actions. Nothing external runs yet, so
   nothing can double-fire, but §31 wants this before background execution.
3. Flow Watch runs only on demand — there is no scheduler driving it.

## 7. Known limitations

1. **No background driver.** Planned work advances only when something calls
   `advance`. There is no loop turning the crank.
2. **Live web search is blocked upstream.** Not a code fault, and not fixable
   from here.
3. `os_tasks` remains separate from the existing `flow_tasks`; the translation
   layer exists and is unused.
4. Goals have an API but no UI.
5. Flow Watch watches the system's own health, not external sources, and says
   so rather than implying otherwise.

## 8. Tests

| Suite | Result |
|---|---|
| Daemon | **1172 passed / 1172** (84 files; 293 in `core/`) |
| Frontend | 2266+ passed; **20 pre-existing failing files**, unchanged |

The frontend failures were verified pre-existing by checking out `3be3e83` into
a separate worktree and diffing the failing-file lists. The set introduced by
this work is empty.

## 9. Recommended next steps

1. **A background driver** — a durable scheduler tick that advances runnable
   tasks and runs Flow Watch. Everything else is built; without this the system
   only moves when someone clicks.
2. **Migrate Operations**, the cheapest of the three remaining domains, since
   the task system already exists.
3. **Idempotency keys** before anything external runs.
4. **Goals UI**, so the goal a task serves can be set without the API.
