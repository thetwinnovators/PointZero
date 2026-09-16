// src/agent-watch/landscape/UseCasesTab.jsx
//
// What you can actually ask, with a button that asks it.
//
// ── Why a list of phrases is worth a tab ─────────────────────────────────────
//
// The board shows eleven agents and their capabilities in the system's own
// words — "task health", "mailbox_lookup". Those name the machinery, not the
// request, so knowing an agent exists still leaves you guessing what to type to
// reach it. Every line here was written against the agent's own routing rule in
// the daemon, which is the property that makes the list worth having: running
// one reaches the agent it is filed under. A suggestion that lands elsewhere
// would be worse than none, because it teaches you the board is wrong about
// itself.
//
// ── Your own lines sit beside them, and say they are yours ───────────────────
//
// Added flows are marked and can be removed; the built-in ones cannot. The
// difference matters when one does not route the way you expected — a built-in
// was checked against the daemon, yours was not, and the tab should not let
// those look identical.
//
// They live in this browser's storage, which is worth knowing before you rely
// on it: clearing site data loses them, and they do not follow you to another
// machine. Stated here rather than discovered later.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Play, Plus, Trash2, Loader2, AlertTriangle } from 'lucide-react'
import { AgentAvatar } from '../AgentBot.jsx'
import { WORKSPACES, useCasesFor } from './layout.js'
import { createOsTask } from '../../lib/daemon/osApi.js'

const STORE_KEY = 'flowagent.useCases.v1'

/** Per-viewer convenience, so a throw must not take the tab down with it. */
function readSaved() {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

function writeSaved(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)) } catch { /* private window */ }
}

/**
 * Which shape to run a phrase as, when nobody said.
 *
 * Only ever applied to flows YOU added — a built-in carries its own `type`,
 * decided against the agent it is filed under. Inferring it from wording broke
 * that on the first row: "Monitor whether anything has gone quiet" is a Flow
 * Watch line and `whether` sent it down the four-agent venture chain.
 *
 * `lookup` is the default rather than the fallback-of-last-resort, because a
 * lookup has no plan template and therefore lets `canHandle` choose the agent —
 * which is the closest thing to "give this to whoever it is for".
 */
function typeFor(text) {
  const s = String(text ?? '').toLowerCase()
  if (/\b(email|emails|e-mail|inbox|mailbox)\b/.test(s) && !/\b(send|draft|reply|forward)\b/.test(s)) {
    return 'mailbox_lookup'
  }
  if (/\b(worth|should we|opportunit|viable|launch|market for|pursue)\b/.test(s)) {
    return 'venture_opportunity_evaluation'
  }
  return 'lookup'
}

const titleFrom = (s) => (s.length <= 60 ? s : `${s.slice(0, 57).trim()}…`)

/** Keeps the authored order rather than sorting: the groups are written
 *  income-first on purpose, and alphabetising would bury it under "Agents". */
function groupByGoal(cases) {
  const out = []
  for (const c of cases) {
    const key = c.goal ?? null
    const last = out[out.length - 1]
    if (last && last[0] === key) last[1].push(c)
    else out.push([key, [c]])
  }
  return out
}

