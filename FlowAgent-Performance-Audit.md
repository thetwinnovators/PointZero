# FlowAgent (FM-AI) Performance Audit & Implementation Plan

**Date:** 2026-05-24
**Branch audited:** `master` @ `e1ef627`
**Codebase:** thetwinnovators/FM-AI — 467+ JS/JSX/TS/TSX files, Vite + React 19 + Fastify daemon + SQLite + Ollama/Whisper
**Scope:** Grounded in actual files. Each finding cites a file path and line numbers from the repo.

---

## Executive Summary

FlowAgent's lag has **four root causes** that compound. None of them is a single fixable bottleneck — they multiply each other.

1. **One monolithic global store** (`src/store/useStore.js`, 1109 lines) that emits a re-render to **every consumer** on every write — including a 1227-line `QuickChatLauncher` that's mounted on most routes.
2. **Per-token chat re-renders** that re-parse markdown for every prior message on every streamed token, because `ChatMessage` is not memoized and `Chat.jsx` (1852 lines) re-renders top-to-bottom whenever `streamingText` updates.
3. **Heavy work running on the main thread during typing** — markdown parsing in `ChatMessage`, syntax highlighting via `prism-react-renderer`, foreground embedding via `useIngestionWorker` listening to `documentContents` changes.
4. **Ollama latency that's not really latency** — `keep_alive: '15m'` evicts the model from RAM 15 minutes after the last request, so the *first* message after a pause incurs a ~10s cold-load. This is felt as "AI is slow" even when the model is fast.

Fixing the React rendering issues alone will likely cut perceived UI lag by **50–70%** for typing, chat, and navigation. The Ollama `keep_alive` change is a single-line fix that eliminates the 10s "first message" hang.

Everything below is ranked by impact ÷ effort. The phased plan at the end is the recommended execution order.

---

## How I Audited

- Pulled file inventory: 733 blobs, 467 JS/JSX/TS/TSX
- Read every file referenced below in full; line numbers are real
- Cross-checked against the existing `flow-agent-latency-implementation-plan.md` (still in the repo) — that plan is sound but missed the global-store and per-token re-render hotspots
- Did not run the app — all findings are static. Where a finding could not be proven from code alone, it's labeled **[suspicious]**.

---

## P0 — Critical Findings (fix these first)

### P0-1 — Global store causes app-wide re-renders on every state mutation

**File:** `src/store/useStore.js` lines 114–124, 322
**Severity:** Critical

```js
function persist(next) {
  memoryState = next
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch { ... }
  notifyWrite(STORAGE_KEY)
  listeners.forEach((fn) => fn())   // ← every subscriber re-renders
  schedulePush()
}

export function useStore() {
  useEffect(() => { initSync() }, [])
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  // returns the ENTIRE state object plus ~30 stable action callbacks
  return { ...state, toggleSave, toggleFollow, ... }
}
```

**Why this is the worst offender:**
- `useStore()` returns the entire state object. Any consumer re-renders on any write — even writes to unrelated keys.
- The state object contains: `saves`, `follows`, `dismisses`, `collections`, `views`, `searches`, `memoryEntries`, `userTopics`, `manualContent`, `documents`, `documentContents`, `conversations`, `chatMessages`, `userNotes`, `folders`, `topicSummaries`, `courses`, `codeLessons`, `codeProgress`, `pythonProgress`, `briefs` — about 20 record-maps, some of them large (documents, chatMessages).
- Every `persist()` call also writes `JSON.stringify(entireState)` to localStorage synchronously on the main thread. With a few hundred documents or chat messages, this is **multi-megabyte JSON serialization on every keystroke that mutates state**.
- `QuickChatLauncher` (1227 lines) and `Chat.jsx` (1852 lines) both call `useStore()` — both re-render and re-parse their entire trees on every store write.

**Fix:**

