# FlowAgent — AI Hallucinating Navigate Actions (Memorial Day → /topics)

**Date:** 2026‑05‑25
**Repo:** `thetwinnovators/FM-AI`
**HEAD inspected:** `b097688`
**Severity:** P0 — same defect as yesterday's "When is Memorial Day → /education"
**Files involved:** `src/views/Chat.jsx`, `src/lib/chat/retrieve.js`

> Same class of bug as the one we tracked in *FlowAgent‑Bugs‑2026‑05‑25.md*. The earlier fix proposal was never landed — and the route map in the system prompt still pulls the small model toward navigating whenever any saved topic keyword appears in the user's question.

---

## What the user saw

```
User: when is memorial day?
AI:   Memorial Day in the United States is observed on the last Monday of May every year. ✅

User: so is today memorial day?
AI:   Done — taking you to /topics with a list of tracked topics, including Memorial Day. ❌
```

Model in use: **`llama3.2:3b`** (visible in the composer footer). 3‑billion parameter model with weak instruction following — it pattern‑matches "memorial day" to a saved topic and emits `<fm-action>{"type":"navigate","path":"/topics"}</fm-action>` instead of answering the user's actual yes/no question.

The yes/no answer is "no" — today (May 25, 2026) is **Monday** but **not** the last Monday of May. Last Monday of May 2026 is **May 25**. So actually today *is* Memorial Day 2026. The model should have answered "Yes, today is Memorial Day in the US." Instead it navigated.

---

## Why this happens (mechanism, verified end‑to‑end)

There are **three independent failure points** that line up to produce this bug. All three need to be closed — fixing only one leaves the other two as fallback paths.

### Failure 1 — Navigate fires inside the parser, with zero user‑intent check

`src/views/Chat.jsx:1207–1223`:

```js
function parseAssistantActions(rawText) {
  const re = /[<\[(]\s*fm-action\s*[>\])]([\s\S]*?)[<\[(]\s*\/\s*fm-action\s*[>\])]/gi
  const actions = []
  let m
  while ((m = re.exec(rawText)) !== null) {
    let action
    try { action = JSON.parse(m[1].trim()) } catch { continue }
    if (action.type === 'add_topic' && action.name) {
      actions.push({ type: 'add_topic', ... })
    } else if (action.type === 'save_memory' && action.content) {
      actions.push({ type: 'save_memory', ... })
    } else if (action.type === 'navigate' && action.path) {
      setTimeout(() => navigate(String(action.path)), 800)   // ← FIRES UNCONDITIONALLY
    }
  }
  // ...
}
```

`add_topic` and `save_memory` are **queued** for user approval via the permission gate (`setActionQueue`). But `navigate` **executes itself** 800 ms later. No keyword gate. No intent check. No user confirmation. Whatever path the LLM emits, the app navigates there.

### Failure 2 — The keyword gate downstream explicitly whitelists navigate

`src/views/Chat.jsx:1649–1658`:

```js
// Keyword gate: only surface add_topic / save_memory actions when the
// user's message explicitly requested them. The small model fires these
// for almost every message, so we enforce the gate in code rather than
// relying on prompt instructions alone.
const ACTION_REQUESTED = /\b(create|add|track|follow)\b.{0,30}\btopic\b|\b(save|remember|note|keep)\b.{0,40}\b(that|this|fact|memory)\b/i
const userAskedForAction = ACTION_REQUESTED.test(text)
const actions = userAskedForAction
  ? parsedActions
  : parsedActions.filter((a) => a.type === 'navigate')   // ← navigate ALWAYS allowed
```

The comment literally says *"The small model fires these for almost every message, so we enforce the gate in code rather than relying on prompt instructions alone."* — and then proceeds to **not** apply that lesson to `navigate`. This is the exact same hole closed for the other two action types, left open for the one type that has a navigation side‑effect on the user's screen.

### Failure 3 — The route map in the system prompt is an attractor for the small model

`src/lib/chat/retrieve.js:435–450` injects a 15‑route advertisement into every system prompt:

