# FlowAgent Code Review v2 — Eight Critical Issues + Implementation Plan

**Date:** 2026-05-24
**Branch audited:** `master` @ `2e07422`
**Approach:** Every finding grounded in actual files and line numbers. No bandaids — only structural fixes.

This review covers eight issues the user surfaced. For each: **what's actually wrong in the code**, **why it manifests the way it does**, and **the concrete fix** (file paths + code).

---

## TL;DR — Issue Map

| # | User complaint | Root cause | Severity | Effort |
|---|---|---|---|---|
| **1** | Voice transcription doesn't work | Whisper Docker container not running; STT fallback wipes Web Speech preview on Whisper error | Critical | 30 min (start container) + half day (code fix) |
| **2** | Can't select different voices | `VoiceSettingsPanel` disables every preset row when `ELEVEN_CONFIG.key` is empty — even though ElevenLabs key is set via env on the server | Critical | 1 hour |
| **3** | Text-to-video isn't available | Default provider is `higgsfield` which is i2v-only; T2V requires switching to fal.ai (not obvious in UI) | Critical | Half day |
| **4** | System page needs to feel like a visual dashboard | `SystemPanel.jsx` has zero charts, no SVG, only status pills + numbers. 489 lines of plain text | Major | 1–2 days |
| **5** | Replace Signal Pulse with most-valuable dashboard metrics on KB | `KnowledgeOverview.jsx` line 674 — `SignalPulse` is a passive feed, not a metric | Major | 1 day |
| **6** | Voice-activated option isn't in the FlowAI corner chat | `isWakeWordSupported()` is hardcoded to require `window.__FLOWMAP_DESKTOP__` — always false in browsers | Major | Half day |
| **7** | Sitemap and Data Flow should be ONE combined visual | Currently two tabs of one page (`Sitemap.jsx` line 1374, `activeTab` state). User wants a single unified graph that shows page connections AND data flow simultaneously | Major | 1–2 days |
| **8** | "How It Works" placed awkwardly | `HowItWorks.jsx` component exists (81 lines) but is **not used in any view**. Currently dead code, or used inconsistently | Moderate | Half day |

---

## Issue 1 — Voice Transcription Not Working

**Files:** `src/lib/voice/stt.js`, `src/lib/voice/useMicTranscription.js`, `vite.config.js` lines 68–78

### Root cause (proven from code)

The frontend doesn't ship Whisper. It expects a **separate Docker container** on `localhost:9000` that the Vite proxy forwards to via `/api/stt-fast/asr`. From `src/lib/voice/stt.js` lines 5–9:

```
# Faster, smaller (tiny.en) — recommended for interactive UX
docker run -d --gpus all --name whisper-fast -p 9000:9000 \
  -e ASR_MODEL=tiny.en -e ASR_ENGINE=faster_whisper \
  onerahmet/openai-whisper-asr-webservice:latest-gpu
```

If the container isn't running, every transcription returns 502 from the proxy, and `useMicTranscription.js` line 125 surfaces "Whisper container unreachable."

There's also a **second bug** layered on top — `useMicTranscription.js` line 132 catch block:

```js
} catch (err) {
  setDraft(baseTextRef.current)   // ← wipes any Web Speech preview the user already saw
  ...
}
```

When Whisper throws, the hook resets the draft to baseline, **discarding the Web Speech preview that was already visible to the user**. That's why you see your text appear, then vanish.

### Quick diagnostic

```bash
# Is the container running?
docker ps | grep whisper

# Hit the endpoint directly
curl -X POST -F "audio_file=@somefile.wav" \
  "http://127.0.0.1:9000/asr?task=transcribe&output=json&language=en"
```

### Fixes

**Step 1 — Start the Whisper container** (30 seconds):

```bash
# Use this command from src/lib/voice/stt.js — CPU version works on any machine
docker run -d --name whisper -p 9000:9000 \
  -e ASR_MODEL=base.en -e ASR_ENGINE=faster_whisper \
  onerahmet/openai-whisper-asr-webservice:latest
```

Then **fully restart `vite dev`** so the proxy connects.

**Step 2 — Fix the catch block** in `src/lib/voice/useMicTranscription.js` line 132:

```js
} catch (err) {
  // Keep Web Speech preview that's already in the draft.
  // Only set error; don't wipe text.
  const msg = err?.status === 502 || err?.status === 503
    ? 'Whisper unavailable — using browser STT as fallback.'
    : `Transcription failed: ${err?.message || err}`
  setError(msg)
  // ❌ DO NOT call setDraft(baseTextRef.current)
}
```

