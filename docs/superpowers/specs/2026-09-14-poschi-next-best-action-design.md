# Poschi next-best-action — design

**Date:** 2026-09-14
**Status:** approved for planning
**Scope:** `daemon/src/integrations/poschi/`

---

## 1. The problem

The Poschi Intelligence report currently restates figures Poschi already knows.
Its two recommendation templates fire on trend alone and substitute a metric
name into a fixed sentence:

```
high   | Establish why provider activation fell by changing one thing for a
         randomly chosen group and comparing against a group left alone.
medium | Supply a comparable previous figure for provider retention, which
         currently cannot be called moved or unchanged.
```

Nothing there is specific to Poschi, and the owner's response — *"I don't need
FlowAgent to tell me something POSCHI Intelligence is already telling me"* — is
correct.

What is wanted instead: **"Based on your data, here is what you need to
consider"** — the decisions the data puts in front of the owner, with the
actions under each, and a Claude Code prompt for those a model can execute.

## 2. What exists today, and what is wrong with it

| Where | What it does | Problem |
|---|---|---|
| [`analysis.ts:253`](../../../daemon/src/integrations/poschi/analysis.ts) `recommendationsFrom` | Three branches on `trend` | Generic; not about Poschi |
| [`analysis.ts:189`](../../../daemon/src/integrations/poschi/analysis.ts) `affectedGroupsFrom` | Counts `m.segments.length` | The **only** line that touches segments. Their contents — the cohort structure — are never read |
| [`handoff.ts`](../../../daemon/src/integrations/poschi/reports/handoff.ts) | Four readiness tiers, Claude Code prompts | Sound. Reused, not replaced |

The segment miss is the concrete failure. For `provider_activation` the payload
carries:

```json
{"cohort": "last_30_days",     "rate": 0.42, "n": 318}
{"cohort": "previous_30_days", "rate": 0.61, "n": 294}
```

These are two **different populations of providers**, not the same providers
measured twice. A shift in who registered is on its own sufficient to produce
the 61% → 42% figure with nothing about the product having changed. The report
says "activation fell," which on this evidence is not established.

## 3. Design overview

Two inputs, one engine, three outputs.

```
 Poschi report (validated)          poschi-context.json (owner-supplied)
   metrics, segments,                 surfaces, levers, changes,
   sample sizes, period               instrumentation gaps, constraints
            │                                      │
            └──────────────┬───────────────────────┘
                           ▼
              ┌────────────────────────┐
              │  explanations.ts       │  which of five explanations are LIVE
              │  (report only)         │  — derived from measurement structure
              └───────────┬────────────┘
                          ▼
              ┌────────────────────────┐
              │  decide.ts             │  forks + actions, ranked
              └───────────┬────────────┘
                          ▼
        ┌─────────────────┼──────────────────┐
        ▼                 ▼                  ▼
  report section    recommendations[]    handoff prompts
  (md + pdf)        (contract field)     (existing tiers)
```

The split that matters: **base liveness is a property of the measurement and is
computed from the report alone.** The context file may then *sharpen* a live
branch (dating a mechanism candidate) or *add* liveness to one (an
instrumentation gap). It can never rule a branch out.

That asymmetry is deliberate. A context file is owner-written, will be
incomplete, and will go stale. If it could remove explanations, an out-of-date
file would make the report more confident than the evidence — the exact failure
this integration exists to prevent. It can only ever make the report more
specific or more cautious, so the engine degrades toward honest vagueness rather
than toward false certainty when no file exists or the file is wrong.

## 4. The explanation engine

For any observational metric movement there are exactly five candidate
explanations. `explanations.ts` decides which are live from the report alone.

### 4.1 Composition — the population changed, not the thing

**Live when** the metric's `segments` contain two or more entries whose
discriminator key holds different values, and the `overall` and `comparison`
figures each match one of them. That pattern means the comparison is
cross-cohort.

The discriminator key is drawn from a closed list — `cohort`, `period`,
`window`, `segment` — because guessing at an unrecognised key risks reading a
same-population comparison as a cross-cohort one, which would put a false
default explanation at the top of the section. An unrecognised key yields
`undetermined`, not a guess.

When live under that rule it is marked **default explanation**, not merely
possible: a cross-cohort comparison is a comparison of two different groups
before it is anything else.

**Live as `undetermined` when** segments are absent or their structure is
unreadable. The report then states that it cannot tell whether the comparison
is the same population — never that composition was ruled out.

### 4.2 Mechanism — the thing genuinely got better or worse

**Always live.**

**Upgraded to a dated candidate** when `poschi-context.json` holds a change
whose `levers[].affects` includes this metric and whose `date` falls inside the
measurement window, or within one window-length before it. A change seven days
before a seven-day window is still visible in that window's figures.

When the context file is present and **no** such change exists, the report says
so. That is informative in the opposite direction: nothing shipped that touches
this metric, which makes composition and external more likely.

### 4.3 Measurement — the instrumentation changed

**Live when** the metric's `dataQuality.trackingNotes` is non-empty, or when an
`instrumentationGaps` entry names a surface reachable from this metric via
`levers[].affects` → `levers[].surfaces`.

