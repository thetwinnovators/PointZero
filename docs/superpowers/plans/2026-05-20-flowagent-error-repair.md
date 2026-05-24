# FlowAgent Agentic Error Repair — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Level 3 Fix with AI" button to the Sitemap Error Log that triages each captured error, executes safe service/config repairs immediately, and runs a purpose-built Desktop Commander repair session for code errors — presenting a side-by-side diff for approval before writing anything to disk.

**Architecture:** A `triageError()` function in `src/diagnostics/errorFixer.js` classifies every error into one of three plans (`service`, `code`, `none`) using deterministic rules before any agent or file I/O runs. Code fixes call `chatJson` (Ollama) directly with a structured JSON prompt and validate the proposed `original/replacement` pair against the real file before enabling the Approve button. All UI lives in a new `ErrorFixPanel` modal portal that follows the same LIQUID_GLASS style as the existing `DetailPanel` in `Sitemap.jsx`.

**Tech Stack:** React 18, lucide-react icons, Vitest for tests, `chatJson` from `src/lib/llm/ollama.js`, `runTool` from `src/mcp/services/mcpExecutionService.ts`, `localMCPStorage` from `src/mcp/storage/localMCPStorage.ts`, `setOllamaModel` + `OLLAMA_CONFIG` from `src/lib/llm/ollamaConfig.js`

---

## File map

| File | Status | Purpose |
|---|---|---|
| `src/diagnostics/errorFixer.js` | **Create** | Triage rules, stack parser, code fix pipeline, fix log |
| `src/diagnostics/__tests__/errorFixer.test.js` | **Create** | Unit tests for all pure functions + mocked pipeline |
| `src/views/sitemap/DiffView.jsx` | **Create** | Two-column diff renderer (before/after) |
| `src/views/sitemap/ErrorFixPanel.jsx` | **Create** | Full fix panel modal — all 9 UI states |
| `src/diagnostics/errorStore.js` | **Modify** | Add `fixStatus` field + `markFixed()` + `markRejected()` |
| `src/views/Sitemap.jsx` | **Modify** | Wrench button per row, panel open state, `onFixError` prop |
| `.env.local` | **Modify** | Add `VITE_PROJECT_ROOT` entry (document only — user fills value) |

---

## Task 1: `errorFixer.js` — pure functions (parseStack, triageError, helpers)

**Files:**
- Create: `src/diagnostics/errorFixer.js`
- Create: `src/diagnostics/__tests__/errorFixer.test.js`

- [ ] **Step 1: Create the test file with failing tests for `parseStack`**

