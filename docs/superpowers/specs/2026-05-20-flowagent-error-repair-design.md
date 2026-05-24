# FlowAgent Agentic Error Repair — Design Spec

**Date:** 2026-05-20
**Status:** Approved, ready for implementation planning

---

## Goal

Add a "Level 3 Fix" capability to the Sitemap Error Log (`/sitemap → Error Log tab`). When the user clicks **Fix with AI** on any captured error, a triage pipeline runs immediately: deterministic rules classify the error into a fix plan, execute safe service/config repairs automatically, and invoke a purpose-built Desktop Commander repair session only when the error points to a real source file. Code fixes are always shown as a reviewable diff in a side-by-side panel before anything is written to disk.

---

## Architecture

### Three-plan triage

Every error resolves to exactly one plan before the agent or Desktop Commander is ever called.

```ts
type ServiceAction =
  | { mode: 'repair'; op: 'switch-model' | 'restart-ollama' | 'retry-connection' | 'reload-app' }
  | { mode: 'assist'; op: 'open-connections' | 'open-log' | 'focus-integration'; target?: string }

type FixPlan =
  | { kind: 'service'; action: ServiceAction; auto: boolean }
  | { kind: 'code';    filePath: string; line?: number; priorConfidence: 'high' | 'medium' | 'low' }
  //                                                     ^ triage-time estimate based on error category,
  //                                                       not the model's reported confidence (which comes later)
  | { kind: 'none';    reason: 'server_only' | 'credentials' | 'timeout' | 'unknown' | 'insufficient_context'; suggestion: string }
```

**`service` — safe local actions, no code changes:**
- `repair` — changes runtime state (switches model, restarts Ollama, reloads app). Applied immediately after user confirms.
- `assist` — navigates to the right place and focuses the relevant card or log entry. Does NOT dismiss the error (navigation ≠ fix).

**`code` — agent-assisted source repair:**
- Only triggered when `parseStack()` returns a credible `src/` file path.
- Calls Desktop Commander `read_file`, sends to Ollama, returns a structured diff.
- User must approve before any write occurs.

**`none` — no automated fix available:**
- Always carries a `reason` code and the guidance string from `getFixGuidance()`.
- UI explains why no fix is possible, not just that it failed.

### Triage rules

Based on `getFixGuidance()` categories already in `errorStore.js`:

| Category | Plan | Action / reason |
|---|---|---|
| Flow.AI empty response | `service/repair` | `switch-model` — prompt user to switch to 7B+ |
| Flow.AI step limit | `service/repair` | `switch-model` |
| Flow.AI / Ollama (generic) | `service/repair` | `switch-model` |
| Connection health | `service/assist` | `focus-integration` — open `/connections`, scroll to flagged card |
| MCP / Tool execution | `service/assist` | `open-log` — navigate to `/connections/log` |
| Lazy load / ChunkLoader | `service/repair` if `err.count === 1`, else `none/unknown` | `reload-app` on first occurrence only; subsequent occurrences degrade to guidance |
| Network / CORS | `none` | `server_only` |
| Auth / Permission | `none` | `credentials` |
| Timeout | `none` | `timeout` |
| Null ref / Undefined / TypeError / Syntax | `code` if stack has `src/` path, else `none/insufficient_context` |
| React render loop | `code` if stack has `src/` path — agent reasons about root cause, does not assume dep-array only |
| Runtime error (fallback) | `code` if stack has `src/` path, else `none/unknown` |

**Hard constraint:** `code` plan requires `parseStack()` to return a non-null result with a `filePath` under the project root. Without it, triage always returns `none { reason: 'insufficient_context' }`.

---

## Code Fix Pipeline

Runs only when triage returns `{ kind: 'code' }`. Purpose-built — does NOT go through `runAgentLoop` or open a chat window.

### Stage 1 — Parse stack

```js
parseStack(err.stack) → { filePath: 'src/views/Chat.jsx', line: 1130 } | null
```

- Extract the first `src/` frame from the stack string.
- Strip the Vite dev-server URL prefix (`http://localhost:5173/`), query params (`?t=…`), and column number.
- Resolve to an absolute path: `PROJECT_ROOT + filePath`.
- If no `src/` frame found → return `null` → triage degrades to `none/insufficient_context`.
- **Line number is a hint for scroll/focus only, not the authoritative anchor for the replacement block.** The actual fix location is derived from file content + model output.

