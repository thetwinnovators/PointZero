# Claude Handoff — FlowAgent Multi-Item Review

**Repo:** `github.com/thetwinnovators/FM-AI` (master)
**Base commit:** `49bbc8b feat: GlobeView, VentureFlow, ContextMap polish + bug fixes` (2026-05-28 05:57 EDT)
**Audit date:** 2026-05-28
**Auditor brief:** Concrete fixes only. Match existing brand (dark purple/teal, glassmorphic). No bandaids. Files cited by path + line number against the listed commit.

---

## Snapshot of current state vs. previous review

| # | Item | Previous status | Current state on `49bbc8b` |
|---|---|---|---|
| 1 | Context Map data-source provenance | TODO | Branches updated (6 nodes now), but provenance pills/colour tokens still missing and `Web Search` description still implies it's part of chat context |
| 2 | Flow Task rename + empty state | TODO | "FlowTask" label still at `src/views/FlowTask.jsx:122`; empty states unchanged |
| 3 | Content Drafts empty state | TODO | `EmptyState` already supports `action` prop; CTA still not wired in `ContentDrafts.jsx:134` |
| 4 | Flow Create Img→Video fix + T2V | Img→Video FIXED in current code; T2V still missing | `daemon/src/media/providers/higgsfield.ts:107` uses `ensurePublicImageUrl` ✅; no Soul→DoP chain; `VIDEO_T2V_MODELS = VIDEO_I2V_MODELS` alias still in place |
| 5 | Flow Trade ticker / progress / virtualise | TODO | `SignalCard.jsx:22` still fires LLM stream on mount; no `useInView`, no `PageProgressBar`, no `Ticker` |

Ship order (lowest risk → highest user-visible win): **5 → 4 → 1 → 2 → 3**.

---

## Item 1 — Context Map: accuracy + provenance

### File: `src/components/memory/ContextMap.jsx` (568 lines)

The diagram has been refactored since the previous audit. It now shows **6 source nodes** (good): LLM Knowledge, Web Search, Behaviour Log, Knowledge Base, User Identity, Tool Agents. Two issues remain:

#### 1a. Misleading copy on the `search` node (line 60)

```jsx
desc:  'Live search via SearXNG aggregator and Jina content reader. Results are shown in-app and may be injected into a query but are never persistently stored.',
```

"may be injected into a query" overstates it. Verified against `src/flow-ai/services/agentSystemPrompt.ts:108-144` — web search results are NOT part of the system prompt. They only appear when the user explicitly drops a link into chat or runs `/search`.

**Change to:**
```jsx
desc:  'Live search via SearXNG aggregator and Jina content reader. Powers /search and /signals. Not injected into chat context unless the user explicitly attaches a URL to a message.',
```

#### 1b. No provenance affordance on the diagram itself

The brief asked for "where some of the data or knowledge derived from (LLM general knowledge, web search, user provided, docker tools, etc)". The diagram shows the *sources* but not which source contributed to a given AI reply. Add a `<SourcePill>` legend strip below the orbit (above the existing footnote at line 563):

```jsx
// Insert above the closing footnote at line ~560
<div style={{
  display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap',
  marginTop: 14, marginBottom: 6,
}}>
  {[
    { label: 'You',     color: '#f59e0b' },
    { label: 'Web',     color: '#06b6d4' },
    { label: 'Tools',   color: '#64748b' },
    { label: 'Model',   color: '#8b5cf6' },
    { label: 'Derived', color: '#a78bfa' },
  ].map(({ label, color }) => (
    <span key={label} style={{
      fontSize: 10, padding: '2px 8px', borderRadius: 999,
      background: `${color}14`, border: `1px solid ${color}33`, color,
    }}>
      {label}
    </span>
  ))}
</div>
```

These tags match the five colour tokens already used on the orbit nodes so the legend reads as a key.

#### 1c. Footer copy (line 563)

Current:
```jsx
Data flows inward to Flow AI · Priority order: Identity → Working Memory → Knowledge Base · Hover nodes for details
```

Replace with:
```jsx
Data flows inward to Flow AI · Priority: Identity → Knowledge → Web → Tools → Model · Hover any node for details
```

---

## Item 2 — Flow Task: rename + contextual empty states