```js
// src/diagnostics/__tests__/errorFixer.test.js
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { parseStack, triageError, getProjectRoot, validateDiff } from '../errorFixer.js'

// ── parseStack ────────────────────────────────────────────────────────────────

describe('parseStack', () => {
  it('extracts filePath and line from a Vite dev-server stack frame', () => {
    const stack = `TypeError: Cannot read properties of null
    at Chat (http://localhost:5173/src/views/Chat.jsx?t=1234567:1130:22)
    at renderWithHooks (react-dom.development.js:100:10)`
    expect(parseStack(stack)).toEqual({ filePath: 'src/views/Chat.jsx', line: 1130 })
  })

  it('extracts from a relative-path frame (production build)', () => {
    const stack = `TypeError: x is not a function
    at processData (src/lib/chat/retrieve.js:72:5)`
    expect(parseStack(stack)).toEqual({ filePath: 'src/lib/chat/retrieve.js', line: 72 })
  })

  it('returns null when no src/ frame exists', () => {
    const stack = `Error: oops\n    at node_modules/react/cjs/react.development.js:100:5`
    expect(parseStack(stack)).toBeNull()
  })

  it('returns null for empty/null stack', () => {
    expect(parseStack(null)).toBeNull()
    expect(parseStack('')).toBeNull()
  })
})

// ── getProjectRoot ─────────────────────────────────────────────────────────────

describe('getProjectRoot', () => {
  beforeEach(() => { localStorage.clear() })

  it('returns null when neither env var nor localStorage is set', () => {
    // import.meta.env.VITE_PROJECT_ROOT is undefined in test env
    expect(getProjectRoot()).toBeNull()
  })

  it('returns value from localStorage fm_project_root', () => {
    localStorage.setItem('fm_project_root', 'C:/Users/Test/FlowAgent')
    expect(getProjectRoot()).toBe('C:/Users/Test/FlowAgent')
  })
})

// ── triageError ───────────────────────────────────────────────────────────────

describe('triageError', () => {
  beforeEach(() => {
    localStorage.clear()
    // Set project root so code-class errors can return kind:'code'
    localStorage.setItem('fm_project_root', 'C:/FlowAgent')
  })

  it('returns service/repair switch-model for Flow.AI empty response', () => {
    const err = { type: 'manual', message: 'Flow.AI agent: model returned an empty answer.', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('service')
    expect(plan.action.mode).toBe('repair')
    expect(plan.action.op).toBe('switch-model')
  })

  it('returns service/assist focus-integration for Connection health', () => {
    const err = { type: 'manual', message: 'connection health: marked as connected but fails auth', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('service')
    expect(plan.action.mode).toBe('assist')
    expect(plan.action.op).toBe('focus-integration')
  })

  it('returns none/server_only for CORS errors', () => {
    const err = { type: 'uncaught', message: 'CORS: blocked by access-control-allow-origin', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('server_only')
  })

  it('returns none/credentials for 401 auth errors', () => {
    const err = { type: 'uncaught', message: 'Request failed with 401 unauthorized', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('credentials')
  })

  it('returns service/repair reload-app for ChunkLoader on first occurrence', () => {
    const err = { type: 'uncaught', message: 'ChunkLoadError: loading chunk 4 failed', stack: null, count: 1 }
    const plan = triageError(err)
    expect(plan.kind).toBe('service')
    expect(plan.action.op).toBe('reload-app')
  })

  it('returns none/unknown for ChunkLoader after first occurrence', () => {
    const err = { type: 'uncaught', message: 'ChunkLoadError: loading chunk 4 failed', stack: null, count: 2 }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('unknown')
  })

  it('returns code plan for null ref with src/ stack frame', () => {
    const err = {
      type: 'uncaught',
      message: 'Cannot read properties of null (reading "map")',
      stack: 'TypeError: Cannot read properties of null\n    at App (http://localhost:5173/src/App.jsx:55:10)',
      count: 1,
    }
    const plan = triageError(err)
    expect(plan.kind).toBe('code')
    expect(plan.filePath).toBe('src/App.jsx')
    expect(plan.line).toBe(55)
    expect(plan.priorConfidence).toBe('high')
  })

  it('returns none/insufficient_context for null ref without a src/ stack frame', () => {
    const err = {
      type: 'uncaught',
      message: 'Cannot read properties of null',
      stack: 'TypeError\n    at node_modules/react/index.js:1:1',
      count: 1,
    }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('insufficient_context')
  })

  it('returns none/insufficient_context for code errors when project root not set', () => {
    localStorage.clear() // no project root
    const err = {
      type: 'uncaught',
      message: 'Cannot read properties of undefined',
      stack: 'TypeError\n    at Foo (http://localhost:5173/src/views/Foo.jsx:10:5)',
      count: 1,
    }
    const plan = triageError(err)
    expect(plan.kind).toBe('none')
    expect(plan.reason).toBe('insufficient_context')
  })
})

// ── validateDiff ──────────────────────────────────────────────────────────────

describe('validateDiff', () => {
  const fileContent = `function greet(name) {\n  return 'hello ' + nme\n}\n`

  it('passes when original is found verbatim and replacement differs', () => {
    const result = validateDiff("'hello ' + nme", "'hello ' + name", fileContent)
    expect(result.ok).toBe(true)
  })

  it('fails when original is not found in file', () => {
    const result = validateDiff('NOT_IN_FILE', 'replacement', fileContent)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-found')
  })

  it('fails when replacement equals original', () => {
    const result = validateDiff("'hello ' + nme", "'hello ' + nme", fileContent)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('no-change')
  })

  it('fails when original is empty', () => {
    const result = validateDiff('', 'something', fileContent)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('empty-original')
  })
})
```

- [ ] **Step 2: Run tests — verify they all fail**

```
npm run test:run -- src/diagnostics/__tests__/errorFixer.test.js
```
Expected: all tests fail with `Cannot find module '../errorFixer.js'`

- [ ] **Step 3: Create `src/diagnostics/errorFixer.js` with the pure functions**

```js
// src/diagnostics/errorFixer.js
// Triage rules, stack parser, code fix pipeline, and fix log for the
// "Fix with AI" button in the Sitemap Error Log.

import { getFixGuidance } from './errorStore.js'

// ── Project root ──────────────────────────────────────────────────────────────
// Resolves the absolute path to the FlowAgent source root so Desktop Commander
// can read and edit files. Resolution order:
//   1. VITE_PROJECT_ROOT build-time env var  (set in .env.local)
//   2. localStorage 'fm_project_root'        (set in Settings)
//   3. null → code fixes disabled
export function getProjectRoot() {
  const env = import.meta.env?.VITE_PROJECT_ROOT
  if (env && String(env).trim()) return String(env).trim().replace(/\\/g, '/')

  const stored = typeof localStorage !== 'undefined'
    ? localStorage.getItem('fm_project_root')
    : null
  if (stored && stored.trim()) return stored.trim().replace(/\\/g, '/')

  return null
}

// ── Stack parser ──────────────────────────────────────────────────────────────
// Extracts the first `src/` file path + line number from a JS stack trace.
// Handles both Vite dev-server URL frames and relative-path frames.
// Line number is a scroll-focus hint only — not an authoritative patch anchor.
export function parseStack(stack) {
  if (!stack) return null
  for (const line of stack.split('\n')) {
    // Vite dev URL: http://localhost:5173/src/views/Chat.jsx?t=123:1130:22
    const devMatch = line.match(/https?:\/\/[^/]+\/(src\/[^?#\s)]+?)(?:\?[^:)]*)?:(\d+):\d+/)
    if (devMatch) return { filePath: devMatch[1], line: parseInt(devMatch[2], 10) }
    // Relative path: at Foo (src/views/Foo.jsx:55:10) or src/views/Foo.jsx:55:10
    const relMatch = line.match(/\(?(src\/[^:)\s]+):(\d+):\d+/)
    if (relMatch) return { filePath: relMatch[1], line: parseInt(relMatch[2], 10) }
  }
  return null
}

// ── Triage rules ──────────────────────────────────────────────────────────────
// Maps every error category (from getFixGuidance) to a FixPlan.
// Resolves deterministically before any agent or file I/O runs.
//
// FixPlan shapes:
//   { kind: 'service', action: { mode: 'repair'|'assist', op, target? }, auto: false }
//   { kind: 'code',    filePath, line, priorConfidence: 'high'|'medium'|'low' }
//   { kind: 'none',    reason: 'server_only'|'credentials'|'timeout'|'unknown'|'insufficient_context', suggestion }
export function triageError(err) {
  const guidance  = getFixGuidance(err)
  const category  = guidance.category
  const suggestion = guidance.suggestion
  const projectRoot = getProjectRoot()

  // ── Service: repair (immediate runtime changes) ──────────────────────────
  const flowAiCategories = ['Flow.AI empty response', 'Flow.AI step limit', 'Flow.AI / Agent', 'Flow.AI / Ollama']
  if (flowAiCategories.some(c => category.startsWith(c) || category === c)) {
    return { kind: 'service', action: { mode: 'repair', op: 'switch-model' }, auto: false }
  }

  if (category === 'Lazy load') {
    if (err.count === 1) {
      return { kind: 'service', action: { mode: 'repair', op: 'reload-app' }, auto: false }
    }
    return { kind: 'none', reason: 'unknown', suggestion }
  }

  // ── Service: assist (navigation + focus) ─────────────────────────────────
  if (category === 'Connection health') {
    return { kind: 'service', action: { mode: 'assist', op: 'focus-integration', target: '/connections' }, auto: false }
  }

  if (category === 'MCP / Tool execution') {
    return { kind: 'service', action: { mode: 'assist', op: 'open-log' }, auto: false }
  }

  // ── None: guidance only ───────────────────────────────────────────────────
  if (category === 'Network' || category === 'CORS') {
    return { kind: 'none', reason: 'server_only', suggestion }
  }
  if (category === 'Auth' || category === 'Permission') {
    return { kind: 'none', reason: 'credentials', suggestion }
  }
  if (category === 'Timeout') {
    return { kind: 'none', reason: 'timeout', suggestion }
  }

  // ── Code: agent-assisted repair ───────────────────────────────────────────
  // Only when project root is configured and stack has a src/ path.
  const codeCategories = [
    'Null reference', 'Undefined reference', 'Type error',
    'JSON/Syntax', 'React render loop', 'React key warning', 'Runtime error',
  ]
  if (codeCategories.includes(category)) {
    if (!projectRoot) {
      return { kind: 'none', reason: 'insufficient_context',
        suggestion: 'Set VITE_PROJECT_ROOT in .env.local to enable automatic code repair.' }
    }
    const parsed = parseStack(err.stack)
    if (!parsed) {
      return { kind: 'none', reason: 'insufficient_context', suggestion }
    }
    const priorConfidence =
      category === 'Null reference' || category === 'Undefined reference' ? 'high' :
      category === 'React render loop' ? 'medium' : 'medium'
    return { kind: 'code', filePath: parsed.filePath, line: parsed.line, priorConfidence }
  }

  // ── Fallback: try code if stack has src/ path ─────────────────────────────
  if (projectRoot) {
    const parsed = parseStack(err.stack)
    if (parsed) {
      return { kind: 'code', filePath: parsed.filePath, line: parsed.line, priorConfidence: 'low' }
    }
  }

  return { kind: 'none', reason: 'unknown', suggestion }
}

// ── Diff validation ───────────────────────────────────────────────────────────
// Two-layer check run before the Approve button is enabled.
// Layer 1: structural (original found, replacement differs, non-empty)
// Layer 2: bracket balance sanity check for JS/TS files
export function validateDiff(original, replacement, fileContent) {
  if (!original || typeof original !== 'string' || original.length === 0) {
    return { ok: false, reason: 'empty-original' }
  }
  if (!fileContent.includes(original)) {
    return { ok: false, reason: 'not-found' }
  }
  if (replacement === original) {
    return { ok: false, reason: 'no-change' }
  }
  if (!replacement || replacement.trim().length === 0) {
    return { ok: false, reason: 'empty-replacement' }
  }

  // Bracket balance check — catches catastrophically broken replacements
  const patched = fileContent.replace(original, replacement)
  const opens   = (patched.match(/[{([]/g)  ?? []).length
  const closes  = (patched.match(/[})\]]/g) ?? []).length
  if (Math.abs(opens - closes) > 4) {
    return { ok: false, reason: 'syntax-imbalance' }
  }

  return { ok: true }
}

// ── Fix log ───────────────────────────────────────────────────────────────────
const FIX_LOG_KEY = 'fm_fixlog_v1'

export function appendFixLog(entry) {
  try {
    const raw  = sessionStorage.getItem(FIX_LOG_KEY)
    const log  = raw ? JSON.parse(raw) : []
    log.push({ ...entry, timestamp: entry.timestamp ?? Date.now() })
    sessionStorage.setItem(FIX_LOG_KEY, JSON.stringify(log.slice(-100)))
  } catch { /* quota — silently skip */ }
}

export function getFixLog() {
  try {
    const raw = sessionStorage.getItem(FIX_LOG_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}
```

- [ ] **Step 4: Run tests — verify they all pass**

```
npm run test:run -- src/diagnostics/__tests__/errorFixer.test.js
```
Expected: all tests pass (28 assertions)

- [ ] **Step 5: Commit**

```bash
git add src/diagnostics/errorFixer.js src/diagnostics/__tests__/errorFixer.test.js
git commit -m "feat(error-repair): parseStack + triageError + validateDiff with tests"
```

---

## Task 2: `errorStore.js` — fixStatus field + markFixed + markRejected

**Files:**
- Modify: `src/diagnostics/errorStore.js`

- [ ] **Step 1: Add fixStatus to the error record in `captureError`**

In `src/diagnostics/errorStore.js`, find the block starting with `const err = {` (around line 95) and add `fixStatus: 'none'` as the last field before the closing brace:

```js
  const err = {
    id:            `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    message:       message ?? '(no message)',
    stack:         stack  ?? null,
    source:        source ?? null,
    lineno:        lineno ?? null,
    colno:         colno  ?? null,
    routePath,
    pageId,
    pageLabel,
    timestamp:     Date.now(),
    count:         1,
    lastOccurredAt: Date.now(),
    dedupKey,
    fixStatus:     'none',
  }
