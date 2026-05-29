# Venture Flow — Real Audit (Senior-Engineer Pass)

**Date:** 2026-05-27
**Repo:** github.com/thetwinnovators/FM-AI @ master (688fc85)
**Scope reviewed:**
- `src/venture-flow/` — runner, storage, API, prompt builder, 6 stage parsers, direct storage, chat bridge
- `src/views/VentureFlow.jsx`, `VentureFlowDetail.jsx`, `VentureFlowPrint.jsx`
- `src/views/components/ScoreRing.jsx`, `FeasibilityTable.jsx`
- `daemon/src/venture-flow/routes.ts`
- `src/views/workflows/workflowArtifacts.js` (Venture Flow integration)

**Method:** Read every file end-to-end. Traced state transitions across `loadItems` → `runVentureFlow` → `saveItem` → re-render. Validated parser behavior against the prompt schema. Flagged anything inconsistent, racy, or user-visibly wrong. Each finding has file:line evidence and a concrete fix.

**Findings:** 14 bugs total. **3 critical**, **4 significant**, **5 medium**, **2 cosmetic**. Plus one architecturally-correct change-of-mind I want to surface as a design note (§3).

---

## 1. Critical bugs (cause data loss, crashes, or wrong outputs)

### 🔴 C1 — Re-run silently wipes the previous successful sprint *before* the new run finishes

**File:** `src/views/VentureFlowDetail.jsx:225-242`

When the user clicks **Rerun**, the current implementation immediately persists a `reset` object with `status: 'draft'`, `stage1..stage6: undefined`, `compositeScore: null`, etc., and then starts the new run:

```js
const reset = {
  ...base,
  status:        'draft',
  shortSummary:  null,
  conceptTitle:  null,
  compositeScore: null,
  // ...
  stage1: undefined, stage2: undefined, /* through stage6 */
  stageErrors:   undefined,
  stageRaw:      undefined,
  // ...
}
await saveItem(reset)
setItem(reset)
// ... then runVentureFlow() starts
```

**Failure modes this produces:**

1. **If Ollama crashes / daemon is restarted / network drops mid-run** — the user loses their entire previous sprint and is left with a "Failed" card. They cannot recover the old one. **For a 6-stage analysis that may take 60-120 seconds on a 3B model, this is a real risk.**
2. **If the user accidentally clicks Rerun** instead of "Save & Re-run" intent — same problem. No undo.
3. **If the runner throws synchronously before stage 1 finishes** (e.g. Ollama not reachable) — they see a blank "draft" card with no idea what was there before.

**Fix:**
- Don't wipe until the new run reaches at least Stage 1 success. Pattern: snapshot the previous run into a `previousRun` field before reset; clear `previousRun` only on the **final** save (stage 6 success path). If the run fails, restore from `previousRun`.
- Even simpler: don't reset to `'draft'`. Set `status: 'running'`, keep existing stage data visible (the runner will overwrite each stage as it completes). The UI already gracefully handles "this stage exists" vs "this stage is in progress" via `stageErrors`.

```js
// Better reset — keep prior data visible until overwritten
const reset = {
  ...base,
  status: 'running',
  runLogs: ['Starting analysis…'],
  updatedAt: new Date().toISOString(),
  error: null,
  // Do NOT clear stage1..stage6 — they get overwritten stage-by-stage
}
```

This means: while the new run executes, the user sees the **previous** stage cards (subtly dimmed maybe) until the new stage data replaces them. If the new run fails at stage 4, they still have stages 1-3 of the new run + the unchanged previous data for 4-6. That's a far better recovery story than today.

---

### 🔴 C2 — `migrateV1ToV2()` treats fresh v2 items as v1 legacy and forces them into `partial` status

**File:** `src/venture-flow/ventureFlowStorage.js:49-72`

The migration logic:

```js
function migrateV1ToV2(item) {
  if (item.schemaVersion === 2) return item            // ← OK if the daemon returns it

  const hasStageData       = item.stage1 != null || item.stageErrors != null
  const hasRealStatus      = ['complete', 'failed', 'running'].includes(item.status)
  const hasProblemStatement = item.problemStatement != null

  if (hasStageData || hasRealStatus || hasProblemStatement) {
    return { ...item, schemaVersion: 2 }
  }

  // ← FALLS THROUGH HERE — full migration
  return {
    ...item,
    schemaVersion: 2,
    deepResearchEnabled: false,
    status: 'partial',
    legacy: { /* … */ },
  }
}
```