### 2a. Rename label "FlowTask" → "Flow Task"

`src/views/FlowTask.jsx:122` — change the `<h1>` text only. **Do not change the route slug `/flowtask` or the `feature="FlowTask"` daemon pill key** (would break stored task records).

```diff
- <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
-   <ListTodo size={20} className="text-[color:var(--color-topic)] flex-shrink-0" aria-hidden="true" />
-   FlowTask
- </h1>
+ <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
+   <ListTodo size={20} className="text-[color:var(--color-topic)] flex-shrink-0" aria-hidden="true" />
+   Flow Task
+ </h1>
```

Also check `src/views/Sitemap.jsx`, `src/components/sidebar/*` for any "FlowTask" display strings (route slug `/flowtask` may legitimately stay; only fix human-readable labels).

```bash
# Run before/after to verify
grep -rn ">FlowTask<\|'FlowTask'\|\"FlowTask\"" src/ --include="*.jsx" --include="*.js"
```

### 2b. `TaskToday` empty state — `src/components/flowtask/TaskToday.jsx:325-334`

Current:
```jsx
{totalToday === 0 && completedToday.length === 0 && failedToday.length === 0 && (
  <div className="flex flex-col items-center justify-center flex-1 py-16 px-6 text-center">
    <Sun size={28} className="text-white/10 mb-3" />
    <div className="text-[13px] text-white/30 font-medium mb-1">Nothing scheduled today</div>
    <div className="text-[12px] text-white/20">
      Create a task or schedule a workflow to see it here.
    </div>
  </div>
)}
```

Replace with the standard `EmptyState` and three seeded workflow suggestions. Use the project's `<EmptyState>` from `src/components/ui/EmptyState.jsx` (already supports `action`).

```jsx
import { EmptyState } from '../ui/EmptyState.jsx'
import { useNavigate } from 'react-router-dom'
import { Sun, Sparkles, GitBranch, Linkedin } from 'lucide-react'

// inside the component:
const navigate = useNavigate()

const SEEDS = [
  { id: 'wf_daily_brief',      icon: Sparkles, label: 'Daily 8AM brief',           hint: 'Sends a digest each morning' },
  { id: 'wf_repo_health',      icon: GitBranch, label: 'Repo health · Mondays',     hint: 'Audits your GitHub repos weekly' },
  { id: 'wf_linkedin_drafts',  icon: Linkedin, label: 'LinkedIn drafts · Tuesdays', hint: 'Drafts 3 posts in your voice' },
]

{totalToday === 0 && completedToday.length === 0 && failedToday.length === 0 && (
  <EmptyState
    icon={Sun}
    title="Nothing scheduled today"
    body="Schedule a workflow on a cadence and it'll appear here when it's due. Pick a starter or browse the full library."
    action={
      <div className="flex flex-col items-stretch gap-2 w-[320px] mx-auto">
        {SEEDS.map(s => (
          <button
            key={s.id}
            onClick={() => navigate(`/workflows?run=${s.id}`)}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/[0.12] transition-colors text-left"
          >
            <s.icon size={14} className="text-[color:var(--color-topic)] flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-[12px] text-white/85 font-medium truncate">{s.label}</div>
              <div className="text-[11px] text-white/40 truncate">{s.hint}</div>
            </div>
          </button>
        ))}
        <button
          onClick={() => navigate('/workflows')}
          className="text-[11px] text-white/45 hover:text-white/70 mt-1"
        >
          Browse all workflows →
        </button>
      </div>
    }
  />
)}
```

> ⚠️ **Confirm the workflow IDs.** Run `grep -rn "id:.*wf_" src/data/workflows*` first and replace `wf_daily_brief / wf_repo_health / wf_linkedin_drafts` with the actual slugs in the workflow registry.

### 2c. `TaskInbox` empty state — `src/components/flowtask/TaskInbox.jsx:152`

Current is one-liner "No tasks in this view". Tie it to the current filter:

```jsx
{!loading && tasks.length === 0 && (
  <EmptyState
    icon={ListFilter}
    title={`No ${filter === 'all' ? '' : filter + ' '}tasks`}
    body={filter === 'all'
      ? "Create your first task to schedule a workflow on autopilot."
      : `Switch filters to see other tasks, or create a new one.`}
    action={
      <button
        onClick={onCreateTask /* lift handler from parent */}
        className="px-3 py-1.5 rounded-lg text-[12px] font-medium"
        style={{ background: 'rgba(13,148,136,0.18)', color: '#5eead4', border: '1px solid rgba(13,148,136,0.35)' }}
      >
        Create your first task
      </button>
    }
  />
)}
```

(`onCreateTask` is the same callback the "+ New Task" button in `FlowTask.jsx:131` uses — pass it through as a prop.)

---

## Item 3 — Content Drafts: contextual empty state with CTA

### File: `src/views/ContentDrafts.jsx:134-141`

`EmptyState` already supports the `action` slot. Replace lines 134-141:

```jsx
{visible.length === 0 ? (
  <EmptyState
    icon={FileEdit}
    title="No drafts yet"
    body={filter === 'All'
      ? 'Run a LinkedIn, Instagram, or content workflow and your drafts will appear here.'
      : `No ${filter} drafts yet.`}
  />
) : (
```

Become:

```jsx
{visible.length === 0 ? (
  <EmptyState
    icon={FileEdit}
    title={filter === 'All' ? 'No drafts yet' : `No ${filter} drafts yet`}
    body={filter === 'All'
      ? 'Drafts created by content workflows land here. Pick a starter, or browse the full library.'
      : `Run a ${filter} workflow to populate this view.`}
    action={
      <div className="flex flex-col items-stretch gap-2 w-[320px] mx-auto">
        {DRAFT_SEEDS[filter].map(s => (
          <button
            key={s.id}
            onClick={() => navigate(`/workflows?run=${s.id}`)}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/[0.12] transition-colors text-left"
          >
            <s.icon size={14} className="text-[color:var(--color-accent-primary)] flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-[12px] text-white/85 font-medium truncate">{s.label}</div>
              <div className="text-[11px] text-white/40 truncate">{s.hint}</div>
            </div>
          </button>
        ))}
        <button
          onClick={() => navigate('/workflows')}
          className="text-[11px] text-white/45 hover:text-white/70 mt-1"
        >
          Browse all workflows →
        </button>
      </div>
    }
  />
) : (
```

Add the seed map at the top of the file (after the imports):

```jsx
import { useNavigate } from 'react-router-dom'
import { Linkedin, Instagram, BookOpen, Sparkles } from 'lucide-react'

const DRAFT_SEEDS = {
  All:       [
    { id: 'wf_linkedin_thought_leader', icon: Linkedin,   label: 'LinkedIn thought-leader post', hint: 'Drafts in your voice' },
    { id: 'wf_instagram_post_builder',  icon: Instagram,  label: 'Instagram post builder',       hint: 'Caption + hashtag set' },
    { id: 'wf_brand_voice',             icon: BookOpen,   label: 'Brand voice memo',             hint: 'Tone & style guide' },
  ],
  LinkedIn:  [
    { id: 'wf_linkedin_thought_leader', icon: Linkedin,   label: 'LinkedIn thought-leader post', hint: 'Drafts in your voice' },
    { id: 'wf_linkedin_carousel',       icon: Sparkles,   label: 'LinkedIn carousel',            hint: '5-slide narrative' },
  ],
  Instagram: [
    { id: 'wf_instagram_post_builder',  icon: Instagram,  label: 'Instagram post builder',       hint: 'Caption + hashtag set' },
    { id: 'wf_instagram_reel_script',   icon: Sparkles,   label: 'Reel script',                  hint: '30s hook + outline' },
  ],
  Blog:      [
    { id: 'wf_blog_outline',            icon: BookOpen,   label: 'Blog outline',                 hint: 'H2/H3 + key claims' },
    { id: 'wf_brand_voice',             icon: BookOpen,   label: 'Brand voice memo',             hint: 'Tone & style guide' },
  ],
}

// inside component:
const navigate = useNavigate()
```

> ⚠️ **Confirm workflow IDs** — grep the workflow registry as in §2 and replace if the slugs differ.

---

## Item 4 — Flow Create: T2V via chained Soul → DoP

### Current state on `49bbc8b`

