# FlowAgent Build Bundle — Right-Click, Shared KB, Connections Policy, Gmail Local

**Date:** 2026-05-28
**Repo base:** `49bbc8b feat: GlobeView, VentureFlow, ContextMap polish + bug fixes`
**Constraints active across all items:**
- No new monthly spend
- Match existing brand (dark purple, teal accents, glassmorphic)
- No Plaid, no Stripe, no payment features in FlowAgent
- Real fixes only — no bandaids
- Audit grounded in actual file:line evidence

---

## Item 1 — Right-Click Quick Menu

### Audit findings (grounded in code)

**FlowAgent does NOT disable right-click anywhere in `src/`.** I grepped for `contextmenu`, `onContextMenu`, `preventDefault.*context`, `WebContents` — **zero hits.**

**`select-none` / `userSelect: 'none'` is used in ~30 places** but only on UI chrome (toolbars, sticky notes, line numbers, badges) — see `src/views/components/StickyNote.jsx:90`, `src/views/components/Scorecard.jsx:58,91`, `src/views/TerminalControlView.jsx:187`, `src/views/GlobeView.jsx:557,776`. Text inside chat, briefs, documents, manual content cards is NOT blocked by these.

**No Electron/Tauri config found in repo.** This is a pure Vite web app at `localhost:5173`. If you're using a desktop wrapper, it lives outside this repo (likely in your `FlowAgent-Desktop-App-Fix.md` work).

**Hypothesis:** If right-click is fully disabled in your running app, it's almost certainly the Electron wrapper. Electron's default `BrowserWindow` has no built-in OS context menu — devs must wire up `electron-context-menu` or implement it manually. The web app itself isn't the problem.

### Recommended build — FlowAgent Custom Context Menu

Skip the OS default menu. Build a **brand-matched, context-aware quick-actions menu** that becomes a standard navigation pattern.

#### Component architecture

```
src/components/ui/ContextMenu.jsx    ← presentational shell (glassmorphic, dark purple, teal accents)
src/hooks/useContextMenu.js          ← register actions per surface
```

```jsx
// src/components/ui/ContextMenu.jsx — ~120 lines
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export function ContextMenu({ open, x, y, items, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) onClose() }
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open, onClose])

  if (!open) return null

  // Clamp to viewport
  const W = 240, H = items.length * 36 + 16
  const left = Math.min(x, window.innerWidth - W - 8)
  const top  = Math.min(y, window.innerHeight - H - 8)

  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="
        fixed z-[9999] min-w-[220px] py-1.5
        rounded-lg border border-white/[0.08]
        bg-[#1a0f2e]/95 backdrop-blur-xl
        shadow-[0_8px_32px_rgba(0,0,0,0.4)]
        text-sm
      "
      style={{ left, top }}
    >
      {items.map((it, i) => it.divider ? (
        <div key={i} className="my-1 border-t border-white/[0.06]" />
      ) : (
        <button
          key={i}
          role="menuitem"
          disabled={it.disabled}
          onClick={() => { it.onClick?.(); onClose() }}
          className="
            w-full px-3 py-1.5 text-left flex items-center gap-2.5
            text-white/85 hover:bg-teal-400/[0.08] hover:text-teal-300
            disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-white/85
            transition-colors duration-100
          "
        >
          {it.icon ? <it.icon className="w-3.5 h-3.5" /> : <span className="w-3.5" />}
          <span className="flex-1">{it.label}</span>
          {it.shortcut && (
            <span className="text-[10px] text-white/40 font-mono">{it.shortcut}</span>
          )}
        </button>
      ))}
    </div>,
    document.body
  )
}
```

```js
// src/hooks/useContextMenu.js — ~40 lines
import { useCallback, useState } from 'react'

export function useContextMenu() {
  const [state, setState] = useState({ open: false, x: 0, y: 0, items: [] })

  const open = useCallback((e, items) => {
    e.preventDefault()
    e.stopPropagation()
    // Shift+Right-Click escape hatch → let browser/OS menu through
    if (e.shiftKey) return
    setState({ open: true, x: e.clientX, y: e.clientY, items })
  }, [])

  const close = useCallback(() => setState((s) => ({ ...s, open: false })), [])

  return { ...state, open, close }
}
```

#### Per-surface action sets