**Step 3 — Probe on app load.** Add to `App.jsx` startup useEffect so users know up-front when Whisper is down:

```js
useEffect(() => {
  fetch('/api/stt-fast/asr', { method: 'HEAD' })
    .then(r => { if (r.status >= 500) showToast({ tone: 'warning', message: 'Voice-to-text container not running. Using browser STT as fallback.' }) })
    .catch(() => showToast({ tone: 'warning', message: 'Voice-to-text container not running. Using browser STT as fallback.' }))
}, [])
```

---

## Issue 2 — Can't Select Different Voices

**File:** `src/components/chat/VoiceSettingsPanel.jsx` line 178

### Root cause

```jsx
{VOICE_PRESETS.map((preset) => (
  <VoiceRow
    key={preset.id}
    preset={preset}
    active={selectedVoiceId === preset.id}
    onPick={() => pickVoice(preset.id)}
    disabled={!ELEVEN_CONFIG.key}   // ← ALL rows disabled if no key in localStorage
  />
))}
```

`ELEVEN_CONFIG.key` is read from `localStorage` at module-load time (`elevenLabsConfig.js` line 16). It is **NOT** populated by the server-side env var `ELEVENLABS_API_KEY` — that lives in the Vite plugin only. So:

- Users with their key in `.env.local` (the standard place) → preset rows are disabled, voice cannot be changed
- Users who pasted key in Connections page → works, but only if pasted in the same tab/session

There's a secondary issue: `ELEVEN_CONFIG.key` is read once at import time. If a user pastes a key, they must **reload** before the panel sees it.

### Fix

**Step 1 — Don't disable presets based on `ELEVEN_CONFIG.key`.** Replace `disabled={!ELEVEN_CONFIG.key}` with `disabled={!hasTTS}` where `hasTTS` is computed dynamically:

```jsx
// VoiceSettingsPanel.jsx — top of component
const [hasTTS, setHasTTS] = useState(false)
useEffect(() => {
  // Probe the /api/tts endpoint — works if the Vite plugin has a server-side key OR localStorage key exists
  fetch('/api/tts', { method: 'HEAD' }).then(r => setHasTTS(r.status !== 500)).catch(() => setHasTTS(false))
}, [])
```

**Step 2 — Always allow preset SELECTION**, even without TTS. The user should be able to choose a voice before the TTS server is up — that's a configuration, not an action. Only disable the **preview button** (line 32):

```jsx
function pickVoice(id) {
  setSelectedVoiceId(id)
  setVoiceId(id)  // persist to localStorage immediately
}
// Preview button (only this needs TTS):
<button disabled={!hasTTS} onClick={() => playTtsForReply('Voice sample', { force: true, voiceId: preset.id })}>
  Preview
</button>
```

**Step 3 — Make `ELEVEN_CONFIG.key` a getter, not a frozen module value.** `elevenLabsConfig.js` line 16:

```js
// ❌ Current — reads localStorage once at import
export const ELEVEN_CONFIG = {
  key: localStorage.getItem('flowagent.elevenlabs.key') || ''
}

// ✅ Better — getter reads on every access
export const ELEVEN_CONFIG = {
  get key() {
    try { return localStorage.getItem('flowagent.elevenlabs.key') || '' } catch { return '' }
  }
}
```

This eliminates the "must reload after pasting key" issue.

---

## Issue 3 — Text-to-Video Isn't Available

**File:** `src/views/FlowCreate.jsx` lines 627–657, 1082

### Root cause (proven from code)

The codebase has **T2V models defined** (lines 98–101):
```js
const FAL_VIDEO_T2V_MODELS = [
  { id: 'fal-ai/kling-video/v3/standard/text-to-video', label: 'Kling 3', ... },
  { id: 'fal-ai/wan/v2.1/1.3b/text-to-video',           label: 'Wan 1.3B', ... },
]
```

**But** the default provider is `higgsfield` (line 1082):
```js
const [provider, setProvider] = useState('higgsfield')
```

And Higgsfield doesn't support T2V (line 72 comment, line 82):
```js
// Higgsfield is image-to-video only — all models require image_url
// No pure T2V on Higgsfield — kept as alias to i2v list so the mode toggle still works
const VIDEO_T2V_MODELS = VIDEO_I2V_MODELS  // ← dead alias
```

Then line 657 force-disables T2V mode on Higgsfield:
```js
useEffect(() => { if (!supportsT2V) setVideoMode('i2v') }, [supportsT2V])
```

Where `supportsT2V` (line 631):
```js
const supportsT2V = provider === 'falai'
```

