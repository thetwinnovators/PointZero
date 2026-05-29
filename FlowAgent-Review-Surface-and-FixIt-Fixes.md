# FlowAgent — Review Surface + Fix-With-AI Repair

**Audit date:** 2026-05-28
**Base commit:** `49bbc8b` (`feat: GlobeView, VentureFlow, ContextMap polish + bug fixes`)
**Reported issues (verbatim from user):**
1. *"Most of the workflows that requires me to review a draft of review something generated doesn't show what it is that I need to review. There needs to be review."*
2. *"The Fix it with AI feature doesn't always work."*
3. *"For the Error Log page, if the feature doesn't apply to a certain error, then it shouldn't show the fix it icon."*

All three are grounded in real code paths. The first is the worst — you're being asked to approve things you can't see. Fix order: #3 (15min) → #1 (2h) → #2 (3h).

---

## Issue #3 first — the easiest concrete win (15 minutes)

### Root cause

`src/views/Sitemap.jsx:944-957` renders the Fix-with-AI wrench icon on **every** error row, gated only on `err.fixStatus !== 'fixed'`:

```jsx
{onFixError && err.fixStatus !== 'fixed' && (
  <button title="Fix with AI" ...>
    <Wrench size={12} ... />
  </button>
)}
```

But `triageError(err)` in `src/diagnostics/errorFixer.js:54-126` already classifies every error into four `kind` values: `service`, `code`, or `none`. The `none` kind covers exactly the cases the user is complaining about:

| Trigger | Why no fix is possible |
|---|---|
| `category === 'Network'` or `'CORS'` | `reason: 'server_only'` — fix is on the server, not in your codebase |
| `category === 'Auth'` or `'Permission'` | `reason: 'credentials'` — needs human to update creds |
| `category === 'Timeout'` | `reason: 'timeout'` — transient/infra |
| Code error with no `VITE_PROJECT_ROOT` configured | `reason: 'insufficient_context'` |
| Code error but stack has no parseable `src/` path | `reason: 'insufficient_context'` |
| `Lazy load` after first occurrence | `reason: 'unknown'` |

For all six the panel opens to "Guidance only" — useful, but the wrench icon promises something that won't happen.

### Fix

`triageError` is pure, synchronous, and free to call inline on each row. Two changes:

**Change 1 — Sitemap.jsx: pre-compute triage per row** (~10 min)

```diff
- import { Clock, Hash, FileCode, ArrowRight, AlertCircle, Info, Wrench,
+ import { Clock, Hash, FileCode, ArrowRight, AlertCircle, Info, Wrench, Lightbulb,
```

In the row render component (where the destructure happens just above line 944), add at the top:

```jsx
const plan = useMemo(() => triageError(err), [err.id, err.message, err.stack, err.count])
const canFix = plan && plan.kind !== 'none'
```

Replace the wrench block at line 944:

```diff
- {/* Fix with AI */}
- {onFixError && err.fixStatus !== 'fixed' && (
-   <button title="Fix with AI" onClick={(e) => { e.stopPropagation(); onFixError(err) }}
-     className="flex-shrink-0 flex items-center justify-center w-10 border-l transition-colors hover:bg-violet-500/10 group"
-     style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
-     <Wrench size={12} className="text-white/15 group-hover:text-violet-400 transition-colors" />
-   </button>
- )}
+ {/* Fix with AI — only when triage says we can actually do something */}
+ {onFixError && err.fixStatus !== 'fixed' && canFix && (
+   <button
+     title={plan.kind === 'service' ? 'Repair' : 'Fix with AI'}
+     onClick={(e) => { e.stopPropagation(); onFixError(err) }}
+     className="flex-shrink-0 flex items-center justify-center w-10 border-l transition-colors hover:bg-violet-500/10 group"
+     style={{ borderColor: 'rgba(255,255,255,0.05)' }}
+   >
+     <Wrench size={12} className="text-white/15 group-hover:text-violet-400 transition-colors" />
+   </button>
+ )}
+ {/* Guidance-only chip — replaces the misleading wrench */}
+ {onFixError && err.fixStatus !== 'fixed' && !canFix && (
+   <div
+     title={`Guidance only — ${plan?.reason ?? 'no automatic fix available'}`}
+     className="flex-shrink-0 flex items-center justify-center w-10 border-l"
+     style={{ borderColor: 'rgba(255,255,255,0.05)' }}
+   >
+     <Lightbulb size={11} className="text-white/15" />
+   </div>
+ )}
```