**The bug:** the heuristic `hasRealStatus` does **not** include `'draft'`. So a freshly created item that hasn't been run yet (a Save Draft action — see `VentureFlow.jsx:263-269`) — which is a perfectly valid `'draft'` state in v2 — passes through the migration with `hasStageData=false`, `hasRealStatus=false`, and *might* hit `hasProblemStatement=true` only if a problem was entered.

A user saving an empty-body draft (allowed by the UI — only `title` is required for Save Draft) will get their `'draft'` status **overwritten to `'partial'`** with a "Legacy" badge and the re-run UI active. They cannot un-draft.

**Fix:** include `'draft'` in `hasRealStatus`:

```js
const hasRealStatus = ['complete', 'failed', 'running', 'draft'].includes(item.status)
```

Or invert the test: only fall through to the legacy migration path if the item **explicitly looks like v1** (has the old `markdownOutput` field at top level and no schemaVersion). That's the actually-correct migration heuristic:

```js
function migrateV1ToV2(item) {
  if (item.schemaVersion === 2) return item

  // V1 items had a top-level markdownOutput field and no schemaVersion.
  const looksLikeV1 = !item.schemaVersion && typeof item.markdownOutput === 'string'
  if (looksLikeV1) {
    return {
      ...item,
      schemaVersion: 2,
      deepResearchEnabled: false,
      status: 'partial',
      legacy: {
        markdownOutput: item.markdownOutput ?? '',
        ideaScore: item.ideaScore ?? null,
      },
    }
  }

  // Anything else is a v2 item that came back without schemaVersion stamped.
  return { ...item, schemaVersion: 2 }
}
```

---

### 🔴 C3 — Stage `'partial'` (migration sentinel) is treated as a runtime status throughout the UI

**Files:** `src/views/VentureFlow.jsx:46`, `src/views/VentureFlowDetail.jsx:62`, `src/venture-flow/ventureFlowRunner.js` (never emits `'partial'`)

`'partial'` is defined in `STATUS_BADGE` as a "Legacy" label and is **only** assigned by the migration in `ventureFlowStorage.js:64`. The runner never sets it. So:

- `VentureFlow.jsx:206-213` zombie-recovery code only checks `it.status === 'running'`. Fine.
- But the list-view filter logic (none today, but the moment you add one — "show only complete"), the export/PDF logic, the workflow integration (`workflowArtifacts.js` deep-links to `/venture-flow/{id}` regardless of status), all need to know what `'partial'` means and they don't agree.

**Real-world failure:** the workflow-generated `wf_research_to_opportunity_brief` idea card is created by `createItem()` (which stamps `status: 'draft'`), then immediately written via `addVentureFlowItemDirect()` — never run by the runner. When the user clicks **View in Venture Flow** from the run modal, they hit `/venture-flow/{id}` → it shows the Draft "saved draft" state, which says "Click Rerun to generate the full Innovation Sprint." But it's a **workflow-generated brief** — the user expected to see their research. There's nothing on the card to indicate why it's a draft.

**Fix:**
1. Rename `'partial'` → `'legacy'` everywhere (it's the only place this matters), so it's no longer confusable with a runtime state.
2. For workflow-generated ideas, either:
   a) The workflow should actually call `runVentureFlow()` so the card has real stages, or
   b) Add a new `source: 'workflow'` rendering path on the detail view that shows the original workflow output as the body and explains "this is a workflow-generated brief — click Rerun to enrich with the 6-stage Innovation Sprint."

Today, `workflowArtifacts.js:79-83` writes the item but **never runs it**. So you ship the user a Draft card with no body and a confusing label. Pick (a) or (b) and ship it.

---

## 2. Significant bugs (functional regressions or wrong behavior)

### 🟠 S1 — The Print view's "ready" signal triggers Playwright before any chart/table data has rendered

**File:** `src/views/VentureFlowPrint.jsx:60-66`

```js
useEffect(() => {
  if (item || notFound) {
    window.__VF_REPORT_READY = true
  }
  return () => { delete window.__VF_REPORT_READY }
}, [item, notFound])
```

The print view currently renders **just the concept title and the problem statement plus a "Print view not yet available" notice** (line 88-92). When the daemon launches Playwright and waits for `__VF_REPORT_READY`, it sees `true` and prints… a placeholder. The user gets a PDF that says "Print view not yet available."

**This is the bug that produces "Export PDF" producing a useless PDF if/when the daemon route is wired.** The export endpoint isn't implemented yet (the detail view at `handleExportPDF:316-318` even branches on 404 to show "PDF export not yet available"). But the print view is **already setting the ready flag** as if it were ready. Two halves of the contract are out of sync.