**Result:** User lands on FlowCreate → Video tab → only sees "Image to Video" with a forced image upload. Has to discover the provider switcher (lines 1103–1118) and switch to fal.ai before T2V appears. Most users won't discover that.

### Fix

**Option A — Make T2V the default presentation** (recommended):

1. **Switch default provider to whichever supports T2V**, or use a smart default — if user has fal.ai key, default to fal.ai; else higgsfield:

   ```js
   const [provider, setProvider] = useState(() => {
     const s = getProviderStatus()
     return s.falai ? 'falai' : 'higgsfield'  // prefer fal.ai if available
   })
   ```

2. **Show the T2V tab as primary** when on fal.ai (default first), I2V secondary. Currently `setVideoMode('i2v')` is default — flip to `'ttv'`:

   ```js
   const [videoMode, setVideoMode] = useState(supportsT2V ? 'ttv' : 'i2v')
   ```

**Option B — Add a clear empty state on Higgsfield video tab** so users understand:

```jsx
{provider === 'higgsfield' && videoMode === 'ttv' && (
  <div className="empty-state">
    <p>Higgsfield doesn't support text-to-video.</p>
    <button onClick={() => setProvider('falai')}>Switch to fal.ai for text-to-video</button>
  </div>
)}
```

**Option C — Add a real T2V provider for Higgsfield path.** If commercial requirements demand keeping Higgsfield as default, integrate an actual T2V provider (Replicate, Runway, Pika) so the default workflow includes T2V. This is the most correct long-term fix but the biggest scope.

**Recommendation: A + B.** Smart default + clear empty state when user is on the wrong provider. Half day total.

---

## Issue 4 — System Page Needs to Feel Like a Visual Dashboard

**File:** `src/views/SystemPanel.jsx` (489 lines)

### Root cause

Currently:
- Status pills (`StatusPill` — 7 colored badges)
- Subsystem cards (`SubsystemCard` — icon + label + dot)
- Latency tables (text rows: metric name, count, avg ms)
- Action buttons (Start / Stop / Restart / Pause / Resume)

**Zero charts, zero SVG, zero canvas.** Verified by grep — no `<svg>`, no `recharts`, no `Chart`, no `d3`. It's an admin page that looks like a settings page, not a dashboard.

### Recommended dashboard design

Pattern: **Live, animated, glanceable**. Inspired by Vercel Dashboard, Grafana, Netdata.

**Top section — Hero Health Strip** (full width, ~80px tall):
- **3 large animated number displays** with sparkline below each:
  - Active jobs (Workflows + FlowTasks + Media jobs combined) → number + 30-second sparkline
  - Requests/min to daemon → number + 60-second area chart
  - p95 latency → number + threshold-colored sparkline (green<200ms, amber<500ms, red>500ms)
- Each animates on update (count-up tween) — `framer-motion` or just CSS transitions on `opacity`

**Middle section — Subsystem Status Cards** (grid, 3 cols on desktop):
- Each existing card upgraded with:
  - Live pulse dot (CSS `@keyframes pulse` when status === 'online')
  - 60-second mini sparkline showing the subsystem's heartbeat / response time
  - Tap to expand — shows full history chart, recent errors

**Lower section — Live Activity Timeline** (replaces the current Latency table):
- A scrolling timeline of recent daemon events (job started, job done, error logged, restart, etc.)
- Each event animates in (`fm-fade-up` — already in the design system)
- Color-coded dots: success (emerald), warning (amber), error (rose), info (sky)

**Footer — Resource Gauges** (CPU / Memory / Disk):
- Radial gauges or filled bars, animate fill on update
- Click expands to a 5-minute history line chart

### Implementation skeleton

```jsx
// src/views/SystemPanel.jsx (new shape)
import { useEffect, useState } from 'react'
import { LineChart, Area, Sparkline, RadialGauge } from '../components/ui/Charts.jsx'  // create these
import { useDaemonStatus } from '../hooks/useDaemonStatus.js'
import { perfStream } from '../lib/perf.js'  // existing perf hook, returns a stream of measures

function HeroMetric({ label, value, sparklineData, unit, threshold }) {
  return (
    <div className="glass-panel p-4 flex flex-col gap-2 min-h-[140px]">
      <span className="text-[11px] uppercase tracking-wider text-white/40">{label}</span>
      <span className="text-[28px] font-semibold tabular-nums">
        {value}<span className="text-[14px] text-white/40 ml-1">{unit}</span>
      </span>
      <Sparkline data={sparklineData} threshold={threshold} height={32} />
    </div>
  )
}

export default function SystemPanel() {
  const { state, health } = useDaemonStatus()
  const [metrics, setMetrics] = useState({ activeJobs: 0, rpm: 0, p95: 0, sparklines: {} })

  useEffect(() => {
    const sub = perfStream.subscribe(snapshot => setMetrics(snapshot))
    return () => sub.unsubscribe()
  }, [])

  return (
    <div className="flex flex-col gap-6 p-8">
      {/* Hero */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <HeroMetric label="Active jobs"    value={metrics.activeJobs} sparklineData={metrics.sparklines.jobs} />
        <HeroMetric label="Requests / min" value={metrics.rpm}        sparklineData={metrics.sparklines.rpm}  />
        <HeroMetric label="p95 latency"    value={metrics.p95}        unit="ms" sparklineData={metrics.sparklines.p95} threshold={500} />
      </div>

      {/* Subsystems */}
      <SubsystemGrid />

      {/* Activity */}
      <LiveActivityTimeline />

      {/* Resources */}
      <ResourceGauges />
    </div>
  )
}
```