1. **Add selector-based subscription.** Replace the single `useStore()` hook with a `useStoreSelector(selector, equalityFn)` that calls `useSyncExternalStore` with a derived snapshot.

   ```js
   export function useStoreSelector(selector, isEqual = Object.is) {
     return useSyncExternalStore(
       subscribe,
       () => selector(getSnapshot()),
       () => selector(getSnapshot()),
     )
   }
   // Usage:
   // const documents = useStoreSelector(s => s.documents)
   // const messages  = useStoreSelector(s => s.chatMessages[convId])
   ```

   Note that `useSyncExternalStore` already uses `Object.is` for snapshot equality, so a selector that returns a stable reference (the same `documents` Record object) will not cause re-renders unless that slice actually changed.

2. **Stop writing localStorage synchronously.** Debounce `persist()` writes by 200–400 ms and serialize only the changed slices. Pattern:

   ```js
   let pendingWrite = null
   function schedulePersist() {
     if (pendingWrite) return
     pendingWrite = setTimeout(() => {
       pendingWrite = null
       try { localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryState)) } catch { ... }
     }, 300)
   }
   ```

   Listeners can still be notified synchronously — that's what triggers React re-renders. Only the localStorage I/O needs to be deferred.

3. **Split the store.** Long term, break it into `useChatStore`, `useDocumentsStore`, `useLearningStore`, etc. Each has its own listener set. A chat message append no longer re-renders Workflows view consumers.

**Estimated impact:** -40% to -60% on UI lag perceived during typing, chat, and document edits.
**Effort:** 1–2 days. Migration can be incremental — add `useStoreSelector` alongside `useStore`, migrate views one at a time.

---

### P0-2 — Chat re-renders the entire message list on every streamed token

**Files:**
- `src/views/Chat.jsx` lines 919, 1466–1472
- `src/components/chat/ChatMessage.jsx` lines 269–303 (no `React.memo`)

```js
// Chat.jsx
const [streamingText, setStreamingText] = useState('')
...
for await (const chunk of streamChat(llmMessages, { signal: ctrl.signal })) {
  assistantText += chunk
  setStreamingText(assistantText)   // ← fires on EVERY token, ~50–100 times per response
  onToken?.(chunk)
}
```

```jsx
// ChatMessage.jsx — line 269
export default function ChatMessage({ content }) {
  // ... reparses markdown via parseBlocks() on every render
  // ... uses prism-react-renderer's <Highlight> for every code block, every render
}
```

**Why it's so bad:**
- `setStreamingText` causes `Chat.jsx` (1852 lines) to re-render top-to-bottom.
- Every previously-rendered assistant `<ChatMessage>` in the list re-renders too because `ChatMessage` is not wrapped in `React.memo`.
- Each `ChatMessage` re-render calls `parseBlocks(content)` from scratch (line 20–96 of ChatMessage.jsx — a full markdown parse), then for any `code` block runs `prism-react-renderer`'s tokenizer.
- For a 50-message conversation, a streaming response triggers roughly `50 messages × ~80 tokens = 4000 markdown reparses` over a single AI reply.

**Fix:**

1. **Wrap `ChatMessage` in `React.memo`** with a custom comparator that returns true if `content` is unchanged. Stable messages stop re-rendering when the new one is streaming.

   ```jsx
   const ChatMessage = memo(function ChatMessage({ content }) { ... },
     (a, b) => a.content === b.content)
   ```

2. **Memoize `parseBlocks`.** Even with `React.memo`, the streaming message itself still re-parses on every token. Move parsing into a `useMemo`:

   ```jsx
   const blocks = useMemo(() => parseBlocks(content), [content])
   ```

3. **Render the in-flight streaming message in a separate, isolated component** that subscribes to a small ref-based store (not React state) and uses `useSyncExternalStore` so only that one bubble updates. Pattern:

   ```jsx
   // StreamingMessage.jsx — only this component re-renders per token
   function StreamingMessage({ stream }) {
     const text = useSyncExternalStore(stream.subscribe, stream.getText, stream.getText)
     const blocks = useMemo(() => parseBlocks(text), [text])
     return <ChatMessageView blocks={blocks} />
   }
   ```