```

- [ ] **Step 2: Add `markFixed` and `markRejected` after `dismissError`**

Find `export function dismissError(id)` and add after its closing brace:

```js
/** Mark an error as fixed (diff approved and applied). Row stays in the log with a Fixed badge. */
export function markFixed(id) {
  const existing = _errors.find(e => e.id === id)
  if (!existing) return
  existing.fixStatus = 'fixed'
  save()
  notify()
}

/** Mark an error fix as rejected (user clicked Reject on the diff). */
export function markRejected(id) {
  const existing = _errors.find(e => e.id === id)
  if (!existing) return
  existing.fixStatus = 'rejected'
  save()
  notify()
}
```

- [ ] **Step 3: Export `markFixed` and `markRejected` — verify they appear in the export block**

Both functions use `export function` so they are already exported. Confirm the file now exports: `getErrors`, `clearErrors`, `dismissError`, `markFixed`, `markRejected`, `onErrorsChange`, `offErrorsChange`, `captureError`, `getFixGuidance`, `initErrorCapture`.

- [ ] **Step 4: Run the full test suite to confirm nothing is broken**

```
npm run test:run
```
Expected: all existing tests pass; 0 new failures.

- [ ] **Step 5: Commit**

```bash
git add src/diagnostics/errorStore.js
git commit -m "feat(error-repair): add fixStatus field + markFixed + markRejected to errorStore"
```

---

## Task 3: `DiffView.jsx` — two-column diff renderer

**Files:**
- Create: `src/views/sitemap/DiffView.jsx`

- [ ] **Step 1: Create the `src/views/sitemap/` directory and `DiffView.jsx`**

```jsx
// src/views/sitemap/DiffView.jsx
// Two-column "Before / After" diff renderer.
// Renders original and replacement as parallel line tables — no external diff
// library needed because original/replacement are exact verbatim strings.

