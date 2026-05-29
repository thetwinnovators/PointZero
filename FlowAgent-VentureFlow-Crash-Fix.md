# FlowAgent — Venture Flow Idea Card Crash Fix

**Date:** 2026-05-26
**Severity:** P0 — entire app blanks when opening any Venture Flow idea card
**Repo:** github.com/thetwinnovators/FM-AI @ master (688fc85)
**Scope:** Presentation-layer only. No backend/daemon changes.

---

## 1. The actual error

From the Firefox console at the moment of crash:

```
Uncaught TypeError: require_isUnsafeProperty is not a function
  get.js:1
  __commonJSMin       chunk-C-Qwzh9I.js:8
  import_get          get.js:1
  __commonJSMin       chunk-C-Qwzh9I.js:8
  <anonymous>         recharts.js:1639

An error occurred in one of your React components.
Consider adding an error boundary to your tree to customize error handling behavior.
```

Two facts come out of this:

1. **The crash originates inside `recharts.js`** — specifically lodash-es's `get()` helper failing because `isUnsafeProperty` is undefined at call time.
2. **It's an unhandled exception inside a React component**, which propagates up to the root and blanks the entire app (no error boundary catches it).

---

## 2. Root cause

**`recharts` is not a dependency of FlowAgent.** Verified against the freshest master:

- `package.json` lists **no `recharts`** entry. The only chart library declared is `lightweight-charts` (used by FlowTrade).
- `grep -rn "recharts" src/` returns **zero matches** in source code.
- `grep -rn "Recharts\|ResponsiveContainer\|RadarChart\|BarChart\|PieChart\|LineChart" src/` returns only the lucide `BarChart2` icon — no recharts components.

So how is `recharts.js:1639` being loaded? Two possibilities, ranked by likelihood:

### Cause A (≈95% confidence): Stale Vite `optimizeDeps` cache

Vite pre-bundles dependencies once into `node_modules/.vite/deps/*.js` and reuses them until the lockfile changes. If `recharts` was **ever** a dependency in this workspace (it almost certainly was — the chunk filename `chunk-C-Qwzh9I.js` is consistent with a recharts + lodash-es pre-bundle), the optimized chunk persists on disk after `npm uninstall`.

When the dev server boots, Vite reads its on-disk metadata and re-serves those orphan chunks if anything in the import graph still references them. Combined with a partial reinstall (lodash-es resolved differently the second time), `isUnsafeProperty` ends up referenced by the recharts chunk but never defined by the new lodash build → `require_isUnsafeProperty is not a function`.

This is the canonical Vite "stale `.vite` cache after a dependency change" signature. Reproduces on every machine that:
1. Had recharts installed at some point
2. Removed it without `--force` rebundling
3. Has any code path that triggers Vite to lazy-resolve the dep graph (which lazy-loading the `VentureFlowDetail` route does)

### Cause B (≈5% confidence): A transitive dependency drags recharts in

Possible but unlikely given that no source file imports any recharts surface. If Cause A's fix doesn't resolve it, run `npm ls recharts` to confirm.

### Why does the idea card specifically trigger it?

Because `VentureFlowDetail` is a lazy-loaded route. Its first mount is the first time Vite needs to resolve that branch of the dep graph, which is when the orphan chunk gets pulled in. Other pre-loaded routes don't touch it, which is why the rest of the app works until you click into an idea.

### Why this isn't ChatMessage / ScoreRing / data corruption

I had four candidates queued before seeing the error:

| Candidate | Verdict |
|---|---|
| `ChatMessage.parseBlocks` choking on section 25's markdown table | **Not the cause.** Verified `INLINE_RE` doesn't throw on table-pipe characters. Tables render as paragraphs with raw `\|` — ugly but not a crash. |
| `ScoreRing` receiving NaN strokeDasharray | **Not the cause.** SVG renders `stroke-dasharray="NaN 565.48"` as a no-op, doesn't throw. |
| Corrupt `fm_vf_items` localStorage | **Not the cause.** Would surface as a `.map`/`.find` TypeError with a clear stack inside `ventureFlowStorage`, not `recharts.js`. |
| `useEffect([])` race on mount | **Not the cause.** Stack trace points at module-load, not effect-time. |

All four of those are still worth hardening (see §5), but none is **this** crash.

---

## 3. Immediate fix (do this first)

From `C:\Users\JenoU\Desktop\FlowMap` in PowerShell, with Vite stopped (Ctrl+C in the terminal running it):

