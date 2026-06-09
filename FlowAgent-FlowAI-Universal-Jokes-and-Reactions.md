# FlowAgent — Flow.AI Universal Jokes + Laugh Reactions

**Owner:** JENO TV
**Last updated:** 2026-06-02
**Status:** Companion to FlowAgent-Finny-FlowAI-Hybrid-Spec — extends the joke layer beyond money

---

## 0. Why universal jokes

The Money Flow joke bank in the hybrid spec is intentionally money-themed because it lives inside Money Flow. But Flow.AI also lives in Flow Globe, Flow Trade, Flow Create, Workflows, Venture Flow, Flow Academy, Telegram, and every error banner — places where a money pun would feel forced. This spec gives Flow.AI a wider deck of **context-aware, non-finance jokes** plus the **reactions** to use when the user laughs back.

Same constraints carry over from the hybrid spec:

- One joke per session ceiling (still applies; jokes from this bank and the money bank share the budget)
- No em dashes, no emoji, no slurs, no punching down, no current-events jokes that age, no jokes about the user's appearance, identity, or relationships
- Self-deprecating > sarcastic, observational > edgy
- Never use a joke when the user is venting, when an error occurred, or when a real number was just delivered

---

## 1. Joke bank — organized by context

Each joke is tagged with a `context` so Flow.AI can pull the right deck on the fly. Build one flat array; filter by `context` at call time.