Add the import at the top of Sitemap.jsx:

```diff
- import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
+ import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
+ import { triageError } from '../diagnostics/errorFixer.js'
```

**Change 2 — also gate the expanded panel** (~5 min)

When the user clicks an unfixable error row, the panel that opens should still render but lead with "No automatic fix available — here's what we can tell you." Already handled by ErrorFixPanel's `code/reasoning-only` state (line ~3 of the file's header comment), but the *entry point* should reflect that visually.

In `ErrorFixPanel.jsx` near line 451, the wrench-with-violet header should switch to a lightbulb when `plan.kind === 'none'`. Same icon swap as above.

### Outcome

- Errors with `kind: 'none'` no longer show the wrench → no false promise
- They show a non-interactive lightbulb chip with a tooltip explaining why (server_only / credentials / timeout / etc.)
- Errors that *do* have a real fix path keep the wrench unchanged

**Build cost: 15 minutes. Highest signal-to-effort ratio in this entire doc.**

---

## Issue #1 — Reviews don't show what to review (2 hours)

### Root cause

`src/components/ui/ApprovalDialog.jsx` is the modal that fires for every tool call that needs approval. It renders content via this fallback chain at line 102:

```jsx
{pending.diffView ? (
  <DiffView original={...} replacement={...} filePath={...} />
) : pending.inputSummary ? (
  <div className="text-[12px] font-mono text-white/70 ...">{pending.inputSummary}</div>
) : null}
```

The problem:

- `diffView` only exists for file-edit operations (the code-fix flow sets it)
- `inputSummary` is constructed at the tool-call site and is **often just the tool name** or `JSON.stringify(args)` truncated to 200 chars — useless for previewing a generated draft, email body, social post, video script, or Venture Flow analysis
- When **neither** is present, the modal renders nothing at all — just "Tool: linkedin.publish_post" and Approve/Deny buttons

So the user is being asked to approve content they cannot see.

### Fix — render the *content*, not the tool name

Introduce a third preview type: `previewContent` — the actual generated artifact that the agent is asking you to approve. Three changes:

**Change 1 — Extend the approval request shape** (~15 min)

In `src/mcp/services/approvalBridge.js` (the bridge that builds approval requests):

```ts
export interface ApprovalRequest {
  toolName: string
  integrationName?: string
  riskLevel?: 'write' | 'publish'
  inputSummary?: string           // existing: short summary of args
  diffView?: { original: string; replacement: string; filePath: string }
  previewContent?: {              // NEW
    kind: 'markdown' | 'plain' | 'html' | 'json' | 'image' | 'video'
    title?: string                // "LinkedIn Post Draft" / "Email Subject" / "Venture Flow Analysis"
    body: string                  // the actual text/markdown
    mediaUrl?: string             // for image/video kinds
    meta?: Record<string, string> // chips: { Platform: 'LinkedIn', Length: '180 words', Tone: 'Thought leader' }
  }
}
```

**Change 2 — Populate `previewContent` at every approval-requesting tool site** (~60 min)

The pattern in your code (`src/flow-ai/services/agentLoopService.ts` + `daemon/src/flowtask/taskService.ts`) currently just passes `{ toolName, args }`. Add a per-tool builder. Grep for `requestApproval` and `setApprovalHandler` to find every call site — looks like 8–12 places.