### Stage 2 — Read file(s) via Desktop Commander

- Always read the target file in full (not a window around the line — the agent needs import context).
- If the error message suggests a missing symbol, bad export, or cross-module type mismatch (e.g. contains "is not a function", "is not exported", "has no exported member"), parse the target file's `import` statements and read up to 3 additional local `src/` files to give the model cross-module context. This decision is made at Stage 2 start, before the model runs — not based on prior model confidence.
- If `read_file` fails (Desktop Commander not connected, path outside allowed directory) → degrade to `cannot-inspect-file` UI state.

### Stage 3 — Structured fix prompt to Ollama

Not a chat turn — a single completion call returning JSON only.

```
System:
You are a precise code repair agent for a React/TypeScript codebase.
Return ONLY valid JSON — no explanation, no markdown, no text outside the object.
Do not invent imports, variables, or helper functions unless they already exist in the file.
Prefer the smallest exact patch over a rewrite.

User:
Error type: <err.type>
Message: <err.message>
File: <filePath> (line <line>, treat as a hint only)
Stack (top 3 src/ frames): <filtered stack>

File content:
<full source of target file>

[Optional: additional imported files if multi-file context needed]

Return JSON:
{
  "explanation": "one sentence — what was wrong and why this fixes it",
  "original": "exact contiguous lines from the file to replace (copy verbatim)",
  "replacement": "corrected lines",
  "confidence": "high | medium | low"
}

Rules:
- "original" must be a verbatim substring of the file content above
- minimal change only — fix the error, nothing else
- if you cannot produce a targeted fix, return { "confidence": "low", "original": "", "replacement": "", "explanation": "reason" }
```

### Stage 4 — Validation (before offering Approve)

Two layers, both must pass for the "Ready for review" state:

**Layer 1 — Structural:**
- `original` found verbatim in file content
- `replacement` differs from `original`
- `replacement` is non-empty when `confidence` is `medium` or `high`
- `filePath` is inside `PROJECT_ROOT` (path traversal guard)

**Layer 2 — Syntax (JS/TS/TSX files only):**
- Construct the would-be patched file (`fileContent.replace(original, replacement)`)
- Run a lightweight parse check (Acorn for JS, or a simple bracket/brace balance check as fallback)
- If parse fails → degrade to "Reasoning only" state (show explanation, no Approve button)

If either layer fails, show "Reasoning only" — the model's explanation is displayed, but no Approve button is rendered.

### Stage 5 — Apply fix (on user approval only)

```js
// Desktop Commander: edit_block
runTool('desktop_commander_edit_block', {
  path: absoluteFilePath,
  old_string: original,
  new_string: replacement,
})
```

- If the file has changed since it was read (content no longer contains `original`) → show "File changed — please retry."
- On success: mark error as `fixStatus: 'fixed'` in errorStore, write fix log entry.

### Project root resolution

Order of preference:
1. `import.meta.env.VITE_PROJECT_ROOT` — set once in `.env`
2. User-configured value in Settings (`localStorage` key `fm_project_root`)
3. `GET /daemon/project-root` — daemon endpoint (used only if options 1 and 2 are absent)

`.env.example` documents: `VITE_PROJECT_ROOT=C:/Users/YourName/Desktop/FlowAgent`

---

## Fix Log

**Primary — daemon execution log:**
```js
POST /api/mcp/executions
{
  tool: 'error-fixer',
  source: 'auto-repair',
  kind: 'code' | 'service' | 'none',
  filePath: string | null,
  applied: boolean,
  confidence: 'high' | 'medium' | 'low' | null,
  model: string | null,
  outcome: 'approved' | 'rejected' | 'auto-applied' | 'failed',
  timestamp: number,
  errorId: string,
}
```

**Fallback — sessionStorage `fm_fixlog_v1`:** used when daemon is offline; same schema. Exposed as `getFixLog()` from `errorFixer.js`.

---

## UI — ErrorFixPanel

### Trigger

Each error row in the Error Log table gains a `Wrench` icon button (lucide-react) alongside the existing Bot and X buttons.

