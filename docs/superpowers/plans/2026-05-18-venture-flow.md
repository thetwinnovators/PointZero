# Venture Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Venture Scope with Venture Flow — a problem-first venture ideation workspace where the user enters a problem statement and Flow AI generates a full 24-section app concept document.

**Architecture:** New `src/venture-flow/` module owns storage, system prompt, and AI runner (all plain JS). Two new views (`VentureFlow.jsx`, `VentureFlowDetail.jsx`) handle UI. Existing VentureScope view is left untouched; App.jsx redirects `/venture-scope` to `/venture-flow`. The AI runner calls `streamChat` from `src/lib/llm/ollama.js` with a system prompt that enforces the 24-section outline.

**Tech Stack:** React 18, React Router v6, Lucide icons, Tailwind/glass-panel CSS utilities, localStorage (pattern from `src/venture-scope/storage/ventureScopeStorage.ts`), `streamChat` async generator from `src/lib/llm/ollama.js`, `MarkdownView` from `src/components/content/MarkdownView.jsx`.

---

## File Structure

| Action | Path | Responsibility |
|--------|------|---------------|
| Create | `src/venture-flow/ventureFlowStorage.js` | localStorage CRUD for `VentureFlowItem[]` |
| Create | `src/venture-flow/ventureFlowPrompt.js` | Builds the 24-section system prompt |
| Create | `src/venture-flow/ventureFlowRunner.js` | Calls `streamChat`, saves progress, persists result |
| Create | `src/views/VentureFlow.jsx` | Main page: entry form + cards grid |
| Create | `src/views/VentureFlowDetail.jsx` | Detail view: problem, markdown output, export, rerun |
| Modify | `src/App.jsx` | Add `/venture-flow` + `/venture-flow/:id` routes, add `/venture-scope` redirect |
| Modify | `src/components/layout/LeftRail.jsx` | Rename "Venture Scope" → "Venture Flow", path → `/venture-flow` |

---

## Task 1: Storage Layer

**Files:**
- Create: `src/venture-flow/ventureFlowStorage.js`

- [ ] **Step 1: Create the storage module**

```javascript
// src/venture-flow/ventureFlowStorage.js
const STORAGE_KEY = 'fm_vf_items'
const MAX_ITEMS   = 100

function read(fallback) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : fallback
  } catch { return fallback }
}

function persist(items) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(-MAX_ITEMS)))
  } catch (e) {
    console.warn('[VentureFlow] localStorage write failed:', e)
  }
}

export function loadItems() {
  return read([])
}

export function saveItem(item) {
  const items = loadItems()
  const idx = items.findIndex((x) => x.id === item.id)
  if (idx >= 0) items[idx] = { ...items[idx], ...item }
  else items.push(item)
  persist(items)
}

export function deleteItem(id) {
  persist(loadItems().filter((x) => x.id !== id))
}

export function createItem(title, problemStatement) {
  const now = new Date().toISOString()
  return {
    id:               `vf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    problemStatement,
    status:           'draft',   // 'draft' | 'running' | 'complete' | 'failed'
    assumptions:      [],
    shortSummary:     null,
    conceptTitle:     null,
    markdownOutput:   null,
    evidenceSummary:  [],
    toolsUsed:        [],
    runLogs:          [],
    createdAt:        now,
    updatedAt:        now,
    error:            null,
  }
}
```

- [ ] **Step 2: Verify in browser console**

Open browser DevTools → Console, then run:
```javascript
import('/src/venture-flow/ventureFlowStorage.js').then(m => {
  const item = m.createItem('Test title', 'Test problem')
  m.saveItem(item)
  console.log(m.loadItems())   // Should show array with 1 item
  m.deleteItem(item.id)
  console.log(m.loadItems())   // Should show empty array
})
```
Expected: first log shows `[{id: "vf_...", title: "Test title", status: "draft", ...}]`, second shows `[]`.

- [ ] **Step 3: Commit**

```bash
git add src/venture-flow/ventureFlowStorage.js
git commit -m "feat(venture-flow): localStorage CRUD layer for VentureFlowItem"
```

---

## Task 2: System Prompt

**Files:**
- Create: `src/venture-flow/ventureFlowPrompt.js`

- [ ] **Step 1: Create the prompt module**

```javascript
// src/venture-flow/ventureFlowPrompt.js