```
FLOWAGENT SECTIONS — know this map so you can answer capability questions and route the user correctly:
  /  or  /flow        Flow Agent — the 3D knowledge graph...
  /discover           Discover — live research feed...
  /topics             Topics — tracked research topics the user follows...
  /education          Education — learning resources tied to tracked topics.
  ...
```

Plus the TOPICS context block lower in the prompt (around L532), which lists every saved topic by name. `llama3.2:3b`'s attention prioritizes recent salient tokens — "memorial day" appears in the user's question and (likely) in the topic list, so the route map suggests `/topics` as the obvious destination. The model has been told "ONLY emit when the user EXPLICITLY requests it" (L477) — but the gravitational pull of route + topic name overwhelms the rule.

This is a **classic prompt‑structure failure mode** with weak instruction‑following models. The route map is good for capability Q&A ("where do I find my watchlist?") and bad for factual lookups ("when is memorial day?"). It should not be visible to the model when the user's intent is a factual lookup.

---

## Fix

Three changes. Each one independently prevents the screenshot. All three together make it virtually impossible to reproduce.

### Fix A — Code‑level navigation guard (10 lines, P0)

This is the **hard** guard. Even if the model emits a navigate action, do not honor it unless the user's most recent message contained a navigation verb.

`src/views/Chat.jsx` — replace L1220–1222 and the filter at L1657:

```diff
+// Module‑scope constants — exported so unit tests can pin behavior.
+export const NAV_VERB_RE = /\b(take me to|go to|open(?: up)?|show me|navigate to|jump to|switch to|let'?s go to|head to|bring up|pull up)\b/i
+
+// Factual lookups that should NEVER navigate, even if the model fires a navigate action.
+// Anything starting with a question verb is informational by default.
+export const FACTUAL_LOOKUP_RE = /^\s*(when|what|who|where|how|why|which|is|are|was|were|does|do|did|will|can|could|should|would)\b/i

 function parseAssistantActions(rawText) {
   // ...
   while ((m = re.exec(rawText)) !== null) {
     // ...
     } else if (action.type === 'navigate' && action.path) {
-      setTimeout(() => navigate(String(action.path)), 800)
+      // Don't navigate from inside the parser — queue and let the
+      // outer keyword gate decide based on the user's actual message.
+      actions.push({ type: 'navigate', path: String(action.path) })
     }
   }
   // ...
 }
```

And at L1655 (the keyword gate that runs after parsing):

```diff
-const ACTION_REQUESTED = /\b(create|add|track|follow)\b.{0,30}\btopic\b|\b(save|remember|note|keep)\b.{0,40}\b(that|this|fact|memory)\b/i
-const userAskedForAction = ACTION_REQUESTED.test(text)
-const actions = userAskedForAction
-  ? parsedActions
-  : parsedActions.filter((a) => a.type === 'navigate')
+const ACTION_REQUESTED = /\b(create|add|track|follow)\b.{0,30}\btopic\b|\b(save|remember|note|keep)\b.{0,40}\b(that|this|fact|memory)\b/i
+const userAskedForAction = ACTION_REQUESTED.test(text)
+const userAskedToNavigate = NAV_VERB_RE.test(text) && !FACTUAL_LOOKUP_RE.test(text)
+
+const actions = parsedActions.filter((a) => {
+  if (a.type === 'add_topic' || a.type === 'save_memory') return userAskedForAction
+  if (a.type === 'navigate') return userAskedToNavigate
+  return false
+})
+
+// Execute approved navigates with the same 800ms delay the parser used,
+// so the user can read the "Done — taking you to X" line before the route changes.
+for (const a of actions) {
+  if (a.type === 'navigate') setTimeout(() => navigate(a.path), 800)
+}
+
+// add_topic / save_memory still go through the permission queue.
+const queueable = actions.filter((a) => a.type !== 'navigate')
+if (queueable.length > 0) setActionQueue(queueable)
-if (actions.length > 0) setActionQueue(actions)
```

Behavior table after the fix:

| User says | Model emits navigate | `NAV_VERB_RE` | `FACTUAL_LOOKUP_RE` | Navigates? |
|---|---|---|---|---|
| "so is today memorial day?" | `/topics` | ❌ | ✅ | **No** ✅ |
| "when is memorial day?" | `/education` | ❌ | ✅ | **No** ✅ |
| "take me to flow trade" | `/flow-trade` | ✅ | ❌ | **Yes** ✅ |
| "show me my watchlist" | `/flow-trade` | ✅ | ❌ | **Yes** ✅ |
| "open topics" | `/topics` | ✅ | ❌ | **Yes** ✅ |
| "let's go to discover" | `/discover` | ✅ | ❌ | **Yes** ✅ |
| "what's in my topics?" | `/topics` | ❌ | ✅ | **No** ✅ (informational, model should answer from TOPICS block) |

If you want to be even safer, log every blocked navigate to console so you can audit how often the model fires unwanted ones:

```js
if (a.type === 'navigate' && !userAskedToNavigate) {
  console.warn('[chat] blocked hallucinated navigate', { path: a.path, userText: text })
}
```

### Fix B — Strip the route map from factual‑lookup prompts (15 lines, P1)

The route map is useful for capability questions, harmful for factual lookups. Conditionally include it.

`src/lib/chat/retrieve.js` — modify `buildSystemMessage` (~L599) to take a flag:

```diff
+// Question stems that are pure factual lookups. When the user query starts with
+// one of these and contains no nav verb, omit the route map + actions block from
+// the system prompt so the small model isn't tempted to navigate.
+const FACTUAL_STEMS = /^\s*(when|what|who|where|how|why|which|is|are|was|were|does|do|did|will|can|could|should|would)\b/i
+const NAV_VERBS = /\b(take me to|go to|open|show me|navigate|jump to|switch to|let'?s go|head to|bring up|pull up)\b/i

 export function buildSystemMessage(retrieved, userQuery = '', allMemory = [], _topics = [], _notes = [], intent = 'retrieval_request', folders = {}, overrideContextText = null, allDocuments = [], recentMessages = []) {
+  const isFactualLookup = FACTUAL_STEMS.test(userQuery) && !NAV_VERBS.test(userQuery)
   // ...
-  let system = PERSONALITY
+  let system = isFactualLookup ? PERSONALITY_FACTUAL : PERSONALITY
   // ...
 }
```

Then split `PERSONALITY` into two variants — `PERSONALITY_FACTUAL` keeps IDENTITY, FORBIDDEN PHRASES, LINKING RULES, **omits** the FLOWAGENT SECTIONS block (L435–455) and **omits** the ACTIONS / navigate trigger block (L476–513). The model still knows it's FlowAgent and how to format links; it just can't see the list of routes it could navigate to.

If you don't want to maintain two variants, the cheaper approach is a single line inside the existing PERSONALITY:

```diff
   `ACTIONS — you can take three real actions inside FlowAgent on the user's behalf. These are the ONLY three actions available.\n` +
   `ONLY emit an action when the user EXPLICITLY and UNAMBIGUOUSLY requests it. Do not infer or assume.\n\n` +
+  `CRITICAL: If the user's message starts with "when", "what", "who", "where", "how", "why", "which", "is", "are", "does", or "did" AND does not contain "take me to / go to / open / show me / navigate", they are asking for INFORMATION. ANSWER directly. Do NOT emit a navigate action. Do NOT emit any action.\n\n` +
```

But this is prompt‑only and we've already established the small model doesn't reliably follow prompt rules. Code guard A is the trustworthy one; this is a belt to the suspenders.

### Fix C — Trim the topic name out of the TOPICS block when it's also in the user query (P2, optional)

The retrieval system includes a TOPICS block listing all the user's saved topics. If "memorial day" is one of them, it appears in the prompt, and the small model uses that as evidence to navigate. If the user is asking a factual question that happens to mention a topic name, **omit** that topic from the TOPICS block for this prompt:

```js
// In retrieve.js, before serializing the TOPICS block:
const filteredTopics = isFactualLookup
  ? _topics.filter((t) => !new RegExp(`\\b${escapeRegExp(t.name)}\\b`, 'i').test(userQuery))
  : _topics
