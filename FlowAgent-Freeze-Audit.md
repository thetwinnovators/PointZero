# FlowAgent Freeze Audit — Latest Signals / Flow Trade / Error Log+Sitemap

**Date:** May 25, 2026
**Master HEAD:** `080b9ed`
**Symptom:** App freezes intermittently on three views. Each freeze has a different root cause.

---

## TL;DR — three different freeze causes, three different fixes

| Page | Primary Cause | Fix Effort |
|---|---|---|
| **Latest Signals** | 25 `useState` + un-memoized derived `.filter()/.sort()` chains over the full `signals` array on every render; one un-memoized state update inside a tight render loop. | ~30 min |
| **Flow Trade** | `useMarketClock()` re-renders the whole `SignalFeed` **every 1 second**, recomputing NYSE holidays + sorting/deduping signals each time. Combined with 10s daemon poll + 30s positions poll + open SSE stream. | ~20 min |
| **Sitemap / Error Log** | `errorStore.notify()` fires unthrottled on every `console.error` call (which patches console). The whole `errors` array is then handed down through `PageNode memo()`, but the array reference changes every notify, so memo never hits — every page node re-renders + reruns `errorsForPage()` (O(pages × errors)). **One noisy log loop = death spiral.** | ~30 min |

Detailed findings, line numbers, and patches below.

---

## 1 · Latest Signals (`src/views/Signals.jsx`, 1,459 lines)

### F1-S1 · Derived arrays recomputed every render ⚠️ **PRIMARY CAUSE**

**Lines 813–822:**
```js
const filteredSignals = useMemo(() => {
  return signals
    .filter((s) => !s.muted)
    .filter((s) => new Date(s.lastDetectedAt) >= cutoff)
    .filter((s) => !categoryFilter || s.category === categoryFilter)
    .filter((s) => topicFilter === null || topicFilter.has(s.primaryTopicId))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
}, [signals, cutoff, categoryFilter, topicFilter])

// ↓↓↓ These are NOT memoized ↓↓↓
const pinnedSignals = filteredSignals.filter((s) => s.pinned)
const latestSignals = filteredSignals.filter((s) => !s.pinned)

const pageCount    = Math.ceil(latestSignals.length / PAGE_SIZE)
const pagedSignals = latestSignals.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

const thisWeekMs   = 7 * 24 * 60 * 60 * 1000
const newThisWeek  = signals.filter((s) => Date.now() - new Date(s.lastDetectedAt).getTime() < thisWeekMs).length
const repeatingHooks = signals.filter((s) => s.category === 'repeating-hook').length
const pinned       = signals.filter((s) => s.pinned).length
const risingCount  = signals.filter((s) => s.direction === 'up').length
```

Every state change (and there are **25 `useState` hooks** in this component — count via `grep`) triggers a re-render that walks the full `signals` array **6 separate times** for the stat counters. With ~500 signals that's 3,000 array iterations per render. Open a dropdown, hover a chip, type in a filter — same 3,000 iterations.

Worse, `cutoff = new Date(Date.now() - timeMs)` at L781 is a **fresh `Date` object every render** — so the `[signals, cutoff, …]` dep array on `filteredSignals` changes reference every render too, **defeating its own memo**. The memo only saves work because the inner `filter().sort()` is identical input → identical output, but the function body still runs every render.

**Fix:**
```js
// 1. Stabilize cutoff
const cutoff = useMemo(() => Date.now() - timeMs, [timeMs])
// (use numeric ms throughout — drop the new Date() wrapper)

// 2. Memoize all derived
const { pinnedSignals, latestSignals, newThisWeek, repeatingHooks, pinned, risingCount } = useMemo(() => {
  const now = Date.now()
  const week = 7 * 24 * 60 * 60 * 1000
  let nw = 0, rh = 0, pin = 0, rise = 0
  for (const s of signals) {
    if (now - new Date(s.lastDetectedAt).getTime() < week) nw++
    if (s.category === 'repeating-hook') rh++
    if (s.pinned) pin++
    if (s.direction === 'up') rise++
  }
  return {
    pinnedSignals: filteredSignals.filter(s => s.pinned),
    latestSignals: filteredSignals.filter(s => !s.pinned),
    newThisWeek: nw, repeatingHooks: rh, pinned: pin, risingCount: rise,
  }
}, [signals, filteredSignals])

const { pageCount, pagedSignals } = useMemo(() => ({
  pageCount: Math.ceil(latestSignals.length / PAGE_SIZE),
  pagedSignals: latestSignals.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
}), [latestSignals, page])
```
One pass through `signals` instead of six, all memoized.