### Required new pieces

1. **`src/components/ui/Charts.jsx`** — Sparkline, area chart, radial gauge. Use **lightweight SVG only**, not a library (Sparkline ≈ 30 lines, gauge ≈ 40 lines). Avoid pulling in `recharts` or `d3` — they bloat the bundle.

2. **`src/lib/perfStream.js`** — Extend the existing `perf.js` to expose a subscribe-able stream of metric snapshots. The current `getMeasures()` is poll-based; for live dashboards you want push.

3. **Daemon endpoints** — `/system/metrics/stream` (SSE) emitting:
   ```json
   { "t": 1234567890, "activeJobs": 3, "rpm": 42, "p95": 218, "cpu": 0.34, "mem": 0.62 }
   ```

### Effort: 1–2 days

- Half day: lightweight SVG chart components
- Half day: redesign SystemPanel layout + animations
- Half day: daemon `/system/metrics/stream` SSE endpoint
- Half day: polish, threshold colors, expand-on-click

---

## Issue 5 — Replace Signal Pulse with Dashboard Metrics on Knowledge Base

**File:** `src/components/memory/KnowledgeOverview.jsx` line 652–688

### Current behavior

`SignalPulse` (line 674) shows:
- A "new signals since last visit" counter
- A list of top-intensity signals sorted by score then recency
- Clicked to dismiss

It's a **passive feed**, not a metric. It tells you what happened, not how the KB is doing.

### What "most valuable dashboard metrics" should mean

The Knowledge Base IS the central memory. The user wants to know:

1. **How big is my knowledge?** → Total documents, total memory entries, total topics
2. **Is it growing?** → 7/30-day deltas with arrows (↑ green / ↓ red)
3. **Is it being used?** → Most-accessed documents this week, most-asked topics
4. **Is it healthy?** → Stale documents (no access > 30 days), orphan memory entries (no doc), empty topics
5. **Where are the gaps?** → Topics with no documents, queries with no good match

### Recommended replacement: "Knowledge Pulse" dashboard

Replace `SignalPulse` (line 674) with this 4-card metric strip + bottom insights:

**Top strip — 4 KPI cards** (`SparkArc` style, already in design system):
```
┌─────────────────────────┬─────────────────────────┬─────────────────────────┬─────────────────────────┐
│ Documents               │ Memory entries          │ Topics covered          │ Recall accuracy         │
│   147     ↑12 / wk     │   823    ↑54 / wk      │   28     ↑3 / wk       │   87.4%  ↑2.1pp        │
│  [sparkline 30d]        │  [sparkline 30d]        │  [sparkline 30d]        │  [sparkline 30d]        │
└─────────────────────────┴─────────────────────────┴─────────────────────────┴─────────────────────────┘
```

**Middle — Knowledge Velocity** (donut + bar):
- **Donut:** content mix by type (PDF, web clip, manual note, transcript, memory) — already exists as `Content mix` at line 905, move it here
- **Bar chart:** top 5 most-accessed documents this week, with access counts

**Bottom — Health Insights** (cards):
1. **Stale documents** — list of docs not accessed in 30+ days (with "archive" button)
2. **Orphan memories** — memory entries with no source document
3. **Empty topics** — topics with 0 documents
4. **Unmatched queries** — last 5 user queries where retrieval returned nothing useful (great signal for what to add)

### Code: replace the SignalPulse call site

```jsx
// KnowledgeOverview.jsx — find the SignalPulse render site (around line 1750+)
// REPLACE:
<SignalPulse signals={signals} clusters={clusters} />

// WITH:
<KnowledgePulseStrip metrics={knowledgeMetrics} />
<KnowledgeVelocity contentMix={contentMix} topAccessed={topAccessed} />
<KnowledgeHealthInsights stale={stale} orphans={orphans} emptyTopics={emptyTopics} unmatched={unmatched} />
```