A small dispatcher in `src/mcp/services/approvalPreview.ts` (NEW):

```ts
// Builds previewContent for any approval request based on tool and args.
// Add a case here whenever you add a new tool that writes/publishes user-facing content.
export function buildApprovalPreview(toolName: string, args: any): ApprovalRequest['previewContent'] | undefined {
  // LinkedIn / Twitter / Instagram publishing
  if (toolName === 'linkedin.publish_post' || toolName === 'twitter.create_tweet' || toolName === 'instagram.publish_post') {
    return {
      kind: 'markdown',
      title: `${toolName.split('.')[0]} post draft`,
      body: args.content ?? args.text ?? args.body ?? '(no content provided)',
      meta: { Platform: toolName.split('.')[0], Length: `${(args.content ?? args.text ?? '').length} chars` },
    }
  }

  // Email send
  if (toolName === 'gmail.send_email' || toolName === 'email.send') {
    return {
      kind: 'markdown',
      title: 'Email draft',
      body: `**To:** ${args.to}\n**Subject:** ${args.subject}\n\n---\n\n${args.body ?? args.html}`,
      meta: { To: args.to, Subject: args.subject },
    }
  }

  // Telegram message
  if (toolName === 'telegram.send_message' || toolName === 'telegram.reply') {
    return { kind: 'markdown', title: 'Telegram message', body: args.text ?? args.message }
  }

  // Flow Trade order placement
  if (toolName === 'alpaca.place_order' || toolName === 'flowtrade.place_order') {
    return {
      kind: 'markdown',
      title: 'Trade order',
      body: `**${args.side?.toUpperCase()} ${args.qty} ${args.symbol}**\n\nEntry: $${args.limit_price ?? 'market'}\nStop: $${args.stop_loss ?? '—'}\nTake-profit: $${args.take_profit ?? '—'}`,
      meta: { Symbol: args.symbol, Qty: String(args.qty), Side: args.side },
    }
  }

  // Image / video publishing
  if (toolName === 'higgsfield.publish' || toolName === 'media.publish') {
    return { kind: args.type === 'video' ? 'video' : 'image', title: 'Media to publish', body: args.caption ?? '', mediaUrl: args.url }
  }

  // Content Drafts approval
  if (toolName === 'contentdrafts.approve' || toolName === 'contentdrafts.publish') {
    return {
      kind: 'markdown',
      title: `${args.platform ?? 'Content'} draft`,
      body: [args.hook, args.body].filter(Boolean).join('\n\n'),
      meta: args.platform ? { Platform: args.platform } : undefined,
    }
  }

  // Venture Flow stage write — show the report content
  if (toolName === 'ventureflow.save_stage') {
    return {
      kind: 'markdown',
      title: `Venture Flow · ${args.stage_name ?? 'Stage'}`,
      body: args.stage_content ?? args.summary ?? '(empty)',
      meta: args.stage_score ? { Score: String(args.stage_score) } : undefined,
    }
  }

  // Knowledge base writes
  if (toolName === 'knowledge.add' || toolName === 'memory.write') {
    return { kind: 'markdown', title: 'Knowledge entry', body: args.content ?? args.text ?? '' }
  }

  // No specific handler — return undefined and let the existing inputSummary fallback render
  return undefined
}
```

Then in `agentLoopService.ts` (and any other approval call site), wrap the existing request:

```diff
- const ok = await requestApproval({ toolName, integrationName, inputSummary, riskLevel })
+ const ok = await requestApproval({
+   toolName,
+   integrationName,
+   inputSummary,
+   riskLevel,
+   previewContent: buildApprovalPreview(toolName, args),
+ })
```

**Change 3 — Render `previewContent` in the dialog** (~30 min)

In `src/components/ui/ApprovalDialog.jsx`, replace the fallback block (line 102 area):

