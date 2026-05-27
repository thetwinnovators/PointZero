# FlowAgent — Telegram Task Execution Spec

**Date:** 2026‑05‑25
**Repo:** `thetwinnovators/FM-AI`
**Author of brief:** JENO TV
**Author of spec:** Code review (this doc)

> Senior engineer + product framing. Concrete, grounded in actual files. No bandaids.

---

## 0. Does this make sense?

Yes — and it's the right next step for Telegram. You've already wired the **chat replies** path; what you're describing is the **agent loop** path: parse intent, run a tool, send the artifact back over Telegram. Your three examples form a clean test matrix:

| User says | Output type | What FlowAgent must do |
|---|---|---|
| "Find the cheapest flight ATL → MCO, leave June 1, 4-day stay. Send the link to book." | **Link** | Parse intent → call `fetchCheapestPrice` → format Google Flights URL → `sendMessage` with the link |
| "Generate an image of an AI robot working on code, then send it back to me on Telegram." | **Image** | Parse intent → call `generateImage` → wait for `status=done` → `sendPhoto` with the image bytes/URL |
| "Create a PPT presentation on AX." | **Unspecified** | Parse intent → recognize output channel is missing → ask "How would you like me to send you the presentation?" → wait → execute on next reply |

The shape is right. Below is what it takes to actually build it on top of the code that already exists.

---

## 1. What FlowAgent already has (good news — most of the plumbing exists)

You don't need a from-scratch rewrite. The reusable pieces are already there:

- **Telegram inbound + outbound text** — `src/mcp/services/telegramPollingService.ts` polls `getUpdates`, calls `onMessage(text, fromName, chatId)`, and posts replies to `/sendMessage`. Plug new behavior into the existing `onMessage` callback at `src/App.jsx:153`.
- **Telegram bot dispatcher** — `src/mcp/services/telegramBotResponder.ts:36` already routes `/help`, `/topics`, `/summary`, `/scan`, and free-text → Ollama. This is the natural home for intent classification and tool dispatch.
- **Flight pricing** — `fetchCheapestPrice({ origin, dest, departDate, returnDate, tripType })` is **exported** at `src/flow-globe/FlightSearch.jsx:97`. It already returns `{ price, options }` and the helper `buildLinks(watch)` at L165 produces Google Flights + Kayak booking URLs. The Telegram handler can import and call this directly — no UI required.
- **Image generation** — `generateImage({ prompt, model, width, height, provider })` at `src/lib/mediaGeneration.js:15` returns a job with `thumbnailUrl`. Daemon side stores the final image at a stable URL the daemon serves. The Telegram handler can `subscribeJobEvents(jobId, onUpdate)` and on `status=done` grab the image URL.
- **Daemon tools registry** — `daemon/src/tools/registry.ts` already maps `docker_mcp::*` tool IDs to MCP server calls. Future tools (search flights via a different provider, real-time web, PPT generation) drop into this same registry without touching the Telegram code.
- **Workflow executor** — `src/views/workflows/workflowExecutor.js` already has a `runTool({ toolId, input, sourceSurface })` function. Same pattern works for "Telegram-triggered tool calls."

What's missing is the **glue**: an intent classifier, an output-channel arbiter, a per-chat "pending question" state, and Telegram-side `sendPhoto`/`sendDocument` helpers.

## 2. The architecture you want

