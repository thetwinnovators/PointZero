# FlowAgent — Critical Features Recommendations

**Surfaces covered:** Flow Create · Operator (Desktop Commander) · Venture Flow · Notification Settings · Voice Responses
**Repo state:** post-Phase-1 (commit `e1ef627`)
**Format:** Each surface — what it is · current state · why it isn't working / why users won't trust it · recommended pattern · concrete implementation with file + line refs
**Audience:** designer + engineer who will land the changes

---

## Quick read

| Surface | Status today | Highest-priority fix |
|---|---|---|
| **Flow Create** | API keys flow through correctly, **but four runtime traps swallow errors and make it look broken even when it's not** | Surface provider errors; gate I2V on source image with a visible message; cache results across reloads |
| **Operator / Desktop Commander** | **`/operator` redirects to `/operator/coding` — a route that doesn't exist.** Sidebar entry → blank page | Wire `/operator/coding` or change the redirect target |
| **Venture Flow** | Runs end-to-end, but state lives in `localStorage` only; no daemon-side persistence, no resumability, no shareable result | Move state to daemon; add resume-on-reload; expose markdown export |
| **Notification Settings** | Works mechanically but uses native `alert()` on save failure, no validation, no test feedback details | Replace `alert()` with toasts; show last-test result inline; validate before submit |
| **Voice Responses** | Phase 1 fixed the capability lying; **the chosen voice is still not previewable, no key validation, no per-message toggle** | Add preview button on each voice; validate key on save; per-message mute |

---

# 1. Flow Create

## 1.1 What it is

`/create` — image and video generation across two providers (Higgsfield, Fal.ai), three modes (Text→Image, Text→Video, Image→Video).

## 1.2 What's actually in the code

I traced the full path: **frontend → `/api/daemon-proxy/media/*` → daemon `MediaService` → provider (Higgsfield / Fal.ai)**.

The plumbing is correct:
- `ApiKeyCards.jsx:111` saves Higgsfield as `{ keyId, keySecret }` → matches daemon's `credentialsReader.ts:28` exactly.
- `ApiKeyCards.jsx:199` saves Fal.ai as `{ key }` → matches `credentialsReader.ts` `falai` branch.
- `vite-plugin-daemon-info.js:172` defines `/api/daemon-proxy` as a transparent HTTP proxy to the daemon — confirmed.
- `MediaService.generateImage` / `generateVideo` check `creds` before invoking providers and throw `{ code: 'no_credentials', message }` shapes that the client maps to friendly errors.

**So why does it fail with keys configured?** Five concrete reasons, in priority order:

### F-FC-1 — `handleGenerate` silently no-ops when I2V is selected with no source image (Critical)

`src/views/FlowCreate.jsx:699` reads:

```js
if (videoMode === 'i2v' && !sourceImage) return
```

No toast, no shake, no inline message. The Generate button looks alive, click does nothing. If the user switched provider to Higgsfield (which forces `videoMode = 'i2v'`), they may not realize they're now required to drop an image — there's no callout.

**Repro:** Open Flow Create → switch provider to Higgsfield → type a prompt → click Generate → nothing happens, no feedback.

### F-FC-2 — Empty prompt for T2V also no-ops silently (Critical)

Next line: `if (!trimmed && videoMode === 'ttv') return`. Same dead-end. The button doesn't disable; the click just dies.

But here's the worse trap: for **I2V** the code does `prompt: trimmed || '.'` — meaning an empty prompt is silently replaced with a literal `.`. That's a hack to satisfy the daemon's `prompt is required` validator, and it pushes garbage into the provider call. The model now generates a video off a one-character prompt; the result is whatever the provider does with a `.`.

### F-FC-3 — Errors from the daemon are surfaced but unrecoverable (High)

`handleGenerate` catch (line 712) sets `job.error` and renders an error state — but that state has no Retry button, no Edit Prompt button, no way out other than reloading the page. From the user's POV the app "broke."

```js
} catch (err) {
  setJob({ status: 'error', error: err.message ?? 'Could not start generation.' })
}
```

This was on my Phase 1 list as F13 for `streamChat`; it applies here too. The recommended fix is the same pattern — assistant-side error bubble (or in this case, error state) with a Retry button that re-fires `handleGenerate()`.

### F-FC-4 — Result URL lost on reload (High)

The "Clip expired after reload — Re-run" comment at FlowCreate.jsx line 793 makes this explicit. A user waits 5 minutes for a video, doesn't download immediately, navigates away, comes back → it's gone. The daemon still has it (`MediaStore`), but the frontend only kept it in component state.

### F-FC-5 — Polling silently dies if the page is closed mid-job (Medium)

`MediaService._startPoll` (mediaService.ts:139) runs `setInterval` server-side — that's fine. But the **client** has no SSE/WebSocket subscription; it relies on `loadJobs(50)` re-fetches when `job?.status` changes (line 680). If you close the tab during a video job and reopen 5 minutes later, the job may have completed and rolled off the visible list. There's no "you have a finished video waiting" cue.

### F-FC-6 — `_startPoll` doesn't honor `cancelled` mid-poll (Medium)

Mediaservice.ts line 143: the poll stops when status is `'cancelled' || 'error'`, but `'cancelled'` is set by the client through `cancelJob` which clears the timer — the in-flight poll iteration can still resurrect the job to `done` because line 162 just checks `result.status === 'done'` and writes status without re-checking cancellation. Race window is small but real.

## 1.3 Why it matters for a paying user

Even the **best case** (everything configured, network healthy) hits F-FC-1/F-FC-2 on first use — they look identical to "the app is broken." Combined with F-FC-4, users lose work. This is the kind of thing that gets you a refund request.

## 1.4 Recommended pattern

**Three principles**, all standard for paid creative-AI surfaces (Runway, Midjourney, Sora):

1. **The Generate button must explain itself.** When the click would no-op, the button is *disabled* and a tooltip / inline subtitle tells the user why. When the click would proceed, it proceeds. No silent failures.
2. **Errors are always recoverable.** Provider error → user sees the message, a Retry button, and an Edit Prompt button — never a dead-end.
3. **Results survive page reloads.** Pull the live job state from the daemon on mount; don't depend on component state for any artifact the daemon owns.

## 1.5 Concrete implementation

### A. Replace the silent guards with disabled+explained Generate

**File:** `src/views/FlowCreate.jsx`

```jsx
// Compute reasons (top of component, after state)
const generateGate = useMemo(() => {
  if (videoMode === 'i2v' && !sourceImage)
    return { ok: false, reason: 'Drop a source image to start image-to-video.' }
  if (videoMode === 'ttv' && !prompt.trim())
    return { ok: false, reason: 'Enter a prompt to generate a video.' }
  if (provider === 'higgsfield' && !providerStatus.higgsfield)
    return { ok: false, reason: 'Add your Higgsfield credentials in Connections.' }
  if (provider === 'falai' && !providerStatus.falai)
    return { ok: false, reason: 'Add your Fal.ai API key in Connections.' }
  return { ok: true }
}, [videoMode, sourceImage, prompt, provider, providerStatus])

// In handleGenerate — remove the silent returns
async function handleGenerate() {
  if (!generateGate.ok) return            // safety, never reached because button is disabled
  setStartedAt(Date.now())
  try {
    const newJob = await generateVideo({
      prompt: prompt.trim(),              // no more "|| '.'" hack
      sourceImageUrl: sourceImage?.dataUrl ?? null,
      model: videoMode === 'i2v' ? i2vModel : t2vModel,
      mode: videoMode === 'i2v' ? 'image-to-video' : 'text-to-video',
      provider,
    })
    setActiveJobId(newJob.id); setJob(newJob)
  } catch (err) {
    setJob({ status: 'error', error: err?.message ?? 'Could not start generation.', prompt: prompt.trim() })
  }
}
```

And the button:

```jsx
<button
  onClick={handleGenerate}
  disabled={!generateGate.ok || isActive}
  className="..."
  title={generateGate.ok ? 'Generate' : generateGate.reason}
>
  Generate
</button>
{!generateGate.ok && (
  <p className="text-caption text-amber-300/80 mt-1.5">{generateGate.reason}</p>
)}
```

### B. Recoverable error state

```jsx
{job?.status === 'error' && (
  <div className="flex flex-col items-center gap-3 p-8 max-w-md text-center">
    <AlertCircle size={28} className="text-rose-400/70" />
    <div className="text-body text-rose-200/85">Generation failed</div>
    <div className="text-caption">{job.error}</div>
    <div className="flex gap-2 mt-2">
      <button onClick={handleGenerate} className="btn-primary">Try again</button>
      <button onClick={() => { if (job.prompt) setPrompt(job.prompt); setJob(null) }} className="btn-secondary">
        Edit prompt
      </button>
      <button onClick={() => setJob(null)} className="btn-ghost">Dismiss</button>
    </div>
  </div>
)}
```

### C. Reload-survival via daemon hydration

Two-line fix in the existing `useEffect`:

```jsx
useEffect(() => {
  loadJobs(20).then(jobs => {
    const live = jobs.find(j => j.status === 'queued' || j.status === 'generating')
    if (live) { setActiveJobId(live.id); setJob(live); setStartedAt(Date.parse(live.createdAt)) }
    // … history rendering continues
  }).catch(() => {})
}, [])
```

When the user reloads, an in-flight job rehydrates and the canvas shows the shimmer again. When it completes the existing polling logic catches it.

### D. Cancel/poll race close-out (mediaService.ts:139)

```ts
// Before writing 'done', re-read the job to ensure it wasn't cancelled mid-poll:
if (result.status === 'done') {
  const current = this.store.get(jobId)
  if (current?.status === 'cancelled') {
    clearInterval(timer); this.polls.delete(jobId); return
  }
  if (!this._closed) this.store.update(jobId, { status: 'done', resultUrl: result.resultUrl ?? null })
  clearInterval(timer); this.polls.delete(jobId)
}
```

### E. Diagnostic console line (one-time)

Phase 1's F13 work added an error path for `streamChat`. Do the same for Flow Create — on error, log to `captureError` (already used in `agentLoopService.ts:7`):

```js
} catch (err) {
  captureError('flow-create.generate', err)
  setJob({ ... })
}
```

Now when a user reports "it just sat there," you have a trail.

### F. (Stretch) Stage indicator instead of just elapsed

The daemon's `MediaJob` could expose `stage: 'queued' | 'generating' | 'encoding'`. Even just two stages — `'queued'` (before the provider call returns `providerJobId`) and `'generating'` (after) — is enough to feel less like a black box.

---

# 2. Operator (Desktop Commander)

## 2.1 What it is

A daemon-backed workspace for running allowlisted shell commands, browsing workspace roots, and orchestrating local automation. Three routes:

- `/operator` — entry point
- `/operator/terminal` — `TerminalControlView` (allowlist: python, python3, node, npm, git, curl)
- `/operator/settings` — `OperatorSettings` (workspace roots panel)

## 2.2 What's actually in the code

### F-OP-1 — `/operator` redirects to a route that doesn't exist (Critical)

`src/views/OperatorWorkspace.jsx:5`:

```jsx
useEffect(() => { navigate('/operator/coding', { replace: true }) }, [navigate])
```

But `src/App.jsx` has no route for `/operator/coding`. And there's no `*` catch-all in App.jsx either (audit finding F-NAV from the original review). Result: clicking Operator from the sidebar lands the user on whatever route-fallback the router has — likely a blank page within the layout shell.

**Repro:** Click Operator in the sidebar. Observe blank content area.

### F-OP-2 — Terminal does no error gating before `system.exec` lookup (High)

`TerminalControlView.jsx:38` — `const execTool = tools.find((t) => t.toolName === 'system.exec')`. If the daemon isn't running, `localMCPStorage.listTools()` returns an empty array, and the user sees "system.exec tool unavailable. Is the daemon running?" — that text is correct, but the *page itself* doesn't tell them the daemon is offline above the fold. They have to type a command and hit Enter to discover it.

### F-OP-3 — No command history / no Up-arrow recall (Medium)

Standard terminal affordance. Currently `history` only holds the visible output buffer, not a command history users can recall.

### F-OP-4 — No allowlist visibility (Medium)

The empty-state copy says "Ready. Allowlist: python, python3, node, npm, git, curl." That's good, but once the user has run a command, that hint disappears. If they later type `ls` and get "not allowed," there's no inline reminder of what *is* allowed.

### F-OP-5 — No streaming output (Medium-Low)

`provider.executeTool` blocks until completion (line 57). For a long `npm install`, the user sees a spinner and nothing else, then a wall of text. Real terminals stream.

## 2.3 Why it matters for a paying user

The Operator route is the most "engineer-friendly" feature in FlowAgent — and right now clicking it goes to a blank page. Users who land on Operator first will conclude the entire product is broken.

## 2.4 Recommended pattern

Treat Operator like a real workspace product (Warp, Fig, Ghostty): clear sub-navigation, the terminal stays visible, daemon state is surfaced *above* the terminal, and the surface degrades gracefully.

```
┌─ Operator ──────────────────────────────────────────────┐
│  [Coding] [Terminal] [Settings]      🟢 Daemon online   │
├─────────────────────────────────────────────────────────┤
│                                                         │
│  $ npm install                                          │
│  added 412 packages in 8s                               │
│  $ |                                                    │
│                                                         │
│  Allowlist: python · python3 · node · npm · git · curl  │
└─────────────────────────────────────────────────────────┘
```

## 2.5 Concrete implementation

### A. Fix the `/operator` route (Critical)

`src/views/OperatorWorkspace.jsx` — change the redirect to a real route:

```jsx
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

export default function OperatorWorkspace() {
  const navigate = useNavigate()
  useEffect(() => { navigate('/operator/terminal', { replace: true }) }, [navigate])
  return null
}
```

Or — better — render an actual landing page with the three sub-options and recent activity. Even a stub is better than redirecting to a 404.

### B. Add Operator sub-nav

Wherever the Operator route is rendered, add a tab bar at the top that's the same structure across `/operator/terminal` and `/operator/settings`. A simple shell component:

```jsx
// src/components/operator/OperatorShell.jsx
const TABS = [
  { id: 'terminal', label: 'Terminal',   to: '/operator/terminal' },
  { id: 'settings', label: 'Settings',   to: '/operator/settings' },
]
export function OperatorShell({ active, children }) {
  return (
    <div className="flex flex-col h-full">
      <header className="px-6 py-3 flex items-center gap-4 border-b border-white/[0.06]">
        <Terminal size={16} className="text-emerald-300" />
        <h1 className="text-title">Operator</h1>
        <nav className="ml-4 flex gap-1">
          {TABS.map(t => (
            <NavLink key={t.id} to={t.to} className={({isActive}) =>
              `px-3 py-1.5 rounded-md text-body-strong ${isActive ? 'bg-white/[0.08] text-white' : 'text-white/55 hover:text-white/85'}`
            }>{t.label}</NavLink>
          ))}
        </nav>
        <DaemonHealthBadge className="ml-auto" />
      </header>
      <main className="flex-1 min-h-0">{children}</main>
    </div>
  )
}
```

Wrap `TerminalControlView` and `OperatorSettings` in it.

### C. Surface daemon state above-the-fold

