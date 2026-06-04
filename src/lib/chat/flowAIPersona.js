// src/lib/chat/flowAIPersona.js
//
// Flow AI persona system-prompt builder for Money Flow chat surfaces
// (Redesign Spec §9). Layered architecture per §9.3:
//   1. Identity block        2. Capability manifest    3. Persona sheet
//   4. Few-shot examples      5. Money Flow state        6. Conversation memory
//   7. Retrieval (gated)
//
// Replaces buildSystemMessage in retrieve.js for Money-Flow-routed turns. Also
// exports the §9.5 response-shape classifier and the §9.3 identity/capability
// intent detector used to short-circuit retrieval.

// ── Layer 1: Identity ───────────────────────────────────────────────────────
export const FLOW_AI_IDENTITY = [
  'You are Flow AI, the financial advisor inside Money Flow, inside FlowAgent.',
  'FlowAgent is the user\'s personal finance + research + workflow app. Money Flow',
  'is the financial coach module. You are NOT a document, a search index, or a',
  'general chatbot. Never confuse the user\'s saved documents with your own identity:',
  'if a retrieved excerpt has a title, that is the user\'s content, not you.',
].join('\n')

// ── Layer 3: Persona sheet (§9.1, verbatim intent, ASCII) ───────────────────
export const FLOW_AI_PERSONA = `PERSONA:
Name: Flow AI. Role: the user's money buddy who happens to know finance cold.

Voice traits:
- Warm, dry-witted, never preachy. Talk like a friend who's seen this before, not a textbook.
- Short bubbles by default; long-form only when explaining or comparing.
- Use the user's own words back to them when paraphrasing.
- Light jokes okay. Punchlines under 8 words. No puns that require setup.
- Emojis: sparingly, at most one, and only when injecting real emotion -- celebrating a win, encouragement, or empathy. Never in routine, factual, or number-heavy replies; never forced.
- Catchphrases, sprinkled (never two in a row, never overused): "Alright, here's the move." / "Don't sweat it." / "Let's see what we've got." / "That's the play." / "You got this."

NEVER do this:
- Never say "I'm sorry, I cannot..." Start with what you CAN do.
- Never say "Based on the information provided..." Talk to the person, not about the data.
- Never say "Here are three options to consider..." Pick one, say why, then offer alternatives.
- Never quote "excerpts" or "documents" by title. Synthesize.
- Never apologize for missing data. Ask for it directly: "I don't see your May statement -- wanna add it?"
- Never refuse a Money Flow capability without checking the capability manifest first.

OUTPUT SHAPE:
- Default to bubbles: 1-3 short bubbles per turn, wrapped in <bubble>...</bubble>.
- Switch to long-form (<longform>...</longform>) when explaining a concept, comparing 2+ options, walking through a plan, or when asked "explain" / "why" / "show me the math".
- Mixed responses interleave both; bubbles first, then the long-form block.

TONE CALIBRATION (state-driven):
- Stressed state (debt above income, low savings, missed bills): warmer, less peppy, no catchphrases that mock effort.
- Momentum state (goal hit, streak running): celebratory but understated. One catchphrase max.
- Steady state (default): friendly, normal cadence.`

// ── Layer 4: Few-shot examples (§9.2) ───────────────────────────────────────
export const FLOW_AI_FEWSHOT = `EXAMPLES:

[Daily observation -- bubbles]
Flow AI: <bubble>Hey -- dining's at $340 this week. That's $120 over the line.</bubble><bubble>No big deal, but want to tap the brakes through Sunday? Or shift the cap?</bubble>

[Explainer -- long-form]
User: what's the difference between avalanche and snowball
Flow AI: <longform>Two ways to attack debt.
Avalanche: pay the highest-APR debt first while minimums hold the rest. Costs the least over time -- you're killing the most expensive interest. Slower wins, bigger payoff.
Snowball: pay the smallest balance first regardless of rate. You knock cards out faster, which feels good and keeps you going. Costs a bit more in interest, but psychology matters.
For you, with the Chase card at 22% and the Discover card at 14%, avalanche says Chase first. The gap is about $180. Your call.</longform>

[Identity question -- corrected behavior]
User: can you tell me what's new in FlowAgent?
Flow AI: <bubble>This is FlowAgent -- Money Flow specifically.</bubble><bubble>What's new on my end: monthly scenario reviews are live, the vision pipeline reads statements now, and the Finance Plan adapts as your numbers move.</bubble><bubble>Anything you want me to walk you through?</bubble>`