```
┌─────────────────────────────────────────────────────────────────────┐
│  Telegram                                                           │
└──────────┬──────────────────────────────────────────────────────────┘
           │ user text                                ↑ reply (text / photo / doc)
           ▼                                          │
┌─────────────────────────────────────────────────────────────────────┐
│  telegramPollingService.onMessage                                   │
│  (src/App.jsx:153 callback)                                         │
└──────────┬──────────────────────────────────────────────────────────┘
           │
           ▼
┌─────────────────────────────────────────────────────────────────────┐
│  telegramAgent.handle(text, chatId, fromName)        ← NEW MODULE   │
│                                                                     │
│  1. Check pending-clarification state for this chatId               │
│     • if yes → merge old + new, continue                            │
│  2. Classify intent → { task, slots, output_channel }               │
│  3. Resolve missing slots                                           │
│     • output_channel missing? → ask + persist pending state         │
│     • critical task slot missing (e.g. dates)? → ask                │
│  4. Dispatch to the right tool                                      │
│     • flight_search   → fetchCheapestPrice + buildLinks             │
│     • generate_image  → generateImage + subscribeJobEvents          │
│     • generate_pptx   → daemon pptx tool                            │
│     • web_search      → daemon SearXNG / firecrawl                  │
│     • …                                                             │
│  5. Format + deliver to the chosen output channel                   │
│     • text   → sendMessage                                          │
│     • image  → sendPhoto                                            │
│     • file   → sendDocument                                         │
│     • link   → sendMessage with inline-keyboard button              │
└─────────────────────────────────────────────────────────────────────┘
```

The agent is a **state machine per chat id**, not a stateless responder. That's the key shift from today's code.

## 3. Build order (P0 → P3)

Phased so each phase delivers a working slice you can test on your phone.

### Phase 1 — Intent classifier + pending-clarification state (P0, ~1 day)

This is the foundation everything else sits on. Without it you cannot tell "find a flight" from "what's a flight" from "remember that I prefer aisle seats."

**New file:** `src/mcp/services/telegramAgent.ts`

```ts
import { generateResponse } from '../../lib/llm/ollama.js'
import { fetchCheapestPrice, buildLinks } from '../../flow-globe/FlightSearch.jsx'
import { generateImage, subscribeJobEvents } from '../../lib/mediaGeneration.js'
import { sendTelegramText, sendTelegramPhoto, sendTelegramDocument } from './telegramSender.js'

interface PendingTask {
  task: TaskType
  slots: Record<string, string | undefined>
  awaiting: 'output_channel' | string  // which slot we asked for
  createdAt: number
}

type TaskType =
  | 'flight_search'
  | 'generate_image'
  | 'generate_video'
  | 'generate_pptx'
  | 'web_search'
  | 'chat'  // fallback to free-form

const PENDING_KEY = 'fm_telegram_pending_tasks'      // chatId → PendingTask
const PENDING_TTL_MS = 10 * 60 * 1000                // 10 min — clarifications expire

function loadPending(): Record<string, PendingTask> {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY) ?? '{}') } catch { return {} }
}
function savePending(state: Record<string, PendingTask>): void {
  localStorage.setItem(PENDING_KEY, JSON.stringify(state))
}
function getPending(chatId: string): PendingTask | null {
  const all = loadPending()
  const p = all[chatId]
  if (!p) return null
  if (Date.now() - p.createdAt > PENDING_TTL_MS) {
    delete all[chatId]; savePending(all); return null
  }
  return p
}
function setPending(chatId: string, p: PendingTask): void {
  const all = loadPending(); all[chatId] = p; savePending(all)
}
function clearPending(chatId: string): void {
  const all = loadPending(); delete all[chatId]; savePending(all)
}
```

**Intent classification** — use Ollama with a strict JSON-schema prompt. Small models like `llama3.2:3b` are *adequate* for classification when the schema is short and the candidate set is fixed (you saw the opposite earlier today — the model freelanced because the action set was implicit). Be explicit and constrain.

```ts
async function classifyIntent(text: string): Promise<{
  task: TaskType
  slots: Record<string, string | undefined>
  output_channel?: 'telegram_text' | 'telegram_photo' | 'telegram_document' | 'link'
  confidence: number
}> {
  const prompt = `
You are an intent parser for a personal-research assistant. Output ONLY a single JSON object.
No prose, no markdown, no explanation. No code fences.