export function DiffView({ original, replacement, filePath }) {
  const beforeLines = (original   ?? '').split('\n')
  const afterLines  = (replacement ?? '').split('\n')
  const rowCount    = Math.max(beforeLines.length, afterLines.length)

  return (
    <div
      className="rounded-lg overflow-hidden text-[11px] font-mono w-full"
      style={{ border: '1px solid rgba(255,255,255,0.08)' }}
    >
      {/* Header row */}
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div
          className="px-3 py-1.5 text-[10px] font-sans text-rose-300/60 tracking-wide"
          style={{ background: 'rgba(239,68,68,0.06)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          Before — {filePath}
        </div>
        <div
          className="px-3 py-1.5 text-[10px] font-sans text-emerald-300/60 tracking-wide"
          style={{
            background: 'rgba(52,211,153,0.06)',
            borderBottom: '1px solid rgba(255,255,255,0.06)',
            borderLeft: '1px solid rgba(255,255,255,0.06)',
          }}
        >
          After
        </div>
      </div>

      {/* Diff rows */}
      <div
        className="grid overflow-y-auto"
        style={{ gridTemplateColumns: '1fr 1fr', maxHeight: 320 }}
      >
        {Array.from({ length: rowCount }, (_, i) => {
          const before = beforeLines[i] ?? ''
          const after  = afterLines[i]  ?? ''
          const changed = before !== after
          return (
            <div key={i} className="contents">
              <div
                className="px-3 py-0.5 whitespace-pre leading-5 min-h-[1.25rem]"
                style={{
                  background: changed ? 'rgba(239,68,68,0.08)' : 'transparent',
                  color: changed ? 'rgba(252,165,165,0.85)' : 'rgba(255,255,255,0.30)',
                }}
              >
                {before}
              </div>
              <div
                className="px-3 py-0.5 whitespace-pre leading-5 min-h-[1.25rem]"
                style={{
                  background: changed ? 'rgba(52,211,153,0.08)' : 'transparent',
                  color: changed ? 'rgba(110,231,183,0.85)' : 'rgba(255,255,255,0.30)',
                  borderLeft: '1px solid rgba(255,255,255,0.05)',
                }}
              >
                {after}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Smoke-test by importing in the browser**

Open `http://localhost:5173/sitemap` in the browser and check there are no console errors (the file isn't used yet, but the import will be exercised in Task 5).

- [ ] **Step 3: Commit**

```bash
git add src/views/sitemap/DiffView.jsx
git commit -m "feat(error-repair): DiffView two-column diff renderer"
```

---

## Task 4: `errorFixer.js` — code fix pipeline (runCodeFix + applyFix)

**Files:**
- Modify: `src/diagnostics/errorFixer.js`
- Modify: `src/diagnostics/__tests__/errorFixer.test.js`

- [ ] **Step 1: Add the failing tests for `runCodeFix` and `applyFix`**

Append to `src/diagnostics/__tests__/errorFixer.test.js`:

```js
// ── runCodeFix ────────────────────────────────────────────────────────────────

import { runCodeFix, applyFix } from '../errorFixer.js'

// Mock runTool and chatJson — these call external services
vi.mock('../../mcp/services/mcpExecutionService.js', () => ({
  runTool: vi.fn(),
}))
vi.mock('../../lib/llm/ollama.js', () => ({
  chatJson: vi.fn(),
}))

import { runTool } from '../../mcp/services/mcpExecutionService.js'
import { chatJson } from '../../lib/llm/ollama.js'

// Mock localMCPStorage.listTools to return a fake Desktop Commander tool
vi.mock('../../mcp/storage/localMCPStorage.js', () => ({
  localMCPStorage: {
    listTools: vi.fn(() => [
      { id: 'dc_read_file', integrationId: 'desktop_commander', toolName: 'read_file', displayName: 'Read File', riskLevel: 'read', permissionMode: 'auto' },
      { id: 'dc_edit_block', integrationId: 'desktop_commander', toolName: 'edit_block', displayName: 'Edit Block', riskLevel: 'write', permissionMode: 'auto' },
    ]),
  },
}))

describe('runCodeFix', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('fm_project_root', 'C:/FlowAgent')
    vi.clearAllMocks()
  })

  it('returns null when project root is not set', async () => {
    localStorage.clear()
    const err = { type: 'uncaught', message: 'Cannot read properties of null', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toBeNull()
  })

  it('returns null when stack has no src/ path', async () => {
    const err = { type: 'uncaught', message: 'error', stack: 'at node_modules/react:1:1', count: 1 }
    expect(await runCodeFix(err)).toBeNull()
  })

  it('returns null when read_file tool is not found', async () => {
    const { localMCPStorage } = await import('../../mcp/storage/localMCPStorage.js')
    localMCPStorage.listTools.mockReturnValue([]) // no tools
    const err = { type: 'uncaught', message: 'error', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toBeNull()
  })

  it('returns null when Desktop Commander read_file fails', async () => {
    runTool.mockResolvedValue({ success: false, executionId: 'x', error: 'not connected' })
    const err = { type: 'uncaught', message: 'error', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toBeNull()
  })

  it('returns null when Ollama chatJson returns null', async () => {
    runTool.mockResolvedValue({ success: true, executionId: 'x', output: 'const x = 1;' })
    chatJson.mockResolvedValue(null)
    const err = { type: 'uncaught', message: 'error', stack: 'at Foo (src/Foo.jsx:10:5)', count: 1 }
    expect(await runCodeFix(err)).toBeNull()
  })

  it('returns a CodeFixResult when pipeline succeeds', async () => {
    runTool.mockResolvedValue({ success: true, executionId: 'x', output: 'const x = nme;' })
    chatJson.mockResolvedValue({
      explanation: 'Variable was misspelled',
      original: 'nme',
      replacement: 'name',
      confidence: 'high',
    })
    const err = {
      type: 'uncaught',
      message: 'ReferenceError: nme is not defined',
      stack: 'at Foo (src/Foo.jsx:1:9)',
      count: 1,
    }
    const result = await runCodeFix(err)
    expect(result).not.toBeNull()
    expect(result.explanation).toBe('Variable was misspelled')
    expect(result.original).toBe('nme')
    expect(result.replacement).toBe('name')
    expect(result.confidence).toBe('high')
    expect(result.filePath).toBe('src/Foo.jsx')
    expect(result.fileContent).toBe('const x = nme;')
  })
})

describe('applyFix', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('calls edit_block with correct params', async () => {
    runTool.mockResolvedValue({ success: true, executionId: 'x' })
    await applyFix('C:/FlowAgent/src/Foo.jsx', 'nme', 'name')
    expect(runTool).toHaveBeenCalledWith(expect.objectContaining({
      toolId: 'dc_edit_block',
      input: { path: 'C:/FlowAgent/src/Foo.jsx', old_string: 'nme', new_string: 'name' },
    }))
  })

  it('throws when edit_block returns failure', async () => {
    runTool.mockResolvedValue({ success: false, executionId: 'x', error: 'file changed' })
    await expect(applyFix('C:/FlowAgent/src/Foo.jsx', 'nme', 'name')).rejects.toThrow('file changed')
  })
})
```

- [ ] **Step 2: Run tests — confirm they all fail (functions not yet implemented)**

```
npm run test:run -- src/diagnostics/__tests__/errorFixer.test.js
```
Expected: `runCodeFix` and `applyFix` tests fail with `is not a function`

- [ ] **Step 3: Append `findDesktopCommanderTool`, `runCodeFix`, and `applyFix` to `errorFixer.js`**

Add to the end of `src/diagnostics/errorFixer.js`:

```js
// ── Desktop Commander tool lookup ─────────────────────────────────────────────
// Looks up a named Desktop Commander tool from localMCPStorage at runtime.
// Returns null if Desktop Commander is not connected or the tool doesn't exist.
function findDesktopCommanderTool(toolName) {
  // Import at call time to avoid circular deps and to always see the live store
  const { localMCPStorage } = require('../../mcp/storage/localMCPStorage.js') // handled by bundler
  return localMCPStorage.listTools().find(
    t => t.toolName === toolName &&
         (t.integrationId === 'desktop_commander' || t.integrationId.toLowerCase().includes('desktop'))
  ) ?? null
}
```

Wait — `require()` won't work in an ES module. Instead use a top-level static import (the bundler tree-shakes unused paths). Replace the helper with a static import at the top of the file. Here is the full addition to append to `errorFixer.js`:

```js
// ── Imports needed for the async pipeline ─────────────────────────────────────
// (placed here rather than at top so pure-function tests don't need the mocks)
import { localMCPStorage } from '../mcp/storage/localMCPStorage.js'
import { runTool } from '../mcp/services/mcpExecutionService.js'
import { chatJson } from '../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../lib/llm/ollamaConfig.js'

function findDesktopCommanderTool(toolName) {
  return localMCPStorage.listTools().find(
    t => t.toolName === toolName &&
         (t.integrationId === 'desktop_commander' || t.integrationId.toLowerCase().includes('desktop'))
  ) ?? null
}

// ── Code fix pipeline ─────────────────────────────────────────────────────────
// Runs only when triageError returns { kind: 'code' }.
// Returns a CodeFixResult or null on any failure.
//
// CodeFixResult: { explanation, original, replacement, confidence, filePath, line, absolutePath, fileContent }
export async function runCodeFix(err) {
  const projectRoot = getProjectRoot()
  if (!projectRoot) return null

  const parsed = parseStack(err.stack)
  if (!parsed) return null

  const { filePath, line } = parsed
  const absolutePath = `${projectRoot}/${filePath}`

  // Stage 1 — read file via Desktop Commander
  const readTool = findDesktopCommanderTool('read_file')
  if (!readTool) return null

  const readResult = await runTool({ toolId: readTool.id, input: { path: absolutePath }, sourceSurface: 'other' })
  if (!readResult.success) return null

  const fileContent =
    typeof readResult.output === 'string' ? readResult.output :
    typeof readResult.output?.content === 'string' ? readResult.output.content : null
  if (!fileContent) return null

  // Stage 2 — optionally read imported files for cross-module errors
  let extraContext = ''
  const needsMultiFile = /is not a function|is not exported|has no exported member/i.test(err.message ?? '')
  if (needsMultiFile) {
    const importMatches = [...fileContent.matchAll(/^import\s+.*?from\s+['"](\.[^'"]+)['"]/gm)]
    const localImports  = importMatches.map(m => m[1]).filter(Boolean).slice(0, 3)
    for (const imp of localImports) {
      const dir          = absolutePath.replace(/\/[^/]+$/, '')
      const candidate    = imp.replace(/^\.\//, '')
      const resolved     = `${dir}/${candidate}`
      const withExt      = resolved.match(/\.[jt]sx?$/) ? resolved : `${resolved}.js`
      const extra = await runTool({ toolId: readTool.id, input: { path: withExt }, sourceSurface: 'other' })
      if (extra.success) {
        const content = typeof extra.output === 'string' ? extra.output : extra.output?.content
        if (content) extraContext += `\n\n// Imported file: ${imp}\n${String(content).slice(0, 3000)}`
      }
    }
  }

  // Stage 3 — structured JSON prompt to Ollama
  const topFrames = (err.stack ?? '').split('\n')
    .filter(l => l.includes('src/'))
    .slice(0, 3)
    .join('\n')

  const messages = [
    {
      role: 'system',
      content:
        'You are a precise code repair agent for a React/TypeScript codebase.\n' +
        'Return ONLY valid JSON — no explanation, no markdown, no text outside the object.\n' +
        'Do not invent imports, variables, or helper functions unless they already exist in the file.\n' +
        'Prefer the smallest exact patch over a rewrite.',
    },
    {
      role: 'user',
      content:
        `Error type: ${err.type}\n` +
        `Message: ${err.message}\n` +
        `File: ${filePath} (line ${line ?? 'unknown'}, treat as a hint only)\n` +
        `Stack (top src/ frames):\n${topFrames}\n\n` +
        `File content:\n${fileContent.slice(0, 12000)}${extraContext}\n\n` +
        `Return JSON:\n` +
        `{\n` +
        `  "explanation": "one sentence — what was wrong and why this fixes it",\n` +
        `  "original": "exact contiguous lines from the file to replace (copy verbatim)",\n` +
        `  "replacement": "corrected lines",\n` +
        `  "confidence": "high | medium | low"\n` +
        `}\n\n` +
        `Rules:\n` +
        `- "original" must be a verbatim substring of the file content above\n` +
        `- minimal change only — fix the error, nothing else\n` +
        `- if you cannot produce a targeted fix, return { "confidence": "low", "original": "", "replacement": "", "explanation": "reason" }`,
    },
  ]

  const result = await chatJson(messages, { num_ctx: 16384 })
  if (!result) return null

  return {
    explanation:  String(result.explanation  ?? ''),
    original:     String(result.original     ?? ''),
    replacement:  String(result.replacement  ?? ''),
    confidence:   ['high', 'medium', 'low'].includes(result.confidence) ? result.confidence : 'low',
    filePath,
    line,
    absolutePath,
    fileContent,
    model:        OLLAMA_CONFIG.model,
  }
}

// ── Apply fix ─────────────────────────────────────────────────────────────────
// Called on user approval. Calls Desktop Commander edit_block to write the
// replacement. Throws with an error message on failure (caller handles UI).
export async function applyFix(absolutePath, original, replacement) {
  const editTool = findDesktopCommanderTool('edit_block')
  if (!editTool) throw new Error('Desktop Commander edit_block tool not found — check /connections')

  const result = await runTool({
    toolId: editTool.id,
    input: { path: absolutePath, old_string: original, new_string: replacement },
    sourceSurface: 'other',
  })

  if (!result.success) throw new Error(result.error ?? 'edit_block returned failure')

  appendFixLog({
    kind: 'code',
    filePath: absolutePath,
    applied: true,
    model: OLLAMA_CONFIG.model,
    outcome: 'approved',
    timestamp: Date.now(),
  })
}
```

- [ ] **Step 4: Fix the import paths** — `errorFixer.js` sits at `src/diagnostics/`, so paths to sibling packages need `../`:

The imports added above already use `../mcp/...` and `../lib/...` which is correct from `src/diagnostics/`.

- [ ] **Step 5: Run tests — all should pass**

```
npm run test:run -- src/diagnostics/__tests__/errorFixer.test.js
```
Expected: all tests pass. The mocks intercept `runTool` and `chatJson`.

- [ ] **Step 6: Commit**

```bash
git add src/diagnostics/errorFixer.js src/diagnostics/__tests__/errorFixer.test.js
git commit -m "feat(error-repair): runCodeFix + applyFix + fix log pipeline with tests"
```

---

## Task 5: `ErrorFixPanel.jsx` — complete panel component

**Files:**
- Create: `src/views/sitemap/ErrorFixPanel.jsx`

This component owns the full fix session lifecycle. It renders as a `createPortal` modal with the same LIQUID_GLASS treatment as the existing `DetailPanel` in `Sitemap.jsx`.

- [ ] **Step 1: Create `src/views/sitemap/ErrorFixPanel.jsx`**

```jsx
// src/views/sitemap/ErrorFixPanel.jsx
// Side-by-side fix panel. Left column: error context. Right column: fix surface.
// Nine states: triaging | service/repair | service/assist | code/loading |
//              code/ready | code/reasoning-only | cannot-inspect-file |
//              needs-more-context | applied
//
// Props:
//   error    — one errorStore error record
//   onClose  — called when the panel is dismissed

import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import {
  Wrench, X, CheckCircle2, AlertTriangle, Loader2, ChevronRight,
  Bot, ExternalLink, Info,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { triageError, runCodeFix, applyFix, validateDiff } from '../../diagnostics/errorFixer.js'
import { getFixGuidance, markFixed, markRejected } from '../../diagnostics/errorStore.js'
import { setOllamaModel, OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { DiffView } from './DiffView.jsx'

// ── Severity colours (mirrors errorStore SEVERITY_COLOR) ──────────────────────
const SEVERITY_COLOR = {
  critical: '#f87171',
  high:     '#fb923c',
  medium:   '#facc15',
  low:      '#60a5fa',
}

// ── Left column — always the same regardless of panel state ──────────────────
function ErrorContext({ err, plan, guidance }) {
  return (
    <div className="flex flex-col gap-4 overflow-y-auto pr-4" style={{ flex: '0 0 38%' }}>
      {/* Type badge + message */}
      <div className="flex flex-col gap-2">
        <span
          className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded w-fit"
          style={{ background: `${SEVERITY_COLOR[guidance.severity]}20`, color: SEVERITY_COLOR[guidance.severity] }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: SEVERITY_COLOR[guidance.severity] }}
          />
          {guidance.severity} · {guidance.category}
        </span>
        <p className="text-[12px] text-white/70 leading-5 break-words">{err.message}</p>
      </div>

      {/* Guidance */}
      <div
        className="rounded-lg p-3 text-[11px] text-white/45 leading-relaxed"
        style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}
      >
        <div className="flex items-center gap-1.5 mb-1 text-white/30">
          <Info size={10} />
          <span className="text-[10px] font-medium uppercase tracking-wider">Guidance</span>
        </div>
        {guidance.suggestion}
      </div>

      {/* Triage decision chip */}
      <div className="text-[10px] text-white/25 flex items-center gap-1.5">
        <Wrench size={9} />
        {plan.kind === 'service' && plan.action.mode === 'repair' && 'Service repair'}
        {plan.kind === 'service' && plan.action.mode === 'assist' && 'Navigation assist'}
        {plan.kind === 'code'    && 'Code fix'}
        {plan.kind === 'none'   && 'Guidance only'}
      </div>

      {/* Stack trace */}
      {err.stack && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-white/20 uppercase tracking-wider">Stack</span>
          <pre
            className="text-[9px] text-white/25 overflow-x-auto leading-4 whitespace-pre-wrap break-all rounded p-2"
            style={{ background: 'rgba(0,0,0,0.3)', maxHeight: 160 }}
          >
            {err.stack.slice(0, 800)}
          </pre>
        </div>
      )}
    </div>
  )
}

// ── Right column states ───────────────────────────────────────────────────────

function StateTriaging() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 h-full text-white/30">
      <Loader2 size={20} className="animate-spin text-indigo-400/60" />
      <span className="text-[12px]">Analysing error…</span>
    </div>
  )
}

function StateServiceRepair({ plan, onConfirm, busy }) {
  const opLabels = {
    'switch-model': `Switch Ollama model to a 7B+ model (currently: ${OLLAMA_CONFIG.model})`,
    'reload-app':   'Hard-refresh the page to clear stale chunk cache',
    'retry-connection': 'Retry the failing connection health check',
    'restart-ollama': 'Restart the Ollama service',
  }
  return (
    <div className="flex flex-col gap-5 h-full">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] text-white/35 uppercase tracking-wider">Proposed fix</span>
        <p className="text-[13px] text-white/70 leading-5">
          {opLabels[plan.action.op] ?? plan.action.op}
        </p>
      </div>
      <div
        className="rounded-lg p-3 text-[11px] text-amber-300/60"
        style={{ background: 'rgba(251,191,36,0.05)', border: '1px solid rgba(251,191,36,0.12)' }}
      >
        This change updates your local settings only — no code files are modified.
      </div>
      <button
        onClick={onConfirm}
        disabled={busy}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium text-white/80 hover:text-white transition-colors disabled:opacity-40"
        style={{ background: 'rgba(99,102,241,0.20)', border: '1px solid rgba(99,102,241,0.30)' }}
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
        Confirm &amp; Apply
      </button>
    </div>
  )
}

function StateServiceAssist({ plan, onGo }) {
  const destLabels = {
    'open-connections':    '/connections — Integrations',
    'focus-integration':   '/connections — check the flagged integration',
    'open-log':            '/connections/log — Execution Log',
  }
  return (
    <div className="flex flex-col gap-5 h-full">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] text-white/35 uppercase tracking-wider">Navigation assist</span>
        <p className="text-[13px] text-white/70 leading-5">
          Navigate to {destLabels[plan.action.op] ?? plan.action.op} and check the connection status.
        </p>
      </div>
      <div
        className="rounded-lg p-3 text-[11px] text-sky-300/60"
        style={{ background: 'rgba(56,189,248,0.05)', border: '1px solid rgba(56,189,248,0.12)' }}
      >
        This opens the relevant page but does not dismiss the error — the error will clear once the underlying issue is resolved.
      </div>
      <button
        onClick={onGo}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium text-white/70 hover:text-white transition-colors"
        style={{ background: 'rgba(56,189,248,0.10)', border: '1px solid rgba(56,189,248,0.20)' }}
      >
        <ExternalLink size={13} />
        Open →
      </button>
    </div>
  )
}