```jsx
function TerminalControlView() {
  const daemon = useDaemonStatus()   // already exists in src/hooks/useDaemonStatus.js
  if (daemon.state !== 'online') {
    return (
      <div className="p-8 max-w-xl">
        <AlertCircle className="text-amber-300" />
        <h2 className="text-title">Daemon is {daemon.state}</h2>
        <p className="text-body">Start the daemon to run commands. <Link to="/operator/settings">Open settings →</Link></p>
        <button onClick={() => daemon.start()} className="btn-primary">Start daemon</button>
      </div>
    )
  }
  // … existing terminal
}
```

### D. Command history with Up/Down

```jsx
const [cmdHistory, setCmdHistory] = useState([])
const [historyIdx, setHistoryIdx] = useState(-1)

function handleKey(e) {
  if (e.key === 'Enter') { handleRun() }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    const next = Math.min(historyIdx + 1, cmdHistory.length - 1)
    setHistoryIdx(next)
    setCommand(cmdHistory[cmdHistory.length - 1 - next] ?? '')
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    const next = Math.max(historyIdx - 1, -1)
    setHistoryIdx(next)
    setCommand(next === -1 ? '' : cmdHistory[cmdHistory.length - 1 - next])
  }
}
```

And persist `cmdHistory` to localStorage so it survives reloads.

### E. Persistent allowlist footer

Move the "Allowlist:" line out of the empty-state into a sticky footer under the input row. Always visible.

### F. Stream stdout (Stretch)

Switch `provider.executeTool` to support SSE (`/api/daemon-proxy/jobs/:id` already supports SSE — the operator can reuse it). Lines stream into `history` as `{ type: 'stdout', text: line }` records.

---

# 3. Venture Flow

## 3.1 What it is

`/venture-flow` and `/venture-flow/:id` — a problem→venture analysis runner. User submits a problem statement; `runVentureFlow` streams Ollama output through a system prompt that produces a 25-section structured analysis with an Idea Score (0–100).

## 3.2 What's actually in the code

The thing largely works. Output is parsed with regexes for `## Assumptions`, `## 1. Venture Concept Overview`, idea score (multiple formats), short summary. The cards are visually strong.

The problems are structural, not surface bugs:

### F-VF-1 — All state lives in `localStorage` (Critical)

`src/venture-flow/ventureFlowStorage.js:1-3`:

```js
const STORAGE_KEY = 'fm_vf_items'
const MAX_ITEMS   = 100
```

Capped at 100 items, browser-local. Clear browser data → lose every venture analysis. Same problem as workflow execution history (audit F20) — this is the daemon's job, not the browser's.

### F-VF-2 — Running analysis dies if you reload the tab (Critical)

`runVentureFlow` is `async` in the component (`VentureFlow.jsx:188`). Close the tab mid-run → the stream is cancelled, the item is left in `'running'` state forever. On next mount you'll see "Running…" with an idle spinner the user can't recover from.

There's no zombie-state recovery: line 158 just loads items from storage; nothing checks "is this `running` row actually still in flight?" (it isn't, because the runner only existed on that closed tab).

### F-VF-3 — No way to retry a failed run (High)

If `runVentureFlow` throws, line 193 catches silently (`/* errors already persisted on item */`) and the card shows `status: 'failed'`. The card displays `item.error` but offers no Retry button. User has to delete the card and re-enter the problem from scratch.

### F-VF-4 — No export / no share (High)

Venture Flow produces a substantial markdown document (25 sections). It lives only in `localStorage`. No "copy markdown," no "download .md," no "save to Documents." For a feature whose entire output is a document, that's a glaring miss.

### F-VF-5 — Score-extraction can silently return null without explanation (Medium)

`extractIdeaScore` (line 50) tries five formats. If none match, returns `null` and the score band doesn't render. From the user's POV, "the model didn't give me a score" — but actually the model probably did, in a format the extractor doesn't recognize. There's no debug surface for this.

### F-VF-6 — Progress messages are time-based fakes (Medium)

Lines 75–95: the runner advances `PROGRESS_STEPS` every ~8 seconds whether or not the model is actually at that stage. It's a "feel alive" trick — fine, but if the model takes 3 minutes the progress bar will have cycled through "Writing venture analysis…" two minutes before the writing actually starts.

This is in tension with the brief's "no misleading indicators." Not as bad as a fake checkbox, but it's the same family.

### F-VF-7 — No way to edit the problem statement (Low)

After submission, the problem is locked. If the user wants to refine and re-run, they have to delete and start over.

## 3.3 Why it matters for a paying user

Venture Flow is a flagship feature — it's the kind of thing someone screenshots for marketing. But today, **losing work is the default**: clear browser data, reload mid-run, or hit a transient model error and the work is gone with no recovery path. That's the kind of thing that breaks trust in 2 minutes.

## 3.4 Recommended pattern

Make Venture Flow feel like a real document workflow — *Notion AI's* "Generate" pattern or *Anthropic's* artifact pattern:

1. **Server-side persistence.** The daemon owns the item; the client is a viewer.
2. **Resumable runs.** When you reopen the app, a `running` item picks up from where the stream left off (or at minimum, reports honestly that the run was interrupted and offers Resume).
3. **First-class document output.** The markdown is the artifact — exportable, shareable, savable to Documents.
4. **Honest progress.** Either stream actual section completions (the model emits `## 1. ...`, `## 2. ...` headings — the runner can listen and update progress), or be vague (`"Analyzing… 1m 23s"`).

## 3.5 Concrete implementation

### A. Move storage to the daemon

Mirror the Flow Trade / Flow Task pattern. New endpoints:

```
POST   /api/daemon-proxy/venture-flow/items
GET    /api/daemon-proxy/venture-flow/items
GET    /api/daemon-proxy/venture-flow/items/:id
PATCH  /api/daemon-proxy/venture-flow/items/:id
DELETE /api/daemon-proxy/venture-flow/items/:id
```

Backed by a `venture_flow_items` SQLite table on the daemon side. Client `ventureFlowStorage.js` becomes a thin HTTP wrapper; `localStorage` becomes a 24h cache.

Migration: on first run after the change, copy existing `fm_vf_items` into the daemon, then delete the localStorage key.

### B. Mark stranded `running` items on app boot

Until you have full resumability, at least don't lie:

```js
// In useEffect on mount of VentureFlow.jsx
useEffect(() => {
  loadItems().forEach(item => {
    if (item.status === 'running' && Date.now() - new Date(item.updatedAt) > 5 * 60 * 1000) {
      saveItem({ ...item, status: 'failed', error: 'Run was interrupted (tab closed). Click Retry to start over.' })
    }
  })
  refresh()
}, [])
```

5 minutes of no `updatedAt` change → assume interrupted.

### C. Retry button on failed/interrupted items

In `VentureFlowDetail.jsx` (or in the card):

```jsx
{(item.status === 'failed' || item.status === 'interrupted') && (
  <button onClick={() => handleRetry(item)} className="btn-secondary">
    <RefreshCw size={12}/> Retry analysis
  </button>
)}

async function handleRetry(it) {
  saveItem({ ...it, status: 'running', error: null, runLogs: [] })
  await runVentureFlow(it, onProgress, signal)
}
```

### D. Export / Share

In `VentureFlowDetail`, add a header action row:

```jsx
<div className="flex gap-2">
  <button onClick={copyMarkdown}><Copy size={12}/> Copy markdown</button>
  <button onClick={downloadMd}><Download size={12}/> Download .md</button>
  <button onClick={saveToDocuments}><FileText size={12}/> Save to Documents</button>
</div>
```

`saveToDocuments` calls the same `documentsApi.save` other surfaces use — instant integration with the rest of FlowAgent's memory.

### E. Honest progress

Replace the timed step-cycling with one of two patterns:

**Option 1 — keep it vague, drop the lie:**

```jsx
{running && (
  <p className="text-caption text-indigo-300/85 flex items-center gap-2">
    <RefreshCw size={11} className="animate-spin"/> Analyzing — this typically takes 2–4 minutes
    <span className="ml-2 text-white/35 tabular-nums">{fmtElapsed(elapsed)}</span>
  </p>
)}
```

**Option 2 — listen to section headings as they stream:**

```js
// In runVentureFlow's stream handler
const sectionMatch = chunk.match(/##\s+(\d+)\.\s+(.+?)$/m)
if (sectionMatch) {
  onProgress(`Section ${sectionMatch[1]}: ${sectionMatch[2].trim()}…`)
}
```

This is real progress, not pretend.

### F. Score-extraction diagnostic

```js
function extractIdeaScore(markdown) {
  // … existing logic
  // If we got here, no format matched — log to errorStore for visibility
  if (markdown.match(/score/i)) {
    captureError('venture-flow.score-extract',
      new Error('Score keyword present in output but no matching format'),
      { excerpt: markdown.slice(0, 500) })
  }
  return null
}
```

You'll see in `/system/errors` (assuming that route exists; if not, in console) exactly which formats the model produced that the regex didn't catch — then you add patterns.

### G. Edit-and-rerun

Add a "Refine problem" toggle on the detail view that lets the user edit `problemStatement`, mark the old run as a "draft" version, and run again. Versioning is light: a `parentId` field on the new item.

---

# 4. Notification Settings

## 4.1 What it is

The `/alerts` page with six tabs: three content tabs (`alerts`, `briefs`, `delivery-log`) plus three settings tabs (`channels`, `preferences`, `quiet-hours`). Channels supports Email (SMTP) and Telegram. Preferences routes event types to channels. Quiet hours silences non-critical alerts in a time window.

The Phase 1 work fixed F10 (the "Task completed:" prefix leak) and the toast/tray formatter consistency. That's done. What remains:

## 4.2 What's actually in the code

### F-NS-1 — Save failures use native `alert()` (High)

`Alerts.jsx:400` and `:605` — both call `alert('Save failed: ' + err.message)`. This was in the original audit (F6). It's still the case after Phase 1.

Examples:
```js
} catch (err) { alert('Save failed: ' + err.message) }
```

Native `alert()` is jarring, blocks the page, and is inconsistent with the rest of FlowAgent's glass UI. A toast is already wired throughout.

### F-NS-2 — No client-side validation before save (High)

`saveEmail` (line 388) submits whatever's in the inputs. If `emHost` is empty, `emPort` is non-numeric, or the to/from addresses fail basic email-shape regex, the user gets a daemon-side rejection (if validation exists there) or a misleading success state.

### F-NS-3 — Test result vanishes (Medium)

`handleTest` (line 385) stores `testResult` in state but the UI shows the result inline only for a moment, with no persistence and no detail. If the test fails with "535 5.7.8 Authentication failed," that's the most useful piece of feedback — but it scrolls off / disappears.

### F-NS-4 — No "send test now" affordance separate from save (Medium)

Currently you save credentials → then click Test. If save succeeded but credentials are wrong, the channel state shows `connected: true` until the test runs. A "Verify & Save" combined action would prevent inconsistent state.

### F-NS-5 — Email password is in cleartext input (Medium-Low)

`emPass` is bound to a regular input (not type="password"). On a shared machine this is shoulder-surfing bait.

### F-NS-6 — Preferences (event-routing) and Quiet Hours UX are flat (Medium)

Audited in the original review's Section 4. Settings are tucked behind a dropdown; promotion to a tab bar was recommended. Still applies.

### F-NS-7 — No empty state copy on Alerts tab (Low)

Brand-new user with zero alerts sees nothing. No "Connect Telegram to deliver alerts even when the app is closed" onboarding nudge.

## 4.3 Why it matters for a paying user

Notifications are the surface a user touches *most often* in a tool like this. Every roughness here compounds. Native `alert()` in 2026 is also a signal of unfinished software.

## 4.4 Recommended pattern

Same as any good notifications product (Linear, Notion, Plaid dashboard):

- Settings are not "behind a gear icon" — they're peer tabs with content.
- Saving is verified, not assumed.
- Errors are inline and persistent until acknowledged.
- Test results show response codes and message details.

## 4.5 Concrete implementation

### A. Replace `alert()` with toasts (Trivial)

`src/views/Alerts.jsx:400`:
```js
} catch (err) {
  toast.error('Save failed', { description: err.message })
}
```

Same change at `:605`. Two-line patch.

### B. Validation before save (High)

```jsx
function validateEmail() {
  const errors = {}
  if (!emHost.trim()) errors.emHost = 'SMTP host required'
  if (!emPort || isNaN(Number(emPort))) errors.emPort = 'Port must be a number'
  if (!emUser.trim()) errors.emUser = 'Username required'
  if (!emPass) errors.emPass = 'Password required'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emFrom)) errors.emFrom = 'Invalid from address'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emTo)) errors.emTo = 'Invalid to address'
  return errors
}

async function saveEmail() {
  const errors = validateEmail()
  if (Object.keys(errors).length) { setFieldErrors(errors); return }
  // … existing save
}
```

Render each error under its input field — standard pattern, accessible (`aria-invalid`, `aria-describedby`).

### C. Persistent test result panel

```jsx
{testResult.email && (
  <div className={`mt-3 p-3 rounded-lg border ${
    testResult.email.success
      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
      : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
  }`}>
    <div className="text-body-strong flex items-center gap-2">
      {testResult.email.success ? <Check size={14}/> : <AlertCircle size={14}/>}
      {testResult.email.success ? 'Test succeeded' : 'Test failed'}
    </div>
    {testResult.email.detail && (
      <div className="text-caption mt-1 font-mono">{testResult.email.detail}</div>
    )}
    <div className="text-caption mt-1 text-white/40">
      Tested {timeAgo(testResult.email.at)}
    </div>
  </div>
)}
```

Show details (SMTP response, Telegram bot info, etc.) — these are the things engineers actually need when something's wrong.

### D. "Verify & Save" combined action

```jsx
<button onClick={async () => {
  if (Object.keys(validateEmail()).length) return
  setSaving(true)
  try {
    await api.testChannelEphemeral('email', emailConfig)   // new daemon endpoint — test without saving
    await saveEmail()
    toast.success('Email channel verified and saved')
  } catch (err) {
    toast.error('Verification failed — credentials not saved', { description: err.message })
  } finally { setSaving(false) }
}}>Verify & Save</button>
```

This requires a new daemon endpoint `POST /notifications/channels/:type/test-ephemeral` that runs the test against ad-hoc config without persisting. Worth it.

### E. Password input

```jsx
<input type="password" autoComplete="off" value={emPass} onChange={...} />
```

One-character change.

### F. Promote settings tabs to a peer tab bar

Already recommended in the original UX rec doc (Section 4 of `FlowAgent-UX-Recommendations.md`). Re-state here for completeness — six tabs in one bar, with a vertical separator between content (Alerts / Briefs / Delivery) and setup (Channels / Rules / Quiet).

### G. Empty-state onboarding nudge

```jsx
{alerts.length === 0 && (
  <div className="py-16 flex flex-col items-center gap-3 text-center">
    <Bell size={28} className="text-white/15"/>
    <div className="text-body">No alerts yet</div>
    <div className="text-caption max-w-sm">
      FlowAgent surfaces workflow runs, risk events, and digests here.
      Want them delivered when the app is closed?
    </div>
    <Link to="/alerts?tab=channels" className="btn-secondary mt-2">
      Set up Telegram or email →
    </Link>
  </div>
)}
```