Schema:
{
  "task": "flight_search" | "generate_image" | "generate_video" | "generate_pptx" | "web_search" | "chat",
  "slots": {
    "origin": string|null,           // 3-letter airport, only for flight_search
    "destination": string|null,
    "depart_date": string|null,      // YYYY-MM-DD
    "return_date": string|null,
    "stay_days": number|null,
    "image_prompt": string|null,     // for generate_image / generate_video
    "deck_topic": string|null,       // for generate_pptx
    "search_query": string|null      // for web_search
  },
  "output_channel": "telegram_text" | "telegram_photo" | "telegram_document" | "link" | null,
  "confidence": 0.0 - 1.0
}

Rules:
- Today's date is ${new Date().toISOString().slice(0, 10)}. Resolve relative dates ("June 1" → "${new Date().getFullYear()}-06-01"; pick next year if past).
- If stay_days is given (e.g. "4-day stay") AND return_date is null, compute return_date = depart_date + stay_days.
- "Send the link", "send me the link" → output_channel "link" (still uses telegram_text under the hood, but distinguishes intent).
- "Send it to me on telegram" with image/video → output_channel telegram_photo / telegram_document.
- If output_channel is not explicitly stated and the task produces a file/image, return output_channel = null (caller will ask).
- For "chat" task, slots are all null and output_channel = "telegram_text".

User: "${text.replace(/"/g, '\\"')}"
`.trim()

  const raw = await generateResponse(prompt)
  try {
    const parsed = JSON.parse(extractJsonObject(raw))
    return parsed
  } catch {
    return { task: 'chat', slots: {}, confidence: 0.0 }
  }
}

// llama3.2:3b sometimes wraps JSON in code fences or adds explanation —
// extract the first {...} balanced block.
function extractJsonObject(s: string): string {
  const start = s.indexOf('{')
  if (start === -1) return '{}'
  let depth = 0
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++
    else if (s[i] === '}') { depth--; if (depth === 0) return s.slice(start, i + 1) }
  }
  return '{}'
}
```

**Required-slots table** — declarative, easy to extend:

```ts
const REQUIRED_SLOTS: Record<TaskType, string[]> = {
  flight_search:   ['origin', 'destination', 'depart_date'],
  generate_image:  ['image_prompt'],
  generate_video:  ['image_prompt'],
  generate_pptx:   ['deck_topic'],
  web_search:      ['search_query'],
  chat:            [],
}

const FILE_OUTPUT_TASKS: Set<TaskType> = new Set([
  'generate_image', 'generate_video', 'generate_pptx',
])
```

**Main entry point:**