```diff
- {pending.diffView ? (
-   <DiffView original={pending.diffView.original} replacement={pending.diffView.replacement} filePath={pending.diffView.filePath} />
- ) : pending.inputSummary ? (
-   <>
-     <div className="text-[11px] uppercase tracking-widest text-white/35 mb-1">Input</div>
-     <div className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-all max-h-40 overflow-auto">{pending.inputSummary}</div>
-   </>
- ) : null}
+ {pending.diffView ? (
+   <DiffView original={pending.diffView.original} replacement={pending.diffView.replacement} filePath={pending.diffView.filePath} />
+ ) : pending.previewContent ? (
+   <ApprovalPreview content={pending.previewContent} />
+ ) : pending.inputSummary ? (
+   <>
+     <div className="text-[11px] uppercase tracking-widest text-white/35 mb-1">Input</div>
+     <div className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-all max-h-40 overflow-auto">{pending.inputSummary}</div>
+   </>
+ ) : null}
```

Add a new `ApprovalPreview` component in the same file (above the provider):

```jsx
function ApprovalPreview({ content }) {
  return (
    <>
      {content.title && (
        <div className="text-[11px] uppercase tracking-widest text-white/35 mb-1">{content.title}</div>
      )}

      {/* Body */}
      {content.kind === 'image' && content.mediaUrl && (
        <img src={content.mediaUrl} alt="" className="rounded-lg w-full max-h-64 object-cover mb-2" />
      )}
      {content.kind === 'video' && content.mediaUrl && (
        <video src={content.mediaUrl} controls className="rounded-lg w-full max-h-64 mb-2" />
      )}
      {(content.kind === 'markdown' || content.kind === 'plain') && (
        <div className="text-[13px] text-white/85 whitespace-pre-wrap leading-relaxed max-h-80 overflow-auto rounded p-2 bg-black/20 border border-white/[0.04]">
          {content.body}
        </div>
      )}
      {content.kind === 'json' && (
        <pre className="text-[11px] text-white/70 max-h-80 overflow-auto rounded p-2 bg-black/30">
          {typeof content.body === 'string' ? content.body : JSON.stringify(content.body, null, 2)}
        </pre>
      )}

      {/* Meta chips */}
      {content.meta && Object.keys(content.meta).length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {Object.entries(content.meta).map(([k, v]) => (
            <span key={k}
              className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full"
              style={{ background: 'rgba(139,92,246,0.10)', border: '1px solid rgba(139,92,246,0.25)', color: 'rgba(216,180,254,0.85)' }}
            >
              <span className="text-white/40">{k}</span>
              <span>{v}</span>
            </span>
          ))}
        </div>
      )}
    </>
  )
}
```

### Outcome

- Every approval dialog now shows the *actual content* being approved — the LinkedIn post text, the email body, the trade order details, the Venture Flow stage content
- Existing `diffView` (code fixes) still works — that path is unchanged
- Anything without a `buildApprovalPreview` handler degrades gracefully to the existing `inputSummary` text
- Adding a new approval-emitting tool = one new case in `approvalPreview.ts`, no other touch points

**Build cost: ~2h. Largest UX improvement in this doc.**

---

## Issue #2 — "Fix with AI" doesn't always work (3 hours)

### What "doesn't always work" actually means in the code

`src/diagnostics/errorFixer.js:310` (`runCodeFix`) is the function called when you hit "Fix with AI" on a code-kind error. It can fail or no-op in **eight** specific ways. Without per-failure UX, all eight feel like "it didn't work":