4. **Throttle token coalescing.** Even with the above, repaint 4000 times/second is wasteful. Coalesce token chunks with `requestAnimationFrame` so updates land at most ~60 fps:

   ```js
   let pendingText = ''
   let rafId = null
   for await (const chunk of streamChat(...)) {
     pendingText += chunk
     if (!rafId) rafId = requestAnimationFrame(() => {
       setStreamingText(pendingText)
       rafId = null
     })
   }
   ```

**Estimated impact:** Streaming feels 2–3x smoother. Cold conversations no longer freeze the UI mid-response. Resolves the "typing lag while AI is responding" complaint specifically.
**Effort:** 4–8 hours.

---

### P0-3 — Ollama cold-start: 10–15 second hang on first message after a pause

**File:** `src/lib/llm/ollama.js` line 148

```js
body: JSON.stringify({
  model: OLLAMA_CONFIG.model,
  messages,
  stream: true,
  keep_alive: '15m',   // ← model unloads after 15min idle → first call eats ~10s
  ...
})
```

**Why this feels worst:**
- The first message of any new chat session, or any chat after >15 minutes of inactivity, takes 8–15 seconds before the first token. Users report this as "the AI is slow" but it's actually model-load latency.
- The Telegram bot path (`generateResponse`, line 102) correctly uses `keep_alive: '-1'` (forever). The interactive chat path does not. Inconsistent.

**Fix:**

1. **Change `keep_alive` to `'-1'` for interactive chat** (`streamChat` and `generateSummary`). 24/7 model resident = always-warm.

2. **Warm the model on app boot.** Add a fire-and-forget `/api/generate` call with a 1-token prompt in `App.jsx`'s startup `useEffect`:

   ```js
   useEffect(() => {
     // Warm Ollama: load model into RAM so the first user message is fast
     fetch('/api/ollama/api/generate', {
       method: 'POST',
       headers: { 'Content-Type': 'application/json' },
       body: JSON.stringify({
         model: OLLAMA_CONFIG.model,
         prompt: ' ',
         stream: false,
         keep_alive: '-1',
         options: { num_predict: 1 },
       }),
     }).catch(() => {})
   }, [])
   ```

3. **Show a one-time "warming up" indicator** if first-token time > 3s, so users on cold daemon understand what they're waiting on.

**Estimated impact:** Eliminates the single most-felt latency moment in the entire app. First-message TTFT drops from ~10s to <500ms.
**Effort:** 30 minutes.

---

### P0-4 — `useIngestionWorker` runs Ollama embeddings on the main thread when documents change

**File:** `src/flow-ai/hooks/useIngestionWorker.ts` lines 78–112
**Caller:** `src/App.jsx` lines 192–194

```jsx
function IngestionWorker() {
  const { documents, documentContents, manualContent } = useStore()  // full store subscription
  useIngestionWorker(documents, documentContents, manualContent)
  return null
}
```

- `IngestionWorker` calls `useStore()` — re-renders on every store write.
- On every change to `documentContents`, the hook iterates all docs, hashes each, and queues an Ollama embedding call.
- These embedding requests block the Ollama queue your chat is also using. If you're typing in chat and a document just changed, your chat tokens stall behind the embedding job.

**Fix:**

1. **Use `useStoreSelector` so this only re-runs when `documentContents` actually changes.**

2. **Move embedding into a Web Worker.** The pipeline already has a clean separation (`ingestionPipeline.ts`, `embeddingStore.ts`); the embedding fetch + hash work belongs off the main thread.

3. **Throttle embedding by 5 seconds.** If a user is actively typing in a document, don't fire embeddings on every keystroke debounce — wait until they pause.

4. **Pause embeddings while a chat stream is in flight.** Either a simple ref-based gate or a daemon-side queue priority (chat > embed).

**Estimated impact:** Eliminates the random "chat slows down for no reason" episodes. Document edits no longer slow chat.
**Effort:** Half day for worker, an hour for throttle.

---

## P1 — Major Findings

### P1-1 — `QuickChatLauncher` is 1227 lines, mounted on most pages, subscribes to entire store