### F1-S2 · `SignalCard` not memoized

**Lines 100–157** define `SignalCard` as a plain function. With grid mode showing up to 24 signals per page, every parent re-render re-creates 24 cards. Each card has hover state, click handlers, line-clamps, badges. Wrap in `React.memo`:
```js
const SignalCard = memo(function SignalCard({ signal, topics, onPin, onMute, onDetail }) { … })
```
And pass stable callbacks (`useCallback`) for `onPin`, `onMute`, `onDetail`. Without this, scrolling can spike the main thread.

### F1-S3 · `SignalAnalysisDrawer` recomputes stats every render

**Lines 1286–1302:** `byCat`, `up`, `down`, `flat`, `top5` all computed inline. Since this drawer is mounted on a portal and lives until close, every parent re-render walks signals again. Wrap the stats in a `useMemo([signals])`.

### F1-S4 · `topicFilter` mutation pattern creates new `Set` on every toggle

**Lines 792–807:** `toggleTopic` allocates a new `Set(allTopicIds)` every call. Fine functionally — but combined with F1-S1 (un-memo'd derived), every click cascades through the full re-render chain.

### F1-S5 · `hydrateSignalsFromDisk` runs on every mount

**Lines 754–761:** Mount-time disk hydrate is fine for first load, but if the user navigates away and back, it reloads everything from `localSignalsStorage` every time. The view loses scroll position AND throws away any in-memory state. Cache hydrate result with a session-level guard.

### F1-S6 · `useStoreSelector(s => s.userTopics)` returning the whole object

**Line 718:** `userTopics` is a Record, not a Set. Reading the whole record means any unrelated store change to it (saving any new topic) cascades a re-render. If you only need the IDs, return them: `useStoreSelector(s => Object.values(s.userTopics).map(t => t.id))`.

### F1-S7 · 25 `useState` hooks at root level — should be one reducer

Diagnostic. This kind of state sprawl is the canonical "why does my page freeze" bug-magnet — every setter rebuilds the closure chain. Migrate to a single `useReducer` or split into smaller subcomponents.

---

## 2 · Flow Trade (`src/views/FlowTrade.jsx` + `src/flow-trade/SignalFeed.jsx`)

### F2-F1 · 1-second clock re-renders entire SignalFeed ⚠️ **PRIMARY CAUSE**

**`SignalFeed.jsx` L127–135:**
```js
function useMarketClock() {
  const [clock, setClock] = useState(() => marketStatus())
  useEffect(() => {
    const id = setInterval(() => setClock(marketStatus()), 1_000)
    return () => clearInterval(id)
  }, [])
  return clock
}
```
And consumer at L137: `const { isOpen, isHoliday, nextLabel } = useMarketClock()`.

**Problem:** Every second, `setClock` fires → SignalFeed re-renders → the `deduped` Map computation runs → `visibleSignals.sort()` runs → all `SignalCard` children re-render unless memoized. **Every second. Forever, as long as the page is open.**

`marketStatus()` itself iterates through Easter calculations, NYSE holidays, weekday math (L31–110). Cheap individually, expensive at 1 Hz × dozens of signals.

**Fix:**
1. Extract `useMarketClock()` into its own component (`<MarketClockBanner />`) that owns its own state — the 1s tick stays scoped to that subtree.
2. Only the banner re-renders every second. The signal grid stays static.
3. If you must keep it as a hook, **derive the actual display string from a slower tick**: open/closed state only changes at market open / close / holiday boundaries. Tick once per minute, not per second:
   ```js
   const id = setInterval(() => setClock(marketStatus()), 60_000)
   ```
   1-second granularity is overkill — market status doesn't change between 9:29:45 and 9:29:46.

### F2-F2 · `SignalCard` (Flow Trade variant) not memoized

**`SignalFeed.jsx` L253:** `{visibleSignals.map((s) => <SignalCard … />)}`. Same problem as F1-S2. Without memo, every clock tick re-renders every card.

### F2-F3 · `useFlowTradeSSE` fires `onEvent` callback inline, no batching

**`useFlowTradeSSE.js` L42–46:**
```js
for (const chunk of chunks) {
  if (chunk.startsWith('data: ')) {
    try { onEventRef.current(JSON.parse(chunk.slice(6))) } catch { /* ignore */ }
  }
}
```
If the daemon flushes 20 events at once (e.g. a backfill after reconnect), the consumer's `setSignals((prev) => [event.data, ...prev].slice(0, 50))` (`SignalFeed.jsx` L161–164) fires 20 setState in a row. React 18+ does batch these inside an event handler, but this is an async reader loop — **batching not guaranteed**. Coalesce manually:
```js
const pending = []
for (const chunk of chunks) { … pending.push(parsed) }
if (pending.length) onEventRef.current({ batch: pending })
```
Then handle the batch in one setState.

### F2-F4 · Three polling timers running in parallel

In Flow Trade:
- `useStatus()` polls `flowTradeApi.getStatus()` every **10 seconds** (`FlowTrade.jsx` L25)
- `SignalFeed.refreshPositions` polls every **30 seconds** (`SignalFeed.jsx` L154)
- `useMarketClock` ticks every **1 second** (`SignalFeed.jsx` L130)
- `useFlowTradeSSE` SSE stream always open

That's 4 concurrent sources of state mutation. Audit whether `getStatus()` could move to SSE too (the SSE handler at `FlowTrade.jsx` L31 already responds to `status_change` — so the 10s polling might be redundant; remove it).

### F2-F5 · `useDailyStockReport` — not audited, suspicious

Imported at `FlowTrade.jsx` L10. If it polls on its own timer, that's a 5th source. **SUSPICIOUS — verify.**

---

## 3 · Sitemap / Error Log (`src/views/Sitemap.jsx`, 1,630 lines)

### F3-S1 · `errorStore.notify()` has NO throttling ⚠️ **PRIMARY CAUSE — biggest freeze risk**

**`errorStore.js` L46–51 + L75–115:**
```js
function notify() {
  const snapshot = [..._errors]      // ← new array reference EVERY notify
  _listeners.forEach(cb => { … })
}

export function captureError({ … }) {
  // … dedupe / increment count …
  notify()                            // ← called from every console.error
}
```

And **`errorStore.js` L256–261** patches `console.error`:
```js
console.error = (...args) => {
  _origConsoleError(...args)
  try {
    // … build message …
    captureError({ type: 'console.error', … })   // → notify() → React setState in Sitemap
  } catch { }
}
```

**Failure mode:**
1. Any code anywhere in the app calls `console.error` (React itself does this for any warning).
2. `captureError` runs synchronously, calls `notify()`.
3. Sitemap's `setErrors(errs)` fires (`Sitemap.jsx` L1386–1389).
4. Sitemap re-renders. **Memo on `PageNode` breaks because the `errors` array reference changed.**
5. Every `PageNode` runs `errorsForPage(errors, page)` = `errors.filter(...)` — O(pages × errors).
6. If any component logs `console.error` during render or in a `useEffect` (e.g. an API call failed), the next render triggers another `console.error`. **You can land in a render → log → setState → render loop.** The page freezes.

**Evidence the loop is plausible:** the `IGNORE_CONTAINS` filter at L60–69 excludes React warnings — but a real app error (like a failed `fetch` retry loop) is NOT in the ignore list. One broken endpoint = N errors/sec = freeze.

**Fix (do all three):**

A) **Throttle `notify()`** with rAF coalescing:
```js
let _notifyScheduled = false
function notify() {
  if (_notifyScheduled) return
  _notifyScheduled = true
  queueMicrotask(() => {
    _notifyScheduled = false
    const snapshot = [..._errors]
    _listeners.forEach(cb => { try { cb(snapshot) } catch {} })
  })
}
```
Or use `requestIdleCallback` / a 200ms debounce for even safer behaviour.

