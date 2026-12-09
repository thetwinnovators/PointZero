// src/pointzero/core/copilot/projectAnswers.js — "show me the pain points",
// "list the hypotheses", "how many questions do we have", "go to Decision":
// answered by PointZero's code from the project itself, not by the model
// (user, 2026-12-09: "stress test ask.0 to make sure that the response is
// fulfilling the user's request"). Asked for the pain points, the model had
// said there were none, because it is given only their number. Pure.

import { entries, INFLUENCE } from '../discovery.js'
import { register, hypothesisRefs, STATUS, isPending as hypPending } from '../hypotheses.js'
import { questionsOf, summary as questionSummary } from '../questions.js'
import { CD_PHASES } from '../clientDiscovery.js'
import { PHASE_LABELS } from '../sprintFlow.js'
import { PARTS } from '../navigation.js'
import { STAGES } from '../stages.js'

const entryPending = hypPending
const str = (v) => (typeof v === 'string' ? v.trim() : '')
const SEV = { critical: 0, high: 1, medium: 2, low: 3 }
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const draft = (e) => (entryPending(e) ? ' (draft, not reviewed)' : '')

// Asking to see or count something, not to judge it ("which is the riskiest?" goes to the model).
const SHOW_RE = /^(please\s+)?(show( me)?|list|what are|what're|which|who is|who's|who are|give me|tell me|see|display|how many)\b/i
const JUDGE_RE = /\b(why|should|riskiest|most|best|worst|important|matter|prioriti[sz]e|recommend|compare|mean|summari[sz]e|explain)\b/i

/** The collections code can show, each with the words that name it. */
const COLLECTIONS = [
  { key: 'pains', re: /\bpain(s| points?)?\b/i },
  { key: 'opportunities', re: /\bopportunit(y|ies)\b/i },
  { key: 'personas', re: /\bpersonas?\b/i },
  { key: 'hypotheses', re: /\bhypothes[ie]s\b/i },
  { key: 'questions', re: /\bquestions?\b/i },
  { key: 'stakeholders', re: /\bstakeholders?\b/i },
]

const journeyCells = (item, lane) => {
  const list = entries(item, 'journeys')
  const stage = new Map(list.filter((e) => e.kind === 'stage').map((s) => [s.id, s]))
  const persona = new Map(entries(item, 'personas').map((p) => [p.id, p]))
  return list.filter((e) => e.kind === 'cell' && e.lane === lane && str(e.text)).map((c) => {
    const s = stage.get(c.stageId)
    return { ...c, stage: str(s?.text), persona: str(persona.get(s?.personaId)?.text).slice(0, 60) }
  })
}