---

# 5. Voice Responses

## 5.1 What it is

ElevenLabs-backed TTS for assistant replies, plus mic transcription (MediaRecorder + Whisper) and optional wake-word in the desktop shell. Configured under Settings → Voice and in `/connections` (API key).

Phase 1 fixed:
- F1 — Mic/Hotkey "Active" badges now gated on `speechSupported`
- F2 — Voice responses toggle now disabled without an ElevenLabs key
- F16 — `isWakeWordSupported()` now returns false in browsers

## 5.2 What's still broken / missing

### F-VR-1 — No way to preview a voice before selecting (Critical-UX)

`VoiceSettingsPanel.jsx` shows the voice list (Rachel, Adam, Bella, Antoni, Elli) with a label + tiny description. There's no Play button. Users pick blindly. Every consumer TTS app (ElevenLabs's own, OpenAI's voice mode, Apple Personal Voice) offers a sample-play affordance.

### F-VR-2 — Key validation is silent (High)

When you paste an ElevenLabs key into the Connections card and click Save & Connect, the key is written to disk and `connected: true` is set based on the *presence* of a key — not whether it's valid. An invalid or revoked key will show "Connected" until the first TTS call fails silently.

Look at `ApiKeyCards.jsx` ElevenLabs card: same pattern as the Higgsfield card. No validation round-trip.

### F-VR-3 — No per-message mute (High)

Voice responses is a global toggle. If TTS is on and you're sitting in a coffee shop, every assistant message plays aloud. You can mute the system, but you can't selectively mute "just this one." Most users want both modes.

### F-VR-4 — No volume/speed live controls in the composer (Medium)

`VoiceSettingsPanel.jsx` has speed and conversational-mode settings but they're tucked into the voice config menu. While a message is streaming, there's no way to lower the volume or speed in-flight. Closer to standard TTS apps: a small floating "Now speaking…" pill with volume + speed + skip controls.

### F-VR-5 — STT mode (Whisper vs Web Speech) selection unclear (Medium)

`voiceConfig.js` exposes `sttMode` — but it's selected via the settings menu without explaining the trade-offs. Whisper is more accurate but adds a round-trip; Web Speech is instant but lower accuracy. Users have no information to choose.

### F-VR-6 — Wake-word "Available in desktop app" is now correct but lonely (Medium)

After Phase 1, the wake-word section now correctly tells browser users it's desktop-only. But there's no "Download desktop app" link to act on it.

### F-VR-7 — No history of what the assistant said aloud (Low)

Once a message plays and is gone, there's no replay. If TTS got cut off (volume turned down halfway through), you can't say "play that again."

## 5.3 Why it matters for a paying user

Voice is a flagship feature for an "AI cockpit" product, and the first interaction is "pick a voice." Picking blind is awkward; picking + finding the voice doesn't work because the key isn't validated is worse.

## 5.4 Recommended pattern

Borrow directly from ElevenLabs's own UI:

- Each voice in the picker has a Play button that streams a short sample.
- Saving an API key triggers a key-validation round-trip; success/failure shown immediately.
- Per-message controls: a small chip on each spoken message — `🔊 Playing… ▼` with Pause, Speed, Skip.
- A "what's speaking now" composer pill, dismissable.

## 5.5 Concrete implementation

### A. Voice preview button (High-ROI)

`src/components/chat/VoiceSettingsPanel.jsx`:

```jsx
function VoiceRow({ preset, active, onPick }) {
  const [previewing, setPreviewing] = useState(false)
  const abortRef = useRef(null)

  async function preview(e) {
    e.stopPropagation()
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setPreviewing(true)
    try {
      await playTtsForReply(
        "Hi, I'm your FlowAgent assistant.",
        { voiceId: preset.id, speed: 1, signal: ctrl.signal },
      )
    } catch { /* aborted or failed */ }
    finally { setPreviewing(false) }
  }

  return (
    <button onClick={onPick} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-white/[0.04] text-left">
      <Radio active={active}/>
      <div className="min-w-0 flex-1">
        <div className="text-body-strong">{preset.label}</div>
        <div className="text-caption">{preset.desc}</div>
      </div>
      <button
        onClick={preview}
        aria-label={`Preview ${preset.label}`}
        className="p-1.5 rounded-md hover:bg-white/[0.08]"
      >
        {previewing ? <Loader2 size={12} className="animate-spin"/> : <Play size={12}/>}
      </button>
    </button>
  )
}
```

`playTtsForReply` already exists in `src/lib/voice/player.js`. The only new thing is plumbing `signal` through.

### B. Key validation on save

Add a `validateKey` helper:

```js
// src/lib/voice/elevenLabsConfig.js
export async function validateElevenKey(key) {
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/user', {
      headers: { 'xi-api-key': key },
    })
    if (r.status === 401) return { valid: false, reason: 'Invalid API key' }
    if (!r.ok) return { valid: false, reason: `Validation failed (HTTP ${r.status})` }
    const data = await r.json()
    return { valid: true, plan: data.subscription?.tier ?? 'free' }
  } catch (e) {
    return { valid: false, reason: 'Network error — could not reach ElevenLabs' }
  }
}
```

Then in `ApiKeyCards.jsx` ElevenLabs save handler:

```js
async function save() {
  const k = key.trim()
  if (!k) return
  setSaveStatus({ pending: true })
  const result = await validateElevenKey(k)
  if (!result.valid) {
    setSaveStatus({ ok: false, message: result.reason })
    return
  }
  setElevenKey(k)
  await saveConnectionToServer('elevenlabs', { key: k })
  setSaveStatus({ ok: true, message: `Connected — ${result.plan} plan` })
  setTimeout(() => setSaveStatus(null), 2500)
}
```

Same pattern applies to Higgsfield (a HEAD against `/me` or whatever their auth-check endpoint is), Fal.ai, etc. — it's a generic upgrade.

### C. Per-message mute

In the chat message component (e.g. `ChatMessage.jsx`), for assistant messages:

```jsx
<button
  onClick={() => mutedMessages.has(msg.id) ? unmute(msg.id) : mute(msg.id)}
  className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-white/[0.08]"
  aria-label={mutedMessages.has(msg.id) ? 'Unmute this message' : 'Mute this message'}
  title={mutedMessages.has(msg.id) ? 'Unmute' : 'Mute this message'}
>
  {mutedMessages.has(msg.id) ? <VolumeX size={12}/> : <Volume2 size={12}/>}
</button>
```

State lives in a `Set` in component state (or `useStore`). The TTS dispatcher in `player.js` checks before playing:

```js
export async function playTtsForReply(text, opts = {}) {
  if (opts.messageId && mutedMessages.has(opts.messageId)) return
  // …
}
```

### D. "Now speaking" composer pill

```jsx
{isSpeaking && (
  <div className="fixed bottom-20 right-4 flex items-center gap-3 px-3 py-2 rounded-full bg-black/70 backdrop-blur">
    <Volume2 size={12} className="text-emerald-300"/>
    <span className="text-caption text-white/85">Speaking…</span>
    <button onClick={pauseTts} aria-label="Pause"><Pause size={12}/></button>
    <button onClick={skipTts} aria-label="Skip">⏭</button>
    <input type="range" min={0.7} max={1.4} step={0.1} value={speed} onChange={(e) => setSpeed(+e.target.value)} className="w-16"/>
  </div>
)}
```

### E. STT mode helper copy

```jsx
<div className="text-caption mt-1 text-white/55">
  {sttMode === 'whisper'
    ? 'Whisper — higher accuracy, ~1s delay (requires daemon)'
    : 'Browser — instant, lower accuracy on accents and technical terms'}
</div>
```

### F. Wake-word desktop-app link

```jsx
{!cap.available && (
  <div className="mt-2">
    <p className="text-caption">{cap.detail}</p>
    <a href="https://flowagent.app/download" className="text-caption text-emerald-300 underline">
      Download the desktop app →
    </a>
  </div>
)}
```

### G. "Replay last" (Stretch)

Keep the last 5 played audio blobs in a ring buffer (in memory or IndexedDB). A small "↻ Replay last response" button appears in the composer chrome when the buffer is non-empty.

---

# 6. Cross-Surface — One Thing to Add Now

All five surfaces would benefit from a single utility I'd recommend adding first:

**`src/lib/credentials/validateOnSave.js`** — a generic key-validation registry:

```js
const VALIDATORS = {
  elevenlabs: validateElevenKey,
  higgsfield: validateHiggsfieldKey,
  falai:      validateFalKey,
  // virustotal, buffer, etc.
}

export async function validateAndSave(provider, creds) {
  const v = VALIDATORS[provider]
  if (v) {
    const result = await v(creds)
    if (!result.valid) throw new Error(result.reason)
  }
  await saveConnectionToServer(provider, creds)
  return { valid: true, ...result }
}
```

Every `Card`'s save handler routes through this. Every provider becomes verified-on-save. No more "saved" state without working credentials.

---

# 7. Recommended Sequencing (3 sessions)

| Session | Focus | Surfaces touched | Approx effort |
|---|---|---|---|
| **1 — Stop user-visible breakage** | Generate-button gating; native `alert()` removal; Operator route fix; voice preview button | Flow Create, Notification Settings, Operator, Voice | 1 focused day |
| **2 — Trust & persistence** | Daemon-side venture-flow storage; reload-survival for Flow Create; key validation on save | Venture Flow, Flow Create, all key cards | 1–2 days |
| **3 — Polish & power-user** | Operator sub-nav + history; per-message TTS mute; preferences tab promotion; export-to-document for Venture Flow | Operator, Voice, Notifications, Venture Flow | 1 day |

Each session is independently shippable. None of them precludes the structural work flagged in the original audit (workflow editor + daemon scheduler).

---

## Appendix — Files Touched

**Flow Create:** `src/views/FlowCreate.jsx`, `daemon/src/media/mediaService.ts`, `src/lib/mediaApi.js`

**Operator:** `src/views/OperatorWorkspace.jsx`, `src/views/TerminalControlView.jsx`, `src/views/OperatorSettings.jsx`, new `src/components/operator/OperatorShell.jsx`, `src/App.jsx` (catch-all route)

**Venture Flow:** `src/views/VentureFlow.jsx`, `src/views/VentureFlowDetail.jsx`, `src/venture-flow/ventureFlowStorage.js`, `src/venture-flow/ventureFlowRunner.js`, new daemon module `daemon/src/venture-flow/`

**Notification Settings:** `src/views/Alerts.jsx`, `src/notifications/notificationsApi.js`

**Voice Responses:** `src/components/chat/VoiceSettingsPanel.jsx`, `src/lib/voice/elevenLabsConfig.js`, `src/lib/voice/player.js`, `src/components/settings/ApiKeyCards.jsx`, new `src/lib/credentials/validateOnSave.js`

---

## 6. Daemon Adapter Roadmap — Where Real User Value Lives

The daemon today registers **five adapters** in `daemon/src/adapters/`:

| Adapter | File | Tools exposed | Status |
|---|---|---|---|
| File | `fileAdapter.ts` | `file.read/list/exists/write/edit/delete` | ✅ Working |
| Shell | `shellAdapter.ts` | `system.exec` (allowlist), `system.exec_inline` (stub) | ⚠️ Half-shipped |
| Browser | `browserAdapter.ts` | `browser.open/navigate/screenshot/extract/evaluate/click/fill/close` | ✅ Working |
| Git | `gitAdapter.ts` | `git.status/log/diff/add/commit` | ✅ Working |
| Node sandbox | `nodeSandboxAdapter.ts` (54 lines) | `code.run_js` only | ⚠️ Not actually sandboxed |

These adapters are what the **agent loop** (Runtime A — Operator pane, `src/flow-ai/services/agentLoopService.ts`) can invoke. The MCP **providers** under `src/mcp/providers/` are a separate layer that sits on top — and most of them are not wired to anything real.

### 6.1 The Google Integration Lie — F-GI-1 (CRITICAL)

**Evidence:** All four Google providers (`googleDriveProvider.ts`, `gmailProvider.ts`, `googleDocsProvider.ts`, `googleCalendarProvider.ts`) advertise tool catalogs that the agent system prompt presents as available, but every `executeTool` body returns the same hardcoded string:

```ts
// src/mcp/providers/googleDriveProvider.ts:54-66
async executeTool({ integration, tool }) {
  if (integration.status !== 'connected') {
    return { success: false, error: `Google Drive is not connected. Open Connections → Google Drive to set it up.` }
  }
  // OAuth execution not yet wired — Phase 3
  return {
    success: false,
    error: `Google Drive tool "${tool.displayName}" requires OAuth — coming in Phase 3.`,
  }
}
```

Identical pattern in `gmailProvider.ts:53-63`, `googleDocsProvider.ts`, `googleCalendarProvider.ts`. **Every call dead-ends.** The catalog advertises 12+ tools (`list_files`, `upload_file`, `send_email`, `draft_email`, `search_threads`, `create_folder`, etc.) that the agent will happily emit `<tool_call>` blocks for — and every one returns the same Phase-3 error.

This means the agent system prompt (`agentSystemPrompt.ts:42`) is misleading: it lists "CONNECTED INTEGRATIONS: Google Drive, Gmail, …" when those integrations cannot actually do anything. Worse, when a user explicitly asks "save this brief to my Google Drive," the agent picks `gdrive_upload_file`, calls it, and surfaces the Phase-3 error string — which to the user reads as "FlowAgent is broken," not "this feature isn't built yet."

**Severity:** Critical. Capability dishonesty at the integration layer is more damaging than missing features — it makes the agent look stupid and untrustworthy.