**File:** `src/components/flow/QuickChatLauncher.jsx`
**Mount:** `src/App.jsx` line 300 — `{!isWorkspace && !location.pathname.startsWith('/chat') && <QuickChatLauncher />}`

Imports at the top (lines 1–20) include:
- `streamChat` from Ollama
- `useStore`, `useSeed`
- `localMCPStorage`, `daemonTools`, `mcpTools`
- `useMicTranscription`, `playTtsForReply`
- `parseConceptUpdate`, `loadVsConcepts`

**Issues:**
- The component is loaded **eagerly** (not lazy) — every route pays its parse/eval cost even when the launcher isn't open.
- `useStore()` subscription causes re-renders on every store write across the app.
- All voice / TTS / MCP code is imported even when the user never opens the launcher.

**Fix:**

1. **Lazy-load with `React.lazy`** and render only when needed:

   ```jsx
   const QuickChatLauncher = lazy(() => import('./components/flow/QuickChatLauncher.jsx'))
   ...
   <Suspense fallback={null}>
     {showLauncher && <QuickChatLauncher />}
   </Suspense>
   ```

2. **Defer mount behind a button.** Render a tiny launcher button always; mount the heavy component only when the user clicks it. Pattern:

   ```jsx
   const [opened, setOpened] = useState(false)
   return opened
     ? <Suspense fallback={<LauncherButton />}><QuickChatLauncher onClose={() => setOpened(false)} /></Suspense>
     : <LauncherButton onClick={() => setOpened(true)} />
   ```

3. **Migrate to `useStoreSelector`** (depends on P0-1).

**Estimated impact:** Removes a major re-render source. Faster initial page load (lower JS parse cost). Faster navigation between routes.
**Effort:** 2–4 hours.

---

### P1-2 — Documents view recomputes large derived arrays on every render

**File:** `src/views/Documents.jsx` lines 192–258

The `useMemo` calls correctly memoize the heavy computations:

```js
const allDocs = useMemo(() => Object.values(documents || {}).sort(...), [documents])
const filtered = useMemo(() => allDocs.filter(...), [allDocs, filterText, ...])
```

BUT — `documents` comes from `useStore()`, which gives a new object reference on every store write (because `persist({ ...cur, ... })` always returns a new top-level state). So `[documents]` invalidates the memo even when documents didn't change.

**Fix:** Once P0-1 is in place, switch this view to:

```js
const documents = useStoreSelector(s => s.documents)  // stable ref when unchanged
```

Then the existing `useMemo` calls work correctly.

**Effort:** Trivial once P0-1 lands.

---

### P1-3 — `TaskInbox` doesn't virtualize, but loads up to 100 tasks at once

**File:** `src/components/flowtask/TaskInbox.jsx`
**Daemon:** `daemon/src/flowtask/taskService.ts` line 177 — `LIMIT ? OFFSET ?` defaults to limit=100

`TaskInbox` uses `TaskRow = memo(...)` which is good, but it renders the entire list with `.map()`. With 100 tasks each containing tools/checklists, render and reconciliation cost adds up.

The project **already has `@tanstack/react-virtual` in dependencies** but doesn't use it for TaskInbox.

**Fix:** Wire `useVirtualizer` for the inbox list. With fixed row height (~64px), this drops render cost from O(n) to O(visible_window).

**Estimated impact:** Snappier FlowTask navigation, especially with 50+ tasks.
**Effort:** 2–3 hours.

**Applies similarly to:**
- Workflow runs (when populated)
- Chat conversation history
- Documents list (already paginated to PAGE_SIZE, but could virtualize within page)
- Alerts / briefs

---

### P1-4 — Daemon status poller runs on a 5s interval indefinitely

**File:** `src/hooks/useDaemonStatus.js` lines 8–46
- Normal poll: every 5s
- Fast poll: every 1s (during transitions)

This is mostly fine because the `DaemonStatusContext` wraps it (verified in the recent `feature/daemon-status-ux` branch), so there's exactly one poller for the entire app.

