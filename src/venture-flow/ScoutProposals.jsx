// src/venture-flow/ScoutProposals.jsx
//
// Scouted ideas wait for approval instead of landing in the list.
//
// Scout writing straight into Venture Flow was FlowAgent putting its own work
// into the user's workspace unasked — the same thing the memory permission
// gate exists to prevent. A proposal shows what it wants to add and why, and
// nothing joins the Ideas grid until it is approved.

import { useState } from 'react'
import { Telescope, Check, Pencil, X, Clock, Quote } from 'lucide-react'

/** Scout joins problem / target user / wedge into one field. Split them back
 *  so the card can show the proposed solution as its own thing — approving a
 *  solution you had to dig out of a paragraph is not really approving it. */
export function splitProposal(problemStatement) {
  const text = String(problemStatement ?? '')
  const target = text.match(/^Target user:\s*(.+)$/m)?.[1]?.trim() ?? ''
  const wedge  = text.match(/^Wedge:\s*(.+)$/m)?.[1]?.trim() ?? ''
  const problem = text
    .replace(/^Target user:.*$/m, '')
    .replace(/^Wedge:.*$/m, '')
    .trim()
  return { problem, target, wedge }
}

export default function ScoutProposals({ proposals, busy, onApprove, onReject, onDefer }) {
  if (!proposals.length) return null
  return (
    <div className="space-y-3 mb-5">
      <div className="flex items-center gap-2">
        <Telescope size={13} className="text-indigo-300/80" aria-hidden="true" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-indigo-300/80">
          FlowAgent scouted {proposals.length} idea{proposals.length === 1 ? '' : 's'} — approve what you want kept
        </span>
      </div>
      <p className="text-[11.5px] text-white/40 leading-relaxed max-w-[680px]">
        These are not in your list yet. Nothing here has been scored, and rejecting one removes it
        entirely rather than leaving a draft behind.
      </p>
      {proposals.map((p) => (
        <ProposalCard key={p.id} item={p} busy={busy} onApprove={onApprove} onReject={onReject} onDefer={onDefer} />
      ))}
    </div>
  )
}

function ProposalCard({ item, busy, onApprove, onReject, onDefer }) {
  const parts = splitProposal(item.problemStatement)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(item.title ?? '')
  const [problem, setProblem] = useState(parts.problem)
  const [target, setTarget] = useState(parts.target)
  const [wedge, setWedge] = useState(parts.wedge)

  const edited = title !== item.title || problem !== parts.problem
    || target !== parts.target || wedge !== parts.wedge

  const rebuild = () => [
    problem.trim(),
    target.trim() ? `Target user: ${target.trim()}` : null,
    wedge.trim() ? `Wedge: ${wedge.trim()}` : null,
  ].filter(Boolean).join('\n\n')

  const Field = ({ label, value, onChange, rows }) => (
    <div>
      <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30 mb-1">{label}</div>
      {editing ? (
        rows ? (
          <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows}
                    className="w-full resize-y rounded-lg px-3 py-2 text-[12.5px] leading-relaxed text-white/80 outline-none"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.14)' }} />
        ) : (
          <input value={value} onChange={(e) => onChange(e.target.value)}
                 className="w-full rounded-lg px-3 py-2 text-[12.5px] text-white/80 outline-none"
                 style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.14)' }} />
        )
      ) : (
        <p className="text-[12.5px] text-white/65 leading-relaxed whitespace-pre-wrap">{value || '—'}</p>
      )}
    </div>
  )

  return (
    <div className="rounded-xl overflow-hidden"
         style={{ background: 'rgba(99,102,241,0.04)', border: '1px solid rgba(99,102,241,0.22)' }}>
      <div className="px-4 py-2.5 flex items-center gap-2"
           style={{ background: 'rgba(99,102,241,0.10)', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <Telescope size={12} className="text-indigo-300/90" aria-hidden="true" />
        <span className="text-[11px] font-semibold text-indigo-200/90">Add this to Venture Flow?</span>
        <span className="ml-auto text-[10px] text-white/30">drafted from your research</span>
      </div>

      <div className="px-4 py-3.5 space-y-3">
        {editing ? (
          <div>
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30 mb-1">Title</div>
            <input value={title} onChange={(e) => setTitle(e.target.value)}
                   className="w-full rounded-lg px-3 py-2 text-[14px] font-semibold text-white/90 outline-none"
                   style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.14)' }} />
          </div>
        ) : (
          <p className="text-[15px] font-semibold text-white/90 leading-snug">{title}</p>
        )}

        <Field label="Problem" value={problem} onChange={setProblem} rows={3} />
        <Field label="Who it affects" value={target} onChange={setTarget} />
        <Field label="Proposed solution" value={wedge} onChange={setWedge} rows={2} />

        {item.shortSummary && (
          <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30 mb-1">Why now</div>
            <p className="text-[11.5px] text-white/55 leading-relaxed">{item.shortSummary}</p>
          </div>
        )}

        {/* Scout cites the research it drew on; showing it is what makes this
            checkable rather than a plausible-sounding suggestion. */}
        {item.evidenceSummary && (
          <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <div className="flex items-center gap-1.5 mb-1">
              <Quote size={10} className="text-white/30" aria-hidden="true" />
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30">Drawn from</span>
            </div>
            <p className="text-[11px] text-white/45 leading-relaxed">
              {Array.isArray(item.evidenceSummary) ? item.evidenceSummary.join(' · ') : String(item.evidenceSummary)}
            </p>
          </div>
        )}
      </div>

      <div className="px-4 py-3 flex flex-wrap items-center gap-2" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        <button aria-label="Approve"
          onClick={() => onApprove(item, edited ? { title, problemStatement: rebuild() } : undefined)}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-40"
          style={{ background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.35)', color: '#6ee7b7' }}
        >
          <Check size={12} aria-hidden="true" /> {edited ? 'Save edited' : 'Add to Venture Flow'}
        </button>
        <button aria-label="Edit" onClick={() => setEditing((v) => !v)} disabled={busy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/70 hover:bg-white/[0.06] disabled:opacity-40"
                style={{ border: '1px solid rgba(255,255,255,0.14)' }}>
          <Pencil size={12} aria-hidden="true" /> {editing ? 'Done editing' : 'Edit'}
        </button>
        <button onClick={() => onDefer(item)} disabled={busy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/50 hover:bg-white/[0.06] disabled:opacity-40"
                style={{ border: '1px solid rgba(255,255,255,0.10)' }}>
          <Clock size={12} aria-hidden="true" /> Not now
        </button>
        <button onClick={() => onReject(item)} disabled={busy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/50 hover:bg-white/[0.06] disabled:opacity-40"
                style={{ border: '1px solid rgba(255,255,255,0.10)' }}>
          <X size={12} aria-hidden="true" /> Discard
        </button>
      </div>
    </div>
  )
}