| Failure mode | Where in code | What you see today |
|---|---|---|
| `triageError` returns `kind: 'none'` | `errorFixer.js:90, 95, 100, ~104, ~115, ~125` | Modal opens to "Guidance only" with no clear next step |
| `VITE_PROJECT_ROOT` not set | `errorFixer.js:101` | Same "Guidance only" — but the *fix* is documented in `suggestion` |
| Stack has no parseable `src/` path | `errorFixer.js:111` | Same |
| Ollama unreachable | inside `runCodeFix`, network call to local model | Modal hangs on spinner |
| Ollama returns garbage JSON | LLM output parser | Modal shows error toast and resets |
| Replacement string not found in file | `validateDiff` returns `reason: 'not-found'` | "Could not validate diff" — no actionable info |
| Bracket imbalance in patched output | `validateDiff` returns `reason: 'syntax-imbalance'` | Same |
| File I/O failure on apply | `applyFix` throws | Toast: "Failed to apply" |

### Fix — per-failure UX with retry, fallback, and a remembered context patch

Three changes:

**Change 1 — Surface the failure reason explicitly** (~45 min)

In `ErrorFixPanel.jsx`, the state machine already supports `code/loading | code/ready | code/reasoning-only | cannot-inspect-file | needs-more-context | applied` (per the file header). What's missing is a clear *recovery action* per state.

Add a `FailureCard` component that renders inside the right column when `runCodeFix` returns null *or* `validateDiff` fails:

```jsx
function FailureCard({ reason, suggestion, onRetry, onSwitchModel, onConfigureRoot }) {
  const RECOVERY = {
    'no-project-root':    { title: 'Code repair needs a project root',
                            body:  'Set VITE_PROJECT_ROOT in .env.local to the absolute path of this repo. Then retry.',
                            actions: [{ label: 'Configure', handler: onConfigureRoot }] },
    'no-stack-path':      { title: 'Stack trace has no source file',
                            body:  'This error has no file:line we can repair. Use the guidance below.',
                            actions: [] },
    'ollama-unreachable': { title: 'Local model is offline',
                            body:  'Start Ollama and reload. We tried to reach the model at the configured URL.',
                            actions: [{ label: 'Retry', handler: onRetry }] },
    'model-bad-json':     { title: 'Model returned invalid output',
                            body:  'The local model produced something we could not parse. A larger model may help.',
                            actions: [{ label: 'Switch to 7B+', handler: onSwitchModel },
                                      { label: 'Retry', handler: onRetry }] },
    'not-found':          { title: 'Patch did not match source',
                            body:  'The model proposed a replacement for code that no longer matches the file. The file may have been edited since the error.',
                            actions: [{ label: 'Re-read file & retry', handler: onRetry }] },
    'syntax-imbalance':   { title: 'Patch broke bracket balance',
                            body:  'We blocked an unsafe patch. Retry — a different attempt may produce a cleaner diff.',
                            actions: [{ label: 'Retry', handler: onRetry }] },
    'apply-failed':       { title: 'File write failed',
                            body:  'Disk write error. Make sure the file is not read-only and the daemon has permission.',
                            actions: [{ label: 'Retry', handler: onRetry }] },
    'unknown':            { title: 'Fix attempt failed',
                            body:  suggestion ?? 'Use the guidance to repair manually.',
                            actions: [{ label: 'Retry', handler: onRetry }] },
  }
  const r = RECOVERY[reason] ?? RECOVERY.unknown
  return (
    <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.04] p-4">
      <div className="text-[12px] font-medium text-amber-200 mb-1.5">{r.title}</div>
      <div className="text-[12px] text-white/65 leading-relaxed mb-3">{r.body}</div>
      <div className="flex gap-2">
        {r.actions.map((a) => (
          <button key={a.label} onClick={a.handler}
            className="px-3 py-1.5 rounded-md text-[12px] bg-white/[0.06] hover:bg-white/[0.10] text-white/85 border border-white/[0.08]">
            {a.label}
          </button>
        ))}
      </div>
    </div>
  )
}
```

**Change 2 — `runCodeFix` returns a discriminated result, not just `null`** (~45 min)

```diff
- // Returns a CodeFixResult or null on any failure.
- export async function runCodeFix(err) { ... }
+ // Returns a CodeFixResult on success, or { failed: true, reason } on failure.
+ // Reasons are taken from the failure table in ErrorFixPanel's FailureCard.
+ export async function runCodeFix(err) { ... }
```

