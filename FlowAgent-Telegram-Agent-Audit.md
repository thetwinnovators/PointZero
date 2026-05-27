# FlowAgent Telegram Agent — Audit of Shipped Code

Reviewed commits `44bcb90` (agent loop), `ccacad0` (L1 patch), `a1b1e19` (leader-elect + abort guards), `18184d5` (extra prompt hardening).

Reviewing as a real user and senior staff engineer, not a linter. Where I label something **suspicious** I'm saying "I can't 100% prove it from code alone but here's why I think it'll fire."

## What Claude shipped vs the spec

P1 was scoped as "classifier + state machine + stub dispatch." What landed is **P1 + P2 image + P2 flight + P2 PPTX + P2 web_search** in a single 418-line file, plus a 64-line `telegramSender.ts` with multipart photo/document upload, plus 186 lines of tests. More than asked, but the architecture is sound and reuses the right existing modules (`fetchCheapestPrice`, `generateImage`, `subscribeJobEvents`).

The code is good. There are **6 real issues** that will affect behavior, ranked by user-visible impact.

---

## 🔴 BUG 1 — `dispatchTask` returns `Promise<string|null>` but the responder treats `null` as "fall through to Ollama"

This is the one that bites your next test.

In `telegramAgent.ts:357–365`:
```ts
async function dispatchTask(...): Promise<string | null> {
  if (task === 'flight_search')  return doFlightSearch(...)  // returns string
  if (task === 'generate_image') return doGenerateImage(...)  // returns null
  ...
  return null  // 'chat' fallback
}
```

`doGenerateImage` and `doGeneratePptx` **legitimately return `null`** because they self-deliver via SSE. That's correct.

But up in `handleTelegramMessage:417` the same `null` from these tasks is returned to the caller.

Now in `telegramBotResponder.ts:91–95`:
```ts
const agentReply = await handleTelegramMessage(text, chatId, fromName)
if (agentReply !== null) return agentReply
// null → agent couldn't classify a task, fall through to Ollama
```

