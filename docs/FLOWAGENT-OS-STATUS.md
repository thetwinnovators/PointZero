# FlowAgent OS — Status Report

**As of:** 11 September 2026 · commit `003bbaa` · branch `v2-production`
**Source of truth:** live runtime at `GET /os/landscape`, not documentation.
Every number below was read from the running daemon.

---

## 1. Headline status

| | |
|---|---|
| **System health** | ⚠️ **Warning** — 10 tasks blocked |
| **Active goal** | Increase monthly income |
| **Running now** | 0 tasks |
| **Awaiting your approval** | 0 |
| **Blocked** | 10 (9 of them on one cause) |
| **Failed** | 0 |
| **Background driver** | running, not paused |
| **Agents built** | 8 of 9 |
| **Tools connected** | 4 of 6 usable |

**The single thing holding the system back right now:**

> 9 of the 10 blocked tasks read *"The hypothesis is not testable, so there is nothing to design an experiment around."*

These are historical tasks whose evidence was gathered before today's fixes — their research step is already marked complete over thin evidence, so retrying resumes at the blocked step rather than re-gathering. A fresh run of the same shape now completes all four steps.

### Lifetime totals

| Tasks | Count |
|---|---|
| Completed | 18 |
| Blocked | 10 |
| Cancelled | 8 (superseded during today's re-runs) |
| **Total** | **36** |

| Learning | Count |
|---|---|
| Lessons recorded | 5 |
| Outcomes recorded | 5 |
| Memory candidates awaiting approval | 28 |
| Events in the log | 100 |

---

## 2. The design rule everything follows

One idea shapes the whole codebase:

> **Absence and failure must never render identically, and a rule you cannot break beats a rule you remember not to break.**

Concretely:

- An agent cannot claim a maturity it hasn't earned — `assertRegistrable` **throws at boot** if an agent declares `active`/`validated`/`restricted` without a registered implementation. The roster cannot drift into flattery without the daemon failing to start.
- A tool cannot declare itself working. `connected` is granted **only** by a health check that actually ran.
- **`blocked` ≠ `failed`.** Blocked means could not be attempted; failed means attempted and didn't work. An agent is never blamed for a tool being down.
- An agent that writes nothing has `writableScopes: []` — it is not *asked* not to write, it *cannot*.
- Evidence, events and audit are **append-only**. There are no update or delete methods to call.

---

## 3. Agent structure

Nine agents. Eight have real implementations; one is declared but unbuilt and says so.

| Agent | Maturity | Permission | Can write | Tools | Done |
|---|---|---|---|---|---|
| **Flow Orchestrator** | prototype | recommendation | tasks, plans, events, approvals, audit | — | 0 |
| **Flow Research** | prototype | recommendation | evidence, memory_candidates | web_research, knowledge_base, context_graph | 2 |
| **Venture Flow** | prototype | **user_approval** | memory_candidates | web_research, knowledge_base, context_graph | 0 |
| **Flow Critic** | prototype | recommendation | critic_reviews | — | 0 |
| **Flow Lab** | prototype | **user_approval** | experiments | — | 4 |
| **Flow Money** | **planned** | read_only | **nothing** | — | 0 |
| **Flow Trade** | **restricted** | read_only | **nothing** | — | 1 |
| **Operations** | prototype | recommendation | **nothing** | task_system | 1 |
| **Flow Watch** | prototype | recommendation | **nothing** | — | 10 |

### What the labels mean

- **prototype** — runs real work; not yet proven across enough real objectives to claim more. This is the honest label for most of the system.
- **planned** — declared in the architecture, no implementation registered. Flow Money's logic still lives in its own module; registering a shim that forwards to it would be fabricated agent activity.
- **restricted** — available only under strict permission controls. Flow Trade *reads* a trading scorecard and writes nothing.

### Who does what

- **Flow Orchestrator** — plans, routes, records outcomes. The only component that enacts an agent's proposals.
- **Flow Research** — retrieves sources, extracts evidence with provenance, and deliberately keeps reading past the first supporting source so contradictions get recorded.
- **Venture Flow** — frames the problem and forms a hypothesis. **Refuses to state one when evidence is thin** — that refusal is the feature.
- **Flow Critic** — six mechanical checks (sample size, source diversity, disagreement, calibration) so "proceed" means something.
- **Flow Lab** — designs experiments with both success *and* failure criteria, and asks before any of them runs.
- **Flow Watch** — detects signals and changes. Most active agent by completed runs (10).
- **Operations** — reads scheduled jobs and reports health. Writes nothing.

---

## 4. Tools

| Tool | Status | Actions | Reachable by |
|---|---|---|---|
| web_research | available | search | Research, Venture |
| knowledge_base | available | list, read, search | Research, Venture |
| context_graph | available | read, propose_edge | Research, Venture |
| task_system | available | list, read | Operations |
| **poschi** | **not_configured** | — | **nobody** |
| alpaca_paper | unavailable | — | **nobody** |

Two deliberate zeroes:

- **alpaca_paper** has an empty allow-list. Trade execution is not agent-driven, and an empty list is the cheapest way to be certain.
- **poschi** is built and registered but has no `~/.flowagent/poschi.json`. Read-only by construction: no write verb exists in its client, and agents name a *declared resource key* rather than a URL, so they cannot reach an endpoint you haven't written down. PII is stripped on the way in, and the redaction is reported so "no contact details here" can't be misread as a finding.

---

## 5. Workflow

### The two plan shapes the system knows

**Evaluate an opportunity** (`venture_opportunity_evaluation`) — 4 steps

```
Flow Research  →  Venture Flow  →  Flow Critic  →  Flow Lab
gather evidence   frame problem,   review evidence  design a low-cost
from approved     form hypothesis  quality, risks   experiment
sources                                             ⤷ needs your approval
```

Constraints carried by the plan: *no money is spent and nobody is contacted without approval*; *an opportunity with weak evidence is reported as weak, not padded*.

**Answer a question** (`research_question`) — 2 steps

```
Flow Research  →  Flow Research
retrieve and      extract evidence, propose candidate knowledge
compare sources   ⤷ memory promotion needs your approval
```

Anything else runs as a single task with no plan — a one-step plan is ceremony, not clarity.

### Task lifecycle

```
queued → planning → running → completed
                 ↘  waiting_for_approval  ↗
                 ↘  blocked → (backoff) → running
                 ↘  failed  → retry
```

Transitions are enforced by `ALLOWED_TRANSITIONS`; an illegal move throws rather than silently landing.

### The background driver

Work moves without anyone clicking.

| Setting | Value |
|---|---|
| Tick interval | 15 s |
| Max concurrent tasks | 1 |
| Max advances per tick | 3 |
| Backoff after a block | 60 s → 30 min ceiling |
| Stall guard | 3 advances without progress |

Backoff is computed from persisted fields, so a daemon restart does not reset a task's patience. The stall fingerprint deliberately **excludes** the attempt counter — otherwise every retry would look like progress and the guard would never fire.

### The learning chain

```
Task completes → Outcome recorded → Lesson derived → Memory candidate
                                                     ⤷ awaits your approval
```

A lesson carries `supportingOutcomeCount` **separately** from confidence, because "confident from one result" and "confident from twelve" are different claims that must not render identically. Currently: 5 lessons, all single-outcome — anecdotes, and reported as such.

### Approvals

- Fingerprinted at grant time (`fingerprintAction`) and re-checked before execution, so an approved action cannot change between the two.
- `blocksTheTask()` distinguishes blocking from non-blocking — a memory-promotion request doesn't halt a four-step plan.
- Every request carries *why it is being asked*, the expected outcome, and the risks. A prompt that can't say why trains the user to click yes.

---

## 6. Interfaces

**Agent Watch** (`/agent-watch`) — one isometric operations landscape. Every agent as a bot on a platform, a progress bar above one that has work, handoff routes between them, approval beacons, and a live activity rail. Nothing animates unless a stored record says it is happening.

- **Ask** — plain-language questions answered from stored records, with the records cited. No model narrates the runtime: "what have you learned?" has a real answer, and a model given context produces a fluent one whether the records support it or not. Read-only — asking never starts work.
- **New work** — creates a task the Orchestrator plans. Infers the work shape from your wording, shows the step chain and live tool states before you commit, and warns when an objective names no group.

**API** — 23 routes under `/os/*`.

---

## 7. What was fixed today

| Fault | Effect |
|---|---|
| SearXNG asked for `mojeek`/`qwant` — **not enabled in this build** | Every search reported "every engine refused". Now `yandex` + `seznam`, measured 60/60 and 40/40 on subject. |
| Agent searched its own **step instruction** | Asked the web for *"Gather evidence about the opportunity space"*; got a fake-news library guide. Now searches the task subject. |
| Query was a **10-word sentence** | Engines returned Universal Studios Hollywood and a Czech pump manufacturer. Capped at 6 keywords. |
| Hypothesis builder read only the **first sentence** of each article | Subject found 0/3, pain 0/3. Now reads the 2000-char passage: 2/3 and 2/3. |
| **"providers" was not in the actor list** | The central actor of a service marketplace was invisible. |
| Pain patterns expected **third person** | Real writing says *"you are losing clients"*. Second-person patterns added. |
| Health check probed **different engines** than the search used | A green tool over a failing search. |
| Four "answerable" Ask questions **matched nothing** | Regex stems wrapped in `\b…\b` never matched plurals. |

**Result:** the chain now completes end to end — 5 evidence records → testable hypothesis (*"Clients do not come back"*) → critic review → experiment awaiting approval.

---

## 8. Honest assessment

**What genuinely works**

- The contract layer. Maturity gates, permission scopes and append-only stores are enforced, not documented.
- The pipeline completes end to end on a fresh task.
- Failure reporting is specific and actionable rather than generic.

**What is weak**

- **Every agent is `prototype`.** This is a thinking partner, not a proven system.
- **Flow Critic is the weakest link** and carries the most weight. Six heuristic checks will not catch a subtle confound — and "is this correlation or causation?" is exactly what you'd lean on it for.
- **Hypothesis quality is thin.** The latest testable hypothesis has subject `clients` — nearly everyone. Reaching *"independent salon owners with 50+ past clients"* needs evidence naming a narrower group, which the open web does not supply and your own booking data would.
- **No statistics.** FlowAgent reasons over evidence records; it does not compute significance.
- **5 lessons, all single-outcome.** The learning loop closes but has almost no history in it.

**Known gaps**

- No idempotency keys (§31).
- Flow Money not migrated onto the agent contract.
- Poschi connected in code but not configured.

---

## 9. Next

1. **Configure Poschi** — `~/.flowagent/poschi.json` (base URL, credential name, resource paths) and add the token to `connections.json` under `http_named.poschi`. This is the highest-leverage item: your booking data names who has the problem, which is the exact thing the open web could not supply.
2. **Clear the 9 stale blocked tasks** — supersede them, as their evidence predates the fixes.
3. **Strengthen Flow Critic** — it is the guard against confidently wrong conclusions, and the one your Poschi plan leans on hardest.

---

*Generated from the live runtime on 11 September 2026. Test suite: 1,237 passing across 71 daemon files. Core OS: ~9,000 lines across 32 modules, 15 test files.*