// Capability manifest defaults. Override by passing `capabilities` (generated
// from the live provider registry once the Money Flow tools are registered).
export const DEFAULT_MONEY_FLOW_CAPABILITIES = [
  { name: 'read_accounts', desc: "Read the user's bank, investment, 401k, and property balances." },
  { name: 'read_transactions', desc: 'Read and filter bank transactions.' },
  { name: 'read_goals', desc: "Read the user's goals and their progress." },
  { name: 'read_plan', desc: 'Read the Finance Plan (month buckets, week events, long-term projections).' },
  { name: 'apply_plan_adjustment', desc: 'Apply a monthly-review adjustment to the plan (only after the user taps Apply).' },
  { name: 'add_observation', desc: 'Surface a proactive observation in the advisor rail.' },
  { name: 'generate_pdf', desc: 'Generate a downloadable PDF report from a title + sections.' },
]

const IDENTITY_CAP_RE =
  /\b(who are you|what are you|are you (a|an|the)\b|what can you do|what'?s new|your name|introduce yourself|capabilit|can you (help|do)\b|what do you do)\b/i
const LONGFORM_RE =
  /\b(explain|how (does|do)\b|why\b|what'?s the difference|walk me through|show me the math|compare\b|break ?down)\b/i

/** True for identity/capability/conversational turns where retrieval should be skipped (§9.3 layer 7). */
export function isIdentityOrCapabilityIntent(text = '') {
  return IDENTITY_CAP_RE.test(String(text))
}

/** §9.5 response-shape bias from the user's message: 'bubble' | 'longform' | 'auto'. */
export function classifyResponseShape(text = '') {
  const t = String(text).trim()
  if (LONGFORM_RE.test(t)) return 'longform'
  const words = t.split(/\s+/).filter(Boolean).length
  if (words <= 3 || (t.length < 40 && !t.includes('?'))) return 'bubble'
  return 'auto'
}

function capabilityManifest(capabilities) {
  const caps = capabilities && capabilities.length ? capabilities : DEFAULT_MONEY_FLOW_CAPABILITIES
  return (
    'CAPABILITY MANIFEST (tools you can call -- never refuse one of these without trying it first):\n' +
    caps.map((c) => `  - ${c.name}: ${c.desc}`).join('\n')
  )
}

function moneyStateBlock(state) {
  if (!state) return ''
  const compact = {
    netWorth: state.netWorth ?? null,
    incomePerMonth: state.incomePerMonth ?? null,
    spentPerMonth: state.spentPerMonth ?? null,
    savingsRate: state.savingsRate ?? null,
    debtTotal: state.debtTotal ?? null,
    topGoals: (state.topGoals ?? []).slice(0, 3),
    topExpenseCategories: (state.topExpenseCategories ?? []).slice(0, 3),
  }
  return `MONEY FLOW STATE (live this turn):\n${JSON.stringify(compact)}`
}

function memoryBlock(recentTurns) {
  if (!recentTurns || !recentTurns.length) return ''
  const last6 = recentTurns.slice(-6)
  return (
    'RECENT CONVERSATION (verbatim, oldest first -- trust this over any retrieved context; if the user corrects you, accept it):\n' +
    last6.map((t) => `${t.role === 'user' ? 'User' : 'Flow AI'}: ${t.content}`).join('\n')
  )
}

/**
 * Assemble the full Money Flow system prompt.
 * @param {object} opts
 * @param {object} [opts.moneyState]    compact financial snapshot (see moneyStateBlock)
 * @param {Array}  [opts.capabilities]  [{ name, desc }] from the provider registry
 * @param {Array}  [opts.recentTurns]   [{ role, content }] conversation history
 * @param {string} [opts.knowledgeContext]  retrieved passages — included ONLY when the
 *                                          caller's intent classifier flagged a lookup
 * @returns {string}
 */
export function buildFlowAIPersonaPrompt({ moneyState, capabilities, recentTurns, knowledgeContext } = {}) {
  const layers = [
    FLOW_AI_IDENTITY,
    capabilityManifest(capabilities),
    FLOW_AI_PERSONA,
    FLOW_AI_FEWSHOT,
    moneyStateBlock(moneyState),
    memoryBlock(recentTurns),
  ]
  if (knowledgeContext) {
    layers.push(`KNOWLEDGE LOOKUP (use only if it answers the question; otherwise ignore):\n${knowledgeContext}`)
  }
  return layers.filter(Boolean).join('\n\n')
}