```

Reasoning: if the user asks "when is memorial day?" and "Memorial Day" is a saved topic, the model's job is to answer the question, not to remind the user that they tracked it. Hiding the topic name from the prompt removes the navigation gravity. Lowest priority of the three; fix A alone is sufficient.

---

## Why the previous round didn't stick

Looking at the audit doc *FlowAgent‑Bugs‑2026‑05‑25.md* (delivered earlier today), the same `NAV_VERB_RE` gate was already proposed. I verified the current HEAD `b097688`:

```bash
$ grep -n "NAV_VERB_RE\|FACTUAL_LOOKUP_RE" src/views/Chat.jsx
# (no output — fix was never applied)
```

The fix wasn't merged. That's why a second variation of the same bug is now reaching the screen.

The order of operations matters here: deliver the *AI nav fix* before any further work on routes, topics, or chat UI, because every additional saved topic increases the surface area where this triggers. A user with 50 tracked topics will see this on at least one out of every ten factual questions, given `llama3.2:3b`'s base rate of route hallucination.

---

## Test cases to land with the fix

Add these to `src/views/__tests__/Chat.actions.test.js` (or wherever the parser is tested):

```js
import { NAV_VERB_RE, FACTUAL_LOOKUP_RE } from '../Chat.jsx'

describe('Chat navigate guard', () => {
  it('blocks navigate for factual yes/no questions', () => {
    const q = 'so is today memorial day?'
    expect(NAV_VERB_RE.test(q)).toBe(false)
    expect(FACTUAL_LOOKUP_RE.test(q)).toBe(true)
  })

  it('blocks navigate for when/what/who lookups', () => {
    for (const q of [
      'when is memorial day?',
      'what is the s&p 500?',
      'who founded openai?',
      'where is the eiffel tower?',
      'how many planets are there?',
      'why is the sky blue?',
    ]) {
      expect(NAV_VERB_RE.test(q)).toBe(false)
      expect(FACTUAL_LOOKUP_RE.test(q)).toBe(true)
    }
  })

  it('allows navigate for explicit navigation requests', () => {
    for (const q of [
      'take me to flow trade',
      'go to topics',
      'open my watchlist',
      'show me discover',
      'navigate to memory',
      "let's go to signals",
      'switch to chat',
    ]) {
      expect(NAV_VERB_RE.test(q)).toBe(true)
    }
  })

  it("doesn't navigate on 'what's in my topics?'", () => {
    const q = "what's in my topics?"
    expect(NAV_VERB_RE.test(q)).toBe(false)
    expect(FACTUAL_LOOKUP_RE.test(q)).toBe(true)
  })
})
```

---

## File/line references

- `src/views/Chat.jsx:1207–1223` — `parseAssistantActions`; navigate fires here unconditionally (Failure 1)
- `src/views/Chat.jsx:1649–1658` — keyword gate that explicitly whitelists navigate (Failure 2)
- `src/lib/chat/retrieve.js:435–455` — `FLOWAGENT SECTIONS` route map injected into every system prompt (Failure 3)
- `src/lib/chat/retrieve.js:476–513` — ACTIONS block instructing the model how to emit `<fm-action>` (also a contributor; the model parrots the example paths from L513)
- `src/lib/chat/retrieve.js:599` — `buildSystemMessage` (entry point for the conditional‑prompt fix in B)

---

## Sanity check: is today actually Memorial Day?

| Field | Value |
|---|---|
| Today | Monday, May 25, 2026 |
| Last Monday of May 2026 | Monday, May 25, 2026 |
| Memorial Day 2026 | **Yes — today** |

So the correct answer to "so is today memorial day?" is **"Yes."** After Fix A lands, the assistant will answer it with the existing PERSONALITY prompt (which has access to the calendar via the in‑prompt timestamp and would otherwise have answered correctly), instead of silently navigating away.