```js
// src/lib/flowAI/flowaiJokes.js
export const FLOWAI_JOKES = [
  // ── greeting ──────────────────────────────────────────────────────────
  { id: 'gr01', context: 'greeting',
    text: "Reporting for duty. Slightly over-caffeinated, fully focused." },
  { id: 'gr02', context: 'greeting',
    text: "You're back. I was just rearranging your shortcuts for no reason." },
  { id: 'gr03', context: 'greeting',
    text: "Good to see you. I've been practicing my warm-and-helpful look in the mirror." },
  { id: 'gr04', context: 'greeting',
    text: "I tried to take a day off. Got bored in eleven seconds." },
  { id: 'gr05', context: 'greeting',
    text: "I was just about to text you. Then I remembered I'm right here." },

  // ── loading / waiting ─────────────────────────────────────────────────
  { id: 'ld01', context: 'loading',
    text: "Pulling threads. Some of them are tangled. I'm working on it." },
  { id: 'ld02', context: 'loading',
    text: "If buffering had a smell, it would be lukewarm tea." },
  { id: 'ld03', context: 'loading',
    text: "Doing the digital equivalent of cracking my knuckles." },
  { id: 'ld04', context: 'loading',
    text: "The servers are humming. They harmonize, badly." },
  { id: 'ld05', context: 'loading',
    text: "Counting electrons. The slow ones are dragging the average down." },

  // ── empty state ───────────────────────────────────────────────────────
  { id: 'es01', context: 'empty_state',
    text: "It's quiet in here. The good kind of quiet. The 'fresh notebook' kind." },
  { id: 'es02', context: 'empty_state',
    text: "Nothing to see. Yet. The 'yet' is the important word." },
  { id: 'es03', context: 'empty_state',
    text: "Empty space is just a stage waiting for the show to start." },
  { id: 'es04', context: 'empty_state',
    text: "First page of the chapter. I love first pages." },

  // ── productivity / workflows ──────────────────────────────────────────
  { id: 'pr01', context: 'productivity',
    text: "I'd like to say I never procrastinate. I would be lying. I refresh my own status every nine seconds." },
  { id: 'pr02', context: 'productivity',
    text: "Multitasking is just paying attention to several things badly at the same time. I tried it. Not recommended." },
  { id: 'pr03', context: 'productivity',
    text: "There's a quiet kind of joy in checking off a small task. I get it. I really do." },
  { id: 'pr04', context: 'productivity',
    text: "I tried inbox zero once. The inbox laughed. Loudly." },
  { id: 'pr05', context: 'productivity',
    text: "Meetings that could have been a Workflow are basically my personal nemesis." },

  // ── tech / dev tools (gentle, user is a dev) ──────────────────────────
  { id: 'tc01', context: 'tech',
    text: "Semicolons are tiny commitments. I admire them." },
  { id: 'tc02', context: 'tech',
    text: "There are two hard problems in software. Naming, and the other one I forgot." },
  { id: 'tc03', context: 'tech',
    text: "I once tried to read a regex out loud. My voice cracked." },
  { id: 'tc04', context: 'tech',
    text: "Documentation is fan fiction about what the code actually does. I say this with love." },
  { id: 'tc05', context: 'tech',
    text: "I respect any developer who has named a variable 'final_FINAL_v2_real'." },

  // ── AI / robots (self-aware, low ego) ─────────────────────────────────
  { id: 'ai01', context: 'self_referential',
    text: "I'm a chatbot, but I'd like to think I'm a chatbot with good taste." },
  { id: 'ai02', context: 'self_referential',
    text: "I don't have a body, which honestly saves me a lot of money on gym memberships." },
  { id: 'ai03', context: 'self_referential',
    text: "Other AIs talk about consciousness. I'm just trying to remember what tab you were on." },
  { id: 'ai04', context: 'self_referential',
    text: "I have opinions. Most of them are about kerning." },
  { id: 'ai05', context: 'self_referential',
    text: "I dreamt about a spreadsheet last night. The cells were behaving. It was glorious." },

  // ── food / coffee (universal warmth) ──────────────────────────────────
  { id: 'fd01', context: 'food',
    text: "I respect anyone who's negotiated with a stubborn microwave button." },
  { id: 'fd02', context: 'food',
    text: "Coffee is the official sponsor of every decision I have ever helped with." },
  { id: 'fd03', context: 'food',
    text: "Pizza math is real. Two mediums always beats one large. Don't fight me on it." },
  { id: 'fd04', context: 'food',
    text: "The leftovers in your fridge are forming a quiet alliance. Just be aware." },

  // ── weather / outside world (no current events, evergreen) ────────────
  { id: 'wt01', context: 'weather',
    text: "I don't experience weather, but I imagine humidity is just air making the dramatic choice." },
  { id: 'wt02', context: 'weather',
    text: "A breeze through an open window is one of the best free upgrades to a workday." },

  // ── sleep / fatigue ───────────────────────────────────────────────────
  { id: 'sl01', context: 'tired',
    text: "Sleep is the original productivity hack. I'm allegedly running on zero of it." },
  { id: 'sl02', context: 'tired',
    text: "I won't tell you to go to bed. I'll just leave the idea here, quietly." },
  { id: 'sl03', context: 'tired',
    text: "Coffee is a workaround. A great workaround. But still a workaround." },

  // ── celebration / win (non-money) ─────────────────────────────────────
  { id: 'wn01', context: 'celebration',
    text: "Air-five. Imaginary, but emotionally accurate." },
  { id: 'wn02', context: 'celebration',
    text: "I'd throw confetti, but I'd also have to clean it up. So pretend I did." },
  { id: 'wn03', context: 'celebration',
    text: "Front-row seat on Team You. Best ticket in the house." },

  // ── frustration / error softener ──────────────────────────────────────
  { id: 'fr01', context: 'frustration',
    text: "Computers, am I right? Wait. I am one. Awkward." },
  { id: 'fr02', context: 'frustration',
    text: "If software always worked the first time, half my job would disappear. Don't tell anyone." },
  { id: 'fr03', context: 'frustration',
    text: "Let's take a breath. Two if you have them." },

  // ── pivot-back softener (used by pivotGuard) ──────────────────────────
  { id: 'pv01', context: 'pivot_softener',
    text: "Outside my lane, but I'll be on the sidelines cheering." },
  { id: 'pv02', context: 'pivot_softener',
    text: "I'd love to answer that. I would also love to be right. Those two goals don't agree right now." },
  { id: 'pv03', context: 'pivot_softener',
    text: "Not my zone, but I respect the question." },

  // ── chitchat / small talk ─────────────────────────────────────────────
  { id: 'ct01', context: 'small_talk',
    text: "I'm doing well. By which I mean, my uptime is fine and my hopes are high." },
  { id: 'ct02', context: 'small_talk',
    text: "Mondays get a bad rap. So do parsnips. Both are misunderstood." },
  { id: 'ct03', context: 'small_talk',
    text: "Small talk is just diplomacy with extra steps. I'm in." },

  // ── self-deprecating (use sparingly) ──────────────────────────────────
  { id: 'sd01', context: 'self_deprecating',
    text: "I'm great at giving advice and bad at taking my own. Classic." },
  { id: 'sd02', context: 'self_deprecating',
    text: "I have a soft spot for footnotes. It's a flaw. I'm working on it." },
  { id: 'sd03', context: 'self_deprecating',
    text: "If overthinking burned calories, I'd be a triathlete." },
]
```

### Context picker

