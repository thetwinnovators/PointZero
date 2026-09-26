// src/lib/flowAI/actions/index.js
//
// §9 — Context-aware Flow.AI commands (approval-gated mutations). Detect when
// the user is COMMANDING an action ("log $40 lunch", "start a $7,500 vacation
// goal"), propose it, and only mutate after the user approves (spec hard-rule
// #1: no silent mutations; #3: confidence < 0.85 → don't act).
//
// v1 ships the two store-backed, fully-testable actions. Globe (price alert),
// Plaid (link account), and shared-goal actions are intentionally NOT here yet —
// their backends (§0 / globe) are deferred. Add a handler here when they land.

import { chatJson } from '../../llm/ollama.js'
import { globeApi } from '../../../flow-globe/globeApi.js'
import { flowTradeApi } from '../../../flow-trade/api.js'
import { addRoute } from '../../../flow-globe/savedRoutes.js'
import { addGlobePlace } from '../../../store/useStore.js'
import { saveItem as saveVentureItem } from '../../../venture-flow/ventureFlowStorage.js'
import { routeMapFromFeatures } from '../locate.js'

// Geocode a free-text place name to coordinates via OpenStreetMap Nominatim
// (same provider Flow Globe's MapSearch uses).
async function geocodePlace(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
  const r = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error('geocode failed')
  const d = await r.json()
  if (!Array.isArray(d) || !d.length) throw new Error('place not found')
  return { lat: parseFloat(d[0].lat), lng: parseFloat(d[0].lon), name: d[0].display_name }
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('en-US')
}

