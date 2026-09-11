// daemon/src/core/ask.ts
//
// Answering questions about what FlowAgent is doing and what it has learned.
//
// ── Why the answers are assembled, not generated ────────────────────────────
//
// Every answer here is built from stored records and cites them. No model is
// asked to narrate the runtime, for one specific reason: the question "what
// have you learned?" has a real answer, and a model handed a pile of context
// will produce a plausible one whether or not the records support it. A
// dashboard that overstates is annoying; an assistant that invents a lesson it
// never learned corrupts the thing it is reporting on.
//
// So the retrieval is the answer. Where nothing is stored, that is what it
// says — "no lessons recorded yet" — and never a summary of what the system
// might have learned.
//
// ── When it cannot answer ───────────────────────────────────────────────────
//
// An unmatched question returns the list of things it *can* answer, rather
// than a guess. A wrong answer delivered confidently is worse than no answer,
// and the user cannot tell them apart from the outside.

import type { FlowOs } from './bootstrap.js'
import { isLearningEvent, type AgentTask } from './contracts/index.js'

export interface AskSource {
  kind: 'task' | 'lesson' | 'outcome' | 'event' | 'agent' | 'goal' | 'approval' | 'evidence' | 'run'
  id: string
  label: string
}

export interface AskAnswer {
  /** What was understood. Shown back so a mis-read question is visible. */
  intent: string
  /** The answer, in plain sentences. Assembled from the records below. */
  answer: string
  /** Every record the answer rests on. An answer with no sources is either a
   *  genuine "nothing recorded" or a bug, and the caller can tell which. */
  sources: AskSource[]
  /** Follow-up questions that are actually answerable right now. */
  suggestions: string[]
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const ago = (iso: string | undefined, now: Date) => {
  if (!iso) return 'at an unknown time'
  const ms = now.getTime() - Date.parse(iso)
  if (!Number.isFinite(ms)) return 'at an unknown time'
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24)
  return d > 0 ? `${d}d ago` : h > 0 ? `${h}h ago` : m > 0 ? `${m}m ago` : 'just now'
}

/**
 * Question shapes this can answer.
 *
 * Matched by keyword rather than by a model. The set is small and the phrasing
 * varied enough that a classifier would add a way to be confidently wrong
 * without adding a question it could newly answer.
 */
