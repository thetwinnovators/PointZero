# FlowAgent — Product, Workflow and UX Analysis
### Opportunities for agentic AI, automation and AI-accelerated experience

*Analysis date: 11 August 2026 · Scope: the whole FlowAgent application (60+ routes, daemon, agent tool layer)*

---

## 0. Scope note

This analyses **FlowAgent**, the single-user local-first intelligence workspace in this repo.

The brief was written in reinsurance vocabulary ("prior treaty records", "treaty-related
artifacts", "account context"). FlowAgent has no treaties. That language matches the *TAI
Reinsurance Lifecycle Manager* concept in Venture Flow, so it appears to be template residue.
Mapping used throughout:

| Brief term | FlowAgent equivalent |
|---|---|
| Treaty record | A recurring structured record: venture idea, watchlist symbol, document, task, workflow, transaction |
| Account context | The parent object: topic, venture idea, symbol, folder, money account |
| Treaty artifact | Generated deliverable: PRD, tech spec, discovery report, build kit, content draft |
| Underwriter / analyst | The single operator, wearing one of five hats (§2) |

---

## 1. What the product actually is

FlowAgent is **one person's operating system**, not a team tool. That single fact should govern
every recommendation, and it invalidates most standard enterprise-AI patterns:

- **No multi-tenancy, no auth, no colleagues.** "Assignment" and "routing" have no second human
  to route *to*. Routing means routing between the user and the machine, or between now and later.
- **Local-first.** SQLite (`flow-trade.db`, `knowledge.db`, `jobs.db`, `agent-memory.db`) plus
  localStorage. No cloud fallback, so "degraded" states are common and must be legible.
- **Local LLM, hard ceiling.** `qwen2.5:7b-instruct` at `numCtx: 4096` — raising it overflows VRAM
  and hangs *every* AI feature. This is the single most binding constraint in the product.
- **Already substantially agentic.** 40+ registered tools across `file / system / browser / git /
  code / http / media / document / gdrive / gmail / memory / watchlist`, each carrying a
  `read | write | publish` risk tier, plus a workflow executor, scheduler, task service with
  `requiresApproval`, and a notification policy engine.

**The strategic read: FlowAgent does not need more AI surface area. It needs the agentic
machinery it already has to be trustworthy, legible and self-explaining.** The gap is not
capability. It is confidence.

---

## 2. Primary users — one person, five hats

| Hat | Recurring tasks | Decision points | Friction observed |
|---|---|---|---|
| **Operator** (daily) | Check signals, watchlist, autopilot, positions, money | Trade / don't. Swap a seat. Approve a risk action | Silence is ambiguous — is nothing happening, or is it broken? |
| **Researcher** (weekly) | Topics, documents, search, Flow Map, competitive research | Is this worth keeping? What connects to what? | No cross-record comparison; search does not summarise |
| **Builder** (bursty) | Venture Flow: 6 stages + 10 discovery stages → PRD, tech spec, build kit | Build / park / kill | Long generative runs, no resume, heavy re-entry cost |
| **Publisher** (weekly) | Content drafts, 20 system workflows, social | Publish / revise | Draft quality depends on context the model cannot hold |
| **Maintainer** (as needed) | Daemon health, connections, integrations, system | Restart? Reauth? Investigate? | Failures surface as absence, not as alerts |

### The defining friction, stated plainly

Across every hat, **the product's failure mode and its success mode look identical.** Four
instances confirmed in the codebase and live data on 11 Aug 2026:

1. `WatchlistManager.jsx:178` — `.catch(() => setSwaps([]))`. A 502, an auth failure and "no
   swap proposals" all render as an empty panel.
2. Venture Flow ideas appeared to vanish when the loader fell back to empty localStorage during
   a daemon restart. Data was intact. The empty state could not say "I could not reach the daemon".
3. Autopilot has placed no real capital since **31 July**. The Strategies page said
   *"Proven — real capital, 1 promoted bucket."* Two counters read a stale v4 scorecard row while
   the gate read v5. (Fixed today; the *class* of bug remains.)
4. **The user had to ask a human when autopilot would trade again.** The answer was fully
   determined by data the app already holds: one lane needs 7 more resolved trades. The product
   knew, and did not say.

Item 4 is the thesis of this whole document. **FlowAgent computes far more than it explains.**

---

## 3. Constraints every recommendation must respect

| Constraint | Consequence for design |
|---|---|
| `numCtx: 4096`, VRAM-bound | No feature may assume a long context. Staged generation with per-stage budgets is the only viable pattern (Venture Flow already proves it). |
| Single user | No assignment, no reviewer pools. "Approval" = one person, one click, with enough context to decide in <10 seconds. |
| Local-first, free tier | No paid APIs. SearXNG for web. Everything must degrade offline. |
| Prove-first autopilot | **Never** bypass the validation ladder. Quiet autopilot is a success state, not a bug. Automation may *explain* the ladder, never shortcut it. |
| Alpaca 30-symbol cap | Any automation touching the watchlist is seat-constrained; exceeding 30 kills the whole feed. |
| Deterministic-first house style | Rules where rules suffice; the 7B model only where judgement is genuinely needed. |

---

# GROUP 1 — Quick wins
*Improve the current prototype with limited workflow change*

---

### QW-1 · Ladder Forecast ("when does this trade again?")

1. **Experience name** — Ladder Forecast
2. **Problem** — The prove-first ladder is invisible as a forecast. The user cannot tell whether
   silence means progress, stall or breakage, and must ask a human to interpret the scorecard.
3. **AI/automation behaviour** — Deterministic (no LLM). For each lane compute distance to
   `Limited` (n ≥ 20, expectancy ≥ +0.05R, maxDD ≤ 5R), rank by blocker count, and project an ETA
   from the lane's own 45-day resolution rate. Render the funnel: `30 → not pinned 15 → tenure 14
   → 0 signals 0`.
4. **Trigger / response** — Opening Flow Trade → Strategies renders a "Next to promote" panel:
   *"pattern_rejection × other × range_mean_reversion — 13/20 trades, +0.264R, maxDD 3.5/5.
   Needs 7 more. ~3 weeks at current rate, or one active range session."*
5. **Inputs** — `scorecard` (v5 rows), `shadow_trades` resolution timestamps, `LTD_V5` constants.
   All local. No new integration.
6. **Human review** — None. Read-only forecast. Must be labelled a projection, not a promise.
7. **UI/UX** — Progress-to-promotion card above the Evidence loop, with the funnel as a
   waterfall. Reuse the `getQualificationProgress()` shape that already exists.
8. **Value** — Eliminates the single highest-frequency unanswerable question. Converts "is it
   broken?" anxiety into a countdown. Removes an entire class of support round-trip.
9. **Risk** — ETA is lumpy (all 13 samples in the front-runner lane landed on one day). Must show
   a range and the assumption, never a false date. Expectancy can regress and reset the wait —
   state that.
10. **Effort** — **Low.** The maths exists; only presentation is missing.
11. **Priority** — **Now**

---

### QW-2 · Honest Empty States (silence disambiguation)

1. **Experience name** — Honest Empty States
2. **Problem** — Failure and success render identically. Confirmed in watchlist swaps, Venture
   Flow loading, and every panel using `.catch(() => setX([]))`.
3. **AI/automation behaviour** — Not AI. A shared `useResource` hook returning a discriminated
   state: `loading | ok(empty) | ok(data) | unreachable | unauthorised | stale`. Empty renders
   "nothing to show and here is why"; failure renders a retry with the actual error.
4. **Trigger / response** — Any panel fetch fails → amber strip: *"Could not reach the daemon
   (502). Showing nothing is not the same as having nothing. Retry."*
5. **Inputs** — Existing API error objects. No new data.
6. **Human review** — None.
7. **UI/UX** — One shared component. Three states, never conflated. Audit every `.catch(() =>`
   in `src/` (multiple sites).
8. **Value** — Removes the product's most corrosive UX defect: users cannot trust any quiet
   screen until this is fixed. Prerequisite for trusting *any* automation built later.
9. **Risk** — None material. Discipline problem, not a technical one.
10. **Effort** — **Low** per site, **Medium** to sweep all of them.
11. **Priority** — **Now**

---

### QW-3 · Single-Source Derived State (display/enforcement parity)

1. **Experience name** — One Number, One Source
2. **Problem** — Derived state is recomputed in several places and drifts. The v4/v5 verdict bug
   made the UI advertise real capital for a strategy the gate refused to trade. Two counters, two
   answers, no test catching it.
3. **AI/automation behaviour** — Not AI. Every gating number gets exactly one accessor
   (`getEffectiveEntries()` is the model), plus a parity test asserting *display value == gate value*.
4. **Trigger / response** — CI/test-time. A drift assertion fails the suite rather than the user
   discovering it weeks later.
5. **Inputs** — Existing scorecard/ladder accessors.
6. **Human review** — Code review only.
7. **UI/UX** — Invisible, but every badge should name its basis on hover: *"v5 row, 36 samples"*.
8. **Value** — Prevents the worst failure mode in a decision-support product: confident wrongness.
   The user acted on "Proven — real capital" for **11 days** while nothing traded.
9. **Risk** — None. Reduces risk.
10. **Effort** — **Low**
11. **Priority** — **Now**

---

### QW-4 · Predictive Quick-Fill for Record Intake

1. **Experience name** — Quick-Fill
2. **Problem** — Every new venture idea, document, task and watchlist symbol is typed from
   scratch, though the corpus contains dozens of near-identical prior records.
3. **AI/automation behaviour** — Deterministic-first: on intake, retrieve the 3 nearest prior
   records (token overlap on title/problem, same folder/topic/bucket) and pre-fill wedge, topic,
   tags, folder, symbol bucket and default fields as **ghost text**. LLM only to draft the one
   free-text field, in a single ≤400-token call.
4. **Trigger / response** — User types 5+ characters into a new-idea title → fields populate as
   dismissable suggestions with provenance: *"from 'Reinsurance Lifecycle Manager' (Jun 23)"*.
5. **Inputs** — `venture_flow_items`, `knowledge.documents`, `flow_tasks`, watchlist history.
   All local.
6. **Human review** — Implicit. Suggestions are ghost values; Tab accepts, typing overrides.
   Never silently committed.
7. **UI/UX** — Ghost text + a "3 similar records" chip that expands to show what it copied and
   from where. Provenance is mandatory — an unexplained prefill is worse than an empty field.
8. **Value** — Removes ~60–80% of keystrokes on repeat intake. More importantly it improves
   *consistency*, which is what makes later comparison and search work.
9. **Risk** — Anchoring: a wrong prefill that looks authoritative can propagate. Mitigate with
   visible provenance and never prefilling judgement fields (score, verdict).
10. **Effort** — **Low** (deterministic) / **Medium** (with LLM drafting)
11. **Priority** — **Now**

---

### QW-5 · Missing-Data and Contradiction Detector

1. **Experience name** — Record Health
2. **Problem** — Records go stale or self-contradict silently: a venture idea with a BUILD verdict
   and no PRD; discovery whose core intent restates the request; a watchlist symbol pinned but
   never traded; a document with no folder.
3. **AI/automation behaviour** — Rules engine over each record type, plus the *existing* discovery
   quality checks (`ladderIssues`, `descentIssues`, `breachedAntiGoals`) generalised into a shared
   validator. LLM only for "does this text actually answer this prompt?" checks, one field at a time.
4. **Trigger / response** — On record open and nightly: a Health chip — *"3 issues: no PRD despite
   BUILD; 2 anti-goals unaddressed by the futures wheel; assumptions never revisited (48 days)."*
5. **Inputs** — Record contents + type-specific rule set. No integrations.
6. **Human review** — Each issue is a suggestion with Fix / Dismiss / Snooze. Dismissals persist
   so the same nag never returns.
7. **UI/UX** — Inline severity markers where the problem *is*, not a separate report. FlowAgent
   already does this well in discovery — extend the pattern.
8. **Value** — Catches decay before it reaches a decision. Directly improves data quality, which
   compounds into every downstream AI feature.
9. **Risk** — Alert fatigue. Cap at the top 3 issues per record, and require every rule to be
   dismissible permanently.
10. **Effort** — **Medium**
11. **Priority** — **Now**

---

### QW-6 · Guided Mode for Infrequent Surfaces

1. **Experience name** — "What is this for?"
2. **Problem** — FlowAgent has 60+ routes. Many (Edge Lab, Flow Globe, Money tax year-end,
   Connections use-cases) are visited rarely enough that the user re-learns them each time.
3. **AI/automation behaviour** — Per-surface, a deterministic "state of this screen right now"
   summary composed from live data, plus the 3 actions most often taken here. LLM optional and
   cheap (≤300 tokens) to phrase it.
4. **Trigger / response** — Opening a surface unvisited for 14+ days shows a dismissable header:
   *"Edge Lab — mines resolved trades for patterns. 1,022 shadows, last run 6 Aug. Most useful
   next: re-run the exit study (MFE data grew 38% since)."*
5. **Inputs** — Route visit timestamps (new, tiny table), per-surface data counts, action history.
6. **Human review** — None; informational.
7. **UI/UX** — Collapsible orientation strip, remembers dismissal per surface. Never a modal,
   never a tour.
8. **Value** — Reduces re-entry cost on the long tail of surfaces, which is where a 60-route
   single-user product silently loses its value.
9. **Risk** — Becomes noise if shown too often. Strict 14-day gate.
10. **Effort** — **Low**
11. **Priority** — **Next**

---

### QW-7 · Drafting Support with Grounded Context

1. **Experience name** — Grounded Draft
2. **Problem** — Draft quality is limited by what fits in 4096 tokens. Naive "draft this" prompts
   silently truncate, and the model invents specifics.
3. **AI/automation behaviour** — A retrieval step selects the ≤6 most relevant record fragments
   (budgeted to ~1,200 tokens), then a single generation call with an explicit instruction budget.
   Cite which fragments were used.
4. **Trigger / response** — "Draft note / reply / summary" → draft appears with a **Sources** strip
   naming the 6 fragments; unsupported claims are flagged.
5. **Inputs** — Local corpus + `agent_memory`. Reuse the Venture Flow staged-generation pattern.
6. **Human review** — Draft is never sent or saved automatically. `gmail.send` is already
   `risk: publish`, so it is approval-gated by construction — keep it that way.
7. **UI/UX** — Side-by-side draft with source attribution. One-click "regenerate without source N".
8. **Value** — Better drafts, and *legible* drafts — the user can verify rather than re-read
   everything.
9. **Risk** — The 7B model will still confabulate. Mandatory: never auto-send; always show sources.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

# GROUP 2 — High-value workflow improvements
*Require product or integration work*

---

### HV-1 · Cross-Record Compare and Summarise

1. **Experience name** — Compare Records
2. **Problem** — Search returns lists. The real questions are comparative — *"how does this idea
   differ from the two I already killed?"*, *"which lanes share this failure?"* — and are answered
   today only by manual reading.
3. **AI/automation behaviour** — Deterministic field-level diff for structured fields (score,
   verdict, wedge, anti-goals), plus one LLM pass per *pair* (not per corpus) to characterise the
   substantive difference in ≤150 tokens.
4. **Trigger / response** — Multi-select 2–3 records → Compare → aligned table of structured
   differences plus a short "what actually differs" paragraph.
5. **Inputs** — Structured record fields; LLM for narrative only.
6. **Human review** — Read-only.
7. **UI/UX** — Column-aligned diff with changed cells highlighted; narrative *below* the table,
   never replacing it.
8. **Value** — Turns the archive into a decision aid. Prevents re-running discovery on an idea
   already killed for a known reason.
9. **Risk** — Pairwise LLM cost grows quadratically. Hard-cap at 3 records.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

### HV-2 · Document Extraction to Structured Capture

1. **Experience name** — Drop-to-Record
2. **Problem** — The extraction primitives exist (`tesseract.js`, `mammoth`, `pdfjs`,
   `visionExtract.js` for money) but are siloed in Money Flow. Elsewhere a dropped PDF is an
   opaque blob.
3. **AI/automation behaviour** — Generalise the money OCR pipeline into a typed extraction
   service: detect document class → apply a per-class field schema → extract with confidence per
   field → propose a structured record.
4. **Trigger / response** — Drop a PDF into Documents → *"Looks like a research paper. Extracted:
   title (98%), authors (91%), claims (3, 72%). Create document record with these fields?"*
5. **Inputs** — Existing OCR/parse libs, per-class schemas, `knowledge.db`.
6. **Human review** — **Mandatory.** Fields below ~85% confidence are highlighted for
   confirmation before the record is written. Never silent-commit an extraction.
7. **UI/UX** — Side-by-side: source page left, extracted fields right, low-confidence fields
   amber and focused first.
8. **Value** — Removes the largest manual data-entry cost in the product and feeds the knowledge
   graph with structured rather than blob data.
9. **Risk** — OCR error propagating into the graph is expensive to unwind. Confidence gating is
   non-negotiable; store the source span for every extracted field so any value can be traced back.
10. **Effort** — **High**
11. **Priority** — **Next**

---

### HV-3 · Exception Inbox with Recommended Next Actions

1. **Experience name** — Exception Inbox
2. **Problem** — Exceptions are scattered: benched lanes, breached anti-goals, failed workflow
   runs, expired integrations, stale assumptions, missing PRDs. Each is discoverable only by
   visiting the right screen.
3. **AI/automation behaviour** — Every subsystem emits typed exceptions to one store. A ranker
   (deterministic severity × recency × blast radius) orders them, and each carries a *precomputed
   recommended action* with a one-click execution path.
4. **Trigger / response** — Home shows *"4 exceptions."* Opening one: *"momentum_breakout ×
   trend_expansion has +0.405R expectancy but maxDD 5.31R — above the 5R ceiling, and maxDD only
   ratchets up. This lane can never promote. → Review ceiling / Reset drawdown basis / Dismiss."*
5. **Inputs** — Existing notification tables (`notification_alerts`, `notification_policies`),
   scorecard, workflow runs, integration health.
6. **Human review** — Every recommended action is a proposal. Execution is one explicit click,
   logged to an audit trail.
7. **UI/UX** — Inbox with severity grouping; each item states *what*, *why it matters*, *what to
   do*. Never a bare error string.
8. **Value** — Converts scattered latent problems into a worked queue. The `maxDD` permanent
   lockout above is a real, currently-invisible defect this would have surfaced weeks ago.
9. **Risk** — Becomes a graveyard if items are not actionable. Rule: no exception type ships
   without a recommended action.
10. **Effort** — **Medium** (the notification substrate already exists)
11. **Priority** — **Now**

---

### HV-4 · Task Routing Between Now and Later

1. **Experience name** — Workload Router
2. **Problem** — `flow_tasks` supports status, checklists, runs, events, `requiresApproval` and a
   scheduler — but with one human there is nobody to assign *to*. The real routing decision is
   **machine-executable now / human-required / defer**.
3. **AI/automation behaviour** — Classify each task on creation into `auto` (all required tools
   are `risk: read|write` and inputs are present), `needs-human` (a `publish` tool, or a judgement
   call), or `blocked` (missing input) — and say which input is missing.
4. **Trigger / response** — Task created → routed automatically, with the reason shown. Auto tasks
   run on the scheduler; needs-human tasks queue in the Exception Inbox.
5. **Inputs** — Tool registry risk tiers, task definition, input availability.
6. **Human review** — The `publish` tier *is* the review boundary — already modelled in the
   registry. Reuse it rather than inventing a parallel policy.
7. **UI/UX** — Three lanes (Running / Needs you / Blocked) with the blocking input named on the card.
8. **Value** — Makes the existing task engine usable. Today its capability exceeds its legibility.
9. **Risk** — Misclassifying a `publish` action as `auto` would be serious. Classification must be
   derived from the registry, never inferred by the model.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

### HV-5 · Operational Dashboard with Workload and Health

1. **Experience name** — Operator Home
2. **Problem** — Daemon health, integration expiry, workflow failures, queue depth and ladder
   progress live on separate screens. The Maintainer hat only engages *after* something breaks.
3. **AI/automation behaviour** — A single computed health model: daemon uptime, feed connectivity,
   scorecard progress, workflow success rate, queue depth, integration token expiry — with
   trend arrows and threshold alerts through the existing notification policy engine.
4. **Trigger / response** — Home renders it. Threshold breach → notification via existing channels.
5. **Inputs** — `jobs.db` (workflow_runs, flow_tasks), flow-trade status, integration metadata.
6. **Human review** — Read-only; alerts are informational.
7. **UI/UX** — Small multiples with 30-day sparklines. Every tile links to the surface that fixes
   it. Anything red must be actionable in one click.
8. **Value** — Shifts maintenance from reactive to scheduled. Prevents silent multi-day outages —
   exactly the 11-day autopilot gap.
9. **Risk** — Dashboards decay into wallpaper. Keep to ≤8 tiles; anything green and stable for 30
   days should be demoted off the screen.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

### HV-6 · Approval Ledger and Audit Trail

1. **Experience name** — Decision Ledger
2. **Problem** — Approvals happen (watchlist swaps, autopilot enable, kill switch, `publish`
   tools) but there is no single answer to *"what did I approve, when, on what evidence, and what
   happened next?"*
3. **AI/automation behaviour** — Append-only ledger capturing actor, action, tool, risk tier, the
   evidence snapshot shown at approval time, and the outcome once known. Deterministic; the LLM
   only writes a plain-English one-line summary per entry.
4. **Trigger / response** — Every approval writes an entry. Ledger is filterable by tier/outcome.
5. **Inputs** — Tool invocations, approval events, subsequent outcome linkage.
6. **Human review** — This *is* the review substrate.
7. **UI/UX** — Timeline with the evidence snapshot expandable inline — crucially, *what the screen
   said at the moment of approval*, so a later-corrected number cannot rewrite history.
8. **Value** — Makes autonomy auditable, which is the precondition for granting more of it. Also
   the honest record for post-mortems: the v4/v5 bug would have shown as "approved on evidence
   that later proved wrong".
9. **Risk** — Ledger growth. Retain evidence snapshots for 12 months, summaries indefinitely.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

### HV-7 · Semantic Search with Answer Synthesis

1. **Experience name** — Ask the Corpus
2. **Problem** — Search is lexical. Questions spanning records ("what have I concluded about
   local-model limits?") require the user to be the retrieval engine.
3. **AI/automation behaviour** — Local embeddings over documents/ideas/journal, hybrid retrieval
   (lexical + vector), then a single synthesis call over ≤6 chunks with mandatory citations.
   Strictly budgeted for the 4096 window.
4. **Trigger / response** — Natural-language query → direct answer + cited records + the retrieved
   set, so retrieval failure is visible as retrieval failure.
5. **Inputs** — Local embedding model, `knowledge.db`, venture items, journal.
6. **Human review** — Read-only, but citations mandatory and "no confident answer" must be a
   supported outcome.
7. **UI/UX** — Answer, then sources, then raw results. Never hide the raw results.
8. **Value** — Turns an accumulating archive from storage cost into compounding asset.
9. **Risk** — Confident synthesis from thin retrieval is the classic RAG failure. Require ≥2
   independent sources before stating a conclusion; otherwise present passages only.
10. **Effort** — **High**
11. **Priority** — **Later**

---

# GROUP 3 — Longer-term agentic capabilities
*Multi-step actions within defined human approval rules*

---

### AG-1 · Proposal-Execution Agent (approval-gated multi-step)

1. **Experience name** — Proposal Runner
2. **Problem** — The agent can call tools, but multi-step work either runs fully autonomously or
   not at all. There is no "plan it, show me, then do it" mode.
3. **AI/automation behaviour** — Agent produces a **typed plan** (ordered tool calls with
   arguments and predicted effects). The plan is rendered for approval. On approval it executes
   step-by-step, halting on any deviation from prediction. Any `publish`-tier step requires
   separate confirmation *at that step*, not blanket up-front approval.
4. **Trigger / response** — *"Prepare the Q3 venture review"* → plan: export 4 reports → build
   deck → draft email (halt for approval) → send (halt again).
5. **Inputs** — Tool registry, risk tiers, record data.
6. **Human review** — Two gates: plan approval, then per-`publish`-step approval. Deviation from
   predicted effect aborts and reports.
7. **UI/UX** — Plan as a checklist with predicted vs actual per step. Live progress. Abort always
   available.
8. **Value** — Converts the existing tool layer from single-shot into genuine multi-step
   autonomy, without ever surrendering the approval boundary.
9. **Risk** — **Highest-risk item here.** Compounding errors; a plan that looks reasonable and
   is wrong. Mitigations: dry-run by default, per-step effect prediction, mandatory halt on
   `publish`, full Decision Ledger capture, and a hard step cap.
10. **Effort** — **High**
11. **Priority** — **Later**

---

### AG-2 · Evidence-Loop Curator

1. **Experience name** — Ladder Curator
2. **Problem** — The validation ladder is correct but slow and passive. Nobody notices a lane
   permanently locked out (the `maxDD` ratchet), a benched lane that has recovered, or a
   structurally dead strategy (ORB was unreachable for weeks due to two bugs).
3. **AI/automation behaviour** — A scheduled agent that audits ladder *mechanics* — not outcomes:
   unreachable lanes, metrics that can never satisfy their gate, lanes with no signal flow,
   regimes never classified — and files exceptions with evidence.
4. **Trigger / response** — Weekly run → *"orb has produced 2 signals in 30 days vs 41 for
   trend_expansion peers — check reachability"*, *"momentum_breakout maxDD 5.31R exceeds the
   ceiling and cannot decrease; this lane is permanently ineligible."*
5. **Inputs** — Scorecard, signals, shadow trades, regime history, gate constants.
6. **Human review** — Findings only. **This agent must never modify gates, statuses or thresholds**
   — that would breach prove-first.
7. **UI/UX** — Feeds the Exception Inbox with the evidence query attached so any claim is checkable.
8. **Value** — Catches structural defects that silently cost weeks. Two such bugs are already
   confirmed in this codebase's history.
9. **Risk** — Must not be allowed to "fix" the ladder. Read-only by construction — enforce with
   tool-tier restrictions, not policy.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

### AG-3 · Research → Venture Pipeline

1. **Experience name** — Signal to Idea
2. **Problem** — Research (topics, signals, documents) and Venture Flow are disconnected. Promising
   signals are promoted to ideas manually, or not at all.
3. **AI/automation behaviour** — Continuous monitor over topics/signals proposing candidate venture
   ideas with pre-filled problem statement, evidence links and a prior-art check against existing
   ideas (including killed ones) so the same idea is not re-litigated.
4. **Trigger / response** — Weekly: *"3 candidates. Strongest: recurring signal across 6 sources,
   no existing idea covers it, nearest prior 'X' was killed for a reason that no longer holds."*
5. **Inputs** — Signals, topics, documents, existing venture corpus.
6. **Human review** — Candidate must be accepted before an idea record is created. Nothing enters
   Venture Flow unreviewed.
7. **UI/UX** — Candidate cards with evidence and explicit "why now / why not already".
8. **Value** — Closes the research→build loop, the product's core value proposition and currently
   its weakest seam.
9. **Risk** — Idea spam. Hard cap of 3 candidates/week and require a prior-art check to pass.
10. **Effort** — **High**
11. **Priority** — **Later**

---

### AG-4 · Self-Healing Maintenance Agent

1. **Experience name** — Caretaker
2. **Problem** — Failures (expired tokens, daemon down, stalled queues, feed disconnects) are
   found by the user, usually late.
3. **AI/automation behaviour** — Monitors health; for a fixed allowlist of **reversible, low-risk**
   remedies (retry a failed workflow run, refresh a token, re-subscribe a feed) it acts and reports.
   Everything else is proposed only.
4. **Trigger / response** — Feed disconnected 5 min → re-subscribe → notify *"reconnected, 1 attempt"*.
   Daemon restart needed → **propose only**, never act.
5. **Inputs** — Health signals, integration metadata, run history.
6. **Human review** — Allowlisted remedies act-then-report; everything else requires approval.
   **Daemon restart is explicitly excluded** — it must remain human-initiated, and only with zero
   open positions.
7. **UI/UX** — Caretaker log in the Decision Ledger: what it did, why, outcome, how to undo.
8. **Value** — Removes the multi-day silent-outage class of failure.
9. **Risk** — Autonomous action during market hours could be harmful. Hard constraints: never act
   while positions are open, never touch execution, never restart the daemon.
10. **Effort** — **High**
11. **Priority** — **Later**

---

# 3.5 Surface deep-dives

*Per-surface analysis of the five areas carrying the most recurring work. Recommendations here
are additional to Groups 1–3 and use the same eleven fields.*

---

## 3.5.1 Flow Trade

**What exists.** Dashboard, watchlist manager with bench scan and swap proposals, trade journal,
activity log, Strategies (evidence loop), Patterns, ML Progress, Settings. Prove-first validation
ladder (shadow → limited 0.35× → full) per strategy × bucket × regime. Scorecard v4/v5, shadow
trade ledger (1,022 rows), Edge Lab, risk stack, kill switch, Alpaca paper execution.

**Friction observed (live data, 11 Aug 2026).**

- The ladder is invisible as a forecast — covered by **QW-1**.
- **The watchlist is structurally frozen.** 30/30 seats used, 15 pinned (SPY, QQQ, IWM, VOO, IVV,
  QQQM, GLD, IAU, GLDM, USO, UCO, IBIT, FBTC, BITB, ARKB). Swaps can only touch the 15 unpinned
  equity seats, and all 15 fired signals in the last 14 days. The swap engine cannot produce a
  proposal — not because the market is quiet, but because the seat budget is fully committed.
- **Regimes are unevenly fed.** Last 30 days of shadows: `range_mean_reversion` 123,
  `no_trade_chop` 94, `trend_expansion` 41, `trend_pullback` 23, `open_drive` **3**. A lane in
  `open_drive` needs 20 samples and is accruing ~3 per month — roughly six months to a verdict.
  Nothing on screen says so.
- **A lane is permanently ineligible.** `momentum_breakout × other × trend_expansion` has +0.405R
  expectancy but `max_dd_r` 5.31 against a 5R ceiling, and that metric only ratchets upward.

### FT-1 · Seat Ledger

1. **Experience name** — Seat Ledger
2. **Problem** — Every watchlist seat is scarce (30 hard cap, feed dies above it), but seat
   *productivity* is invisible. Half the seats are pinned indefinitely with no review prompt.
3. **AI/automation behaviour** — Deterministic. Per seat: signals/30d, shadows/30d, real fills,
   tenure, pinned state, and a productivity rank. Flag pinned seats that have produced nothing for
   90 days as review candidates — never auto-unpin.
4. **Trigger / response** — Watchlist header: *"30/30 seats · 15 pinned · 1 seat produced nothing
   in 90 days (BITB). Review?"*
5. **Inputs** — `watchlist`, `signals`, `shadow_trades`, `positions`. All local.
6. **Human review** — Unpinning is always manual. The pin exists precisely to express intent the
   engine cannot infer.
7. **UI/UX** — Sortable seat table with a productivity column; pinned rows visually distinct and
   exempt from ranking pressure.
8. **Value** — Makes the binding constraint of the whole trading system visible. Explains *why*
   swap proposals are empty, which currently reads as breakage.
9. **Risk** — Productivity is not value: a hedge or benchmark seat legitimately produces no
   signals. Never frame low productivity as waste; frame it as "held for a reason — still true?"
10. **Effort** — **Low**
11. **Priority** — **Now**

### FT-2 · Sample-Velocity Forecast

1. **Experience name** — Time-to-Verdict
2. **Problem** — Lanes in starved regimes can never realistically reach 20 samples, and nothing
   surfaces that. `open_drive` accrues ~3 shadows/month.
3. **AI/automation behaviour** — Deterministic. Per lane, compute observed sample velocity over 30
   and 90 days, project time-to-20, and flag any lane whose projection exceeds 6 months as
   *structurally starved* — with the cause (regime rarely classified / few symbols in bucket /
   strategy rarely fires).
4. **Trigger / response** — Strategies page, beside each proving lane: *"~3 samples/month —
   about 6 months to a verdict. Cause: open_drive classified on 3 of 284 shadows."*
5. **Inputs** — `shadow_trades` timestamps by lane, regime classification history.
6. **Human review** — Informational. Any response (widen the regime window, add symbols, retire
   the lane) is a human decision.
7. **UI/UX** — Extends the QW-1 Ladder Forecast panel; starved lanes get an amber marker rather
   than a misleadingly precise ETA.
8. **Value** — Distinguishes "proving" from "will never prove". Prevents indefinite waiting on
   lanes that cannot mathematically arrive.
9. **Risk** — Velocity is noisy on small samples and bursty in practice (13 samples landed in one
   day). Always show a range and the observation window.
10. **Effort** — **Low** (extends QW-1)
11. **Priority** — **Now**

### FT-3 · Journal Lesson Extraction

1. **Experience name** — What This Week Taught
2. **Problem** — The journal records what happened; converting it into a transferable lesson is
   manual and therefore rarely done.
3. **AI/automation behaviour** — Deterministic aggregation first (best/worst lanes, regime hit
   rate, MFE capture gap, exit efficiency), then one budgeted LLM call (≤600 tokens in) to phrase
   the two or three findings the numbers support.
4. **Trigger / response** — Weekly, or on demand: *"Stops were hit within 0.3R of the low on 6 of
   9 losers — stop placement, not direction, cost the week."*
5. **Inputs** — `shadow_trades` with MFE/MAE, `positions`, scorecard deltas.
6. **Human review** — Draft only; the user edits before it is saved to the journal.
7. **UI/UX** — Weekly card in the journal with every claim linked to the trades that produced it.
8. **Value** — Turns an append-only log into compounding insight — the stated purpose of Edge Lab,
   currently under-used.
9. **Risk** — A 7B model will over-generalise from small samples. Require a minimum n per claim and
   attach the supporting trades so any claim is checkable.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

## 3.5.2 Venture Flow

**What exists.** 12 ideas. Six-stage pipeline (Problem Deconstruction → Pain Point Map → Solution
Concepts → Feasibility Matrix → Idea Scorecard → Sprint Report), plus a ten-stage Intent-Driven
Discovery (intent ladder, anti-goals, futures wheel, verdict), competitive research via SearXNG,
virtual user testing, PRD, tech spec, Build Kit, and HTML/SVG/PPTX/PDF export.

**Friction observed.**

- **Long generative runs with no resume.** Discovery is ten sequential model calls. A failure at
  stage 8 costs the whole run. The 4096-token ceiling makes staging mandatory, which makes
  checkpointing valuable — the two are the same design problem.
- **Artifacts drift from the verdict.** Discovery produces a reframed request that supersedes the
  original problem statement, but a PRD generated earlier keeps the superseded framing with
  nothing marking it stale.
- **Evidence ages silently.** Competitive research is a point-in-time SearXNG snapshot;
  assumptions are captured and never revisited.

### VF-1 · Resumable Stage Runs

1. **Experience name** — Resume Where It Broke
2. **Problem** — A ten-stage run that fails at stage 8 restarts from zero, wasting the whole
   generation and discouraging re-runs.
3. **AI/automation behaviour** — Persist each stage output on completion with a content hash of
   its inputs. On re-run, replay unchanged stages from cache and regenerate only from the first
   changed or failed stage forward.
4. **Trigger / response** — Re-run after a failure: *"Stages 1–7 unchanged, reusing. Regenerating
   from 8."*
5. **Inputs** — Existing per-stage outputs; add a stage-checkpoint table.
6. **Human review** — Explicit "regenerate all" always available; caching must never be silent.
7. **UI/UX** — The existing stage progress strip gains cached/fresh state per stage.
8. **Value** — Removes the largest single cost in the product's heaviest workflow, and makes
   iterating on one stage cheap — which is what actually improves output quality.
9. **Risk** — Stale cache producing an incoherent document. Hash inputs including the prompt
   version so any prompt change invalidates downstream stages.
10. **Effort** — **Medium**
11. **Priority** — **Now**

### VF-2 · Artifact Coherence Check

1. **Experience name** — Still True?
2. **Problem** — PRD, tech spec and Build Kit are generated from a snapshot. When discovery later
   reframes the request or adds anti-goals, downstream artifacts silently contradict it.
3. **AI/automation behaviour** — Deterministic staleness first (artifact generated before the
   discovery/verdict timestamp), then one cheap LLM check per artifact: does it breach any stated
   anti-goal or contradict the reframed request?
4. **Trigger / response** — Report tab: *"PRD predates the discovery verdict. It scopes automated
   ingestion, which AG-2 (review-team overload) forbids. Regenerate?"*
5. **Inputs** — Artifact + discovery timestamps, anti-goal list, reframed request.
6. **Human review** — Flag only; regeneration is a click, never automatic.
7. **UI/UX** — Staleness badge on each artifact card naming what changed underneath it.
8. **Value** — Prevents building from a superseded brief — the exact failure the Intent-Driven
   Discovery feature exists to prevent, currently reintroduced downstream.
9. **Risk** — False positives on cosmetic edits. Compare against semantic fields (verdict,
   anti-goals, reframed request) only, not the whole document.
10. **Effort** — **Medium**
11. **Priority** — **Next**

### VF-3 · Evidence Freshness and Assumption Review

1. **Experience name** — Ageing Evidence
2. **Problem** — Competitive research and assumptions are captured once and never revisited, yet
   scores and verdicts continue to rest on them.
3. **AI/automation behaviour** — Track evidence age per idea. Past a threshold (say 60 days for an
   active idea), re-run the competitive research query and diff the landscape: new entrants,
   dead links, changed positioning. Assumptions surface as an explicit review checklist.
4. **Trigger / response** — *"Research is 74 days old. Re-running found 2 new competitors and 1
   dead link. 3 assumptions have never been tested."*
5. **Inputs** — SearXNG, stored prior research, assumption list, idea status.
6. **Human review** — The diff is presented; incorporating it and re-scoring is the user's call.
7. **UI/UX** — Evidence-age chip on the idea card; diff view showing added/removed/changed.
8. **Value** — Keeps scores honest. A BUILD verdict resting on year-old evidence is worse than
   no verdict.
9. **Risk** — Re-running research costs time and may return noise. Cap frequency; only for ideas
   in an active state.
10. **Effort** — **Medium**
11. **Priority** — **Next**

---

## 3.5.3 Search — FlowAgent and web

**What exists.** Two modes behind one box (`TopBar.jsx:311`). **Web mode** aggregates 13 sources
(SearXNG, Jina web, Hacker News, Reddit, Wikipedia, YouTube, GitHub, Stack Overflow, Dailymotion,
news, site search) and ranks with six weighted signals — base 0.30, freshness 0.10, intent 0.15,
authority 0.10, feedback 0.15, topicFit 0.20 — plus per-source priors, a diversity penalty, query
intent classification, caching, and a clean article reader. **FlowAgent mode** filters topics and
documents by substring.

**The central finding.** *All* of that intelligence serves external content. The user's own
corpus — 41 documents, 12 venture ideas, the trade journal, workflows, tasks — is searched with a
substring match, and mostly not searched at all. **The learning loop (saves, views, dismisses) and
the topic-fit signal exist and are wasted on the half of the product where relevance matters least.**

### SR-1 · One Ranker, Both Corpora

1. **Experience name** — Rank My Own Work
2. **Problem** — FlowAgent-mode search is a substring filter. A document whose title does not
   contain the query term is invisible, no matter how relevant.
3. **AI/automation behaviour** — Reuse `rank.js` over local records. Map existing signals onto
   local equivalents: base (title/excerpt/tags/content overlap), freshness (updated_at), intent
   (existing classifier), authority → *record type prior*, feedback (opens, edits, saves),
   topicFit (already built). No new model, no new infrastructure.
4. **Trigger / response** — FlowAgent-mode query returns ranked results across documents, topics,
   venture ideas, journal entries and workflows, each labelled by type.
5. **Inputs** — `knowledge.db`, venture items, journal, `flow_tasks`, `workflows`, existing
   ranking config.
6. **Human review** — None; read-only.
7. **UI/UX** — Type-grouped results with the existing tab pattern (Documents / Topics / Ideas /
   Journal). Keep the "why this ranked" affordance the web side already earns.
8. **Value** — The highest-leverage search change available: it makes the accumulated corpus
   findable using machinery that already exists and is already tuned.
9. **Risk** — Weights tuned for web content may misrank local records (freshness matters less; a
   two-year-old spec can be canonical). Expect to re-tune per corpus — keep separate weight sets.
10. **Effort** — **Medium**
11. **Priority** — **Now**

### SR-2 · Corpus Coverage

1. **Experience name** — Search Everything I Own
2. **Problem** — FlowAgent search covers topics and documents only. Venture ideas, the trade
   journal, workflows and tasks — the records carrying the most decision history — are unreachable
   from the search box.
3. **AI/automation behaviour** — A unified local index with a typed record adapter per source, so
   adding a record type is a small registration rather than a rewrite.
4. **Trigger / response** — Query returns hits across every record type with counts per type.
5. **Inputs** — All local stores.
6. **Human review** — None.
7. **UI/UX** — Type filter chips; empty types hidden rather than shown as zero.
8. **Value** — Turns the archive into an asset. Prerequisite for HV-1 (compare) and HV-7 (synthesis).
9. **Risk** — Index staleness. Rebuild on write rather than on a schedule; the corpus is small
   enough (41 documents) that full reindex is cheap.
10. **Effort** — **Medium**
11. **Priority** — **Now**

### SR-3 · Search-to-Save with Provenance

1. **Experience name** — Capture in One Click
2. **Problem** — A useful web result must be manually transcribed into a document or topic, so
   most are lost. The feedback signal only learns from saves, so weak capture also starves the ranker.
3. **AI/automation behaviour** — One click saves a result as a document with the clean article
   text (the reader already extracts it), auto-suggested folder and tags from the existing topic
   vocabulary, and the query that found it recorded as provenance.
4. **Trigger / response** — Save on a result → document created, folder and tags proposed, source
   URL and originating query stored.
5. **Inputs** — `articleReader.js`, folder/tag vocabulary, current topic context.
6. **Human review** — Folder and tags are suggestions, confirmed on save.
7. **UI/UX** — Inline save with a compact folder/tag confirm, not a modal.
8. **Value** — Closes research→corpus, the loop that makes every other search improvement compound.
   Also feeds the feedback signal, improving ranking over time.
9. **Risk** — Corpus bloat. Encourage saving the extract rather than the whole page, and dedupe on URL.
10. **Effort** — **Low**
11. **Priority** — **Now**

---

## 3.5.4 My Documents

**What exists.** 41 documents across 7 folders. Upload or paste, folders, multi-select move,
tags (`tags_json`), share, and per-document **on-demand LLM summary** with a `summaryStatus`
pending state. Search over title, excerpt and tags.

**Friction observed.** Summarisation is manual and per-document, so most documents have none.
Tags are hand-typed, so vocabulary drifts and tag search decays. Filing is manual. There is no
synthesis across documents — 41 related documents cannot answer a question jointly.

### DOC-1 · Ingest Enrichment

1. **Experience name** — Enrich on Arrival
2. **Problem** — Summary, tags and folder are all manual and therefore usually skipped, which
   degrades every later retrieval.
3. **AI/automation behaviour** — On ingest, run a budgeted chain: extract text (existing libs) →
   propose folder (nearest-neighbour over existing folders) → propose tags from the **controlled
   vocabulary already present in the corpus** → generate summary in one ≤800-token call. Each
   field carries a confidence.
4. **Trigger / response** — Drop a file → *"Filed under Research · tags: local-models, evaluation ·
   summary generated. Confirm."*
5. **Inputs** — Document text, existing folders and tag vocabulary, Ollama.
6. **Human review** — One confirm step covering all three proposals; nothing is written unconfirmed.
7. **UI/UX** — Single confirm strip on the upload card, each field individually editable.
8. **Value** — Makes enrichment the default instead of the exception. Directly improves SR-1/SR-2
   retrieval quality, since tags and summaries are ranking inputs.
9. **Risk** — Tag drift if the model invents new tags freely. Constrain to the existing vocabulary
   plus at most one new tag per document, requiring confirmation.
10. **Effort** — **Medium**
11. **Priority** — **Now**

### DOC-2 · Multi-Document Synthesis

1. **Experience name** — Answer From My Folder
2. **Problem** — Questions spanning several documents require reading all of them.
3. **AI/automation behaviour** — Select a folder or a document set → retrieve the most relevant
   passages under a strict token budget → one synthesis call with mandatory per-claim citation.
   Refuse to answer when retrieval is thin rather than guessing.
4. **Trigger / response** — *"What do these 6 documents agree and disagree on?"* → thesis, points
   of agreement, contradictions, each citing document and passage.
5. **Inputs** — Document text, local embeddings or lexical retrieval, Ollama.
6. **Human review** — Read-only; citations mandatory.
7. **UI/UX** — Answer, then per-claim citation chips that scroll to the source passage.
8. **Value** — The highest-value use of an accumulated corpus, and the reason to keep enriching it.
9. **Risk** — Classic RAG over-confidence with a 7B model. Require ≥2 sources per claim; present
   passages without a conclusion when that bar is not met.
10. **Effort** — **High**
11. **Priority** — **Later**

---

## 3.5.5 My Topics

**What exists.** Topic pages with tabs (All / Videos / Articles / PDFs / Posts / Saved), generated
covers, seeded topics carrying `relatedTopicIds`, `toolIds` and `conceptIds`, saved content per
topic, and `topicContext.js` — which derives per-topic search preferences from the search log,
saved content and the seed graph, feeding the ranker's `topicFit` signal (weight 0.20).

**Friction observed.** A topic is a *container* the user must fill and revisit. It does not report
what changed, does not connect to documents or venture ideas as first-class edges, and goes stale
without saying so. The `topicContext` learning is real but invisible — the user cannot see what
the system has learned about a topic or correct it.

### TOP-1 · Topics as Living Briefs

1. **Experience name** — What Changed Here
2. **Problem** — Returning to a topic after weeks means re-reading everything to find what is new
   or what one previously concluded.
3. **AI/automation behaviour** — Maintain a per-topic brief: what was added since last visit, what
   the saved content collectively says, and open questions. Deterministic change detection; one
   budgeted LLM call to phrase the "state of this topic" paragraph.
4. **Trigger / response** — Opening a topic unvisited for 14+ days: *"9 items added. Two argue the
   opposite of the three you saved in June. Unresolved: which applies at 7B scale."*
5. **Inputs** — Topic content, save/view timestamps, prior brief.
6. **Human review** — Read-only; the user may pin a correction to the brief.
7. **UI/UX** — Brief header above the content tabs, collapsible, with "since 14 June" explicit.
8. **Value** — Converts topics from storage into a maintained position, which is the difference
   between a bookmark folder and an intelligence product.
9. **Risk** — Summarising a contradictory corpus into false consensus. Surface disagreement
   explicitly rather than averaging it away.
10. **Effort** — **Medium**
11. **Priority** — **Next**

### TOP-2 · Typed Links Across Records

1. **Experience name** — Connected Records
2. **Problem** — Topics, documents and venture ideas are separate islands. A document informing an
   idea, or a topic that spawned it, is recorded nowhere — despite the product's stated intent
   that edges carry typed semantics, weight, evidence and recency.
3. **AI/automation behaviour** — Propose typed edges (`informs`, `contradicts`, `supersedes`,
   `spawned`) from co-occurrence, shared tags and citation, each with evidence and a confidence.
   Deterministic proposal; LLM only to label the relationship type.
4. **Trigger / response** — *"3 documents in Research are cited by the 'Reinsurance Lifecycle'
   idea. Link them as evidence?"*
5. **Inputs** — Documents, topics, venture ideas, tags, search log.
6. **Human review** — Every edge is confirmed before it is stored. Wrong edges poison the graph
   and are expensive to unwind.
7. **UI/UX** — Related strip on each record; edges are removable with one click.
8. **Value** — This is the substrate the Flow Map and the learning loop were designed for. Without
   typed edges the graph is decoration.
9. **Risk** — Automatic linking at scale produces a hairball. Cap proposals, require confirmation,
   and weight edges by evidence rather than mere co-occurrence.
10. **Effort** — **High**
11. **Priority** — **Later**

### TOP-3 · Visible Learned Preferences

1. **Experience name** — What This Topic Learned
2. **Problem** — `topicContext` silently biases ranking per topic. The user cannot see, verify or
   correct what has been inferred — a black-box personalisation loop in a product whose stated
   principle is explainability.
3. **AI/automation behaviour** — Expose the derived context: preferred sources, source types,
   freshness sensitivity, dominant intents — with the evidence count behind each, and allow
   overrides.
4. **Trigger / response** — Topic settings: *"Learned: prefers long-form articles (14 saves),
   deprioritises video (6 dismissals), freshness-sensitive. Override."*
5. **Inputs** — `topicContext.js` output, search log, saves and dismissals.
6. **Human review** — Overrides are user-set and persist over inference.
7. **UI/UX** — Plain-language preference list with counts, each individually resettable.
8. **Value** — Makes the learning loop trustworthy and correctable, matching the product's
   explainable-not-black-box principle.
9. **Risk** — Over-exposing internals can confuse. Show conclusions and evidence counts, not raw
   weights.
10. **Effort** — **Low**
11. **Priority** — **Next**

---

# 4. Prioritised roadmap — the five highest-impact items

Ranked by *impact ÷ effort*, weighted toward unblocking trust, because in a decision-support
product every later feature inherits the credibility of the ones before it.

**Ranking revised after the surface deep-dives (§3.5).** Two findings changed the order. First,
Search already contains a tuned six-signal ranker and a working feedback loop that are applied
only to web content — the largest capability unlock in the product is wiring existing machinery
to the local corpus, not building anything new. Second, Venture Flow's ten-stage discovery has no
resume, which makes the product's heaviest workflow expensive to iterate on. Both outrank
Quick-Fill, which drops to sixth. The trust items (QW-2, QW-3) stay at the top: they are cheap,
and every item below inherits their credibility.

### First move per surface

| Surface | First thing to build | Why this one | Effort |
|---|---|---|---|
| **Search** | SR-1 + SR-2 — run the existing ranker over the local corpus | The ranker, intent classifier and feedback loop already exist and are tuned; only the corpus adapter is missing | Medium |
| **Flow Trade** | QW-1 + FT-2 — ladder forecast with sample velocity | Answers the question the user had to ask a human; maths already computed | Low |
| **Venture Flow** | VF-1 — resumable stage runs | Removes the largest cost in the heaviest workflow and makes per-stage iteration cheap | Medium |
| **My Documents** | DOC-1 — enrich on ingest | Summaries and tags are ranking inputs; without them SR-1 underperforms on documents | Medium |
| **My Topics** | TOP-3 — show what the topic learned | Lowest-effort item in the document, and it makes an already-running black-box loop honest | Low |

---

### 1. Honest Empty States (QW-2) — **Now**

**Why first.** The trust foundation, and it now gates more than it did. While a failed fetch and a
genuine zero look the same, every automation below is unfalsifiable — the user cannot tell whether
the agent did nothing because there was nothing to do, or because it broke. Four confirmed
instances, and the Flow Trade swap panel is currently a live example: it is empty for a legitimate
structural reason (§3.5.1), and the screen cannot say so.

**Validate first.** That the API layer can distinguish the states at all. `.catch(() => setX([]))`
discards the error — confirm status codes survive to the component before designing the UI.

**First experiment.** Fix `WatchlistManager.jsx:178` alone. Force a 502 and confirm the panel says
"could not reach the daemon" rather than rendering empty. Then sweep the remaining sites.

---

### 2. One Ranker, Both Corpora (SR-1 + SR-2) — **Now**

**Why.** The largest capability unlock available, and almost none of it is new construction. A
tuned six-signal ranker, an intent classifier, a diversity penalty and a live saves/views/dismisses
feedback loop already exist — and serve only web results. The user's own 41 documents, 12 venture
ideas, trade journal and workflows are searched with a substring match, or not at all. This is the
clearest instance of the document's thesis: the capability is present, the wiring is not.

**Validate first.** Whether the web-tuned weights transfer. Freshness at 0.10 and the source-prior
table are meaningless for local records, and a two-year-old spec may be canonical rather than
stale. Assume a separate weight set per corpus and confirm on real queries before shipping.

**First experiment.** Adapter for one record type only — documents — feeding the existing
`rank.js`. Run twenty real historical queries against both the current substring filter and the
ranked version, and score which surfaces the intended document higher. If ranking does not beat
substring on a 41-document corpus, the corpus is too small to rank and SR-3 (capture) should come
first instead.

---

### 3. Ladder Forecast (QW-1 + FT-2) — **Now**

**Why.** It answers the exact question the user had to ask a human, using data the product already
holds. Adding sample-velocity (FT-2) also separates "proving" from "will never prove" — an
`open_drive` lane accruing 3 samples a month needs six months to a verdict, and nothing says so.

**Validate first.** That the ETA is honest. All 13 samples in the front-runner lane landed on a
single day; a projection implying a smooth rate will be wrong and will cost more trust than
showing nothing.

**First experiment.** Static panel on Strategies rendering `getQualificationProgress()` sorted by
blocker count, with the funnel and a *range* ("3 weeks at the 45-day rate, or one active range
session"). No LLM. Half a day. Check after two weeks whether the forecast matched reality.

---

### 4. Resumable Stage Runs (VF-1) — **Now**

**Why.** Venture Flow is the heaviest workflow in the product — six pipeline stages plus ten
discovery stages, each a separate model call because the 4096-token ceiling forces staging. A
failure at stage 8 currently discards all of it. Beyond recovery, checkpointing makes iterating on
a *single* stage cheap, which is the mechanism by which output quality actually improves.

**Validate first.** What correctly invalidates a cached stage. Get the hash inputs wrong and the
system either never reuses anything (no benefit) or serves an incoherent mixed-vintage document
(worse than no caching).

**First experiment.** Checkpoint the ten discovery stages only, keyed on a hash of
(prior stage output + prompt version + item fields). Re-run a completed discovery and confirm all
ten replay from cache; then edit one field and confirm exactly the affected stages regenerate.

---

### 5. Ingest Enrichment (DOC-1) — **Now**

**Why.** Summaries and tags are ranking inputs, so this compounds directly with item 2 — SR-1 will
underperform on documents that have neither. It is also the highest-volume manual data-entry cost
in the product, and enrichment at ingest is the only point where the user has context to confirm
it cheaply.

**Validate first.** Whether the 7B model produces a usable summary within the token budget for a
long document. Chunked summarisation at 4096 tokens degrades badly on long inputs — test on the
largest documents in the corpus, not the average.

**First experiment.** Auto-tagging alone, constrained to the existing tag vocabulary, on the 41
documents already stored. Compare proposed tags against the hand-applied ones and measure
precision. Tagging is the cheapest of the three enrichments and the one that most improves
retrieval, so it is the right first test of whether the chain is worth building.

---

**Immediately below the line**, and both still **Now** because they are cheap: Single-Source
Derived State (QW-3) — the parity test that would have caught the v4/v5 drift — and Search-to-Save
(SR-3), which is Low effort and feeds the ranking feedback signal. Quick-Fill (QW-4) drops to
sixth: valuable, but its kill criterion (nearest-neighbour accuracy on ~12 records) is unresolved,
and SR-1 improves retrieval for the same corpus with less anchoring risk.

---

## 5. What I would deliberately *not* build yet

- **Semantic search (HV-7)** — high effort, and the corpus is currently small enough that lexical
  search plus compare (HV-1) covers most of the need. Revisit past a few hundred documents.
- **Proposal Runner (AG-1)** — the most exciting item and the most dangerous. It should not be
  built until the Decision Ledger (HV-6) exists to audit it and Honest Empty States (QW-2) make
  its failures visible.
- **Anything that touches the validation ladder's thresholds.** Quiet autopilot is the design
  working. Automation may explain, forecast and audit the ladder; it must never shorten it.

---

## 6. The one-sentence summary

FlowAgent already has more agentic capability than it has legibility — the highest-return work is
not new intelligence but making the intelligence it already has explain itself, fail visibly, and
keep one honest record of what it did.
