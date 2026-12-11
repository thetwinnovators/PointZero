// daemon/src/pointzero/report/clientStory.ts
//
// The story of a client report (report redesign, user 2026-12-07): what we
// found, how sure we are, why it matters and what to do, picked from the
// project's own records. Pure: no model, no network, no invented facts.
//
// Every sentence is built from a field the user or a reviewed draft wrote. A
// field that is empty is reported as a gap ("Not recorded"), never filled in.
// When the user has reviewed an Agent .0 story draft (item.reportStory), its
// wording replaces the template wording; the facts it points at stay the same.
//
// The research plan is the same calculation as src/pointzero/core/researchPlan.js
// (the daemon cannot import the app's modules); clientStory.test.ts checks the
// two give the same rows.

type Rec = Record<string, any>
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? v as Rec : {})
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : [])
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const isPending = (e: Rec): boolean => e['review'] === 'pending'

// ── The research methods (src/pointzero/core/researchMethods.js) ─────────────

export const METHODS: Record<string, { label: string; effortDays: number; weeks: number }> = {
  'stakeholder-interviews': { label: 'Stakeholder interviews', effortDays: 4, weeks: 2 },
  'contextual-inquiry': { label: 'Contextual inquiry (watching the work)', effortDays: 5, weeks: 2 },
  'user-interviews': { label: 'User interviews', effortDays: 5, weeks: 3 },
  survey: { label: 'Survey', effortDays: 4, weeks: 3 },
  analytics: { label: 'Analytics and data review', effortDays: 3, weeks: 2 },
  'usability-testing': { label: 'Usability testing', effortDays: 4, weeks: 2 },
  'desk-research': { label: 'Desk research', effortDays: 2, weeks: 1 },
}
export const METHOD_ORDER = ['desk-research', 'stakeholder-interviews', 'analytics', 'contextual-inquiry', 'user-interviews', 'survey', 'usability-testing']
const AUDIENCE_METHOD: Record<string, string> = { you: 'desk-research', team: 'stakeholder-interviews', data: 'analytics', customers: 'user-interviews' }
const TYPE_METHOD: Record<string, string> = {
  business: 'stakeholder-interviews', operations: 'contextual-inquiry', stakeholder: 'stakeholder-interviews',
  user: 'user-interviews', ux: 'usability-testing', market: 'desk-research',
}

export function guessAudience(text: unknown): string | null {
  const t = String(text ?? '').toLowerCase()
  if (/\b(crm|records?|logs?|data|dataset|metrics|tickets?|analytics)\b/.test(t) && /\b(client|their|company|internal|captured|recorded)\b/.test(t)) return 'data'
  if (/\b(industry|market|average|benchmarks?|competitors?|rivals?|public|national|regional|regulators?|reports?)\b/.test(t)) return 'you'
  if (/\b(customers?|patients?|users?|buyers?|shoppers?|members?|guests?|tenants?|residents?|visitors?|consumers?)\b/.test(t)) return 'customers'
  if (/\b(client|ceo|cto|cfo|coo|sponsor|stakeholders?|leadership|executives?|management|staff|employees?|team|lead|managers?|technicians?|agents?)\b/.test(t)) return 'team'
  return null
}

const effortFor = (method: string, questions: number): number => METHODS[method]!.effortDays + Math.max(0, questions - 3) * 0.5

export function methodFor(item: Rec, q: Rec): string {
  if (METHODS[str(q['method'])]) return str(q['method'])
  if (AUDIENCE_METHOD[str(q['audience'])]) return AUDIENCE_METHOD[str(q['audience'])]!
  const guess = guessAudience(q['text'])
  if (guess) return AUDIENCE_METHOD[guess]!
  const hyps = arr(item['hypotheses'])
  for (const id of Array.isArray(q['hypothesisIds']) ? q['hypothesisIds'] : []) {
    const t = str(hyps.find((h) => h['id'] === id)?.['type'])
    if (TYPE_METHOD[t]) return TYPE_METHOD[t]!
  }
  return 'stakeholder-interviews'
}

export type PlanRow = { method: string; label: string; questions: Rec[]; effortDays: number; weeks: number; startWeek: number; endWeek: number }