- ✅ Img→Video URL-too-long fix landed at `daemon/src/media/providers/higgsfield.ts:107` via `ensurePublicImageUrl()` (tmpfiles.org)
- ❌ Text-to-Video still impossible — `src/views/FlowCreate.jsx:113` keeps `VIDEO_T2V_MODELS = VIDEO_I2V_MODELS` as an alias and the comment "No pure T2V on Higgsfield"

### Background

Higgsfield's public API has **no pure text-to-video endpoint**. To deliver T2V "Higgsfield only" per the brief, chain:

1. **Soul** (`/v1/text2image/soul-*`) — generate a still from the prompt
2. **DoP** (`/v1/image2video/dop/*`) — animate the still with the same prompt

The chain costs ~2× credits vs. a single call. **Open question for the user (see §7).**

### 4a. Add chained T2V method to `daemon/src/media/providers/higgsfield.ts`

Add after the existing `pollVideoJob` / `cancelJob` exports:

```ts
/**
 * Higgsfield does NOT expose a pure text-to-video endpoint. We chain Soul (T2I)
 * into DoP (I2V) using the same prompt, then return a synthetic two-stage job
 * descriptor that mediaService.ts will poll.
 *
 * Stage 1 (Soul) blocks here — it's fast (<30s) and the result feeds Stage 2.
 * Stage 2 (DoP) returns its request_id so the existing poll loop handles it.
 */
export async function startTextToVideoJob(
  c: HiggsfieldCreds,
  p: { prompt: string; t2iModel: string; i2vModel: string; aspectRatio: string },
): Promise<{ providerJobId: string; stillUrl: string; stage1ModelId: string }> {
  // Stage 1 — Soul T2I (synchronous wait)
  const t2iRequestId = await submitJob(c, p.t2iModel, {
    prompt:        p.prompt,
    aspect_ratio:  p.aspectRatio,
    resolution:    '720p',
  })
  const completed = await pollUntilDone(c, t2iRequestId)
  const images    = completed?.['images'] as Array<{ url?: string }> | undefined
  const stillUrl  = images?.[0]?.url ?? null
  if (!stillUrl) throw { code: 'provider_error', message: 'T2V stage 1 (Soul) returned no image.' }

  // Stage 2 — DoP I2V (returns request_id, the existing poll loop handles it)
  const i2vRequestId = await submitJob(c, p.i2vModel, {
    image_url: stillUrl,
    prompt:    p.prompt,
    duration:  5,
  })
  return { providerJobId: i2vRequestId, stillUrl, stage1ModelId: p.t2iModel }
}
```

### 4b. Wire it into `daemon/src/media/mediaService.ts`

Locate the existing `startVideoJob` dispatcher. Add a parallel branch that detects `kind === 't2v'`:

```ts
// Inside the route that the UI calls for video generation:
if (mode === 't2v' && provider === 'higgsfield') {
  const { providerJobId, stillUrl, stage1ModelId } = await higgsfield.startTextToVideoJob(creds, {
    prompt:       body.prompt,
    t2iModel:     body.t2iModel  ?? 'higgsfield-ai/soul/standard',
    i2vModel:     body.i2vModel  ?? 'higgsfield-ai/dop/lite',
    aspectRatio:  body.aspectRatio ?? '16:9',
  })
  // Persist the still URL on the job row so the UI can show stage 1 preview
  this.store.updateJob(jobId, { stillUrl, stage1ModelId, stage: 2 })
  return { jobId, providerJobId }
}
```

Schema delta on `mediaStore.ts` (mirror the daemon migration pattern used for VentureFlow stage columns):

```sql
ALTER TABLE media_jobs ADD COLUMN stillUrl TEXT;
ALTER TABLE media_jobs ADD COLUMN stage1ModelId TEXT;
ALTER TABLE media_jobs ADD COLUMN stage INTEGER DEFAULT 1;
```

Add corresponding fields to the `MediaJob` interface and the `rowToJob` mapper.

### 4c. Unblock the UI — `src/views/FlowCreate.jsx`

Replace lines 102-114:

```diff
- // All i2v models — Higgsfield API
- const VIDEO_I2V_MODELS = [
+ const VIDEO_I2V_MODELS = [
    { id: 'higgsfield-ai/dop/lite',                    label: 'DoP Lite',     sublabel: 'fast',    default: true },
    { id: 'higgsfield-ai/dop/standard',                label: 'DoP Standard', sublabel: 'quality'               },
    { id: 'higgsfield-ai/dop/turbo',                   label: 'DoP Turbo',    sublabel: 'fastest'               },
    { id: 'bytedance/seedance/v1/pro/image-to-video',  label: 'Seedance Pro', sublabel: 'premium'               },
  ]

- // No pure T2V on Higgsfield — kept as alias to i2v list so the mode toggle still works
- // (VideoPanel hides T2V tab for Higgsfield)
- const VIDEO_T2V_MODELS = VIDEO_I2V_MODELS
+ // Higgsfield T2V is delivered as a chained Soul→DoP job on the daemon.
+ // The label tells the user this is a 2-stage flow before they commit credits.
+ const VIDEO_T2V_MODELS = [
+   { id: 'higgsfield-ai/soul/standard+dop/lite',     label: 'Soul + DoP Lite',     sublabel: '2-stage · fast',    default: true },
+   { id: 'higgsfield-ai/soul/standard+dop/standard', label: 'Soul + DoP Standard', sublabel: '2-stage · quality'             },
+ ]
```

Find the existing `supportsT2V = false` (or equivalent) flag and flip it to `true` for Higgsfield. When the user clicks Generate in T2V mode, split the combined model id on `+` and POST `{ mode: 't2v', t2iModel, i2vModel, prompt, aspectRatio }`.

### 4d. Two-step progress indicator

In the existing video job card (search for "Generating" + `Shimmer` in `FlowCreate.jsx`), surface the `stage` field returned from the daemon:

```jsx
<div className="flex items-center gap-2 text-[11px] text-white/55">
  <span className={job.stage >= 1 ? 'text-emerald-400' : ''}>① Generating still</span>
  <span className="text-white/20">→</span>
  <span className={job.stage >= 2 ? 'text-emerald-400' : ''}>② Animating</span>
</div>
{job.stillUrl && job.stage === 2 && (
  <img src={job.stillUrl} className="rounded-lg w-full opacity-70" alt="Stage 1 preview" />
)}
```

### 4e. Fallback for tmpfiles.org outages

`daemon/src/media/imageUpload.ts` is single-host. Add a 0x0.st fallback before throwing:

```ts
async function uploadToZeroXZeroSt(buf: Buffer, ext: string): Promise<string> {
  const fd = new FormData()
  fd.append('file', new Blob([buf]), `up.${ext}`)
  const res = await fetch('https://0x0.st', {
    method: 'POST',
    headers: { 'User-Agent': 'FlowAgent/1.0 (https://flowagent.app)' },  // 0x0 rejects empty UA
    body: fd,
  })
  if (!res.ok) throw new Error(`0x0.st upload failed (HTTP ${res.status})`)
  return (await res.text()).trim()
}

// In ensurePublicImageUrl, wrap the tmpfiles call:
try {
  return await uploadToTmpfiles(buf, ext)
} catch (e1) {
  console.warn('[imageUpload] tmpfiles failed, trying 0x0.st', e1)
  return await uploadToZeroXZeroSt(buf, ext)
}
```

---

## Item 5 — Flow Trade: ticker + progress bar + viewport-gated cards

### Root cause confirmed on `49bbc8b`

`src/flow-trade/SignalCard.jsx:22` fires `useEffect → streamChat` on mount **for every signal card**. `SignalFeed.jsx:316,336` renders them in an unbounded `grid auto-fill`. With 30 active signals, that's 30 concurrent Ollama streams to `llama3.2:3b` → page stalls until the queue drains.

### 5a. Build a viewport-gate hook — `src/hooks/useInView.js` (new)

```js
// src/hooks/useInView.js
// IntersectionObserver hook. Returns [ref, inView]. Latches to `true` once
// visible so we don't tear down a streaming LLM call when the user scrolls away.
import { useEffect, useRef, useState } from 'react'

export function useInView({ rootMargin = '200px 0px', threshold = 0, once = true } = {}) {
  const ref = useRef(null)
  const [inView, setInView] = useState(false)

  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') {
      setInView(true) // SSR / unsupported → assume visible
      return
    }
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true)
          if (once) obs.disconnect()
        } else if (!once) {
          setInView(false)
        }
      },
      { rootMargin, threshold },
    )
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [rootMargin, threshold, once])

  return [ref, inView]
}
```