Refactor `runCodeFix` to tag every early-return with a `reason`:

```ts
if (!projectRoot) return { failed: true, reason: 'no-project-root' }
const parsed = parseStack(err.stack)
if (!parsed) return { failed: true, reason: 'no-stack-path' }

let fileContent
try {
  fileContent = await readFileViaDC(parsed.absolutePath)
} catch { return { failed: true, reason: 'cannot-read-file' } }

let modelOut
try {
  modelOut = await callOllama({ ... })
} catch { return { failed: true, reason: 'ollama-unreachable' } }

let parsedDiff
try {
  parsedDiff = parseModelJSON(modelOut)
} catch { return { failed: true, reason: 'model-bad-json' } }

const validation = validateDiff(parsedDiff.original, parsedDiff.replacement, fileContent)
if (!validation.ok) return { failed: true, reason: validation.reason }

return { ...parsedDiff, fileContent, absolutePath: parsed.absolutePath, line: parsed.line }
```

**Change 3 — Auto-fallback ladder** (~60 min)

When `runCodeFix` returns `{ failed: true, reason: 'model-bad-json' }` *or* `'syntax-imbalance'` *or* `'not-found'`, the panel should automatically retry **once** with a larger model before showing the failure card:

```ts
let result = await runCodeFix(err)
if (result.failed && ['model-bad-json', 'syntax-imbalance', 'not-found'].includes(result.reason)) {
  const bigger = await pickBetterOllamaModel()
  if (bigger && bigger !== OLLAMA_CONFIG.model) {
    setOllamaModel(bigger)
    result = await runCodeFix(err)
  }
}
```

`pickBetterOllamaModel` already exists in `errorFixer.js:237` and returns a 7B+ model if one is installed. This is the upgrade ladder you already wrote — just wire it into the fix retry, not only the service-repair `switch-model` op.

### Outcome

- Every failure mode has a clear cause + a clear next action
- Garbage-JSON and bracket-imbalance failures auto-retry once with the bigger model — most of those will succeed
- Ollama-offline failures show explicit "start Ollama" guidance instead of hanging
- "Doesn't always work" becomes "tells you exactly what to do when it can't work"

**Build cost: ~3h.**

---

## Ship order

| Order | Item | Hours | Cumulative |
|---|---|---|---|
| 1 | **Issue #3 — gate wrench icon on `canFix`** | 0.25 | 0.25 |
| 2 | **Issue #1 — `previewContent` in approval dialog** | 2 | 2.25 |
| 3 | **Issue #2 — per-failure UX + auto-fallback** | 3 | 5.25 |

One afternoon. Each fix is independent — ship them in any order; #3 first because it's the shortest path to "the UI stopped lying to me."

---

## Anti-patterns to add

- **#51** Never render an action button without checking the action is possible. `triageError` is free, deterministic, and synchronous — call it before deciding whether to show the wrench.
- **#52** "Approve" without showing the *content* is not consent. Every approval dialog must render the artifact, not the tool name.
- **#53** A single null return for 8 failure modes is one UX bug, not eight. Tag every failure path with a `reason` and a recovery action.

---

## Open questions

1. **For Issue #1 — which tools matter most to you?** I covered the obvious 8 (LinkedIn, Twitter, Instagram, Gmail, Telegram, Alpaca orders, Higgsfield media, Content Drafts, Venture Flow). Are there others where you regularly hit approval dialogs blind?
2. **For Issue #2 — do you have a 7B+ Ollama model installed locally?** The auto-fallback only helps if `pickBetterOllamaModel` finds one. If not, the bigger-model branch is a no-op. Worth running `ollama list` and confirming.
3. **Approval modal max-height** — currently 80 vh-ish via the existing modal. Long content (a 500-word LinkedIn post) will scroll. Want a separate "expand to full screen" button on the preview block?