B) **Don't pass `errors` as a prop through 50 `PageNode`s.** Provide it via a `useSyncExternalStore` hook so React only re-renders subtrees that actually consume errors:
```js
// errorStore.js — add a snapshot getter
export function getErrorsSnapshot() { return _errors }

// PageNode — read via subscription
import { useSyncExternalStore } from 'react'
const errors = useSyncExternalStore(
  (cb) => { onErrorsChange(cb); return () => offErrorsChange(cb) },
  getErrorsSnapshot,
)
```
Even better — give each `PageNode` only the errors that match it. The store can index by `pageId`:
```js
// errorStore.js — build pageId index lazily
function getErrorsForPage(pageId) {
  return _errors.filter(e => e.pageId === pageId)
}
```
Then memo-friendly per-page subscription.

C) **Self-protect against captureError loops.** If `captureError` is triggered from within a notify callback (rare but possible via a React render error), it should NOT recurse. Add a depth guard:
```js
let _depth = 0
export function captureError(payload) {
  if (_depth > 0) return   // we are inside a notify — silently drop
  _depth++
  try { … } finally { _depth-- }
}
```

### F3-S2 · `PageNode` memo broken by unstable `errors` prop

**`Sitemap.jsx` L170:**
```js
const PageNode = memo(function PageNode({ page, errors, selectedId, onSelect, depth = 0 }) {
  …
  const pageErrors = errorsForPage(errors, page)   // L173, O(errors)
  …
})
```
`errors` reference changes every notify. Memo always invalidates. With F3-S1 fix (B/C above), this auto-resolves. Without it, fall back to passing only the relevant subset:
```js
// Compute once at parent level
const errorsByPage = useMemo(() => {
  const map = new Map()
  for (const e of errors) {
    if (e.pageId) {
      if (!map.has(e.pageId)) map.set(e.pageId, [])
      map.get(e.pageId).push(e)
    }
  }
  return map
}, [errors])

// Pass only that page's errors
<PageNode page={p} errors={errorsByPage.get(p.id) ?? EMPTY} … />
```