/** The plan rows, as the app computes them: accepted questions grouped by method, each method starting when the one before is half done. */
export function planRows(item: Rec): PlanRow[] {
  const qs = arr(item['researchPlan']).filter((q) => !isPending(q)).map((q) => ({ ...q, _m: methodFor(item, q) }))
  let start = 1, prevWeeks = 0
  return METHOD_ORDER.filter((m) => qs.some((q) => q._m === m)).map((m, i) => {
    const questions = qs.filter((q) => q._m === m)
    const t = METHODS[m]!
    if (i > 0) start += Math.max(1, Math.ceil(prevWeeks / 2))
    prevWeeks = t.weeks
    return { method: m, label: t.label, questions, effortDays: effortFor(m, questions.length), weeks: t.weeks, startWeek: start, endWeek: start + t.weeks - 1 }
  })
}

// ── Confidence ──────────────────────────────────────────────────────────────

export type Confidence = 'Verified' | 'Likely' | 'Unverified' | 'Ruled out'
export const CONFIDENCE_NOTE: Record<Confidence, string> = {
  Verified: 'Checked with the client or real users and marked Validated.',
  Likely: 'Reported by the client or taken from a dated source; not yet checked.',
  Unverified: 'An assumption: nobody has checked it yet.',
  'Ruled out': 'Checked and found to be false.',
}
export function confidence(h: Rec): Confidence {
  switch (str(h['status'])) {
    case 'validated': return 'Verified'
    case 'invalidated': return 'Ruled out'
    case 'client-reported': case 'sourced': return 'Likely'
    default: return 'Unverified'
  }
}
/** Confidence as 1–3, for the risk × confidence chart (hypotheses.js confidenceOf). */
export const confidenceN = (h: Rec): number => ({ Verified: 3, Likely: 2, Unverified: 1, 'Ruled out': 3 } as const)[confidence(h)]
export const RISK_N: Record<string, number> = { low: 1, medium: 2, high: 3 }

// ── Findings ────────────────────────────────────────────────────────────────

/** "We believe that x because y" → "X because y". */
export function headline(statement: string): string {
  const s = statement.replace(/^\s*we\s+believe\s+(that\s+)?/i, '').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''
}
const key = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 70)

const STATUS_WEIGHT: Record<string, number> = { validated: 4, invalidated: 3, 'client-reported': 2, sourced: 2, assumed: 1 }
/** How much a hypothesis belongs in the findings: what we know about it, times what it would cost to be wrong. */
export const findingScore = (h: Rec): number => (STATUS_WEIGHT[str(h['status'])] ?? 1) * (RISK_N[str(h['risk'])] ?? 2)

export type Finding = {
  id: string; n: number; headline: string; confidence: Confidence
  risk: string; type: string
  evidence: string[]; why: string[]; todo: string[]; gaps: string[]
  fromStory: boolean
}

const BASIS_SAYS: Record<string, string> = {
  you: 'Your own inference', client: 'The client said so', public: 'A public source', attachment: 'A file you attached', model: 'Drafted by Agent .0 from the brief',
}