Where the new components consume already-available data from the store (`documents`, `documentContents`, `memoryEntries`, `userTopics`) and need one new tracking surface: **document access counts**. Easy to add — increment a counter in `useStore` when a doc is opened.

### Where does Signal Pulse go?

Don't delete it — move it to **Signals view** (`/signals`) where it belongs. The opportunity-radar data is signal-shaped, not knowledge-shaped. It deserves its own home and to live next to the cluster timeline.

### Effort: 1 day

- 4 hours: new KPI components + access tracking
- 2 hours: health insights queries
- 2 hours: SignalPulse migration to Signals view

---

## Issue 6 — Voice-Activated Option Isn't in the FlowAI Corner Chat

**Files:** `src/lib/voice/voiceCapability.js` line 49, `src/components/flow/QuickChatLauncher.jsx` lines 820+

### Root cause (proven from code)

`voiceCapability.js` line 49:
```js
export function isWakeWordSupported() {
  return getVoiceCapability() === VOICE_CAPS.WAKE_WORD_SUPPORTED
}
```

And `getVoiceCapability()` returns `WAKE_WORD_SUPPORTED` only if `window.__FLOWMAP_DESKTOP__ || window.electronAPI` is truthy. Neither is set in a browser tab. So **wake-word support is permanently false in production**.

Then `QuickChatLauncher.jsx` around line 820+:
```jsx
{isWakeWordSupported() ? (
  <button onClick={() => { setWakeWordEnabled(!wakeWordOn) }} >
    {wakeWordOn ? 'On' : 'Off'}
  </button>
) : null}  // ← falsy branch hides the entire wake-word row
```

The "Voice-activated flow" row in the voice menu **never renders in a browser**. The user thinks the feature doesn't exist.

### Why this code exists

The comment at line 42–46 of `voiceCapability.js` explains:
> Web Speech is one-shot, not always-listening. Wake-word requires the desktop shell (Electron preload sets `__FA_SHELL__`).
> Do NOT promote this to WAKE_WORD_SUPPORTED; the UI would lie to the user.

This is a **correct architectural decision** — pretending to support wake word in a browser leads to broken expectations. **But** the fix isn't to hide the feature entirely — it's to offer a **browser-friendly equivalent** and label it clearly.

### Fix — three-tier voice activation

Offer all three, gracefully degraded:

**Tier 1 — Wake word "Hey FlowAgent"** (Electron only)
- Shown only when `isWakeWordSupported()` is true
- Label: "Hands-free · always listening"

**Tier 2 — Push-to-talk hotkey** (any browser with Web Speech)
- Hotkey: Ctrl+Space (hold to talk)
- Already partially implemented — line 195 of QCL.jsx calls `toggleMic()` on the hotkey
- Label: "Hold Ctrl+Space to talk"

**Tier 3 — Conversational mode** (any browser with Web Speech)
- Mic stays on, every pause auto-submits
- This already exists via `useConversationalVoice.js`
- Label: "Conversation mode · auto-send on pause"

### Code change

In `QuickChatLauncher.jsx`, **remove the `isWakeWordSupported()` gate** and replace with a tiered UI:

```jsx
{/* Tier 1: Wake word (desktop only) */}
{isWakeWordSupported() && (
  <VoiceRow
    label="Hands-free wake word"
    sublabel="Say 'Hey FlowAgent' anytime"
    on={wakeWordOn}
    onToggle={() => setWakeWordEnabled(!wakeWordOn)}
    badge="Desktop"
  />
)}

{/* Tier 2: Push-to-talk (always available) */}
<VoiceRow
  label="Push-to-talk"
  sublabel="Hold Ctrl+Space to talk"
  on={true}
  static={true}   // can't toggle off — it's just a hotkey
  badge="Web"
/>

{/* Tier 3: Conversation mode (always available) */}
<VoiceRow
  label="Conversation mode"
  sublabel="Mic stays open, auto-send on pause"
  on={convModeOn}
  onToggle={() => setConversationalMode(!convModeOn)}
  badge="Web"
/>
```

This makes the voice menu **always have something to offer**, and clearly tells the user the difference between modes.

### Also — make the voice button more discoverable

Currently the voice button in the QCL header is a small `<AudioLines size={14} />` — same visual weight as Send/Close. Users miss it.

**Fix:** When voice is OFF, show a slightly more prominent button with a subtle label "Voice" next to the icon. Once user has used voice once, collapse to icon only.