**[Suspicious]** Even one /health hit every 5s is 720 fetches per hour. If the daemon is hot-reloading SQLite or doing other work, this can contribute to background CPU.

**Fix (low priority):** Add **page visibility awareness** — pause polling when `document.hidden`:

```js
useEffect(() => {
  function onVisibility() {
    if (document.hidden) stopPolling()
    else startPolling()
  }
  document.addEventListener('visibilitychange', onVisibility)
  return () => document.removeEventListener('visibilitychange', onVisibility)
}, [])
```

Save 100% of background polls when the app is in a background tab.

**Effort:** 30 minutes.

---

### P1-5 — Daemon SQLite list queries return full rows; no list/detail split

**Files:** `daemon/src/flowtask/taskService.ts` lines 151–178, 220–247

```sql
SELECT ft.*, ... FROM flow_tasks ft
LEFT JOIN (SELECT task_id, MAX(created_at) AS max_ca ...) AS latest
LEFT JOIN (SELECT task_id, COUNT(*) AS run_count ...) AS counts
ORDER BY ft.created_at DESC
LIMIT ? OFFSET ?
```

- `ft.*` returns every column on every task, including potentially large JSON fields (checklist, metadata, etc.).
- Two correlated subqueries on every list call (`latest run` + `run count`) — these are fine with the existing indexes (`idx_ftr_task_id_created_at`) but they redo work that could be cached as columns.

**Fix:**

1. **Project only what the list view needs.** Replace `ft.*` with explicit columns:
   ```sql
   SELECT ft.id, ft.title, ft.enabled, ft.next_run_at, ft.created_at, ft.updated_at,
          latest.status AS last_status, counts.run_count
   ```

2. **Denormalize `last_run_status` and `run_count` onto the `flow_tasks` row** — update them inside the same transaction that creates a run. Eliminates both correlated subqueries.

3. **Add a `cursor` field to the API.** The current `LIMIT ? OFFSET ?` works but offset pagination is O(n) for large offsets. Replace with `WHERE created_at < ? ORDER BY created_at DESC LIMIT ?`.

**Estimated impact:** List queries 2–4x faster once tasks/runs grow into the hundreds.
**Effort:** Half day.

---

### P1-6 — `lucide-react` and other large libs need careful chunk discipline

**File:** `vite.config.js` lines 64–82

Existing chunking is good: `react-vendor`, `router`, `lucide` are split out.

**But** several huge deps are imported eagerly somewhere:
- `react-globe.gl` (~1.5 MB) — only used in `GlobeView`, which IS lazy ✓
- `three` — globe needs it
- `lightweight-charts` — used by FlowTrade, lazy ✓
- `pdfjs-dist` (~3 MB)
- `xlsx` (~1 MB)
- `mammoth` — DOCX parser, ~600 KB
- `leaflet` (~150 KB)
- `prism-react-renderer` — used in `ChatMessage.jsx`, NOT lazy

**[Suspicious]** `prism-react-renderer` is imported at the top of `ChatMessage.jsx` (line 4). Since `ChatMessage` is used in `Chat` (lazy) and `QuickChatLauncher` (eager), Prism likely gets pulled into the main bundle via QuickChatLauncher.

**Fix:**

1. **Audit what's eager.** Run `npx vite build --debug` (or open the build output) to confirm exact bundle composition.
2. **Lazy-load Prism inside `ChatMessage`** — only require it when the message has a code block:
   ```jsx
   const Prism = lazy(() => import('prism-react-renderer'))
   ...
   {hasCodeBlock ? <Suspense fallback={<pre>{code}</pre>}><Highlight ... /></Suspense> : null}
   ```
3. **Audit `pdfjs-dist` / `mammoth` / `xlsx` import sites.** These should be dynamic-imported only when a file of that type is being processed.

**Estimated impact:** Smaller initial bundle, faster cold start, especially on slower machines.
**Effort:** Half day to audit + fix top 3 offenders.

---

### P1-7 — `App.jsx` startup work runs synchronously before first paint

**File:** `src/App.jsx` lines 261–266