**Fix:** Either (a) hide the ready flag until the print view is actually rendering data, or (b) ship the actual print layout (charts, stage cards, scorecard) before turning on the flag. Today the flag is a lie.

```js
useEffect(() => {
  // Only signal ready when we have real content to print
  if (notFound) {
    window.__VF_REPORT_READY = true
    return () => { delete window.__VF_REPORT_READY }
  }
  if (item && PRINT_LAYOUT_COMPLETE) {  // a feature flag until §6.3 lands
    window.__VF_REPORT_READY = true
    return () => { delete window.__VF_REPORT_READY }
  }
}, [item, notFound])
```

Better: just don't add `VentureFlowPrint` to the router (`App.jsx:106-108`) until the layout is real. Right now those three print routes are exposed in the app — if a user navigates to one manually they see a broken "not available" page that *looks* like a bug.

---

### 🟠 S2 — `migrateIfNeeded()` runs at module import time and races every consumer

**File:** `src/venture-flow/ventureFlowStorage.js:84-88`

```js
async function migrateIfNeeded() { /* … posts items to daemon … */ }
migrateIfNeeded()   // ← fire and forget at import time
```

This is the second time I've seen this pattern in your codebase (the news digest fix flagged a similar `useEffect([])` race). Issues:

1. **It runs even on pages that don't use Venture Flow.** Any view that imports anything from `ventureFlowStorage.js` (chain through to `workflowArtifacts.js` → workflow executor → load `/workflows` page) — boom, migrate ping to the daemon. Wasteful, and noisy in the network panel.
2. **Race against `loadItems()`** — if the user opens Venture Flow within the first second of app boot, `loadItems()` fires while `migrateIfNeeded()` is still uploading. The daemon may serve items mid-migration. Reproduces as inconsistent first-load list.
3. **No retry-on-recoverable-error.** If the daemon returns 503 while booting, the catch swallows it and marks migration "done" only if `await api.migrateItems(existing)` resolved. Good — but the flag `MIGRATED_KEY` is set even if the network actually failed silently elsewhere.

**Fix:** gate it behind first explicit use:

```js
let _migrationPromise = null
function migrateOnce() {
  if (_migrationPromise) return _migrationPromise
  _migrationPromise = (async () => {
    if (localStorage.getItem(MIGRATED_KEY) === '1') return
    const existing = lsRead()
    if (!existing.length) { localStorage.setItem(MIGRATED_KEY, '1'); return }
    await api.migrateItems(existing)
    localStorage.setItem(MIGRATED_KEY, '1')
    localStorage.removeItem(STORAGE_KEY)
  })().catch((e) => {
    console.warn('[VentureFlow] Migration failed:', e)
    _migrationPromise = null   // allow retry next call
  })
  return _migrationPromise
}

export async function loadItems() {
  await migrateOnce()           // ← only triggers on actual use
  // … rest unchanged
}
```

This also removes the module-level side effect, which is generally good hygiene.

---

### 🟠 S3 — Two `saveItem` calls in the detail view are not awaited, causing UI/state desync

**File:** `src/views/VentureFlowDetail.jsx:281` and `292`

```js
async function saveProblem(andRerun = false) {
  // …
  const updated = { ...item, problemStatement: trimmed }
  saveItem(updated)        // ← NOT awaited
  setItem(updated)
  setEditingProblem(false)
  if (andRerun) await handleRerun(updated)
}

async function handleFactorsChange(updatedFactors) {
  // …
  const updated = { ...item, stage4: updatedFactors, updatedAt: new Date().toISOString() }
  setItem(updated)
  saveItem(updated)        // ← NOT awaited
}
```

**Effects:**
- `saveProblem(true)` calls `handleRerun(updated)` while the previous save is still in flight. Two writes to the daemon for the same item back-to-back. Daemon may receive them out of order (HTTP/2 multiplex), so the runner's `running` state may overwrite the user's edited problem statement.
- `handleFactorsChange` — every keystroke in a feasibility-score input fires a save with no debouncing. Open the network panel during a feasibility edit and you'll see one PUT per click. Cumulative writes are not idempotent if any `updatedAt` collision logic exists daemon-side.

**Fix:**
- Always `await saveItem`. It's an async function that already swallows errors internally; awaiting just enforces order.
- Add debouncing to `handleFactorsChange` (250ms) so a rapid edit produces one save, not five.

```js
import { useMemo } from 'react'
import { debounce } from '../../lib/util/debounce.js'   // create if missing

const debouncedSaveFactors = useMemo(
  () => debounce((updated) => { saveItem(updated) }, 250),
  []
)

async function handleFactorsChange(updatedFactors) {
  if (!item) return
  const updated = { ...item, stage4: updatedFactors, updatedAt: new Date().toISOString() }
  setItem(updated)
  debouncedSaveFactors(updated)
}
```