`rootMargin: '200px 0px'` pre-warms the next row before it scrolls into view (avoids visible pop).

### 5b. Gate `SignalCard`'s LLM call — `src/flow-trade/SignalCard.jsx`

```diff
- import { useEffect, useState, memo } from 'react'
+ import { useEffect, useState, memo } from 'react'
+ import { useInView } from '../hooks/useInView.js'
  ...
- function useRecommendation(signal) {
+ function useRecommendation(signal, enabled) {
    const [rec, setRec] = useState('')

    useEffect(() => {
+     if (!enabled) return
      if (signal.status !== 'active') return
      const ctrl = new AbortController()
      ...
-   }, [signal.id, signal.status])
+   }, [signal.id, signal.status, enabled])

    return rec
  }

  export const SignalCard = memo(function SignalCard({ signal, ... }) {
+   const [cardRef, inView] = useInView({ rootMargin: '300px 0px' })
    ...
-   const rec = useRecommendation(signal)
+   const rec = useRecommendation(signal, inView)
    ...
    return (
      <>
      ...
-     <article onClick={...} className={...}>
+     <article ref={cardRef} onClick={...} className={...}>
```

While `!inView`, render a tiny placeholder where `rec` would go so layout doesn't shift:

```jsx
{isActive && !rec && inView && <div className="text-[11px] text-white/30 italic">Analysing…</div>}
{isActive && !rec && !inView && <div className="h-[16px]" />} {/* layout placeholder */}
```

### 5c. Page progress bar — `src/components/ui/PageProgressBar.jsx` (new)

Indeterminate-then-finish bar tuned for the visible cards' first paint:

```jsx
// src/components/ui/PageProgressBar.jsx
// Top-of-page progress bar. Eases 0→85% while `loading` is true (asymptotic),
// snaps to 100% and fades when loading flips false. Glass/teal brand match.
import { useEffect, useRef, useState } from 'react'

export function PageProgressBar({ loading, color = 'var(--color-topic)' }) {
  const [pct, setPct]   = useState(0)
  const [show, setShow] = useState(false)
  const raf = useRef(0)

  useEffect(() => {
    if (loading) {
      setShow(true)
      setPct(0)
      const start = performance.now()
      const tick = (now) => {
        const t = (now - start) / 1000
        // Asymptote to 85%: 1 - e^-0.6t
        setPct(85 * (1 - Math.exp(-0.6 * t)))
        raf.current = requestAnimationFrame(tick)
      }
      raf.current = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(raf.current)
    }
    // loading → false: finish and fade
    setPct(100)
    const t = setTimeout(() => setShow(false), 320)
    return () => clearTimeout(t)
  }, [loading])

  if (!show) return null
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: 2, zIndex: 50,
        background: 'rgba(255,255,255,0.04)',
        opacity: pct === 100 ? 0 : 1,
        transition: 'opacity 280ms ease',
      }}
    >
      <div style={{
        height: '100%', width: `${pct}%`,
        background: `linear-gradient(90deg, transparent, ${color}, ${color})`,
        boxShadow: `0 0 10px ${color}66`,
        transition: 'width 180ms ease',
      }} />
    </div>
  )
}
```

Wire into `src/views/FlowTrade.jsx` and `src/flow-trade/SignalFeed.jsx`: drive `loading` from the existing `loading && tasks.length === 0` style checks already in place.

### 5d. Ticker component — `src/flow-trade/Ticker.jsx` (new)

Marquee strip across the top of FlowTrade. 15s refresh against a new daemon endpoint:

```jsx
// src/flow-trade/Ticker.jsx
import { useEffect, useState } from 'react'
import { TrendingUp, TrendingDown } from 'lucide-react'

const REFRESH_MS = 15_000

export function Ticker({ symbols }) {
  const [quotes, setQuotes] = useState({})
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (!symbols?.length) return
    let cancelled = false
    const fetchOnce = async () => {
      try {
        const res = await fetch(`/flow-trade/quotes/snapshots?symbols=${symbols.join(',')}`)
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) setQuotes(data)
      } catch { /* network blip – keep last quotes */ }
    }
    fetchOnce()
    const id = setInterval(fetchOnce, REFRESH_MS)
    return () => { cancelled = true; clearInterval(id) }
  }, [symbols?.join(',')])

  if (!symbols?.length) return null

  return (
    <div
      className="overflow-hidden border-b border-white/[0.05] relative"
      style={{ height: 32, background: 'rgba(0,0,0,0.35)' }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="absolute inset-y-0 flex items-center gap-6 whitespace-nowrap will-change-transform"
        style={{
          animation: `tickerScroll ${Math.max(20, symbols.length * 4)}s linear infinite`,
          animationPlayState: paused ? 'paused' : 'running',
          paddingLeft: '100%',
        }}
      >
        {[...symbols, ...symbols].map((sym, i) => {  // duplicate for seamless loop
          const q   = quotes[sym]
          const pct = q?.changePct ?? null
          const up  = pct != null && pct >= 0
          return (
            <span key={`${sym}-${i}`} className="flex items-center gap-1.5 text-[12px]">
              <span className="font-semibold text-white/85">{sym}</span>
              <span className="text-white/55">{q?.price != null ? `$${q.price.toFixed(2)}` : '—'}</span>
              {pct != null && (
                <span className={`flex items-center gap-0.5 ${up ? 'text-emerald-400' : 'text-red-400'}`}>
                  {up ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                  {up ? '+' : ''}{pct.toFixed(2)}%
                </span>
              )}
            </span>
          )
        })}
      </div>
      <style>{`@keyframes tickerScroll { from { transform: translateX(0); } to { transform: translateX(-50%); } }`}</style>
    </div>
  )
}
```

Insert above `<SignalFeed>` in `src/views/FlowTrade.jsx:337`:

```diff
  <div className="flex-1 min-w-0 overflow-y-auto p-4">
+   <Ticker symbols={tickerSymbols} />
    <SignalFeed isBlocked={isBlocked} refreshTick={refreshTick} watchlistSymbols={watchlistSymbols} />
  </div>
```

Compute `tickerSymbols` as the union of: watchlist + active position symbols + active signal symbols (dedup, cap 30).

### 5e. Daemon snapshot endpoint — `daemon/src/flow-trade/index.ts`

Mirror the existing `/flow-trade/alpaca/bars/:symbol` pattern (line 299):

```ts
app.get('/flow-trade/quotes/snapshots', async (req, reply) => {
  if (!requireAuth(req, reply)) return
  if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
  try {
    const { symbols } = req.query as { symbols?: string }
    if (!symbols) return reply.code(400).send({ error: 'symbols required (comma-separated)' })
    const cleaned = symbols.split(',').map(s => s.trim().toUpperCase()).filter(Boolean).slice(0, 30)
    if (cleaned.length === 0) return reply.send({})
    const data = await this.alpacaFetch(
      `/v2/stocks/snapshots?symbols=${cleaned.join(',')}&feed=iex`,
      { base: 'https://data.alpaca.markets' },
    )
    // Reshape Alpaca snapshot → { SYM: { price, changePct } }
    const out: Record<string, { price: number; changePct: number } > = {}
    for (const sym of cleaned) {
      const snap = data?.[sym]
      const last = snap?.latestTrade?.p ?? snap?.minuteBar?.c
      const prev = snap?.prevDailyBar?.c
      if (last != null && prev) {
        out[sym] = { price: last, changePct: ((last - prev) / prev) * 100 }
      }
    }
    return out
  } catch (e: any) { return reply.code(502).send({ error: e.message }) }
})
```

> **Cache:** add a tiny in-memory cache keyed by symbols-string, TTL 10s. Snapshot calls are billed and 30 cards refreshing every 15s = no need to hammer Alpaca per client tab.

### 5f. Make this the standard pattern

Once shipped, repeat the `useInView` gate on every list view that mounts an LLM/HTTP call per row:

| View | File | Per-row call |
|---|---|---|
| Briefs | `src/views/Briefs.jsx` | Summary generation |
| Discover | `src/views/Discover.jsx` | Topic enrichment |
| Topic | `src/views/Topic.jsx` | Per-source summary |
| ContentDrafts (when populated) | `src/views/ContentDrafts.jsx` | None today — keep clean |