export default function UseCasesTab({ agents, onOpenTask }) {
  const [saved, setSaved] = useState(readSaved)
  const [draft, setDraft] = useState({ text: '', agentId: '' })
  const [running, setRunning] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => { writeSaved(saved) }, [saved])

  const live = useMemo(
    () => new Map((agents ?? []).map((a) => [a.id, a])),
    [agents],
  )

  const run = useCallback(async (text, type) => {
    setRunning(text)
    setError(null)
    try {
      const task = await createOsTask({
        title: titleFrom(text), objective: text, type: type ?? typeFor(text), goalIds: [],
      })
      onOpenTask?.(task.id)
    } catch (e) {
      setError(e?.message ?? String(e))
    } finally {
      setRunning(null)
    }
  }, [onOpenTask])

  const addFlow = () => {
    const text = draft.text.trim()
    if (text.length < 12) return
    setSaved((s) => [{ id: `uc_${Date.now()}`, text, agentId: draft.agentId || null }, ...s])
    setDraft({ text: '', agentId: '' })
  }

  const Row = ({ text, type, agentId, mine, onRemove }) => (
    <div
      className="flex items-start gap-2.5 py-2 border-b last:border-0"
      style={{ borderColor: 'var(--color-bg-glass-strong)' }}
    >
      <AgentAvatar actorId={agentId} agents={agents} size={30} />
      <div className="min-w-0 flex-1">
        <div className="text-[11.5px] text-white/80 leading-snug">{text}</div>
        <div className="text-[9.5px] text-white/30 mt-0.5">
          {mine
            ? `yours · runs as ${typeFor(text).replace(/_/g, ' ')}, and the daemon picks the agent`
            : `runs as ${(type ?? typeFor(text)).replace(/_/g, ' ')}`}
        </div>
      </div>
      <button
        onClick={() => run(text, type)}
        disabled={running === text}
        className="landscape-btn flex-shrink-0"
        title={`Start this as a new task`}
      >
        {running === text ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />} Run
      </button>
      {onRemove && (
        <button onClick={onRemove} className="text-white/30 hover:text-white/70 p-1 flex-shrink-0" aria-label="Remove">
          <Trash2 size={12} />
        </button>
      )}
    </div>
  )

  return (
    <div>
      {error && (
        <p className="text-[11.5px] mb-3 flex items-center gap-1.5" style={{ color: '#fca5a5' }}>
          <AlertTriangle size={12} /> {error}
        </p>
      )}

      {/* ── Add your own ── */}
      <div
        className="rounded border p-2.5 mb-4"
        style={{ borderColor: 'var(--color-bg-glass-strong)' }}
      >
        <div className="flex gap-1.5">
          <input
            value={draft.text}
            onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
            onKeyDown={(e) => { if (e.key === 'Enter') addFlow() }}
            placeholder="Add a flow you run often…"
            className="flex-1 bg-transparent border rounded px-2 py-1 text-[11.5px] text-white/85 outline-none"
            style={{ borderColor: 'var(--color-bg-glass-strong)' }}
          />
          <select
            value={draft.agentId}
            onChange={(e) => setDraft((d) => ({ ...d, agentId: e.target.value }))}
            className="bg-transparent border rounded px-1.5 text-[10.5px] text-white/70 outline-none"
            style={{ borderColor: 'var(--color-bg-glass-strong)' }}
          >
            <option value="" style={{ background: '#0b0f18' }}>any agent</option>
            {WORKSPACES.map((w) => (
              <option key={w.id} value={w.id} style={{ background: '#0b0f18' }}>{w.workspace}</option>
            ))}
          </select>
          <button onClick={addFlow} disabled={draft.text.trim().length < 12} className="landscape-btn">
            <Plus size={11} /> Add
          </button>
        </div>
        <p className="text-[9px] text-white/30 mt-1.5">
          Saved in this browser only — clearing site data loses them, and they do not follow you to
          another machine. The agent you pick here labels the row; the daemon still decides who takes
          the work.
        </p>
      </div>

      {saved.length > 0 && (
        <section className="mb-4">
          <h3 className="text-[10px] uppercase tracking-wide text-white/35 mb-1">Yours · {saved.length}</h3>
          {saved.map((f) => (
            <Row
              key={f.id}
              text={f.text}
              agentId={f.agentId}
              mine
              onRemove={() => setSaved((s) => s.filter((x) => x.id !== f.id))}
            />
          ))}
        </section>
      )}

      {/* ── Built in, one block per agent ── */}
      {WORKSPACES.map((w) => {
        const cases = useCasesFor(w.id)
        const agent = live.get(w.id)
        if (!agent) return null
        const blueprint = !agent.hasImplementation || agent.maturity === 'planned'

        return (
          <section key={w.id} className="mb-4">
            <div className="flex items-center gap-2 mb-1">
              <AgentAvatar actorId={w.id} agents={agents} size={24} />
              <h3 className="text-[11px] text-white/70">{agent.name}</h3>
              <span className="text-[9px] text-white/30">{w.workspace}</span>
            </div>

            {/* An agent with nothing behind it must not offer a phrase that
                reaches nothing. Same rule as the dormant portrait: absence is
                drawn as absence. */}
            {blueprint ? (
              <p className="text-[10px] text-white/35 pl-8">
                Declared in the architecture and not built, so there is nothing to run here yet.
              </p>
            ) : cases.length === 0 ? (
              <p className="text-[10px] text-white/35 pl-8">
                {w.id === 'flow-orchestrator'
                  ? 'You do not ask the Orchestrator directly — it decides which agent takes what you ask.'
                  : 'No prewritten flows for this agent yet.'}
              </p>
            ) : (
              // Grouped by goal where an agent serves several. Flow Research
              // covers income, the product, trading research, knowledge and the
              // agents themselves; fifteen rows in one column read as a single
              // undifferentiated job, which is the reading this whole change
              // exists to correct.
              groupByGoal(cases).map(([goal, rows]) => (
                <div key={goal ?? '_'} className="mb-1.5">
                  {goal && (
                    <div className="text-[9px] uppercase tracking-wide text-white/25 pl-8 mt-1.5">{goal}</div>
                  )}
                  {rows.map((c) => <Row key={c.text} text={c.text} type={c.type} agentId={w.id} />)}
                </div>
              ))
            )}
          </section>
        )
      })}
    </div>
  )
}