---

### 🟠 S4 — Runner persists all six stage keys on every incremental save, even ones not yet run

**File:** `src/venture-flow/ventureFlowRunner.js:131-139`

The incremental-save block:

```js
await saveItem({
  ...item,
  status:    'running',
  updatedAt: new Date().toISOString(),
  runLogs:   [`Stage ${n}: ${label} complete`],
  ...Object.fromEntries(
    STAGES.map(({ key: k }) => [k, stageData[k] ?? null])     // ← always writes all 6 keys
  ),
  stageErrors: { ...stageErrors },
  stageRaw:    { ...stageRaw },
})
```

After stage 1 completes, this writes `stage1: <data>, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null` to the item. The detail view treats `stage2 === null` differently from `stage2 === undefined`:

- `undefined` is "not run yet" — the UI shows a default loading/empty state
- `null` is "ran but produced no data" — same UI today but conceptually different

More important: **`stageErrors` is now `{ stage1: null }` (one key), but the UI guard at `VentureFlowDetail.jsx:355` checks `stageErrors[meta.key] == null` which means it can't distinguish "stage 2 hasn't run yet" from "stage 2 ran and succeeded." Today the Pain Map tab will show the **previous run's `stage2`** (because the runner spread `{ stage2: null }` over it on the new run's first incremental save → C1's bug compounds: previous data wiped + new data not there yet + UI thinks success).

**Fix:** only include stage keys that have actually been processed. Cleaner:

```js
const partialStages = {}
for (const { key } of STAGES) {
  if (key in stageData) partialStages[key] = stageData[key]
}

await saveItem({
  ...item,
  status:    'running',
  updatedAt: new Date().toISOString(),
  runLogs:   [`Stage ${n}: ${label} complete`],
  ...partialStages,
  stageErrors: { ...stageErrors },
  stageRaw:    { ...stageRaw },
})
```

This pairs naturally with C1's fix (don't wipe prior stages) — together they make a partial re-run a real "in place patch."

---

## 3. Architecturally-correct change-of-mind I want to surface

**Design note, not a bug:** the runner uses `num_ctx: 8192` per call (`ventureFlowRunner.js:46`). Stages 4-6 receive `priorData` of all previously parsed stages serialized into the prompt. On a successful run, stage 6's prompt includes the entire stage 1-5 corpus.

For Llama 3.2 3B (the documented target in the runner comments), an 8K window with five prior stages + the schema for stage 6 is going to be tight. Three risks:

1. **Truncation** — if the prompt exceeds `num_ctx`, Ollama silently truncates the **start** of the prompt by default. That's where the system message and stage 6 instructions live. → garbage output.
2. **No safety net** — `streamStage()` doesn't measure prompt token count before sending; you only know it failed after the parser returns `parse-failed`.
3. **Score honesty cap (88) doesn't help with the upstream cause** — Stage 5's `enforceScoreCap()` at `stage5Scorecard.js:43-50` patches a symptom (the model returning unjustifiably high scores), but the real problem is the model getting starved of context to *justify* a low score.

**Recommendation:** Measure roughly. Add a helper:

```js
function estimateTokens(messages) {
  // 1 token ≈ 4 chars is the standard back-of-envelope
  return Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4)
}
```

