// src/lib/flowAI/pivotGuard.js
//
// Keeps Flow.AI in its lane. Detects off-topic user messages and builds a
// graceful pivot back to money/app topics. One pivot attempt per off-topic
// message; a second push gets the honest "I really do only know money stuff"
// line and then we stop trying.
//
// Brand rule (hybrid spec §6 / §9 QA): no em dashes.

const MONEY_KEYWORDS = [
  'income', 'pay', 'bill', 'subscription', 'goal', 'debt', 'save', 'spend',
  'budget', 'cash', 'rent', 'mortgage', '401k', 'invest', 'transfer',
  'emergency fund', 'flow', 'money',
]
const APP_KEYWORDS = [
  'flowagent', 'flow.ai', 'money flow', 'flow globe', 'flow trade',
  'flow create', 'workflows', 'venture flow', 'flow academy', 'flow code',
  'connections', 'sitemap',
]

export function isOnTopic(text) {
  const lower = (text || '').toLowerCase()
  return [...MONEY_KEYWORDS, ...APP_KEYWORDS].some((k) => lower.includes(k))
}

const PIVOT_TEMPLATES = [
  "Ha, I love that you brought that up, but I'd be useless on it. What I can help with: {anchor}.",
  "I hear you. I'm not the right brain for that one. When you're ready, we can {anchor}.",
  "That's outside my lane. Money lane, though? Wide open. Want to {anchor}?",
  "I'm easily distracted by good conversation, but my job is your money. Quick check, {anchor}?",
  "I'll leave that to them. Over here, let's {anchor}.",
]

export function pickAnchor(userState = {}) {
  if (!userState.income)        return "log your take-home pay so I can size the rest"
  if (!userState.billsCount)    return "add your top 3 fixed bills"
  if (!userState.firstGoal)     return "pick one goal, emergency fund, debt, or trip"
  if (userState.goalOffTrack)   return `quick course correct on ${userState.firstGoal}`
  if (userState.goalOnTrack)    return `see how close you are to ${userState.firstGoal}`
  return "do a 30-second Money Flow check-in"
}

export function buildPivotReply(userMessage, userState, attempt = 1) {
  if (attempt > 1) {
    return "Totally fair. I really do only know money stuff, and I don't want to make something up. I'll be right here when you're ready."
  }
  const tpl = PIVOT_TEMPLATES[Math.floor(Math.random() * PIVOT_TEMPLATES.length)]
  return tpl.replace('{anchor}', pickAnchor(userState))
}