const INTENTS: Array<{ id: string; test: RegExp }> = [
  // Each entry is a STEM with an explicit `\w*`, and no trailing `\b`.
  //
  // The first version wrapped stems as `\b(approv|tool|goal)\b`, and the
  // closing `\b` requires the stem to end at a word boundary — so "approval",
  // "tools", "agents" and "goals" matched nothing. Four of the six questions
  // this file advertises as answerable fell through to "I cannot answer that",
  // including one shown as a button. The tests below now assert that every
  // advertised question resolves, which is the only check that would have
  // caught it.
  { id: 'working_on',   test: /\b(working on|doing (now|right now)|in progress|current (task|work)|what.*(busy|up to))/i },
  { id: 'learned',      test: /\b(learn\w*|lesson\w*|insight\w*|discover\w*|takeaway\w*)/i },
  { id: 'blocked',      test: /\b(block\w*|stuck|waiting|held up|can'?t (finish|proceed)|why.*not)/i },
  { id: 'approvals',    test: /\b(approv\w*|need (me|you|my)|decision\w*|sign off|permission\w*)/i },
  { id: 'agents',       test: /\b(agent\w*|who is|which agent|team\w*|roster)/i },
  { id: 'outcomes',     test: /\b(outcome\w*|result\w*|finish\w*|complet\w*|what (came|happened) of)/i },
  { id: 'goals',        test: /\b(goal\w*|objective\w*|aiming|target\w*|priorit\w*)/i },
  { id: 'trading',      test: /\b(trade\w*|trading|strateg\w*|market\w*|position\w*|autopilot)/i },
  { id: 'poschi',       test: /\b(poschi|drop.?off\w*|funnel\w*|provider\w*|booking\w*|no.?show\w*|churn|retention)/i },
  { id: 'tools',        test: /\b(tool\w*|connect\w*|integration\w*|data source\w*)/i },
]

function classify(question: string): string {
  for (const i of INTENTS) if (i.test.test(question)) return i.id
  return 'unknown'
}

const ANSWERABLE = [
  'What are you working on now?',
  'What have you learned?',
  'What is blocked, and why?',
  'What needs my approval?',
  'What has actually finished?',
  'Which agents are running, and what can they reach?',
]

export function answerQuestion(os: FlowOs, question: string, now: Date = new Date()): AskAnswer {
  const { store, agents, tools } = os
  const intent = classify(question)
  const sources: AskSource[] = []
  const taskLabel = (t: AgentTask) => `${t.title} — ${t.status.replace(/_/g, ' ')}`

  switch (intent) {
    case 'working_on': {
      const live = store.listTasks({ status: ['running', 'planning', 'queued'], limit: 50 })
      const busy = agents.snapshotAll().filter((a) => a.status === 'working')
      for (const t of live) sources.push({ kind: 'task', id: t.id, label: taskLabel(t) })

      if (live.length === 0) {
        const blocked = store.listTasks({ status: ['blocked', 'waiting_for_approval'], limit: 50 })
        return {
          intent,
          answer: blocked.length
            ? `Nothing is running. ${plural(blocked.length, 'task')} ${blocked.length === 1 ? 'is' : 'are'} stopped — `
              + `ask what is blocked to see why.`
            : 'Nothing is running and nothing is queued. The agents are idle.',
          sources,
          suggestions: blocked.length ? ['What is blocked, and why?'] : ['What have you learned?'],
        }
      }

      const lines = live.slice(0, 8).map((t) => {
        const who = t.assignedAgentId ? agents.get(t.assignedAgentId)?.definition.name ?? t.assignedAgentId : 'unassigned'
        const plan = t.planId ? store.getPlan(t.planId) : null
        const done = plan?.steps.filter((s) => s.status === 'completed').length ?? 0
        const total = plan?.steps.length ?? 0
        return `· ${t.title} — ${who}${total ? `, step ${Math.min(done + 1, total)} of ${total}` : ''}`
          + `${t.status === 'queued' ? ' (queued, not started)' : ''}`
      })

      return {
        intent,
        answer: `${plural(live.length, 'task')} open${busy.length ? `, ${plural(busy.length, 'agent')} actively running` : ', none actively running right now'}:\n${lines.join('\n')}`,
        sources,
        suggestions: ['What is blocked, and why?', 'What has actually finished?'],
      }
    }

    case 'learned': {
      const all = store.listLessons(50)
      // A retired lesson is not something the system has learned. Reporting
      // them together is the exact failure the supersession work exists to
      // prevent: three of these were drawn from a navigation menu and a
      // vendor's feature list, and were retired for it.
      const lessons = all.filter((l) => l.status !== 'superseded' && l.status !== 'rejected')
      const retired = all.length - lessons.length
      const candidates = store.listMemoryCandidates({ limit: 30 })
      const pending = candidates.filter((c) => c.lifecycle === 'candidate')
      for (const l of lessons) sources.push({ kind: 'lesson', id: l.id, label: l.statement })

      if (lessons.length === 0) {
        return {
          intent,
          // The distinction that matters: nothing learned, versus things
          // proposed and waiting on you. They are very different states.
          answer: pending.length
            ? `No lessons have been recorded yet. ${plural(pending.length, 'thing')} ${pending.length === 1 ? 'is' : 'are'} `
              + 'waiting for your approval to be remembered — a lesson is only written when a task finishes and its outcome is recorded, '
              + 'and nothing has got that far.'
            : 'Nothing has been learned yet. A lesson is written when a task completes and its outcome is recorded; '
              + 'no task has reached that point.',
          sources,
          suggestions: ['What is blocked, and why?', 'What needs my approval?'],
        }
      }

      // How many outcomes back a lesson is kept separate from its confidence,
      // because "confident from one result" and "confident from twelve" are
      // different claims. Saying both is the whole point of reporting it.
      const lines = lessons.slice(0, 8).map((l) =>
        `· ${l.statement}
    (from ${plural(l.supportingOutcomeCount, 'outcome')}`
        + `${l.supportingOutcomeCount < 2 ? ' — one result, so this is an anecdote rather than a rule' : ''})`)
      return {
        intent,
        answer: `${plural(lessons.length, 'lesson')} recorded:\n${lines.join('\n')}`
          + (pending.length ? `\n\n${plural(pending.length, 'further item')} waiting for your approval to be remembered.` : '')
          // Said out loud rather than quietly omitted. A lesson the system drew
          // and then withdrew is part of its history, and dropping the count
          // silently would make the shelf look tidier than it is.
          + (retired ? `\n\n${plural(retired, 'earlier lesson')} retired as drawn from invalidated work.` : ''),
        sources,
        suggestions: ['What has actually finished?', 'What needs my approval?'],
      }
    }

    case 'blocked': {
      const blocked = store.listTasks({ status: ['blocked'], limit: 50 })
      const failed = store.listTasks({ status: ['failed'], limit: 20 })
      for (const t of [...blocked, ...failed]) sources.push({ kind: 'task', id: t.id, label: taskLabel(t) })

      if (blocked.length === 0 && failed.length === 0) {
        return { intent, answer: 'Nothing is blocked and nothing has failed.', sources, suggestions: ANSWERABLE.slice(0, 2) }
      }

      // Grouped by reason: four tasks stopped by one broken tool is one
      // problem, and listing it four times hides that.
      const byReason = new Map<string, AgentTask[]>()
      for (const t of blocked) {
        const key = (t.statusMessage ?? 'no reason recorded').slice(0, 160)
        byReason.set(key, [...(byReason.get(key) ?? []), t])
      }
      const lines = [...byReason.entries()].map(([reason, ts]) =>
        `· ${reason}\n    (${plural(ts.length, 'task')}: ${ts.slice(0, 3).map((t) => t.title).join(', ')}${ts.length > 3 ? '…' : ''})`)

      return {
        intent,
        answer: `${plural(blocked.length, 'task')} blocked${failed.length ? `, ${plural(failed.length, 'failed')}` : ''}. `
          + `${byReason.size === 1 ? 'All for the same reason' : `${byReason.size} distinct reasons`}:\n${lines.join('\n')}`,
        sources,
        suggestions: ['What needs my approval?', 'Which agents are running, and what can they reach?'],
      }
    }

    case 'approvals': {
      const pending = store.listApprovals({ status: 'pending', limit: 50 })
      for (const a of pending) sources.push({ kind: 'approval', id: a.id, label: a.title })
      if (pending.length === 0) {
        return { intent, answer: 'Nothing is waiting on you.', sources, suggestions: ANSWERABLE.slice(0, 2) }
      }
      const lines = pending.slice(0, 8).map((a) =>
        `· ${a.title} — asked by ${a.requestedByAgentId}, ${a.riskLevel} risk\n    Why: ${a.reasonRequired}`)
      return {
        intent,
        answer: `${plural(pending.length, 'thing')} waiting for you:\n${lines.join('\n')}`,
        sources,
        suggestions: ['What is blocked, and why?'],
      }
    }

    case 'outcomes': {
      const outcomes = store.listOutcomes(20)
      const completed = store.listTasks({ status: ['completed'], limit: 20 })
      for (const o of outcomes) sources.push({ kind: 'outcome', id: o.id, label: o.summary ?? o.id })
      for (const t of completed) sources.push({ kind: 'task', id: t.id, label: taskLabel(t) })

      if (outcomes.length === 0 && completed.length === 0) {
        return {
          intent,
          answer: 'No task has completed yet, so there are no outcomes to report.',
          sources,
          suggestions: ['What is blocked, and why?'],
        }
      }
      const lines = outcomes.slice(0, 6).map((o) => `· ${o.summary} — ${o.verdict.replace(/_/g, ' ')}`)
      return {
        intent,
        answer: `${plural(completed.length, 'task')} completed`
          + (outcomes.length ? `, ${plural(outcomes.length, 'outcome')} recorded:\n${lines.join('\n')}` : ', but no outcome was recorded for any of them.'),
        sources,
        suggestions: ['What have you learned?'],
      }
    }

    case 'agents': {
      const all = agents.snapshotAll()
      for (const a of all) sources.push({ kind: 'agent', id: a.id, label: `${a.name} — ${a.status}` })
      const built = all.filter((a) => a.hasImplementation && a.maturity !== 'planned')
      const lines = built.map((a) => {
        const t = tools.accessFor(a.id).filter((x) => x.access === 'connected' || x.access === 'available')
        return `· ${a.name} (${a.maturity}) — ${a.status.replace(/_/g, ' ')}`
          + `; can write: ${a.writableScopes.join(', ') || 'nothing'}`
          + `; tools: ${t.map((x) => x.label).join(', ') || 'none'}`
      })
      const planned = all.filter((a) => !a.hasImplementation || a.maturity === 'planned')
      return {
        intent,
        answer: `${plural(built.length, 'agent')} built and running:\n${lines.join('\n')}`
          + (planned.length ? `\n\n${plural(planned.length, 'agent')} declared but not built: ${planned.map((a) => a.name).join(', ')}.` : ''),
        sources,
        suggestions: ['What are you working on now?'],
      }
    }

    case 'goals': {
      const goals = store.listGoals({ status: 'active' })
      for (const g of goals) sources.push({ kind: 'goal', id: g.id, label: g.title })
      if (goals.length === 0) {
        return {
          intent,
          answer: 'No active goal. Work without a goal still runs, but the research has no domain to anchor to, '
            + 'which is usually why it comes back generic.',
          sources,
          suggestions: ['What are you working on now?'],
        }
      }
      const lines = goals.map((g) => {
        const tasks = store.listTasks({ limit: 200 }).filter((t) => t.goalIds.includes(g.id))
        return `· ${g.title} (${g.area}, ${g.priority}) — ${plural(tasks.length, 'task')} against it`
      })
      return { intent, answer: `${plural(goals.length, 'active goal')}:\n${lines.join('\n')}`, sources, suggestions: ['What are you working on now?'] }
    }

    case 'trading': {
      const trade = agents.snapshotAll().find((a) => a.id === 'flow-trade')
      if (trade) sources.push({ kind: 'agent', id: trade.id, label: `${trade.name} — ${trade.status}` })
      // Honest about the boundary: the OS agent reports on Flow Trade, it does
      // not run it, and the strategy ladder lives in its own subsystem.
      return {
        intent,
        answer: 'Flow Trade runs as its own subsystem, and this view does not read its scorecard — so I cannot tell you '
          + 'from here which strategies have been validated or promoted. '
          + `The agent that reports on it is ${trade ? `${trade.name}, currently ${trade.status.replace(/_/g, ' ')}` : 'not registered'}. `
          + 'The Flow Trade page has the live ladder, positions and per-lane scorecard.',
        sources,
        suggestions: ['Which agents are running, and what can they reach?'],
      }
    }

    case 'poschi': {
      const connected = tools.accessFor('flow-research').some((t) => t.toolId === 'poschi')
      return {
        intent,
        answer: connected
          ? 'The Poschi connection is registered, but no task has read from it yet, so there is nothing to report on drop-off or providers.'
          : 'Poschi is not connected yet, so I have no booking, provider or funnel data to answer this from. '
            + 'Anything I said about drop-off points would be invented. The read-only Poschi tool is built but not yet '
            + 'registered or pointed at your backend.',
        sources,
        suggestions: ['What are you working on now?', 'Which agents are running, and what can they reach?'],
      }
    }

    case 'tools': {
      const all = tools.list()
      for (const t of all) sources.push({ kind: 'agent', id: t.id, label: `${t.name} — ${t.status}` })
      const lines = all.map((t) => `· ${t.name} — ${t.status.replace(/_/g, ' ')}`
        + (t.lastError ? `\n    ${t.lastError}` : ''))
      return {
        intent,
        answer: `${plural(all.length, 'tool')} registered:\n${lines.join('\n')}\n\n`
          + '"connected" is only granted by a health check that actually ran — a tool cannot declare itself working.',
        sources,
        suggestions: ['What is blocked, and why?'],
      }
    }

    default: {
      const recent = store.listEvents({ limit: 5 })
      for (const e of recent) sources.push({ kind: 'event', id: e.id, label: e.title })
      return {
        intent: 'unknown',
        answer: 'I cannot answer that from what is stored. Rather than guess, here is what I can answer:\n'
          + ANSWERABLE.map((q) => `· ${q}`).join('\n'),
        sources: [],
        suggestions: ANSWERABLE,
      }
    }
  }
}

export { ANSWERABLE, classify }