function StateCodeLoading({ filePath }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 h-full text-white/30">
      <Loader2 size={20} className="animate-spin text-indigo-400/60" />
      <span className="text-[12px]">Reading <code className="text-white/40">{filePath}</code>…</span>
      <span className="text-[11px] text-white/20">Calling Ollama for a targeted fix</span>
    </div>
  )
}

function StateCodeReady({ fixResult, onApprove, onReject, busy }) {
  const validation = validateDiff(fixResult.original, fixResult.replacement, fixResult.fileContent)
  const canApprove = validation.ok && !busy

  const confColor = { high: 'text-emerald-400', medium: 'text-amber-400', low: 'text-rose-400' }

  return (
    <div className="flex flex-col gap-4 h-full overflow-y-auto">
      {/* Explanation + confidence */}
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] text-white/60 leading-5 flex-1">{fixResult.explanation}</p>
        <span className={`text-[10px] font-bold uppercase tracking-wider flex-shrink-0 ${confColor[fixResult.confidence]}`}>
          {fixResult.confidence} confidence
        </span>
      </div>
      {fixResult.model && (
        <span className="text-[10px] text-white/20">Model: {fixResult.model}</span>
      )}

      {/* Validation warning */}
      {!validation.ok && (
        <div className="rounded-lg px-3 py-2 text-[11px] text-rose-300/70"
          style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.15)' }}>
          Validation: {validation.reason === 'syntax-imbalance'
            ? 'The patched file has unbalanced brackets — review carefully before approving.'
            : validation.reason}
        </div>
      )}

      {/* Diff view */}
      <DiffView
        original={fixResult.original}
        replacement={fixResult.replacement}
        filePath={fixResult.filePath}
      />

      {/* Actions */}
      <div className="flex gap-2 mt-auto pt-2">
        <button
          onClick={onApprove}
          disabled={!canApprove}
          className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium text-white/80 hover:text-white transition-colors disabled:opacity-30"
          style={{ background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.25)' }}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
          Approve &amp; Apply
        </button>
        <button
          onClick={onReject}
          disabled={busy}
          className="px-4 py-2.5 rounded-lg text-[13px] text-white/40 hover:text-white/60 transition-colors disabled:opacity-30"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          Reject
        </button>
      </div>
    </div>
  )
}