```ts
export async function handleTelegramMessage(
  text: string,
  chatId: string,
  fromName: string,
): Promise<string | null> {
  // 1. Merge pending state if any
  const pending = getPending(chatId)
  let task: TaskType, slots: Record<string, any>, output_channel: string | null
  if (pending) {
    // User is responding to our previous question
    if (pending.awaiting === 'output_channel') {
      output_channel = parseOutputChannel(text)  // "telegram", "send it here", etc.
      task = pending.task
      slots = pending.slots
    } else {
      // Filling a task slot
      slots = { ...pending.slots, [pending.awaiting]: text.trim() }
      task = pending.task
      output_channel = null
    }
    clearPending(chatId)
  } else {
    // 2. Fresh classification
    const c = await classifyIntent(text)
    task = c.task; slots = c.slots; output_channel = c.output_channel ?? null
  }

  // 3. Resolve missing task slots
  const missing = REQUIRED_SLOTS[task].filter((k) => !slots[k])
  if (missing.length > 0) {
    setPending(chatId, { task, slots, awaiting: missing[0], createdAt: Date.now() })
    return askForSlot(task, missing[0])
  }

  // 4. Resolve missing output channel
  if (FILE_OUTPUT_TASKS.has(task) && !output_channel) {
    setPending(chatId, { task, slots, awaiting: 'output_channel', createdAt: Date.now() })
    return askForOutputChannel(task)
  }

  // 5. Dispatch
  return dispatchTask(task, slots, output_channel ?? 'telegram_text', chatId)
}

function askForSlot(task: TaskType, slot: string): string {
  if (task === 'flight_search' && slot === 'origin')       return '✈️ Which airport are you leaving from?'
  if (task === 'flight_search' && slot === 'destination')  return '✈️ Where to?'
  if (task === 'flight_search' && slot === 'depart_date')  return '✈️ What date do you want to leave? (e.g. June 1)'
  if (task === 'generate_image' && slot === 'image_prompt') return '🎨 What should I generate?'
  if (task === 'generate_pptx' && slot === 'deck_topic')   return '📊 What topic should the presentation cover?'
  return `I need one more detail: ${slot}`
}

function askForOutputChannel(task: TaskType): string {
  if (task === 'generate_image')  return '🎨 Got it. How would you like me to send the image — straight to Telegram, or just a link?'
  if (task === 'generate_video')  return '🎬 Got it. How would you like the video — Telegram upload, or a link?'
  if (task === 'generate_pptx')   return '📊 Got it. How would you like me to send the presentation? (Telegram file or download link)'
  return 'How would you like me to send the result?'
}

function parseOutputChannel(text: string): string {
  const t = text.toLowerCase()
  if (/\btelegram\b|\bhere\b|\bin chat\b|\bphoto\b|\bfile\b|\bdoc\b/.test(t)) {
    return /\bphoto\b|\bimage\b/.test(t) ? 'telegram_photo' : 'telegram_document'
  }
  if (/\blink\b|\burl\b|\bdownload\b/.test(t)) return 'link'
  return 'telegram_document'  // safe default for files
}
```

After Phase 1 lands, your Telegram bot can correctly identify intent and ask for missing details. It still can't execute anything — that's Phase 2.

### Phase 2 — Dispatch the three example tasks (P0, ~1–2 days)

Build the dispatcher and one task per kind to validate each output type.

```ts
async function dispatchTask(
  task: TaskType,
  slots: Record<string, any>,
  output: string,
  chatId: string,
): Promise<string | null> {
  if (task === 'flight_search')  return doFlightSearch(slots, output, chatId)
  if (task === 'generate_image') return doGenerateImage(slots, output, chatId)
  if (task === 'generate_pptx')  return doGeneratePptx(slots, output, chatId)
  if (task === 'web_search')     return doWebSearch(slots, output, chatId)
  // Fallback to existing free-text Ollama path
  return null
}
```

**(a) Flight search — link output**

```ts
async function doFlightSearch(slots: any, _output: string, chatId: string): Promise<string> {
  // Send a quick acknowledgement so the user knows we got it
  sendTelegramText(chatId, `🔎 Looking for ${slots.origin} → ${slots.destination} on ${slots.depart_date}…`)

  // Compute return date from stay_days if needed
  const departDate = slots.depart_date
  const returnDate = slots.return_date ?? (slots.stay_days
    ? addDays(slots.depart_date, Number(slots.stay_days))
    : null)
  const tripType = returnDate ? 'roundtrip' : 'oneway'

  const { price, options } = await fetchCheapestPrice({
    origin: slots.origin,
    dest: slots.destination,
    departDate,
    returnDate,
    tripType,
  })

  if (price == null) {
    return [
      "I couldn't fetch a live price — Google Flights MCP may be offline.",
      "Here's the search anyway:",
      buildLinks({ origin: slots.origin, dest: slots.destination, departDate, returnDate, tripType })[0].url,
    ].join('\n')
  }

  const link = buildLinks({ origin: slots.origin, dest: slots.destination, departDate, returnDate, tripType })[0].url

  return [
    `✈️ <b>${slots.origin} → ${slots.destination}</b>`,
    `${departDate}${returnDate ? ` – ${returnDate}` : ''} · ${tripType === 'roundtrip' ? 'Round-trip' : 'One-way'}`,
    '',
    `Cheapest found: <b>$${price}</b>`,
    options[0] ? `${options[0].airline} · ${options[0].duration}` : '',
    '',
    `<a href="${link}">Book on Google Flights →</a>`,
  ].filter(Boolean).join('\n')
}
```