### 4.4 Noise — the movement is ordinary variation

For a **rate** with sample sizes on both sides, compute the standard error of
the difference of two proportions:

```
se = sqrt( p1(1-p1)/n1 + p2(1-p2)/n2 )
```

**Live when** `|p1 - p2| < 2 × se`. Reported as a multiple of ordinary
variation — *"about 4.8× the variation ordinarily seen at this sample size"* —
never as a p-value and never using the word "significant". It is a magnitude
check, not a hypothesis test, and the rendering must not let a reader mistake
it for one.

**Live as `undetermined` when** the metric is not a rate, or either sample size
is missing. The report states that no variation estimate is available from the
figures supplied.

### 4.5 External — something outside Poschi

**Always live, never ruled out.** Product data cannot see outside itself. It
carries one standing action (find an independent reference series) which will
usually be unavailable, and the report says that plainly rather than omitting
the branch.

### 4.6 Worked example

For `provider_activation` (0.42 vs 0.61, n=318 / n=294):

- **Composition** — live, **default**. Segments are `last_30_days` and
  `previous_30_days`, values match `overall` and `comparison`.
- **Mechanism** — live. Dated candidate iff the context file has a qualifying
  change.
- **Measurement** — not live. No tracking notes for this metric.
- **Noise** — not live. `se = 0.0397`, delta `0.19` ≈ 4.8× ordinary variation.
- **External** — live, residual.

## 5. The context file

`~/.flowagent/poschi-context.json`, authored by Poschi's Claude project using
[`docs/poschi/poschi-context-prompt.md`](../../poschi/poschi-context-prompt.md).

Schema is defined by that prompt and mirrored in `decisions/context.ts`.
Load-time rules:

- **PII gate.** The whole file runs through `scanValue` from
  [`pii.ts`](../../../daemon/src/integrations/poschi/pii.ts) and
  `isForbiddenKey`. One hit refuses the entire file. Owner-written text lands in
  a report that leaves the machine; it gets the same gate as inbound data.
- **A refused or absent file is reported, never silently ignored.** See §9.
- **`changes` merges on `date + what`** rather than replacing, so re-running the
  prompt cannot erase accumulated history.
- **Unknown-valued fields are retained.** `"date": "unknown"` is a usable fact —
  it means the change exists but cannot be correlated with a window.

### 5.1 `changes[].scope` and the causal ceiling

The field that can move the ceiling. Everything Poschi sends is capped at
`correlational` because nobody intervened. A `scope` of `random_N_percent` **is**
an intervention — a controlled experiment sitting unrecorded in the deploy
history.

When a metric's window contains a change with a randomised partial scope whose
levers affect that metric, the engine raises that observation's evidence design
to `quasi_experimental` and records why. It does **not** reach `controlled`: the
rollout was not designed as an experiment, assignment was not verified, and no
pre-registered comparison exists. The report states each of those limits.

This is the only path by which any Poschi finding rises above correlation, and
it is gated on the context file being accurate about rollout scope.

## 6. Actions and ranking

Each live explanation generates two action kinds:

**Diagnostic** — would rule the branch in or out. Derived from the branch type,
needs no context file:

| Branch | Diagnostic |
|---|---|
| Composition | Recompute the earlier period restricted to the segments present in both windows |
| Mechanism | Compare the metric before and after the dated change's date |
| Measurement | Confirm the event definition is unchanged across the window |
| Noise | Widen the window until the sample supports the movement |
| External | Find an independently gathered reference series |

**Remedial** — would act on the branch if true. Comes from `levers` filtered by
`affects`, carrying `kind`, `effort`, `reversible`, `repoPaths`, and any prior
attempt from `changes`.

### 6.1 A third kind: unmeasured changes

A change with a recent `date`, a `null` outcome, and levers affecting this
metric produces its own action: *"You shipped this on 2 September and recorded
no outcome. Measuring it costs nothing new."* It is a diagnostic for the
mechanism branch, and ranks near the top by construction — the intervention has
already happened and the data already exists.

### 6.2 Ranking

Diagnostics and remedials are **ranked separately, never against each other.**
Ranking them together would put diagnostics above everything, since only a
diagnostic settles a branch — and a report that once again answers every
question with "go measure it" is the problem this design exists to fix.

Diagnostics are ranked across all branches and the best one is presented as
*"cheapest thing that separates A from B"*. Remedials are ranked within their
own branch and appear under it.

Both use the same comparator, in sequence:

1. **Branches settled** — a diagnostic eliminating two branches beats one.
   Always 0 for a remedial, so within remedials this is a no-op.
2. **Effort**, as `hours` < `days` < `weeks` < `months`.
3. **`canStageRollout`** — a lever that can go to a random subset can *settle* a
   question, not only act on it.
4. **Reversible before irreversible.**
5. **Not-yet-tried before previously-tried**, with the prior outcome shown.

Ties break on lever id, so ordering is deterministic.

## 7. Rendering