function StateReasoningOnly({ fixResult, errId, onOpenChat, onClose }) {
  return (
    <div className="flex flex-col gap-4 h-full">
      <div
        className="rounded-lg p-3 text-[11px] text-amber-300/70"
        style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.15)' }}
      >
        The model produced an explanation but couldn't pinpoint an exact block to replace. Review the suggestion manually.
      </div>
      {fixResult?.explanation && (
        <p className="text-[12px] text-white/55 leading-5">{fixResult.explanation}</p>
      )}
      <button
        onClick={onOpenChat}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] text-white/60 hover:text-white/80 transition-colors"
        style={{ background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.18)' }}
      >
        <Bot size={13} />
        Open in Chat →
      </button>
    </div>
  )
}

function StateCannotInspect() {
  const navigate = useNavigate()
  return (
    <div className="flex flex-col gap-4 h-full">
      <div
        className="rounded-lg p-3 text-[11px] text-rose-300/70"
        style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)' }}
      >
        Desktop Commander is not connected, or the file path is outside its allowed directory.
      </div>
      <p className="text-[11px] text-white/35 leading-5">
        Connect Desktop Commander in <code>/connections</code> and ensure it has access to the project root. Then set <code>VITE_PROJECT_ROOT</code> in <code>.env.local</code>.
      </p>
      <button
        onClick={() => navigate('/connections')}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] text-white/60 hover:text-white/80 transition-colors"
        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
      >
        <ExternalLink size={13} />
        Open /connections
      </button>
    </div>
  )
}

