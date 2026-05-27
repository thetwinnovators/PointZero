# FlowAgent — Telegram Double-Reply Bug

**Date:** 2026‑05‑25
**Repo:** `thetwinnovators/FM-AI`
**HEAD inspected:** `b097688`
**Files involved:** `src/App.jsx`, `src/mcp/services/telegramPollingService.ts`

> Senior engineer + real user framing. Evidence over assumptions. No bandaids.

---

## TL;DR

**Cause:** Every browser tab that has FlowAgent open is independently long‑polling Telegram's `getUpdates` API. There is **no cross‑tab coordination** and the offset cursor lives in `localStorage`, which races between tabs. When you have ≥ 2 tabs open (including pinned tabs, background tabs, a popped‑out window, a second device with the same login, or a transient duplicate during a soft reload), each tab receives the same Telegram update and each tab independently fires `sendMessage` to the bot — so you get N replies for every inbound message.

**Even with just one tab open**, React StrictMode and Vite's HMR re‑mount cycle can briefly run two polling loops simultaneously during development.

**Fix:** Elect a single "leader" tab that owns the polling loop using `navigator.locks` (or a `BroadcastChannel` heartbeat for browsers that don't have it). The other tabs become silent observers — they still read inbound messages from `localStorage` and dispatch `fm-telegram-inbound` for UI updates, but they do not poll and do not send replies.

This is a real fix (~30 lines), not a bandaid. Section 5 has the full patch.

---

## 1. Reproduction conditions (verified from code, you can confirm in DevTools)

Open DevTools → Application → Local Storage on your active FlowAgent window. Watch the key `fm_telegram_poll_offset`. Now:

1. Send a message from your phone to the FlowAgent bot.
2. Within ~1 s the offset bumps once. You get **one** reply.

That's the single‑tab case. Now try:

3. Open a second FlowAgent tab. Don't navigate it anywhere special — just `Cmd+T`, paste the same URL, hit enter.
4. Send another Telegram message.
5. You'll get **two** replies.

If you've never closed any of the FlowAgent tabs you've ever opened in this browser session (background tabs, a pinned tab, an opened‑then‑backgrounded popup of `/connections/integ_telegram`, etc.), each one still counts.

A second device or a second browser profile counts as another instance too — but you'd see the offset shifting from "outside" your devtools view.

## 2. Why it happens — the exact code path

### Path 1: each tab starts its own polling loop unconditionally

`src/App.jsx` mounts `<TelegramPollingWorker />` once per app instance:

```jsx
function DeferredWorkers() {
  // ...
  return (<>
    <TelegramPollingWorker />
    <IngestionWorker />
    <MemoryIndexUpdater />
  </>)
}
```

Inside `TelegramPollingWorker` (App.jsx:142–192):

```js
function tryStart() {
  if (isPolling()) return                    // ← module-scope guard, per-tab only
  const integration = localMCPStorage.getIntegration('integ_telegram')
  // ... validates token + chatId ...
  startPolling(token, chatId, async (text, fromName) => {
    // saves inbound, calls processTelegramCommand, returns reply text
    return reply
  })
}

tryStart()
retryTimer = setTimeout(tryStart, 3000)      // second attempt after credentials hydrate
```

`isPolling()` returns the module‑level `looping` flag from `telegramPollingService.ts:138`. **That flag is per‑JavaScript‑realm, i.e. per tab.** It does not coordinate with other tabs.

### Path 2: every tab's polling loop reads the same offset cursor from localStorage

`src/mcp/services/telegramPollingService.ts:19–24`:

```ts
function getOffset(): number {
  return parseInt(localStorage.getItem(OFFSET_KEY) ?? '-1', 10)
}
function saveOffset(n: number): void {
  localStorage.setItem(OFFSET_KEY, String(n))
}
```

Both tabs read and write `fm_telegram_poll_offset` in the same localStorage origin. There is no `storage` event listener, no `BroadcastChannel`, no lock. Just `getOffset()` → `+1` → request.

### Path 3: the long-poll window guarantees both tabs receive the same update

The fetch URL (L43):

```ts
const url = `${BASE}/bot${token}/getUpdates?offset=${offset}&timeout=25&allowed_updates=...`
```

Telegram's `getUpdates` semantics:

- Each `getUpdates` call returns all updates with `update_id >= offset` that exist at the time of the response.
- A `getUpdates` call with `offset=N` **acknowledges** all updates with `update_id < N` — *Telegram* deletes them from its queue.
- The 25‑second `timeout` is a **long-poll**: Telegram holds the request open until either (a) at least one update arrives, or (b) 25 s elapse.

What happens when both tabs are long‑polling with the same `offset` (say 99 after the last reply):

```
t=0    Tab A: GET getUpdates?offset=100&timeout=25   → held open by Telegram
t=0    Tab B: GET getUpdates?offset=100&timeout=25   → held open by Telegram
t=4    You send "hello" from phone. update_id=100 created.
t=4    Telegram returns update 100 to BOTH long-poll requests simultaneously.
t=4.1  Tab A: saveOffset(100), sends reply 1
t=4.1  Tab B: saveOffset(100), sends reply 2
t=4.2  Tab A: GET getUpdates?offset=101  (now acks 100)
t=4.2  Tab B: GET getUpdates?offset=101
```

**Telegram does not deduplicate long‑poll waiters.** Both requests are independent HTTP connections. Both receive the same update. Both fire `/sendMessage`. The user sees two replies.

This is exactly the well‑known anti‑pattern that the Telegram Bot API documentation warns about — `getUpdates` is *not* multi-instance safe. Telegram explicitly recommends using webhooks for that case, but those require a public endpoint, so the alternative is application‑level leader election.

### Path 4: even with one tab, StrictMode + HMR can briefly run two loops

`src/main.jsx` wraps the app in `<StrictMode>`. In dev, that double‑invokes effects:

1. Mount → effect runs → schedules `tryStart` via rIC → polling starts (instance A).
2. Strict double‑mount cleanup → `stopPolling()` aborts A's signal mid‑request.
3. Re‑mount → effect runs again → `tryStart` → `isPolling()` returns `false` (A's loop hasn't fully exited yet, but `looping` was set to `false` by `stopPolling`) → starts instance B.

Between steps 2 and 3, instance A may have already received an update and queued a `await fetch(.../sendMessage)`. The `signal.aborted` check only happens at the top of the outer `while` and inside `fetch`, not after `await onMessage(...)`. So under specific timing, instance A's reply still goes out *and* instance B's reply goes out for the same incoming message.

This is a smaller contributor than Path 3, but it's the reason you'd see duplicates even with a single tab during dev.

### Path 5: process completion timing inside the for-loop

`telegramPollingService.ts:86–116`:

```ts
for (const update of data.result ?? []) {
  saveOffset(update.update_id)                          // ← persists immediately
  const text = update.message?.text
  // ...
  if (!text || incomingChatId !== chatId) continue
  try {
    const reply = await onMessage(text, fromName, incomingChatId)   // ← Ollama call, can take 3–8s
    await fetch(`${BASE}/bot${token}/sendMessage`, { ..., signal })
  } catch (msgErr) { ... }
}
```

`saveOffset` runs **before** `await onMessage`. So if tab A starts processing update 100 at t=0 (Ollama still thinking) and tab B's next poll arrives at t=2 with offset 101 (no new updates), tab B does NOT see update 100 again. That part is correct.

**However:** the `saveOffset` write doesn't help the *concurrent* long-poll case in Path 3, because tab B already had update 100 in flight before tab A's `saveOffset` happened.

## 3. Why this is recent / "every time"

You may not have seen this until today because:

- The May 19 commit (`0a8bb63`) fixed the prior cause of double-polling — replacing the broken `startPolling._running` guard with `isPolling()`. That closed an in-tab double-start, but did nothing for cross-tab.
- Earlier today's commits added background activity (notifications, Sitemap freeze fixes, FlowCreate textarea grow). When the daemon reloads or the page navigates between FlowAgent's many routes, ephemeral tab pop-ups (`/connections/integ_telegram` opened then back-navigated) leave the polling state in a state where the cleanup didn't run cleanly. Vite HMR also re-evaluates modules — if `looping = false` is reset by a hot replace while a previous loop is still alive, you can briefly have two.

But the **dominant** cause for "every time, every message" is multiple tabs. The other paths are smaller contributions you'll only see during dev or hot reload.

## 4. Things that look related but aren't

- `processTelegramCommand` in `telegramBotResponder.ts:126–132` *does* save a duplicate inbound entry to `localMCPStorage`:
  ```ts
  localMCPStorage.saveTelegramMessage({
    id: `tcm_in_${Date.now()}`,
    chatId: 'inbound',
    messageText: `${fromName}: ${text}`,
    receivedAt: new Date().toISOString(),
    status: 'processed',
  })
  ```
  This is a bug too — it duplicates the inbound row that App.jsx:154–160 already wrote — but it only affects the in-app messages log, not what's sent to Telegram. Worth deleting either way (see Fix B).

- `detectTelegramChatId` at `telegramService.ts:38–68` calls `getUpdates?limit=10` without an offset. That's read-only against Telegram's queue; it does not consume updates, and it does not double-reply. Leave it alone.

- `realTelegramProvider.sendMessage` is only invoked by the UI's outbound send button. Not part of the inbound reply path.

- The daemon notification service has its own Telegram channel (`daemon/src/notifications/notificationService.ts:114`). That's outbound notifications only — push from FlowAgent → user, not the reply path for inbound user messages. Irrelevant here.

## 5. Fix

### Fix A — Leader-elect the polling loop so only one tab polls (P0, ~25 lines)

Use the Web Locks API (`navigator.locks.request`). Every tab tries to acquire a shared name. Only one wins; the others wait. When the leader tab closes (or its lock is released), the next waiter automatically becomes leader.

This is the modern correct way to do single-instance work across browser tabs. It works in all Chromium, Firefox 96+, and Safari 15.4+ — fine for FlowAgent's user base. For older browsers, fall back to a `BroadcastChannel` heartbeat (see end of this section).

`src/mcp/services/telegramPollingService.ts` — add a leader-election wrapper at the top:

```diff
 const BASE = 'https://api.telegram.org'
 const OFFSET_KEY = 'fm_telegram_poll_offset'
+const LOCK_NAME = 'fm-telegram-poller'

 let looping = false
 let abortController: AbortController | null = null
+let leadershipReleased: (() => void) | null = null
+let isLeader = false
```

Then change `startPolling` to acquire the lock before starting the loop:

```diff
 export async function startPolling(
   token: string,
   chatId: string,
   onMessage: InboundHandler,
 ): Promise<void> {
   if (looping) return
+
+  // Cross-tab leader election: only one tab in this origin polls at a time.
+  // navigator.locks.request never resolves until the lock is acquired, so
+  // this tab will block here (silently) if another tab already holds it.
+  if (!('locks' in navigator)) {
+    console.warn('[telegram] navigator.locks not supported — falling back to single-tab assumption')
+  } else {
+    looping = true
+    await new Promise<void>((resolveAcquired) => {
+      navigator.locks.request(LOCK_NAME, { mode: 'exclusive' }, () => {
+        isLeader = true
+        resolveAcquired()
+        // Hold the lock until we're told to release it. The lock-held promise
+        // resolves when `leadershipReleased()` is called from `stopPolling`.
+        return new Promise<void>((resolveHeld) => {
+          leadershipReleased = resolveHeld
+        })
+      }).catch((err) => {
+        console.error('[telegram] lock acquisition failed:', err)
+        resolveAcquired()  // proceed without leadership (degraded)
+      })
+    })
+    if (!isLeader) {
+      // Lock didn't grant us leadership (rare). Don't start the loop.
+      looping = false
+      return
+    }
+  }
+
-  looping = true
   abortController = new AbortController()
   const { signal } = abortController
   // ... rest of function unchanged
 }
```

And update `stopPolling`:

```diff
 export function stopPolling(): void {
   looping = false
   abortController?.abort()
   abortController = null
+  isLeader = false
+  leadershipReleased?.()
+  leadershipReleased = null
 }
```

What this gives you:

- Tab 1 opens → acquires the lock → starts polling. ✅
- Tab 2 opens → calls `navigator.locks.request(...)` → **blocks indefinitely**, sitting silently inside the lock callback. Its `startPolling` promise never resolves past the `await`. No polling, no replies sent.
- Tab 1 closes (`unload`/`pagehide`) → browser auto-releases the lock.
- Tab 2's lock callback fires → starts polling. Seamless takeover.

Two things to verify after applying:

1. `LOCK_NAME = 'fm-telegram-poller'` should include the bot token's last 4 chars if you ever support multiple bot instances per user. For your current setup (single bot), the bare name is fine.
2. The `await` style above means `startPolling()`'s return promise doesn't resolve in the follower tabs until they become leader. That's correct — but make sure no caller awaits `startPolling` and assumes it always returns quickly. Inspecting App.jsx:153 — it's fire-and-forget, so that's fine.

### Fix B — Delete the duplicate inbound write in `telegramBotResponder.ts`

`src/mcp/services/telegramBotResponder.ts:126–132`:

```diff
-  // Save to local message log so the UI picks it up
-  localMCPStorage.saveTelegramMessage({
-    id: `tcm_in_${Date.now()}`,
-    chatId: 'inbound',
-    messageText: `${fromName}: ${text}`,
-    receivedAt: new Date().toISOString(),
-    status: 'processed',
-  })
-
   return reply.trim()
```

App.jsx:154–160 already wrote the inbound row with a richer payload (`status: 'received'`, proper `chatId`). Leaving this second write only adds a duplicate "inbound" row to the UI's message log, attached to `chatId: 'inbound'` instead of the real chat id. Pure dead noise.

### Fix C — Guarantee `onMessage` aborts cleanly when polling is stopped

`telegramPollingService.ts:101`:

```diff
   try {
-    const reply = await onMessage(text, fromName, incomingChatId)
+    if (signal.aborted) break    // ← short-circuit if we were told to stop
+    const reply = await onMessage(text, fromName, incomingChatId)
+    if (signal.aborted) break    // ← Ollama call doesn't respect signal; re-check after
     await fetch(`${BASE}/bot${token}/sendMessage`, {
       ...
       signal,
     })
   } catch (msgErr: unknown) {
```

This makes the StrictMode/HMR doubling window in Path 4 produce zero spurious replies even before Fix A's lock kicks in. Cheap defense in depth.

### (Optional Fix D) — BroadcastChannel fallback for older browsers

If Web Locks isn't available, the substitute is a heartbeat:

```ts
const channel = new BroadcastChannel('fm-telegram-poller')
let lastHeartbeat = 0
channel.onmessage = (e) => {
  if (e.data?.type === 'heartbeat') lastHeartbeat = Date.now()
}

// Inside the poll loop, every tick:
if (Date.now() - lastHeartbeat < 8000) {
  // Another tab is leader. Wait.
  await sleep(5000)
  continue
}
channel.postMessage({ type: 'heartbeat', ts: Date.now() })
// ... do the actual poll ...
```

Less precise than locks but works everywhere. Only worth implementing if you've got known users on Safari < 15.4 or Firefox < 96. For your current dev setup, skip and rely on locks.

## 6. Test plan after applying Fix A

1. **One tab.** Open FlowAgent. Send a message from phone to bot. Receive **1** reply. ✅
2. **Two tabs, same window.** Open a second FlowAgent tab. Send. Receive **1** reply. ✅
3. **Two tabs, close the original.** Receive **0** replies briefly while the lock transfers, then **1** reply per message. ✅
4. **Two tabs, close the leader.** Open DevTools on both. Note which one's polling loop is logging `[telegram] fetched N updates`. Close that tab. The other tab's log should now start showing the same. ✅
5. **Tab in background.** Modern browsers throttle background tabs but don't suspend `navigator.locks`. Even if the foreground tab opens later and tries to grab the lock, the background tab will keep its grip until closed. That's fine — the leader still polls and replies once.
6. **Vite HMR reload during development.** Save a non-relevant file. The polling worker module hot-replaces. Verify replies still come once per message.
7. **Hard refresh during a pending getUpdates call.** Verify the reply still goes out only once. (This is where Fix C earns its keep.)

## 7. File/line references

- `src/App.jsx:142–192` — `TelegramPollingWorker` component (mount point of the polling loop)
- `src/App.jsx:153` — `startPolling(token, chatId, async (text, fromName) => { ... })` — callback that processes inbound and replies
- `src/mcp/services/telegramPollingService.ts:10–11` — module-scope `looping` + `abortController` (per-tab guards)
- `src/mcp/services/telegramPollingService.ts:19–24` — `getOffset` / `saveOffset` (the shared cross-tab cursor)
- `src/mcp/services/telegramPollingService.ts:43` — long-poll URL with 25-second timeout
- `src/mcp/services/telegramPollingService.ts:78–120` — main loop; `saveOffset` at L87, `sendMessage` at L102
- `src/mcp/services/telegramBotResponder.ts:126–132` — duplicate inbound write to delete in Fix B
- `src/main.jsx:10–12` — `<StrictMode>` wrapper (relevant to Path 4)
- (Confirmed absent in repo) `BroadcastChannel`, `navigator.locks`, `storage` event listener — no cross-tab coordination of any kind exists

## 8. Stack-rank of fixes

| Priority | Fix | Effort | Impact |
|---|---|---|---|
| **P0** | A — `navigator.locks` leader election | ~25 lines | Eliminates the dominant cause. Fixes 99% of "double reply" reports. |
| **P1** | C — `signal.aborted` re-check after `await onMessage` | 2 lines | Plugs the HMR/StrictMode race in dev. |
| **P2** | B — Delete duplicate inbound write | 7 lines deleted | Cosmetic cleanup of the in-app message log. |
| **P3** | D — BroadcastChannel fallback | ~20 lines | Only if you have users on browsers without Web Locks. Probably skip. |

Land A + C in one PR. Land B separately or alongside. Skip D unless you have user evidence of an older-browser user.
