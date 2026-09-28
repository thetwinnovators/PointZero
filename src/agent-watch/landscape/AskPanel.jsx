// src/agent-watch/landscape/AskPanel.jsx
//
// Asking FlowAgent what it is doing and what it has found.
//
// ── Why the answers are not generated ───────────────────────────────────────
//
// Every answer comes assembled from stored records, with the records it rests
// on listed underneath. No model narrates the runtime here. "What have you
// learned?" has a real answer, and a model given a pile of context will produce
// a fluent one whether or not the records support it — which is precisely the
// failure the rest of this system is built to avoid.
//
// The visible consequence is that an answer can be short and unsatisfying:
// "Nothing has been learned yet." That is the honest state, and it is more
// useful than a paragraph implying otherwise.
//
// ── Asking never starts anything ────────────────────────────────────────────
//
// The endpoint behind this is read-only. A question cannot create a task, and
// the panel says so, because a chat that quietly spawns agent work erases the
// line the permission model depends on. Starting work is a separate, deliberate
// act — the New work button.

import { useEffect, useRef, useState } from 'react'
import { CornerDownLeft, Loader2, MessageSquare, X } from 'lucide-react'
import { askOs } from '../../lib/daemon/osApi.js'
import Modal from './Modal.jsx'

const STARTERS = [
  'What are you working on now?',
  'What have you learned?',
  'What is blocked, and why?',
  'What needs my approval?',
  'Which agents are running, and what can they reach?',
]

const KIND_TONE = {
  task: '#38bdf8', lesson: '#34d399', outcome: '#34d399', approval: '#fbbf24',
  agent: '#a78bfa', goal: '#2dd4bf', evidence: '#7dd3fc', event: '#94a3b8', run: '#94a3b8',
}

export default function AskPanel({ onClose, onOpenTask }) {
  const [turns, setTurns] = useState([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef(null)

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [turns, busy])

  const ask = async (q) => {
    const text = String(q ?? question).trim()
    if (!text || busy) return
    setQuestion('')
    setBusy(true)
    setTurns((t) => [...t, { role: 'you', text }])
    try {
      const a = await askOs(text)
      setTurns((t) => [...t, { role: 'flowagent', ...a }])
    } catch (e) {
      setTurns((t) => [...t, {
        role: 'flowagent',
        // A failure to reach the daemon is not an answer about the runtime, and
        // must not be shown as one.
        answer: `I could not reach the runtime — ${e?.message ?? e}. That says nothing about what the agents are doing.`,
        sources: [], suggestions: [], error: true,
      }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal label="Ask FlowAgent" onClose={onClose}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-white/90">Ask FlowAgent</h2>
          <p className="text-[11px] text-white/40 mt-0.5">
            Answers come from stored records, not from a model. Asking never starts work.
          </p>
        </div>
        <button onClick={onClose} className="text-white/40 hover:text-white p-1" aria-label="Close">
          <X size={17} />
        </button>
      </div>

      <div className="space-y-3 mb-3">
        {turns.length === 0 && (
          <div className="py-4">
            <p className="text-[11.5px] text-white/35 mb-2.5 inline-flex items-center gap-1.5">
              <MessageSquare size={13} /> Try one of these
            </p>
            <div className="space-y-1.5">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  onClick={() => ask(s)}
                  className="w-full text-left text-[11.5px] px-2.5 py-2 rounded-lg border text-white/60 hover:text-white/90 hover:bg-white/[0.03] transition-colors"
                  style={{ borderColor: 'var(--color-bg-glass-strong)' }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) => t.role === 'you' ? (
          <div key={i} className="text-[12px] text-white/85 px-2.5 py-1.5 rounded-lg ml-6"
            style={{ background: 'rgba(45,212,191,0.09)', border: '1px solid rgba(45,212,191,0.22)' }}>
            {t.text}
          </div>
        ) : (
          <div key={i} className="text-[12px] leading-relaxed">
            <p className="whitespace-pre-wrap" style={{ color: t.error ? '#fca5a5' : 'rgba(255,255,255,0.82)' }}>
              {t.answer}
            </p>

            {/* What the answer rests on. An answer with no sources is either a
                real "nothing recorded" or a bug, and this is how you tell. */}
            {t.sources?.length > 0 && (
              <details className="mt-1.5">
                <summary className="text-[10px] text-white/30 cursor-pointer hover:text-white/60 select-none">
                  {t.sources.length} record{t.sources.length > 1 ? 's' : ''} behind this
                </summary>
                <div className="mt-1 space-y-0.5 pl-2 border-l" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
                  {t.sources.slice(0, 12).map((s) => (
                    <button
                      key={`${s.kind}-${s.id}`}
                      onClick={() => s.kind === 'task' && onOpenTask?.(s.id)}
                      disabled={s.kind !== 'task'}
                      className="block w-full text-left text-[10px] text-white/45 hover:text-white/75 disabled:hover:text-white/45 disabled:cursor-default py-0.5"
                    >
                      <span style={{ color: KIND_TONE[s.kind] ?? '#94a3b8' }}>{s.kind}</span>
                      {' · '}{s.label}
                    </button>
                  ))}
                </div>
              </details>
            )}

            {t.suggestions?.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {t.suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => ask(s)}
                    className="text-[10px] px-2 py-1 rounded-full border text-white/45 hover:text-white/85 transition-colors"
                    style={{ borderColor: 'var(--color-bg-glass-strong)' }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {busy && (
          <p className="text-[11.5px] text-white/35 inline-flex items-center gap-1.5">
            <Loader2 size={12} className="animate-spin" /> Reading the records…
          </p>
        )}
        <div ref={endRef} />
      </div>

      <div className="sticky bottom-0 pt-2" style={{ background: 'rgba(7,10,18,0.97)' }}>
        <div className="flex gap-1.5">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') ask() }}
            placeholder="Ask about tasks, blockers, lessons…"
            autoFocus
            className="flex-1 text-[12px] rounded-lg px-2.5 py-2 bg-transparent border text-white/85 placeholder:text-white/25"
            style={{ borderColor: 'var(--color-bg-glass-strong)' }}
          />
          <button aria-label="Ask" onClick={() => ask()} disabled={busy || !question.trim()} className="landscape-btn">
            <CornerDownLeft size={12} />
          </button>
        </div>
      </div>
    </Modal>
  )
}