Audit checklist:
```bash
grep -rn "useEffect.*streamChat\|useEffect.*fetch\b" src/ --include="*.jsx" | grep -v "useInView"
```

Each hit is a candidate for viewport gating.

---

## §6 — Recommended ship order

| Step | Files touched | Risk | Time |
|---|---|---|---|
| 1. `useInView` hook + gate `SignalCard` LLM call | `hooks/useInView.js`, `flow-trade/SignalCard.jsx` | Low | 45m |
| 2. `PageProgressBar` + wire into FlowTrade/SignalFeed | `components/ui/PageProgressBar.jsx`, 2 wires | Low | 30m |
| 3. Daemon `/flow-trade/quotes/snapshots` + Ticker component + insert in FlowTrade | daemon route, `flow-trade/Ticker.jsx`, `views/FlowTrade.jsx` | Low | 1h |
| 4. ContextMap legend + copy fix | `components/memory/ContextMap.jsx` | None | 20m |
| 5. Flow Task rename + empty states | `views/FlowTask.jsx`, `flowtask/TaskToday.jsx`, `flowtask/TaskInbox.jsx` | None | 45m |
| 6. ContentDrafts empty state CTA | `views/ContentDrafts.jsx` | None | 30m |
| 7. T2V chain on daemon + UI unblock + two-step progress | `media/providers/higgsfield.ts`, `media/mediaService.ts`, `media/mediaStore.ts` (ALTER TABLE), `views/FlowCreate.jsx` | Medium (new flow, credit cost) | 2h |
| 8. 0x0.st fallback in `imageUpload.ts` | `media/imageUpload.ts` | Low | 20m |

**Total: ~6h focused work.** Item 7 is gated on §7 answer #1.

---

## §7 — Open questions for the user

1. **Higgsfield T2V** — surface the chained 2-stage nature explicitly (label "Soul + DoP Lite", show "① Generating still → ② Animating" progress) or hide it behind a single "Text to Video" model picker? Costs ~2× a single Higgsfield call. **Default in this spec: surface it explicitly.**
2. **Ticker symbols** — only the watchlist, or union with active positions + active signal symbols? **Default in this spec: union, capped at 30.**
3. **Workflow IDs** — confirm `wf_daily_brief`, `wf_repo_health`, `wf_linkedin_drafts`, `wf_linkedin_thought_leader`, `wf_instagram_post_builder`, `wf_brand_voice`, `wf_linkedin_carousel`, `wf_instagram_reel_script`, `wf_blog_outline` exist in the registry; if not, supply the correct slugs and Claude will swap them in.

---

## §8 — Anti-patterns reinforced (carry forward)

- **#37** Storage/client schema split → every client model field must land in server schema in same PR. *(VentureFlow stage columns — already fixed)*
- **#38** Provider `*_url` fields → never inline base64; upload first. *(Img→Video — already fixed)*
- **#39** **Never start an LLM/HTTP call on mount of a list-item component.** Gate on viewport visibility with `useInView`. *(this audit)*
- **#40** **Two-host fallback on any external upload dependency.** Single host = single point of failure for the whole feature. *(this audit — `imageUpload.ts`)*
- **#41** **When a provider has no native endpoint, surface the chain — don't hide it.** Cost transparency beats the surprise credit drain. *(this audit — Higgsfield T2V)*

---

## §9 — File index for Claude

```
NEW
  src/hooks/useInView.js
  src/components/ui/PageProgressBar.jsx
  src/flow-trade/Ticker.jsx

EDIT
  src/components/memory/ContextMap.jsx          §1
  src/views/FlowTask.jsx                        §2a
  src/components/flowtask/TaskToday.jsx         §2b
  src/components/flowtask/TaskInbox.jsx         §2c
  src/views/ContentDrafts.jsx                   §3
  src/views/FlowCreate.jsx                      §4c, §4d
  src/flow-trade/SignalCard.jsx                 §5b
  src/views/FlowTrade.jsx                       §5d insertion point
  daemon/src/media/providers/higgsfield.ts      §4a
  daemon/src/media/mediaService.ts              §4b
  daemon/src/media/mediaStore.ts                §4b schema
  daemon/src/media/imageUpload.ts               §4e fallback
  daemon/src/flow-trade/index.ts                §5e new route
```