function show(key, item, text = '') {
  switch (key) {
    case 'pains': {
      const cells = journeyCells(item, 'pain').sort((a, b) => (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9))
      if (cells.length) {
        return {
          text: `${cells.length} pain ${cells.length === 1 ? 'point' : 'points'} on the journey maps, worst first. Each is a hypothesis until you check it with real users:\n\n${cells.map((c) => `- ${c.text}${c.stage ? ` (stage: ${c.stage})` : ''}${c.severity ? `, severity ${c.severity}` : ', severity not set'}${draft(c)}`).join('\n')}`,
          where: 'research',
        }
      }
      const idea = (Array.isArray(item?.stage2) ? item.stage2 : []).filter((p) => str(p?.title))
      if (idea.length) return { text: `${idea.length} pain ${idea.length === 1 ? 'point' : 'points'} from the analysis:\n\n${idea.map((p) => `- ${p.title}${p.severity ? ` (${String(p.severity).toLowerCase()})` : ''}`).join('\n')}`, where: 'define' }
      return { text: 'There are no pain points yet. Add them on a journey map in CX research (the Pain points row), or have .0 draft the journey there.', where: 'research' }
    }
    case 'opportunities': {
      const cells = journeyCells(item, 'opportunities')
      if (!cells.length) return { text: 'There are no opportunities on the journey maps yet. Add them in CX research, on the Opportunities row of a journey.', where: 'research' }
      return { text: `${cells.length} ${cells.length === 1 ? 'opportunity' : 'opportunities'} on the journey maps:\n\n${cells.map((c) => `- ${c.text}${c.stage ? ` (stage: ${c.stage})` : ''}${draft(c)}`).join('\n')}`, where: 'research' }
    }
    case 'personas': {
      const list = entries(item, 'personas').filter((p) => str(p.text))
      if (!list.length) return { text: 'There are no personas yet. Draft or add them in CX research.', where: 'research' }
      return { text: `${list.length} ${list.length === 1 ? 'persona' : 'personas'}, each a hypothesis about a kind of person, not research:\n\n${list.map((p) => `- ${p.text}${p.goals ? `. Trying to: ${str(p.goals).slice(0, 140)}` : ''}${draft(p)}`).join('\n')}`, where: 'research' }
    }
    case 'hypotheses': {
      const refs = hypothesisRefs(item)
      const all = register(item)
      if (!all.length) return { text: 'There are no hypotheses yet. Draft or add them in Hypotheses.', where: 'validate' }
      // "How many are validated?": only those, by the status the register shows.
      const status = Object.entries(STATUS).find(([, s]) => new RegExp(`\\b${s.label}\\b`, 'i').test(text.replace(/\bhypothes[ie]s\b/gi, '')))?.[0]
      const list = status ? all.filter((h) => !hypPending(h) && h.status === status) : all
      const name = (n) => `${n} ${n === 1 ? 'hypothesis' : 'hypotheses'}`
      if (status && !list.length) return { text: `None of the ${name(all.length)} is ${STATUS[status].label.toLowerCase()} yet.`, where: 'validate' }
      const lead = status ? `${list.length} of the ${name(all.length)} ${list.length === 1 ? 'is' : 'are'} ${STATUS[status].label.toLowerCase()}` : name(list.length)
      return { text: `${lead}:\n\n${list.map((h) => `- ${refs.get(h.id) ?? ''} ${str(h.statement)} (${hypPending(h) ? 'draft, not reviewed' : STATUS[h.status]?.label ?? 'Hypothesis'})`.trim()).join('\n')}`, where: 'validate' }
    }
    case 'questions': {
      const all = questionsOf(item)
      if (!all.length) return { text: 'There are no questions to ask yet. Draft them from the gaps, or add your own, in Questions to ask.', where: 'validate' }
      const s = questionSummary(item)
      const answeredOnly = /\banswered\b/i.test(text) && !/\bunanswered\b/i.test(text)
      const open = all.filter((q) => (answeredOnly ? q.status === 'answered' : q.status !== 'answered' && q.status !== 'not-needed')).slice(0, 8)
      return { text: `${s.total} ${s.total === 1 ? 'question' : 'questions'}: ${s.open} open, ${s.answered} answered, ${s.high} High priority${s.drafts ? `, ${s.drafts} ${s.drafts === 1 ? 'draft' : 'drafts'} to review` : ''}.${open.length ? `\n\n${answeredOnly ? 'Answered' : 'Open'}:\n${open.map((q) => `- ${str(q.text)}`).join('\n')}` : ''}`, where: 'validate' }
    }
    case 'stakeholders': {
      const list = entries(item, 'stakeholders').filter((e) => str(e.text))
      if (!list.length) return { text: 'There are no stakeholders yet. Add them in Business context.', where: 'business' }
      const inf = (v) => INFLUENCE.find((o) => o.value === v)?.label?.toLowerCase()
      return { text: `${list.length} ${list.length === 1 ? 'stakeholder' : 'stakeholders'}:\n\n${list.map((e) => `- ${e.text}${inf(e.influence) ? `: ${inf(e.influence)} influence` : ''}, ${e.heard === 'yes' ? 'heard from' : 'not heard from yet'}${draft(e)}`).join('\n')}`, where: 'business' }
    }
    default: return null
  }
}

/** The exact answer to "show me / list / how many <thing>", or null for the model. */
export function showFromProject(text, item) {
  const t = String(text ?? '').trim()
  if (!item || !SHOW_RE.test(t) || JUDGE_RE.test(t)) return null
  const hit = COLLECTIONS.find((c) => c.re.test(t))
  return hit ? show(hit.key, item, t) : null
}

// "Go to the decision page", "open Questions to ask".
const NAV_RE = /^(please\s+)?(go( back)? to|open|take me to|navigate to|switch to|jump to)\s+(the\s+)?(.+?)(\s+(page|tab|stage|section))?[\s.!?]*$/i
const norm = (s) => String(s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** The tab (phase) and sub-tab a "go to" names, or null. */
export function navTarget(text) {
  const m = String(text ?? '').trim().match(NAV_RE)
  if (!m) return null
  const want = norm(m[5])
  if (!want) return null
  const names = [
    ['Settings', 'settings', null], ['Home', 'home', null], ['Help', 'help', null], ['App guide', 'help', null], ['Projects', 'ideas', null], ['Review', 'review', null],
    ...STAGES.map((s) => [s.label, s.phases[0], null]),
    ...CD_PHASES.map((p) => [p.label, p.key, null]),
    ...Object.entries(PHASE_LABELS).map(([k, l]) => [l, k, null]),
    ...Object.entries(PARTS).flatMap(([phase, parts]) => parts.map((p) => [p.label, phase, p.id])),
  ]
  const exact = names.find(([l]) => norm(l) === want)
  const loose = exact ?? names.find(([l]) => norm(l).startsWith(want) || want.startsWith(norm(l)))
  return loose ? { label: cap(loose[0]), to: loose[1], part: loose[2] } : null
}