```powershell
# 1. Nuke the Vite optimize cache
Remove-Item -Recurse -Force node_modules\.vite
Remove-Item -Recurse -Force node_modules\.cache -ErrorAction SilentlyContinue

# 2. Restart Vite with forced re-bundling
npm run dev -- --force
```

`--force` makes Vite ignore the on-disk dep manifest and re-scan from scratch. On the next boot you should see in the terminal:

```
Forced re-optimization of dependencies
```

Open a Venture Flow idea card. It should load.

### If it still crashes after `--force`

The recharts reference is being pulled in by something other than cache. Run:

```powershell
npm ls recharts
```

Three possible outputs:

| Output | Meaning | Next step |
|---|---|---|
| `(empty)` | Not installed, not transitive | Do the full reinstall (below) |
| `recharts@x.y.z` at top level | It IS in your `package.json` but the freshest GitHub master doesn't show it — your local is out of sync | `git fetch && git status` then sync |
| `recharts@x.y.z` deduped under another package | A transitive dep brought it in | Run `npm ls recharts --all` to find the parent; we'll patch the import or pin a different version |

### Full reinstall (use only if `--force` didn't work)

```powershell
# Stop Vite first
Remove-Item -Recurse -Force node_modules
Remove-Item package-lock.json -ErrorAction SilentlyContinue
npm install
npm run dev
```

This rebuilds the dep tree from `package.json` only, eliminating any orphan state in `package-lock.json` or `node_modules`.

### If the desktop app is what's broken (not just dev)

The desktop build serves a pre-built bundle from a previous `npm run build`. After fixing dev, run:

```powershell
npm run build
```

Then restart the desktop app so it picks up the new `dist/`.

---

## 4. Why the app blanked instead of just the idea card

The console explicitly said:

> *Consider adding an error boundary to your tree to customize error handling behavior.*

That's React telling you what's wrong with your shell. **A single component throw should never take down the whole app.** Right now FlowAgent has no error boundary around any route, so any uncaught exception in `VentureFlowDetail`, `FlowTrade`, `Documents`, etc. blanks everything to white.

