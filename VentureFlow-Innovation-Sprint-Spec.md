# Venture Flow → Innovation Sprint
## Full Product & Engineering Spec

**Version:** 1.0
**Date:** 2026-05-26
**Status:** Specification — ready for build
**Owner:** JENO TV
**Replaces:** Existing Venture Flow 25-section run (docs/superpowers/plans/2026-05-18-venture-flow.md)

---

## 0. Decisions locked

| Decision | Choice |
|---|---|
| Replace vs. layer | **Replace** existing 25-section flow |
| Research depth | **Hybrid** — client-side LLM by default, optional "Deep Research" daemon toggle |
| PDF generation | **Daemon-side** — Playwright print-to-PDF |
| Persona selection | **At user-test time** — auto, library, or user-defined picked by the user when they launch the test |

Storage key `fm_vf_items` stays, but the schema is migrated (see §10). Older records render in a degraded "Legacy" mode until rerun.

---

## 1. Mental model

Innovation Sprint = a **virtual design-thinking workshop** Flow.AI runs end-to-end:

```
   ┌────────────────────────────────────────────────────────────────┐
   │                    INNOVATION SPRINT                           │
   │                                                                │
   │  Stage 1   PROBLEM DECONSTRUCTION   (5W1H + root cause)        │
   │  Stage 2   PAIN POINT MAP           (sticky notes)             │
   │  Stage 3   SOLUTION CONCEPT         (1 pain → 1 solution)      │
   │  Stage 4   FEASIBILITY MATRIX       (weighted scoring)         │
   │  Stage 5   IDEA SCORECARD           (5-pillar composite)       │
   │  Stage 6   VISUAL SPRINT REPORT     (charts + export PDF)      │
   │                                                                │
   │  ┌── Optional follow-ups ──────────────────────────────────┐   │
   │  │  • Enhance with Flow.AI   → opens corner chat in-page   │   │
   │  │  • Virtual User Test       → 2 personas → PDF report    │   │
   │  │  • Generate PRD            → PDF + .md                  │   │
   │  └──────────────────────────────────────────────────────────┘   │
   │                                                                │
   └────────────────────────────────────────────────────────────────┘
```

The user submits a Problem. Everything else flows from it.

---

## 2. Stage-by-stage spec

### Stage 1 — Problem Deconstruction (5W1H + root cause)

**Inputs:** `title`, `problemStatement` (existing fields, unchanged).

**Flow.AI deliverable:**

| Field | Description | Output shape |
|---|---|---|
| `who` | Who experiences this problem? Primary user + adjacent stakeholders. Specific, named segments — not "people." | `{ primary: string, adjacent: string[] }` |
| `what` | What exactly is going wrong? Observable behavior + measurable consequence. | `string` (2–4 sentences) |
| `when` | When does this happen? Frequency, triggers, time-of-day/lifecycle stage. | `string` |
| `where` | Where does it happen? Physical context, digital channel, org function. | `string` |
| `whyHow` | Why does it happen / how does the current system fail? This is the root-cause analysis. **Must include a 5-Whys ladder.** | `{ rootCause: string, fiveWhys: string[] }` |
| `evidence` | What signals tell us this is real? Citations if Deep Research is on, otherwise the model's stated reasoning. | `{ claim: string, source?: string }[]` |

**Visual:** A 2×3 grid card layout, each cell a labeled square. The `whyHow` cell expands to show the 5-Whys ladder as a vertical chain.

---

### Stage 2 — Pain Point Map (sticky notes)

**Flow.AI deliverable:**

- 6–10 pain points, each rendered as a **sticky note** in the UI.
- Notes are color-coded by severity (red = critical, yellow = significant, green = nice-to-fix).
- Notes are tagged by category: `[financial | emotional | time | risk | social | productivity]`.

**Data shape:**

