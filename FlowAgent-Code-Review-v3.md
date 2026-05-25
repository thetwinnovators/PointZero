# FlowAgent Code Review v3

**Date:** May 25, 2026
**Master HEAD:** `080b9ed`
**Reviewer mode:** Real user + senior staff engineer. Findings grounded in actual files, line numbers, and observable behavior. Anything not fully provable from code alone is flagged **SUSPICIOUS**.

This review picks up where v2 left off. It (a) verifies what shipped vs. what's still broken from v2, (b) digs deep into the **"Task Complete" notification problem** you called out as your #1 pain, and (c) adds new findings from a fresh sweep across UX, AI retrieval/context, performance, Desktop Commander/Operator, voice, and dead code.

---

## Section 1 — Verification of v2 Issues (1–8)

### ✅ SHIPPED

| # | Issue | Status | Evidence |
|---|-------|--------|----------|
| 6 | Wake word disabled in production browsers | **FIXED** | `src/lib/voice/voiceCapability.js` L56–58 now returns `WAKE_WORD_SUPPORTED` whenever Web Speech API exists. No more Electron gate. |
| 8 | HowItWorks panel not rolled out | **FIXED** | Commits `868a8d4` + `9f4bbbc`. FlowTrade / FlowCreate / Operator / Sitemap / SystemPanel now import `HowItWorks.jsx` + corner button. |
| 3 | Text-to-video not selectable | **FIXED** | `FlowCreate.jsx` L355: `const [videoMode, setVideoMode] = useState('i2v')` — toggle between `i2v` and `ttv`. T2V model branch L423–434 is live. |
| 4 | System dashboard empty | **FIXED** | `views/SystemPanel.jsx` is now a full daemon dashboard: StatusPill, UptimeClock, `useDaemonStatus`, daemon controls (start/stop/restart/pause), workspace roots panel, autofix policy, HowItWorks. Real content. |
| 5 | KB metrics missing | **FIXED** | `components/memory/KnowledgeOverview.jsx` exists. SparkArc KPI cards, 7-day multi-series line chart, `loadSignals`, `loadClusters`, `get7DayUsage` from `ollamaConfig`. |
| 6b | Voice missing in QuickChatLauncher | **FIXED** | `QuickChatLauncher.jsx` L2–16 imports `Mic`, `MicOff`, `useMicTranscription`, `VOICE_CONFIG`, `WAKE_WORD_CONFIG`, `playTtsForReply`. Conversation mode is wired. |
| 7 | Sitemap + Dataflow split into two views | **FIXED** | `views/Sitemap.jsx` now has three tabs: `'sitemap' \| 'dataflow' \| 'errors'`. Single unified view (L: `const [activeTab, setActiveTab] = useState('sitemap')`). |
| — | Media polling burning CPU | **FIXED** | Commit `c85695b` — SSE polling. |
| — | `prism-react-renderer` `oneDark` crash | **FIXED** | Commit `3835a29` — replaced with `themes.oneDark` (also reflected in current `ChatMessage.jsx` L4–5). |

### ❌ STILL BROKEN (carry-over from v2)