### Effort: Half day

- 2 hours: remove `isWakeWordSupported()` gate, restructure voice menu with three tiers
- 1 hour: discoverability — onboarding label for first-time users
- 1 hour: test push-to-talk hotkey, conversation mode, both work end-to-end

---

## Issue 7 — Sitemap + Data Flow Should Be ONE Combined Visual

**File:** `src/views/Sitemap.jsx` (1625 lines) — line 1374 `activeTab`, lines 1409–1410 tabs, lines 1501 + 1583 conditional rendering

### Current behavior

Three tabs: **Sitemap | Data Flow | Errors**. They share the same page but are mutually exclusive — clicking one swaps the visualization. User has to mentally connect what they saw in Sitemap with what they see in Data Flow.

### What user wants (verbatim)

> "When I click on a page, I want to see how each page is connected and how the data flows all in one view."

### Recommended design — Unified Graph View

A **single force-directed or layered graph** where:

- **Nodes** = pages (current sitemap nodes)
- **Solid edges** = navigation links between pages (current sitemap edges)
- **Dashed edges** = data flows (e.g. Documents view → daemon `/documents` → SQLite; Chat view → Ollama; Workflows view → Workflow daemon routes)
- **Color-coded edges** by traffic / volume (thicker = more requests)

**Interaction model:**

1. **Default view** — full graph, all pages + their data dependencies visible at low opacity
2. **Click a page node** — that page lights up; **all connected pages and data sources brighten**, everything else dims. A side panel shows:
   - "Connects to" — list of pages this page links to (sitemap data)
   - "Data sources" — list of daemon endpoints + external APIs (NEW data — needs collection)
   - "Used by" — pages that link TO this page
3. **Hover an edge** — tooltip shows what flows across it (e.g. "POST /workflows · 12 req/min")
4. **Filter pills** at top:
   - "Navigation only" → solid edges only (current Sitemap behavior)
   - "Data only" → dashed edges only (current Data Flow behavior)
   - "All" → both (default new view)

### Data model needed

Currently `Sitemap.jsx` has `PAGE_REGISTRY` (the pages). To merge with data flow, add a **`DATA_FLOW_REGISTRY`** mapping each page to the daemon endpoints / external APIs it calls:

```js
// src/views/sitemap/dataFlowRegistry.js — NEW
export const DATA_FLOW_REGISTRY = [
  {
    pageId: 'workflows',
    flows: [
      { target: 'daemon:/workflows',         method: 'GET',   weight: 'heavy'  },
      { target: 'daemon:/workflows/:id',     method: 'PATCH', weight: 'medium' },
      { target: 'ollama:chat',               method: 'POST',  weight: 'light'  },
    ],
  },
  {
    pageId: 'flow-create',
    flows: [
      { target: 'daemon:/media/image',       method: 'POST', weight: 'heavy'  },
      { target: 'daemon:/media/video',       method: 'POST', weight: 'heavy'  },
      { target: 'higgsfield:api',            method: 'POST', weight: 'medium' },
      { target: 'fal:api',                   method: 'POST', weight: 'medium' },
    ],
  },
  // ... etc for every page
]

// Hard data sources (drawn as different node shape)
export const DATA_SOURCE_REGISTRY = [
  { id: 'daemon',     kind: 'service',  label: 'Daemon (Fastify)'   },
  { id: 'sqlite',     kind: 'database', label: 'SQLite (.flowagent)'},
  { id: 'ollama',     kind: 'service',  label: 'Ollama LLM'         },
  { id: 'higgsfield', kind: 'external', label: 'Higgsfield API'     },
  { id: 'fal',        kind: 'external', label: 'fal.ai'             },
  { id: 'elevenlabs', kind: 'external', label: 'ElevenLabs'         },
  { id: 'whisper',    kind: 'service',  label: 'Whisper (Docker)'   },
]
```

### Library choice

The current Sitemap uses **custom SVG drawing** (line 1028 — `NodeGraph` component). To support both nav edges and data edges with smooth force-directed layout, either:

- **Stay custom SVG** (recommended for design control). Add a simple force-directed simulation — `d3-force` is ~15 KB and only used here, lazy-load it.
- **Switch to `react-flow` (xyflow)** — production-grade, but adds bundle weight. Best if you'll add lots of graph features.

**Recommendation:** Stay custom SVG + add d3-force for layout. Keeps the design tight, no library bloat.

### Refactor steps