The first thing this does is **send a "looking now…" message** because flight pricing can take 10–20 seconds. Without that, Telegram users will repeat their query thinking it didn't land.

**(b) Image generation — photo output**

The image flow is async — `generateImage` returns a `jobId`, and the actual image lands later via SSE. You don't want to block the polling loop's `for` iteration for 30 seconds, so the dispatcher needs to fire and forget while subscribing to the job:

```ts
async function doGenerateImage(slots: any, output: string, chatId: string): Promise<string | null> {
  sendTelegramText(chatId, '🎨 Generating your image — this usually takes 10–30 seconds…')

  const job = await generateImage({
    prompt: slots.image_prompt,
    model: 'black-forest-labs/FLUX.1-schnell',
    width: 1024,
    height: 1024,
  })

  if (!job?.id) {
    return '⚠️ Image generation failed to start. Check that the daemon and Fal/Higgsfield are connected.'
  }

  // Subscribe to the SSE stream and deliver when done.
  const unsubscribe = await subscribeJobEvents(job.id, async (update) => {
    if (update.status === 'done' && update.outputUrl) {
      unsubscribe()
      if (output === 'telegram_photo') {
        await sendTelegramPhoto(chatId, update.outputUrl, slots.image_prompt)
      } else if (output === 'link') {
        await sendTelegramText(chatId, `🎨 Done.\n${update.outputUrl}`)
      } else {
        await sendTelegramDocument(chatId, update.outputUrl, `flowagent-${job.id}.png`)
      }
    } else if (update.status === 'failed' || update.status === 'cancelled') {
      unsubscribe()
      await sendTelegramText(chatId, `⚠️ Image generation failed: ${update.error ?? 'unknown error'}`)
    }
  })

  // Return null — no immediate reply; the SSE handler sends the final message.
  // (Caller in App.jsx:153 must tolerate `null` returns — see Phase 4 polling-service tweak.)
  return null
}
```

**Critical implementation detail:** the daemon must serve the generated image at a URL that Telegram's servers can reach. If the daemon is on `http://127.0.0.1:9099/jobs/abc/output.png`, Telegram cannot fetch that — it's localhost. You have two options:

1. **Upload bytes to Telegram directly.** `sendPhoto` accepts multipart form data. The Telegram side fetches the file from your daemon URL into a buffer, then POSTs that buffer to `api.telegram.org`. The daemon serves the bytes via its existing job-output endpoint; the browser proxies them.
2. **Upload to a public host first.** Use a temporary CDN like `tmpfiles.org` or your own S3. Then pass the public URL to Telegram. Slower, more dependencies — skip for now.

Go with option 1. Add to `telegramSender.ts`:

```ts
export async function sendTelegramPhoto(chatId: string, imageUrl: string, caption?: string) {
  const { token } = getTelegramConfig()
  // Fetch the image bytes via the daemon (or local URL the browser can reach)
  const bytes = await fetch(imageUrl).then((r) => r.blob())
  const form = new FormData()
  form.append('chat_id', chatId)
  if (caption) form.append('caption', caption)
  form.append('photo', bytes, 'flowagent.png')
  await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form })
}

export async function sendTelegramDocument(chatId: string, fileUrl: string, filename: string) {
  const { token } = getTelegramConfig()
  const bytes = await fetch(fileUrl).then((r) => r.blob())
  const form = new FormData()
  form.append('chat_id', chatId)
  form.append('document', bytes, filename)
  await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: 'POST', body: form })
}
```

The fact that the bot runs in the browser is a feature here — the browser is already on the same network as the daemon, so it can read `localhost:9099` and forward the bytes to Telegram. No reverse proxy needed.

**(c) PPTX generation — file output**

The daemon already has `pptxgenjs` (`daemon/package.json:24`). You need a daemon endpoint that takes `{ topic }` and returns a PPTX file. The Telegram dispatcher:

```ts
async function doGeneratePptx(slots: any, output: string, chatId: string): Promise<string | null> {
  sendTelegramText(chatId, `📊 Building a presentation on "${slots.deck_topic}"…`)

  const job = await fetch('/api/daemon-proxy/tools/generate-pptx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: slots.deck_topic }),
  })
  if (!job.ok) return '⚠️ PPTX generation failed.'
  const { fileUrl, filename } = await job.json()

  if (output === 'telegram_document') {
    await sendTelegramDocument(chatId, fileUrl, filename)
    return null
  } else {
    return `📊 Done.\n${fileUrl}`
  }
}
```

This requires a new daemon route `POST /tools/generate-pptx` — defer to Phase 3 since the wiring is the new part, not the slide generation. For Phase 2 you can stub it to return a placeholder one-slide deck so the end-to-end Telegram flow is testable.

### Phase 3 — Wire it into the existing Telegram bot (P0, ~30 min)

`src/mcp/services/telegramBotResponder.ts:40` currently does:

```ts
const cmd = text.trim().toLowerCase()
if (cmd === '/help') { ... }
if (cmd === '/topics') { ... }
// ... slash commands
// fallthrough: free-form → Ollama
```

Insert the agent **before** the Ollama fallback:

```diff
   // ── /scan ────────────────────────────────────────────────────────────────
   if (cmd === '/scan') { ... }

+  // ── Agent loop — try to parse and execute a task ──────────────────────────
+  if (!cmd.startsWith('/')) {  // skip for slash commands we handle above
+    try {
+      const agentReply = await handleTelegramMessage(text, /* chatId */, fromName)
+      if (agentReply !== null) return agentReply
+      // null means the agent took an async action and will reply itself later
+      return ''  // empty string → polling service skips its own sendMessage
+    } catch (e) {
+      console.error('[telegram-agent] failed:', e)
+      // Fall through to Ollama for graceful degradation
+    }
+  }

   // ── free-text → Ollama (fallback) ────────────────────────────────────────
```

You'll need to pass `chatId` through. The current signature `processTelegramCommand(text, fromName)` drops the chat id. Change it to `processTelegramCommand(text, fromName, chatId)` at the two call sites:

- `src/App.jsx:163` — already has `chatId` in closure scope
- `src/mcp/services/telegramPollingService.ts:101` — already passes `incomingChatId`

Then at the polling-service level, **let the agent suppress the default sendMessage**:

`src/mcp/services/telegramPollingService.ts:101–111`:

```diff
   const reply = await onMessage(text, fromName, incomingChatId)
-  await fetch(`${BASE}/bot${token}/sendMessage`, {
-    method: 'POST',
-    headers: { 'Content-Type': 'application/json' },
-    body: JSON.stringify({
-      chat_id: chatId,
-      text: reply,
-      parse_mode: 'HTML',
-    }),
-    signal,
-  })
+  if (reply && reply.length > 0) {
+    await fetch(`${BASE}/bot${token}/sendMessage`, {
+      method: 'POST',
+      headers: { 'Content-Type': 'application/json' },
+      body: JSON.stringify({
+        chat_id: chatId,
+        text: reply,
+        parse_mode: 'HTML',
+      }),
+      signal,
+    })
+  }
```

Now async tasks (image, video, PPTX) can return `null`/`''` and the agent's own `sendTelegramText` / `sendTelegramPhoto` calls deliver the artifact when ready, without a stray empty message hitting Telegram first.

### Phase 4 — Polish + safety (P1, ~half day)

Things to do once Phase 1–3 is working:

1. **Confirmation step for irreversible actions.** A flight search is read-only; an image generation costs ~$0.003. PPTX is free locally. But if you ever wire purchases or external API calls with costs, gate them behind "Reply YES to confirm" using the same pending-task state machine.