### F3-S3 · `ErrorLogTable` re-sorts on every render

**Sitemap.jsx L884:** `const sorted = [...errors].sort((a, b) => b.lastOccurredAt - a.lastOccurredAt)`. Not memoized. With 100+ errors and every notify triggering a render, this `.sort()` runs hot. Wrap in `useMemo`.

### F3-S4 · `DataFlowDiagram` rebuilds layout when errors change

**Sitemap.jsx L1046–1083:** the layout `useMemo` depends on `[errors]`. So every notify (= every console.error) rebuilds the entire SVG layout — page Y coordinates, modal Y coordinates, system Y coordinates. If the user is on the Data Flow tab when an error storm hits, that tab freezes too.

**Fix:** split the static layout (computed once from `PAGE_REGISTRY`/`MODAL_REGISTRY`) from the dynamic `errorPageIds` set:
```js
const layout = useMemo(() => { /* compute pageCY, modalCY, sysCY once */ }, [])
const errorPageIds = useMemo(() => {
  const ids = new Set(errors.map(e => e.pageId).filter(Boolean))
  // … add routePath matches …
  return ids
}, [errors])
```

### F3-S5 · `MutationObserver`/`getBoundingClientRect` in `ErrorBadge` and `PageNode` hover

**Sitemap.jsx L96 + L183:** every hover fires `getBoundingClientRect()` + a portal mount. Fine on its own, but combined with F3-S1 cascades, hovering during an error storm freezes hard. Lower priority.

### F3-S6 · Re-renders ALL three tabs even though only one is visible