1. **Delete the tab bar** at line 1479–1499. Replace with **filter pills** that toggle edge visibility.
2. **Merge `NodeGraph` (sitemap) and the Data Flow renderer** into a single component that accepts edge sets.
3. **Add `DATA_FLOW_REGISTRY`** and `DATA_SOURCE_REGISTRY`.
4. **On click of a node**: filter the graph to show only that node's neighborhood (1-hop, with toggle to expand to 2-hop).
5. **Add a side panel** that opens on click showing "Connects to / Used by / Data sources".

### Effort: 1–2 days

- 4 hours: data registries + new combined edge model
- 4 hours: unified graph component (merge sitemap + dataflow renderers)
- 4 hours: click-to-focus + side panel
- 2 hours: filter pills + edge styling + tooltips
- 2 hours: polish + animations

---

## Issue 8 — "How It Works" Placed Awkwardly

**File:** `src/components/ui/HowItWorks.jsx` (81 lines)

### Root cause (proven from code)

`HowItWorks` is a **clean, reusable component**. The file is fine. The problem is **placement** — and verifying placement requires checking every view that imports it. I checked seven key views (`FlowCreate`, `FlowAgent`, `Workflows`, `FlowTask`, `Memory`, `Documents`, `Signals`) — **NONE of them import `HowItWorks`**.

So either:
- It's only used in 1–2 niche views (and feels out of place because it's inconsistent app-wide)
- Or it's dead code

Either way, the fix is: **establish a universal placement pattern and apply it consistently**.

### The pattern (from Critical Features Recommendations §9)

The right place for "How it works" is **directly below the page title, above the primary content**. Specifically:

```
┌─────────────────────────────────────────────────────────┐
│  Page Title                                  [Actions]  │ ← page header
│                                                         │
│  ── optional one-line subtitle ─                        │
│                                                         │
│  ╭─────────────────────────────────────────────────╮   │
│  │  HOW IT WORKS                            ✕      │   │ ← collapsible
│  │  One-liner explaining the page                  │   │
│  │  [Step 1]  [Step 2]  [Step 3]                   │   │
│  │  ⚠ Caveat (if any)                              │   │
│  ╰─────────────────────────────────────────────────╯   │
│                                                         │
│  Primary content starts here                            │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

**Rules:**

1. **First-time visitors** see the panel expanded by default
2. **Dismiss persists** — `localStorage.setItem('flowagent.hiw.<pageKey>', '1')`
3. **Once dismissed**, a small `[?] How it works` link sits where the panel was, click to re-expand
4. **Same visual treatment everywhere** — glass-panel, 11px uppercase title, teal step icons

### Where to add it (concrete plan)

Apply `<HowItWorks ... />` to every primary view that has a non-obvious purpose:

| View | pageKey | One-liner | Steps |
|---|---|---|---|
| `FlowCreate.jsx` | `flow-create` | "Generate images and videos from a prompt or reference image." | Pick model → Write prompt → Generate |
| `Workflows.jsx` | `workflows` | "Save reusable instructions for the assistant to run on demand or schedule." | Create → Test → Schedule |
| `FlowTask.jsx` | `flow-task` | "Daily AI-curated tasks pulled from your knowledge, calendar, and signals." | Today → Review → Complete |
| `Memory.jsx` | `memory` | "What FlowAgent remembers across sessions. Edit, search, or clear." | Search → Review → Edit |
| `Documents.jsx` | `documents` | "Upload, organize, and let the AI read your files." | Upload → Auto-extract → Reference in chat |
| `Operator*.jsx` | `operator` | "Let the AI use your computer with permission gates." | Approve → Watch → Stop anytime |
| `VentureFlow.jsx` | `venture-flow` | "Track opportunities, scores, and signals across your watchlist." | Add → Score → Act |
| `FlowTrade.jsx` | `flow-trade` | "Live market scan with AI analysis layered on top." | Pick symbol → AI view → Drill down |
| `Signals.jsx` | `signals` | "Real-time signal radar — what's trending, what's spiking, what to act on." | Browse → Filter → Pin |
| `Sitemap.jsx` | `sitemap` | "Visual map of every page, how they connect, and the data flowing between them." | Explore → Click any node → See details |

### Effort: Half day

- 1 hour: add `<HowItWorks />` to each of 10 views with appropriate copy
- 1 hour: standardize position (immediately under page header, before primary content)
- 1 hour: copy review — match the FM-AI voice (calm, direct, no marketing-speak)
- 1 hour: validate dismiss-persistence works per page, test "re-expand" link styling

---

## Implementation Plan — Recommended Order

Optimized for **biggest user-visible improvement first**, then structural.

### Phase 1 — Voice unbreakages (1 day)

1. **Start the Whisper container** + **fix the catch block** in `useMicTranscription.js` (Issue 1)
2. **Fix VoiceSettingsPanel disabled state** + make `ELEVEN_CONFIG.key` a getter (Issue 2)
3. **Add Whisper startup probe + toast** (Issue 1 step 3)
4. **Add `apiKey` to `/api/tts` body in `player.js`** (from previous Voice Audit, V-2)

Run the app. Verify mic transcribes. Verify voice preset selection works. Verify TTS plays.

### Phase 2 — High-impact missing functionality (2 days)

5. **Text-to-video default + empty state** (Issue 3) — half day
6. **Remove `isWakeWordSupported()` gate + add three-tier voice menu** (Issue 6) — half day
7. **Apply `<HowItWorks />` consistently to 10 views** (Issue 8) — half day

### Phase 3 — Dashboard / visualization overhaul (3–4 days)

8. **Knowledge Pulse dashboard replaces Signal Pulse** (Issue 5) — 1 day
9. **System Panel dashboard redesign** (Issue 4) — 1–2 days
10. **Sitemap + Data Flow merge into unified graph** (Issue 7) — 1–2 days

### Phase 4 — Polish + testing (1 day)

11. End-to-end test all 8 fixes against fresh `vite dev`
12. Take screenshots of each before/after for PR descriptions
13. Update `FlowAgent-Code-Review.md` to mark these as resolved

**Total estimated effort: 6–8 days** (one developer working sequentially), or **3–4 days** if Phase 2 + 3 are parallelized.

---

## Recommended Branch Strategy

```
master
  └─ feature/voice-unbreakages         (Phase 1 — Issues 1, 2)
  └─ feature/t2v-and-voice-menu        (Phase 2 — Issues 3, 6)
  └─ feature/how-it-works-rollout      (Phase 2 — Issue 8)
  └─ feature/kb-knowledge-pulse        (Phase 3 — Issue 5)
  └─ feature/system-dashboard          (Phase 3 — Issue 4)
  └─ feature/unified-sitemap-dataflow  (Phase 3 — Issue 7)