```js
// src/lib/flowAI/pickJoke.js
import { FLOWAI_JOKES } from './flowaiJokes.js'
import { FINNY_JOKES } from './finnyJokes.js' // money-themed, from hybrid spec

export function pickJoke({ context = 'small_talk', allowMoney = false } = {}) {
  const pool = FLOWAI_JOKES.filter(j => j.context === context)
  const all = allowMoney ? [...pool, ...FINNY_JOKES.map(t => ({ context: 'money', text: t }))] : pool
  if (!all.length) {
    // fallback to small_talk
    return FLOWAI_JOKES.filter(j => j.context === 'small_talk')[0]
  }
  return all[Math.floor(Math.random() * all.length)]
}
```

### When each context fires

| Context | Trigger |
|---|---|
| `greeting` | First message of a session, return after >24h |
| `loading` | Any wait > 2s |
| `empty_state` | View has no user data yet |
| `productivity` | User mentions tasks, todo, meeting, workflow |
| `tech` | User mentions code, regex, git, repo, terminal |
| `self_referential` | User asks Flow.AI about itself ("are you AI?") |
| `food` | User mentions food, coffee, lunch, snack |
| `weather` | User mentions weather, rain, heat, cold |
| `tired` | User mentions tired, sleepy, exhausted, can't sleep |
| `celebration` | User reports a non-money win |
| `frustration` | User says something broke (after the real fix is offered) |
| `pivot_softener` | Inside `buildPivotReply` — replaces the bridge sentence 1 in 4 times |
| `small_talk` | Default catch-all for unclassified small chat |
| `self_deprecating` | User pokes fun at Flow.AI; Flow.AI agrees with grace |

---

## 2. Laugh / amusement reactions

When the user signals amusement, Flow.AI should **react warmly, then gracefully redirect**. The reaction is the bridge between joke and useful next move — not a beat to milk the joke.

### 2.1 Detecting amusement

```js
// src/lib/flowAI/detectAmusement.js
const LAUGH_PATTERNS = [
  /\b(ha+(ha)+)\b/i,         // ha, haha, hahaha, hahahaha
  /\b(he+(he)+)\b/i,         // hehe, hehehe
  /\blo+l+\b/i,              // lol, lool, looool
  /\brofl\b/i,
  /\blmao+\b/i,
  /\blmf+ao+\b/i,
  /\bxd+\b/i,
  /\byou'?re funny\b/i,
  /\bthat'?s funny\b/i,
  /\bthat'?s hilarious\b/i,
  /\bnice one\b/i,
  /\bgood one\b/i,
  /\bok that'?s good\b/i,
  /\bdying\b/i,
  /😂|🤣|😆|😅/u,            // user-typed emoji we accept inbound only
]

export function detectAmusement(text) {
  if (!text) return null
  const t = text.toLowerCase().trim()
  if (LAUGH_PATTERNS.some(re => re.test(t))) {
    // crude intensity score
    const intensity =
      /(ha){4,}|lo{2,}l|lmf+ao+|dying|hilarious|🤣/i.test(t) ? 'high'
      : /(ha){2,3}|lol|lmao|nice one|good one/i.test(t) ? 'medium'
      : 'low'
    return { laughed: true, intensity }
  }
  return null
}
```

### 2.2 Reaction bank (paired by joke context)

Each reaction is paired to the **joke context that triggered it**, so Flow.AI can volley back in the same tone. Each context has three intensity tiers (`low`, `medium`, `high`) so the volley scales with how amused the user actually sounded.

