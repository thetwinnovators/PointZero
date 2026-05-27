# FlowAgent — Telegram Layer 1 Hallucination Fix

**File:** `src/mcp/services/telegramBotResponder.ts`
**Scope:** Stop the bot from lying about doing tasks. No dispatch yet — that's Layer 2.
**Effort:** ~15 min, ~30 lines net change
**Risk:** Low. Only changes the prompt sent to Ollama and removes the topics/signals injection that's seeding the hallucination.

---

## What this fix does

1. **Removes the `topics` + `signals` context injection** from the prompt. That's where "Claude Design" and "Claude Code" came from — they're items in your tracked topics, the model latched onto them as if they were tools it owned.
2. **Adds an IDENTITY + CAPABILITY LIMITS block** with explicit refusal examples for the four task types the model has been hallucinating about (image, flight, deck, file).
3. **Adds a tiny intent pre-check** that catches the most common task verbs before Ollama runs and returns a deterministic "not wired up yet" reply. This means even if the model goes off the rails, common requests like "generate an image of X" never reach it.
4. **Keeps everything else** — `/help`, `/topics`, `/summary`, `/scan` still work identically.

This will NOT make Telegram tasks actually execute. That requires Layer 2 (the agent loop in `FlowAgent-Telegram-Task-Execution-Spec.md`). What it WILL do is stop the bot from claiming it's doing things it can't do.

---

## The patch

### Change 1 — Replace lines 95–108

**BEFORE (current, lines 95–108):**