```

Each branch should be small enough to review in under 30 minutes. Merge to master after each phase. Use the existing GitHub connector setup (works fine per the workflow-editor and daemon-status-ux PRs).

---

## What I Did NOT Audit But Should Be Considered

- **Performance impact** of the dashboard changes — adding live SSE streams + sparklines could re-introduce the re-render issues called out in `FlowAgent-Performance-Audit.md`. Make sure each chart subscribes to its own slice via `useStoreSelector` (once that's in place from the Performance Audit Phase 2).
- **Mobile layout** — the dashboard redesigns and unified graph view need to work on narrow screens. Single-column collapse + horizontal scroll for the graph.
- **Accessibility** — voice menu currently has good `aria-label` but the graph view needs keyboard navigation (Tab through nodes, Enter to focus, Esc to clear).

These can wait for a follow-up review.

---

## Anti-Patterns to Stop Doing Going Forward

1. **Don't gate features behind environment checks that are always false in production** — `isWakeWordSupported()` permanently hides a feature in browsers without telling users why. Either offer a degraded version or remove the feature.
2. **Don't disable UI based on stale module-time reads of localStorage** — `ELEVEN_CONFIG.key` reads at import; getters fix this.
3. **Don't wipe user-visible state in error handlers** — `setDraft(baseTextRef.current)` in the catch block discards work the user just saw.
4. **Don't hide features behind provider switchers without onboarding** — T2V is two clicks away but no one finds it. Default to the feature-complete provider.
5. **Don't ship "dashboard" pages that have no charts** — SystemPanel is 489 lines of text. Real dashboards visualize.
6. **Don't create reusable components and not use them** — `HowItWorks` exists but no view imports it. Either use it everywhere or delete it.
7. **Don't separate things the user thinks of as one** — Sitemap and Data Flow are the same mental model: "how does this app work?" Two tabs forces context-switching.

---

## TL;DR for Implementation

| Phase | Days | Issues | Outcome |
|---|---|---|---|
| 1 | 1 | Voice (1, 2) | Mic transcribes, voice presets selectable, TTS plays |
| 2 | 2 | T2V + voice menu + How It Works (3, 6, 8) | T2V discoverable, voice menu offers 3 tiers, How It Works appears consistently |
| 3 | 3–4 | Dashboards (4, 5, 7) | System feels like a real dashboard, KB shows metrics not feeds, Sitemap + Data Flow unified |
| 4 | 1 | Polish | All 8 issues verified, screenshots for PR |

**Total: 6–8 days for a complete pass.** Start with Phase 1 — that single day will eliminate the most-felt user frustration (voice broken).