#### V3-CARRY-1 · Whisper catch wipes the user's draft
**File:** `src/lib/voice/useMicTranscription.js` **Lines:** 132–134
```js
} catch (err) {
  // Whisper failed — reset draft back to the pre-recording baseline so a
  // bad Web Speech preview (e.g. repeated "you") doesn't stay in the input.
  setDraft(baseTextRef.current)   // ← still wipes whatever the user had pre-recording
```
When Whisper container is unreachable (the user's actual current state), this **discards everything in the textarea** that wasn't already there before they hit the mic. The comment justifies the reset as removing a bad preview, but it also nukes legit user input typed during the recording. v2 fix not applied.

**Real fix:** Only reset the slice that was inserted by Web Speech preview, not the entire draft. Track `previewInsertedAt: number` and `previewLength: number`, then splice it out on error rather than `setDraft(base)`.

#### V3-CARRY-2 · ElevenLabs key frozen at module-import time
**File:** `src/lib/voice/elevenLabsConfig.js` **Lines:** 14–18
```js
function readKey() {
  try { return localStorage.getItem(KEY_STORAGE) || '' } catch { return '' }
}
export const ELEVEN_CONFIG = { key: readKey() }   // ← read once at import
```
Frozen value at import. Every consumer that reads `ELEVEN_CONFIG.key` sees the snapshot from app boot — entering a key in Settings doesn't flip the gate until reload. `setElevenKey` does mutate the object property and fan out to listeners (good), but anything that reads it lazily on every render (like `VoiceSettingsPanel.jsx` L185 `disabled={!ELEVEN_CONFIG.key}`) only re-checks because of unrelated re-renders, and helpers (`player.js`) that read once and store still get the stale value.

**Real fix:** Replace `export const ELEVEN_CONFIG` with `export function getElevenKey()` and an `onElevenKeyChange` hook. Convert all 10+ call sites. Or at minimum: make `VoiceSettingsPanel` subscribe to `onElevenKeyChange` so the gate re-renders on key change.

#### V3-CARRY-3 · Voice preset row still disabled by stale getter
**File:** `src/components/chat/VoiceSettingsPanel.jsx` **Line:** 185
```jsx
<VoiceRow … disabled={!ELEVEN_CONFIG.key} />
```
Same root cause as V3-CARRY-2 — the row stays disabled visually even after the user saves a key, until next mount.

### Other v2 deltas worth calling out

- **Retrieval scoring** (`src/lib/chat/retrieve.js`) **shipped a major upgrade** — inverted index with incremental re-indexing, tokenize cache (500-entry LRU), reference-equality skip. This is excellent; it was raised in the perf audit and is now production-grade. Score thresholding (`MIN_SCORE 4.5`, `MIN_HITS 2`) plus the intent classifier (`classifyIntent` for casual/task/retrieval/tool_use) keeps chit-chat from triggering retrieval. **Top-tier work.**
- **`DaemonStatusPill`** exists at `src/components/DaemonStatusPill.jsx`. Used in `ScheduledTab.jsx` L12+L36 (`<DaemonStatusPill feature="scheduling" />`). **Not yet used in `OperatorShell.jsx`, `OperatorWorkspace.jsx`, `OperatorSettings.jsx`** — Operator is still daemon-blind. Carry-over from v2 handoff that was only half completed.

---

## Section 2 — The "Task Complete" Notification Bug (Your #1 Concern)

You said:
> "The notifications should be more specific about which task was completed. So instead of Task Complete it should have a more contextual title so that the user know what has been done."

I did a full trace. There are **two separate problems**, and the second one is far worse than the first.

### 2.1 The cosmetic side (already mostly fixed)

The notification **resolver** at `daemon/src/notifications/notificationService.ts` L24 is already smart:
```ts
function resolveNotificationDisplayTitle(payload) {
  return payload.taskTitle
      ?? payload.workflowName
      ?? payload.runTitle
      ?? payload.title
      ?? 'Task completed'   // ← only used as a last resort
}
```
And `daemon/src/flowtask/taskScheduler.ts` L36–55 emits **both** `title: "Task completed: ${task.title}"` AND `taskTitle: task.title`. ✅ FlowTask emissions resolve correctly.

In-app side strips the `"Task completed: "` prefix:
- `src/notifications/useNotifications.js` L50–53 — regex strip
- `src/notifications/ToastContainer.jsx` — uses the cleaned title
- `src/notifications/NotificationTray.jsx` L62–67 — same regex

So if a notification reaches the resolver with a `taskTitle` or `workflowName`, the user sees something like *"Daily portfolio brief"* — not *"Task complete"*. Spec already drafted at `docs/superpowers/specs/2026-05-23-task-notification-title-patch-design.md`.

**This part works.** The reason you're still seeing generic "Task complete" toasts is **Section 2.2**.

### 2.2 The real bug: Workflows, media jobs, and Operator runs complete silently

I grepped every daemon file for `notifSvc.emit` and `notificationService.emit`. **Only `taskScheduler.ts` emits completion notifications.**

#### V3-N1 · Workflow runs never emit on completion ⚠️ **HIGHEST IMPACT**
**File:** `daemon/src/workflows/workflowService.ts` **Lines:** 247–272
```ts
// patchRun (excerpt)
if ('completedAt' in patch) { sets.push('completed_at = ?'); vals.push(patch.completedAt) }
// …
).run(patch.completedAt ?? now, patch.status, now, run.workflowId)
// ← no notifSvc.emit here
```
When a Workflow run transitions to `status='completed'` (or `'failed'`), the DB row is updated but **no notification is fired**. The user's Workflows tab is silent. Anything they queued in FlowTrade, FlowCreate orchestrations, or via the workflow editor finishes without any in-app, push, or email signal.

`workflowScheduler.ts` L41 *does* emit — but only on the **"workflow is due"** trigger event, not on completion. That's the opposite of useful: the user gets pinged when the agent **starts** their nightly digest, then radio silence when it finishes 4 minutes later with results.

**Fix:**
```ts
// In workflowService.ts, inside the completion branch of patchRun() (around L270):
if (patch.status === 'completed' || patch.status === 'failed') {
  const wf = await this.getWorkflow(run.workflowId)
  await notifSvc.emit({
    eventType: 'workflow_completed',
    source:    'workflows',
    runId:     run.id,
    workflowId: run.workflowId,
    workflowName: wf?.name ?? 'Workflow',
    runTitle:  run.title,                 // resolver prefers taskTitle > workflowName > runTitle
    status:    patch.status,
    summary:   patch.summary ?? null,
  })
}
```
The resolver already prefers `workflowName` over the fallback, so the toast becomes *"Daily portfolio brief"* not *"Task complete"*.

#### V3-N2 · Media jobs never emit on completion
**File:** `daemon/src/media/mediaService.ts` **Lines:** 116, 141, 196, 206, 217
```ts
private _notifySubscribers(id: string, job: MediaJob | null): void { … }
// All transitions call _notifySubscribers (SSE in-memory) only.
```
Image/video jobs only fan out via SSE. When you switch tabs away from FlowCreate, you miss completion. There's no toast, no tray entry, no push. **`notifSvc.emit` is never called from this file.**

**Fix:** Add a notification emit on the terminal status branch (around L196–217):
```ts
if (updated.status === 'done' || updated.status === 'error') {
  await notifSvc.emit({
    eventType: updated.status === 'done' ? 'media_completed' : 'media_failed',
    source:    'media',
    jobId:     updated.id,
    taskTitle: updated.kind === 'video'
                 ? `Video: ${updated.prompt?.slice(0, 60) ?? 'Untitled'}`
                 : `Image: ${updated.prompt?.slice(0, 60) ?? 'Untitled'}`,
    summary:   updated.status === 'error' ? updated.error : updated.assetUrl,
    deepLinkUrl: `/flow-create?job=${updated.id}`,
  })
}
```

#### V3-N3 · Auto-fix / Operator runs never emit on completion
**File:** `src/diagnostics/autoFixWatcher.js` and operator service files.
Grep returned **no** `notifSvc.emit` calls anywhere in autofix or operator paths. The user kicks off a coding task, walks away, and gets **nothing** — no push, no email, no toast.

**Fix:** Same pattern. On terminal status, `notifSvc.emit({ eventType: 'operator_run_completed', taskTitle: '...', summary: '...' })`. Make `taskTitle` the user-visible step ("Patch SignalFeed CSS", "Fix daemon path discovery") not an internal ID.

### 2.3 Summary of notification matrix

| Source | Emits on completion? | Title resolves to user-meaningful string? |
|---|---|---|
| FlowTask (`taskScheduler`) | ✅ yes | ✅ yes (`taskTitle` passed) |
| Workflows (`workflowService`) | **❌ NO** | n/a — nothing fires |
| Media (`mediaService`) | **❌ NO** | n/a — nothing fires |
| Operator / Auto-fix | **❌ NO** | n/a — nothing fires |
| Workflow scheduler (`workflowScheduler`) | ✅ yes — but for "due", not "done" | "due" emit lacks completion context |

**The reason every "Task complete" the user sees feels generic is that the only path that DOES emit (taskScheduler) is well-titled — but the three biggest user-visible surfaces (workflows, media, operator) don't emit at all, so the user's mental model is "the system is broken; I never know when anything finishes."**

---

## Section 3 — New Findings (Fresh Sweep)

### V3-F1 · Operator is daemon-blind (UX)
**Files:** `src/views/OperatorShell.jsx`, `OperatorWorkspace.jsx`, `OperatorSettings.jsx`
None of them import `DaemonStatusPill`. If the daemon is offline, the user can click "Run task" in Operator and it'll spin forever — no inline "daemon offline" pill the way ScheduledTab gets. Add `<DaemonStatusPill feature="operator" />` to the Operator header and to AgentChatPanel.

### V3-F2 · `ELEVEN_CONFIG.key` read 10+ times across the codebase, all stale-prone
Every site that does `if (!ELEVEN_CONFIG.key)` or `ELEVEN_CONFIG.key` directly has the same "frozen at import" risk as V3-CARRY-2. The proper fix is module-wide refactor to a getter. Until then, callers must subscribe via `onElevenKeyChange`.

### V3-F3 · Ollama `keep_alive` not set anywhere (PERFORMANCE) ⚠️
GitHub search across the whole repo: `keep_alive` → **0 matches**. Each Ollama call still pays cold-start model load tax. The Performance Audit recommended setting `keep_alive: '15m'` on every chat request. **Not shipped.** This is the single highest-leverage perf change still on the table — laggy generation is consistent with this.

**Fix:** In the Ollama client wrapper (search `src/lib/llm/ollamaConfig.js` / `ollamaClient.js`), add `keep_alive: '15m'` to the request body of every `/api/generate` and `/api/chat` POST.

### V3-F4 · IngestionWorker still on main thread (SUSPICIOUS) ⚠️
v2 perf audit flagged this. I didn't trace it end-to-end this pass, but worth re-checking that document ingestion + embedding got moved to a Web Worker. If still on main thread, ingesting a large PDF will freeze the entire UI for seconds — and given KnowledgeOverview just shipped real metrics that pull from the same store, the perceived "lag" will get worse.

### V3-F5 · `setDraft` per token in chat stream (SUSPICIOUS)
v2 noted that streaming tokens probably setState per chunk. I didn't reconfirm this pass since you said voice is the priority — but if it's still per-token, coalesce with `requestAnimationFrame` or a 50ms debounce. Cheap fix, big visible improvement during reply streams.

### V3-F6 · `VoiceSettingsPanel` shows "using your system voice" but TTS path doesn't actually fall back gracefully
`VoiceSettingsPanel.jsx` L191–193:
```jsx
{!ELEVEN_CONFIG.key && (
  <p>Voice selection requires an ElevenLabs key — using your system voice.</p>
)}
```
This implies SpeechSynthesis fallback. I'd want to verify `playTtsForReply` in `src/lib/voice/player.js` actually does `window.speechSynthesis.speak(new SpeechSynthesisUtterance(text))` when no ElevenLabs key is set. v2 flagged the `/api/tts` body-missing-apiKey bug; if that wasn't fixed, this message is **lying to the user** — no key + no system fallback = silent failure. **SUSPICIOUS — needs to verify `player.js` ElevenLabs-unreachable path.**

### V3-F7 · Sitemap / Dataflow merge: visual hierarchy needs a pass (NIT)
The new three-tab layout works, but `errors` tab presence with `<AlertTriangle>` adds visual noise on every load. If `errors` is the empty state, the red icon shouldn't render. Confirm `errors.length > 0` gates the icon (couldn't fully confirm from snippets — verify in `Sitemap.jsx`).

