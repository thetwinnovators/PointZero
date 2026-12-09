// src/pointzero/core/copilot/quickReplies.js — the chips above Agent .0's box
// (user, 2026-12-06: "contextual and relevant response options"; then "show
// only complete and contextual queries that a user could potentially enter
// while on the current page"). Pure: from the page, the last answer, the
// project's state and what you have already asked, at most three chips, each
// a full question or request in plain words. A chip may send a command
// (`send`) while showing the sentence it stands for (`label`).
//
// Order: what the last answer offered, then the next useful step on this
// page, then a question about this page to fill the row. Anything you
// already sent is left out, so a chip never repeats itself.

import { COMMANDS } from './engine.js'
import { stageStates, needsWork, itemVerdict } from '../sprintFlow.js'
import { STAGE_LABELS } from '../stageMeta.js'

/** A stage by its name, never its number (term.stage): "stage 4" or "4" → "Feasibility matrix". */
const stageName = (arg) => STAGE_LABELS[`stage${String(arg).match(/\d/)?.[0] ?? ''}`] ?? null

const MAX = 3
const KNOWN = COMMANDS.map((c) => c.cmd)

/** The sentence a command stands for, as someone would type it. */
function labelFor(send) {
  const [cmd, ...rest] = send.split(' ')
  const arg = rest.join(' ')
  switch (cmd) {
    case '/do': return 'Do it for me: set up and run this project'
    case '/improve': return arg === 'title' ? 'Suggest a clearer project name' : 'Improve my problem statement'
    case '/run': return 'Run the analysis'
    case '/retry': return arg && stageName(arg) ? `Retry the ${stageName(arg)}` : 'Retry the stages that failed'
    case '/explain': return arg && stageName(arg) ? `Explain the ${stageName(arg)}` : 'Explain the score and the verdict'
    case '/evidence': return arg ? `What evidence would back ${arg}?` : 'What evidence would back the weakest pillar?'
    case '/sources': return 'List the web sources this project used'
    case '/research': return arg ? `Search the web for ${arg}` : 'Search the web for evidence'
    case '/prd': return 'Draft the product requirements document'
    case '/export': return 'Export the report as a PDF'
    case '/whatif': return 'What would change the verdict?'
    default: return send
  }
}
const chip = (send) => ({ send, label: labelFor(send) })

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
  [/(improve|suggest|better) (a |the )?(project )?(title|name)/i, '/improve title'],
  [/run (the )?analysis/i, '/run'],
  [/retry/i, '/retry'],
  [/(draft|write) (the |a )?prd/i, '/prd'],
  [/export|pdf/i, '/export'],
  [/explain (the )?(score|verdict)/i, '/explain'],
]
function offerOf(text) {
  const last = String(text ?? '').trim().split(/(?<=[.!?])\s+/).at(-1) ?? ''
  if (!last.endsWith('?')) return []
  return OFFERS.filter(([re]) => re.test(last)).map(([, cmd]) => cmd)
}

/** The weakest pillar, for "What evidence would back …?". */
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
    case 'frame':
    case 'define': {
      if (!has('problemStatement')) return ['How do I write a good problem statement?']
      const out = ['/improve']
      if (!has('followUpQuestions')) out.push('What should I ask the target users?')
      else if (!item.stage1) out.push('/run')
      out.push('/improve title')
      return out
    }
    case 'research': {
      if (!has('followUpQuestions')) return ['What should I ask the target users?']
      return item.stage1 ? ['Which answer matters most, and why?'] : ['/run', 'Which answer matters most, and why?']
    }
    case 'analyse': {
      if (running || item.status === 'running') return ['What is the analysis doing now?']
      const states = stageStates(item)
      if (states.some((s) => s.state === 'failed' || s.state === 'empty')) return ['/retry', 'Why did a stage fail?']
      if (states.some(needsWork)) return ['/run']
      return ['Summarise the analysis in three sentences', 'Which pain point matters most, and why?', '/explain stage 4']
    }
    case 'decide': {
      const v = itemVerdict(item)?.verdict
      const weak = weakestPillar(item)
      return ['/explain', weak && `/evidence ${weak}`, v && v !== 'build' && 'What would make this a Build?'].filter(Boolean)
    }
    case 'build':
      return has('prdNotes') ? ['What is missing from the PRD?', '/export'] : ['/prd', 'What should the first version include?']
    default:
      return []
  }
}

/** Questions about the page you are on, when no project is open. */
function forPage(path = '') {
  if (path.startsWith('/settings')) return ['Which local model should I use?', 'What leaves this computer?', 'How do I set up web research?']
  if (path.startsWith('/ideas')) return ['Which of my projects should I work on next?', 'What do the verdicts mean?', 'How do I start a new project?']
  if (path.startsWith('/help')) return ['How do I start a project?', 'What does the verdict mean?', 'What can Agent .0 do for me?']
  return ['How do I start a project?', 'What does the verdict mean?', 'What can Agent .0 do for me?']
}

/** On the start: help with what is in the box, or with starting when it is empty. */
function forComposer(statement = '') {
  if (!String(statement).trim()) return ['How do I describe my problem well?', 'Which intent should I pick?', 'What will PointZero make for me?']
  return ['/improve', '/improve title', '/do']
}

/** In a client project: questions about it, never offers to change it (Agent .0 cannot, there). */
const CLIENT = ['What is this page for?', 'What is still unknown in this project?', 'What should I ask the client next?']

const FILL = {
  define: ['What makes a good problem statement?'],
  analyse: ['What does each analysis stage do?'],
  decide: ['Why is this the verdict?'],
  build: ['What should I build first?'],
}

/**
 * @param {object} p
 * @param {'sprint'|'client'|'composer'|string|null} p.kind  what the open page is
 * @param {string|null} p.phase                         define | analyse | decide | build
 * @param {object|null} p.item                          the open project
 * @param {Array<{role:string,text?:string}>} p.messages the conversation
 * @param {boolean} [p.running]
 * @param {string} [p.path]                             the page's address, when no project is open
 * @param {string} [p.statement]                        the start box's text, on the start
 * @returns {{ send: string, label: string }[]}
 */
export function quickReplies({ kind = null, phase = null, item = null, messages = [], running = false, path = '', statement = '' } = {}) {
  const asked = new Set(messages.filter((m) => m?.role === 'user').map((m) => String(m.text ?? '').trim().toLowerCase()))
  const lastAnswer = [...messages].reverse().find((m) => m?.role === 'copilot' && m.text)
  // A question back (clarify.js) offers its own choices: they come first.
  const choices = Array.isArray(lastAnswer?.choices) ? lastAnswer.choices.filter((c) => typeof c === 'string' && c.trim()) : []
  const fromAnswer = lastAnswer ? [...choices, ...offerOf(lastAnswer.text), ...commandsIn(lastAnswer.text)] : []
  const inProject = (kind === 'sprint' || kind === 'client') && phase
  const page = kind === 'composer' ? forComposer(statement)
    : kind === 'client' && phase ? CLIENT
      : inProject ? [...forPhase(phase, item, { running }), ...(FILL[phase] ?? [])] : forPage(path)
  const out = []
  for (const send of [...fromAnswer, ...page]) {
    const c = chip(send)
    const k = [c.send.toLowerCase(), c.label.toLowerCase()]
    if (k.some((x) => asked.has(x)) || out.some((o) => o.send.toLowerCase() === k[0])) continue
    out.push(c)
    if (out.length === MAX) break
  }
  return out
}