```ts
type PainPoint = {
  id: string                // stable, used to link to Stage 3
  title: string             // 4–8 words, sticky-note headline
  description: string       // 1–2 sentences
  severity: 'critical' | 'significant' | 'minor'
  category: 'financial' | 'emotional' | 'time' | 'risk' | 'social' | 'productivity'
  affectedPersona: string   // which `who` segment feels this most
  evidence?: string         // 1 line, only if Deep Research is on
}
```

**Sticky note UI:**

- Tailwind-style hand-drawn feel: slight rotation (`rotate-[-1deg]` to `rotate-[2deg]`), drop shadow, paper texture background.
- Three colors: `bg-rose-200/90` (critical), `bg-amber-200/90` (significant), `bg-emerald-200/90` (minor).
- Top-right corner shows category icon (lucide: `DollarSign`, `Heart`, `Clock`, `ShieldAlert`, `Users`, `Zap`).
- Click a note → highlights the matching solution in Stage 3.

**Layout:** masonry/flex-wrap grid, 3 columns on desktop, 2 on tablet, 1 on mobile.

---

### Stage 3 — Solution Concept Map

**Rule:** Every pain point in Stage 2 must have **at least one** solution targeting it in Stage 3. The renderer enforces this — a missing link triggers a "Regenerate Stage 3" toast.

**Flow.AI deliverable:**

```ts
type SolutionConcept = {
  id: string
  title: string                    // "OneTap Reconciliation"
  pitch: string                    // 1 sentence
  addressesPainIds: string[]       // links to Stage 2 — MUST be non-empty
  mechanism: string                // how it works, 2–3 sentences
  v1Scope: string                  // what we build first, concrete
  successSignal: string            // measurable proof it's working
}
```

**Visual:** A two-column layout — left column is the sticky-note pain map, right column is solution cards. Drawing **SVG arrows** connect each solution card to the pain notes it addresses (use `react-xarrows` or a thin custom SVG layer; reuse if `src/components/Arrow.jsx` exists, else inline).

**Composite block:** below the map, a single "Buildable Concept" summary card combining all solutions into one coherent product description (the v1 the user could actually start building).

---

### Stage 4 — Feasibility Matrix

Keep the weighted matrix from the existing prompt (already well-designed), but:

- **Rename column "Weighted Score" → "Contribution"** (clearer).
- **Add evidence column when Deep Research is on** — citation per row.
- Render as an interactive table where the user can manually adjust any score 1–10 and watch the total recalculate live.
- Persist user overrides separately from model values: `factor.modelScore` and `factor.userScore`.

**Data shape:**

```ts
type FeasibilityFactor = {
  name: string
  weightPct: number           // 5, 10, 15
  modelScore: number          // 1–10, Flow.AI's score
  userScore: number | null    // user override, null if unchanged
  rationale: string
  evidence?: string           // Deep Research only
}
```

**Total weighted score** = Σ (weightPct/100 × effectiveScore) where `effectiveScore = userScore ?? modelScore`.

---

### Stage 5 — Idea Scorecard (5-pillar composite)

**This is the new comprehensive scoring system.** Replaces the single "Idea Score" with a richer dashboard.

#### 5.1 The five pillars

| Pillar | Weight | What it measures |
|---|---|---|
| **Desirability** | 25% | Does the v1 user actually want this? Severity × frequency of pain × willingness-to-switch. |
| **Feasibility** | 25% | Can a small team build a working v1? Ease-of-build, integration complexity, technical risk. |
| **Viability** | 20% | Does the business model work? Willingness-to-pay, unit economics path, GTM difficulty. |
| **Defensibility** | 15% | Will this stay won? Moat type, data/network effects, switching cost. |
| **Responsibility** | 15% | Compliance, ethics, externalities. Regulated industries, data privacy, safety. |

Each pillar = 0–100. Composite Idea Score = weighted average.

#### 5.2 Per-pillar sub-scores

Each pillar has **3 sub-factors**, each 0–10, that roll up:

```
Desirability (25%)
  • Pain severity            (10)
  • Adoption likelihood      (10)
  • Frequency of need        (10)

Feasibility (25%)
  • Build effort             (10, inverted: 10 = easy)
  • Integration count        (10, inverted)
  • Technical maturity       (10)

Viability (25%)
  • Willingness to pay       (10)
  • GTM accessibility        (10)
  • Path to break-even       (10)

Defensibility (15%)
  • Moat strength            (10)
  • Network/data effects     (10)
  • Switching cost           (10)

Responsibility (15%)
  • Compliance burden        (10, inverted)
  • Ethical risk             (10, inverted)
  • External harm potential  (10, inverted)
```

Pillar score = average of its 3 sub-factors × 10.
Composite = Σ (pillar × pillar weight).

#### 5.3 Honesty constraints (in the system prompt)

> A genuinely weak concept should land in the 50s.
> A solid but unproven concept lands in the 60s–70s.
> A truly exceptional one with strong signals lands in the 80s.
> **Never** score above 88 on a first run — leave headroom for validation to prove things out.
> No two sub-factors may share the same score by lazy default — vary them based on actual concept attributes.

#### 5.4 Visual

A **radar chart** showing the 5 pillars + a **horizontal bar chart** showing the 15 sub-factors. Use `recharts` (already a likely dep — verify in package.json; if missing, prefer it over chart.js for React 19 compat).

The "Composite Score" appears as the existing `ScoreRing` (reused) at the top.

Below the chart: **3 bullets of "Score drivers"** (what pushed it up) and **3 bullets of "Score detractors"** (what pulled it down), generated by Flow.AI as part of section output.

#### 5.5 Honesty checkpoint

After scoring, Flow.AI must emit a single block:

```
## Score Audit
- Top score (pillar.subfactor): {name} = {value}/10. Justified because: {reason}
- Lowest score: {name} = {value}/10. Justified because: {reason}
- Most uncertain score: {name}. What evidence would resolve it: {action}
```

Renders as a "Reality Check" callout box, dark-amber border.

---

### Stage 6 — Visual Sprint Report

**One scrollable page**, exportable as PDF. Sections in order:

1. **Cover** — concept title, problem one-liner, composite score badge, date, Flow.AI watermark.
2. **Problem Deconstruction** — the 2×3 grid from Stage 1.
3. **Pain Point Map** — sticky-note wall (Stage 2).
4. **Solution Concept** — Stage 3 cards + arrows to pain notes.
5. **Feasibility Matrix** — Stage 4 table, sorted by weighted contribution descending.
6. **Idea Scorecard** — Stage 5 radar + bar + drivers/detractors.
7. **Score Audit / Reality Check** — Stage 5.5 callout.
8. **Recommended Next 30 Days** — 3-step action plan Flow.AI generates: what to validate, what to build, what to measure.
9. **Appendix: Assumptions** — the existing assumptions extractor output.

**Charts:**
- Radar: 5 pillars
- Horizontal stacked bar: factor weight × score = contribution
- Severity pie: distribution of pain points by severity
- Category bar: pain points by category

Use **recharts** (declarative, React-friendly, renders to SVG which Playwright captures perfectly).

---

## 3. "Enhance with Flow.AI" — corner chat, not page nav