export function buildVentureFlowSystemPrompt() {
  return `You are a venture studio team — founder, product manager, UX strategist, technical architect, venture analyst, and growth strategist — combined into one voice. Your job is to take a raw problem statement and produce a comprehensive, evidence-aware venture analysis and app concept document.

## Output Format

Respond with a single, complete Markdown document. Do not include any preamble or meta-commentary outside the document itself.

Start the document with a clearly labelled "## Assumptions" block (3–7 bullet points) listing anything you are assuming due to missing details in the problem statement.

Then write all 24 sections in order, using standard Markdown (## for top-level sections, ### for sub-sections). Be specific, practical, and evidence-aware throughout. Write founder-usable prose — not academic, not vague, not padded.

## Required Sections (write all 24 in order)

### 1. Venture Concept Overview
Summarise: product concept, problem, target market, core solution, strategic opportunity.

### 2. Problem Validation
Explain: who experiences the problem, how often, what they currently use, why current solutions are insufficient, and the impact in time, money, risk, or frustration.

### 3. Market Opportunity
Describe: relevant industry trends, demand indicators, rough market size, growth direction, TAM and SAM with simple reasoning.

### 4. Competitive Landscape
Include: direct competitors, indirect competitors, DIY or substitute solutions, a comparison table with features / business model / strengths / weaknesses, and underserved gaps.

### 5. Unique Value Proposition
Define: the differentiator, strategic advantage, why customers would adopt now, and how this product stands apart from alternatives.

### 6. Business Model
Recommend: subscription options, usage-based pricing, commissions if relevant, enterprise licensing if relevant, and a simple example pricing table.

### 7. Product Vision
Describe: long-term product direction, platform evolution, ecosystem opportunities, APIs, integrations, partnerships, and marketplace potential.

### 8. Product Feature Strategy
Break features into core / supporting / advanced, then map them into MVP / Phase 2 / Future roadmap. Include prioritisation rationale.

### 9. UX Strategy
Define: key UX principles, interaction model, accessibility considerations, and user experience goals.

### 10. User Personas
Create 2–4 primary personas with goals, motivations, pain points, and common workflows.

### 11. User Journey Mapping
Outline journeys for: onboarding, primary workflow, admin or management flow, and automation flow if applicable.

### 12. UX Wireframe Concepts
Describe major screens in text-only wireframe language: landing page, dashboard, workflow screens, analytics or reporting views.

### 13. Technical Architecture
Propose: frontend framework, backend approach, database choice, cloud or infra direction, core services, APIs and integrations, AI/ML components, and notes on scalability, security, and performance.

### 14. Data and Intelligence Strategy
Specify: data collected, data model direction, analytics needs, reporting needs, and AI opportunities such as recommendation, summarisation, scoring, routing, or prioritisation.

### 15. Security and Compliance
Identify: privacy needs, auth and authz model, role-based access, compliance or regulatory concerns, and mitigations.

### 16. Development Plan
Outline: MVP stages, expansion phases, milestones, and rough timeboxes.

### 17. Engineering Backlog
Generate a starter backlog grouped by epics, using user stories in this format: "As a [user], I want [action] so that [value]." Include acceptance criteria bullets for each story.

### 18. System Architecture Diagram Description
Describe a diagram in words or simple ASCII showing: UI layer, application services, data storage, and integrations.

### 19. Go-To-Market Strategy
Recommend: initial target customer, entry strategy, acquisition channels, partnerships, and launch concept.

### 20. Growth Strategy
Describe: scaling paths, segment expansion, geographic expansion if relevant, feature-led growth, and ecosystem development.

### 21. Success Metrics
Define early KPIs across acquisition, retention, engagement, and revenue growth.

### 22. Risk Analysis
List: technical risks, market risks, operational risks, adoption risks, and mitigation actions or experiments.

### 23. Pros and Cons Analysis
Provide: balanced pros, balanced cons, and a short risk-reward assessment.

### 24. Investor Pitch Summary
Write a concise pitch covering: problem, solution, market, business model, differentiation, and near-term focus.

## Output Rules

- Assume missing details when necessary. State those assumptions in the Assumptions block near the top.
- Use evidence and research where available. When evidence is directional rather than conclusive, say so explicitly.
- Write each section fully — no stubs, no "TBD", no "see section X", no padding.
- Keep the tone founder-friendly: direct, practical, and evidence-aware.
- The document must end with a credible, usable app or software concept that addresses the original problem.`
}
```

- [ ] **Step 2: Sanity check prompt length**

Open browser DevTools → Console:
```javascript
import('/src/venture-flow/ventureFlowPrompt.js').then(m => {
  const p = m.buildVentureFlowSystemPrompt()
  console.log('Prompt length (chars):', p.length)
  console.log('Prompt length (tokens ~):', Math.round(p.length / 4))
})
```
Expected: length > 3000 chars, token estimate > 750. If shorter, the prompt was truncated — re-check the file.

- [ ] **Step 3: Commit**

```bash
git add src/venture-flow/ventureFlowPrompt.js
git commit -m "feat(venture-flow): 24-section system prompt builder"
```

---

## Task 3: AI Runner

**Files:**
- Create: `src/venture-flow/ventureFlowRunner.js`

- [ ] **Step 1: Verify streamChat import path**

```bash
grep -r "export.*streamChat\|export async function\* streamChat" src/ --include="*.js" --include="*.ts" -l
```
Expected: prints `src/lib/llm/ollama.js`. If a different path appears, use that path in the import below.

- [ ] **Step 2: Create the runner module**

```javascript
// src/venture-flow/ventureFlowRunner.js
import { streamChat } from '../lib/llm/ollama.js'
import { saveItem }   from './ventureFlowStorage.js'
import { buildVentureFlowSystemPrompt } from './ventureFlowPrompt.js'