function StateNeedsContext({ plan }) {
  return (
    <div className="flex flex-col gap-4 h-full">
      <div
        className="rounded-lg p-3 text-[11px] text-white/40 leading-relaxed"
        style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}
      >
        <div className="font-medium text-white/50 mb-1">
          {plan.reason === 'server_only' && 'Server-side change required'}
          {plan.reason === 'credentials' && 'Credentials need updating'}
          {plan.reason === 'timeout'     && 'Service may be unresponsive'}
          {plan.reason === 'insufficient_context' && 'Not enough context for auto-repair'}
          {plan.reason === 'unknown'     && 'No automated fix available'}
        </div>
        {plan.suggestion}
      </div>
    </div>
  )
}

function StateApplied({ filePath, onClose }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 h-full">
      <CheckCircle2 size={32} className="text-emerald-400" />
      <div className="text-center">
        <p className="text-[13px] text-white/70 font-medium">Fix applied</p>
        <p className="text-[11px] text-white/35 mt-1">
          <code className="text-white/45">{filePath}</code> has been updated.
          The error row is marked as fixed — it will disappear when you clear resolved errors.
        </p>
      </div>
      <button
        onClick={onClose}
        className="mt-2 px-5 py-2 rounded-lg text-[12px] text-white/60 hover:text-white/80 transition-colors"
        style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.10)' }}
      >
        Close
      </button>
    </div>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────