2. **Per-chat allow-list.** `src/App.jsx:148` already reads `integration.config.chatId`. The polling service filters to that chat at `telegramPollingService.ts:96`. So no random user can talk to your bot. Keep it that way and don't relax the filter when you add features.

3. **Rate limiting.** Add a simple per-chat token bucket: max 5 tasks per minute. Without this, a malformed user-side automation could spam image generations and burn Fal/Higgsfield credits.

4. **Surface the bot's running state.** When the polling loop is down (daemon disconnected, leader election in another tab — see the *Telegram Double Reply Fix* doc), the user has no way to know. Add `/status` command:
   ```ts
   if (cmd === '/status') {
     return [
       `🟢 FlowAgent online`,
       `Daemon: ${daemonInfo ? '✅' : '❌'}`,
       `Ollama: ${ollamaOk ? '✅' : '❌'}`,
       `Image gen: ${falOk || higgsOk ? '✅' : '❌'}`,
     ].join('\n')
   }
   ```

5. **Conversation memory.** Right now each Telegram message is parsed in isolation (except the explicit "pending clarification" state). For multi-turn refinement ("change the prompt — make the robot blue"), keep the last 3 user/assistant pairs per chat id in `localStorage` and feed them into the classifier prompt as context.

6. **Telegram inline keyboards for binary choices.** Instead of "How would you like me to send the presentation? (Telegram file or download link)" as text the user types back, attach an inline keyboard with two buttons:
   ```json
   "reply_markup": { "inline_keyboard": [[
     { "text": "📎 Telegram file", "callback_data": "out:document" },
     { "text": "🔗 Download link",  "callback_data": "out:link" }
   ]]}
   ```
   Requires handling `callback_query` updates (add to `allowed_updates`). Much smoother UX once you've got the basics working.

## 4. Specific test cases to land with the feature

Drop these into `src/mcp/services/__tests__/telegramAgent.test.ts`:

```ts
describe('classifyIntent', () => {
  it('parses flight search with stay_days', async () => {
    const r = await classifyIntent('Find me the cheapest flight from atl to mco for a four day stay. I want to leave June 1st. Please send a link to book the flight.')
    expect(r.task).toBe('flight_search')
    expect(r.slots.origin).toBe('ATL')
    expect(r.slots.destination).toBe('MCO')
    expect(r.slots.depart_date).toMatch(/^\d{4}-06-01$/)
    expect(r.slots.stay_days).toBe(4)
    expect(r.output_channel).toBe('link')
  })

  it('parses image generation with explicit telegram output', async () => {
    const r = await classifyIntent('Generate an image of a AI robot working on code, then send it back to me on telegram.')
    expect(r.task).toBe('generate_image')
    expect(r.slots.image_prompt).toMatch(/robot.*code|code.*robot/i)
    expect(r.output_channel).toBe('telegram_photo')
  })

  it('leaves output_channel null when unspecified', async () => {
    const r = await classifyIntent('Create a ppt presentation on AX.')
    expect(r.task).toBe('generate_pptx')
    expect(r.slots.deck_topic).toBe('AX')
    expect(r.output_channel).toBeNull()
  })
})

describe('handleTelegramMessage state machine', () => {
  it('asks for output channel when missing', async () => {
    const reply = await handleTelegramMessage('Create a ppt presentation on AX.', '123', 'user')
    expect(reply).toMatch(/how would you like me to send/i)
    expect(getPending('123')?.awaiting).toBe('output_channel')
  })

  it('completes the task on follow-up reply', async () => {
    // First turn — bot asks
    await handleTelegramMessage('Create a ppt presentation on AX.', '123', 'user')
    // Second turn — user answers
    const reply2 = await handleTelegramMessage('telegram', '123', 'user')
    // Either returns null (async dispatch) or includes the file in flight
    expect(getPending('123')).toBeNull()
  })

  it('expires pending after 10 minutes', async () => {
    setPending('123', { task: 'generate_pptx', slots: {}, awaiting: 'output_channel', createdAt: Date.now() - 11 * 60 * 1000 })
    expect(getPending('123')).toBeNull()
  })
})
```