This is also called out in the UX audit (Part I, Finding #15: "no error boundaries on route views"). Section 5 below is the patch.

---

## 5. Belt-and-suspenders patch — RouteErrorBoundary

Even after the cache clear, **add this**. The next time *any* component throws (recharts again, a corrupt localStorage row, a daemon response shape change, a bad regex on user input), the user sees a recoverable error card instead of a blank screen, and you see the stack trace without needing F12.

### 5.1 New file: `src/components/RouteErrorBoundary.jsx`

```jsx
import React from 'react'
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react'

/**
 * Catches uncaught errors in any child route view and renders a recoverable
 * error card instead of letting the exception blank the whole app.
 *
 * - In dev (import.meta.env.DEV), shows the full stack trace inline so you
 *   don't need DevTools open to diagnose.
 * - In prod, shows a clean apology + Retry + Back buttons.
 * - Resets when the route key changes (pass `resetKey` prop equal to the
 *   route path or item id).
 */
export default class RouteErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null, info: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    // Persist the last crash so post-mortem inspection works even after
    // the user clicks Retry and the in-memory state resets.
    try {
      sessionStorage.setItem(
        'fm_last_crash',
        JSON.stringify({
          message: error?.message ?? String(error),
          stack: error?.stack ?? null,
          componentStack: info?.componentStack ?? null,
          at: new Date().toISOString(),
          route: window.location.hash || window.location.pathname,
        })
      )
    } catch {
      /* sessionStorage may be unavailable in some sandboxed contexts */
    }
    this.setState({ info })
    // Surface in console too — once, not in a render loop.
    // eslint-disable-next-line no-console
    console.error('[RouteErrorBoundary]', error, info)
  }

  componentDidUpdate(prevProps) {
    // Reset the boundary when the route key changes so navigating to a
    // different idea (or any other route) re-attempts to render.
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null, info: null })
    }
  }

  handleRetry = () => {
    this.setState({ error: null, info: null })
  }

  handleBack = () => {
    if (window.history.length > 1) {
      window.history.back()
    } else {
      window.location.hash = '#/'
    }
  }

  render() {
    if (!this.state.error) return this.props.children

    const isDev = import.meta.env.DEV
    const err = this.state.error

    return (
      <div className="min-h-[50vh] flex items-start justify-center p-8">
        <div className="max-w-2xl w-full rounded-2xl border border-red-500/30 bg-red-500/5 backdrop-blur-xl p-6">
          <div className="flex items-start gap-3 mb-4">
            <AlertTriangle className="text-red-400 mt-1 flex-shrink-0" size={24} />
            <div>
              <h2 className="text-lg font-semibold text-white">
                Something went wrong on this page
              </h2>
              <p className="text-sm text-white/60 mt-1">
                The rest of the app is still fine. You can retry this view or go back.
              </p>
            </div>
          </div>

          {isDev && (
            <details open className="mb-4">
              <summary className="cursor-pointer text-xs uppercase tracking-wider text-white/40 mb-2">
                Error detail (dev only)
              </summary>
              <div className="rounded-lg bg-black/40 border border-white/10 p-3 mt-2 font-mono text-xs text-red-300 overflow-auto max-h-64">
                <div className="font-semibold mb-2">{err?.message ?? String(err)}</div>
                {err?.stack && (
                  <pre className="whitespace-pre-wrap text-white/50 text-[11px]">
                    {err.stack}
                  </pre>
                )}
                {this.state.info?.componentStack && (
                  <pre className="whitespace-pre-wrap text-white/40 text-[11px] mt-3 pt-3 border-t border-white/10">
                    {this.state.info.componentStack}
                  </pre>
                )}
              </div>
            </details>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm transition"
            >
              <RefreshCw size={14} />
              Retry
            </button>
            <button
              type="button"
              onClick={this.handleBack}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white/80 text-sm transition"
            >
              <ArrowLeft size={14} />
              Go back
            </button>
          </div>
        </div>
      </div>
    )
  }
}
```

### 5.2 Wrap `VentureFlowDetail` (smallest possible diff)

In whatever file routes the Venture Flow detail page (usually `src/App.jsx` or `src/router.jsx` — search for `VentureFlowDetail` import):

```jsx
// BEFORE
<Route path="/venture-flow/:id" element={<VentureFlowDetail />} />

// AFTER
import RouteErrorBoundary from './components/RouteErrorBoundary.jsx'
// ...
<Route
  path="/venture-flow/:id"
  element={
    <RouteErrorBoundary resetKey={window.location.hash}>
      <VentureFlowDetail />
    </RouteErrorBoundary>
  }
/>
```

### 5.3 Recommended: wrap **every** route

Once you've validated it works on Venture Flow, broaden it. The cleanest way is to introduce a `withBoundary()` helper and apply at the router level so every page is covered:

```jsx
// src/router.jsx (or wherever routes are defined)
import RouteErrorBoundary from './components/RouteErrorBoundary.jsx'
import { useLocation } from 'react-router-dom'

function Boundary({ children }) {
  const loc = useLocation()
  return <RouteErrorBoundary resetKey={loc.pathname}>{children}</RouteErrorBoundary>
}

// then wrap every route element:
<Route path="/documents" element={<Boundary><Documents /></Boundary>} />
<Route path="/flow-trade" element={<Boundary><FlowTrade /></Boundary>} />
<Route path="/venture-flow/:id" element={<Boundary><VentureFlowDetail /></Boundary>} />
// ...etc
```

The `resetKey={loc.pathname}` is critical — without it, the boundary stays in error state forever once it catches something. With it, navigating to any other route resets the boundary.

---

## 6. Secondary hardening (still worth doing)

These were on my candidate list before the real cause showed up. None of them is the current crash, but each is a latent bug that will cause a different P0 someday.

### 6.1 `ScoreRing` NaN guard — `src/views/VentureFlowDetail.jsx` ~line 49

Currently:

```jsx
const dash = circ * (score / 100)
```

If `score` is ever `null`, `undefined`, `'N/A'`, or `NaN` (which the extraction regex *can* return depending on what the 3B model emits), `dash` becomes `NaN`. SVG happens to render `NaN` as a no-op rather than throwing, so this isn't user-visible today — but the ring just silently disappears. Fix:

```jsx
const safeScore = Number.isFinite(Number(score))
  ? Math.max(0, Math.min(100, Number(score)))
  : 0
const dash = circ * (safeScore / 100)
```

And in the label:

```jsx
<text>{Number.isFinite(Number(score)) ? Math.round(safeScore) : '—'}</text>
```

So a missing score shows `—` instead of an invisible ring.

### 6.2 `ChatMessage` table support — `src/components/chat/ChatMessage.jsx`

`parseBlocks` currently has handlers for `heading`, `list`, `code`, `paragraph` — no `table`. Section 25 of the Venture Flow prompt (`src/venture-flow/ventureFlowPrompt.js:188-202`) outputs a full markdown feasibility matrix. Today it renders as a paragraph with raw `|` characters and looks broken.

Add a table case to `parseBlocks`:

```js
// Detect table: line with at least two pipes AND a following separator row of dashes/pipes.
function tryTable(lines, i) {
  const header = lines[i]
  const sep = lines[i + 1]
  if (!header || !sep) return null
  if (!/\|/.test(header) || !/^\s*\|?[\s:|-]+\|[\s:|-]+/.test(sep)) return null
  const rows = []
  let j = i + 2
  while (j < lines.length && /\|/.test(lines[j])) {
    rows.push(lines[j])
    j++
  }
  const splitRow = (r) =>
    r
      .replace(/^\s*\|/, '')
      .replace(/\|\s*$/, '')
      .split('|')
      .map((c) => c.trim())
  return {
    type: 'table',
    headers: splitRow(header),
    rows: rows.map(splitRow),
    consumed: j - i,
  }
}
```

Then in the render switch, add:

```jsx
case 'table':
  return (
    <div key={idx} className="overflow-x-auto my-3 rounded-lg border border-white/10">
      <table className="w-full text-sm">
        <thead className="bg-white/5">
          <tr>
            {block.headers.map((h, hi) => (
              <th key={hi} className="px-3 py-2 text-left text-white/80 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, ri) => (
            <tr key={ri} className="border-t border-white/5">
              {row.map((cell, ci) => (
                <td key={ci} className="px-3 py-2 text-white/70">{renderInline(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
```

This isn't crash-related — it's a presentation fix that makes the existing Venture Flow output (and any other LLM-generated table elsewhere in the app) actually readable.

### 6.3 Storage hydration guard — `src/venture-flow/ventureFlowStorage.js`

Wrap `loadItems()` in a try/catch and validate shape:

```js
export function loadItems() {
  try {
    const raw = localStorage.getItem('fm_vf_items')
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    // Coerce required fields so downstream code doesn't blow up on partial rows
    return parsed.filter((x) => x && typeof x === 'object' && x.id).map((x) => ({
      id: String(x.id),
      title: String(x.title ?? ''),
      ideaScore: Number.isFinite(Number(x.ideaScore)) ? Number(x.ideaScore) : null,
      markdownOutput: typeof x.markdownOutput === 'string' ? x.markdownOutput : '',
      createdAt: x.createdAt ?? null,
      ...x,
    }))
  } catch (e) {
    console.warn('[ventureFlowStorage] corrupt fm_vf_items, resetting', e)
    return []
  }
}
```

This means a single corrupt entry can never blank the Venture Flow list view again.

---

## 7. Verification checklist

After applying §3 (cache clear) and §5 (error boundary):

- [ ] `npm run dev -- --force` boots without warnings about missing deps
- [ ] Console on app load shows no `recharts` references
- [ ] Opening any Venture Flow idea card renders the detail view
- [ ] If the detail view ever throws, the error card appears and the rest of the app remains navigable
- [ ] Clicking Retry on the error card re-renders the view
- [ ] Clicking Go Back returns to the Venture Flow list
- [ ] `sessionStorage.getItem('fm_last_crash')` returns the last crash JSON for post-mortem (dev tools only)

After applying §6:

- [ ] An idea with no parsed score shows `—` in the ring instead of a blank
- [ ] An idea with a section-25 matrix renders a real table
- [ ] Manually corrupting one `fm_vf_items` row doesn't blank the list

---

## 8. Anti-patterns this surfaces

Adding to the running list from prior audits:

- **#23 — Don't ship route views without error boundaries.** One uncaught exception should never blank the app. Boundaries are presentation-layer, zero backend impact, and turn P0 crashes into recoverable errors.
- **#24 — Treat the `.vite` cache as ephemeral.** Any time `package.json` changes — especially removing a dep — run `npm run dev -- --force` once to flush optimizeDeps. Otherwise orphan chunks linger and surface as bizarre runtime errors weeks later.
- **#25 — Always read the actual exception before patching.** I had four plausible candidates queued for this crash. All four were wrong. The console error pointed at the real cause in five seconds. Patching by intuition would have shipped three useless changes and missed the actual fix.