A new section, **"What to consider next"**, placed after Recommendations and
before the Claude Code handoff, in both markdown and PDF, with identical
content and section order — the existing invariant that a property holding in
one format holds in both.

```
### Provider activation: 61% → 42%

This is a comparison between two different groups — 318 providers registered in
the last 30 days, 294 in the 30 before. Not the same providers measured twice.

Three explanations fit this data equally well. Nothing here separates them:
  A. You attracted different providers    (default: the comparison is cross-cohort)
  B. Activation genuinely got worse
  C. Something outside Poschi changed
Ruled out: noise — the move is about 4.8× the variation ordinarily seen at this
sample size. Not applicable: measurement — no tracking changes reported.

Cheapest thing that separates A from B
  Recompute activation for the earlier cohort restricted to the acquisition
  channels present in both windows. If the gap closes, it is A.
                                                      → Claude Code prompt

If A — Review paid acquisition channel mix.   Your call · weeks · reversible
If B — Instrument the onboarding funnel.      Claude Code · days · reversible
       Tried 2026-06: no measurable change.           → Claude Code prompt
```

Business decisions are marked **"Your call"** and carry no prompt. Code
decisions carry one.

## 8. Integration with existing code

**New** (`daemon/src/integrations/poschi/decisions/`):

| File | Responsibility | Depends on |
|---|---|---|
| `explanations.ts` | The five; liveness from the report | report types only |
| `context.ts` | Context schema, load, PII gate, merge | `pii.ts` |
| `decide.ts` | Forks, actions, ranking | both above |
| `render.ts` | Section text, shared by md and pdf | `decide.ts` |

**Changed:**

- `recommendationsFrom` in `analysis.ts` is **replaced** by the flattened ranked
  action list. One engine, not two — a parallel recommendation path would drift,
  which is the bug class that has already bitten this integration twice.
- `handoff.ts` keeps its four tiers unchanged; its prompts gain the lever's
  `repoPaths`, the branch the action sits under, and the `constraints` block.
- `markdown.ts` and `pdf.ts` gain the section. Both must render it or neither
  does.
- The report record gains `decisions` alongside `recommendations`.

**Unchanged:** the ingest gate, the PII rules, the Critic, the approval
fingerprint's field list — the new section is derived from fields already
hashed, so no fingerprint change is needed.

## 9. Honesty properties

These are invariants, each with a test in §11.

1. **No context file renders as a stated absence.** *"No business context is
   configured, so only diagnostic actions could be derived."* Never an empty
   list, never a section that silently shrinks.
2. **A refused context file names the refusal.** A file rejected by the PII gate
   renders differently from one that is absent, and says which fields failed.
3. **Undetermined is not absent.** A branch that cannot be assessed renders as
   *"cannot be assessed, because…"*, never omitted.
4. **The report never says the data picked a branch.** Every fork states that
   the listed explanations fit equally well.
5. **Noise is reported as magnitude, never as significance.** No p-values, no
   "significant", no confidence intervals.
6. **A raised causal ceiling names its own limits.** `quasi_experimental` from a
   staged rollout states that assignment was unverified, the rollout was not
   designed as an experiment, and no comparison was pre-registered.
7. **Prior attempts are shown, not hidden.** A lever tried before carries its
   date and outcome next to the recommendation.
8. **The context file can add or sharpen a branch, never remove one.** Asserted
   directly: the set of live branches computed with any context file is a
   superset of the set computed with none. A stale or wrong file must not be
   able to make the report more confident than the evidence.

## 10. Error handling

| Condition | Behaviour |
|---|---|
| Context file absent | Diagnostic actions only; §9.1 statement |
| Context file malformed JSON | Refuse the file, state the parse error, continue with diagnostics only |
| Context file fails PII gate | Refuse, name the failing field paths, continue with diagnostics only |
| Lever references an unknown surface | Keep the lever, drop the surface link, note it |
| Change references an unknown lever | Keep the change, note the dangling id |
| Metric has no segments | Composition `undetermined` per §4.1 |
| Metric has no sample size | Noise `undetermined` per §4.4 |
| No metrics at all | Section states there is nothing to decide about |

No condition aborts the report. A report that renders without this section is
worse than one that renders with it degraded and says so.

## 11. Testing

Per-explanation liveness: one test each for live, not-live, and undetermined,
using the real example payload where possible.

The arithmetic: the `se` calculation against hand-computed values, including the
`p=0` and `p=1` edges and the `n=0` guard.

Invariants from §9, one test each — the absent-file and refused-file cases
asserting they render **differently**, which is the property that has failed
elsewhere in this codebase.

Ranking determinism: the same inputs produce the same order across runs, and
ties break stably.

Drift: `recommendations` and the decision section derive from one call, asserted
by construction rather than by comparing two outputs.

Render parity: every section present in the markdown is present in the PDF.

## 12. Out of scope

- Model-written strategy prose. Decided separately once the deterministic
  version can be read.
- Automatic execution of any action. Everything remains a recommendation behind
  the existing approval gates.
- Cross-report trend analysis. This reasons about one report at a time.
- Editing the context file from the FlowAgent UI. It is produced by Poschi's
  Claude project and read-only here.