export function ErrorFixPanel({ error, onClose }) {
  const navigate = useNavigate()

  // Panel state machine
  // 'triaging' → 'service_repair' | 'service_assist' | 'code_loading' | 'none' | 'cannot_inspect'
  // 'code_loading' → 'code_ready' | 'reasoning_only' | 'cannot_inspect' | 'needs_context'
  // 'service_repair' → 'applied' (on confirm)
  // 'code_ready' → 'applied' (on approve) | (reset on reject)
  const [phase,     setPhase    ] = useState('triaging')
  const [plan,      setPlan     ] = useState(null)
  const [fixResult, setFixResult] = useState(null)
  const [busy,      setBusy     ] = useState(false)
  const [applyErr,  setApplyErr ] = useState(null)

  const guidance = getFixGuidance(error)

  // Run triage synchronously on mount, then kick off async code read if needed
  useEffect(() => {
    const fp = triageError(error)
    setPlan(fp)

    if (fp.kind === 'service') {
      setPhase(fp.action.mode === 'repair' ? 'service_repair' : 'service_assist')
    } else if (fp.kind === 'none') {
      setPhase('none')
    } else if (fp.kind === 'code') {
      setPhase('code_loading')
      runCodeFix(error).then(result => {
        if (!result) {
          setPhase('cannot_inspect')
          return
        }
        if (!result.original) {
          setFixResult(result)
          setPhase('reasoning_only')
          return
        }
        setFixResult(result)
        setPhase('code_ready')
      })
    }
  }, [error.id]) // re-run only when a different error is opened

  const handleServiceConfirm = useCallback(async () => {
    if (!plan || plan.kind !== 'service') return
    setBusy(true)
    try {
      if (plan.action.op === 'switch-model') {
        // Suggest the first 7B+ model name — user can adjust in gear menu
        setOllamaModel('llama3.1:8b')
      } else if (plan.action.op === 'reload-app') {
        window.location.reload()
        return
      }
      setPhase('applied')
    } finally {
      setBusy(false)
    }
  }, [plan])

  const handleAssistGo = useCallback(() => {
    if (!plan || plan.kind !== 'service') return
    const dest = plan.action.op === 'open-log'          ? '/connections/log' :
                 plan.action.op === 'focus-integration'  ? '/connections'     :
                 '/connections'
    navigate(dest)
    onClose()
  }, [plan, navigate, onClose])

  const handleApprove = useCallback(async () => {
    if (!fixResult) return
    setBusy(true)
    setApplyErr(null)
    try {
      await applyFix(fixResult.absolutePath, fixResult.original, fixResult.replacement)
      markFixed(error.id)
      setPhase('applied')
    } catch (e) {
      setApplyErr(String(e?.message ?? e))
    } finally {
      setBusy(false)
    }
  }, [fixResult, error.id])

  const handleReject = useCallback(() => {
    markRejected(error.id)
    onClose()
  }, [error.id, onClose])

  const handleOpenChat = useCallback(() => {
    // Fallback to Level 2 "Debug with AI" path — just close the panel and
    // let the caller's onDebugError handle it (or navigate manually).
    onClose()
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-md flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="relative flex flex-col w-full rounded-2xl overflow-hidden"
        style={{
          maxWidth: 900,
          height: '85vh',
          background: 'linear-gradient(160deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.04) 50%, rgba(255,255,255,0.07) 100%)',
          backdropFilter: 'blur(40px) saturate(180%)',
          WebkitBackdropFilter: 'blur(40px) saturate(180%)',
          border: '1px solid rgba(255,255,255,0.13)',
          boxShadow: '0 30px 80px rgba(0,0,0,0.65), 0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(255,255,255,0.05)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center gap-3 px-5 py-3.5 flex-shrink-0"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}
        >
          <Wrench size={14} className="text-indigo-400/60" />
          <span className="text-[13px] font-medium text-white/60">Fix with AI</span>
          <button
            onClick={onClose}
            className="ml-auto text-white/25 hover:text-white/60 transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        {/* Body — two columns */}
        <div className="flex gap-5 p-5 overflow-hidden flex-1 min-h-0">
          {/* Left: error context */}
          {plan && (
            <ErrorContext err={error} plan={plan} guidance={guidance} />
          )}

          {/* Divider */}
          <div className="w-px flex-shrink-0" style={{ background: 'rgba(255,255,255,0.07)' }} />

          {/* Right: fix surface */}
          <div className="flex-1 overflow-y-auto">
            {phase === 'triaging'       && <StateTriaging />}
            {phase === 'service_repair' && plan && <StateServiceRepair plan={plan} onConfirm={handleServiceConfirm} busy={busy} />}
            {phase === 'service_assist' && plan && <StateServiceAssist plan={plan} onGo={handleAssistGo} />}
            {phase === 'code_loading'   && plan?.kind === 'code' && <StateCodeLoading filePath={plan.filePath} />}
            {phase === 'code_ready'     && fixResult && (
              <>
                {applyErr && (
                  <div className="mb-3 rounded-lg px-3 py-2 text-[11px] text-rose-300/70"
                    style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.15)' }}>
                    Apply failed: {applyErr}
                  </div>
                )}
                <StateCodeReady fixResult={fixResult} onApprove={handleApprove} onReject={handleReject} busy={busy} />
              </>
            )}
            {phase === 'reasoning_only' && <StateReasoningOnly fixResult={fixResult} errId={error.id} onOpenChat={handleOpenChat} onClose={onClose} />}
            {phase === 'cannot_inspect' && <StateCannotInspect />}
            {phase === 'none'           && plan?.kind === 'none' && <StateNeedsContext plan={plan} />}
            {phase === 'applied'        && <StateApplied filePath={fixResult?.filePath ?? plan?.filePath ?? ''} onClose={onClose} />}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
```

- [ ] **Step 2: Start the dev server and navigate to `/sitemap` — confirm no import errors**

```
npm run dev
```
Open `http://localhost:5173/sitemap`. The panel is not wired up yet, but the imports must resolve without error. Check browser console for any red import errors.

- [ ] **Step 3: Commit**

```bash
git add src/views/sitemap/ErrorFixPanel.jsx
git commit -m "feat(error-repair): ErrorFixPanel — all 9 states wired to fix pipeline"
```

---

## Task 6: Wire `Wrench` button into `Sitemap.jsx`

**Files:**
- Modify: `src/views/Sitemap.jsx`

- [ ] **Step 1: Add imports at the top of `Sitemap.jsx`**

Find the existing lucide import line (it starts with `import { Map, AlertTriangle,...`). Add `Wrench` to that list and add the panel import below the existing imports:

```js
// Add Wrench to the existing lucide import (it already imports Bot, etc.)
import {
  Map, AlertTriangle, CheckCircle2, XCircle, Circle,
  ChevronRight, ExternalLink, Trash2, RefreshCw, X,
  Clock, Hash, FileCode, ArrowRight, AlertCircle, Info, Bot, Wrench,
} from 'lucide-react'

// Add after the existing diagnostics imports:
import { ErrorFixPanel } from './sitemap/ErrorFixPanel.jsx'
```

- [ ] **Step 2: Update `ErrorLogTable` to accept and use `onFixError`**

Find `function ErrorLogTable({ errors, onSelectPage, onDebugError })` and change the signature:

```js
function ErrorLogTable({ errors, onSelectPage, onDebugError, onFixError }) {
```

Inside the row action buttons section (after the `{/* Debug with AI */}` button, before `{/* Mark resolved */}`), add the Wrench button:

```jsx
              {/* Fix with AI */}
              {onFixError && err.fixStatus !== 'fixed' && (
                <button
                  title="Fix with AI"
                  onClick={(e) => { e.stopPropagation(); onFixError(err) }}
                  className="flex-shrink-0 flex items-center justify-center w-10 border-l transition-colors hover:bg-violet-500/10 group"
                  style={{ borderColor: 'rgba(255,255,255,0.05)' }}
                >
                  <Wrench
                    size={12}
                    className="text-white/15 group-hover:text-violet-400 transition-colors"
                  />
                </button>
              )}
```

Also update the fixed-error rows to show the "Fixed" badge. In the main row expand button (where `err.count > 1` renders a count chip), add after it:

```jsx
                {err.fixStatus === 'fixed' && (
                  <span
                    className="flex-shrink-0 text-[9px] px-1.5 py-px rounded font-medium"
                    style={{ background: 'rgba(52,211,153,0.12)', color: 'rgba(110,231,183,0.70)' }}
                  >
                    Fixed
                  </span>
                )}
```

- [ ] **Step 3: Add panel state to the `Sitemap` component**

Find the `const navigate = useNavigate()` line (around line 1435) and add below it:

```js
  const [fixingError, setFixingError] = useState(null)
```

- [ ] **Step 4: Pass `onFixError` to `ErrorLogTable`**

Find the `<ErrorLogTable` render (around line 1667) and add the prop:

```jsx
          <ErrorLogTable
            errors={errors}
            onSelectPage={(p) => { setSelectedPage(p); setActiveTab('sitemap') }}
            onDebugError={debugOneWithAI}
            onFixError={setFixingError}
          />
```

- [ ] **Step 5: Render `ErrorFixPanel` at the bottom of the Sitemap return**

Find the closing block (after `{selectedPage && <DetailPanel ...`). Add the ErrorFixPanel right after:

```jsx
      {/* Fix with AI panel */}
      {fixingError && (
        <ErrorFixPanel
          error={fixingError}
          onClose={() => setFixingError(null)}
        />
      )}
```

- [ ] **Step 6: Test in the browser**

Open `http://localhost:5173/sitemap`. Switch to the Error Log tab.
1. Confirm each error row now shows a violet wrench icon alongside the Bot and ✓ buttons.
2. Click the wrench on a Flow.AI error — panel should open and show "Service repair: switch model" in the right column.
3. Click the wrench on a null ref error (if present) — should show "Code fix: reading file…" then either a diff or a reasoning-only state.
4. Click Confirm on a service repair — verify the Ollama model changes to `llama3.1:8b` (check gear menu).
5. Click × on the panel — it closes without changes.

- [ ] **Step 7: Commit**

```bash
git add src/views/Sitemap.jsx
git commit -m "feat(error-repair): wire Wrench button + ErrorFixPanel into Sitemap Error Log"
```

---

## Task 7: `.env.local` — document VITE_PROJECT_ROOT

**Files:**
- Modify: `.env.local`

- [ ] **Step 1: Add the VITE_PROJECT_ROOT comment line to `.env.local`**

Open `.env.local` and add at the end:

```
# FlowAgent error repair — absolute path to the FlowAgent project root.
# Required for "Fix with AI" to read and patch source files via Desktop Commander.
# Use forward slashes even on Windows.
# VITE_PROJECT_ROOT=C:/Users/YourName/Desktop/FlowAgent
```

- [ ] **Step 2: Uncomment and set the value**

Replace `# VITE_PROJECT_ROOT=C:/Users/YourName/Desktop/FlowAgent` with your actual path:

```
VITE_PROJECT_ROOT=C:/Users/JenoU/Desktop/FlowAgent
```

- [ ] **Step 3: Restart the dev server for the env var to take effect**

```
npm run dev
```

- [ ] **Step 4: Verify `getProjectRoot()` returns the path**

In browser DevTools console:
```js
import('/src/diagnostics/errorFixer.js').then(m => console.log(m.getProjectRoot()))
```
Expected: `C:/Users/JenoU/Desktop/FlowAgent`

- [ ] **Step 5: Run the full test suite one final time**

```
npm run test:run
```
Expected: all tests pass, 0 failures.

- [ ] **Step 6: Final commit**

```bash
git add .env.local
git commit -m "feat(error-repair): set VITE_PROJECT_ROOT for Desktop Commander code repair"
```

---

## Done — verification checklist

- [ ] `/sitemap → Error Log` shows a violet Wrench button on every unfixed error row
- [ ] Flow.AI model errors open the panel with a "Confirm & Apply" service repair card
- [ ] Connection health errors open the panel with an "Open →" navigation assist card
- [ ] CORS/auth errors show the guidance-only state with a reason code
- [ ] A null-ref error with a `src/` stack path → panel shows "Reading file…" then a diff (if Desktop Commander is connected and `VITE_PROJECT_ROOT` is set)
- [ ] Approve applies the edit (Desktop Commander `edit_block` called), error row gains the emerald "Fixed" badge
- [ ] Reject marks the error as rejected and closes the panel
- [ ] Fixed errors no longer show the Wrench button
- [ ] `npm run test:run` passes with 0 failures