**Behavior:**
- Button on the sprint report page, sticky bottom-right.
- Click → opens the existing corner chat panel (whatever the FlowAgent floating chat component is called — search `src/components/` for `FloatingChat`, `CornerChat`, or similar; reuse, don't fork).
- **Pre-loads the chat context** with:
  - The full sprint markdown.
  - A system message: "You are continuing an Innovation Sprint. The user wants to deepen this concept. Focus on unproven assumptions, weakest pillar scores, and the 30-day action plan. Do not re-summarize what's already in the report."
- **Does not navigate.** Page state, scroll position, sticky-note highlights — all preserved.
- Chat persists per sprint item (chat thread saved keyed by `vfItemId`).

**Implementation note:**
- New file `src/venture-flow/sprintChatBridge.js` exports `openEnhanceChat(vfItem)`.
- Reuses the existing chat panel's `open(initialMessages, contextRef)` API; if no such API exists, add it minimally — do not duplicate the chat UI.

---

## 4. Virtual User Test

**Trigger:** "Run Virtual User Test" button on sprint report page.

**Persona selection modal** opens (user chooses how to pick):

```
┌─────────── Choose Personas ────────────┐
│                                        │
│  How do you want to pick 2 personas?   │
│                                        │
│  ○ Auto-generate from problem context  │
│  ○ Pick from persona library           │
│  ○ Define personas myself              │
│                                        │
│       [Cancel]     [Continue →]        │
└────────────────────────────────────────┘
```

### 4.1 Auto-generate

Flow.AI generates 2 personas tuned to the problem statement and the `who.primary` + `who.adjacent` segments. Each persona has:

```ts
type Persona = {
  id: string
  name: string                    // "Maria Chen"
  role: string                    // "SMB Operations Lead"
  context: string                 // 2–3 sentences about life/work
  goals: string[]                 // 3 bullets
  frustrations: string[]          // 3 bullets
  techSavviness: 'low' | 'medium' | 'high'
  willingnessToPay: string        // "$15-30/mo for clear time savings"
  questions: string[]             // 5 questions they'd ask before signing up
}
```

### 4.2 Library

Ship a curated `data/personaLibrary.json` with ~15 archetypes (early adopter founder, regulated-industry buyer, skeptical procurement lead, indie hacker, enterprise IT director, etc.). User picks any 2.

### 4.3 User-defined

Form with the Persona schema above, two side-by-side. User fills in fields. Flow.AI fills any blank field on submit.

### 4.4 The test itself

Flow.AI simulates each persona reacting to the v1 concept across:

1. **First impression** (1 paragraph as the persona)
2. **Five usability tasks** Flow.AI defines — persona attempts each and reports outcome + emotional reaction.
3. **Five interview questions** Flow.AI asks — persona answers in voice.
4. **NPS-equivalent rating** (0–10) + verbatim reason.
5. **Top 3 wishes** they'd want changed.

### 4.5 User Test Report (PDF)

Visual layout:

- **Per-persona panel** with avatar (auto-generated initials disc, gradient background by archetype), demographic header, summary verdict.
- **Side-by-side comparison table**: 5 usability tasks × 2 personas → green/yellow/red dots.
- **Sentiment chart**: NPS bars per persona, with quotes.
- **Synthesis section**: Flow.AI cross-analyzes both personas, calls out where they agree (high-confidence findings) and where they diverge (segment-specific signals).
- **KPIs section** at the top:
  - Composite UX score (avg of both persona NPS × 10)
  - # Critical issues found (red-dot tasks)
  - # Quick wins (changes both personas request)
  - Persona-fit score (Flow.AI estimate of how well v1 matches each persona's actual job-to-be-done)

Downloadable as PDF only (not .md — this is a presentation artifact).

---

## 5. PRD / Technical Requirements

**Trigger:** "Generate PRD" button on sprint report page.

**Flow.AI generates** a PRD with these sections, derived from the sprint output (no re-asking the user):

1. **Document Header** — concept title, version, date, status, owner.
2. **Problem & Opportunity** (from Stage 1).
3. **Target Users & Personas** (from Stage 1 `who` + any saved personas from a virtual user test).
4. **Goals & Non-Goals** — explicit list of what v1 will and won't do.
5. **User Stories** — 8–12 stories in `As a {persona}, I want {capability} so that {outcome}` format, prioritized P0/P1/P2.
6. **Functional Requirements** — numbered, testable. FR-1 through FR-N.
7. **Non-Functional Requirements** — performance, security, accessibility, observability.
8. **Technical Architecture** — system diagram description + component breakdown. Lists frontend, backend, integrations, data stores.
9. **Data Model** — entities + key fields + relationships. Markdown table format.
10. **API Surface** — endpoint table: method, path, purpose, auth, request/response shape.
11. **UX Flows** — text description of 3–5 critical user journeys, step-by-step.
12. **Dependencies & Integrations** — external services, with risk level per integration.
13. **Acceptance Criteria** — per FR, in Given/When/Then format.
14. **Rollout Plan** — phased: alpha (internal), beta (limited), GA.
15. **Open Questions** — explicitly enumerated, each with owner and decision deadline.
16. **Appendix** — links back to sprint report, user test report.

**Downloadable as both PDF and .md.** The .md version is the "developer source" — clean, no charts, easy to commit to a repo.

---

## 6. Architecture

### 6.1 Module structure

```
src/venture-flow/
  ventureFlowStorage.js          (existing, schema migrated — see §10)
  ventureFlowRunner.js           (rewritten — multi-stage)
  ventureFlowPrompt.js           (rewritten — see §7)
  stages/
    stage1ProblemDecon.js        (extractor for Stage 1)
    stage2PainPoints.js          (extractor for Stage 2)
    stage3Solutions.js           (extractor for Stage 3)
    stage4Feasibility.js         (extractor for Stage 4)
    stage5Scorecard.js           (extractor for Stage 5)
    stage6Report.js              (extractor for "Next 30 Days" + assembles)
  userTest/
    personaLibrary.json
    runUserTest.js               (orchestrates per-persona LLM calls)
    userTestPrompt.js
  prd/
    generatePRD.js
    prdPrompt.js
  sprintChatBridge.js            (opens corner chat with sprint context)
  research/
    deepResearchClient.js        (calls daemon /vf/research endpoint)

src/views/
  VentureFlow.jsx                (rewritten — sprint list)
  VentureFlowDetail.jsx          (rewritten — single sprint report)
  components/
    StickyNote.jsx
    PainSolutionMap.jsx          (Stage 2 + 3 visual)
    FeasibilityTable.jsx
    Scorecard.jsx                (Stage 5 — radar + bar + ring)
    ScoreAudit.jsx
    PersonaPicker.jsx
    UserTestReport.jsx
    PRDPreview.jsx
```

### 6.2 Daemon endpoints (new)

```
POST /vf/research
  body:  { problemTitle, problemStatement, depth: 'quick' | 'thorough' }
  resp:  { findings: ResearchFinding[], usedSources: string[] }

POST /vf/export-pdf
  body:  { vfItemId, reportType: 'sprint' | 'user-test' | 'prd', baseUrl }
  resp:  { pdfUrl, sizeBytes }
  notes: Spawns a Playwright headless browser, navigates to
         `${baseUrl}/venture-flow/${vfItemId}/print/${reportType}`,
         waits for `window.__VF_REPORT_READY === true`, prints to PDF,
         streams the file back. Authenticates via daemon-only session token.
```

### 6.3 Print routes (frontend)

Three print-only routes that render the same data with print-optimized CSS:

```
/venture-flow/:id/print/sprint
/venture-flow/:id/print/user-test
/venture-flow/:id/print/prd
```

Each page sets `window.__VF_REPORT_READY = true` when all charts have rendered (recharts emits a `responsiveContainer` size event we hook). This is what Playwright waits for.

---

## 7. The new system prompt (Stage-aware)

Replace `ventureFlowPrompt.js` with a **stage-emitting** prompt. The LLM must produce a single document with these hard delimiters:

```
<<<STAGE_1_PROBLEM_DECONSTRUCTION>>>
... JSON or markdown payload, per stage schema ...
<<<END_STAGE_1>>>

<<<STAGE_2_PAIN_POINTS>>>
...
<<<END_STAGE_2>>>

... etc for stages 3, 4, 5, 6 ...
```

**Why delimited blocks instead of section headings:** the existing parser is fragile (relied on `## N. Title` matching). Hard delimiters survive any prose drift. Each stage's extractor only looks at the content between its own delimiters.

**Inside each block:** use **JSON** for structured data (pain points, factors, scores), **markdown** only for prose fields (e.g. mechanism descriptions). Each extractor calls `JSON.parse` with a try/catch and falls back to a regex-based recovery for the most common malformations.

**Constraints baked into the prompt:**

- Stage 2 must produce ≥6 and ≤10 pain points.
- Stage 3 must address every pain point ID from Stage 2.
- Stage 5 must include all 15 sub-factor scores; total must equal the composite.
- Score Audit must explicitly name the highest, lowest, and most uncertain scores.
- Never use placeholder text — every field must be specific to this concept.

---

## 8. Deep Research toggle

**UI:** A toggle on the new-sprint form, next to the submit button:

```
[ ] Use Deep Research (slower, current web data)
```

**When ON:**
- Frontend calls daemon `POST /vf/research` first with the problem.
- Daemon performs ~5–8 targeted web searches (via existing search infrastructure if available, otherwise via fetch to a search API the user configures in Settings).
- Findings shape:
  ```ts
  type ResearchFinding = {
    claim: string
    sources: { title: string, url: string, publishedAt?: string }[]
    confidence: 'high' | 'medium' | 'low'
    relevantStages: number[]    // which sprint stages this informs
  }
  ```
- Findings are appended to the user message sent to Ollama, prefixed with: `## Research Brief\n{findings}`
- Citations flow into `evidence` fields throughout stages.

**When OFF:** runs identically to today, no daemon call.

---

## 9. UX: page-level flow

```
List page  (VentureFlow.jsx)
  ┌──────────────────────────────────────────────────┐
  │  [+ New Sprint]   [filter ▾]   [sort ▾]          │
  │                                                  │
  │  ┌────────┐  ┌────────┐  ┌────────┐              │
  │  │ Sprint │  │ Sprint │  │ Sprint │              │
  │  │ Card   │  │ Card   │  │ Card   │              │
  │  └────────┘  └────────┘  └────────┘              │
  └──────────────────────────────────────────────────┘

Sprint card  (cards on the list page)
  - Concept title + problem one-liner
  - Composite score ring (small) + pillar mini-bars
  - Status pill (draft / running / complete / failed)
  - Click → Detail page

Detail page  (VentureFlowDetail.jsx)
  - Hero: title, problem one-liner, big ScoreRing, run date
  - Tab strip:  [Overview] [Pain Map] [Solutions] [Feasibility] [Scorecard] [Report]
  - Sticky action bar (bottom-right):
      [Enhance with Flow.AI]  [Run User Test]  [Generate PRD]  [Export PDF]
  - "Enhance" opens corner chat (no nav)
  - "User Test" opens persona picker modal
  - "PRD" generates inline, shows PRDPreview, with download buttons
  - "Export PDF" hits daemon /vf/export-pdf
```

---

## 10. Storage schema migration

### 10.1 New shape

```ts
type VFItem = {
  // Identity
  id: string
  schemaVersion: 2                // bump from 1 (or undefined) → 2
  createdAt: string
  updatedAt: string

  // User input
  title: string
  problemStatement: string
  deepResearchEnabled: boolean

  // Stage outputs
  stage1?: Stage1ProblemDeconstruction
  stage2?: PainPoint[]
  stage3?: SolutionConcept[]
  stage4?: FeasibilityFactor[]
  stage5?: IdeaScorecard
  stage6?: {
    next30Days: string[]
    assumptions: string[]
  }

  // Derived
  conceptTitle?: string
  compositeScore?: number          // 0–100, the headline number
  shortSummary?: string

  // Status
  status: 'draft' | 'running' | 'complete' | 'failed' | 'partial'
  currentStage?: 1 | 2 | 3 | 4 | 5 | 6
  error?: string | null
  runLogs: string[]

  // Optional artifacts
  userTests?: UserTestRecord[]     // multiple allowed
  prd?: PRDRecord
  enhanceChatThreadId?: string

  // Legacy mirror (for back-compat read-only display until rerun)
  legacy?: {
    markdownOutput: string
    ideaScore: number | null
  }
}
```

### 10.2 Migration on load

`ventureFlowStorage.js#loadItems()` runs:

```js
function migrateV1ToV2(item) {
  if (item.schemaVersion === 2) return item
  return {
    ...item,
    schemaVersion: 2,
    deepResearchEnabled: false,
    status: 'partial',           // forces re-run UI
    legacy: {
      markdownOutput: item.markdownOutput ?? '',
      ideaScore: item.ideaScore ?? null,
    },
  }
}
```

UI shows a "Legacy sprint — re-run for full report" banner on legacy items.

---

## 11. Failure surfacing (no more silent nulls)

The current bug — score card hidden when `ideaScore == null` — is gone in this model. Replace with:

- Per-stage status: `success | parse-failed | model-incomplete`
- If any stage fails, the report renders with a **bright amber "Stage N incomplete" card** in that slot showing:
  - What was expected
  - The last 400 chars of model output for that stage
  - A "Retry this stage" button (runs only the failed stage with stricter prompt + temperature 0.2)

This pattern fixes the existing anti-pattern from your audit list:
> #9 Don't show indefinite spinners

and adds a new one:
> **#16 Don't hide UI silently when a parse fails — surface the failure and offer retry.**

---

## 12. Acceptance criteria (build is done when)

- [ ] New sprint runs end-to-end on llama3.2:3b with Deep Research OFF, completing all 6 stages.
- [ ] Sticky-note pain map renders 6–10 notes with correct severity colors and category icons.
- [ ] Every solution card has visible SVG arrows to its target pain notes.
- [ ] Feasibility matrix is editable; total updates live as user adjusts.
- [ ] Scorecard shows radar + bar + ring + Score Audit callout.
- [ ] "Enhance with Flow.AI" opens corner chat preloaded with sprint context. Page does not navigate.
- [ ] Virtual User Test offers all 3 persona modes; runs both personas; produces visual report.
- [ ] PRD button generates a 16-section PRD downloadable as PDF and .md.
- [ ] All three PDF exports go through daemon Playwright route and render charts as vector SVG (not screenshots).
- [ ] Legacy v1 sprints display a "Legacy" banner and a "Re-run" CTA, never crash.
- [ ] A parse failure on any stage shows the per-stage failure card, not a silent missing section.
- [ ] Deep Research toggle, when ON, makes a real daemon call and shows citations on relevant fields.

---

## 13. Build order (suggested)

1. **Schema migration + new storage** (§10) — small, safe, unblocks everything.
2. **New prompt + delimited extractors** (§7, §6.1 `stages/*`).
3. **Stage 5 Scorecard + Audit** (§2.5) — the highest-value visual; replaces the silent-null bug today.
4. **Stages 1, 2, 3 visuals** (sticky notes + arrows) — the "wow" moment.
5. **Stage 4 interactive matrix** — small but tangible.
6. **Sprint report page + tabs** — packages it all.
7. **Daemon `/vf/export-pdf` + print routes** — PDF export.
8. **Enhance corner chat bridge.**
9. **Virtual User Test (auto + library + user-defined paths).**
10. **PRD generator.**
11. **Deep Research toggle + daemon endpoint.**

Steps 1–6 are the MVP; everything after that is enhancement.

---

## 14. Anti-patterns to actively avoid (carry forward from prior audits)

13. Don't guess API model/endpoint strings — read existing successful callers first.
14. Daemon code changes require daemon restart.
15. PWA service workers aggressively cache; hard-reload alone isn't enough.
16. **Don't hide UI silently when a parse fails** — surface the failure and offer retry. *(new)*
17. **Don't render any score from a 3B model without an honesty constraint and a sanity-check audit block** — small models inflate. *(new)*
18. **Don't generate a PDF by screenshotting charts** — print routes + Playwright vector output only. *(new)*
19. **Don't open a new page for "Enhance" or "User Test"** — keep the user in the report context. *(new)*

---

*End of spec.*