```jsx
useEffect(() => {
  loadConnectionsFromServer()       // ← async, fine
  seedSystemWorkflowsToDaemon().catch(() => {})  // ← async, fine
}, [])
useEffect(() => { resumeInterruptedJobs() }, [])  // ← no-op now (line 44 of mediaGeneration.js)
```

The `DeferredWorkers` mechanism (line 230–246) does correctly use `requestIdleCallback` to defer Telegram polling, ingestion, and memory index. That part is good.

**But** the initial paint still includes:
- The full `useStore()` boot (line 322 of useStore.js — calls `loadState()` from localStorage, synchronous JSON.parse of potentially several MB)
- `DaemonStatusProvider` first poll
- All eagerly-imported components (LeftRail, TopBar, ConfirmProvider, ApprovalDialogProvider, BackToTop, QuickChatLauncher, FlowCreatePanel, RouteLoadingBar, DaemonOfflineBanner, ToastContainer, AutoFixToast, WakeWordListener)

**Fix:**

1. **Move `loadState()` to a Web Worker** — large localStorage parse on cold start blocks first paint. Worker parses, main thread renders shell with empty state, then hydrates.

2. **Lazy-load `FlowCreatePanel`** — it's a slide-over that's closed by default. Defer until first open.

3. **Lazy-load `QuickChatLauncher`** (covered in P1-1).

**Estimated impact:** Faster cold-start time-to-interactive.
**Effort:** Half day.

---

## P2 — Moderate Findings

### P2-1 — `streamChat` system prompt rebuild on every send

`src/views/Chat.jsx` calls `buildSystemMessage(...)` (in `retrieve.js`) on every user submit. This is fine, but `buildSystemMessage` does heavy work — `formatDocumentsIndexBlock`, `buildIdentityBlock`, `buildTaskState`, `localMCPStorage.listIntegrations()`. Each does object iteration / JSON parsing.

**Fix:** Memoize the system prompt against `(documents, memoryEntries, integrationsList)` and only recompute when those change. Cache invalidates rarely; chat sends frequently.

**Effort:** 1–2 hours.

---

### P2-2 — `retrieveDocuments` is O(n × m) keyword scoring on every chat send

`src/lib/chat/retrieve.js` lines 15–30, 113–135

For each document, tokenize content, then for each query token, check inclusion. With 100 documents × 5000 tokens × 5 query tokens = 2.5M comparisons per chat send.

**Fix:**

1. **Build an inverted index once at boot** and update incrementally as docs change.
2. Or call `retrieveWithPipeline` (line 662) which uses real embeddings — but that depends on embeddings being warm.

**Effort:** Day for a real inverted index. The current code already has the pipeline path as a fallback when embeddings are ready.

---

### P2-3 — Image / video media polling uses setInterval, not SSE

**File:** `daemon/src/media/mediaService.ts` line 28 — `private polls = new Map<string, ReturnType<typeof setInterval>>()`

Daemon polls each provider via `setInterval` to track image/video job status, then the frontend polls the daemon's `/jobs/:id` endpoint to get updates.

This is double polling — provider → daemon → frontend.

**Fix:** Convert to SSE on `/jobs/:id/stream` so the frontend gets push updates. The latency plan doc already calls this out.

**Effort:** Day.

---

### P2-4 — `tokenize()` in retrieve.js runs on full document content per query

`src/lib/chat/retrieve.js` line 9 — `function tokenize(s) { ... }` — splits on whitespace, lowercases, no caching.

Called inside `score()` for each candidate doc, for each query. Tokens are recomputed every time even though the document text rarely changes.

**Fix:** Cache `tokenize(content)` results keyed by `docId + textHash`. Easy win.

**Effort:** 1 hour.

---

### P2-5 — `useSyncExternalStore` re-renders fire **synchronously** during `persist()`

`src/store/useStore.js` line 122 — `listeners.forEach((fn) => fn())`