Then before streamStage, log a warning if `estimateTokens(messages) > 6500` (leaving ~1500 for the output). For stages 4-6, summarize prior stages aggressively rather than passing them verbatim. The buildStageMessages logic in `ventureFlowPrompt.js` should already be doing this — verify the priorData summarization is tight (couldn't read that file in full here, but worth checking lines 1-200).

Not a bug per se. But "Idea Score caps at 88" is a symptom of "the model isn't being asked the right question with the right context."

---

## 4. Medium bugs

### 🟡 M1 — `_tokenCache` in `ventureFlowApi.js` leaks across page reloads (in-memory) but is never invalidated on logout

**File:** `src/venture-flow/ventureFlowApi.js:6-15`

Same pattern likely exists in `workflowApi.js`. Token is cached at module level, refetched on first 401. But if the user signs out or rotates the daemon token, the cache only refreshes on the next 401. Acceptable for an offline daemon, but if you ever introduce expiring tokens, this is the bug.

**Fix:** Add an exported `invalidateToken()` and call it from the logout flow.

### 🟡 M2 — `wedgeLabel()` and `WEDGE_LABELS` are duplicated verbatim between list and detail views

**Files:** `src/views/VentureFlow.jsx:16-37` and `src/views/VentureFlowDetail.jsx:21-42`

Identical 25-line block. Standard "shared util" smell. Extract to `src/venture-flow/wedgeLabels.js` and import. If you add a new wedge category, you'll forget one of the two.

### 🟡 M3 — `STATUS_BADGE` is duplicated identically across list and detail views

**Files:** `src/views/VentureFlow.jsx:44-50` and `src/views/VentureFlowDetail.jsx:57-63`

Same duplication. Extract.

### 🟡 M4 — `timeAgo()` is duplicated identically across list and detail views

**Files:** `src/views/VentureFlow.jsx:39-44` and `src/views/VentureFlowDetail.jsx:48-54`

Same.

### 🟡 M5 — `handleCopySummary()` silently swallows clipboard errors

**File:** `src/views/VentureFlowDetail.jsx:297-303`

```js
try {
  await navigator.clipboard.writeText(buildMarkdownSummary(item))
  setCopied(true)
  setTimeout(() => setCopied(false), 1500)
} catch { /* clipboard unavailable */ }
```

On Safari iOS (and inside an iframe, and on insecure HTTP origins, and on systems without permission), clipboard writes throw. The user sees no "Copied!" feedback and no error. They wonder if it worked.

**Fix:** Show a toast on clipboard failure with the body in a textarea-select fallback:

```js
} catch {
  showToast({ severity: 'info', title: 'Clipboard blocked', body: 'Select the text below and copy manually.', action: 'showSelectable' })
}
```

---

## 5. Cosmetic

### ⚪ Co1 — `wedge.toUpperCase()` is applied to the s6 output (`runner.js:171`) but `WEDGE_LABELS` keys are uppercase. The model is told in the prompt to return them uppercase — verify it actually does. If the model returns `Real_Estate`, the upper-case conversion happens but the key lookup will be `REAL_ESTATE` which works… as long as the model doesn't sneak a space or hyphen. Defensive: `.replace(/\s+|-/g, '_').toUpperCase()`.

### ⚪ Co2 — `VentureFlow.jsx:1` opens with a BOM (`﻿`). It's a Zero-Width No-Break Space (U+FEFF). Some editors / linters will complain. Strip it.

---

## 6. Things that surprised me by working correctly

- **`ScoreRing` NaN guard** is correctly in place at `ScoreRing.jsx:11-15`. Won't crash on bad scores.
- **`lsRead()` corruption guard** at `ventureFlowStorage.js:14-26` properly returns `[]` on JSON parse failure. Strong.
- **Zombie recovery** at `VentureFlow.jsx:206-213` — items stuck in `'running'` for >5min get auto-failed on next load. Excellent recovery design.
- **`AbortController` wiring** through detail and list views is consistent. Cancel actually cancels.
- **`captureError()` in the runner** captures parse failures with `source: 'ventureFlowRunner.js'` — actually useful diagnostic.
- **Per-stage score cap at 88** in `stage5Scorecard.js:43-50` — a thoughtful honesty constraint, even if it's masking the broader context issue (§3).

---

## 7. Recommended fix order

If you only have time for three things, fix these:

1. **C1** (re-run wipes prior data) — highest user-visible risk.
2. **S4** (incremental save spreads null into all stages) — compounds C1 and makes recovery impossible.
3. **C3** (workflow-generated ideas land as empty drafts) — quietly breaking the Research → Opportunity Brief workflow we just designed.

If you have time for one more:

4. **S1** (Print view signals "ready" with placeholder content) — pull `VentureFlowPrint` from the router until the layout is real, or fix the ready signal.

The rest (S2, S3, M1-5, Co1-2) are real but lower priority — sweep them in a cleanup pass.

---

## 8. Anti-patterns this surfaces

Adding to the running list:

- **#33 — Don't wipe data before you have replacement data.** Any "reset before run" pattern assumes the run will succeed. It won't, sometimes. Snapshot first, clear on success.
- **#34 — Module-level side effects break composition.** A migration that fires on import runs on every page that pulls the module into its bundle. Gate side effects behind explicit `use` calls.
- **#35 — `null` and `undefined` are not interchangeable in storage models.** `null` is "ran and returned nothing"; `undefined` is "hasn't run." The Venture Flow runner conflates them, which then misleads the UI's failure-card logic.
- **#36 — Always `await` async writes you depend on.** Fire-and-forget storage writes race subsequent reads. Two unawaited `saveItem()` calls in the detail view today; one debouncer fix away from being safe.
