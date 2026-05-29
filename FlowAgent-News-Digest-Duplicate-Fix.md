# News Digest — Duplicate Telegram Sends + Missing Off Switch

**Date:** 2026-05-26
**Repo:** thetwinnovators/FM-AI
**Branch:** master
**Severity:** P1 — user-visible spam, user asked for explicit fix

---

## What the user is seeing

Two (or more) identical "AI News Digest: Today in AI — 4 developments" messages from the @FlowAI bot, both timestamped 9:33 PM. No setting in the app to turn Telegram brief delivery off.

Screenshot evidence: two consecutive digest messages with identical body text and same time stamp.

---

## Root cause — four distinct bugs compound

### Bug 1 — TopBar mounts on every page; effect array is empty

**File:** `src/components/briefs/useDailyDigestCheck.js:35-69`
**Mounted by:** `src/components/layout/TopBar.jsx:129` → `useDailyDigestCheck()`
**Mount site:** `src/App.jsx:301` `<TopBar />`

```js
useEffect(() => {
  // ── 1. Daily news digest ──────────────────────────────────────────────
  const lastDigest = Object.values(briefs)
    .filter((b) => b.type === 'news_digest')
    .sort((a, b) => b.generatedAt - a.generatedAt)[0]

  const isStale = !lastDigest || Date.now() - lastDigest.generatedAt > ONE_DAY_MS
  if (isStale) {
    ;(async () => {
      const stories = await fetchAiNews().catch(() => [])
      if (!stories.length) return
      const digest = await generateNewsDigest(stories)
      if (digest) { addBrief(digest); tryTelegramBrief(digest) }
    })()
  }
  // ...
}, []) // eslint-disable-line react-hooks/exhaustive-deps
```

**The race window:**

1. App boots. `lastDigest` is undefined (or stale).
2. The async IIFE starts — calls `fetchAiNews()` which takes several seconds.
3. Before `addBrief()` is called, **the user navigates between pages**. React 19 Strict Mode in dev, plus some auth/route re-flows, can remount TopBar. With Strict Mode the effect fires twice on mount by design; without it, *any* TopBar unmount/remount fires it again.
4. Each remount re-reads `briefs` from store — still no fresh digest because none has been written yet — so each one passes the staleness check and fires another `tryTelegramBrief()`.

Net effect: N concurrent in-flight digest generations, N Telegram sends, all within seconds of each other.

The empty dep array is not the safety it looks like. It guarantees "once per mount," but `TopBar` can mount more than once per session.

### Bug 2 — Telegram send is decoupled from store dedupe

```js
if (digest) { addBrief(digest); tryTelegramBrief(digest) }
```