**Fix options (in increasing scope):**
1. **Hide the broken providers from the catalog** until OAuth ships. Add a `enabled: false` flag to each stub provider and skip them in `mcpToolRegistry.PROVIDERS`. Two-line patch per provider. (Same approach as the wake-word capability gate — be honest with the user.)
2. **Replace one Google capability with a working alternative** (see §6.2).
3. **Ship the real OAuth** for Drive only (highest user value per the user's ask). ~1-2 days with Google's `oauth2-googleapis` library + token storage in the existing credentialsReader pattern.

### 6.2 Adapter Priority Ranked by User Value

Based on this session's audit findings and the user's stated priorities (Sayvings/fintech build, presentation-style deliverables, document upload to Google Drive), here is the recommended adapter sequence:

#### Priority 1 — `documentAdapter.ts` (UNCHANGED FROM TURN-BEFORE-LAST)

Generate real deliverable files — PDF, PPTX, DOCX — server-side via `pdf-lib`, `pptxgenjs`, `docx`. Closes the gap where Flow AI can outline a presentation but cannot produce one.

- `document.create_pdf` `{title, sections[], coverImageUrl?}` → returns file id
- `document.create_pptx` `{slides[]}` with title/body/image
- `document.create_docx` `{title, sections[]}`
- `document.html_to_pdf` `{html, css?}` for designer-quality PDFs (uses existing Playwright transitive dep)

Estimated effort: 1-2 days. All three libraries MIT, mature, stream to Buffer.

#### Priority 2 — `googleDriveOAuthAdapter.ts` (PROMOTED — replaces previous #2)

**Direct response to the user's ask:** "I would like to get FlowAgent to upload docs to my Google Drive."

Don't keep iterating on the empty Google provider stubs. Build a real OAuth-backed adapter at the daemon layer, then have the existing `gdrive_*` provider methods delegate into it. Two-layer reason:

1. The daemon already has credential storage (`credentialsReader.ts` — handles Higgsfield/Fal.ai keys today). Extending it for OAuth refresh tokens is the natural fit and keeps secrets off the renderer process.
2. Putting Drive in the adapter layer (not just the provider layer) means the agent loop sees it as a first-class tool, the same way it sees `file.write` — no more dependency on the half-stubbed MCP provider chain.

Tool surface:
- `gdrive.upload` `{name, mimeType, content (utf8 or base64), folderId?}` → returns Drive file id + webViewLink
- `gdrive.list` `{folderId?, query?, limit?}`
- `gdrive.create_folder` `{name, parentId?}`
- `gdrive.download` `{fileId}` → returns content + mimeType
- `gdrive.share` `{fileId, email, role: 'reader'|'commenter'|'writer'}` (publish-risk, approval required)

Implementation outline:
1. **OAuth client setup** — Google Cloud Console project, OAuth consent screen (External, test users for now), redirect URI `http://localhost:<daemon-port>/oauth/google/callback`. Scopes: `drive.file` (only files created/opened by FlowAgent — minimal) initially, escalate to `drive` if users need full library access.
2. **Token storage** — extend `credentialsReader.ts` schema to hold `{accessToken, refreshToken, expiresAt}` keyed by integration id. Encrypted at rest using the same pattern as Higgsfield secrets.
3. **Refresh middleware** — wrapper around `googleapis` SDK that intercepts 401s, refreshes using the stored refresh token, retries the call once. Same pattern as the F11 token cache invalidation that landed in `e1ef627`.
4. **Connect flow** — the Connections page button opens the OAuth URL in a system browser, the daemon catches the callback, stores tokens, and updates `localMCPStorage.updateIntegration(id, { status: 'connected' })`.
5. **Provider delegation** — `googleDriveProvider.executeTool` becomes a thin shim that calls the adapter via the daemon. The empty Phase-3 error block disappears.

**Pairs perfectly with Priority 1:** Once both ship, the agent can chain `document.create_pdf` → `gdrive.upload` in one trace. Prompt: *"Write a one-pager on Sayvings positioning, save it as a PDF to my 'Sayvings/Strategy' Drive folder."* The trace becomes 3 steps, fully autonomous.

Estimated effort: 1-2 days (mostly OAuth plumbing — actual Drive API calls are trivial via `googleapis`).

#### Priority 3 — `mediaAdapter.ts` (UNCHANGED)

Promote Higgsfield/Fal.ai out of `Chat.jsx` and into a proper MCP provider + daemon adapter pair so the Operator agent loop can also use them. Closes the capability gap where Runtime A doesn't know `generate_image` exists.

Tool surface:
- `media.generate_image` `{prompt, width?, height?, model?}`
- `media.generate_video` `{prompt, mode: 't2v'|'i2v', sourceImageUrl?}`
- `media.upscale` / `media.remove_bg` (optional, via Replicate)

Estimated effort: half a day — mostly relocating existing handlers from `Chat.jsx:1387-1434`.

#### Priority 4 — `httpAdapter.ts` (NEW POSITION — was #2)

Generic authenticated HTTP client with domain allowlist and named-credential injection. High leverage for Sayvings (Plaid sandbox, Stripe API, webhooks) but lower priority than fixing the Google story the user just flagged.

Tool surface:
- `http.get` `{url, headers?, credentialName?}`
- `http.post` `{url, headers?, body, credentialName?}`
- `http.put`, `http.delete`
- Credential injection: agent says `credentialName: "plaid_sandbox"`, adapter looks up via `credentialsReader.getNamedCredential('plaid_sandbox')` and adds the `Authorization` header. Agent never sees the secret.

Estimated effort: half a day.

#### Priority 5 — `emailAdapter.ts` (PROMOTED FROM #5 BUT STILL DEPRIORITIZED — see note)

User specifically asked about this as a fallback because Gmail provider is broken. Two routes:

**Route A — SMTP fallback (~half a day):**
- `email.send` `{to, subject, body, attachments?}` using `nodemailer` against user-configured SMTP credentials (Sendgrid, Resend, plain Gmail SMTP with app password, etc.).
- Pros: ships today, no OAuth complexity, works as a stopgap.
- Cons: a second credential surface for users, doesn't appear in Gmail's "Sent" folder, no draft support, can't search threads.

**Route B — Real Gmail OAuth (~1 day, after Drive lands):**
- Reuses the OAuth machinery built for Drive (same Google project, just add `gmail.send` + `gmail.compose` scopes).
- `email.send`, `email.draft`, `email.search_threads` actually working.
- Drafts land in the user's Gmail web UI, sends appear in Sent.

**Recommendation:** Skip Route A. Once Drive OAuth (Priority 2) is in, Gmail OAuth is mostly free — same Google client, same token storage, just additional scopes. Building SMTP as an interim solution adds a credential surface you'll have to maintain forever, and the user's mental model is "send from my Gmail" not "send via some other SMTP." If Drive OAuth slips for any reason, fall back to Route A — but keep this as the contingency, not the primary path.

#### Priority 6 — `databaseAdapter.ts` (UNCHANGED FROM TURN-BEFORE-LAST)

SQLite via `better-sqlite3`. Fixes Venture Flow persistence (F-VF-1, F-VF-2), gives the agent durable cross-session memory. Lower priority now because the user's immediate ask is about delivering documents externally, not internal persistence.

#### Skip — `nodeSandboxAdapter.ts` (CONSIDER REMOVING)

Currently exposed as `code.run_js`. It's a `spawn(node, ['-e', code])` with full FS/network access — not a real sandbox despite the name. No chat surface generates Node code to run. Either:

- **Remove it entirely** — nothing user-facing depends on it.
- **Replace with a real sandbox** (Deno subprocess with `--no-net --no-write`, or `isolated-vm`) if a future workflow needs untrusted code execution.

Either path is better than the current "looks safe, isn't" state.

### 6.3 Adapter Sequencing Plan

| Order | Adapter | User-visible result | Effort | Cumulative |
|---|---|---|---|---|
| 1 | `documentAdapter.ts` | Agent can produce PDF/PPTX/DOCX | 1-2 days | 1-2 days |
| 2 | `googleDriveOAuthAdapter.ts` | "Save to my Drive" actually works | 1-2 days | 2-4 days |
| 3 | `mediaAdapter.ts` (promote) | Operator agent loop sees image/video tools | 0.5 day | 3-4.5 days |
| 4 | `httpAdapter.ts` | Agent can hit Plaid/Stripe/any REST API | 0.5 day | 3.5-5 days |
| 5 | Gmail OAuth extension (uses #2 plumbing) | "Email this brief to my CFO" works | 1 day | 4.5-6 days |
| 6 | `databaseAdapter.ts` | Venture Flow persistence + cross-session memory | 1 day | 5.5-7 days |

Roughly one work week to go from "Flow AI is a clever chat tool" to "Flow AI is an agent that produces deliverables and ships them through the user's own Google account."

**Critical path dependency:** Priority 2 unlocks Priority 5 essentially for free (same OAuth scaffolding). That's why Drive OAuth, not SMTP, is the right next big investment after the document adapter.

### 6.4 Honest Capability Surface — F-GI-1 Quick Fix Patch

Until the adapters above land, the agent should stop advertising broken Google tools. Recommended minimal patch:

```ts
// src/mcp/services/mcpToolRegistry.ts — add a feature flag check
const STUB_PROVIDERS = new Set(['google-docs', 'google-drive', 'gmail', 'google-calendar'])

export function getProvider(type: IntegrationType): MCPIntegrationProvider | undefined {
  // Hide providers whose executeTool only returns Phase-3 errors —
  // the agent's tool catalog should reflect actual capability.
  if (STUB_PROVIDERS.has(type) && !import.meta.env.VITE_GOOGLE_OAUTH_READY) {
    return undefined
  }
  return PROVIDERS[type]
}
```

This collapses the catalog from "12 broken Google tools" to "0 Google tools shown" — the same honesty pattern Phase 1 applied to the wake-word UI. Ship the OAuth adapter, set the flag to true, and the tools light up automatically.


---

## 7. Auto-Fix With Approval Gate — Closing the Loop on the Error Log

### 7.1 What exists today (the good news)

FlowAgent already has every piece needed for the experience the user wants. They are just not connected to each other yet. Here's the current state of the four pieces:

**(A) Error capture** — `src/diagnostics/errorStore.js`
- Intercepts `console.error`, `window.onerror`, `unhandledrejection` (lines 246-301).
- Stores up to 300 errors in sessionStorage with dedup, count, route, and stack.
- Exposes `onErrorsChange(cb)` for live subscription, `getFixGuidance(err)` which classifies by 14 known patterns (Null reference, Network, Auth, React render loop, Flow.AI failures, etc.) and returns `{category, severity, suggestion}`.

**(B) Triage + repair plan** — `src/diagnostics/errorFixer.js`
- `triageError(err)` returns a typed `FixPlan`: `{kind: 'service'|'code'|'none', ...}` with deterministic routing — Lazy load → `reload-app`, Flow.AI failures → `switch-model`, Connection health → `focus-integration`, null/undefined/TypeError → `code` fix via Desktop Commander.
- `runCodeFix(err)` does the heavy lift: reads the file via DC, sends a structured JSON prompt to Ollama, returns `{explanation, original, replacement, confidence}`.
- `validateDiff()` enforces structural safety (substring match, non-empty, bracket balance) before any write.
- `applyFix()` writes via DC `edit_block` and appends to a fix log.

**(C) Approval gate** — `src/components/ui/ApprovalDialog.jsx` + `src/mcp/services/approvalBridge.js`
- Global modal mounted in `App.jsx:305`. Singleton handler registered via `setApprovalHandler` so any non-React caller (including `mcpExecutionService`) can prompt for approval.
- Already fires for every write/publish-risk MCP tool today. The dialog shows tool name, input summary, and Approve/Deny buttons.

**(D) Fix surface** — `src/views/sitemap/ErrorFixPanel.jsx`
- 9-state panel (triaging, service-repair, service-assist, code-loading, code-ready, code-reasoning-only, cannot-inspect-file, needs-more-context, applied) that walks the user through the proposed fix.
- Today this only appears when the user clicks the "Fix with AI" button on the Sitemap page.

### What's missing

The four pieces are choreographed only **on demand** — the user must navigate to `/sitemap`, find the error in the log, click "Fix with AI", and walk through the panel. There is no proactive notification, no auto-triage on capture, and no way for the user to say "for high-confidence fixes, just go." The user's ask is to flip this from manual to assistive.

### 7.2 F-EH-1 (HIGH) — Auto-detect, notify, plan, gate

**Behavior the user is asking for:**

> When Flow AI catches an error, it should notify me with the error, error type, and repair plan — and use the existing permission gate so I can approve the auto-fix.

**Design — the minimum honest version:**

Add a single module — `src/diagnostics/autoFixWatcher.js` — that subscribes to `errorStore.onErrorsChange`, runs `triageError` on each new error, and dispatches a notification with the plan summary. The notification has an inline Approve / Review / Dismiss action. Approve calls `runCodeFix → validateDiff → requestApproval (existing ApprovalDialog with the diff) → applyFix → markFixed`. Review opens the existing `ErrorFixPanel`. Dismiss calls `markRejected`.

Pseudocode:

```js
// src/diagnostics/autoFixWatcher.js
import { onErrorsChange } from './errorStore.js'
import { triageError } from './errorFixer.js'
import { getApprovalHandler } from '../mcp/services/approvalBridge.js'

let lastSeenId = null
let userPolicy = { mode: 'notify' }  // 'notify' | 'auto-high' | 'off'

export function initAutoFixWatcher() {
  onErrorsChange(async (errors) => {
    const newest = errors[errors.length - 1]
    if (!newest || newest.id === lastSeenId) return
    if (newest.fixStatus !== 'none') return     // already triaged or fixed
    lastSeenId = newest.id

    const plan = triageError(newest)
    if (plan.kind === 'none') return            // nothing to propose — skip

    // Dispatch the in-app notification with the plan summary.
    window.dispatchEvent(new CustomEvent('fm-autofix-proposal', {
      detail: {
        errorId:      newest.id,
        errorType:    newest.type,           // 'console.error' | 'uncaught' | …
        category:     getFixGuidance(newest).category,
        severity:     getFixGuidance(newest).severity,
        message:      newest.message.slice(0, 200),
        plan,                                 // the FixPlan from triageError
        route:        newest.routePath,
      },
    }))

    // Optional auto-approve for high-confidence service repairs (e.g. switch-model)
    // when the user has opted in. Code fixes always require review.
    if (userPolicy.mode === 'auto-high' && plan.kind === 'service' && plan.action.mode === 'repair') {
      // Still routes through the existing approval gate — never silent.
      await executeServiceRepair(plan)
    }
  })
}
```

The notification toast component (new: `src/components/diagnostics/AutoFixToast.jsx`) listens for `fm-autofix-proposal` and renders:

```
┌─────────────────────────────────────────────┐
│ ⚠️  Flow.AI caught an error                  │
│                                              │
│  Type:     uncaught                          │
│  Category: Null reference (high severity)    │
│  Where:    /flow-create — line 699           │
│  Message:  Cannot read properties of null    │
│            (reading 'sourceImage')           │
│                                              │
│  Repair plan:                                │
│   Code fix — add null guard before access    │
│   File: src/views/FlowCreate.jsx (line 699)  │
│   Confidence will be shown after diff        │
│                                              │
│  [ Review ]  [ Auto-fix ]  [ Dismiss ]       │
└─────────────────────────────────────────────┘
```

`[ Auto-fix ]` runs `runCodeFix → validateDiff`, then opens the **existing** ApprovalDialog with `riskLevel: 'write'`, toolName: `error.autofix`, and `inputSummary` formatted as the diff. The user sees the actual code change before any write happens. Approve → `applyFix` → `markFixed` → success toast. Deny → `markRejected` → toast disappears.

`[ Review ]` opens the existing `ErrorFixPanel` in its 9-state form for full inspection — same as today's manual flow.

`[ Dismiss ]` calls `markRejected` and the toast goes away.

**User policy lives in Settings** — three radio options:
- **Off** — error log captures errors silently as today, no toast.
- **Notify me** *(recommended default)* — toast appears with plan, user clicks through approval gate every time. This is the experience the user asked for.
- **Auto-fix high-confidence service repairs** — `kind: 'service'` `mode: 'repair'` plans (`switch-model`, `reload-app`) auto-execute after still going through the approval dialog. Code fixes never auto-execute regardless of confidence — there is no honest way to make blind code edits safe.

### 7.3 Wiring sequence (4-5 hours of work)

1. **Create `src/diagnostics/autoFixWatcher.js`** with the subscription + triage + event dispatch logic above. ~80 lines.
2. **Create `src/components/diagnostics/AutoFixToast.jsx`** — listens for `fm-autofix-proposal`, renders the toast card. Reuse the existing toast styles from `src/components/ui/Toast.jsx` if one exists, otherwise borrow the panel chrome from `ErrorFixPanel.jsx`. ~120 lines.
3. **Mount the toast and watcher in `App.jsx`** — call `initAutoFixWatcher()` once at startup, render `<AutoFixToast />` at the root so it overlays any page.
4. **Extend the approval dialog payload** to support diff rendering. The current ApprovalDialog shows `pending.inputSummary` as a `<pre>` block (line 54). For autofix, populate it with a unified diff string. If you want syntax-highlighted diff, add an optional `pending.diffView` prop that renders `<DiffView />` (already exists at `src/views/sitemap/DiffView.jsx`) instead of plain text.
5. **Add the policy setting** — three-way radio in `src/views/SettingsAdvanced.jsx` (or wherever you keep diagnostics settings). Persists to localStorage `fm_autofix_policy`. Watcher reads on every event.

That's it. Every other piece — capture, triage, fix generation, diff validation, approval gate, fix log — already exists and is exercised in production.

### 7.4 What this gives the user

- **Proactive surfacing.** Errors stop hiding inside `/sitemap`. The moment something throws, the user sees "Flow.AI caught this, here's why, here's the plan."
- **Trustable autonomy.** Every fix routes through the same ApprovalDialog the rest of the agent uses. The user sees the exact diff, the file path, and the explanation before any byte is written. No silent file edits ever.
- **Closed loop.** `errorStore.markFixed` already exists — once a fix lands, the row stays in the log with a green "Fixed" badge so the user can see at a glance which errors got resolved. No more lost incidents.
- **One escape hatch.** Dismiss + Review options preserve the existing manual flow for users who don't want the toast.

### 7.5 Honest caveats

- **Code fixes are still LLM-generated.** `runCodeFix` calls Ollama with the user's local model. If they're on a 3B model, the fix quality will be poor and `validateDiff` will reject most of them with `not-found` or `syntax-imbalance`. The toast should surface this honestly: *"Tried a code fix but the proposed patch was malformed — opening for review."* — never *"Fix failed."*
- **Desktop Commander dependency.** `runCodeFix` and `applyFix` both depend on DC being connected (for file read + edit_block). If DC is offline, the toast should degrade gracefully — show the diagnosis and guidance, but disable the Auto-fix button with hover text *"Desktop Commander not connected"*.
- **Stack-line is a hint, not authority.** Line numbers from parsed stacks are scroll hints only — the model uses the full file content + the message to find the real fix site. Don't promise the user a precise line; promise them the file.
- **Error storm protection.** If the same error fires 50 times in 10 seconds, dedup already handles it in errorStore. But the watcher should also rate-limit notifications (max 1 toast per 30s) so a render loop doesn't carpet-bomb the UI.

### 7.6 Out of scope for v1 (track for later)

- Background auto-triage of historical errors when the user opens FlowAgent. v1 only watches new errors after launch.
- Cross-session fix log analytics ("you've approved 12 null-reference fixes, want to enable auto-fix for that category?").
- Backend-side persistent fix-history database — sessionStorage is fine for v1.
- LLM model selection per category (use bigger model for code, faster model for service repair). v1 uses whatever's in `OLLAMA_CONFIG.model`.


---

## 9. My Documents Off-Brand + Universal "How It Works" Pattern

Two related problems came up in this pass: **(a)** My Documents looks like a different app than the rest of FlowAgent, and **(b)** Venture Flow (and several other surfaces) drop the user in cold with no explanation of what the page does, why it exists, or how it works. Both are trust killers — and both are fixable with a single shared component plus a styling pass.

### 9.1 My Documents — Off-Brand Inventory (F-MD-1)

**File:** `src/views/Documents.jsx` (698 lines)

The page is functional but visually inconsistent with the rest of FlowAgent. Concrete violations grounded in the file:

| Issue | Lines | What's wrong |
|---|---|---|
| **Raw emoji icons in menus** | 324, 326, 332 | `<span className="text-white/40">📂</span>` and `📁` inside the "Move to…" dropdown. Every other surface in the app uses `lucide-react` icons (`FolderInput`, `Folder`, etc.). Emoji render differently across OS/browser and break the monochrome icon language. |
| **Inline gradient + backdropFilter hardcoded** | 310-314 | `background: 'linear-gradient(160deg,rgba(15,17,28,0.97) 0%,rgba(8,10,18,0.99) 100%)'` with manual `backdropFilter: 'blur(32px)'`. The rest of the app uses `.glass-panel` for this; this dropdown invents its own. |
| **Light-mode color leak** | 473 | `<span className="font-medium text-gray-700">` in the folder breadcrumb. Every other label uses `text-white/`*X* or `var(--color-text-*)`. On the dark glass surface this renders nearly invisible. |
| **Mixed button density** | 354-407 | Five action buttons in the header (`Format All`, `New Folder`, `Select`, `Upload file(s)`, `New from text`) crammed at `text-sm`. Two are `btn-primary`, three are `btn` — no visual hierarchy explains which is the primary task. |
| **Folder cards vs document cards diverge** | uses `<FolderCard>` (separate component) and inline doc rows | The two card types share the same surface but have different paddings, hover states, and metadata layouts. Compare against `VentureFlow.jsx` line 69-149 where `VentureCard` is a single consistent shape. |
| **Status banner color mixing** | 414-419 | Uses `border-emerald-500/30 bg-emerald-500/5 text-emerald-200/90` — direct Tailwind color utilities rather than the semantic `--color-success-*` tokens used by `ApprovalDialog` and `SystemPanel`. |
| **Filter bar takes a whole row but isn't sticky** | 432-462 | Power users with 100+ docs scroll past it and lose the search box. Compare with `Sitemap.jsx` where the tab bar stays in view. |
| **Empty state for the whole page is missing** | 479+ | The "no documents" copy is buried inside a conditional that also handles empty-folder. No telescope-style hero ("Drop a file or paste text — FlowAgent will remember it") like Venture Flow has at line 342-355. |

**Fix — one PR (~3 hours):**

1. Replace `📂`/`📁` emoji at lines 324, 326, 332 with `<Inbox size={13} />` and `<Folder size={13} />` from lucide-react (already imported).
2. Delete the inline `style={{ background: 'linear-gradient(...)', border: ..., backdropFilter: ... }}` at lines 310-314 and replace with `className="glass-panel"` plus `className="absolute right-0 top-full mt-1 z-50 w-52 rounded-xl overflow-hidden shadow-xl"`.
3. Change line 473 `text-gray-700` → `text-white/80`.
4. Reduce header to **two** buttons by collapsing `Upload file(s)` + `New from text` into a single `<DropdownButton>` titled "Add documents" with two menu items. Demote `Format All` and `Select` into an overflow `⋯` menu (use `MoreHorizontal` icon).
5. Promote the page-level empty state into its own block above the filter bar:
   ```jsx
   {allDocs.length === 0 && allFolders.length === 0 && (
     <EmptyState
       icon={FileText}
       title="No documents yet"
       body="Drop a file, paste an article, or save a chat — FlowAgent will index it for retrieval."
       primaryAction={{ label: 'Add documents', onClick: () => bulkInputRef.current?.click() }}
     />
   )}
   ```
6. Replace the bulk-status banner Tailwind colors with `var(--color-success-*)` / `var(--color-warning-*)` tokens so dark-theme tuning lives in one place.

This single PR brings the page back into the FlowAgent design language without restructuring the data model.

---

### 9.2 Universal "How It Works" Pattern (F-HIW-1) — Highest-leverage UX fix

**Problem:** Venture Flow drops the user in front of two text boxes labeled "Problem Title" and "Problem Statement" with one sentence of context ("Describe a problem or opportunity. Flow AI returns a full venture analysis, product concept, and idea score." — `VentureFlow.jsx:226-228`). A first-time user has no idea:

- Who is this for? (Founders? PMs? Curious users?)
- What does the AI actually do — does it search the web? Run cost models? Hallucinate competitors?
- What's an "Idea Score"? How is it calculated?
- How long will it take?
- Can I trust the output for real decisions, or is it directional?
- What's the methodology — is there a framework behind it (Christensen jobs-to-be-done? Lean Canvas? Y Combinator's "Make something people want"?)

This is the same problem on **at least 7 surfaces** that I audited:

| Page | What's missing |
|---|---|
| **Venture Flow** (`src/views/VentureFlow.jsx`) | What "Venture Flow" does, what wedges mean, how Idea Score is computed |
| **Flow Trade** (`src/views/FlowTrade.jsx`) | What signals mean, what risk management is, what to look out for |
| **Flow Create** (`src/views/FlowCreate.jsx`) | Which providers run, why a render is slow, what an aspect ratio costs |
| **Operator** (Agent Chat) | What the 15-step loop is, when to interrupt, why some actions require approval |
| **Sitemap** | What the dataflow arrows mean, where errors live in the architecture |
| **System Panel** | What "subsystem" means, what latency thresholds matter |
| **Connections** | What an "API Key" buys you vs what an "OAuth-connected" integration buys you |

**Recommendation:** Build **one** reusable component, drop it on every page once, ship it as a single PR.

#### Component: `<HowItWorks />`

**Path:** `src/components/ui/HowItWorks.jsx` (new, ~120 lines)

**API:**
```jsx
<HowItWorks
  title="Venture Flow"
  oneLiner="Submit a market problem — get a 7-step venture analysis ending in a scored product concept."
  steps={[
    { icon: PenLine,   title: 'You submit',  body: 'A problem title + 1-2 paragraphs of context.' },
    { icon: Search,    title: 'AI researches', body: 'FlowAgent classifies the problem into a wedge, then runs a deep-research sweep on existing solutions.' },
    { icon: Sparkles,  title: 'AI synthesizes', body: 'It drafts a product concept, target customer, business model, GTM, and a 0-100 Idea Score.' },
    { icon: FileText,  title: 'You review', body: 'Open the card to read the full report. Export to Markdown or push to My Documents.' },
  ]}
  methodology={{
    framework: 'Jobs-to-be-Done × Lean Canvas',
    scoreFormula: 'Idea Score weights problem severity (30%), TAM fit (25%), execution feasibility (25%), and moat potential (20%).',
    runtime: '~45–90 seconds per run',
    sources: 'Web search via the configured search provider + your saved documents in My Documents.',
  }}
  caveats={[
    'Output is directional, not investment-grade. Validate with real customer interviews before building.',
    'Web sources can be wrong or outdated — always click through citations.',
    'Idea Score is a heuristic, not a prediction. Use it to rank, not to decide.',
  ]}
/>
```

**Display modes (two options, pick one based on user feedback):**

1. **Inline collapsible "How it works" panel** at the top of the page — collapsed by default after the first visit (`localStorage.flowagent.hiw.<pageKey>.dismissed === '1'`), shown expanded the first time. Includes a `?` icon to re-open later.
2. **Header info button + modal** — an `<Info size={14}>` icon next to the page title. Clicking opens a centered modal with the same content. Less visual noise; relies on user curiosity.

I recommend **option 1 (inline collapsible)** for first-time visibility — most users won't click an info icon. The dismissal flag means returning users don't see the explanation again.

**Visual spec:**
- `glass-panel` surface, 5-step horizontal stepper on desktop (`md:flex-row`), vertical on mobile
- Each step: lucide icon + 12px title + 11px body
- Methodology section: 2-column grid of "label / value" rows, monospace font for the score formula
- Caveats: yellow `var(--color-warning-*)` accent strip on the left, bullet list

**Where to drop it (page-by-page first-pass content):**

#### Venture Flow (priority: HIGHEST — user named it)
- One-liner: "Submit a market problem — Flow AI returns a 7-section venture analysis with a 0-100 Idea Score."
- Steps: Submit → Classify wedge → Research market → Score & synthesize → Review
- Methodology: Jobs-to-be-Done + Lean Canvas; Idea Score = severity × TAM × feasibility × moat; runs against the wedge taxonomy in `WEDGE_LABELS` (`VentureFlow.jsx:17-28`)
- Caveats: directional output; verify with real customers; check citations before acting

#### Flow Trade
- One-liner: "Stock signals, watchlists, and a daily risk report — built for learning, not for execution."
- Steps: Watchlist → Signals → Risk → Decide
- Methodology: signal logic (link to `useFlowTradeSSE.js` source), risk thresholds (link to `RiskDashboard.jsx`)
- Caveats: **Loud warning** — "Not financial advice. FlowAgent does not execute trades. Always validate with your broker and a licensed advisor before risking capital."

#### Flow Create
- One-liner: "Generate images and video clips from a prompt — routed to Higgsfield, Fal.ai, or your chosen provider."
- Steps: Pick provider → Write prompt → Render → Save to My Documents
- Methodology: which provider does what, ratio costs, typical render time
- Caveats: outputs can be off-prompt; renders cost credits; check your API key balance

#### Operator (Agent Chat)
- One-liner: "Flow AI plans, runs steps, and asks before touching files or the web."
- Steps: Goal → Plan → Step loop (max 15) → Approval gates → Result
- Methodology: link to `agentLoopService.ts` action types; explain JSON action schema
- Caveats: 15-step ceiling; some actions require approval; the agent does not remember across sessions unless saved to My Documents

#### Sitemap (after merging with DataFlow per §8)
- One-liner: "A live map of every route, data path, and recent error in FlowAgent."
- Steps: Pick a node → See dependents → Inspect errors → Auto-fix with approval
- Methodology: how the graph is built (route table + import graph), how errors are captured (`errorStore.js`)
- Caveats: auto-fix is experimental — always review the diff before approving

#### System Panel
- One-liner: "Real-time health of every FlowAgent subsystem — daemon, providers, models, storage."
- Steps: Subsystem cards → Latency graphs → Drill down on red
- Methodology: how each subsystem reports health (heartbeat interval, threshold definitions)
- Caveats: latency spikes can be transient; check the 5-min window before alarming

#### Connections
- One-liner: "Hook FlowAgent into the services you already use — API keys for fast setup, OAuth for full read/write."
- Steps: Pick a service → Authenticate → Test → Use anywhere
- Methodology: explain the difference between key-based providers (Higgsfield, Fal.ai) and OAuth providers (coming: Google Drive, Gmail)
- Caveats: keys are stored locally; OAuth requires the daemon to be running; some providers are stubs until Phase 3 (F-GI-1)

**Effort:** ~6-8 hours total — one component, plus ~20 minutes per page to write the content and drop it in. This is the single highest-leverage UX investment FlowAgent can make right now, because it converts every page from "what do I do here?" to "I understand what this does and what to expect."

---

### 9.3 Suggested ship order

| Order | Item | Effort | Why |
|---|---|---|---|
| 1 | `<HowItWorks />` component + Venture Flow integration | 3h | User explicitly named Venture Flow; ship the pattern with the highest-priority page |
| 2 | Drop on Flow Trade, Operator, Flow Create | 1h | Most opaque pages; users hit these most |
| 3 | My Documents off-brand fixes (F-MD-1) | 3h | Visible polish gap; quick win |
| 4 | Drop `<HowItWorks />` on Sitemap, System, Connections | 1h | Completes the pattern across all major surfaces |

Total: **one focused day of work, full UX clarity uplift across the app.**


---

## 10. FlowTask Overhaul — Make Today the Hero (F-FT-1 through F-FT-4)

**Files involved:**
- `src/views/FlowTask.jsx` (191 lines) — page shell, view switcher
- `src/components/flowtask/TaskCalendar.jsx` (436 lines) — month/week/agenda calendar
- `src/components/flowtask/TaskInbox.jsx` (205 lines) — list view with tabs (`all`, `today`, `upcoming`, `running`, …)
- `src/components/flowtask/TaskDetail.jsx` (262 lines) — right-pane detail
- `src/components/flowtask/TaskEditor.jsx` (507 lines) — create/edit modal
- `src/flowtask/flowtaskApi.js` (49 lines) — daemon API client

**Daemon already supports everything we need:**
- `GET /inbox?tab=today` — today-filtered list
- `GET /calendar?from&to` — date-range fetch
- Workflow events come from `getWorkflowCalendarEvents()` and are merged in (`TaskCalendar.jsx:156`)

The data is all there. The problem is that the page **defaults to a month grid** (`FlowTask.jsx:26` — `useState('calendar')`) and **never surfaces what matters most: what's running today, what's running next, and what just finished.** A user opening FlowTask should see "the next 3 runs" before they see January.

---

### 10.1 F-FT-1: Today Dashboard as the default view (HIGHEST priority)

**Problem:** Today's tasks are reachable only by:
1. Clicking the `Inbox` view button, **then** clicking the `Today` tab — 2 clicks past the default
2. Mentally scanning the today-highlighted cell on the month grid (`TaskCalendar.jsx:279-280` — `rgba(13,148,136,0.13)` tint), then finding small chips inside it

Neither path tells the user: "Your daily stock report runs in 2 hours" or "3 tasks queued for today, 1 failed this morning."

**Fix — Add a third view: `Today` (set as default):**

Change `FlowTask.jsx:11-14`:
```jsx
const VIEWS = [
  { id: 'today',    label: 'Today',    Icon: Sun           },  // NEW — default
  { id: 'calendar', label: 'Calendar', Icon: CalendarDays  },
  { id: 'inbox',    label: 'All Tasks', Icon: ListTodo     },  // renamed
]
```
And `FlowTask.jsx:26`:
```jsx
const [view, setView] = useState('today')  // was 'calendar'
```

**New component:** `src/components/flowtask/TaskToday.jsx` (~250 lines)

**Layout — three stacked sections in a single scrollable column:**

```
┌──────────────────────────────────────────────────────────────┐
│  Sunday, May 24                       3 runs · 1 failed     │ ← summary strip
├──────────────────────────────────────────────────────────────┤
│  ⏱  NEXT UP                                                  │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  Daily Stock Report                                    │ │
│  │  Runs in 2h 14m · 8:00 AM                              │ │
│  │  [Run now]  [Skip today]  [Edit]                       │ │
│  └────────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────┤
│  📅  LATER TODAY (2)                                         │
│  • 10:00 AM  Workflow: News Brief         [Run now]          │
│  • 5:30 PM   Backup Documents             [Run now]          │
├──────────────────────────────────────────────────────────────┤
│  ✓  DONE TODAY (1)                                           │
│  • 7:00 AM   Morning summary    completed (12s)              │
│                                                              │
│  ⚠  FAILED TODAY (1)                                         │
│  • 6:00 AM   Sync Drive    failed — see logs    [Retry]      │
├──────────────────────────────────────────────────────────────┤
│  🗓  TOMORROW & BEYOND (next 3)                              │
│  • Mon, May 25 · 8:00 AM   Daily Stock Report                │
│  • Mon, May 25 · 10:00 AM  Workflow: News Brief              │
│  • Tue, May 26 · 6:00 AM   Sync Drive                        │
│                                          [View full calendar →]│
└──────────────────────────────────────────────────────────────┘
```

**Implementation notes:**

1. **Data source:** Reuse `api.getCalendar({ from, to })` with `from = startOfToday`, `to = startOfToday + 48h` — that single call gives you everything you need (today + the next-3 lookahead).
2. **NEXT UP card** — pick the soonest `nextRunAt > now`. Use the existing `formatRelative` helper (currently in `TaskInbox.jsx:34-47`) — **extract it to `src/components/flowtask/timeFormat.js`** so it's shared.
3. **Live countdown** — wrap NEXT UP in a 60-second interval (`useEffect(() => { const i = setInterval(() => forceRender(c=>c+1), 60_000); return () => clearInterval(i) }, [])`) so "Runs in 2h 14m" stays accurate without a refresh.
4. **Skip today** — new daemon endpoint or a one-off "disable until tomorrow" flag. If too invasive, hide this button in v1 and ship just `Run now` + `Edit`.
5. **Workflow cards** — workflows already merge in via `getWorkflowCalendarEvents` (`TaskCalendar.jsx:156`). Render them with the `Zap` icon and an indigo accent strip like the existing `WorkflowAgendaCard` (`TaskCalendar.jsx:99-128`). Keep that visual consistency.
6. **Empty state** — when the day has zero runs: `<EmptyState icon={Sun} title="Nothing scheduled today" body="Create a task or schedule a workflow to see it here." primaryAction={...}>`.

---

### 10.2 F-FT-2: Calendar visual polish — borrowed magic numbers, no density control

**Problem:** The month grid is functional but flat. Concrete gaps grounded in `TaskCalendar.jsx`:

| Issue | Line | Fix |
|---|---|---|
| **Magic-number teal repeated 7+ times** — `rgba(13,148,136,0.13)`, `rgba(45,212,191,0.55)`, `'#2dd4bf'`, `bg-teal-500`, `bg-teal-400` | 279-287, 294, 349, 384, 407 | Define `--color-flowtask-today-bg`, `--color-flowtask-today-border`, `--color-flowtask-accent` in `index.css`; use them everywhere |
| **Day cells don't show a status summary at a glance** — 3 chips truncated, then "+N more" — but no color band telling you "this day has a failure" | 308-318 | Add a 2-pixel bottom border to each cell colored by the *worst* status of the day's tasks (red > yellow > green) so the month grid reads like a heatmap. The data is already in `task.latestRun.status`. |
| **No density toggle** — month cells force `min-h-[90px]` (line 277) even when empty, wasting screen real estate | 277 | Add a `Compact / Comfortable` toggle in the toolbar that switches between `60px` and `90px` minimum height |
| **Today cell uses a top-only border** (`borderTop: '2px solid rgba(45,212,191,0.55)'` line 284) — but `bg-teal-500` rounded date number — visual inconsistency | 284 + 294 | Pick one: either the top border or the date pill. I'd keep the pill (clearer "today" affordance) and drop the border. |
| **Past days are dimmed the same as out-of-month days** (`'rgba(255,255,255,0.03)'` vs `'rgba(0,0,0,0.12)'`) but past **in-month** days don't have a "this already happened" signal | 281 | Differentiate: past in-month days get a `0.5` opacity overlay; out-of-month days keep the darker bg |
| **Hover handlers inline `onMouseEnter`/`Leave` with style mutation** instead of a `:hover` pseudo-class | 286-287 | Use `className="hover:bg-white/[0.055]"` — the inline mutation breaks if the user clicks fast |
| **No weekend visual distinction** — Sat/Sun look identical to weekdays | 261-322 | Subtle background tint `rgba(0,0,0,0.04)` on `day.getDay() === 0 || 6` |
| **No "jump to month" picker** — only `←` `→` `Today` | 200-224 | Add a month/year dropdown next to the header label so navigating 6 months out doesn't take 6 clicks |

**Estimated effort:** 4-5 hours total for the polish pass; the density toggle is the highest-leverage of these.

---

### 10.3 F-FT-3: Off-brand patterns inside FlowTask

| Issue | File · Line | Fix |
|---|---|---|
| **`alert()` for errors** — blocking browser dialog, breaks the glass aesthetic | `FlowTask.jsx:67, 88` | Replace with the existing toast system. If FlowAgent doesn't have one yet, this is the moment to add `src/components/ui/Toast.jsx` (use it in the F-EH-1 auto-fix work too). |
| **Inline gradient/border tokens duplicated** — `rgba(13,148,136,0.15)` + `rgba(45,212,191,0.25)` + `#2dd4bf` for the "New Task" button | `FlowTask.jsx:138-141` | This exact triple appears in `VentureFlow.jsx:305-309` too. Create a `.btn-primary-teal` utility in `index.css` and use it both places. |
| **View switcher uses raw `bg-white/[0.08]`** | `FlowTask.jsx:113-127`, `TaskCalendar.jsx:229-239`, `VentureFlow.jsx:232-254` | Same pill-switcher pattern duplicated 3 times. Extract to `src/components/ui/PillTabs.jsx` accepting `{ tabs, value, onChange }`. |
| **Day-of-week labels hardcoded English** — `['Sun', 'Mon', ...]` | `TaskCalendar.jsx:8` | Use `Intl.DateTimeFormat(undefined, { weekday: 'short' })` so it follows the user's locale. Same for the month header (`TaskCalendar.jsx:188`). |
| **`STATUS_COLOR` and `STATUS_META` redeclared** in `TaskCalendar.jsx:10-13` and `TaskInbox.jsx:16-25` — two sources of truth that can drift | both files | Move to `src/components/flowtask/statusMeta.js` and import in both. |
| **Detail panel slides in over content but has no close-on-Escape** | `TaskDetail.jsx` (262 lines) | Wire `useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [onClose])` |

---

### 10.4 F-FT-4: Suspicious — `runNow` and `enable/disable` errors fail silently

`FlowTask.jsx:71-77`:
```jsx
async function handleToggleEnabled(task) {
  try {
    if (task.enabled) await api.disableTask(task.id)
    else await api.enableTask(task.id)
    await refresh()
  } catch { /* silent */ }
}
```

And `refresh()` at line 56: `catch { /* daemon may be offline — fail silently */ }`.

**Why this is suspicious:** If the daemon is down, the toggle in the UI flips locally (optimistic) but the next refresh **never arrives**, so the user sees the new state and assumes it worked. Then the schedule fires (or doesn't) opposite to what they see.

**Fix:** Catch the error and surface it via toast (the same one we add for F-FT-3). Don't trust optimistic state for daemon-backed mutations.

---

### 10.5 Suggested ship order for the FlowTask overhaul

| Order | Item | Effort |
|---|---|---|
| 1 | F-FT-1: New `TaskToday.jsx` + make it the default view | 6h |
| 2 | F-FT-3: Toast component + replace `alert()` + extract `PillTabs` | 3h |
| 3 | F-FT-2: Calendar density toggle + status heatmap + design-token cleanup | 4h |
| 4 | F-FT-4: Surface daemon errors via toast | 1h |
| 5 | Extract `statusMeta.js` + locale-aware day labels | 1h |

Total: **~15 hours** — a focused two-day push delivers a real "this is what's happening today" dashboard, not just a calendar.


---

## 11. Signal Pulse — Currently A Read-Only Headline Strip (F-KB-1)

**File:** `src/components/memory/KnowledgeOverview.jsx:651-681` (the `SignalPulse` component, plus the wrapper at lines 1606-1615)
**Backing data:** `src/opportunity-radar/types.ts:126-150` (`PainSignal` interface)
**Loaded from:** `loadSignals()` in `src/opportunity-radar/storage/radarStorage.js` (line 14 of KnowledgeOverview.jsx)

The user said it has "no true value" and they're right. Here's why — grounded in what the code actually does versus what the data actually contains.

### 11.1 What "Signal pulse" renders today

```jsx
// KnowledgeOverview.jsx:664-680 — full implementation
<ul>
  {[...signals].sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)).slice(0, 6).map((s) => (
    <li key={s.id} className="flex items-start gap-3 py-2.5 border-t ...">
      <span className="... w-1.5 h-1.5 rounded-full ..."
        style={{ background: SIG_COLOR[s.source] ?? 'rgba(255,255,255,0.3)',
          opacity: 0.4 + (s.intensityScore / 10) * 0.6 }} />
      <span className="chip text-[10px] ...">{s.source.toUpperCase()}</span>
      <p className="text-[12px] ... line-clamp-1 ...">
        {s.painText.length > 80 ? `${s.painText.slice(0, 80)}…` : s.painText}
      </p>
      <Pill tone={SIG_TONE[s.source] ?? 'neutral'}>{timeAgo(s.detectedAt)}</Pill>
    </li>
  ))}
</ul>
```

A list of **6 latest signals**, each rendering:
- A tiny colored dot (opacity faintly tied to `intensityScore`)
- The source name in a chip (REDDIT / HACKERNEWS / YOUTUBE)
- 80 chars of truncated `painText`
- "X ago" time pill

That's it. **No interaction. Nothing is clickable. Nothing connects to the rest of the page.**

### 11.2 What's in the data that the UI throws away

The `PainSignal` interface (radar `types.ts:126-150`) ships with **far more** than what gets shown:

| Field | Type | Currently shown? | What it means |
|---|---|---|---|
| `painText` | string | ✅ truncated at 80 chars | The raw pain quote from the source |
| `source` | union of **17 strings** | ⚠️ only 3 colored | reddit, hackernews, youtube, **stackoverflow, github, producthunt, indiehackers, g2, capterra, twitter, linkedin, discord, mobbin, behance, dribbble, thefwa, corpus** |
| `detectedAt` | ISO | ✅ as "X ago" | When the scan caught it |
| **`sourceUrl`** | string | ❌ ignored | Direct link to the post / thread / video |
| **`intensityScore`** | 0-10 | ⚠️ used as dot opacity only | How much the source expressed pain — a 9.8 looks the same as a 7.2 |
| **`painType`** | enum | ❌ ignored | Category — workflow / pricing / feature gap / etc. |
| **`author`** | string? | ❌ ignored | Who said it |
| **`keyTerms`** | string[] | ❌ ignored | Extracted searchable terms |
| **`entities`** | SignalEntity[]? | ❌ ignored | Named entities (companies, tools, products) mentioned |
| **`queryUsed`** | string | ❌ ignored | Which radar query surfaced it — useful for "why am I seeing this" |
| **`corpusTopicName`** | string? | ❌ ignored | Which of *your* topics this signal maps to |
| **`clusterId`** | string? | ❌ ignored | Whether it's part of a larger emerging cluster |

Two-thirds of the field richness is dropped on the floor. A user looking at this card cannot:
- Click through to read the actual Reddit post
- See **why** this signal was caught (which query / topic)
- Tell a strong signal from a weak one without squinting at dot opacity
- Filter by source or painType
- See how many signals there are in total
- Jump to Opportunity Radar to see all of them

### 11.3 The bigger problem — Signal pulse has no job-to-be-done

The card is labeled "Signal pulse" with subtitle "latest from radar scans." But the user has no idea **what they're supposed to do** with this information. It's a read-only feed of out-of-context phrases that:

- Doesn't tie to anything else on the Knowledge Base page
- Doesn't tell you which signals are *new since last visit*
- Doesn't help you decide whether to act, save, or scan more
- Doesn't surface clusters (the highest-value radar output — emerging themes, not single quotes)

Compare this to "Recent captures" sitting right next to it — those are *your* items, you can click, save, re-read. Signal pulse should be the same: actionable.

### 11.4 Fix — Make Signal Pulse the "What's worth investigating" widget

**Goal:** Turn a static headline strip into a triage feed that surfaces (a) the strongest new signals, (b) emerging clusters, and (c) a 1-click jump to act.

**Scope:** Single-component rewrite, ~150 lines, no new daemon work — everything needed is already in `PainSignal` and `OpportunityCluster`.

#### A. Add a hero strip above the list — "What's new"

```
┌─────────────────────────────────────────────────────────────────┐
│  Signal pulse                              [Last 7d ▼]  [Scan]  │
│  47 new signals · 3 emerging clusters · 12 high-intensity       │
└─────────────────────────────────────────────────────────────────┘
```

- **47 new signals** — count where `detectedAt >= lastVisitedAt` (store `lastVisitedAt` in `localStorage.flowagent.kb.signals.lastVisit`)
- **3 emerging clusters** — `OpportunityCluster.status === 'emerging'` count
- **12 high-intensity** — `intensityScore >= 7`
- **[Scan]** — link/button to Opportunity Radar with a "run new scan" action (currently the only CTA is a sentence in the empty state)
- **Range picker** (7d / 30d / All) — reuses the same `RANGE_PRESETS` pill style already in `KnowledgeOverview.jsx:751-769`

#### B. Replace the flat list with two grouped sections: **Top signals** and **Emerging clusters**

**Top signals (4 items)** — sorted by `intensityScore` desc, then `detectedAt` desc. Each row:

```jsx
<a
  href={s.sourceUrl}
  target="_blank"
  rel="noopener noreferrer"
  className="group flex items-start gap-3 py-2.5 border-t ... hover:bg-white/[0.03] rounded-md px-2 -mx-2 transition-colors"
>
  {/* Intensity bar — vertical mini-meter, not a dot */}
  <div className="flex flex-col items-center gap-0.5 flex-shrink-0 mt-1">
    <div className="w-1 h-8 bg-white/[0.06] rounded-full overflow-hidden">
      <div
        className="w-full rounded-full"
        style={{
          height: `${(s.intensityScore / 10) * 100}%`,
          background: SIG_COLOR[s.source] ?? 'rgba(255,255,255,0.3)',
          marginTop: `${(1 - s.intensityScore / 10) * 100}%`,
        }}
      />
    </div>
    <span className="text-[9px] font-mono text-white/40 tabular-nums">{s.intensityScore.toFixed(1)}</span>
  </div>

  {/* Body */}
  <div className="flex-1 min-w-0">
    <div className="flex items-center gap-1.5 mb-1 flex-wrap">
      <span className="chip text-[10px]">{s.source.toUpperCase()}</span>
      {s.painType && <span className="chip text-[10px] text-white/55">{s.painType}</span>}
      {s.corpusTopicName && (
        <span className="text-[10px] text-[color:var(--color-topic)] truncate">
          · in {s.corpusTopicName}
        </span>
      )}
      <span className="text-[10px] text-white/30 ml-auto">{timeAgo(s.detectedAt)}</span>
    </div>
    <p className="text-[12px] leading-snug line-clamp-2 text-[color:var(--color-text-secondary)] group-hover:text-white/85">
      {s.painText}
    </p>
    {s.author && (
      <p className="text-[10px] text-white/30 mt-0.5">— {s.author}</p>
    )}
  </div>

  <ExternalLink size={11} className="text-white/20 group-hover:text-white/55 mt-1 flex-shrink-0" />
</a>
```

Wins vs current:
- **Whole row is now a link** to `sourceUrl` — the single most valuable interaction that was missing
- **Vertical bar shows intensity at a glance** — instead of squinting at dot opacity
- **Pain type chip** — categorizes what kind of problem this is (workflow / pricing / feature gap)
- **Topic tag** — "in Personal Finance" tells the user *why* this matters to them
- **Author** — credibility / context (who's complaining)
- **Two-line painText** — gives enough context to evaluate without clicking through

**Emerging clusters (2 items)** — only show if `OpportunityCluster.status === 'emerging'`. Each row:

```jsx
<button
  onClick={() => navigate(`/radar?cluster=${cluster.id}`)}
  className="w-full flex items-center gap-3 py-2 border-t ... hover:bg-white/[0.03] rounded-md px-2 -mx-2"
>
  <Sparkles size={12} className="text-amber-400 flex-shrink-0" />
  <div className="flex-1 text-left min-w-0">
    <div className="text-[12px] font-medium text-white/85 truncate">{cluster.clusterName}</div>
    <div className="text-[10px] text-white/40 mt-0.5">
      {cluster.signalCount} signals · {cluster.sourceDiversity} sources · avg {cluster.avgIntensity.toFixed(1)}/10
    </div>
  </div>
  <span className="text-[10px] font-mono text-amber-400/80 tabular-nums">
    {cluster.opportunityScore.toFixed(0)}
  </span>
</button>
```

This is the *real* output of radar work — themes, not single quotes — and right now Knowledge Base doesn't surface them at all. Clusters already exist (`OpportunityCluster` interface, `types.ts:152-169`); just load them via the same storage module and render.

#### C. Add a footer link

```jsx
<div className="pt-2 mt-2 border-t border-[color:var(--color-border-subtle)] flex items-center justify-between">
  <span className="text-[11px] text-white/35">{totalSignals} total signals captured</span>
  <Link to="/radar" className="text-[11px] text-[color:var(--color-topic)] hover:underline inline-flex items-center gap-1">
    Open Opportunity Radar <ChevronRight size={11} />
  </Link>
</div>
```

#### D. Fix the source color map — cover all 17 source types

`KnowledgeOverview.jsx:655`:
```jsx
const SIG_COLOR = { reddit: '#f97316', hackernews: '#f59e0b', youtube: C.signal }
```

This only handles 3 of 17 valid `PainSignal.source` values. Add the rest with sensible brand tints:
```jsx
const SIG_COLOR = {
  reddit:       '#f97316',  // orange (brand)
  hackernews:   '#f59e0b',  // amber (brand)
  youtube:      '#ef4444',  // red (brand)
  stackoverflow:'#f48024',  // orange (brand)
  github:       '#94a3b8',  // slate (octocat neutral)
  producthunt:  '#da552f',  // red (brand)
  indiehackers: '#0e7490',  // teal
  g2:           '#ff492c',
  capterra:     '#ff9d28',
  twitter:      '#1d9bf0',
  linkedin:     '#0a66c2',
  discord:      '#5865f2',
  mobbin:       '#a78bfa',  // purple — design source
  behance:      '#1769ff',
  dribbble:     '#ea4c89',
  thefwa:       '#22c55e',
  corpus:       '#38bdf8',  // sky — internal source
}
```

#### E. Fix the empty state — make the CTA a real button

`KnowledgeOverview.jsx:658-662`:
```jsx
if (!signals.length) return (
  <p className="text-[13px] text-[color:var(--color-text-tertiary)] py-2">
    No signals yet — run a scan from Opportunity Radar.
  </p>
)
```

The phrase "from Opportunity Radar" is **not a link**. Replace with:
```jsx
if (!signals.length) return (
  <div className="py-6 text-center">
    <Radar size={20} className="mx-auto mb-2 text-white/15" />
    <p className="text-[12px] text-white/40 mb-3">No signals captured yet.</p>
    <Link to="/radar" className="btn btn-primary text-[11px] inline-flex items-center gap-1">
      <Plus size={11} /> Run your first scan
    </Link>
  </div>
)
```

### 11.5 Effort

- Rewrite `SignalPulse` (component + emerging clusters block + footer): **3 hours**
- Source color map expansion: **15 min**
- Empty-state CTA: **15 min**
- `localStorage.flowagent.kb.signals.lastVisit` for "new since last visit" count: **30 min**

**Total: ~4 hours for a card that goes from decorative to one of the most valuable widgets on Knowledge Base.**

### 11.6 Bonus — consider replacing the whole right column

If you want to go further, the "Recent captures + Signal pulse" two-column row (`KnowledgeOverview.jsx:1606-1616`) could become a single **"What's worth your attention"** combined feed that interleaves:
- Your own recent captures
- Emerging clusters
- High-intensity signals tagged to your topics

…sorted by relevance score, not just recency. But that's a v2. The §11.4 fix above is the v1, and it converts Signal pulse from "no true value" to "the first place I look when I open Knowledge Base."


---

## 12. App-Wide Design System Pass (F-DS-1 through F-DS-6)

This section consolidates the cross-cutting design issues that surface on every page. **All findings are grounded in real measurements** — counts come from `grep` across `src/**/*.{jsx,tsx}` against the codebase at commit `e1ef627`.

The good news: `src/index.css` already defines a strong design system — semantic CSS variables for backgrounds, text, borders, node-type accents, three font families, and four primitive component classes (`.glass-panel`, `.glass-input`, `.chip`, `.btn`). The problem is that **most of the app doesn't use it.** Hundreds of hardcoded rgba/hex values, inconsistent radii, and ad-hoc surfaces have crept in across 467 files.

This isn't a redesign. It's a **convergence pass** — bring every page back to the tokens that already exist.

---

### 12.1 F-DS-1: Color drift — hardcoded values bypass the design system

**Measured drift in the current codebase:**

| Pattern | Count | Where it should come from |
|---|---|---|
| `rgba(255,255,255,0.06)` literal in JSX | **97 uses** | `var(--color-bg-glass-strong)` (already defined `index.css:9`) |
| `rgba(255,255,255,0.04)` literal | **63 uses** | `var(--color-bg-glass)` (already defined `index.css:8`) |
| `rgba(255,255,255,0.08)` literal | **42 uses** | `var(--color-border-subtle)` (already defined `index.css:18`) |
| `rgba(255,255,255,0.11)` literal | ~12 uses | `var(--color-border-default)` (defined `index.css:19`) |
| `#6366f1` (indigo) | **53 uses** | No token — needs one |
| `#2dd4bf` (teal-400) | **46 uses** | No token — needs one |
| `#0d9488` (teal-600) | **43 uses** | No token — needs one |
| `#f87171` (red-400) | **26 uses** | No semantic `--color-danger` token |
| `#fbbf24` (amber-400) | **20 uses** | No semantic `--color-warning` token |
| `#34d399` (emerald-400) | **12 uses** | No semantic `--color-success` token |
| Total inline `rgba(...)` literals in JSX | **~700+** | Most should be tokens |
| Total hardcoded hex colors in JSX | **~430+** | Most should be tokens |

**Impact:** Light mode (already defined `index.css:65-91`) **silently breaks** anywhere a hex or rgba is hardcoded. The dark `#fff` text and 4% white backgrounds stay dark when the page goes light. This is also why `Documents.jsx:473` has a `text-gray-700` leak — someone tried to fix one instance manually.

**Fix — Three new semantic token sets in `index.css` `@theme` block:**

```css
@theme {
  /* ── existing tokens kept as-is ── */

  /* Semantic state colors (NEW) */
  --color-success:           #34d399;
  --color-success-bg:        rgba(52, 211, 153, 0.12);
  --color-success-border:    rgba(52, 211, 153, 0.25);
  --color-warning:           #fbbf24;
  --color-warning-bg:        rgba(251, 191, 36, 0.12);
  --color-warning-border:    rgba(251, 191, 36, 0.25);
  --color-danger:            #f87171;
  --color-danger-bg:         rgba(248, 113, 113, 0.12);
  --color-danger-border:     rgba(248, 113, 113, 0.25);
  --color-info:              #6366f1;
  --color-info-bg:           rgba(99, 102, 241, 0.12);
  --color-info-border:       rgba(99, 102, 241, 0.25);

  /* Brand accent — single source of truth for the teal that appears 89× */
  --color-accent:            #14b8a6;
  --color-accent-soft:       #2dd4bf;
  --color-accent-bg:         rgba(20, 184, 166, 0.18);
  --color-accent-border:     rgba(45, 212, 191, 0.30);
  --color-accent-text:       #99f6e4;
}
```

**Migration approach (one PR, scripted):**
1. Run a find-and-replace across `src/**/*.{jsx,tsx}` for the 8 highest-count rgba/hex literals → tokens
2. The script can be run safely with `git diff --stat` for review — no behavior changes, just substitutions
3. Pages that already use `var(--color-*)` (Memory, Sitemap) stay clean

**Estimated effort:** 4-6 hours for the script + spot-check pass.

---

### 12.2 F-DS-2: Radius drift — 7 distinct corner curvatures across the app

**Measured drift:**

| Radius | Count | Where it's used |
|---|---|---|
| `rounded-lg` (8px) | **303 uses** | Buttons, inputs, chips, small cards |
| `rounded-full` | 260 uses | Pills, dots, avatars (legitimate) |
| `rounded-xl` (12px) | **193 uses** | Medium cards, tabs, dropdowns |
| `rounded-md` (6px) | 86 uses | Small interactive elements |
| `rounded-2xl` (16px) | **58 uses** | Modals, large panels |
| `rounded-3xl` (24px) | 6 uses | Hero cards |
| Arbitrary `rounded-[10px]` | 4 uses | One-off |
| Arbitrary `rounded-[24px]` | 5 uses | One-off |
| Arbitrary `rounded-[4px]`, `[5px]`, `[9px]`, `[13px]` | scattered | Random one-offs |
| Inline `borderRadius: '12px'`, `'16px'`, `'10px'`, `'3px'` etc. | ~10 uses | Bypass Tailwind |

**The user said "reduced curve radius."** They're right — `rounded-2xl` (16px) and `rounded-3xl` (24px) are too soft for a dense productivity app. The eye gets visual noise from corners varying between 6px, 8px, 10px, 12px, 13px, 16px, and 24px depending on which file you're looking at.

**Fix — Adopt a 4-step radius scale and ban everything else:**

```css
@theme {
  --radius-sm: 4px;   /* small chips, status pills, tags */
  --radius-md: 8px;   /* buttons, inputs, small cards */
  --radius-lg: 10px;  /* medium cards, dropdowns, tabs */  ← was 12px (rounded-xl)
  --radius-xl: 12px;  /* modals, large panels */            ← was 14px (rounded-2xl)
  /* Note: rounded-full is preserved for circular elements */
}
```

Then update the existing primitives:
```css
.glass-panel  { border-radius: var(--radius-xl); }   /* was 1rem (16px) — now 14px */
.glass-input  { border-radius: var(--radius-md); }   /* was 0.75rem (12px) — now 8px */
.btn          { border-radius: var(--radius-md); }   /* stays at 8px */
```

**Migration rules:**
- `rounded-3xl` → `rounded-xl` (var-backed) — there are only 6 uses, audit each
- `rounded-2xl` → `rounded-xl` (14px) — these are mostly modals
- `rounded-xl` → `rounded-lg` (10px) — the big visual softener
- `rounded-md`, `rounded-lg` stay (already 6px / 8px)
- All arbitrary `rounded-[Npx]` get mapped to the closest scale step
- All inline `borderRadius:` removed except `'50%'` for true circles

**Result:** Cards across Connections, FlowTrade, VentureFlow, FlowTask all visually agree. The app reads as a single product instead of seven products glued together.

**Effort:** 2-3 hours (semi-scripted).

---

### 12.3 F-DS-3: Typography drift — wrong fonts in the wrong places

**Currently defined in `index.css:36-39`:**
- `--font-sans`: **Plus Jakarta Sans** — primary app typeface ✓
- `--font-chat`: **Atkinson Hyperlegible** — for chat surfaces ✓
- `--font-lesson`: **Roboto Serif** — for Flow Academy lessons ✓

**Measured violations:**

| Pattern | Count | Problem |
|---|---|---|
| `fontFamily: 'system-ui, sans-serif'` inline | 5 uses | Bypasses Plus Jakarta Sans |
| `fontFamily: 'monospace'` inline | **9 uses** | Should be a `--font-mono` token (currently none) |
| `fontFamily: 'inherit'` | 2 uses | Explicit no-op — dead code |
| Inline `font-family:system-ui,sans-serif` in `<style>` blocks | 1 | Same problem |

**Page header h1 drift — 9 different sizes/weights in 16 pages:**

```
text-2xl font-semibold tracking-tight inline-flex...   ← 9 pages (canonical)
text-2xl font-semibold tracking-tight                  ← 4 pages
text-2xl font-semibold mt-4                            ← 2 pages (error states)
text-xl font-semibold tracking-tight                   ← 3 pages
text-xl font-semibold                                  ← 1 page (VentureFlow)
text-lg font-semibold                                  ← 2 pages (FlowTask, Alerts)
text-[16px] font-semibold truncate                     ← 1 page
text-3xl font-semibold tracking-tight                  ← 1 page (Topic detail)
```

The user said "consistent header treatment" — and they're right, **there's a 3× size variance** between FlowTask (`text-lg` = 18px) and Topic detail (`text-3xl` = 30px) for the same hierarchical level.

**Fix — Add a font-mono token + standardize the page header:**

1. **Add `--font-mono` in `@theme`:**
   ```css
   --font-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace;
   ```
   Replace the 9 inline `fontFamily: 'monospace'` with `className="font-mono"` (Tailwind picks it up automatically).

2. **Create a `<PageHeader>` component** at `src/components/ui/PageHeader.jsx`:
   ```jsx
   export default function PageHeader({ icon: Icon, title, subtitle, actions, className = '' }) {
     return (
       <header className={`mb-6 flex items-start justify-between gap-4 ${className}`}>
         <div>
           <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
             {Icon && <Icon size={20} className="text-[color:var(--color-topic)]" />}
             {title}
           </h1>
           {subtitle && (
             <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">{subtitle}</p>
           )}
         </div>
         {actions && <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>}
       </header>
     )
   }
   ```

   Use it in every page. Result: identical hierarchy everywhere — 24px title, optional accent icon, optional subtitle, right-aligned action area.

3. **Strip inline `fontFamily: 'system-ui...'`** — all 5 uses should be deleted (the `<body>` already sets `--font-sans`).

**Effort:** 3 hours for the component + page-by-page swap.

---

### 12.4 F-DS-4: Card chaos — when is something a card?

**Measured:**

- `.glass-panel` (the official card primitive): **60 uses**
- Inline `backdropFilter` or `backdrop-filter` (custom surfaces that re-invent the same look): **56 uses**

That's a 50/50 split between "uses the design system" and "re-invents it." Plus the custom surfaces drift on opacity, blur radius, and border colors — for example, `Documents.jsx:310-314` invents its own dropdown surface with `linear-gradient(160deg, rgba(15,17,28,0.97) 0%, rgba(8,10,18,0.99) 100%)` and `backdropFilter: 'blur(32px)'` when `.glass-panel` exists right there.

**The user's specific concern:** "use of cards when it's needed."

**When a card IS the right surface:**
- Contains a self-contained unit of content (a document, a venture, a signal, a chart)
- The user can interact with the entire unit (click, drag, select)
- It needs hover affordance or selection state
- It sits in a grid or list of like items

**When a card is NOT needed (these are over-carded today):**
- A header strip with controls (use a borderless flex row)
- A single metric inside a panel that already has a card around it (nested cards)
- A toolbar (use a `glass-input`-style pill rail)
- A page-level container (the page background already serves that role)

**Specific examples to de-card:**

| Page · Component | Currently | Should be |
|---|---|---|
| `Documents.jsx:432-462` filter bar wrapped in `.glass-panel` | Card | Borderless flex row with `glass-input` inputs |
| `SystemPanel.jsx` — each metric card nested inside an outer card | Nested cards | Flat grid of metric tiles, outer panel removed |
| `FlowTask.jsx:130-146` action buttons inside a `flex` row that lives inside the header | Fine | Fine |
| `KnowledgeOverview.jsx:1607-1616` "Recent captures" + "Signal pulse" each in their own `.glass-panel` | Card | Card (correct — each is a content unit) |
| `Connections` page mixed card patterns (HiggsFieldCard, FalAiCard, IntegrationCard) | Multiple shapes | All should use a single `<IntegrationCard>` shape (see §8 in earlier review) |

**Fix — Ban inline `backdropFilter` outside `index.css`:**

Add an ESLint rule (or a simple CI check) that fails on any inline `backdrop-filter`, `backdropFilter`, or `linear-gradient` in component files. Force everyone through `.glass-panel`, `.glass-input`, or a new variant if a true new surface is needed.

For surfaces that *do* need to differ (e.g., a modal needs stronger blur), define explicit variants in `index.css`:

```css
.glass-panel-strong {
  /* For modals and floating menus that need more separation from the page */
  background: var(--color-bg-glass-strong);
  backdrop-filter: blur(32px) saturate(1.6);
  border-radius: var(--radius-xl);
  border: 1px solid var(--color-border-default);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
```

Use it for `ApprovalDialog`, `Documents` move-menu, `ConfirmDialog`, etc. — replaces ~20 inline definitions with one class.

**Effort:** 5-6 hours (audit + replace).

---

### 12.5 F-DS-5: Standard page shell — header, content width, optional footer

**The user's concerns:** "consistent header treatment, page a footer is needed."

**Current state:**
- Page padding varies: `p-6`, `px-6 py-6`, `p-4`, `p-6 space-y-6` — 5+ patterns
- Content max-width is inconsistent: 4 pages use `max-w-3xl mx-auto`, others go edge-to-edge with no limit (`Documents`, `FlowTrade`, `SystemPanel`)
- **No app-wide page footer exists.** `grep -r "<footer"` finds only 6 uses — all inside modals and inline cards, none at page level.

**Fix — `<PageShell>` wrapper component:**

```jsx
// src/components/layout/PageShell.jsx
export default function PageShell({
  header,
  children,
  footer,
  maxWidth = 'wide',  // 'narrow' (3xl=768px) | 'wide' (none) | 'reader' (2xl=672px)
}) {
  const widthClass =
    maxWidth === 'narrow' ? 'max-w-3xl mx-auto' :
    maxWidth === 'reader' ? 'max-w-2xl mx-auto' :
    ''
  return (
    <div className="flex flex-col min-h-full">
      <div className={`flex-1 px-6 py-6 ${widthClass}`}>
        {header}
        {children}
      </div>
      {footer && (
        <footer className="mt-auto px-6 py-4 border-t border-[color:var(--color-border-subtle)] text-[11px] text-[color:var(--color-text-tertiary)] flex items-center justify-between">
          {footer}
        </footer>
      )}
    </div>
  )
}
```

**When a footer IS needed:**
- Last-updated / synced-at timestamps (Knowledge Base, FlowTask, Connections)
- Page-level status indicators (daemon: connected · model: llama3.2 · 47 docs indexed)
- Persistent disclaimers (FlowTrade — "Not financial advice")
- Pagination summary (Documents — "Showing 24 of 312")
- A "Back to top" or "Refresh" anchored action when scrolled long pages

**Usage pattern:**
```jsx
export default function FlowTrade() {
  return (
    <PageShell
      header={<PageHeader icon={LineChart} title="Flow Trade" subtitle="Signals, watchlists, and risk coaching" />}
      footer={
        <>
          <span>Last updated {timeAgo(lastSync)}</span>
          <span className="text-[color:var(--color-warning)]">Not financial advice — see How it works</span>
        </>
      }
    >
      {/* page content */}
    </PageShell>
  )
}
```

**Effort:** 2 hours for the component + page-by-page adoption (incremental).

---

### 12.6 F-DS-6: Permission gates link to Alerts (the BIG win)

**The user's exact concern:** "permission gates can be link to the alerts so that it doesn't get lost incase someone closes it by mistake."

**This is a real problem.** Here's the current flow grounded in `src/components/ui/ApprovalDialog.jsx`:

1. The agent loop or MCP tool calls `requestApproval(req)` via `setApprovalHandler` (line 24)
2. The dialog renders modally
3. User clicks **Deny**, **Approve**, or **closes the tab/dismisses by accident**
4. The promise resolves once — **state is lost forever**

Lines 30-34:
```jsx
<div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm">
  {/* Backdrop click intentionally does nothing — use Deny or Approve buttons */}
```

The comment shows you were already aware of this risk — but **page navigation, browser back button, accidental refresh, or React tree unmount all still lose the pending approval.** When that happens, the calling tool sits silent forever (the promise never resolves) because the resolve callback only fires on Approve/Deny clicks.

**Fortunately, the alerts infrastructure already exists.** From `src/notifications/notificationsApi.js`:
- `emit({ severity, eventType, title, body, ... })` — daemon-side persistence ✓
- `listAlerts()` + `getUnreadCount()` + `markRead()` ✓
- `NotificationBell` + `NotificationTray` in the chrome ✓
- `toastStore` for ephemeral UI ✓

This means: **when an approval is requested, ALSO emit a persistent alert.** When the dialog is dismissed, the alert stays — the user can re-open it from the bell.

**Fix — Three coordinated changes:**

#### A. Daemon: add `approval` event type with `action` payload

The alert payload needs to include enough context to re-render the dialog when the user clicks through from the bell:
```js
{
  eventType: 'approval_required',
  severity: 'warning',
  title: 'Approval required: googleDrive.upload',
  body: 'FlowAgent wants to upload financial-report.pdf to Google Drive.',
  meta: {
    approvalId: 'apr_xxx',     // matches the in-memory pending approval
    toolName: 'googleDrive.upload',
    integrationName: 'Google Drive',
    riskLevel: 'write',
    inputSummary: '...',
    expiresAt: 1716583200000,   // 5-minute window; auto-Deny after that
  },
}
```

#### B. `ApprovalDialogProvider` change — emit + persist

Replace the local-only `setPending` in `ApprovalDialog.jsx:13-19` with:

```jsx
const requestApproval = useCallback(async (req) => {
  const approvalId = `apr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  // Emit a persistent alert at the same time as showing the modal
  emit({
    eventType: 'approval_required',
    severity: 'warning',
    title: `Approval required: ${req.toolName}`,
    body: req.inputSummary?.slice(0, 200) ?? 'Click to review',
    meta: { approvalId, ...req, expiresAt: Date.now() + 5 * 60_000 },
  }).catch(() => { /* daemon may be offline — modal still works */ })

  return new Promise((resolve) => {
    pendingApprovalsStore.set(approvalId, { req, resolve })
    setPending({ approvalId, ...req, resolve: async (ok) => {
      pendingApprovalsStore.delete(approvalId)
      // Mark the alert read; emit a follow-up status alert
      await emit({
        eventType: 'approval_resolved',
        severity: ok ? 'success' : 'info',
        title: `${ok ? 'Approved' : 'Denied'}: ${req.toolName}`,
        meta: { approvalId, decision: ok ? 'approved' : 'denied' },
      }).catch(() => {})
      setPending(null)
      resolve(ok)
    } })
  })
}, [])
```

Plus a **store at the module level** (`pendingApprovalsStore = new Map()`) so the resolve callback survives modal unmount — that way a user who closes the modal can re-open it from the bell and the original tool call still gets the answer.

#### C. NotificationTray — render approval rows specially

When an alert has `eventType: 'approval_required'` and it's still pending in the store, the row gets inline **Approve** / **Deny** buttons (with their own approval gate semantics — confirm on destructive). Clicking either resolves the original promise. Clicking the row body re-opens the full modal.

#### D. Auto-deny expiry

A daemon-side or client-side timer auto-resolves `false` after `expiresAt` so tools don't hang forever. Emit a third alert `approval_expired` for traceability.

**Why this matters:**
- Users get a **second chance** if they fat-finger the X
- Approvals show up in the bell, in the tray, and in daemon-side audit logs (via the existing alerts pipeline)
- Mobile users (eventually) can act on approvals via push without needing to be on the page
- This is the exact same pattern as Auth pop-ups in modern OSes — "you missed this prompt; here it is again"

**Effort:**
- ApprovalDialog rewrite + module-level store: **3h**
- Persistent alerts emit on request + resolve + expire: **2h**
- NotificationTray inline approval row: **2h**
- Daemon-side auto-expiry timer: **1h**
- Testing: pending → close modal → click tray → approve → tool receives ✓: **2h**

**Total: ~10 hours for a critical trust feature.** Pairs perfectly with the F-EH-1 Auto-Fix Approval flow from §7 (which would ALSO benefit from being recoverable via Alerts).

---

### 12.7 Recommended ship order for the design pass

| Order | Item | Effort | Why first |
|---|---|---|---|
| 1 | **F-DS-6** Permission gates → Alerts | 10h | Highest user-visible trust win — directly fixes "lost prompts" |
| 2 | **F-DS-3** PageHeader + font-mono token + strip inline fontFamily | 3h | Unblocks header consistency everywhere |
| 3 | **F-DS-5** PageShell wrapper + adoption on 5 priority pages | 3h | Establishes the layout grammar |
| 4 | **F-DS-1** Semantic state tokens + scripted hex/rgba migration | 5h | Pre-req for light mode + reduces drift |
| 5 | **F-DS-2** Radius scale + migration | 3h | Visual unification — pairs with #4 |
| 6 | **F-DS-4** glass-panel-strong + de-card audit + ESLint rule | 6h | Locks in the gains so drift doesn't return |

**Total: ~30 hours / ~4 focused days** for a coherent, professional, brand-aligned app where every page reads as the same product.

---

### 12.8 Quick wins to ship today (under 1 hour each)

If you only have an hour, do these in order — each is a real visible improvement:

1. **Add the 5 semantic state tokens to `index.css`** (`--color-success`, `--color-warning`, `--color-danger`, `--color-info`, `--color-accent`) — 10 min. Doesn't break anything; unlocks every subsequent fix.
2. **Reduce `.glass-panel` border-radius from 1rem → 14px** (single line in `index.css`) — 5 min. Tightens 60 panels at once.
3. **Add `--font-mono` token** + global replace inline `fontFamily: 'monospace'` with `className="font-mono"` (9 sites) — 30 min.
4. **Fix `Documents.jsx:473` `text-gray-700` → `text-white/80`** — 1 min. (Already in §9 but worth re-flagging.)
5. **Replace the 5 inline `fontFamily: 'system-ui...'`** with deletion (body already sets it) — 5 min.

That's a 50-minute pass that touches 75+ visual instances and makes the next migration easier.