| Surface | Items |
|---|---|
| **Selected text** (any view) | Copy / Save to topic→ / Ask AI about this / Send to bro / Translate / Summarize |
| **URL / Link** | Open / Copy link / Scan with VirusTotal / Save to KB / Send to bro |
| **Topic card** | Open / Rename / Share with bro (toggle) / Generate brief / Duplicate / Delete |
| **Document card** | Open / Summarize / Send to bro / Export .md / Delete |
| **Manual Content card** | Open URL / Re-scan with VT / Add to topic→ / Send to bro / Delete |
| **Chat message** | Copy / Quote-reply / Save to topic→ / Re-run (different model→) / Delete |
| **Image (FlowCreate)** | Save to disk / Img→Video / Remix / Use as reference / Send to bro |
| **Workflow card** | Run now / Pin / Duplicate / View source / Disable |
| **Error log row** (Sitemap) | Fix with AI (if `triageError(err).kind !== 'none'`) / Copy stack / Open file→editor |
| **Empty space** (any tab) | Paste / New topic / New document / Quick search |
| **VentureFlow card** | Open / Advance stage→ / Send to bro / Archive |
| **Flow Trade asset card** | View details / Buy→ / Sell→ / Add to watchlist / Remove |

#### Wiring per view

```jsx
// Example: src/views/Topics.jsx — add to a topic card
import { ContextMenu } from '../components/ui/ContextMenu'
import { useContextMenu } from '../hooks/useContextMenu'
import { Edit, Share2, FileText, Copy, Trash2 } from 'lucide-react'

function TopicCard({ topic }) {
  const menu = useContextMenu()

  return (
    <>
      <div
        className="..."
        onContextMenu={(e) => menu.open(e, [
          { label: 'Open',              icon: FileText, onClick: () => navigate(`/topics/${topic.id}`), shortcut: 'Enter' },
          { label: 'Rename',            icon: Edit,     onClick: () => startRename(topic.id),           shortcut: 'F2' },
          { divider: true },
          { label: topic.shared ? 'Stop sharing with bro' : 'Share with bro',
                                        icon: Share2,   onClick: () => toggleShared(topic.id) },
          { label: 'Generate brief',    icon: FileText, onClick: () => generateBrief(topic.id) },
          { divider: true },
          { label: 'Duplicate',         icon: Copy,     onClick: () => duplicate(topic.id) },
          { label: 'Delete',            icon: Trash2,   onClick: () => del(topic.id), disabled: topic.locked },
        ])}
      >
        ...existing card content...
      </div>
      <ContextMenu {...menu} onClose={menu.close} />
    </>
  )
}
```

**Native menu escape hatch:** Shift+Right-Click bypasses the custom menu and triggers the browser's native menu. Documented in app help text.

#### If you're in Electron and the OS menu is fully gone

Add to your Electron main process (file is outside this repo — likely `electron/main.js` or similar):

```js
// One-time install: npm install electron-context-menu
const contextMenu = require('electron-context-menu')

contextMenu({
  showCopyImage: true,
  showCopyImageAddress: true,
  showSaveImageAs: true,
  showInspectElement: true,        // dev convenience
  showSearchWithGoogle: false,     // privacy
})
```

This restores Copy/Paste/Inspect at the OS layer **and** lets the custom in-app menu work on top of it (custom menu takes precedence via `preventDefault()` in `useContextMenu`).

### Ship plan

1. Build `ContextMenu.jsx` + `useContextMenu.js` (1 hr)
2. Wire 4 priority surfaces: Topic card, Document card, Chat message, Manual Content card (1 hr)
3. Wire remaining surfaces incrementally (1-2 hrs spread out)
4. If Electron: install `electron-context-menu` (5 min)

**Total: ~3 hours** for a feature that becomes the muscle memory for every power-user workflow in FlowAgent.

---

## Item 2 — Shared Knowledge Base (Two FlowAgent instances)

**Goal:** Your FlowAgent and bro's FlowAgent across town share a knowledge base. Both AIs can read what the other has saved.

### Verdict: Cloudflare D1 + Worker. Not Airtable, not Supabase.

