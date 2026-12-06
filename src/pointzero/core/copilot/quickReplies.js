// src/pointzero/core/copilot/quickReplies.js — the chips above Agent .0's box
// (user, 2026-12-06: "make sure these are contextual and relevant response
// options"). Pure: from the last answer, the project's state and what you
// have already asked, at most three replies, in this order:
//   1. what the last answer offered (a question it ended on, commands it named);
//   2. the next useful step for this phase, from the project itself;
//   3. a question about this phase, only to fill the row.
// Anything you already sent is left out, so a chip never repeats itself.

import { COMMANDS } from './engine.js'
import { stageStates, needsWork, itemVerdict } from '../sprintFlow.js'

const MAX = 3
const KNOWN = COMMANDS.map((c) => c.cmd)

/** Commands an answer offers: "/improve title", "/explain stage 3", "/evidence Viability". */
function commandsIn(text) {
  const out = []
  for (const m of String(text ?? '').matchAll(/(^|[\s(“"'])(\/[a-z]+)((?: (?:title|stage \d|\d|Desirability|Feasibility|Viability|Defensibility|Responsibility))?)/g)) {
    if (KNOWN.includes(m[2]) && m[2] !== '/do') out.push(`${m[2]}${m[3]}`)
  }
  return out
}

/** What an answer's closing question offers, as the command that does it. */
const OFFERS = [
  [/improve (the |your )?(problem )?statement|sharpen|rewrite (the |your )?problem/i, '/improve'],
  [/(improve|suggest|better) (a |the )?title/i, '/improve title'],
  [/run (the )?analysis/i, '/run'],
  [/retry/i, '/retry'],
  [/(draft|write) (the |a )?prd/i, '/prd'],
  [/export|pdf/i, '/export'],
  [/explain (the )?(score|verdict)/i, '/explain'],
]
function offerOf(text) {
  const t = String(text ?? '').trim()
  const last = t.split(/(?<=[.!?])\s+/).at(-1) ?? ''
  if (!last.endsWith('?')) return []
  return OFFERS.filter(([re]) => re.test(last)).map(([, cmd]) => cmd)
}

/** The weakest pillar, for "/evidence <pillar>". */
function weakestPillar(item) {
  const p = item?.stage5?.pillars
  if (!p || typeof p !== 'object') return null
  const ranked = Object.entries(p).map(([name, v]) => ({ name, score: Number(v?.score) })).filter((x) => Number.isFinite(x.score)).sort((a, b) => a.score - b.score)
  return ranked[0]?.name ?? null
}

/** The next useful step on this phase, from the project's own state. */
function forPhase(phase, item, { running = false } = {}) {
  if (!item) return []
  const has = (k) => item[k] != null && String(item[k]).trim() !== ''
  switch (phase) {
    case 'define': {
      if (!has('problemStatement')) return ['How do I write a problem statement?']
      const out = ['/improve']
      if (!has('followUpQuestions')) out.push('What should I ask the target users?')
      else if (!item.stage1) out.push('/run')
      out.push('/improve title')
      return out
    }
    case 'analyse': {
      if (running || item.status === 'running') return ['What is the analysis doing now?']
      const states = stageStates(item)
      if (states.some((s) => s.state === 'failed' || s.state === 'empty')) return ['/retry', 'Why did a stage fail?']
      if (states.some(needsWork)) return ['/run']
      return ['Summarise the analysis', '/explain', '/explain stage 4']
    }
    case 'decide': {
      const v = itemVerdict(item)?.verdict
      const weak = weakestPillar(item)
      return [
        '/explain',
        weak && `/evidence ${weak}`,
        v && v !== 'build' && 'What would make this Build?',
      ].filter(Boolean)
    }
    case 'build':
      return [has('prdNotes') ? '/export' : '/prd', has('prdNotes') ? 'What is missing from the PRD?' : null].filter(Boolean)
    default:
      return []
  }
}

const FILL = {
  none: ['/do', 'How do I start a project?', 'What does the verdict mean?'],
  composer: ['/do', '/improve', '/improve title'],
  define: ['What makes a good problem statement?'],
  analyse: ['What does each stage do?'],
  decide: ['Why this verdict?'],
  build: ['What should I build first?'],
}

/**
 * @param {object} p
 * @param {'sprint'|'composer'|string|null} p.kind  what the open page is
 * @param {string|null} p.phase                       define | analyse | decide | build
 * @param {object|null} p.item                        the open project
 * @param {Array<{role:string,text?:string}>} p.messages the conversation
 * @param {boolean} [p.running]
 * @returns {string[]}
 */
export function quickReplies({ kind = null, phase = null, item = null, messages = [], running = false } = {}) {
  const asked = new Set(messages.filter((m) => m?.role === 'user').map((m) => String(m.text ?? '').trim().toLowerCase()))
  const lastAnswer = [...messages].reverse().find((m) => m?.role === 'copilot' && m.text)
  const fromAnswer = lastAnswer ? [...offerOf(lastAnswer.text), ...commandsIn(lastAnswer.text)] : []
  const key = kind === 'composer' ? 'composer' : (kind === 'sprint' || kind === 'client') && phase ? phase : 'none'
  const pool = [...fromAnswer, ...(key === 'composer' || key === 'none' ? [] : forPhase(phase, item, { running })), ...(FILL[key] ?? FILL.none)]
  const out = []
  for (const q of pool) {
    const k = q.trim().toLowerCase()
    if (!q || asked.has(k) || out.some((x) => x.toLowerCase() === k)) continue
    out.push(q)
    if (out.length === MAX) break
  }
  return out
}