/** The 3–5 findings: accepted hypotheses, most certain and most costly first, duplicates folded together. */
export function findings(item: Rec, max = 5): Finding[] {
  const story = rec(item['reportStory'])
  const reviewed = !!str(story['reviewedAt']) && !isPending(story)
  const told = rec(story['findings'])
  const intents = new Map(arr(item['intents']).map((e) => [str(e['id']), str(e['text'])]))
  const seen = new Set<string>()
  const picked = arr(item['hypotheses'])
    .filter((h) => !isPending(h) && str(h['statement']))
    .map((h, i) => ({ h, i, s: findingScore(h) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .filter(({ h }) => { const k = key(headline(str(h['statement']))); if (seen.has(k)) return false; seen.add(k); return true })
    .slice(0, max)
  return picked.map(({ h }, i) => {
    const b = rec(h['basis'])
    const c = confidence(h)
    const evidence: string[] = [], why: string[] = [], todo: string[] = [], gaps: string[] = []
    evidence.push(`${BASIS_SAYS[str(b['kind'])] ?? 'Your own inference'}${str(b['note']) ? `: ${str(b['note'])}` : '.'}`)
    const src = rec(b['source'])
    if (str(src['name'])) evidence.push(`Source: ${str(src['name'])}${str(src['date']) ? ` (${str(src['date'])})` : ', no date recorded'}.`)
    if (str(h['outcome'])) evidence.push(`What you found: ${str(h['outcome'])}`)
    else if (c === 'Verified' || c === 'Ruled out') gaps.push(`Marked ${c === 'Verified' ? 'Validated' : 'Invalidated'}, but no outcome is recorded: add what you saw so the client can see the evidence.`)
    const risk = str(h['risk'])
    if (risk) why.push(`${risk.charAt(0).toUpperCase() + risk.slice(1)} risk if it is wrong.`)
    else gaps.push('Risk not set.')
    const linked = arr(rec(h['links'])['intents']).length ? (rec(h['links'])['intents'] as unknown[]) : []
    const names = linked.map((id) => intents.get(String(id))).filter(Boolean) as string[]
    if (names.length) why.push(`It bears on: ${names.slice(0, 3).join('; ')}.`)
    const ifText = str(h['changeIf']).replace(/^if\s+/i, '').replace(/\.$/, '')
    if (ifText) why.push(`We would change course if ${/^[A-Z][a-z]/.test(ifText) ? ifText.charAt(0).toLowerCase() + ifText.slice(1) : ifText}.`)
    if (c === 'Ruled out') todo.push('Drop it from the plan, and tell the client what the evidence showed.')
    else if (c === 'Verified') todo.push(str(h['owner']) ? `Act on it: ${str(h['owner'])} owns the next step${str(h['due']) ? `, due ${str(h['due'])}` : ''}.` : 'Act on it: agree an owner and a first fix with the client.')
    else if (str(h['method'])) todo.push(`Check it: ${str(h['method'])}`)
    else { todo.push('Check it with the client or their users.'); gaps.push('No way to check it is recorded yet.') }
    const t = rec(told[str(h['id'])])
    const fromStory = reviewed && (!!str(t['why']) || !!str(t['todo']))
    return {
      id: str(h['id']), n: i + 1, headline: headline(str(h['statement'])), confidence: c, risk, type: str(h['type']) || 'business',
      evidence, why: reviewed && str(t['why']) ? [str(t['why'])] : why, todo: reviewed && str(t['todo']) ? [str(t['todo'])] : todo, gaps, fromStory,
    }
  })
}

// ── Brief, scope and summary ────────────────────────────────────────────────

export const BRIEF_KEYS = ['clientName', 'industry', 'size', 'geography', 'problemYours', 'problemClient', 'asked', 'success', 'deadlines', 'stakeholders', 'channels', 'links']
export type FactState = 'known-client' | 'known-public' | 'assumed' | 'unknown' | 'unavailable'
// The app's non-answers (src/pointzero/core/clientDiscovery.js NON_ANSWER): "Not specified in the document", "TBC".
const NON_ANSWER = /^(?:not\s+(?:specified|stated|mentioned|given|provided|known|available|clear)|unknown|unspecified|n\/?a|none given|tbd|tbc|to be (?:confirmed|determined)|-+|\?+)(?:\b|$)/i
/** Can't find out (user, 2026-12-08): marked so, with no answer written. Never the problem in your words. */
export const cantFindOut = (k: string, v: string, s: string): boolean => s === 'unavailable' && k !== 'problemYours' && (!v || NON_ANSWER.test(v))
export function briefFacts(item: Rec): Array<{ key: string; state: FactState }> {
  const p = rec(item['clientProfile']), ku = rec(item['knownUnknown'])
  return BRIEF_KEYS.map((k) => {
    const v = str(p[k])
    const s = str(rec(ku[k])['state'])
    const state: FactState = cantFindOut(k, v, s) ? 'unavailable' : !v || /^n\/?a$/i.test(v) ? 'unknown' : s === 'known-client' || s === 'known-public' ? s : 'assumed'
    return { key: k, state }
  })
}

/** The first sentence of a long field, whole: never cut mid-sentence. */
export function firstSentence(s: string, max = 320): string {
  const t = s.replace(/\s+/g, ' ').trim()
  const m = t.match(/^(.{20,}?[.!?])(\s|$)/)
  const one = m ? m[1]! : t
  return one.length <= max ? one : t
}

export type Summary = { paragraphs: string[]; fromStory: boolean }

export function summary(item: Rec, fs: Finding[]): Summary {
  const story = rec(item['reportStory'])
  if (str(story['reviewedAt']) && !isPending(story) && str(story['summary'])) {
    return { paragraphs: str(story['summary']).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean), fromStory: true }
  }
  const p = rec(item['clientProfile'])
  const hyps = arr(item['hypotheses']).filter((h) => !isPending(h))
  const by = (c: Confidence): number => hyps.filter((h) => confidence(h) === c).length
  const out: string[] = []
  const problem = str(p['problemYours']) || str(item['problemStatement'])
  if (problem) out.push(firstSentence(problem))
  const counts = [[by('Verified'), 'verified'], [by('Likely'), 'likely'], [by('Unverified'), 'unverified'], [by('Ruled out'), 'ruled out']]
    .filter(([n]) => (n as number) > 0).map(([n, l]) => `${n} ${l}`)
  if (hyps.length) out.push(`The project holds ${hyps.length} ${hyps.length === 1 ? 'hypothesis' : 'hypotheses'}: ${counts.join(', ')}.${by('Unverified') > hyps.length / 2 ? ' Most are still assumptions, so this is a map of what to check, not a set of conclusions.' : ''}`)
  const lead = fs.find((f) => f.confidence === 'Verified') ?? fs[0]
  const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)
  if (lead) out.push(`The strongest finding is that ${lower(lead.headline.replace(/\.$/, ''))} (${lead.confidence.toLowerCase()}).`)
  const rows = planRows(item)
  if (rows.length) {
    const weeks = Math.max(...rows.map((r) => r.endWeek))
    out.push(`Next: ${rows[0]!.label.toLowerCase()}${rows.length > 1 ? `, then ${rows.slice(1, 3).map((r) => r.label.toLowerCase()).join(' and ')}` : ''}, about ${weeks} ${weeks === 1 ? 'week' : 'weeks'} in all.${str(p['deadlines']) ? ` The client's timing: ${str(p['deadlines']).replace(/\.$/, '')}.` : ''}`)
  }
  return { paragraphs: out, fromStory: false }
}

// ── Risks, open questions ───────────────────────────────────────────────────

export type Risk = { text: string; why: string }
export function risks(item: Rec): Risk[] {
  const out: Risk[] = []
  for (const h of arr(item['hypotheses'])) {
    if (isPending(h) || str(h['risk']) !== 'high' || ['validated', 'invalidated'].includes(str(h['status']))) continue
    out.push({ text: headline(str(h['statement'])), why: 'High risk and not yet checked.' })
  }
  const intents = new Map(arr(item['intents']).map((e) => [str(e['id']), str(e['text'])]))
  for (const c of arr(item['intents']).filter((e) => e['kind'] === 'conflict' && !isPending(e))) {
    const a = intents.get(str(c['a'])), b = intents.get(str(c['b']))
    const bare = (s: string): string => s.replace(/[.\s]+$/, '')
    if (a && b) out.push({ text: `"${bare(a)}" pulls against "${bare(b)}".`, why: str(c['note']) || 'Two intents in conflict.' })
  }
  // The plan against the client's own timing, when the brief gives it in weeks.
  const rows = planRows(item)
  const due = [...str(rec(item['clientProfile'])['deadlines']).matchAll(/(\d+)\s*weeks?/gi)].map((m) => Number(m[1]))
  if (rows.length && due.length) {
    const weeks = Math.max(...rows.map((r) => r.endWeek)), limit = Math.max(...due)
    if (weeks > limit) out.push({ text: `The research plan runs about ${weeks} weeks; the client's timing allows ${limit}.`, why: 'Cut or overlap methods, or agree the timing with the client.' })
  }
  for (const s of arr(item['stakeholders']).filter((e) => !isPending(e))) {
    if (str(s['influence']) === 'high' && str(s['heard']) === 'no') out.push({ text: `${str(s['text'])} has high influence and has not been heard from.`, why: str(s['concerns']) ? `Their likely concern: ${str(s['concerns'])}` : 'Their view is not in the project yet.' })
  }
  return out
}

const LABEL: Record<string, string> = {
  clientName: 'Client name', industry: 'Industry', size: 'Size', geography: 'Where they operate', problemYours: 'The problem, in your words',
  problemClient: "The problem, in the client's words", asked: 'What the client has asked for', success: 'What success looks like',
  deadlines: 'Deadlines and constraints', stakeholders: 'Known stakeholders', channels: 'Existing products or channels', links: 'Links',
}
export const briefLabel = (k: string): string => LABEL[k] ?? k

export function openQuestions(item: Rec): string[] {
  const out: string[] = []
  for (const f of briefFacts(item)) if (f.state === 'unknown' && f.key !== 'links') out.push(`Not known yet: ${briefLabel(f.key).toLowerCase()}.`)
  const checked = new Set(arr(item['researchPlan']).flatMap((q) => (Array.isArray(q['hypothesisIds']) ? q['hypothesisIds'] as string[] : [])))
  const unchecked = arr(item['hypotheses']).filter((h) => !isPending(h) && ['assumed', 'client-reported', 'sourced'].includes(str(h['status'])) && !checked.has(str(h['id'])))
  if (unchecked.length) out.push(`${unchecked.length} open ${unchecked.length === 1 ? 'hypothesis has' : 'hypotheses have'} no research question linked to check ${unchecked.length === 1 ? 'it' : 'them'}.`)
  const drafts = ['businessModel', 'operationsMap', 'stakeholders', 'intents', 'valueProposition', 'personas', 'journeys', 'uxFindings', 'researchPlan', 'hypotheses']
    .reduce((n, k) => n + arr(item[k]).filter(isPending).length, 0)
  if (drafts) out.push(`${drafts} ${drafts === 1 ? 'draft is' : 'drafts are'} still waiting in Review and ${drafts === 1 ? 'is' : 'are'} not counted in the findings.`)
  // Questions to ask (schema 20): the open ones, as written; drafts are not counted.
  for (const q of arr(item['questionsToAsk']).filter((q) => !isPending(q) && ['open', 'asked'].includes(str(q['status']))).slice(0, 12)) out.push(`To ask: ${str(q['text'])}`)
  return out
}

// ── Recommendations ─────────────────────────────────────────────────────────

export type Recommendation = { text: string; effort: string; basis: string }

/** One per finding that needs action, effort from the plan's method guidance (never a measurement). */
export function recommendations(item: Rec, fs: Finding[]): Recommendation[] {
  const rows = planRows(item)
  const hyps = new Map(arr(item['hypotheses']).map((h) => [str(h['id']), h]))
  return fs.filter((f) => f.confidence !== 'Ruled out').map((f) => {
    const h = hyps.get(f.id) ?? {}
    if (f.confidence === 'Verified') return { text: `Act on finding ${f.n}: agree an owner and a first fix with the client.`, effort: 'Not estimated', basis: 'Validated; the fix and its cost are for you and the client to agree.' }
    const row = rows.find((r) => r.questions.some((q) => (Array.isArray(q['hypothesisIds']) ? q['hypothesisIds'] : []).includes(f.id)))
    const m = row?.method ?? TYPE_METHOD[str(h['type'])] ?? 'stakeholder-interviews'
    const days = row ? row.effortDays : METHODS[m]!.effortDays
    return {
      text: `Check finding ${f.n} through ${METHODS[m]!.label.toLowerCase()}.`,
      effort: `About ${days} ${days === 1 ? 'day' : 'days'}`,
      basis: row ? `The research plan's ${row.label.toLowerCase()} (weeks ${row.startWeek}–${row.endWeek}).` : `The usual method for a ${str(h['type']) || 'business'} hypothesis; no plan question checks it yet.`,
    }
  })
}