| Option | Why not |
|---|---|
| Airtable | 1k API calls/mo, 5 req/s ([Airtable pricing](https://airtable.com/pricing)) — burns through it in a day |
| Supabase free | Pauses after 1 week idle ([Supabase pricing](https://supabase.com/pricing)) — bad UX |
| Firebase | 50k reads/day cap easy to hit with listeners |
| Self-hosted VPS | $5/mo minimum — violates no-spend |
| Telegram-only | Great for messages, terrible for queryable structured records |
| GitHub repo as DB | Rate-limited, rewrites whole files — slow as KB grows |

**Cloudflare D1 free tier:** 5M reads/day, 100k writes/day, 5GB storage. Never auto-pauses. Edge latency from Florida ~50ms. ([D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/))

### Architecture

```
┌─────────────────────┐                           ┌─────────────────────┐
│ YOUR MACHINE        │                           │ BROTHER'S MACHINE   │
│ ─────────────────── │                           │ ─────────────────── │
│ FlowAgent (Vite)    │                           │ FlowAgent (Vite)    │
│   ↕ /api/state      │                           │   ↕ /api/state      │
│ state.json (local)  │                           │ state.json (local)  │
│   ↕ sharedSync.js   │                           │   ↕ sharedSync.js   │
└──────────┬──────────┘                           └──────────┬──────────┘
           │           ┌────────────────────────┐             │
           └──────────►│ Cloudflare Worker      │◄────────────┘
                       │ flowagent-share        │
                       │   ↕                    │
                       │ Cloudflare D1 (SQLite) │
                       └────────────────────────┘
```

Local sync (`~/.flowagent/state.json` via `vite-plugin-flowagent-sync.js:84-120`) stays exactly as today. A **second sync layer** pushes/pulls only records you tag `shared: true`.

### What gets shared (opt-in per record)

From `EMPTY` shape in `src/store/useStore.js:12-44`:

| Slice | Share? |
|---|---|
| `userTopics` | ✅ opt-in |
| `manualContent` | ✅ opt-in |
| `documents` + `documentContents` | ✅ opt-in |
| `briefs` | ✅ opt-in |
| `memoryEntries` | ⚠️ only when tagged `shared_knowledge` |
| `topicSummaries` | ❌ regenerable, skip |
| `conversations`, `chatMessages` | ❌ private |
| `userNotes` | ❌ private |
| `saves`, `follows`, `views`, `searches` | ❌ UI noise |
| `courses`, `codeLessons`, `pythonProgress` | ❌ personal learning |

**Default rule:** A record is shared only if it has `shared: true`. Sync layer filters before push.

### Auth: HMAC shared secret — NO SSO, NO LOGIN

Both `.env` files share one secret (e.g. `openssl rand -hex 32`). Every request to the Worker is HMAC-SHA256 signed. Wrong signature → 401. No user table, no JWT, no password reset.

```
# Your .env                          # Bro's .env
VITE_SHARE_WORKER_URL=https://...    VITE_SHARE_WORKER_URL=https://...
VITE_SHARE_SECRET=abc123...          VITE_SHARE_SECRET=abc123...   ← same
VITE_INSTANCE_ID=jeno                VITE_INSTANCE_ID=brother
```

Rotation if secret leaks: `wrangler secret put SHARED_SECRET` + update both `.env` + restart Vite. ~2 min.

### D1 schema (one file)

```sql
CREATE TABLE topics (
  id TEXT PRIMARY KEY,
  instance TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_topics_updated ON topics(updated_at);

-- Identical structure for: documents, manual_content, memory_entries, briefs
-- Shared connection keys (encrypted, see Item 3):
CREATE TABLE shared_connections (
  provider TEXT PRIMARY KEY,
  key_encrypted TEXT NOT NULL,
  owner TEXT NOT NULL,
  budget_json TEXT,
  updated_at INTEGER NOT NULL
);

-- VirusTotal URL scan cache (see Item 3):
CREATE TABLE url_scans (
  url_hash TEXT PRIMARY KEY,
  result_json TEXT NOT NULL,
  checked_at INTEGER NOT NULL
);
```

### Cloudflare Worker (~80 lines)

```js
const TABLES = ['topics', 'documents', 'manual_content', 'memory_entries', 'briefs']

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const sig = req.headers.get('x-sig')
    const ts  = req.headers.get('x-ts')
    if (!sig || !ts || Math.abs(Date.now() - Number(ts)) > 60_000) {
      return new Response('bad auth', { status: 401 })
    }
    const body = req.method === 'POST' ? await req.text() : ''
    const expected = await hmac(env.SHARED_SECRET, body + ts)
    if (sig !== expected) return new Response('bad sig', { status: 401 })

    if (url.pathname === '/pull' && req.method === 'GET') {
      const since = Number(url.searchParams.get('since') || 0)
      const out = {}
      for (const t of TABLES) {
        const { results } = await env.DB.prepare(
          `SELECT id, instance, data, updated_at, deleted FROM ${t} WHERE updated_at > ?`
        ).bind(since).all()
        out[t] = results
      }
      return Response.json({ records: out, serverTime: Date.now() })
    }

    if (url.pathname === '/push' && req.method === 'POST') {
      const { records } = JSON.parse(body)
      const now = Date.now()
      const stmts = []
      for (const t of TABLES) {
        for (const r of (records[t] || [])) {
          stmts.push(env.DB.prepare(
            `INSERT INTO ${t} (id, instance, data, updated_at, deleted) VALUES (?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET
               instance=excluded.instance, data=excluded.data,
               updated_at=excluded.updated_at, deleted=excluded.deleted
             WHERE excluded.updated_at > ${t}.updated_at`
          ).bind(r.id, r.instance, JSON.stringify(r.data), r.updated_at || now, r.deleted ? 1 : 0))
        }
      }
      if (stmts.length) await env.DB.batch(stmts)
      return Response.json({ ok: true, serverTime: now })
    }

    return new Response('not found', { status: 404 })
  }
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('')
}
```

### FlowAgent sync client (`src/lib/sync/sharedSync.js` — ~100 lines)

```js
const WORKER_URL = import.meta.env.VITE_SHARE_WORKER_URL
const SECRET     = import.meta.env.VITE_SHARE_SECRET
const INSTANCE   = import.meta.env.VITE_INSTANCE_ID

const SLICES = {
  topics:          'userTopics',
  documents:       'documents',
  manual_content:  'manualContent',
  memory_entries:  'memoryEntries',
  briefs:          'briefs',
}

let lastPullAt = Number(localStorage.getItem('share_lastPull') || 0)

async function sign(body) {
  const ts = String(Date.now())
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body + ts))
  const hex = [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('')
  return { 'x-sig': hex, 'x-ts': ts }
}

export async function pushShared(state) {
  const records = {}
  for (const [table, slice] of Object.entries(SLICES)) {
    const rows = Object.values(state[slice] || {})
      .filter(r => r?.shared === true)
      .map(r => ({
        id: r.id,
        instance: INSTANCE,
        data: r,
        updated_at: r.updatedAt || Date.now(),
        deleted: r.deleted ? 1 : 0,
      }))
    if (rows.length) records[table] = rows
  }
  if (!Object.keys(records).length) return { ok: true, skipped: true }
  const body = JSON.stringify({ records })
  const headers = { 'Content-Type': 'application/json', ...(await sign(body)) }
  const res = await fetch(`${WORKER_URL}/push`, { method: 'POST', body, headers })
  return res.json()
}

export async function pullShared(setState) {
  const headers = await sign('')
  const res = await fetch(`${WORKER_URL}/pull?since=${lastPullAt}`, { headers })
  if (!res.ok) return { error: `HTTP ${res.status}` }
  const { records, serverTime } = await res.json()
  setState(prev => {
    const next = { ...prev }
    for (const [table, slice] of Object.entries(SLICES)) {
      const incoming = records[table] || []
      const merged = { ...(next[slice] || {}) }
      for (const row of incoming) {
        if (row.deleted) { delete merged[row.id]; continue }
        const parsed = JSON.parse(row.data)
        const existing = merged[row.id]
        if (!existing || (existing.updatedAt || 0) < row.updated_at) {
          merged[row.id] = { ...parsed, shared: true, _fromInstance: row.instance }
        }
      }
      next[slice] = merged
    }
    return next
  })
  lastPullAt = serverTime
  localStorage.setItem('share_lastPull', String(serverTime))
  return { ok: true }
}

export function startSharedSyncLoop(getState, setState, intervalMs = 30_000) {
  let timer = null
  const tick = async () => {
    try { await pushShared(getState()) } catch (e) { console.warn('push failed', e) }
    try { await pullShared(setState) }   catch (e) { console.warn('pull failed', e) }
    timer = setTimeout(tick, intervalMs)
  }
  tick()
  return () => clearTimeout(timer)
}
```

### Store wiring (`src/store/useStore.js`)

In the worker bootstrap block (around line 90, near the existing `loadState()` call):

```js
import { startSharedSyncLoop } from '../lib/sync/sharedSync.js'

if (import.meta.env.VITE_SHARE_WORKER_URL) {
  startSharedSyncLoop(
    () => memoryState,
    (updater) => {
      memoryState = typeof updater === 'function' ? updater(memoryState) : updater
      _stateHasBeenWritten = true
      listeners.forEach(l => l())
    }
  )
}
```

### Setup steps (one-time, ~2 hours)

1. Create Cloudflare account (free) → enable Workers + D1
2. `wrangler d1 create flowagent-shared-kb`
3. `wrangler d1 execute flowagent-shared-kb --file=schema.sql`
4. `wrangler deploy` from a folder with `worker.js` + `wrangler.toml`
5. Generate shared secret: `openssl rand -hex 32`
6. Both `.env` files get the worker URL + secret + their respective `INSTANCE_ID`
7. Add sync client + store wiring
8. Add "Share with bro" toggle to Topic/Document/Manual Content cards (lives in the right-click menu from Item 1)
9. Test: tag a topic shared on your machine → wait 30s → appears on bro's

### Failure modes

| Mode | Behavior |
|---|---|
| Bro deletes a shared record | Tombstone replicates — gone on your side. Use "Stop sharing" to keep your copy |
| Both edit same record at once | Last write wins by `updated_at`. Fine for 2 users |
| CF Worker down | Sync logs warning, retries. Local FlowAgent unaffected |
| Secret leaks | Rotate via `wrangler secret put SHARED_SECRET` |
| Quota exhaustion | 100k writes/day = 500MB/day at 5KB per record. Not happening |

---

## Item 3 — Connections Sharing Policy + VirusTotal

### The three connection tiers

Your `~/.flowagent/connections.json` becomes:

```jsonc
{
  "shared": {
    "higgsfield":  { "key": "hf_...", "owner": "jeno", "budget": { "monthly_credits": 500 } },
    "elevenlabs":  { "key": "sk_...", "owner": "jeno", "budget": { "monthly_chars": 10000 } },
    "fal":         { "key": "fal_...", "owner": "jeno" },
    "virustotal":  { "key": "vt_...", "owner": "jeno" }
  },
  "personal": {
    "telegram":  { "botToken": "...", "chatId": "..." },
    "alpaca":    { "key": "...", "secret": "...", "paper": false },
    "gmail":     { "user": "jeno@gmail.com", "appPassword": "..." },
    "github":    { "pat": "..." }
  },
  "brand": {
    "buffer": { "key": "...", "owner": "jeno" }
  }
}
```

**Three tiers, not two**, because Buffer is the edge case. Share if you and bro post to the same brand handle; personal if separate.

### Connection tier verdicts

| Connection | Tier | Why |
|---|---|---|
| Higgsfield | **Shared** + budget | One billing acct, shared quota |
| ElevenLabs | **Shared** + budget | Same |
| Fal.ai | **Shared** + budget | Same |
| VirusTotal | **Shared** | Read-only safety check, 500 req/day pooled |
| Pollinations | n/a (keyless) | No key to share |
| Buffer | **Brand** (conditional) | Share if same brand handle |
| Telegram bot | **Personal** | Tied to one chat ID owner |
| Alpaca | **Personal** | Real money trading |
| Gmail (App Password) | **Personal** | Per-user app password |
| GitHub PAT | **Personal** | Per-user scopes |
| Ollama (local) | n/a | Runs on each machine |

### Encryption before D1

Keys are **AES-GCM encrypted client-side** with the shared HMAC secret before hitting D1. Cloudflare can't read a Higgsfield key from a database dump. Decryption happens on each machine after pull.

### Sync flow (extends existing `src/lib/connectionsSync.js:1-56`)

```js
async function pullSharedConnections() {
  const { records } = await fetch(`${WORKER_URL}/connections`, { headers: signed() }).then(r => r.json())
  for (const row of records) {
    const key = await decryptAESGCM(row.key_encrypted, SHARED_SECRET)
    if (row.provider === 'higgsfield')  setHiggsfieldKey(key)
    if (row.provider === 'elevenlabs')  setElevenKey(key)
    if (row.provider === 'fal')         setFalKey(key)
    if (row.provider === 'virustotal')  setVtApiKey(key)
    if (row.provider === 'buffer')      setBufferKey(key)
  }
}
```

This sits alongside the existing local sync (`connectionsSync.js:31-39` already wires elevenlabs/virustotal/buffer from `~/.flowagent/connections.json`). You're adding a remote source above the local one.

### "Share with team" toggle in `ApiKeyCards.jsx`

```jsx
<label className="flex items-center gap-2 text-xs">
  <input type="checkbox" checked={shared} onChange={toggleShared} />
  Share with team
</label>
{shared && (
  <div className="text-[10px] text-emerald-300/80">
    Used by both you and {OTHER_INSTANCE_NAME}. Owner: {owner}
  </div>
)}
```

Telegram, Alpaca, Gmail, GitHub, Buffer cards **hard-code no toggle** at the component level — they're personal-only.

### VirusTotal — bake it in (this is the unlock)

**Critical finding during audit:** `src/lib/virustotal.js:38` exports `checkUrl()`. Settings card exists at `src/components/settings/ApiKeyCards.jsx:198`. `connectionsSync.js:34` pulls the key. **`checkUrl()` has zero callers in the entire app.** It was wired and abandoned.

#### Four surface points to wire it in

**1. Manual Content saves** — `src/views/Topics.jsx` and wherever `manualContent` is created:

```js
const vt = await checkUrl(url)
if (vt?.clean === false) {
  // Block save. Toast: "VirusTotal flagged this URL — N malicious, N suspicious"
  // Offer "Save anyway" override (logged)
}
if (vt?.unknown) {
  // Save with { vtStatus: 'unknown' }, small ⚠ badge
}
if (vt?.clean) {
  // Save with { vtStatus: 'clean', vtCheckedAt: Date.now() }, optional ✓ badge
}
if (vt === null) {
  // No key — save normally, no badge
}
```

**2. Agent-generated URLs** — when LLM returns a URL in chat, scan before rendering as clickable link. Bad URL → render as text + warning.

**3. Telegram bot inbound** — when bro forwards a link via Telegram or shared KB, scan before opening. Catches phishing.

**4. Workflow URL inputs** — any workflow taking a URL as input ("Summarize this article") scans first, aborts with error if malicious.

#### Rate budget + shared cache

VT free tier = 500 req/day, 4/min per key ([VirusTotal API tiers](https://docs.virustotal.com/reference/public-vs-premium-api)). If both of you each register a free key, you get 1000/day pooled.

New `urlScans` slice in `state.json`:

```js
"urlScans": {
  "<sha256 of url>": { clean: true, checkedAt: 1717009200000, ttl: 7 * 86400_000 }
}
```

7-day TTL. **Shared via D1's `url_scans` table** — if you scanned a URL, bro doesn't burn his quota.

#### Anti-pattern: don't VT-scan everything

Don't run VT on every URL the agent fetches mid-thought (50+ calls per session). Only scan URLs that:
- Get saved (manual content, briefs, documents)
- Get rendered as clickable
- Come from external/untrusted sources (Telegram, agent search results)

Skip first-party domains (`flowagent.*`, your own GitHub, `pollinations.ai`, your daemon's local URLs).

### Budget tracking for paid shared APIs

Without it, bro can torch $50 of Higgsfield credits in one batch render.

```sql
-- budget_json column on shared_connections:
{
  "monthly_limit": 500,
  "used_jeno": 234,
  "used_brother": 78,
  "resets_at": 1719792000000
}
```

Each instance increments its own `used_*`, pushes to D1. UI shows both users' consumption on the settings card. At 90% → amber. At 100% → hard block locally with override option (logged to D1 audit).

### Ship order

1. Tier the connections in `connections.json` (30 min)
2. Bake VirusTotal at the 4 surface points (2 hrs) ← highest value
3. Encrypted connection sync to D1 (1 hr)
4. Share toggle in `ApiKeyCards.jsx` (30 min)
5. Budget tracking for Higgsfield + ElevenLabs (1.5 hrs)
6. URL scan cache + share via D1 (30 min)

**Total: ~6 hours** for full shared connections + app-wide URL safety.

---

## Item 4 — Gmail / Google Tools in a Local-Only App

### The real constraint

Google OAuth in web applications requires a public HTTPS callback URL. However, **for Desktop applications**, Google allows `http://localhost` loopback callback URIs without needing a public domain. FlowAgent is a Desktop app, so this is not a blocker for Path B (OAuth).

**Path A (App Password) is the fastest approach today** and doesn't require any OAuth setup at all.

### Audit of what's in the repo

- `src/views/workflows/workflowData.js:571-595` — **Gmail Inbox Triage** workflow defined, `isRunnable: false`
- `src/views/workflows/workflowData.js:611-625` — **Calendar Prep** workflow defined, `isRunnable: false`
- **Zero OAuth code, zero IMAP/SMTP code, zero `googleapis` import.** Scaffolded, never built.
- `src/lib/chat/retrieve.js:200-202` already detects when users mention Gmail/Drive/Calendar in chat — intent capture exists, execution layer is empty.
- `src/views/Alerts.jsx:688` has a stale `smtp.gmail.com` input — partial old work.

### Four paths

| Path | Verdict |
|---|---|
| **A. App Password + IMAP/SMTP** | ✅ **THIS** — works for Gmail only, ~3 hrs |
| B. Local OAuth callback at `:9099` | Later — needed for Calendar/Drive/Docs |
| C. Telegram → Zapier/Make → Gmail bridge | Skip — adds 3rd party + quota |
| D. Self-host on Cloudflare Pages | Skip — violates local-only |

### Path A — App Password + IMAP/SMTP (THE BUILD)

Google supports [App Passwords](https://myaccount.google.com/apppasswords) — 16-char one-shot passwords that bypass OAuth entirely. Requires 2FA enabled. Generated in 10 seconds. Stored in `~/.flowagent/connections.json` under `personal.gmail` (personal tier, never shared with bro).

**What IMAP/SMTP supports:**

| Action | Supported? |
|---|---|
| Read inbox | ✅ |
| Search by date/sender/subject/label | ✅ |
| Read full message + attachments | ✅ |
| Mark read/unread/star/archive | ✅ |
| Create drafts | ✅ (IMAP APPEND to `[Gmail]/Drafts`) |
| Send mail | ✅ (SMTP) |
| Apply Gmail labels | ✅ |
| Read Calendar | ❌ Needs Path B |
| Read Drive / Docs | ❌ Needs Path B |

**Verdict: Gmail Inbox Triage workflow ships today. Calendar Prep + Drive/Docs wait for Path B.**

### Daemon implementation (`daemon/integrations/gmail-imap.js` — ~150 lines)

```js
import Imap from 'node-imap'
import nodemailer from 'nodemailer'
import { simpleParser } from 'mailparser'

const HOST = 'imap.gmail.com'
const SMTP_HOST = 'smtp.gmail.com'

function makeImap(user, appPassword) {
  return new Imap({
    user, password: appPassword,
    host: HOST, port: 993, tls: true,
    tlsOptions: { servername: HOST },
    authTimeout: 10_000,
  })
}

export async function listUnread({ user, appPassword, limit = 20, sinceHours = 24 }) {
  const imap = makeImap(user, appPassword)
  return new Promise((resolve, reject) => {
    imap.once('ready', () => {
      imap.openBox('INBOX', true, (err) => {
        if (err) { imap.end(); return reject(err) }
        const since = new Date(Date.now() - sinceHours * 3600_000)
        imap.search([['UNSEEN'], ['SINCE', since]], (err, uids) => {
          if (err || !uids.length) { imap.end(); return resolve([]) }
          const wanted = uids.slice(-limit)
          const fetcher = imap.fetch(wanted, { bodies: '' })
          const out = []
          fetcher.on('message', (msg) => {
            msg.on('body', (stream) => {
              simpleParser(stream, (err, parsed) => {
                if (parsed) out.push({
                  id: parsed.messageId,
                  from: parsed.from?.text,
                  subject: parsed.subject,
                  date: parsed.date,
                  snippet: (parsed.text || '').slice(0, 200),
                  body: parsed.text || parsed.html,
                })
              })
            })
          })
          fetcher.once('end', () => { imap.end(); resolve(out) })
        })
      })
    })
    imap.once('error', reject)
    imap.connect()
  })
}

export async function createDraft({ user, appPassword, to, subject, body }) {
  const imap = makeImap(user, appPassword)
  const raw = [
    `From: ${user}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=utf-8`,
    '',
    body,
  ].join('\r\n')
  return new Promise((resolve, reject) => {
    imap.once('ready', () => {
      imap.append(raw, { mailbox: '[Gmail]/Drafts', flags: ['\\Draft'] }, (err) => {
        imap.end()
        err ? reject(err) : resolve({ ok: true })
      })
    })
    imap.once('error', reject)
    imap.connect()
  })
}

export async function sendMail({ user, appPassword, to, subject, body }) {
  const t = nodemailer.createTransport({
    host: SMTP_HOST, port: 587, secure: false,
    auth: { user, pass: appPassword },
  })
  await t.sendMail({ from: user, to, subject, text: body })
  return { ok: true }
}
```

### Daemon routes (wire into existing `/api/daemon-proxy/*` pattern)

- `POST /gmail/list-unread` → `listUnread(...)`
- `POST /gmail/create-draft` → `createDraft(...)`
- `POST /gmail/send` → `sendMail(...)`

### FlowAgent side (~50 lines)

- New Gmail card in `src/components/settings/ApiKeyCards.jsx` with two fields (address + app password) and a link to `https://myaccount.google.com/apppasswords`
- "Verify connection" button: calls `listUnread` with `limit=1` → ✓ or error
- Flip `wf_inbox_triage.isRunnable = true` in `workflowData.js:583`
- Wire executor in `workflowExecutor.js` to call daemon routes via existing daemon-proxy

### Path B sketch (later — for Calendar/Drive/Docs)

**Application type: Desktop application** — not Web application.

Google Cloud Console setup:
1. Create OAuth 2.0 Client ID of type **"Desktop application"** (not "Web application")
2. Register redirect URI: `http://localhost:9099/oauth/google/callback` (or any loopback port)
3. Desktop client type accepts any loopback port automatically — no hardcoded allowlist needed

Daemon adds two routes:

- `GET /oauth/google/start` → redirect user to Google consent screen
- `GET /oauth/google/callback` → receive auth code, exchange for tokens via `/token` endpoint, store in `connections.json`

**Catches:**
- Need a Google Cloud Console project (free tier, minimal clicks)
- App stays in "Testing" mode unless published — testing allows max 100 users, refresh tokens expire after 7 days
- Restricted scopes (Gmail full access) require Google security review to publish
- Desktop client setup is simpler than Web app — no domain/homepage registration required

**~6 hours total** including Cloud Console setup (mostly reading Google docs, not complexity).

---

## Cumulative anti-pattern list updates

- **#57:** Don't run VirusTotal on every URL the agent fetches mid-thought — only scan saved/displayed/external URLs
- **#58:** Don't require OAuth for first-party local-only apps when App Passwords solve the use case
- **#59:** Custom context menu must have Shift+Right-Click escape hatch to native menu
- **#60:** Never share keys that grant money access (Alpaca) or personal data access (Gmail App Password) — those are always personal tier
- **#61:** Always encrypt API keys client-side before they hit any shared backend, even your own

---

## Combined ship order across all four items

| Order | Item | Hours | Unlocks |
|---|---|---|---|
| 1 | Right-click menu component + 4 priority surfaces | 2 | Faster navigation everywhere |
| 2 | Gmail App Password integration | 3 | `wf_inbox_triage` ships, Gmail-driven workflows unblocked |
| 3 | VirusTotal bake-in (4 surface points + 7-day cache) | 2 | App-wide URL safety |
| 4 | Cloudflare Worker + D1 setup | 1 | Shared KB infrastructure |
| 5 | `sharedSync.js` + store wiring | 2 | KB sync working |
| 6 | "Share with bro" toggle + connection tiering | 1 | Per-record sharing UI |
| 7 | Encrypted shared connections + budget tracking | 2 | Higgsfield/ElevenLabs/Fal/VT pooled |
| 8 | Remaining right-click surfaces | 2 | Full coverage |

**Total: ~15 hours** for the entire bundle. Recommended order above puts the highest-value/quickest wins first (right-click + Gmail) and leaves the infrastructure work for after you've validated the UX with bro on a call.

---

## Open questions

1. **Right-click — browser or Electron wrapper?** Determines whether you need `electron-context-menu` install.
2. **Buffer — same brand handle or separate?** Tiers it as `brand` or `personal`.
3. **VirusTotal — one shared key or one each?** Recommendation: one each (1000 req/day pooled, same complexity).
4. **Gmail — App Password only (Path A), or App Password now + OAuth later (A+B)?**
5. **Default for newly created records — private or shared?** Recommendation: private, opt-in to share.
6. **Memory entries — auto-share, or only tagged `shared_knowledge`?** Recommendation: tagged only.
7. **Big documents (>64KB) — inline in D1 or use Cloudflare R2 (also free up to 10GB)?** Recommendation: inline for now.

Answer those, and the Claude-handoff doc with exact diffs becomes a tight 1-hour write-up.
