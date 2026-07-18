# Venture Flow — Evaluation Framework Review & Redesign

Date: 2026-07-17. Grounded in a full code audit of `src/venture-flow/**`, `src/views/VentureFlow*.jsx`,
`daemon/src/venture-flow/**`.

## 1. What exists today (short form)

A 6-stage "Innovation Sprint" run in-browser against local Ollama: Problem Deconstruction → Pain Point Map
→ Solution Concepts → Feasibility Matrix (9 fixed criteria, weights summing to 100, model scores 1–10 with
user overrides) → Scorecard (5 pillars × 3 sub-factors, composite /88) → Sprint Report (concept, next-30-days,
assumptions, wedge). Robust JSON-salvage parsing per stage; incremental persistence to daemon SQLite;
zombie-run sweep. Rich UI (sticky-note pain map, radar, drivers/detractors, "Reality Check" audit,
PRD/tech-spec/user-testing generators).

## 2. Critical flaws

1. **The composite score is LLM arithmetic.** Code caps it at 88 and regex-repairs formula text but never
   recomputes from pillar values — the headline number can contradict its own pillars.
2. **Scale bug**: pillar scores are 1–10 but the Scorecard radar uses `fullMark:100`, meters render
   `${score}%` (≤10% fill), and colors use 0–100 thresholds → everything reads danger-red; markdown export
   prints "7/100".
3. **Discovery evidence is silently lost**: `followUpQuestions`/`problemDiscovery` have no DB columns and
   are dropped by the PUT allowlist — the sprint's own "PRIMARY EVIDENCE" survives only until reload.
4. **No comparison, no verdict**: ideas sort by creation date; no build/iterate/park/drop output; no
   park/archive statuses; two unreconciled "feasibility" numbers (stage-4 total /100 vs stage-5 pillar /10).
5. Stage-1 output (who/what/when/where/5-whys + the only evidence array in the model) is generated, stored,
   and **never rendered**. `successSignal` never rendered. Deep Research toggle is inert. Criteria have no
   definitions anywhere — the label is the definition. Zero tests.

## 3. Redesign

### 3.1 Scores computed in code, anchored scales

- `compositeScore = round(Σ pillar.score × pillar.weight / Σweights × 10)` computed in JS from the parsed
  pillar values; the LLM's arithmetic is ignored. Same for the stage-4 total (already in JS — keep).
- Fix the scale rendering (radar fullMark 10, meter `score×10%`, band colors on the 0–10 domain, export "7/10").
- **Anchored 1–10 scale definitions** shipped as data (rendered as tooltips AND injected into the scoring
  prompt so the model scores against the same anchors the user reads):

```
1–2  No evidence it holds / fatal blocker identified
3–4  Weak — significant unresolved doubts, evidence is speculative
5–6  Plausible — mixed evidence, key assumptions untested
7–8  Strong — concrete evidence or working analog, minor open questions
9–10 Proven — direct evidence (users, revenue, working prototype)
```

- **Evidence-required scoring**: each pillar row gains `evidence: [{claim, source: user_discovery|llm|web,
  confidence: low|med|high}]`; the prompt requires ≥1 item per pillar; UI flags scores whose only evidence
  is `llm`-sourced ("unverified assumption" badge). Stage-1's evidence array finally renders (Overview panel).

### 3.2 Verdict rules (explicit, deterministic)

```
GIVEN composite (0–100 normalized), pillar minimums, and evidence coverage:
BUILD     WHEN composite ≥ 70 AND no pillar < 4 AND ≥ 60% of pillar evidence is non-llm
VALIDATE  WHEN composite ≥ 55 AND no pillar ≤ 2      → auto-generate an experiment list from the
                                                        lowest-evidence pillars (testable in ≤ 30 days)
PARK      WHEN composite ∈ [45,55) OR a key assumption is blocked on external timing
DROP      WHEN composite < 45 OR any pillar ≤ 2 with high-confidence evidence against
```

Verdict + rationale (which rule fired, which pillar drove it) is stored on the item and shown on the card.
New statuses: `validated | parked | dropped` join the lifecycle; the daemon `VALID_STATUS` list and the
client agree (also fixes the rejected-`legacy`-status fork).

### 3.3 Three modes

- **Quick scan** (~2 LLM calls): stage 1 lite + scorecard lite → provisional composite ± uncertainty band,
  labeled provisional; for triage before committing to a full sprint.
- **Deep dive**: the existing 6-stage sprint (+ evidence requirements above). "Deep Research" checkbox
  becomes real: a pre-stage web pass (SearXNG/Jina lanes, cross-app spec) whose findings enter stage-1
  evidence with `source: web` + URL — or the checkbox is removed until then. No silent inert toggles.
- **Compare**: portfolio table across selected ideas — normalized composite, per-pillar cells, verdict,
  evidence coverage %, sorted by composite with provisional/uncertain flags. Answers "which of my 9 ideas
  deserves the next 30 days."

### 3.4 Fix list (ordered)

1. Composite computed in code + scale-bug fixes + render stage-1 evidence and `successSignal` (all display/JS).
2. Persist discovery: add `followup_questions_json`, `problem_discovery_json` columns; sync `KNOWN_FIELDS`
   (also un-warn the four ai_* fields); align status lists.
3. Verdict rules + statuses + card badges; Compare view.
4. Anchored scales into prompts + tooltips; evidence-required scoring.
5. Quick-scan mode; Deep-Research wiring (or removal); partial-data display fix (show data alongside
   `model-incomplete` warnings instead of hiding it); dedupe the copy-pasted chart components into
   `ventureFlowShared.js`; delete orphaned VentureScope tree; add extractor tests (the JSON-salvage stack
   is exactly the kind of code that regresses silently).

## 4. AI / voice / context recommendations

- Sprint moves daemon-side once the LLM bridge exists (survives tab close; the 5-min zombie sweep becomes
  unnecessary) — browser keeps streaming progress via SSE.
- `venture.sprint_complete` event (workflows spec) → e.g. auto-notify with verdict + top detractor.
- Voice: "run a quick scan on <idea>" allowed; DROP verdicts are never auto-applied from voice — read back
  and confirm.
- Knowledge-base entry for the Explain feature updated to the real 6-stage taxonomy (it currently describes
  a different five-stage flow).