**Sitemap.jsx L1382:** `activeTab` switches between `'sitemap' | 'dataflow' | 'errors'`. Verify (couldn't fully confirm) that the inactive tabs are unmounted, not just hidden. If both `SectionColumn` (sitemap) AND `DataFlowDiagram` (dataflow) are mounted at once, you pay for both every notify.

---

## 4 · Cross-cutting

### F4-X1 · No global render budget / DevTools profiler trace exists

Run React DevTools Profiler on each page for 10 seconds:
1. Latest Signals — open the page, hover a few cards.
2. Flow Trade — sit on the page for 60 seconds.
3. Sitemap — open with active errors, then trigger a known error (e.g. unplug from network, click a fetch button).

Look for: "Why did this render?" in the profiler for the top components named in this audit. The fixes above target the worst offenders, but the profiler will tell you which ones bite you first.

### F4-X2 · `console.error` patch is global — affects all pages, not just Sitemap

Even if you're on /chat, every `console.error` runs the dedupe + notify pipeline. Pages that don't subscribe to `onErrorsChange` are safe — but the work still happens. Confirm subscribers count is bounded.

### F4-X3 · `sessionStorage.setItem(JSON.stringify(_errors))` on every save

**`errorStore.js` L43:** Every notify also persists to sessionStorage. With 300 max errors, that's a `JSON.stringify(300 errors)` on every console.error. Add the same throttle.

### F4-X4 · `useStoreSelector` shape — verify selector equality

`useStoreSelector(s => s.userTopics)` returns an object reference. If the store does `state.userTopics = { ...state.userTopics, [id]: t }` on every mutation, every subscriber re-renders. Use shallow-equal selectors or memoize the projection: `useStoreSelector(s => s.userTopics, shallow)`.

---

## 5 · Prioritized Fix Plan

### P0 — Stop the freezes

1. **F3-S1** Throttle `errorStore.notify()` with `queueMicrotask` (or 200ms debounce). 10 lines. Highest leverage — single biggest freeze cause.
2. **F3-S2** Index errors by `pageId` once at parent, pass per-page slices. ~20 lines.
3. **F2-F1** Either scope `useMarketClock` to a dedicated `<MarketClockBanner />` component OR drop the interval to 60 s. 5 lines.
4. **F1-S1** Stabilize `cutoff` (use `Date.now()` numeric) + memoize the 4 stat counters. ~25 lines.

### P1 — Eliminate cascades

5. **F2-F2** Wrap Flow Trade `SignalCard` in `memo`. 1 line + audit prop stability.
6. **F1-S2** Wrap Signals page `SignalCard` in `memo`. 1 line.
7. **F1-S3** Memoize `SignalAnalysisDrawer` stats. ~10 lines.
8. **F3-S4** Split `DataFlowDiagram` static layout from `errorPageIds`. ~15 lines.
9. **F3-S3** Memoize `ErrorLogTable` sort. ~3 lines.

### P2 — Defensive

10. **F3-S1.C** Add a `captureError` re-entry guard. 5 lines.
11. **F2-F3** Batch SSE events from the reader loop. ~10 lines.
12. **F2-F4** Remove the 10 s `getStatus` poll if SSE already covers status_change. ~5 lines.
13. **F4-X3** Throttle `sessionStorage.setItem` in errorStore. ~5 lines.

### P3 — Refactor

14. **F1-S7** Consolidate 25 `useState`s in Signals.jsx into a reducer.
15. **F4-X4** Verify `useStoreSelector` is using shallow equality.

---

## 6 · How to Reproduce + Verify

**To reproduce Sitemap freeze deliberately:**
```js
// In any open tab's DevTools console
setInterval(() => console.error('boom'), 50)   // 20 errors/sec
// Open Sitemap — should freeze within seconds
```
After F3-S1 fix, the same loop should NOT freeze the page.

**To reproduce Flow Trade lag:**
1. Open Flow Trade.
2. In DevTools → Performance tab → record 10s.
3. Look at frame chart — you should see a small spike every 1 second from the clock tick. Each spike scales with how many `SignalCard`s are rendered.

**To reproduce Signals lag:**
1. Open Signals.
2. Bulk-import or scan 200+ signals.
3. Click any filter chip — observe the delay before the UI responds.

---

## 7 · File-Level Quick Reference

| File | Lines to edit (P0+P1) |
|---|---|
| `src/diagnostics/errorStore.js` | L46 (throttle), L75 (re-entry guard), L43 (persist throttle) |
| `src/views/Sitemap.jsx` | L1382–1390 (errors index), L884 (memo sort), L1046 (split layout) |
| `src/flow-trade/SignalFeed.jsx` | L127 (extract clock), L161 (memo SignalCard) |
| `src/views/Signals.jsx` | L781 (cutoff), L813–836 (memoize derived), L100 (memo SignalCard), L1286 (memo drawer stats) |
| `src/views/FlowTrade.jsx` | L25 (drop poll), L10 (audit useDailyStockReport) |

---

**End of audit.**