// Format a YYYY-MM-DD target date as "Mon YYYY" for the approval card. Parse the
// string parts directly — `new Date("2027-12-01")` is UTC midnight, which renders
// as the prior month in US time zones.
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function fmtDate(d) {
  if (!d) return ''
  const m = /^(\d{4})-(\d{2})/.exec(String(d))
  if (m) return `${MONTH_ABBR[Number(m[2]) - 1] || ''} ${m[1]}`.trim()
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

// Resolve a goal the user referred to by name ("my vacation goal") to the stored
// goal object. Exact label match first, then a contains match in either direction,
// so "vacation" matches "Vacation" and "europe" matches "Europe Trip".
function resolveGoal(goals, name) {
  if (!Array.isArray(goals) || !goals.length) return null
  const q = String(name || '').toLowerCase().trim()
  if (!q) return null
  const lc = (g) => String(g.label || '').toLowerCase()
  return (
    goals.find((g) => lc(g) === q) ||
    goals.find((g) => lc(g) && lc(g).includes(q)) ||
    goals.find((g) => lc(g) && q.includes(lc(g))) ||
    null
  )
}

// Friendly view names → app routes for the `navigate` action. The intent model
// picks a key from this list; the action resolves it to a path and the AppShell
// listener performs the SPA navigation.
//
// Every feature's own route comes from the knowledge base rather than being
// written here a second time. This map had drifted: Token Flow, Flow Reports,
// Agent Watch and POSCHI Reports had all shipped and none of them could be
// opened by asking, because nobody remembered to add a line here as well. The
// entries below it are the ones with no feature record — sub-pages of Money
// Flow, and aliases somebody might say.
const ROUTE_MAP = {
  ...routeMapFromFeatures(),
  home: '/', dashboard: '/money-flow', 'money flow': '/money-flow',
  accounts: '/money-flow/accounts', transactions: '/money-flow/transactions',
  expenses: '/money-flow/expenses', goals: '/money-flow/goals',
  'finance plan': '/money-flow/finance-plan', investments: '/money-flow/investments',
  '401k': '/money-flow/401k', property: '/money-flow/property', tax: '/money-flow/tax',
  settings: '/money-flow/settings',
  'flow trade': '/flow-trade', trade: '/flow-trade',
  'flow globe': '/globe', globe: '/globe',
  chat: '/chat', 'ask flow ai': '/chat',
  documents: '/documents', topics: '/topics', search: '/search',
  workflows: '/workflows', 'venture flow': '/venture-flow', 'content drafts': '/content-drafts',
  signals: '/signals', education: '/education', 'flow academy': '/education', 'code academy': '/code-academy',
  connections: '/connections', 'flow create': '/create', create: '/create',
  memory: '/memory', system: '/system', sitemap: '/sitemap',
}
const VIEW_KEYS = Object.keys(ROUTE_MAP)

// Each action: a label, a one-line summary for the approval card, and run()
// which performs the mutation via store actions passed from the React layer.
export const ACTIONS = {
  log_expense: {
    label: 'Log an expense',
    summarize: (p) =>
      `Log a $${fmtNum(p.amount)} expense${p.category ? ` in ${p.category}` : ''}${p.label && p.label !== p.category ? ` (${p.label})` : ''}.`,
    run: (p, store) => {
      store.addSpendEntry({
        amount: Number(p.amount) || 0,
        category: p.category || 'Other',
        label: p.label || p.category || 'Expense',
        source: 'flowai_command',
      })
    },
  },
  add_goal: {
    label: 'Add a savings goal',
    summarize: (p) =>
      `Add a savings goal "${p.name || p.label || 'New goal'}"${p.target ? ` with a $${fmtNum(p.target)} target` : ''}${p.targetDate ? ` by ${fmtDate(p.targetDate)}` : ''}.`,
    run: (p, store) => {
      store.addMoneyFlowGoal({
        label: p.name || p.label || 'New goal',
        target: Number(p.target) || 0,
        targetDate: p.targetDate || null,
      })
    },
  },
  contribute_goal: {
    label: 'Add to a goal',
    summarize: (p) => `Add $${fmtNum(p.amount)} to your "${p.name || 'goal'}" goal.`,
    run: (p, store) => {
      const g = resolveGoal((store.getGoals ? store.getGoals() : store.goals) || [], p.name)
      if (!g) throw new Error(`I couldn't find a goal called "${p.name}".`)
      const prev = Number(g.saved ?? g.current ?? 0)
      store.updateMoneyFlowGoal(g.id, { saved: prev + (Number(p.amount) || 0) })
    },
  },
  update_goal: {
    label: 'Update a goal',
    summarize: (p) => {
      const parts = []
      if (p.newName) parts.push(`rename it to "${p.newName}"`)
      if (p.target != null && p.target !== '') parts.push(`set the target to $${fmtNum(p.target)}`)
      if (p.targetDate) parts.push(`move the date to ${fmtDate(p.targetDate)}`)
      return `Update your "${p.name || 'goal'}" goal — ${parts.length ? parts.join(', ') : 'no changes'}.`
    },
    run: (p, store) => {
      const g = resolveGoal((store.getGoals ? store.getGoals() : store.goals) || [], p.name)
      if (!g) throw new Error(`I couldn't find a goal called "${p.name}".`)
      const patch = {}
      if (p.newName) patch.label = p.newName
      if (p.target != null && p.target !== '') patch.target = Number(p.target) || 0
      if (p.targetDate) patch.targetDate = p.targetDate
      if (!Object.keys(patch).length) throw new Error('There was nothing to change on that goal.')
      store.updateMoneyFlowGoal(g.id, patch)
    },
  },
  delete_goal: {
    label: 'Delete a goal',
    summarize: (p) => `Delete your "${p.name || 'goal'}" goal.`,
    run: (p, store) => {
      const g = resolveGoal((store.getGoals ? store.getGoals() : store.goals) || [], p.name)
      if (!g) throw new Error(`I couldn't find a goal called "${p.name}".`)
      store.deleteMoneyFlowGoal(g.id)
    },
  },
  // Without this, "add X in venture flow" had no action to match and the
  // detector reached for the nearest thing it had — add_place — which sent
  // "The Autonomous Financial Advisor" to a street-map geocoder and came back
  // "place not found".
  add_venture_idea: {
    label: 'Add an idea to Venture Flow',
    summarize: (p) => `Add “${p.title || 'that idea'}” to Venture Flow as a new idea.`,
    run: async (p) => {
      const title = String(p.title || '').trim()
      if (!title) throw new Error('an idea needs a title')
      const now = new Date().toISOString()
      await saveVentureItem({
        id: `vf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        // The user typed this one, so it goes straight in as a draft. The
        // `proposed` gate exists for ideas FlowAgent thought of on its own.
        problemStatement: String(p.problem || '').trim() || title,
        status: 'draft',
        source: 'flow_ai',
        createdAt: now,
        updatedAt: now,
      })
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('venture-flow:items-changed'))
      }
    },
  },

  add_place: {
    label: 'Add a place to Flow Globe',
    summarize: (p) => `Add ${p.name || 'that place'} to your places on Flow Globe.`,
    run: async (p) => {
      const geo = await geocodePlace(p.name)
      const place = { id: Date.now(), name: p.name, lat: geo.lat, lng: geo.lng }
      // Persist to the synced store (canonical — survives reloads + syncs across browsers)…
      addGlobePlace(place)
      // …mirror to the daemon best-effort (server-side place features)…
      globeApi.addPlace({ id: String(place.id), name: place.name, lat: place.lat, lng: place.lng })
      // …and tell a mounted My Places panel to show it immediately.
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('globe:add-place', { detail: place }))
      }
    },
  },
  add_watchlist: {
    label: 'Add to watchlist',
    summarize: (p) => {
      const sym = String(p.symbol || '').toUpperCase()
      return sym ? `Add ${sym} to your Flow Trade watchlist.` : 'Add a symbol to your Flow Trade watchlist.'
    },
    run: async (p) => {
      const sym = String(p.symbol || '').toUpperCase().trim()
      if (!sym) throw new Error('No ticker given.')
      try {
        await flowTradeApi.addSymbol(sym)
      } catch (err) {
        // Surface clear error if the daemon rejects the ticker (e.g. invalid symbol)
        const msg = err?.message ?? String(err)
        throw new Error(msg || `Could not add ${sym} — check the ticker symbol.`)
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('flowtrade:watchlist-changed', { detail: { symbol: sym } }))
      }
    },
  },
  save_route: {
    label: 'Save a flight route',
    summarize: (p) => `Save a flight route from ${p.origin || '?'} to ${p.dest || '?'} in Flow Globe.`,
    run: async (p) => {
      if (!p.origin || !p.dest) throw new Error('I need both an origin and a destination.')
      await addRoute({ origin: String(p.origin), dest: String(p.dest), tripType: p.tripType || 'roundtrip' })
    },
  },
  add_document: {
    label: 'Create a document',
    summarize: (p) => `Save a document${p.title ? ` "${p.title}"` : ''} to your Documents.`,
    run: (p, store) => {
      const content = String(p.content || '').trim()
      if (!content) throw new Error('There was nothing to save.')
      store.addDocument({ plainText: content, title: p.title || undefined, sourceType: 'pasted' })
    },
  },
  add_memory: {
    label: 'Remember this',
    summarize: (p) => `Remember that: ${p.content || ''}`.trim(),
    run: (p, store) => {
      const content = String(p.content || '').trim()
      if (!content) throw new Error('There was nothing to remember.')
      store.addMemory({ content, category: p.category || 'research_focus', source: 'flowai_command' })
    },
  },
  navigate: {
    label: 'Open a screen',
    summarize: (p) => `Open ${p.view || 'that screen'}.`,
    run: (p) => {
      const path = ROUTE_MAP[String(p.view || '').toLowerCase().trim()]
      if (path && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('flowai:navigate', { detail: { path } }))
      }
    },
  },
}

// Cheap pre-filter so we only spend an LLM intent call on plausible commands.
const ACTION_HINT = /\b(log|add|create|set|start|save|track|rename|update|change|delete|remove|open|show|navigate|view|go\s+to|take\s+me|contribute|put|allocate|move|remember|watch|note|document)\b/i

export function looksLikeActionCommand(msg) {
  return ACTION_HINT.test(String(msg || ''))
}

const INTENT_PROMPT =
  'You decide whether the user is COMMANDING the app to take one or more actions right now, and return them as an ordered plan. ' +
  'Return ONLY JSON: {"steps":[{"type":<action>,"params":{}}],"confidence":0.0-1.0}. ' +
  'Valid action types: log_expense, add_goal, contribute_goal, update_goal, delete_goal, add_watchlist, save_route, add_document, add_memory, add_place, add_venture_idea, navigate. ' +
  'If the user is NOT commanding an action (e.g. asking a question), return {"steps":[],"confidence":0.0}. ' +
  'Put steps in the order they must run — e.g. create a goal BEFORE contributing to it.\n' +
  'log_expense params: {"amount": <number>, "category": <string>, "label": <string>}. Example step: {"type":"log_expense","params":{"amount":40,"category":"Food","label":"lunch"}}.\n' +
  'add_goal params: {"name": <string>, "target": <number>, "targetDate": <"YYYY-MM-DD" or null>}. Example step: {"type":"add_goal","params":{"name":"Vacation","target":5000,"targetDate":"2027-12-01"}}.\n' +
  'contribute_goal params: {"name": <existing goal name>, "amount": <number>}. Adds savings TO an existing goal. Example step: {"type":"contribute_goal","params":{"name":"vacation","amount":500}}.\n' +
  'update_goal params: {"name": <current goal name>, "newName": <string or null>, "target": <number or null>, "targetDate": <"YYYY-MM-DD" or null>}. Renames a goal, changes its target, or its date. Example step: {"type":"update_goal","params":{"name":"vacation","target":8000}}.\n' +
  'delete_goal params: {"name": <goal name>}. Example step: {"type":"delete_goal","params":{"name":"vacation"}}.\n' +
  'add_watchlist params: {"symbol": <exact exchange ticker>}. ' +
  'CRITICAL: symbol must be the actual NASDAQ/NYSE ticker, NOT the company name. ' +
  'Examples: "Rocket Lab" -> RKLB (NOT ROK), "Nvidia" -> NVDA, "Apple" -> AAPL, "Nike" -> NKE, "Tesla" -> TSLA, "Palantir" -> PLTR, "Rivian" -> RIVN. ' +
  'ROK = Rockwell Automation (industrial), NOT Rocket Lab. RKLB = Rocket Lab USA (aerospace). ' +
  'When in doubt about the ticker, set confidence below 0.85 so the user can confirm. ' +
  'Example step: {"type":"add_watchlist","params":{"symbol":"RKLB"}}.\n' +
  'save_route params: {"origin": <airport/city>, "dest": <airport/city>}. Saves a flight route in Flow Globe. Example step: {"type":"save_route","params":{"origin":"JFK","dest":"London"}}.\n' +
  'add_document params: {"title": <string or null>, "content": <string>}. Creates a document/note in Documents. Example step: {"type":"add_document","params":{"title":"Call the accountant","content":"Call the accountant Friday"}}.\n' +
  'add_memory params: {"content": <string>}. Saves a fact for Flow.AI to remember about the user. Example step: {"type":"add_memory","params":{"content":"Prefers index funds"}}.\n' +
  'add_place params: {"name": <string>}. Adds a city/location to Flow Globe. Example step: {"type":"add_place","params":{"name":"Dubai"}}.\n' +
  `navigate params: {"view": <one of: ${VIEW_KEYS.join(', ')}>}. Opens a screen. Example step: {"type":"navigate","params":{"view":"flow trade"}}.\n` +
  'Single-action example: "log $40 lunch" -> {"steps":[{"type":"log_expense","params":{"amount":40,"category":"Food","label":"lunch"}}],"confidence":0.95}.\n' +
  'Chained example: "add a $5,000 vacation goal and put $500 in it" -> {"steps":[{"type":"add_goal","params":{"name":"Vacation","target":5000}},{"type":"contribute_goal","params":{"name":"Vacation","amount":500}}],"confidence":0.95}.\n' +
  'Rules: questions (e.g. "how much did I spend") return empty steps. Amounts are plain numbers (no $ or commas). If vague or unsure, use confidence below 0.85.'

/**
 * Detect an ordered action plan. Returns { steps:[{type,params}], confidence } or
 * null when there is no confident (>= 0.85) action — caller treats it as chat.
 * Tolerant of the model returning a single {type,params} instead of a steps array.
 */
export async function detectActionPlan(message, signal) {
  let r
  try {
    r = await chatJson(
      [
        { role: 'system', content: INTENT_PROMPT },
        { role: 'user', content: message },
      ],
      { signal, temperature: 0.1, num_ctx: 8192 },
    )
  } catch {
    return null
  }
  if (!r) return null
  const raw = Array.isArray(r.steps) ? r.steps : (r.type ? [{ type: r.type, params: r.params }] : [])
  const steps = raw
    .filter((s) => s && typeof s.type === 'string' && s.type !== 'none' && ACTIONS[s.type])
    .map((s) => ({ type: s.type, params: s.params || {} }))
  if (!steps.length) return null
  const confidence = typeof r.confidence === 'number' ? r.confidence : 0
  if (confidence < 0.85) return null
  return { steps, confidence }
}