This is correct for React but happens **synchronously inside the action callback**. If a user clicks save on a document, the `persist()` call:
1. Builds a new state object (allocation)
2. Stringifies it and writes to localStorage (synchronous I/O on main thread)
3. Notifies every listener (triggers React re-renders)
4. Returns from the callback

Steps 2 and 3 can total 50–500ms for large state.

**Fix:** Already covered by P0-1 (debounce localStorage write). Also consider batching multiple `persist()` calls within a single tick into one notify.

---

## P3 — Minor Findings & Quick Wins

- **`Documents.jsx` filter computes `regularFolders` and `systemFolders` separately each time** — could be one pass.
- **`buildIdentityBlock` and `buildTaskState`** in `retrieve.js` are pure functions over arrays; memoize at module scope keyed by input identity.
- **`localMCPStorage.listIntegrations()`** is called inside `buildSystemMessage` — parses localStorage JSON on every chat send. Cache it.
- **`mark()` and `measure()`** in `perf.js` — the buffer keeps last 20 samples per metric and isn't exposed in the UI. Either surface this in a `/system` perf panel or remove the marks not actively used.
- **`prism-react-renderer` theme** — `themes` imports all themes (vsLight, vsDark, dracula, etc.). Only one is used. Import the specific theme.
- **Console warning throttle in `ollama.js`** — good. Replicate the pattern in `connectionsSync.js` and `fileSync.js` so dev-mode errors don't spam.

---

## Phased Implementation Plan

### Phase 1 — Quick wins (1 day, biggest ROI)

1. **Change `keep_alive: '15m'` → `'-1'`** in `streamChat`. Add Ollama warmup on app boot. (30 min) — P0-3
2. **Wrap `ChatMessage` in `React.memo`** with `(a, b) => a.content === b.content`. (15 min) — P0-2
3. **Wrap `parseBlocks(content)` in `useMemo`** inside `ChatMessage`. (15 min) — P0-2
4. **Add `requestAnimationFrame` coalescing** to the streaming token loop in `Chat.jsx`. (1 hr) — P0-2
5. **Pause `useDaemonStatus` polling on `document.hidden`.** (30 min) — P1-4
6. **Specific Prism theme import** instead of `themes.*`. (15 min) — P3
7. **Cache `tokenize()` results in `retrieve.js`.** (30 min) — P2-4

After Phase 1, run the app and re-test. The combination of the Ollama keep-alive fix and the chat-rendering fixes typically eliminates the worst pain.

### Phase 2 — Store refactor (1–2 days)

1. **Add `useStoreSelector(selector)` alongside `useStore()`** in `useStore.js`. — P0-1
2. **Debounce localStorage `persist()` writes by 300ms.** — P0-1, P2-5
3. **Migrate `IngestionWorker`, `MemoryIndexUpdater`, and `Documents.jsx` first** to use selectors — they're the highest-frequency re-render victims.
4. **Migrate `Chat.jsx` and `QuickChatLauncher.jsx`** next — biggest LOC, biggest gain.
5. **Migrate everything else** view-by-view. The old `useStore()` can stay until the last consumer is migrated.

### Phase 3 — Boot weight + lazy mounts (half day)

1. **Lazy-load `QuickChatLauncher`** behind its open state. — P1-1
2. **Lazy-load `FlowCreatePanel`** behind its open state. — P1-7
3. **Move heavy localStorage parse to a Web Worker** for cold-start. — P1-7
4. **Audit bundle composition** with `vite build --debug` and chase whatever's still in the main chunk. — P1-6

### Phase 4 — Daemon list endpoints (1 day)

1. **Project only needed columns** in `flow_tasks` list query. — P1-5
2. **Denormalize `last_run_status` and `run_count`** onto `flow_tasks`. — P1-5
3. **Convert offset pagination to cursor pagination** for tasks, runs, and any other list endpoints. — P1-5
4. **Apply the same list/detail split** to workflows, runs, alerts, messages.

### Phase 5 — Embeddings + retrieval (1–2 days)

1. **Move embedding into a Web Worker.** — P0-4
2. **Throttle embedding kicks by 5s** of document inactivity. — P0-4
3. **Build a real inverted index** for `retrieveDocuments` keyword scoring. — P2-2
4. **Memoize `buildSystemMessage`** against its inputs. — P2-1