```ts
  const topics = getStoredTopics()
  const signals = getTopSignals(5)
  const ctx = [
    topics.length ? `Tracked topics: ${topics.map((t) => t.name).join(', ')}.` : '',
    signals.length ? `Top signals: ${signals.map((s) => s.title).join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ')

  const prompt =
    `You are FlowAgent AI, a concise personal research assistant for a solo creator. ` +
    (ctx ? `Context — ${ctx} ` : '') +
    `${fromName} asks: "${text}"\n\n` +
    `Reply in 1–3 sentences. Plain text only, no markdown.`
```

**AFTER:**

```ts
  // ── Pre-check: catch task requests before Ollama can hallucinate ─────────
  // Layer 2 (see FlowAgent-Telegram-Task-Execution-Spec.md) will replace these
  // with real dispatch. Until then we return honest "not wired up" messages so
  // the bot stops claiming it's doing work it can't do.
  const TASK_PATTERNS: Array<{ re: RegExp; reply: string }> = [
    {
      re: /\b(generate|create|make|draw|render)\s+(an?\s+)?(image|picture|photo|pic|illustration|render)\b/i,
      reply:
        "Image generation from Telegram isn't wired up yet. " +
        'Open FlowAgent in the browser and use the image tool there — ' +
        "I'll add Telegram dispatch in the next build.",
    },
    {
      re: /\b(find|search|look\s*up|book)\s+(a\s+)?(flight|flights|fare|fares)\b/i,
      reply:
        "Flight search from Telegram isn't wired up yet. " +
        'Use the Flight Search page in FlowAgent for now.',
    },
    {
      re: /\b(generate|create|make|build)\s+(a\s+)?(deck|slides|presentation|pptx|powerpoint)\b/i,
      reply:
        "Slide generation from Telegram isn't wired up yet. " +
        'Use the deck tool in the FlowAgent web app.',
    },
    {
      re: /\b(send|deliver|forward)\s+(it|the\s+\w+|that)\s+(back\s+)?(to\s+me\s+)?(via|on|through|in)\s+telegram\b/i,
      reply:
        "I can't send files or media back through Telegram yet — that needs " +
        'the dispatcher in Layer 2. For now any output stays in the web app.',
    },
  ]

  for (const { re, reply } of TASK_PATTERNS) {
    if (re.test(text)) return reply
  }

  // ── Free-text → Ollama with hardened identity prompt ─────────────────────
  const prompt = [
    'IDENTITY:',
    'You are the FlowAgent Telegram bridge — a small relay that lets the user',
    'chat with their research notes from their phone. You are NOT a general',
    'assistant and you do NOT have tools wired into Telegram yet.',
    '',
    'CAPABILITY LIMITS — you CANNOT do any of these from Telegram:',
    '- generate, create, draw, or render images',
    '- search, book, or look up flights',
    '- generate slides, decks, PDFs, or any files',
    '- run code, browse the web, or call external APIs',
    '- send photos, files, or media back through Telegram',
    'If asked to do any of the above, say "That is not wired up in Telegram yet"',
    'and suggest using the FlowAgent web app. Do NOT invent tool names',
    '(no "Claude Design", no "Claude Code", no "image generation tool").',
    'Do NOT say "Requesting…", "Checking…", "I\'ll create…" or anything that',
    'implies you are doing work — you are not.',
    '',
    'WHAT YOU CAN DO:',
    'Answer short factual questions and chat naturally about the user\'s',
    'research topics. Keep replies to 1–3 sentences, plain text, no markdown.',
    '',
    `${fromName} says: "${text}"`,
  ].join('\n')
```

### Change 2 — Delete lines 125–132 (duplicate inbound write)

This was already flagged in `FlowAgent-Telegram-Double-Reply-Fix.md` as one of two contributors to duplicate replies. Take it out while you're in the file.

**BEFORE (lines 125–132):**

```ts
  // Save to local message log so the UI picks it up
  localMCPStorage.saveTelegramMessage({
    id: `tcm_in_${Date.now()}`,
    chatId: 'inbound',
    messageText: `${fromName}: ${text}`,
    receivedAt: new Date().toISOString(),
    status: 'processed',
  })

  return reply.trim()
```

**AFTER:**

```ts
  return reply.trim()
```

The inbound message is already written by `telegramPollingService.ts` before `processTelegramCommand` is called — this second write was creating phantom duplicates in the UI message log. Removing it does NOT affect the Telegram reply itself.

### Change 3 — Delete now-unused helpers

Lines 12–34 define `StoredTopic`, `getStoredTopics`, `getTopSignals`. After Change 1, `getStoredTopics` is still used by `/topics` (line 58) and `getTopSignals` is still used by `/summary` (line 68). **Keep them.** Only the import of `localMCPStorage` on line 10 becomes unused — remove it:

**BEFORE (line 10):**
```ts
import { localMCPStorage } from '../storage/localMCPStorage.js'
```

**AFTER:**
```ts
// (removed — duplicate inbound write deleted)
```

---

## Test plan (5 min)

After applying, restart the daemon + Vite, then in Telegram send:

| Message | Expected reply |
|---|---|
| `generate an image of a ufo` | "Image generation from Telegram isn't wired up yet…" (deterministic, no Ollama call) |
| `create an image of a robotic man flying a drone. send it back to me via telegram` | First matcher wins → image refusal |
| `find me a flight LAX to JFK June 12` | "Flight search from Telegram isn't wired up yet…" |
| `make a deck about Q3 plans` | "Slide generation from Telegram isn't wired up yet…" |
| `/topics` | Unchanged — your tracked topics list |
| `/summary` | Unchanged — top signals briefing |
| `hey what's up` | Ollama replies normally, 1–3 sentences, no fake tool claims |
| `is today memorial day?` | Ollama answers the factual question without inventing a "Checking Claude Design" step |

If `is today memorial day?` still triggers "Checking…" or "I'll use…" language, the prompt isn't hitting — verify the file saved and Vite picked up the HMR.

---

## What this does NOT fix

- **Tasks still don't execute.** "Generate an image" returns a polite refusal instead of a lie, but no image is generated. Layer 2 spec (`FlowAgent-Telegram-Task-Execution-Spec.md`) is the real fix — P1 classifier + state machine, P2 dispatch into `generateImage` / `fetchCheapestPrice`, P3 wire in, P4 polish.
- **Web Chat hallucinations** (the `so is today memorial day? → /topics` regression) are a separate code path — `src/views/Chat.jsx:1221` + `src/lib/chat/retrieve.js:435`. The fix for that one is in `FlowAgent-AI-Nav-Hallucination-Fix.md`.
- **Double replies** — Change 2 here removes ONE contributor (the duplicate inbound write). The bigger contributor is cross-tab polling without leader election; full fix is in `FlowAgent-Telegram-Double-Reply-Fix.md`.

---

## Why a regex pre-check, not just a better prompt

`llama3.2:3b` is a 3B model. Even with the hardened IDENTITY block above, it will occasionally drift — that's just the size class. The regex layer is belt-and-suspenders: the four task verbs that have actually broken in your screenshots get a 100% deterministic reply that never touches the LLM. Anything outside those patterns falls through to the prompt, where the IDENTITY block does the heavy lifting.

When Layer 2 lands, you'll keep the same regex pre-check structure — only the `reply: '...'` strings get replaced with `await dispatchImage(...)`, `await dispatchFlight(...)`, etc. So this patch is also scaffolding for the real fix, not throwaway code.