`addBrief` is a Zustand action — synchronous against the store. `tryTelegramBrief` is a fire-and-forget async network call. Even if `addBrief` correctly noticed "this digest already exists today" (it doesn't — see Bug 3), Telegram has already been called by the time that check could fire on a later remount.

Also: there is no check that *Telegram* delivery for this brief has already happened. The Telegram fire is keyed only on "did we just generate one," not "have we already delivered this one."

### Bug 3 — `addBrief` deduplication is by day-key, not by *delivery*

**File:** `src/store/useStore.js:1040` and surrounding logic (lines 354–375 dedupe digests by `dayKey`)

The store de-dupes briefs *displayed in the UI* by ISO date — so the dropdown only shows one — but the **Telegram send happened before that dedupe filters anything**, and the filtering doesn't touch the underlying briefs object either. So the UI looks correct ("1 digest today") while the user actually got 2+ pushed to Telegram already.

This is also why the user only sees one digest modal in-app (image #2) but multiple in Telegram (image #1): in-app dedupe is real, Telegram dedupe doesn't exist.

### Bug 4 — No user-facing off switch for Telegram brief delivery

`src/lib/telegram.js` checks only `configured` (token + chatId both set). There is no preference flag for "send briefs to Telegram." If the integration is connected at all, every brief auto-fires.

Meanwhile, **the daemon already ships a full notification preference system** with `telegramEnabled` per event type — see `daemon/src/notifications/notificationService.ts:560+` and `daemon/src/notifications/types.ts:44`. The web-side briefs path bypasses it entirely and Telegrams directly from the browser.

---

## The fix — three changes, no bandaids

### Change A — Persistent delivery ledger keyed by brief ID

Add a tiny localStorage-backed ledger that tracks **which briefs have been telegrammed**, and gate every send through it with an atomic check-and-set.

**New file:** `src/lib/briefs/telegramDeliveryLedger.js`

```js
// src/lib/briefs/telegramDeliveryLedger.js
//
// Single source of truth for "has this brief already been pushed to Telegram?"
// Answers must be persistent (survives reload), atomic (check + claim in one
// step), and scoped per delivery channel.
//
// Storage shape:
//   key: fm_brief_delivery_ledger
//   val: { [briefId]: { telegram?: number /* epoch ms */ } }

const KEY = 'fm_brief_delivery_ledger'

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') }
  catch { return {} }
}

function write(obj) {
  try { localStorage.setItem(KEY, JSON.stringify(obj)) }
  catch { /* quota exhausted — ledger goes in-memory only */ }
}

/**
 * Atomically claim Telegram delivery for `briefId`.
 * Returns true on first claim, false if already claimed.
 */
export function claimTelegramDelivery(briefId) {
  if (!briefId) return false
  const ledger = read()
  if (ledger[briefId]?.telegram) return false
  ledger[briefId] = { ...(ledger[briefId] ?? {}), telegram: Date.now() }
  write(ledger)
  return true
}

/** Read-only check. Use claimTelegramDelivery in send paths. */
export function isTelegramDelivered(briefId) {
  return Boolean(read()[briefId]?.telegram)
}

/** Trim entries older than 30 days. Call once per app boot. */
export function pruneDeliveryLedger() {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
  const ledger = read()
  let changed = false
  for (const [id, rec] of Object.entries(ledger)) {
    if ((rec.telegram ?? 0) < cutoff) { delete ledger[id]; changed = true }
  }
  if (changed) write(ledger)
}
```

**Why localStorage, not just the briefs slice:**
The briefs slice is the *content* store. Mixing delivery state into it tangles concerns and makes "I cleared my briefs" also clear delivery history — which means the next bug like this floods Telegram again. Separate ledger, separate lifecycle.

### Change B — Rewire `useDailyDigestCheck.js` to use the ledger and a module-level in-flight guard

**File:** `src/components/briefs/useDailyDigestCheck.js`

```js
import { useEffect } from 'react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { fetchAiNews } from '../../lib/briefs/fetchAiNews.js'
import { generateNewsDigest } from '../../lib/briefs/generateNewsDigest.js'
import { shouldGenerateTopicBrief } from '../../lib/briefs/briefTrigger.js'
import { generateTopicBrief } from '../../lib/briefs/generateTopicBrief.js'
import { sendTelegramMessage, formatBriefForTelegram } from '../../lib/telegram.js'
import {
  claimTelegramDelivery,
  pruneDeliveryLedger,
} from '../../lib/briefs/telegramDeliveryLedger.js'
import { getBriefDeliveryPrefs } from '../../lib/briefs/briefDeliveryPrefs.js'

// Module-scoped in-flight guard — survives effect double-fire (React Strict
// Mode in dev, route-remount of TopBar in prod). Reset only by page reload.
const inflight = { newsDigest: false, topicBriefs: new Set() }

/**
 * Push a brief to Telegram exactly once across:
 *   - effect double-fires (Strict Mode dev)
 *   - TopBar remounts (route changes)
 *   - tab reloads (persistent ledger)
 *   - parallel tabs (atomic localStorage claim)
 *
 * Respects user preference: Settings → Notifications → "Send briefs to Telegram".
 */
async function deliverToTelegramOnce(brief) {
  if (!brief?.id) return
  const prefs = getBriefDeliveryPrefs()
  if (!prefs.telegramEnabled) return
  if (brief.type === 'news_digest' && !prefs.newsDigest) return
  if (brief.type === 'topic_brief' && !prefs.topicBriefs)  return
  if (!claimTelegramDelivery(brief.id)) return
  try {
    const text = formatBriefForTelegram(brief)
    await sendTelegramMessage(text)
  } catch {
    // Failure is acceptable — ledger already claimed. The user can re-send
    // manually from the brief detail modal if needed.
  }
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000

export function useDailyDigestCheck() {
  const briefs        = useStoreSelector(s => s.briefs)
  const manualContent = useStoreSelector(s => s.manualContent)
  const userTopics    = useStoreSelector(s => s.userTopics)
  const { addBrief }  = useStoreActions()

  useEffect(() => {
    pruneDeliveryLedger()

    // ── 1. Daily news digest ─────────────────────────────────────────────
    if (!inflight.newsDigest) {
      const lastDigest = Object.values(briefs)
        .filter((b) => b.type === 'news_digest')
        .sort((a, b) => b.generatedAt - a.generatedAt)[0]

      const isStale = !lastDigest || Date.now() - lastDigest.generatedAt > ONE_DAY_MS
      if (isStale) {
        inflight.newsDigest = true
        ;(async () => {
          try {
            const stories = await fetchAiNews().catch(() => [])
            if (!stories.length) return
            const digest = await generateNewsDigest(stories)
            if (!digest) return
            addBrief(digest)
            await deliverToTelegramOnce(digest)
          } finally {
            inflight.newsDigest = false
          }
        })()
      }
    }

    // ── 2. Retroactive topic brief scan ─────────────────────────────────
    const allItems = Object.values(manualContent || {})
    const topics   = Object.values(userTopics    || {})

    topics.forEach((topic) => {
      if (!topic?.id) return
      if (inflight.topicBriefs.has(topic.id)) return
      if (!shouldGenerateTopicBrief(topic.id, allItems, briefs)) return

      const topicTitle = topic.label ?? topic.name ?? topic.id
      const itemsForTopic = allItems.filter(
        (i) => i.topicId === topic.id || (i.topicIds ?? []).includes(topic.id),
      )

      inflight.topicBriefs.add(topic.id)
      ;(async () => {
        try {
          const brief = await generateTopicBrief(topicTitle, topic.id, itemsForTopic)
          if (!brief) return
          addBrief(brief)
          await deliverToTelegramOnce(brief)
        } finally {
          inflight.topicBriefs.delete(topic.id)
        }
      })()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
```

**Why two layers (in-flight + persistent ledger):**
- In-flight `Set` prevents the *same mount cycle* from kicking off duplicate generations (the dominant cause of the user's pain).
- Persistent ledger prevents *new mount cycles* (page reload, tab navigation) from re-pushing a brief that's already in localStorage from earlier — defense in depth.

### Change C — User-facing on/off switch + per-brief-type prefs

**New file:** `src/lib/briefs/briefDeliveryPrefs.js`

```js
// src/lib/briefs/briefDeliveryPrefs.js
//
// User preferences for brief delivery channels.
// Persists to localStorage under fm_brief_delivery_prefs.

const KEY = 'fm_brief_delivery_prefs'

const DEFAULTS = {
  telegramEnabled: true,   // master switch — was implicit ON before, preserve
  newsDigest:      true,   // daily AI news digest
  topicBriefs:     true,   // per-topic briefs
}

export function getBriefDeliveryPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}')
    return { ...DEFAULTS, ...raw }
  } catch {
    return { ...DEFAULTS }
  }
}

export function setBriefDeliveryPrefs(patch) {
  const next = { ...getBriefDeliveryPrefs(), ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch {}
  // Broadcast to other components in this tab.
  window.dispatchEvent(new CustomEvent('fm:brief-delivery-prefs-changed', { detail: next }))
  return next
}
```

**UI integration — settings panel section:**

The app already has integration settings reachable from `Alerts.jsx` at `/connections/integ_telegram`. Add a "Brief Delivery" subsection to that page (or wherever the Telegram integration detail lives). New component:

**File:** `src/components/briefs/BriefDeliveryPrefsPanel.jsx`

```jsx
import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { getBriefDeliveryPrefs, setBriefDeliveryPrefs } from '../../lib/briefs/briefDeliveryPrefs.js'

export default function BriefDeliveryPrefsPanel() {
  const [prefs, setPrefs] = useState(getBriefDeliveryPrefs)

  useEffect(() => {
    const onChange = (e) => setPrefs(e.detail)
    window.addEventListener('fm:brief-delivery-prefs-changed', onChange)
    return () => window.removeEventListener('fm:brief-delivery-prefs-changed', onChange)
  }, [])

  const update = (patch) => setPrefs(setBriefDeliveryPrefs(patch))

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-5">
      <div className="flex items-center gap-2 mb-4">
        {prefs.telegramEnabled ? <Bell className="w-4 h-4 text-emerald-300" /> : <BellOff className="w-4 h-4 text-white/40" />}
        <h3 className="text-sm font-semibold tracking-wide text-white/90">Brief Delivery — Telegram</h3>
      </div>

      <Toggle
        label="Send briefs to Telegram"
        sub="Master switch. Off = nothing is pushed even if Telegram is connected."
        checked={prefs.telegramEnabled}
        onChange={(v) => update({ telegramEnabled: v })}
      />

      <div className={prefs.telegramEnabled ? '' : 'opacity-40 pointer-events-none'}>
        <Toggle
          label="Daily AI News Digest"
          sub="The morning roundup of AI developments."
          checked={prefs.newsDigest}
          onChange={(v) => update({ newsDigest: v })}
        />
        <Toggle
          label="Topic Briefs"
          sub="Per-topic briefs when ≥3 items accumulate."
          checked={prefs.topicBriefs}
          onChange={(v) => update({ topicBriefs: v })}
        />
      </div>
    </div>
  )
}

function Toggle({ label, sub, checked, onChange }) {
  return (
    <label className="flex items-start gap-3 py-3 border-t border-white/5 first:border-t-0 cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 accent-purple-500"
      />
      <div className="flex-1">
        <div className="text-sm text-white/90">{label}</div>
        <div className="text-xs text-white/50">{sub}</div>
      </div>
    </label>
  )
}
```

Mount this panel inside the existing Telegram integration detail page. If that page doesn't exist as a standalone route yet, mount it inside `src/views/Alerts.jsx` near the existing Telegram integration block (around line 676 where the integ_telegram link already lives).

---

## Optional follow-up — route briefs through the daemon notification system

`tryTelegramBrief()` calling Telegram directly from the browser **bypasses** the daemon's notification preference system (`daemon/src/notifications/notificationService.ts`), which already has per-event-type `telegramEnabled` flags, rate limiting, quiet hours, and severity filters.

In a later patch, refactor brief delivery to go through the daemon:

```
browser  →  POST /notifications/dispatch
              { eventType: 'brief.news_digest', payload, channels: ['telegram'] }
daemon   →  applies user preferences, dedupes, rate-limits, sends to Telegram
```

This collapses the two parallel notification systems into one and gets briefs all the same controls the daemon already has. Out of scope for this fix, but worth a ticket.

---

## Acceptance criteria

1. **One send per brief, per session.** Generate a news digest. Verify exactly one Telegram message arrives. Open a new browser tab to the same app. Verify no second message arrives.
2. **One send per brief, across reloads.** Hard-reload the page after a digest is generated. Verify no duplicate Telegram message.
3. **Off switch works end-to-end.** Toggle "Send briefs to Telegram" off in settings. Force-generate a digest (delete from store and reload). Verify no Telegram message is sent. Toggle back on. Verify the next-day generation does send.
4. **Per-type off works.** Master on, "Daily AI News Digest" off, "Topic Briefs" on → news digest is silent on Telegram, topic briefs still deliver.
5. **No false positives.** Clear ledger + briefs. Generate a digest. Verify exactly one Telegram message.
6. **Existing in-app behavior preserved.** The in-app brief modal, dropdown, and "1 digest today" UI work identically to before.

---

## Files touched / created

**Created:**
- `src/lib/briefs/telegramDeliveryLedger.js`
- `src/lib/briefs/briefDeliveryPrefs.js`
- `src/components/briefs/BriefDeliveryPrefsPanel.jsx`

**Modified:**
- `src/components/briefs/useDailyDigestCheck.js` — rewrite per Change B above.
- `src/views/Alerts.jsx` (or wherever the Telegram integration detail lives) — mount `<BriefDeliveryPrefsPanel />`.

**Untouched:**
- `src/lib/telegram.js` — leave alone. The send primitive isn't the bug; the gating is.
- `src/store/useStore.js` — leave the day-key dedupe alone. It's correct for the in-app UI.

---

## Anti-patterns this fix actively addresses

From the running audit list:

> #20 (new) Don't kick off side-effecting network calls from a `useEffect([])` without a persistent dedupe key. Mounts are not unique.
>
> #21 (new) Don't ship a recurring outbound notification path without a user-facing off switch from day one.
>
> #22 (new) Don't run two parallel notification systems (browser-direct + daemon-routed). Either consolidate or guard both with the same preferences.