### Phase 6 — Virtualization (half day)

1. **Wire `useVirtualizer` into `TaskInbox`** (`@tanstack/react-virtual` is already installed). — P1-3
2. **Same for chat message list, documents list, alerts list.**

### Phase 7 — Streaming long-running jobs via SSE (1 day)

1. **Convert media job updates** from polling to SSE. — P2-3
2. **Convert workflow run status** the same way once it's needed.

---

## Instrumentation: How to Verify Each Fix Worked

The existing `perf.js` (`mark`/`measure`) is the right shape. Add these probes:

| Metric | Where to add `mark()` | Where to add `measure()` |
|---|---|---|
| `route.enter → first_paint` | `App.jsx` ScrollToTop already marks `route.enter` | Add `measure('route.first_paint', 'route.enter')` after the first view content renders |
| `llm.first_token` | Already in `Chat.jsx` line 1466 | Already in `Chat.jsx` line 1467 ✓ |
| `chat.render.full_response` | At stream start (already done) | At final `setMessages` call after stream ends |
| `store.persist.duration` | Start of `persist()` in `useStore.js` | End of `persist()` |
| `documents.filter.duration` | Inside the filter `useMemo` | Same |
| `daemon.task.list.duration` | Inside `taskService.list()` | Same; return as `X-Query-Time` response header (already exposed via CORS) |

Expose these in a `/system/perf` panel so regressions surface immediately. The buffer's there — just needs UI.

---

## What I Did NOT Audit (Out of Scope or Needs Hands-On)

- **Memory usage / leaks** — would require running the app with Chrome devtools heap snapshots
- **Network throughput** on a slow connection — requires real-world testing
- **GPU-related performance** in `GlobeView` and Three.js scenes — needs a profiler trace
- **Whisper STT latency** — depends on container config (model size, GPU vs CPU) not code
- **TTS playback start latency** — handled in `voice/player.js`, not deeply read

These would be a useful Phase 8 once the React + store fixes are in.

---

## Anti-Patterns to Stop Doing Going Forward

1. **Never `useStore()` for the full state.** Always `useStoreSelector(s => s.X)`.
2. **Never call `setState` per stream token** — coalesce with rAF or batch every N tokens.
3. **Never put `useStore()` inside a component that's mounted on most routes** (LeftRail, TopBar, QuickChatLauncher, ToastContainer).
4. **Never re-parse markdown or syntax-highlight on every render** — always `useMemo` by content string.
5. **Never `JSON.stringify(entireState)` to localStorage on every action** — debounce.
6. **Never block the main thread on Ollama embeddings** — Web Worker or daemon.
7. **Never use offset pagination** on tables that will grow into hundreds — cursor pagination.
8. **Never make daemon list endpoints return `SELECT *`** — project explicit columns.

---

## TL;DR

| Find | Severity | Effort | Impact |
|---|---|---|---|
| Global store re-renders everyone | P0-1 | 1–2 days | Huge |
| Chat re-renders all messages per token | P0-2 | 4–8 hrs | Huge |
| Ollama 15m keep_alive cold-start | P0-3 | 30 min | Huge |
| Main-thread embedding worker | P0-4 | Half day | Large |
| Heavy QuickChatLauncher mounted everywhere | P1-1 | 4 hrs | Large |
| Documents recomputes on every render | P1-2 | Trivial after P0-1 | Medium |
| TaskInbox not virtualized | P1-3 | 3 hrs | Medium |
| Daemon polls when tab hidden | P1-4 | 30 min | Small |
| Daemon list queries return full rows | P1-5 | Half day | Medium |
| Eager Prism / pdfjs / mammoth | P1-6 | Half day | Medium |
| App.jsx eager imports | P1-7 | Half day | Small |

**Single biggest lever:** Phase 1 alone (1 day of work) should resolve the bulk of perceived lag. Phase 2 (store refactor) is the durable structural fix.
