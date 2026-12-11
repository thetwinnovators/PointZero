// src/pointzero/core/researchPlan.js — the research plan (Client Discovery
// update §3.4, CD-10; D4 answer 2026-12-02). Pure.
//
// The model drafts the research questions from the open hypotheses (Pending
// review, like every draft). Everything else is computed by code from the
// fixed table in researchMethods.js: each question's method (yours if you set
// one, else the one for the type of the hypothesis it checks), the sample
// guidance and recruitment notes, the effort and a timeline. All of it is a
// guide you can edit, never a measurement.

import { register, isPending, OPEN_STATUSES, STATUS, sortedRegister } from './hypotheses.js'
import { METHODS, METHOD_ORDER, TYPE_METHOD, AUDIENCES, guessAudience, effortFor } from './researchMethods.js'
import { accepted, COVER_NOTE } from './discovery.js'
import { maskItem, projectTitle } from './clientDiscovery.js'

/**
 * The method for a question, and where it came from: 'you' (a method you
 * chose), 'audience' (who it is for), 'wording' (who it is for, from its
 * words), 'hypothesis' (its type) or 'default'.
 */
export function methodFor(item, q) {
  if (METHODS[q?.method]) return { method: q.method, from: 'you' }
  if (AUDIENCES[q?.audience]) return { method: AUDIENCES[q.audience].method, from: 'audience' }
  const guess = guessAudience(q?.text)
  if (guess) return { method: AUDIENCES[guess].method, from: 'wording' }
  const types = (q?.hypothesisIds ?? []).map((id) => register(item).find((h) => h.id === id)?.type).filter(Boolean)
  const t = types.find((x) => TYPE_METHOD[x])
  return t ? { method: TYPE_METHOD[t], from: 'hypothesis' } : { method: 'stakeholder-interviews', from: 'default' }
}

const names = (list, n = 6) => list.map((e) => String(e.text ?? '').split(/[:.(]/)[0].trim()).filter(Boolean).slice(0, n)

/** Who to ask for a method's questions: the stakeholder roles, the personas, or you. */
export function whoFor(item, method) {
  if (method === 'desk-research') return 'You, from public sources: no one to interview.'
  if (method === 'stakeholder-interviews') {
    // Only the client's own people: regulators, partners and others are not the team.
    const roles = names(accepted(item, 'stakeholders').filter((e) => !e.group || e.group === 'decision' || e.group === 'operator'))
    return `The client's team${roles.length ? `: ${roles.join(', ')}` : ''}.`
  }
  if (method === 'analytics') return "The client's data, through whoever owns it (ask the sponsor)."
  // Personas can be staff as well as customers, so they are named as people like them.
  const people = [...new Set(names(accepted(item, 'personas'), 8))].slice(0, 4)
  return people.length ? `People like your personas: ${people.join(', ')}.` : "The client's customers."
}

/**
 * The plan from accepted questions: one row per method in the order research
 * runs (desk research first, usability testing last), with its questions,
 * sample guidance (or the samples you wrote), recruitment notes, effort in
 * days and the weeks it runs. Each method starts when the one before is half
 * done. Also: open hypotheses no question checks yet.
 */
export function researchPlan(item, now = new Date()) {
  const qs = accepted(item, 'questions').map((q) => ({ ...q, ...methodFor(item, q) }))
  let start = 1, prevWeeks = 0
  const rows = METHOD_ORDER.filter((m) => qs.some((q) => q.method === m)).map((m, i) => {
    const questions = qs.filter((q) => q.method === m)
    const t = METHODS[m]
    if (i > 0) start += Math.max(1, Math.ceil(prevWeeks / 2))
    prevWeeks = t.weeks
    const samples = [...new Set(questions.map((q) => String(q.sample ?? '').trim()).filter(Boolean))]
    return {
      method: m, label: t.label, questions, who: whoFor(item, m),
      sample: samples.length ? samples.join('; ') : t.sample, sampleFrom: samples.length ? 'you' : 'guidance',
      recruitment: t.recruitment, effortDays: effortFor(m, questions.length), weeks: t.weeks,
      startWeek: start, endWeek: start + t.weeks - 1,
    }
  })
  const checked = new Set(qs.flatMap((q) => q.hypothesisIds ?? []))
  const uncovered = sortedRegister(item, now).filter((h) => !isPending(h) && OPEN_STATUSES.includes(h.status) && !checked.has(h.id))
  return {
    rows, uncovered,
    totalWeeks: rows.length ? Math.max(...rows.map((r) => r.endWeek)) : 0,
    totalEffort: rows.reduce((n, r) => n + r.effortDays, 0),
    questions: qs.length,
  }
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || '–'

/** The plan as Markdown, masked when Anonymize is on, with the cover note (CD-5). */
export function planMarkdown(item, { at = new Date().toISOString() } = {}) {
  const m = maskItem(item)
  const plan = researchPlan(m)
  const L = [`# Research plan: ${projectTitle(item)}`, '', `> ${COVER_NOTE} Each question checks a hypothesis; samples, effort and weeks are guidance, not measurements.`, '',
    `Made by PointZero on ${at.slice(0, 10)}: ${plan.questions} ${plan.questions === 1 ? 'question' : 'questions'}, about ${plan.totalWeeks} weeks and ${plan.totalEffort} days of effort.`, '']
  for (const r of plan.rows) {
    L.push(`## ${r.label} (weeks ${r.startWeek}–${r.endWeek}, about ${r.effortDays} days)`, '', `- Who to ask: ${r.who}`, `- Sample: ${r.sample}`, `- Recruitment: ${r.recruitment}`, '', '| What we need to learn | Checks |', '| --- | --- |')
    for (const q of r.questions) {
      const hs = (q.hypothesisIds ?? []).map((id) => register(m).find((h) => h.id === id)).filter(Boolean)
      L.push(`| ${cell(q.text)} | ${cell(hs.map((h) => `${h.statement} (${STATUS[h.status]?.label})`).join('; '))} |`)
    }
    L.push('')
  }
  if (!plan.rows.length) L.push('No research questions yet.', '')
  if (plan.uncovered.length) L.push('## Hypotheses no question checks yet', '', ...plan.uncovered.map((h) => `- ${h.statement}`), '')
  return L.join('\n')
}