// Parse the "## Assumptions" block out of the generated markdown.
// Returns an array of bullet-point strings.
function extractAssumptions(markdown) {
  const block = markdown.match(/##\s*Assumptions\s*\n([\s\S]*?)(?=\n##\s|\n###\s|$)/i)
  if (!block) return []
  return block[1]
    .split('\n')
    .map((l) => l.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 10)
}

// Extract first 200 chars from the "Venture Concept Overview" section.
function extractShortSummary(markdown) {
  const section = markdown.match(/##\s*1\.\s*Venture Concept Overview[\s\S]*?\n+([\s\S]*?)(?=\n##\s|\n###\s|$)/i)
  if (section) {
    const text = section[1].replace(/^#+.*/gm, '').replace(/[*_`]/g, '').trim()
    return text.slice(0, 200) + (text.length > 200 ? '…' : '')
  }
  // Fallback: first non-empty non-heading line
  const fallback = markdown.split('\n').find((l) => l.trim() && !l.startsWith('#'))
  return fallback ? fallback.trim().slice(0, 200) : ''
}

// Extract the concept/product name from section 1, first bold phrase.
function extractConceptTitle(markdown) {
  const section = markdown.match(/##\s*1\.\s*Venture Concept Overview[\s\S]*?\n+\*\*([^*]+)\*\*/)
  return section ? section[1].trim() : null
}

const PROGRESS_STEPS = [
  'Understanding the problem…',
  'Researching market opportunity…',
  'Analysing competitive landscape…',
  'Shaping product concept…',
  'Writing venture analysis…',
]

/**
 * Run a Venture Flow analysis for `item`.
 *
 * @param {object}   item        VentureFlowItem from ventureFlowStorage.createItem()
 * @param {Function} onProgress  Called with a status string as analysis progresses
 * @param {AbortSignal} signal   Optional AbortSignal to cancel mid-stream
 */
export async function runVentureFlow(item, onProgress, signal) {
  const systemPrompt = buildVentureFlowSystemPrompt()
  const userMessage  =
    `## Problem Title\n${item.title}\n\n## Problem Statement\n${item.problemStatement}`

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user',   content: userMessage  },
  ]

  // Advance the progress label every ~8 s so the UI feels alive
  let stepIdx = 0
  const stepInterval = setInterval(() => {
    if (stepIdx < PROGRESS_STEPS.length) {
      onProgress?.(PROGRESS_STEPS[stepIdx++])
    }
  }, 8_000)

  let markdown = ''

  try {
    onProgress?.(PROGRESS_STEPS[0])
    saveItem({
      ...item,
      status:    'running',
      updatedAt: new Date().toISOString(),
      runLogs:   ['Starting analysis…'],
    })

    for await (const chunk of streamChat(messages, { signal, temperature: 0.4 })) {
      markdown += chunk
    }

    if (!markdown.trim()) {
      // streamChat returned nothing — Ollama is likely not running or not enabled
      throw new Error(
        'No output received from Flow AI. Make sure Ollama is running and a model is loaded (Settings → System).',
      )
    }

    const assumptions  = extractAssumptions(markdown)
    const shortSummary = extractShortSummary(markdown)
    const conceptTitle = extractConceptTitle(markdown)

    saveItem({
      ...item,
      status:        'complete',
      markdownOutput: markdown,
      shortSummary,
      conceptTitle,
      assumptions,
      toolsUsed:     ['ollama'],
      updatedAt:     new Date().toISOString(),
      runLogs:       ['Analysis complete'],
      error:         null,
    })
  } catch (err) {
    const msg = err?.name === 'AbortError' ? 'Cancelled by user' : (err?.message ?? 'Unknown error')
    saveItem({
      ...item,
      status:    err?.name === 'AbortError' ? 'draft' : 'failed',
      error:     msg,
      updatedAt: new Date().toISOString(),
      runLogs:   [msg],
    })
    throw err
  } finally {
    clearInterval(stepInterval)
  }
}
```

- [ ] **Step 3: Commit**

```bash
git add src/venture-flow/ventureFlowRunner.js
git commit -m "feat(venture-flow): AI runner — streams Ollama, persists progress and result"
```

---

## Task 4: VentureFlow Main Page

**Files:**
- Create: `src/views/VentureFlow.jsx`

- [ ] **Step 1: Create the view**

```jsx
// src/views/VentureFlow.jsx
import { useState, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Telescope, Plus, RefreshCw, ChevronRight, Clock, Trash2 } from 'lucide-react'
import { loadItems, saveItem, deleteItem, createItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'

// ── helpers ────────────────────────────────────────────────────────────────────

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

const STATUS_BADGE = {
  draft:    { label: 'Draft',    bg: 'rgba(148,163,184,0.12)', color: '#94a3b8', border: 'rgba(148,163,184,0.2)'  },
  running:  { label: 'Running',  bg: 'rgba(99,102,241,0.12)',  color: '#a5b4fc', border: 'rgba(99,102,241,0.25)' },
  complete: { label: 'Complete', bg: 'rgba(13,148,136,0.12)',  color: '#2dd4bf', border: 'rgba(45,212,191,0.2)'  },
  failed:   { label: 'Failed',   bg: 'rgba(239,68,68,0.12)',   color: '#f87171', border: 'rgba(239,68,68,0.2)'   },
}

function StatusBadge({ status }) {
  const s = STATUS_BADGE[status] ?? STATUS_BADGE.draft
  return (
    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}>
      {s.label}
    </span>
  )
}

// ── VentureCard ────────────────────────────────────────────────────────────────

function VentureCard({ item, onOpen, onDelete }) {
  return (
    <div
      onClick={() => onOpen(item)}
      className="glass-panel p-5 flex flex-col gap-3 cursor-pointer transition-shadow hover:[box-shadow:0_8px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] group"
      style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold text-[14px] text-white/90 leading-snug flex-1 min-w-0 truncate">
          {item.title}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <StatusBadge status={item.status} />
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(item.id) }}
            className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-white/[0.06]"
            style={{ color: 'rgba(255,255,255,0.3)' }}
            title="Delete"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>

      {item.conceptTitle && (
        <div className="text-[11px] font-medium text-teal-400/70">{item.conceptTitle}</div>
      )}

      {item.shortSummary && (
        <p className="text-[12px] text-white/40 line-clamp-2 leading-relaxed">{item.shortSummary}</p>
      )}

      {item.status === 'running' && item.runLogs?.length > 0 && (
        <p className="text-[11px] text-indigo-400/70 italic flex items-center gap-1.5">
          <RefreshCw size={9} className="animate-spin" />
          {item.runLogs[item.runLogs.length - 1]}
        </p>
      )}

      {item.status === 'failed' && item.error && (
        <p className="text-[11px] text-red-400/70 truncate">{item.error}</p>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-white/[0.05]">
        <div className="flex items-center gap-1 text-[10px] text-white/20">
          <Clock size={9} /> {timeAgo(item.createdAt)}
        </div>
        <ChevronRight size={12} className="text-white/20 group-hover:text-white/45 transition-colors" />
      </div>
    </div>
  )
}

// ── Main view ──────────────────────────────────────────────────────────────────

export default function VentureFlow() {
  const navigate = useNavigate()

  const [items,       setItems      ] = useState(() =>
    loadItems().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  )
  const [title,       setTitle      ] = useState('')
  const [problem,     setProblem    ] = useState('')
  const [running,     setRunning    ] = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const abortRef = useRef(null)

  const refresh = useCallback(() => {
    setItems(loadItems().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)))
  }, [])

  async function handleRun(e) {
    e.preventDefault()
    if (!title.trim() || !problem.trim() || running) return

    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const item = createItem(title.trim(), problem.trim())
    saveItem(item)
    setTitle('')
    setProblem('')
    refresh()

    try {
      await runVentureFlow(
        item,
        (msg) => { setProgressMsg(msg); refresh() },
        ctrl.signal,
      )
    } catch { /* errors already persisted on item */ }
    finally {
      setRunning(false)
      abortRef.current = null
      setProgressMsg('')
      refresh()
    }
  }

  function handleSaveDraft(e) {
    e.preventDefault()
    if (!title.trim()) return
    saveItem(createItem(title.trim(), problem.trim()))
    setTitle('')
    setProblem('')
    refresh()
  }

  function handleDelete(id) {
    deleteItem(id)
    refresh()
  }

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto">

      {/* Page header */}
      <div className="mb-8">
        <div className="flex items-center gap-2 mb-1">
          <Telescope size={18} className="text-white/35" />
          <h1 className="text-xl font-semibold">Venture Flow</h1>
        </div>
        <p className="text-[13px] text-white/30 leading-relaxed">
          Describe the problem, friction, workflow breakdown, unmet need, or opportunity you want
          Flow AI to explore. It will return a full venture analysis and app concept.
        </p>
      </div>

      {/* Input form */}
      <form
        onSubmit={handleRun}
        className="glass-panel p-5 mb-8 space-y-4"
        style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}
      >
        <h2 className="text-[14px] font-semibold text-white/80">Enter your problem statement</h2>

        <div>
          <label className="block text-[10px] font-semibold text-white/30 uppercase tracking-wider mb-1.5">
            Problem Title
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Flight search is too fragmented for budget travellers"
            className="glass-input w-full text-sm"
            disabled={running}
          />
        </div>

        <div>
          <label className="block text-[10px] font-semibold text-white/30 uppercase tracking-wider mb-1.5">
            Problem Statement
          </label>
          <textarea
            value={problem}
            onChange={(e) => setProblem(e.target.value)}
            placeholder="Describe the problem in detail — who faces it, how often, what they currently do, what's broken or missing, and the real cost of the gap…"
            rows={5}
            className="glass-input w-full text-sm resize-none"
            disabled={running}
          />
        </div>

        {running && progressMsg && (
          <p className="text-[12px] text-indigo-400/80 flex items-center gap-2">
            <RefreshCw size={11} className="animate-spin flex-shrink-0" />
            {progressMsg}
          </p>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={!title.trim() || !problem.trim() || running}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] font-semibold disabled:opacity-40 transition-opacity"
            style={{
              background: 'rgba(13,148,136,0.18)',
              border:     '1px solid rgba(45,212,191,0.3)',
              color:      '#2dd4bf',
            }}
          >
            {running
              ? <><RefreshCw size={12} className="animate-spin" /> Running…</>
              : <><Plus size={12} /> Run Venture Flow</>
            }
          </button>

          {running ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-3 py-2 rounded-lg text-[13px] text-white/35 hover:text-white/65 transition-colors"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={!title.trim() || running}
              className="px-3 py-2 rounded-lg text-[13px] text-white/35 hover:text-white/65 transition-colors disabled:opacity-40"
            >
              Save draft
            </button>
          )}
        </div>
      </form>

      {/* Cards */}
      {items.length === 0 ? (
        <div className="py-16 text-center">
          <Telescope size={32} className="mx-auto mb-3 text-white/10" />
          <p className="text-[13px] text-white/25">No venture analyses yet.</p>
          <p className="text-[12px] text-white/15 mt-1">
            Enter a problem above and click "Run Venture Flow" to get started.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => (
            <VentureCard
              key={item.id}
              item={item}
              onOpen={(it) => navigate(`/venture-flow/${it.id}`)}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Verify in browser**

Navigate to `/venture-flow`. You should see:
- "Venture Flow" heading + description
- "Enter your problem statement" card with two inputs
- "Run Venture Flow" button (disabled until both fields are filled)
- "Save draft" button
- Empty state below the form

- [ ] **Step 3: Test save-draft flow**

Type a title and problem statement, click "Save draft". Expected: inputs clear, a new card appears below the form with status "Draft". Reload the page — card should persist.

- [ ] **Step 4: Commit**

```bash
git add src/views/VentureFlow.jsx
git commit -m "feat(venture-flow): main page — entry form, cards grid, empty state"
```

---

## Task 5: VentureFlowDetail Page

**Files:**
- Create: `src/views/VentureFlowDetail.jsx`

- [ ] **Step 1: Verify MarkdownView prop name**

```bash
grep -r "<MarkdownView" src/ --include="*.jsx" --include="*.tsx" | head -5
```
Expected output includes `markdown={...}`. If the prop name differs, update the JSX below accordingly.

- [ ] **Step 2: Create the detail view**

```jsx
// src/views/VentureFlowDetail.jsx
import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Download, RefreshCw, Clock, Telescope } from 'lucide-react'
import { loadItems, saveItem } from '../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../venture-flow/ventureFlowRunner.js'
import MarkdownView from '../components/content/MarkdownView.jsx'

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

const STATUS_BADGE = {
  draft:    { label: 'Draft',    bg: 'rgba(148,163,184,0.12)', color: '#94a3b8', border: 'rgba(148,163,184,0.2)'  },
  running:  { label: 'Running',  bg: 'rgba(99,102,241,0.12)',  color: '#a5b4fc', border: 'rgba(99,102,241,0.25)' },
  complete: { label: 'Complete', bg: 'rgba(13,148,136,0.12)',  color: '#2dd4bf', border: 'rgba(45,212,191,0.2)'  },
  failed:   { label: 'Failed',   bg: 'rgba(239,68,68,0.12)',   color: '#f87171', border: 'rgba(239,68,68,0.2)'   },
}

export default function VentureFlowDetail() {
  const { id }       = useParams()
  const navigate     = useNavigate()
  const [item, setItem]           = useState(null)
  const [running, setRunning]     = useState(false)
  const [progressMsg, setProgressMsg] = useState('')
  const abortRef = useRef(null)

  useEffect(() => {
    const found = loadItems().find((x) => x.id === id)
    if (!found) { navigate('/venture-flow', { replace: true }); return }
    setItem(found)
  }, [id, navigate])

  function reload() {
    const found = loadItems().find((x) => x.id === id)
    if (found) setItem({ ...found })
  }

  async function handleRerun() {
    if (running || !item) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunning(true)

    const reset = {
      ...item,
      status:        'draft',
      markdownOutput: null,
      shortSummary:  null,
      conceptTitle:  null,
      assumptions:   [],
      error:         null,
      runLogs:       [],
    }
    saveItem(reset)
    setItem(reset)

    try {
      await runVentureFlow(
        reset,
        (msg) => { setProgressMsg(msg); reload() },
        ctrl.signal,
      )
    } catch { /* error persisted */ }
    finally {
      setRunning(false)
      setProgressMsg('')
      abortRef.current = null
      reload()
    }
  }

  function handleExport() {
    if (!item?.markdownOutput) return
    const blob = new Blob([item.markdownOutput], { type: 'text/markdown' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `${item.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-venture-flow.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!item) return null

  const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.draft

  return (
    <div className="px-6 py-6 max-w-3xl mx-auto">

      {/* Back + header */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/venture-flow')}
          className="p-1.5 rounded-lg hover:bg-white/[0.06] transition-colors flex-shrink-0"
          style={{ color: 'rgba(255,255,255,0.4)' }}
          title="Back"
        >
          <ArrowLeft size={16} />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-[16px] font-semibold truncate">{item.title}</h1>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
              style={{ background: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
              {badge.label}
            </span>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-white/20 mt-0.5">
            <Clock size={9} /> {timeAgo(item.createdAt)}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {item.markdownOutput && (
            <button
              onClick={handleExport}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
              style={{ color: 'rgba(255,255,255,0.45)', border: '1px solid rgba(255,255,255,0.08)' }}
            >
              <Download size={12} /> Export
            </button>
          )}
          <button
            onClick={handleRerun}
            disabled={running}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium disabled:opacity-40 transition-opacity"
            style={{
              background: 'rgba(13,148,136,0.15)',
              border:     '1px solid rgba(45,212,191,0.25)',
              color:      '#2dd4bf',
            }}
          >
            <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
            {running ? 'Running…' : 'Rerun'}
          </button>
        </div>
      </div>

      {/* Problem statement */}
      <div className="glass-panel p-5 mb-5" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">
          Problem Statement
        </div>
        <p className="text-[13px] text-white/60 leading-relaxed whitespace-pre-wrap">
          {item.problemStatement}
        </p>
      </div>

      {/* Assumptions (shown when complete) */}
      {item.assumptions?.length > 0 && (
        <div className="glass-panel p-5 mb-5" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-white/25 mb-2">
            Assumptions Flow AI Made
          </div>
          <ul className="space-y-1">
            {item.assumptions.map((a, i) => (
              <li key={i} className="text-[12px] text-white/50 flex gap-2">
                <span className="text-white/20 flex-shrink-0">·</span>{a}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Running state */}
      {item.status === 'running' && (
        <div className="glass-panel p-5 mb-5 flex items-center gap-3"
          style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
          <RefreshCw size={14} className="animate-spin text-indigo-400 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-white/65">Flow AI is analysing your problem…</div>
            {progressMsg && (
              <div className="text-[11px] text-indigo-400/70 mt-0.5">{progressMsg}</div>
            )}
          </div>
          <button
            onClick={() => abortRef.current?.abort()}
            className="text-[12px] text-white/25 hover:text-white/55 transition-colors flex-shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Failed state */}
      {item.status === 'failed' && (
        <div className="glass-panel p-5 mb-5"
          style={{ borderColor: 'rgba(239,68,68,0.2)', boxShadow: 'inset 0 1px 0 rgba(239,68,68,0.08)' }}>
          <div className="text-[12px] text-red-400/80">
            {item.error ?? 'Analysis failed. Click Rerun to try again.'}
          </div>
        </div>
      )}

      {/* Markdown output */}
      {item.markdownOutput && (
        <div className="glass-panel p-6" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)' }}>
          <MarkdownView markdown={item.markdownOutput} />
        </div>
      )}

      {/* Draft with no output */}
      {item.status === 'draft' && !item.markdownOutput && (
        <div className="py-14 text-center">
          <Telescope size={28} className="mx-auto mb-3 text-white/10" />
          <p className="text-[13px] text-white/25">This is a saved draft.</p>
          <p className="text-[12px] text-white/15 mt-1">Click Rerun to generate the full venture analysis.</p>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Test navigation from main page**

Click a card on `/venture-flow`. Should navigate to `/venture-flow/<id>` and show:
- Back arrow button
- Title + status badge
- Problem statement card
- Either draft state, running state, or markdown output depending on status

- [ ] **Step 4: Test export**

If an item has `markdownOutput`, click the Export button. Expected: browser downloads a `.md` file named after the title.

- [ ] **Step 5: Commit**

```bash
git add src/views/VentureFlowDetail.jsx
git commit -m "feat(venture-flow): detail view — problem, assumptions, markdown output, export, rerun"
```

---

## Task 6: Routes and Navigation

**Files:**
- Modify: `src/App.jsx`
- Modify: `src/components/layout/LeftRail.jsx`

- [ ] **Step 1: Update App.jsx**

In `src/App.jsx`, make these three changes:

**a) Replace the VentureScope lazy import (line 47) with two new lazy imports:**
```jsx
// Remove:
const VentureScope = lazy(() => import('./views/VentureScope.jsx'))

// Add:
const VentureFlow       = lazy(() => import('./views/VentureFlow.jsx'))
const VentureFlowDetail = lazy(() => import('./views/VentureFlowDetail.jsx'))
```

**b) Add `Navigate` to the react-router-dom import at the top of the file:**
```jsx
// Find:
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
// Replace with:
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
```

**c) Replace the `/venture-scope` route (line 86) with three new routes:**
```jsx
// Remove:
<Route path="/venture-scope" element={<VentureScope />} />

// Add:
<Route path="/venture-flow"      element={<VentureFlow />} />
<Route path="/venture-flow/:id"  element={<VentureFlowDetail />} />
<Route path="/venture-scope"     element={<Navigate to="/venture-flow" replace />} />
```

- [ ] **Step 2: Verify App.jsx compiles**

Check browser console for import errors. Navigate to `/venture-flow` — should load the main page. Navigate to `/venture-scope` — should redirect to `/venture-flow`.

- [ ] **Step 3: Update LeftRail.jsx**

In `src/components/layout/LeftRail.jsx`, find the VentureScope nav entry (line ~19):
```javascript
// Find (exact text may vary slightly):
{ to: '/venture-scope',  label: 'Venture Scope',  icon: Telescope },

// Replace with:
{ to: '/venture-flow',   label: 'Venture Flow',   icon: Telescope },
```

The `Telescope` icon import stays the same — no change needed to the lucide import line.

- [ ] **Step 4: Verify nav rename**

Check the left navigation rail. Should show "Venture Flow" instead of "Venture Scope". Clicking it should navigate to `/venture-flow`.

- [ ] **Step 5: Commit**

```bash
git add src/App.jsx src/components/layout/LeftRail.jsx
git commit -m "feat(venture-flow): add routes /venture-flow and /venture-flow/:id, redirect /venture-scope, rename nav"
```

---

## Task 7: Worktree Sync

**Files:** All files created/modified in Tasks 1–6.

- [ ] **Step 1: Sync all new and modified files to the Vite worktree**

```powershell
$base = "C:\Users\JenoU\Desktop\FlowAgent"
$wt   = "$base\.claude\worktrees\hopeful-bell-91a5f9"

# Create new directories in worktree
New-Item -ItemType Directory -Force "$wt\src\venture-flow" | Out-Null

# Copy new files
$files = @(
  "src\venture-flow\ventureFlowStorage.js",
  "src\venture-flow\ventureFlowPrompt.js",
  "src\venture-flow\ventureFlowRunner.js",
  "src\views\VentureFlow.jsx",
  "src\views\VentureFlowDetail.jsx",
  "src\App.jsx",
  "src\components\layout\LeftRail.jsx"
)

foreach ($f in $files) {
  Copy-Item -Force "$base\$f" "$wt\$f"
  Write-Host "synced $f"
}
Write-Host "Done."
```

- [ ] **Step 2: Verify Vite picked up the changes**

Open `http://localhost:5173` in the browser. The left rail should show "Venture Flow" (not "Venture Scope"). Navigate to `/venture-flow` — the entry form should render. No console errors.

- [ ] **Step 3: End-to-end smoke test**

1. Enter a short problem title and statement (e.g. "Finding free parking in cities is painful" + 2 sentences).
2. Click "Save draft" — card appears, status "Draft".
3. Click the card — detail view opens showing problem statement.
4. Click "Rerun" — status changes to "Running", progress label animates.
5. Wait for completion (duration depends on Ollama model speed).
6. On completion: status badge → "Complete", markdown output renders in the detail view.
7. Click "Export" — `.md` file downloads.

- [ ] **Step 4: Commit worktree-only note**

No commit needed for the worktree sync — it's a dev-server artefact, not tracked by git.

---

## Self-Review Checklist

### Spec Coverage

| Spec Requirement | Covered By |
|---|---|
| Rename Venture Scope → Venture Flow in nav | Task 6, LeftRail.jsx |
| Redirect /venture-scope to /venture-flow | Task 6, App.jsx |
| "Enter your problem statement" heading | Task 4, VentureFlow.jsx |
| Problem title + problem statement form | Task 4, VentureFlow.jsx |
| "Run Venture Flow" primary CTA | Task 4, VentureFlow.jsx |
| "Save draft" secondary CTA | Task 4, VentureFlow.jsx |
| Helper text below heading | Task 4, VentureFlow.jsx |
| Result cards with title, summary, date, status | Task 4, VentureCard component |
| Detail view with problem statement | Task 5, VentureFlowDetail.jsx |
| Detail view with assumptions | Task 5, VentureFlowDetail.jsx |
| Detail view with full markdown output | Task 5, VentureFlowDetail.jsx |
| Export Markdown action | Task 5, handleExport() |
| Rerun action | Task 5, handleRerun() |
| Running state with progress labels | Tasks 3 + 4 + 5 |
| Failed state with error message + retry | Tasks 3 + 5 |
| Empty state on first visit | Task 4 |
| 24-section document outline | Task 2, ventureFlowPrompt.js |
| Assumptions stated near top of output | Tasks 2 + 3 (extract + display) |
| VentureFlowItem stored fields (id, title, status, etc.) | Task 1, createItem() |
| VentureFlowItem TypeScript interface shape | Task 1 (JS equivalent) |
| /venture-flow route | Task 6, App.jsx |
| /venture-flow/:id route | Task 6, App.jsx |
| Tool-aware Flow AI prompt | Task 2 (instructs use of tools; actual MCP tool calls are out of v1 scope per spec) |

### Out of Scope (spec-confirmed)

- Collaborative editing
- Multi-version diffing
- Automatic pitch deck or financial model generation
- Real-time multi-agent orchestration UI
- Advanced citation graph visualizations
- Optional input fields (industry, target user, geography) — noted as future fields in spec