## 5. Risks and where this can go wrong

**(a) Intent classification on `llama3.2:3b` will be wrong some of the time.** That's the model class you're running today (see the screenshot you sent earlier). For the three example tasks above, 3b is *just* good enough if you constrain the JSON schema tightly — but expect ~10–15% of edge cases to misclassify. Mitigations:

- Show the user what you parsed before executing irreversible/expensive actions: "I'll search ATL→MCO June 1 to June 5, send the link. Reply OK to proceed or correct anything."
- For the cheap read-only tasks (flight search), just run it — the user can re-ask if wrong.
- If you upgrade Ollama to `llama3.1:8b` or `qwen2.5:7b`, classification reliability jumps to ~95% with the same prompt. Worth doing as soon as the rest is stable.

**(b) The bot replies asynchronously for image/video tasks.** Users who don't see an immediate text response will assume it failed. The "🎨 Generating your image…" placeholder before the real send is non-negotiable.

**(c) Long-running tasks (PPTX with 10+ slides, video generation) can take 30s–2min.** Telegram doesn't time out the bot but the polling loop sits inside the `for (const update of updates)` iteration. If you process a slow task synchronously, you block the next user message. Fix this by making `dispatchTask` always return immediately and emit the final result via the side-channel `sendTelegram*` helpers — exactly the pattern used in `doGenerateImage` above. **Apply this pattern for every task that can take > 5 seconds.**

**(d) The daemon must be running.** The Telegram-Double-Reply fix doc covers leader election; the Desktop-App-Fix doc covers daemon auto-start on login. Land those first or you'll be debugging "why didn't the bot reply" instead of building features.

**(e) Output channel ambiguity.** "Send me the flight" — text? link? screenshot of Google Flights? The agent should default to text-with-link for flights (it's the most useful form factor) and never ask for clarification on the flight task. The "ask if missing" rule applies only to **file-producing** tasks (image, video, PPTX, PDF) — that's why `FILE_OUTPUT_TASKS` is a separate set.

## 6. What to build first this week

If you're laying this out across nights:

| Night | Build | Test |
|---|---|---|
| 1 | `telegramAgent.ts` skeleton + `classifyIntent` + pending state | Unit tests + send 5 different prompts via Telegram, verify the parsed intent shows in console logs |
| 2 | `doFlightSearch` + wire into responder | Send the ATL → MCO prompt verbatim. Receive a link. |
| 3 | `sendTelegramPhoto` + `doGenerateImage` with SSE subscription | Send the robot-image prompt. Receive the image. |
| 4 | Daemon PPTX endpoint + `doGeneratePptx` + output-channel clarification | Send "Create a PPT on AX." See the question. Reply "telegram." Receive the file. |
| 5 | Inline keyboards + `/status` + rate limiting | Polish, then send the spec to whoever's testing |

End of night 4 = the three examples you gave all work end-to-end.

---

## File/line references

- `src/App.jsx:153` — Telegram `onMessage` callback (entry point for the new dispatcher)
- `src/mcp/services/telegramBotResponder.ts:36–134` — current command router; insert agent before Ollama fallback
- `src/mcp/services/telegramPollingService.ts:101–111` — sendMessage block; gate on non-empty reply
- `src/flow-globe/FlightSearch.jsx:97–161` — `fetchCheapestPrice` (reusable from Telegram)
- `src/flow-globe/FlightSearch.jsx:165–189` — `buildLinks` (Google Flights / Kayak URL builder)
- `src/lib/mediaGeneration.js:15–58` — `generateImage`, `subscribeJobEvents`
- `src/lib/llm/ollama.js` — `generateResponse` (used by classifier)
- `daemon/package.json:24` — `pptxgenjs` already a dep; no new install needed for slides
- `daemon/src/tools/registry.ts:140–170` — `docker_mcp::*` routing for future external tools
