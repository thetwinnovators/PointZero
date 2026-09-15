// src/agent-watch/landscape/NewWork.jsx
//
// Giving FlowAgent something to do.
//
// ── What changed, and why ───────────────────────────────────────────────────
//
// The first version asked you to classify the work before you had said what it
// was: three "work shapes" at the top, then a box for the objective. That is
// the system's own vocabulary in the system's own order, and it asks the user
// to know what a "venture_opportunity_evaluation" is before they have typed
// anything.
//
// So the box comes first now. The shape is inferred from what you wrote,
// explained in a sentence, and changeable — the inference is a suggestion that
// shows its work, never a decision taken quietly on your behalf.
//
// ── The one thing worth teaching ────────────────────────────────────────────
//
// Flow Research builds its search query from the objective, and Venture Flow
// can only form a testable hypothesis when the evidence names a group and a
// difficulty. An objective naming *who* produces work that can finish; a vague
// one produces a chain that runs every step correctly and concludes nothing.
// That is not inferable from an empty text box, so the form says it as you
// type — as a hint, never a block.

import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Loader2, Plus, X } from 'lucide-react'
import { createOsTask, createOsGoal, getOsGoals, getOsTools } from '../../lib/daemon/osApi.js'
import { TOOL_GLYPH } from './layout.js'
import Modal from './Modal.jsx'

/**
 * The work shapes the planner actually knows.
 *
 * `type` must match a taskTypes entry in the daemon's PLAN_TEMPLATES, or the
 * task runs as one step with no plan. The step names below are those templates.
 */
const SHAPES = [
  {
    type: 'venture_opportunity_evaluation',
    label: 'Worth pursuing?',
    sentence: 'I\'ll research it, work out who has the problem, challenge that, then design a cheap test.',
    steps: ['Research', 'Hypothesis', 'Challenge', 'Test design'],
    tools: ['web_research', 'knowledge_base', 'context_graph'],
  },
  {
    type: 'research_question',
    label: 'Find out',
    sentence: 'I\'ll compare sources and propose what\'s worth remembering. Nothing is saved without your say-so.',
    steps: ['Research', 'Extract evidence'],
    tools: ['web_research', 'knowledge_base'],
  },
  {
    type: 'mailbox_lookup',
    label: 'Check my mail',
    sentence: 'I\'ll ask your permission, then search your mailbox and tell you what is there. Nothing is sent, and no message is opened.',
    steps: ['Ask permission', 'Search and report'],
    tools: ['mailbox'],
  },
  {
    type: 'lookup',
    label: 'Just do this',
    sentence: 'One step, handled by whichever agent can take it.',
    steps: ['Do it'],
    tools: [],
  },
]

const EXAMPLES = [
  { text: 'Find out why new providers stop before their first booking', shape: 'venture_opportunity_evaluation' },
  { text: 'What do scheduling platforms charge providers for payments in 2026', shape: 'research_question' },
  { text: 'Check whether any scheduled job has failed this week', shape: 'lookup' },
]

const GOAL_AREAS = [
  'product', 'income', 'venture', 'research', 'operations',
  'wealth', 'savings', 'financial_stability', 'trading', 'career', 'personal',
]

/** Which shape the wording suggests. A suggestion the user can override, and
 *  one that always explains itself — never a silent reclassification. */
export function suggestShape(text) {
  const s = String(text ?? '').toLowerCase()
  if (!s.trim()) return SHAPES[1]
  // ── Mail first, before any of the wording rules ──
  //
  // "how many emails did I receive from X" trips the `how many` rule below and
  // used to be routed to a venture evaluation, which sent a web-research agent
  // to look on the open internet for the contents of a private inbox. It ran
  // seven times and correctly found nothing each time. A question about the
  // user's own mail is answered from the mailbox or not at all, so the subject
  // decides before the phrasing gets a vote.
  if (/\b(email|emails|e-mail|inbox|mailbox)\b/.test(s) && !/\b(send|draft|reply|forward|compose)\b/.test(s)) {
    return SHAPES[2]
  }
  // An instruction, before the open-question rules get a vote. "Check whether
  // any scheduled job has failed this week" is one of this form's own examples,
  // offered as a one-step lookup — and it contains both "whether" and "fail",
  // so with this rule last the form suggested a four-step venture evaluation
  // for the example it had just described as a lookup.
  if (/^(check|list|show|find the|get the|is there)\b/.test(s.trim())) return SHAPES[3]
  if (/\b(worth|should we|opportunit|viable|build|launch|market for|business case|pursue)\b/.test(s)) return SHAPES[0]
  if (/\b(why|whether|how many|what causes|drop.?off|lose|churn|stop|fail)\b/.test(s)) return SHAPES[0]
  return SHAPES[1]
}