**The bug:** when the user says "generate an image of a ufo", `doGenerateImage` returns `null` (correct — it's self-delivering). The agent passes `null` back. The responder interprets `null` as "agent couldn't classify" and **falls through to Ollama**, which then hits the TASK_PATTERNS regex and replies *"Image generation from Telegram isn't wired up yet."*

So the user sees:
1. `🎨 Generating your image — this usually takes 10–30 seconds…` (from line 250)
2. Right after: `Image generation from Telegram isn't wired up yet.` (from regex fallback)
3. Eventually: the actual photo arrives via SSE

That's a contradiction message between (1) and (3). **The image will still generate and arrive**, but the user gets a "not wired up" message in the middle of it.

**Fix:** distinguish "task dispatched, no immediate reply needed" from "no task classified, please fall through to chat." Two clean options:

**Option A — sentinel string:**
```ts
// In telegramAgent.ts:399
if (task === 'chat') return null  // truly unclassified — fall through

// And dispatchTask becomes:
async function dispatchTask(...): Promise<string> {
  if (task === 'generate_image') {
    await doGenerateImage(slots, output, chatId)
    return ''  // empty string = "dispatched, no immediate reply"
  }
  ...
}
```

Then responder checks `agentReply === null` → fall through to Ollama, `agentReply === ''` → return without sending, anything else → send as reply.

**Option B — typed result:**
```ts
type AgentResult =
  | { kind: 'reply'; text: string }
  | { kind: 'dispatched' }
  | { kind: 'fallthrough' }
```

Cleaner but more refactor. Option A is the 5-line fix.

**Why this didn't show up in the user's last test:** they haven't tested generate-image with the new agent loop yet. The L1 commit on top of the agent commit means the regex pre-check in `telegramBotResponder.ts:113–143` still fires *after* the agent returns null, so they'll see the contradiction the first time they try.

---

## 🟠 BUG 2 — `parseOutputChannel` mis-routes "photo" to `telegram_photo` only sometimes, and "telegram" alone always becomes `telegram_document`

`telegramAgent.ts:182–189`:
```ts
function parseOutputChannel(text: string): OutputChannel {
  const t = text.toLowerCase()
  if (/\btelegram\b|\bhere\b|\bin chat\b|\bphoto\b|\bfile\b|\bdoc\b/.test(t)) {
    return /\bphoto\b|\bimage\b/.test(t) ? 'telegram_photo' : 'telegram_document'
  }
  if (/\blink\b|\burl\b|\bdownload\b/.test(t)) return 'link'
  return 'telegram_document'  // safe default for files
}
```

Scenario: user generates an image, bot asks "How would you like me to send the image — straight to Telegram, or just a link?" User replies **"telegram"**.

`/\btelegram\b/` matches → enters branch → inner check `/\bphoto\b|\bimage\b/` does NOT match "telegram" → returns `'telegram_document'`.

In `doGenerateImage:272–278`:
```ts
if (output === 'telegram_photo') {
  await sendTelegramPhoto(chatId, url, slots.image_prompt)
} else if (output === 'link') {
  await sendTelegramText(chatId, `🎨 Done.\n${url}`)
} else {
  await sendTelegramDocument(chatId, url, `flowagent-${job.id}.png`)
}
```

So a user saying "telegram" to an image clarification gets the image as a **document attachment**, not a photo. That's visibly worse — Telegram renders documents as a tiny filename, not the image preview. The user has to tap to download to see it.

**Fix:** for image/video tasks, the natural default should be `telegram_photo`. Plumb the task through:

```ts
function parseOutputChannel(text: string, task: TaskType): OutputChannel {
  const t = text.toLowerCase()
  if (/\blink\b|\burl\b|\bdownload\b/.test(t)) return 'link'
  if (/\btelegram\b|\bhere\b|\bin chat\b/.test(t)) {
    if (task === 'generate_image' || task === 'generate_video') return 'telegram_photo'
    return 'telegram_document'
  }
  if (/\bphoto\b|\bimage\b/.test(t)) return 'telegram_photo'
  if (/\bfile\b|\bdoc\b/.test(t)) return 'telegram_document'
  // safe default: photo for images, document for everything else
  return (task === 'generate_image' || task === 'generate_video') ? 'telegram_photo' : 'telegram_document'
}
```

Caller already has `pending.task` at the call site (`handleTelegramMessage:382`) — passing it in is one line.

---

## 🟠 BUG 3 — Slot value inserted directly into `slots[awaiting]` skips classification

`telegramAgent.ts:386–390`:
```ts
} else {
  // User is filling a missing task slot
  slots = { ...pending.slots, [pending.awaiting]: text.trim() }
  task = pending.task
  output_channel = null
}
```

Concrete failure: bot asks **"What date do you want to leave? (e.g. June 1)"**. User replies **"June 1"**. We store `slots.depart_date = "June 1"`. Now `REQUIRED_SLOTS` is satisfied so we go straight to `dispatchTask` → `doFlightSearch:209`:

```ts
const departDate: string = slots.depart_date
```

Which is passed straight into `fetchCheapestPrice` → MCP tool param `date: "June 1"`. Google Flights MCP almost certainly wants ISO `YYYY-MM-DD`. Compare with the classifier prompt at line 119 which explicitly says *"Resolve relative dates ('June 1' -> '2026-06-01')"*. That date resolution **only happens on the initial classification path** — not on the clarification path.

**Suspicious:** I can't confirm what the docker_mcp google-flights tool does with a non-ISO date string without invoking it. But: (a) the codebase explicitly normalized this in the classifier, (b) the SSE timeout is 20s, so a tool error with no useful event would produce "I couldn't fetch a live price right now" — the user gets garbage results blamed on the daemon.

**Fix:** When filling slots from clarification, re-resolve relative dates. Cheapest version is a small helper that handles ISO already, plus a re-call to a tiny date-only classifier:

```ts
function normalizeDate(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  // Try native parse first
  const d = new Date(s + (/\d{4}/.test(s) ? '' : ` ${new Date().getFullYear()}`))
  if (!isNaN(d.getTime())) {
    // If date is in past, bump a year
    if (d < new Date()) d.setFullYear(d.getFullYear() + 1)
    return d.toISOString().slice(0, 10)
  }
  return null
}
```

Then in the clarification branch:
```ts
const value = text.trim()
const normalized = (pending.awaiting === 'depart_date' || pending.awaiting === 'return_date')
  ? (normalizeDate(value) ?? value)
  : value
slots = { ...pending.slots, [pending.awaiting]: normalized }
```

Native `Date()` parsing is permissive enough for "June 1", "6/1", "next Monday" is iffy but most one-word answers work. Better than dropping the unresolved string straight into the tool call.

---

## 🟡 BUG 4 — TASK_PATTERNS in responder is now dead code AND a hazard

The L1 commit landed *after* the agent commit. So `telegramBotResponder.ts` now has:

1. Slash commands (lines 47–88)
2. Agent loop call (lines 91–100)
3. Ollama enabled check (lines 103–108)
4. **TASK_PATTERNS regex** (lines 113–143) — still there
5. Hardened identity prompt to Ollama (lines 146–172)

The agent's `chat` task returns `null` and falls through to step 3+. Path 4 only fires when the user says something the classifier labeled `chat` but that matches a task regex. That can happen for:

- Borderline phrasings the model didn't classify ("can you draw something for me?")
- The classifier returning malformed JSON → `task: 'chat'` (line 138–140 catch block)
- Ollama being slow and the `generateResponse` throwing → caught in `handleTelegramMessage`'s caller → falls through

In all those cases, TASK_PATTERNS will return **"Image generation from Telegram isn't wired up yet."** — which is **now a lie**. It IS wired up. The user just got unlucky on classification.

**Fix:** delete TASK_PATTERNS from `telegramBotResponder.ts` entirely (lines 110–144). It was a Layer 1 safety net that's no longer needed and is now actively wrong. The hardened identity prompt + agent classifier together are sufficient.

If you want a fallback safety net, keep one **inverse** rule: if the classifier returned `chat` but the text matches an obvious image/flight/deck verb, **re-classify with a stricter prompt** instead of returning a hand-written refusal. That's a P2 polish, not blocking.

---

## 🟡 BUG 5 — `subscribeJobEvents` closure race + leaked subscription on done-without-URL

`telegramAgent.ts:267–286`:
```ts
let unsubscribe: () => void = () => {}
unsubscribe = await subscribeJobEvents(job.id, async (update: any) => {
  if (update.status === 'done' && (update.outputUrl || update.thumbnailUrl)) {
    unsubscribe()
    ...
  } else if (update.status === 'failed' || update.status === 'cancelled') {
    unsubscribe()
    ...
  }
}).catch(...)
```

Two small issues:

**(a) Done event without a URL** — `update.status === 'done'` but the URL is missing. The callback's `if` is false, the `else if` is false, **nothing unsubscribes**. The SSE connection leaks until the page is reloaded. Not a memory bomb (it'll die on page close) but it sticks around forever otherwise. Add a final clause:

```ts
} else if (update.status === 'done') {
  // Done but no URL — provider weirdness; close anyway
  unsubscribe()
  await sendTelegramText(chatId, '🎨 Image finished but no URL was returned. Check the FlowCreate page.')
}
```

**(b) Race window** — between `subscribeJobEvents` resolving and assigning `unsubscribe`, the daemon could push a `done` event. The callback fires, calls `unsubscribe()`, but `unsubscribe` is still the no-op default. The real unsubscribe (when it eventually arrives) is never called. Closes itself eventually because the SSE server times out, but it's a leak window.

**Suspicious:** I'd want to read `daemonSubscribeJobEvents` to confirm whether onUpdate can fire before the returned cleanup is wired up. The comment in mediaGeneration.js:48 says "Returns a Promise" so the resolution gates everything — most implementations buffer or queue events before the await resolves. If `daemonSubscribeJobEvents` uses an `EventSource` directly, this is a real race; if it uses a Promise that internally buffers, it isn't. Worth a 2-min check.

**Lower-risk pattern** that doesn't depend on that implementation detail:
```ts
let unsubscribe: (() => void) | null = null
let done = false

const handler = async (update: any) => {
  if (done) return
  if (update.status === 'done') {
    done = true
    unsubscribe?.()
    ...
  }
  ...
}

unsubscribe = await subscribeJobEvents(job.id, handler).catch(...)
if (done) unsubscribe?.()  // race: event fired before assign — clean up now
```

---

## 🟡 BUG 6 — `localStorage`-backed pending state survives across users on the same chat polling cursor

`telegramAgent.ts:47–70` stores pending tasks in `localStorage` keyed by `chatId`. The leader-elect commit `a1b1e19` made the polling tab single-source, which is good. But:

**Scenario:** user starts a flight clarification, leaves the browser tab open. Pending state stays in localStorage. They get distracted, browser memory pressure kicks in, you reopen the tab. The polling worker remounts, picks up the long-poll offset, starts receiving messages. User types "JFK" thinking they're in a new conversation. Bot says "Flying to where? → flight dispatched LAX → JFK → 12 hours ago".

The 10-min TTL helps but only if the page was open when the timer "elapsed" — actually wait, `getPending:60` reads `Date.now() - p.createdAt > PENDING_TTL_MS` on every access, so the TTL is correctly evaluated at read time. So 10+ min later it's evicted. OK, that part's fine.

**The actual issue:** localStorage is shared across tabs of the same origin (different from the leader-elect fix which uses navigator.locks for **polling** coordination, not for **state** coordination). If two tabs are open and only one is the leader, the leader writes pending state. If the leader dies and the secondary takes over, **it correctly reads the pending state**. Good.

But: if a second user authenticates with a different Telegram bot in the same browser, the pending state keyed by `chatId` from bot A still applies to bot B's same-numeric-chatId. Vanishingly unlikely in your single-user setup; I'm flagging it because the storage key has no namespace.

**Soft fix (1 line):** include the bot token hash in the key.
```ts
const PENDING_KEY = `fm_telegram_pending_tasks_${hashToken(token)}`
```

Skip this until you ever ship multi-bot. Just noting it.

---

## 🟢 OK BUT NOTABLE — Things I checked that look correct

- **`fetchCheapestPrice` returns `null` price gracefully** — the agent handles it at line 225 with a Google Flights fallback link. Good.
- **`buildLinks` uppercases airports** — classifier prompt asks for uppercase IATA, code uppercases again, defense in depth.
- **Slash commands precede agent loop** — `/topics`, `/summary`, `/scan`, `/help` can't be eaten by the classifier. Good.
- **Async tasks return null + use `void sendTelegramText` for immediate ack** — correct pattern. The "Generating your image…" message goes out immediately, the SSE callback delivers later, the user sees both.
- **`extractJsonObject` handles code fences AND prose preamble** — tests cover the cases that actually break llama3.2:3b output. Good defensive parsing.
- **`generateResponse` failure → JSON.parse error → falls back to `task: 'chat'`** — correct graceful degradation.

---

## What to do, in order

| # | Bug | Effort | Priority |
|---|---|---|---|
| 1 | dispatchTask null vs fallthrough conflict | 10 min | **P0 — fires on next test** |
| 4 | Remove dead TASK_PATTERNS from responder | 2 min | **P0 — same fix, same file** |
| 2 | parseOutputChannel("telegram") → document | 10 min | P1 — visible UX bug |
| 3 | Date normalization on clarification path | 15 min | P1 — broken flight searches |
| 5 | SSE leak on done-without-URL + race | 15 min | P2 — cosmetic + memory hygiene |
| 6 | localStorage key namespacing | 1 min | P3 — only matters for multi-bot |

Bugs 1 + 4 are the same code path and should land in one commit. They're the difference between "user sees a contradiction message in the middle of image generation" and "agent loop works clean end-to-end."

---

## After the fixes

The first end-to-end test that should work cleanly:

1. User: "generate an image of a ufo over manhattan"
2. Bot: "🎨 Got it. How would you like me to send the image — straight to Telegram, or just a link?"
3. User: "telegram"
4. Bot: "🎨 Generating your image — this usually takes 10–30 seconds…"
5. *(10–30s later)* Bot: posts the actual image as a photo (not a document)
6. No contradiction message, no "wired up yet" fallback.

If that works, the architecture is solid and the rest is polish.

---

## Commit message for fixes 1 + 4

```
fix(telegram): distinguish async-dispatched tasks from chat fallthrough

doGenerateImage and doGeneratePptx return null because they self-deliver
via SSE — but the responder treated null as "agent couldn't classify"
and fell through to the TASK_PATTERNS regex, which returned a stale
"image generation isn't wired up yet" message in the middle of a real
image generation.

- dispatchTask now returns '' (empty) for async-dispatched tasks and
  null only for the chat fallthrough case
- Removed TASK_PATTERNS from telegramBotResponder — it was a Layer 1
  safety net that's now actively wrong post-agent-loop
- Hardened identity prompt remains as the chat-fallback safety
```