**Button enabled when:** triage can produce any plan — `service`, `code`, or `none`. It is disabled only when the error is already marked `fixStatus: 'fixed'`.  Desktop Commander not being connected does not disable the button; it only affects which states the panel can reach.

### Panel shape

Centred modal portal. Same LIQUID_GLASS treatment as the existing `DetailPanel`:
- `max-w-[900px]`, `85vh` height
- `backdrop-blur-md`, `bg-black/60` backdrop
- Inner panel: gradient glass background, `border border-white/[0.13]`, `box-shadow` with inset highlights

Two columns: **40% left / 60% right**.

**Left column — always the same:**
- Error type badge (colour-coded by severity)
- Message (full, not truncated)
- Stack trace — `src/` frames highlighted, target file+line shown in accent colour
- Guidance card (from `getFixGuidance()`)
- Triage decision chip: "Service repair", "Code fix", "Navigation assist", or "Guidance only"

**Right column — state-dependent:**

| State | Content | Primary action |
|---|---|---|
| `triaging` | Spinner · "Analysing error…" | (auto-advances; designed for real latency, not assumed instant) |
| `service/repair` | Action card: what changes + why, model/service name if applicable | `Confirm & Apply` (indigo) |
| `service/assist` | Context card: where it navigates and why | `Open →` (navigates, does NOT dismiss error) |
| `code/loading` | "Reading `src/…`…" with subtle progress | — |
| `code/ready` | Confidence badge · explanation · DiffView · model name | `Approve & Apply` + `Reject` |
| `code/reasoning-only` | Model explanation · "No exact block found" notice | `Open in Chat →` fallback to Level 2 |
| `cannot-inspect-file` | "Desktop Commander not connected or path outside allowed dir" | Link to `/connections` |
| `needs-more-context` | "No source path in stack trace" · full raw stack | Guidance card only |
| `applied` | Green checkmark · "Fix applied to `src/…`" · error row marked Fixed (not removed instantly) | `Close` |

**Post-fix behaviour:** On approval, the error row is marked with an emerald "Fixed" badge. It is NOT removed immediately — the user can see it was handled before refreshing or clearing the log. The row is removed from the active list on the next error-store refresh or when the user explicitly clears resolved errors.

### DiffView component

Two-column table, no external library:
- Headers: "Before" / "After"
- Line numbers on both sides
- Removed lines: `bg-rose-500/10 text-rose-300` 
- Added lines: `bg-emerald-500/10 text-emerald-300`
- Unchanged context lines: muted (`text-white/30`), ±3 lines around the changed block

---

## Error Store Change

Add `fixStatus` to the error record shape in `errorStore.js`:

```js
{
  // existing fields …
  fixStatus: 'none' | 'fixed' | 'rejected',  // default: 'none'
}
```

`dismissError()` continues to remove the record. `markFixed(id)` and `markRejected(id)` are new helpers that update `fixStatus` and notify listeners.

---

## New Files

```
src/diagnostics/errorFixer.js
  - triageError(err) → FixPlan
  - parseStack(stack) → { filePath, line } | null
  - runCodeFix(err, projectRoot) → Promise<CodeFixResult | null>
  - validateDiff(original, fileContent) → { ok: boolean; reason?: string }
  - applyFix(absolutePath, original, replacement) → Promise<void>
  - getFixLog() → FixLogEntry[]

src/views/sitemap/ErrorFixPanel.jsx
  - Props: { error, onClose }
  - Owns the full fix session lifecycle: triage → execute/load → review → apply
  - Nine UI states (see table above)

src/views/sitemap/DiffView.jsx
  - Props: { original: string, replacement: string, filePath: string }
  - Two-column diff renderer, no external diff library
```

## Modified Files

```
src/diagnostics/errorStore.js       — add fixStatus field + markFixed() + markRejected()
src/views/Sitemap.jsx               — Wrench button per row, ErrorFixPanel state, onFixError handler
.env.example                        — document VITE_PROJECT_ROOT
```

---

## Out of Scope (v1)

- Batch fix (fixing multiple errors in one session)
- Git commit after apply (user commits manually)
- Fix suggestions without Desktop Commander (guidance-only fallback already covers this)
- Editing the proposed replacement before approving (Approve/Reject only in v1)
- Multi-file write (only the single target file is edited per session)