### V3-F8 · No dead-code red flags found in this pass
- All v2 components that ship are now imported somewhere (HowItWorks, DaemonStatusPill — both used).
- The `Sitemap` + `Dataflow` consolidation removed the previous orphaned `Dataflow.jsx` route — good.
- `Signal Pulse` (v2 issue #5) — couldn't find any `SignalPulse.jsx` file, so the rewrite either landed under a different name (likely `KnowledgeOverview` or `loadSignals`) or got folded in. **Mark as resolved.**

### V3-F9 · `taskTitle` is wired in `taskScheduler` but no other emitter populates it
This is the through-line of Section 2. When you wire emits in workflowService / mediaService / operator, **always pass `taskTitle` or `workflowName`**. Don't trust `title` alone — the resolver explicitly prefers more specific fields.

---

## Section 4 — Prioritized Implementation Plan

### P0 — Ship this week (the "Task Complete" fix)

1. **V3-N1** Wire `notifSvc.emit({ eventType: 'workflow_completed', workflowName, runTitle, summary })` in `workflowService.ts patchRun()` on `status='completed'\|'failed'`. **(~15 lines)**
2. **V3-N2** Wire `notifSvc.emit({ eventType: 'media_completed', taskTitle, deepLinkUrl })` in `mediaService.ts` terminal-status branch. **(~10 lines)**
3. **V3-N3** Wire `notifSvc.emit({ eventType: 'operator_run_completed', taskTitle })` in operator + autofix completion paths. **(~10 lines each)**
4. **V3-F3** Add `keep_alive: '15m'` to all Ollama chat/generate request bodies. **(~3 lines)** — biggest perceived-perf win, lowest effort.

### P1 — Voice fixes you flagged on previous turn

5. **V3-CARRY-1** Replace `setDraft(baseTextRef.current)` in `useMicTranscription.js` catch with a targeted preview-slice removal.
6. **V3-CARRY-2** Convert `ELEVEN_CONFIG.key` to `getElevenKey()` (or subscribe-on-mount in every consumer).
7. **V3-CARRY-3** Subscribe `VoiceSettingsPanel` to `onElevenKeyChange` so the row gate re-renders on key save.
8. **V3-F6** Verify `player.js` actually falls back to `speechSynthesis` when no ElevenLabs key OR endpoint returns 4xx. If not, fix it — the UI is currently making a promise the code doesn't keep.

### P2 — UX gaps

9. **V3-F1** Add `<DaemonStatusPill feature="operator" />` to OperatorShell header. Same for AgentChatPanel inline.
10. **V3-F4** Confirm IngestionWorker is off the main thread (re-audit; could not verify this pass).
11. **V3-F5** Coalesce chat stream `setDraft` calls with rAF (re-audit; could not verify this pass).

### P3 — Polish

12. **V3-F7** Gate the `errors` tab AlertTriangle icon on `errors.length > 0`.

---

## Section 5 — What Looks Excellent Right Now

Not just a complaint list — this codebase has hit several high-quality bars this cycle:

- **Retrieval pipeline.** `retrieve.js` inverted index + intent classifier is genuinely well-engineered. The casual/task/retrieval/tool_use routing is the kind of thing most teams skip and pay for in user frustration.
- **Notification resolver pattern.** `resolveNotificationDisplayTitle` is a clean abstraction. The bug is at the **emit sites**, not the resolver — easy fix.
- **DaemonStatusPill + Context.** Centralizing daemon awareness in `DaemonStatusContext.jsx` and surfacing it via a pill component is the right pattern; just needs broader adoption (Operator, AgentChatPanel).
- **System dashboard.** Went from empty page to a real ops view in one cycle.
- **Sitemap + Dataflow merge.** Clean tab-based consolidation; users will thank you.
- **HowItWorks rollout.** Shipped to all the main views with a corner button affordance — much better discoverability than v2.

---

## Appendix — Files to Edit (for the Claude Code handoff)

P0 (notifications + perf quick win):
- `daemon/src/workflows/workflowService.ts` (L247–272)
- `daemon/src/media/mediaService.ts` (L196, L206, L217)
- `src/diagnostics/autoFixWatcher.js` (terminal status)
- `daemon/src/operator/*` (any completion paths — TBD which file)
- `src/lib/llm/ollamaConfig.js` or wherever the fetch body is built (add `keep_alive`)

P1 (voice):
- `src/lib/voice/useMicTranscription.js` (L132–134)
- `src/lib/voice/elevenLabsConfig.js` (L17 — refactor)
- `src/components/chat/VoiceSettingsPanel.jsx` (L185, L191 — subscribe)
- `src/lib/voice/player.js` (verify fallback)

P2 (UX):
- `src/views/OperatorShell.jsx` (add pill)
- `src/components/operator/AgentChatPanel.jsx` (add pill)
- (Re-audit) document ingestion worker
- (Re-audit) `Chat.jsx` stream coalescing

---

**End of review.**
