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

# 4. Prioritised roadmap — the five highest-impact items

Ranked by *impact ÷ effort*, weighted toward unblocking trust, because in a decision-support
product every later feature inherits the credibility of the ones before it.

---

### 1. Ladder Forecast (QW-1) — **Now**

**Why first.** It answers the exact question the user had to ask a human. The data is already
computed and the maths already exists; only presentation is missing. Best value-to-effort ratio
in the document.

**Validate first.** That the ETA is honest. All 13 samples in the front-runner lane landed on a
single day — if the projection implies a smooth rate it will be wrong and will destroy trust
faster than showing nothing.

**First experiment.** Static panel on Strategies rendering `getQualificationProgress()` sorted by
blocker count, with the eviction-style funnel and a *range* ("3 weeks at the 45-day rate, or one
active range session"). No LLM. Half a day. Then check after two weeks whether the forecast
matched reality.

---

### 2. Honest Empty States (QW-2) — **Now**

**Why.** This is the trust foundation. While a failed fetch and a genuine zero look the same,
every future automation is unfalsifiable — the user cannot tell whether the agent did nothing
because there was nothing to do, or because it broke. Fixing this is a prerequisite for Groups 2
and 3, not a parallel nicety.

**Validate first.** That the API layer can actually distinguish the states. `.catch(() => setX([]))`
discards the error; confirm status codes survive to the component.

**First experiment.** Fix `WatchlistManager.jsx:178` alone. Force a 502, confirm the panel says
"could not reach the daemon" rather than rendering empty. Then sweep the remaining sites.

---

### 3. Exception Inbox (HV-3) — **Now**

**Why.** It converts scattered latent defects into a worked queue, and the notification substrate
(`notification_alerts`, `notification_policies`, delivery channels) already exists. It would have
surfaced the permanently-locked `momentum_breakout` lane and the 11-day autopilot gap.

**Validate first.** Whether recommended actions can be genuinely precomputed. An inbox of
un-actionable observations becomes a graveyard within two weeks.

**First experiment.** Ship with exactly three exception types drawn from real confirmed defects:
lane-can-never-promote, strategy-produced-no-signals-in-30-days, workflow-run-failed. Each with a
concrete next action. Measure: are items resolved or ignored?

---

### 4. Single-Source Derived State (QW-3) — **Now**

**Why.** The v4/v5 contradiction had the user believing autopilot was live for 11 days while it
placed nothing. Confident wrongness is the most damaging failure a decision-support product can
have, and this class of bug is structural — it recurs wherever a derived number is computed twice.

**Validate first.** How many gating numbers are currently computed in more than one place. Audit
before building.

**First experiment.** A parity test asserting that for every strategy, the Strategies-page
promoted count equals the count derived from `getEffectiveEntries()`. Extend to every ladder and
risk number. Cheap, and it fails loudly.

---

### 5. Quick-Fill (QW-4) — **Next**

**Why.** The highest-volume manual-effort saving, and it improves *consistency* — which is the
input quality that HV-1 (compare), HV-7 (search) and AG-3 (pipeline) all depend on. Deterministic
retrieval delivers most of the value with no LLM cost, so it sidesteps the 4096-token ceiling
entirely.

**Validate first.** Whether nearest-record retrieval is accurate enough on a corpus this small.
With ~12 venture items, similarity may be too noisy to be useful — test before building UI.

**First experiment.** Offline: for each existing venture idea, retrieve its 3 nearest neighbours
and manually score whether their field values would have been correct prefills. If hit rate is
below ~60%, defer — the anchoring risk outweighs the keystroke saving.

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