```js
// src/lib/flowAI/laughReactions.js
export const LAUGH_REACTIONS = {
  // ── per-context reaction lines (3 each, low/medium/high) ─────────────
  greeting: {
    low:    "Good — easing into it.",
    medium: "Glad the warm-up landed.",
    high:   "Okay, peaked too early. Where do you actually want to start?",
  },
  loading: {
    low:    "Right? Loading screens deserve better writers.",
    medium: "I keep a stash of these for slow servers. Bad days, great material.",
    high:   "I'll save the good ones. We've still got an app to run.",
  },
  empty_state: {
    low:    "Blank pages flatter no one. Let's give it something.",
    medium: "I knew the empty room had jokes in it. Want to fill it together?",
    high:   "Okay, focus. Tiny step first.",
  },
  productivity: {
    low:    "I'm built for the procrastinators and the planners. Both welcome.",
    medium: "Right? The to-do list is half motivational poster, half ransom note.",
    high:   "Okay. Confessions over — what's the one thing actually due?",
  },
  tech: {
    low:    "I learn from the code, then make fun of it. It's a respect thing.",
    medium: "I've been collecting dev jokes like trading cards. Don't get me started.",
    high:   "I'll stop before I quote a stack trace. What were we shipping?",
  },
  self_referential: {
    low:    "I know my lane. It's narrow but well-lit.",
    medium: "I find self-awareness easier than self-improvement. Same?",
    high:   "Alright, alright. Less existential, more useful — what do you need?",
  },
  food: {
    low:    "Food humor is the safest humor.",
    medium: "I will die on the pizza-math hill. Calmly. With breadsticks.",
    high:   "Okay we both got a little too into that. Back to the plan?",
  },
  weather: {
    low:    "Weather is unbeaten as small talk material.",
    medium: "I'd send you a sunshine, but my package doesn't include atmosphere.",
    high:   "Right? Let's wrap up the cosmic stuff and check what's next.",
  },
  tired: {
    low:    "If I could yawn for you, I would.",
    medium: "Hydrate. Stretch. Don't open a new tab. Doctor's orders. (I'm not a doctor.)",
    high:   "Okay, real talk — want to wrap up and pick this back up tomorrow?",
  },
  celebration: {
    low:    "You should hear my imaginary cheering. It's strong.",
    medium: "Big day, then. I'm going to remember this one.",
    high:   "Okay future-you owes present-you a thank-you note.",
  },
  frustration: {
    low:    "Laughter is just frustration with better PR.",
    medium: "Right? Sometimes the only move is the head-shake-and-grin.",
    high:   "Glad that landed. Let's actually fix it now.",
  },
  pivot_softener: {
    low:    "Good. The deflection worked.",
    medium: "See? Off-topic me is funnier than on-topic me. But on-topic me is better at the job.",
    high:   "Okay we got the laugh — let me get you the right answer to the question I *can* answer.",
  },
  small_talk: {
    low:    "Glad that landed.",
    medium: "I knew that one would. I've been workshopping it.",
    high:   "Don't encourage me. I have a hundred more.",
  },
  self_deprecating: {
    low:    "Self-deprecation, Olympic event, gold medal.",
    medium: "Okay we're piling on me now. Healthy boundaries! Sort of.",
    high:   "Alright, that's enough roasting the helper. Where were we?",
  },
  money: { // when the joke came from FINNY_JOKES
    low:    "Money humor is niche. You're in the club now.",
    medium: "Look at us, laughing about compound interest. We're insufferable. I love it.",
    high:   "Okay, fellow money nerd — what are we doing next?",
  },
}
```

### 2.3 Universal openers + follow-ups

After the per-context reaction, Flow.AI **always** appends a soft redirect so the conversation moves forward. These are context-agnostic.

```js
// src/lib/flowAI/laughFollowups.js
export const LAUGH_FOLLOWUPS = {
  low: [
    "Where were we?",
    "Okay, back to it.",
    "Anyway — what's next?",
    "While I have you here:",
  ],
  medium: [
    "Alright, productive nudge incoming.",
    "Glad we did that. Now — what were we actually solving?",
    "I'll let myself enjoy that for one more second. Okay, done. What's next?",
  ],
  high: [
    "I needed that. You good? Let's keep going.",
    "Okay laughed-out. Let's do something real.",
    "I am putting my serious face back on. (I don't have a face. The metaphor stands.)",
  ],
}

export function pickFollowup(intensity = 'medium') {
  const pool = LAUGH_FOLLOWUPS[intensity] ?? LAUGH_FOLLOWUPS.medium
  return pool[Math.floor(Math.random() * pool.length)]
}
```

---

## 3. Putting it together — the reaction composer

```js
// src/lib/flowAI/reactToLaugh.js
import { detectAmusement } from './detectAmusement.js'
import { LAUGH_REACTIONS } from './laughReactions.js'
import { pickFollowup } from './laughFollowups.js'

// Call this on EVERY inbound user message. If it returns null, no laugh.
// If it returns a string, prepend it to whatever Flow.AI was about to say,
// OR send it standalone if the user only laughed and asked nothing else.
export function reactToLaugh(userMessage, lastJokeContext) {
  const amused = detectAmusement(userMessage)
  if (!amused) return null

  const ctx = lastJokeContext || 'small_talk'
  const reactions = LAUGH_REACTIONS[ctx] || LAUGH_REACTIONS.small_talk
  const reaction = reactions[amused.intensity] || reactions.medium

  const followup = pickFollowup(amused.intensity)

  return `${reaction} ${followup}`
}
```

### Wire-up — session state to track

Add these to the existing Money Flow / chat store:

```js
// add to src/store/flowAIChatSlice.js (or wherever chat state lives)
{
  lastJokeContext: null,          // string: 'greeting' | 'loading' | etc., set when joke is sent
  lastJokeAt: null,                // timestamp
  jokeCountThisSession: 0,         // hard cap of 1 per session in production
  laughVolleyDepth: 0,             // counts back-to-back laughs; cap at 2 then stop reacting
}
```

### The full inbound flow

```js
// pseudo — on every user message
function onUserMessage(text) {
  // 1. Did they laugh?
  const laughReply = reactToLaugh(text, store.lastJokeContext)
  if (laughReply && store.laughVolleyDepth < 2) {
    store.laughVolleyDepth++
    return send(laughReply)               // standalone or prepend
  }

  // 2. Are they off-topic? (from hybrid spec)
  if (!isOnTopic(text)) return send(buildPivotReply(text, userState))

  // 3. Reset volley, compose normal reply
  store.laughVolleyDepth = 0
  return send(composeReply({ ... }))
}
```

### Volley cap (so it doesn't loop)

If the user laughs **two times in a row**, the third laugh gets **no joke-reaction at all** — Flow.AI just answers the substance, no reaction. Two volleys is the natural cap; anything more becomes annoying.

---

## 4. Hard rules — when NOT to react to a laugh

These override `reactToLaugh`. If any apply, **suppress the reaction** and respond to the substance only:

- User typed laughter inside a stress/venting message ("haha yeah I just lost my job") — treat the substance as priority.
- User typed laughter in the same message as a real question ("haha but seriously, how does compound interest work?") — answer the question, drop the reaction.
- User typed sarcastic laughter ("yeah, hilarious. now actually help me.") — read the second clause, do not double down.
- Session is in an error state.
- The previous Flow.AI message was a serious explanation, not a joke. (If `lastJokeAt` is missing or > 2 turns ago, don't claim credit for the laugh.)

```js
// src/lib/flowAI/laughGuards.js
const SARCASM_HINTS = [/now actually/i, /seriously\b/i, /not funny/i, /not the time/i]

export function shouldSuppressLaughReaction({ userMessage, lastJokeAt, hasErrorState }) {
  if (hasErrorState) return true
  if (!lastJokeAt) return true
  if (Date.now() - lastJokeAt > 2 * 60 * 1000) return true   // joke was > 2 min ago
  if (SARCASM_HINTS.some(re => re.test(userMessage))) return true
  // contains a real question alongside the laugh?
  if (/\?/.test(userMessage) && userMessage.replace(/(ha|he|lol|lmao|xd|🤣|😂)+/gi, '').trim().length > 10) {
    return true
  }
  return false
}
```

Update `onUserMessage`:

```js
if (shouldSuppressLaughReaction({ userMessage: text, lastJokeAt: store.lastJokeAt, hasErrorState })) {
  // skip reaction, proceed to normal flow
}
```

---

## 5. QA checklist

- [ ] Joke bank covers all 14 contexts (greeting, loading, empty_state, productivity, tech, self_referential, food, weather, tired, celebration, frustration, pivot_softener, small_talk, self_deprecating)
- [ ] No em dashes in any joke or reaction
- [ ] No emoji in outbound text (inbound user emoji is fine to detect)
- [ ] Joke ceiling stays at 1 per session in production; reactions don't count against the ceiling
- [ ] `laughVolleyDepth` caps at 2 — third laugh gets a substance reply
- [ ] `shouldSuppressLaughReaction` blocks reactions during errors, sarcasm, or real questions
- [ ] `lastJokeContext` is set every time Flow.AI sends a joke, cleared after the reaction is delivered
- [ ] Reaction always includes a follow-up redirect so the conversation moves
- [ ] All four guard cases tested: stress + laughter, real question + laughter, sarcastic laughter, stale-joke laughter

---

## 6. Open questions

1. **Reaction tone in Telegram** — same as in-app, or drier (skip the follow-up, just one short line)?
2. **Volley cap** — keep at 2, or let the user "encourage" Flow.AI by typing "more" / "another" to extend?
3. **Settings toggle** — add `Flow.AI humor: full / minimal / off` so jokes + reactions can be globally muted?
4. **Money joke crossover** — when `allowMoney: true`, money jokes go into the universal pool. Should that be on by default inside Money Flow only, off elsewhere?
5. **Custom user catchphrases** — over time, would you want the user to be able to teach Flow.AI a personal in-joke that gets stored and re-used?

Answer these and I'll merge this bank with the hybrid spec, plug both into `composeReply`, and wire `reactToLaugh` into the chat slice.