function titleFrom(objective) {
  const s = String(objective ?? '').replace(/\s+/g, ' ').trim()
  if (s.length <= 60) return s
  const cut = s.slice(0, 60)
  const i = cut.lastIndexOf(' ')
  return `${(i > 30 ? cut.slice(0, i) : cut).trim()}…`
}

/** Mirrors what Venture Flow's hypothesis builder looks for. Advice before the
 *  fact; the daemon's own version is the real decision. */
const NAMES_A_GROUP = /\b(teams?|businesses|business|startups?|founders?|developers?|engineers?|designers?|marketers?|customers?|users?|companies|company|vendors?|freelancers?|agencies|enterprises|consultants?|operators?|owners?|managers?|buyers?|clients?|merchants?|creators?|researchers?|students?|employers?|employees|providers?|people|shops?|salons?)\b/i

export default function NewWork({ onClose, onCreated }) {
  const [objective, setObjective] = useState('')
  const [override, setOverride] = useState(null)
  const [showShapes, setShowShapes] = useState(false)
  const [goals, setGoals] = useState([])
  const [tools, setTools] = useState([])
  const [goalId, setGoalId] = useState('')
  const [newGoal, setNewGoal] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    getOsGoals().then(setGoals).catch(() => {})
    getOsTools().then(setTools).catch(() => {})
  }, [])

  const trimmed = objective.trim()
  const shape = override ?? suggestShape(trimmed)
  const namesAGroup = NAMES_A_GROUP.test(trimmed)
  const ready = trimmed.length >= 12

  /** What the agents can actually reach right now, for the tools this shape
   *  uses. Read from the registry rather than listed here, so a tool that is
   *  down says so before you start rather than after. */
  const shapeTools = useMemo(
    () => shape.tools.map((id) => tools.find((t) => t.id === id)).filter(Boolean),
    [shape, tools],
  )

  const submit = async () => {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      let goalIds = goalId ? [goalId] : []
      if (newGoal?.title?.trim()) {
        const g = await createOsGoal({ title: newGoal.title.trim(), area: newGoal.area, priority: 'medium' })
        goalIds = [g.id]
      }
      const task = await createOsTask({
        title: titleFrom(trimmed), objective: trimmed, type: shape.type, goalIds,
      })
      onCreated?.(task)
      onClose()
    } catch (e) {
      setError(e?.message ?? String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal label="Give FlowAgent something to do" onClose={onClose}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <h2 className="text-[16px] font-semibold text-white/90">What should FlowAgent do?</h2>
        <button onClick={onClose} className="text-white/40 hover:text-white p-1" aria-label="Close">
          <X size={17} />
        </button>
      </div>

      {/* ── The one field that matters, first ── */}
      <textarea
        value={objective}
        onChange={(e) => setObjective(e.target.value)}
        rows={3}
        autoFocus
        placeholder="Find out why new providers stop before their first booking"
        className="w-full text-[13px] rounded-xl p-3 bg-transparent border text-white/88 placeholder:text-white/25 resize-y leading-relaxed"
        style={{ borderColor: trimmed ? 'rgba(45,212,191,0.4)' : 'var(--color-bg-glass-strong)' }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit() }}
      />

      {/* Examples are the fastest way to learn what good input looks like. */}
      {!trimmed && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex.text}
              onClick={() => { setObjective(ex.text); setOverride(null) }}
              className="text-[10.5px] px-2 py-1 rounded-full border text-white/50 hover:text-white/85 transition-colors text-left"
              style={{ borderColor: 'var(--color-bg-glass-strong)' }}
            >
              {ex.text.length > 46 ? `${ex.text.slice(0, 46)}…` : ex.text}
            </button>
          ))}
        </div>
      )}

      {/* The hint that catches the failure that actually happens: every step
          runs, and it ends with "the evidence never names a group". */}
      {ready && !namesAGroup && shape.type !== 'lookup' && (
        <p className="text-[11px] mt-2 leading-snug" style={{ color: '#fbbf24' }}>
          Try naming who this is about — providers, customers, small businesses. Without a group in the
          wording, this usually runs every step and still can't reach a claim worth testing.
        </p>
      )}

      {/* ── What will happen, in a sentence ── */}
      {ready && (
        <div className="mt-4 rounded-xl border p-3" style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.02)' }}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-[12px] text-white/80 leading-snug">{shape.sentence}</p>
            <button
              onClick={() => setShowShapes((v) => !v)}
              className="text-[10px] text-white/40 hover:text-white/80 inline-flex items-center gap-0.5 flex-shrink-0 mt-0.5"
              aria-expanded={showShapes}
            >
              change <ChevronDown size={11} style={{ transform: showShapes ? 'rotate(180deg)' : undefined }} />
            </button>
          </div>

          {/* The steps as a row, so "4 steps" is something you can see. */}
          <div className="flex flex-wrap items-center gap-1 mt-2.5">
            {shape.steps.map((s, i) => (
              <span key={s} className="inline-flex items-center gap-1">
                {i > 0 && <span className="text-white/20 text-[10px]">→</span>}
                <span className="text-[10px] px-1.5 py-0.5 rounded-md border text-white/65"
                  style={{ borderColor: 'var(--color-bg-glass-strong)' }}>{s}</span>
              </span>
            ))}
          </div>

          {/* Tools, with the state the registry actually reports. A tool that
              is down is worth knowing before you start, not after. */}
          {shapeTools.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5">
              <span className="text-[9.5px] text-white/35">Can use</span>
              {shapeTools.map((t) => {
                const ok = t.status === 'connected' || t.status === 'available'
                return (
                  <span key={t.id} className="text-[10px] inline-flex items-center gap-1"
                    style={{ color: ok ? 'rgba(255,255,255,0.6)' : '#fb923c' }}>
                    {TOOL_GLYPH[t.id] ?? '🔧'} {t.name}
                    {!ok && <span className="text-[9px]">({t.status.replace(/_/g, ' ')})</span>}
                  </span>
                )
              })}
            </div>
          )}

          {showShapes && (
            <div className="mt-3 pt-3 border-t space-y-1" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
              {SHAPES.map((s) => {
                const on = s.type === shape.type
                return (
                  <button
                    key={s.type}
                    onClick={() => { setOverride(s); setShowShapes(false) }}
                    className="w-full text-left px-2 py-1.5 rounded-lg transition-colors"
                    style={{ background: on ? 'rgba(45,212,191,0.1)' : 'transparent' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-medium" style={{ color: on ? '#2dd4bf' : 'rgba(255,255,255,0.8)' }}>
                        {s.label}
                      </span>
                      <span className="text-[9.5px] text-white/30">
                        {s.steps.length} step{s.steps.length > 1 ? 's' : ''}
                      </span>
                    </div>
                    <p className="text-[10px] text-white/45 mt-0.5 leading-snug">{s.sentence}</p>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Optional, and visibly optional ── */}
      {ready && (
        <details className="mt-3">
          <summary className="text-[11px] text-white/40 cursor-pointer hover:text-white/70 select-none">
            Part of a bigger goal? {goalId && !newGoal ? '· 1 selected' : ''}
          </summary>
          <div className="mt-2">
            {!newGoal ? (
              <div className="flex gap-1.5">
                <select
                  value={goalId}
                  onChange={(e) => setGoalId(e.target.value)}
                  className="flex-1 text-[12px] rounded-lg px-2 py-2 border text-white/85"
                  style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(6,9,18,0.95)' }}
                >
                  <option value="">Not part of a goal</option>
                  {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
                </select>
                <button onClick={() => { setNewGoal({ title: '', area: 'product' }); setGoalId('') }} className="landscape-btn">
                  <Plus size={12} /> New
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <input
                  value={newGoal.title}
                  onChange={(e) => setNewGoal({ ...newGoal, title: e.target.value })}
                  placeholder="Get more new providers to their first booking"
                  className="w-full text-[12px] rounded-lg px-2.5 py-2 bg-transparent border text-white/85 placeholder:text-white/25"
                  style={{ borderColor: 'var(--color-bg-glass-strong)' }}
                />
                <div className="flex gap-1.5">
                  <select
                    value={newGoal.area}
                    onChange={(e) => setNewGoal({ ...newGoal, area: e.target.value })}
                    className="flex-1 text-[12px] rounded-lg px-2 py-2 border text-white/85"
                    style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(6,9,18,0.95)' }}
                  >
                    {GOAL_AREAS.map((a) => <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>)}
                  </select>
                  <button onClick={() => setNewGoal(null)} className="landscape-btn">Cancel</button>
                </div>
              </div>
            )}
            <p className="text-[10px] text-white/30 mt-1.5 leading-snug">
              A goal gives the research its subject area, and shows on the agent's workspace as what it's working for.
            </p>
          </div>
        </details>
      )}

      {error && (
        <p className="text-[11px] mt-3 p-2 rounded border" style={{ color: '#fca5a5', borderColor: 'rgba(248,113,113,0.35)' }}>
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 mt-4">
        <button
          onClick={submit}
          disabled={busy || !ready}
          className="text-[12.5px] px-4 py-2 rounded-lg border font-medium disabled:opacity-35 inline-flex items-center gap-1.5"
          style={{ borderColor: 'rgba(45,212,191,0.5)', color: '#2dd4bf', background: 'rgba(45,212,191,0.1)' }}
        >
          {busy && <Loader2 size={13} className="animate-spin" />}
          Start
        </button>
        <button onClick={onClose} className="landscape-btn">Cancel</button>
        {ready && !busy && <span className="text-[10px] text-white/25">⌘↵</span>}
      </div>
    </Modal>
  )
}
