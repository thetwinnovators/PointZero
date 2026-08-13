// src/learning-graph/GraphPendingCards.jsx
//
// The graph's half of the approval queue.
//
// The permission model creates these: anything outside an enabled autosave
// category is written with status `pending_review` rather than being absorbed
// silently. That worked — but nothing ever listed them, so the count on the
// Knowledge Base said "35 items waiting for your decision" and the link led to
// the memory inbox, which was empty. A queue nobody can open is the same as no
// queue at all.

import { useCallback, useEffect, useState } from 'react'
import { Check, X, Quote, Network } from 'lucide-react'
import { learningGraphApi } from './api.js'
import { showToast } from '../notifications/toastStore.js'
import Pagination from '../components/ui/Pagination.jsx'
import { usePaged } from '../hooks/usePaged.js'

/** Cards are tall and each one asks for a decision. A short page keeps the
 *  queue a task you can finish rather than a wall you scroll past. */
const PAGE_SIZE = 5

const TYPE_LABEL = {
  venture_opportunity: 'Venture opportunity',
  research_finding: 'Research finding',
  market_pattern: 'Market pattern',
  user_preference: 'Preference',
  pain_point: 'Pain point',
}
const label = (t) => TYPE_LABEL[t] ?? String(t ?? '').replace(/_/g, ' ')

/** Names what was filtered out and how close it came. "Nothing cleared 85, the
 *  best was 76" tells you the bar is working and the pipeline is short; a bare
 *  empty queue tells you nothing. */
function HeldNote({ held, inline = false }) {
  return (
    <div className={inline ? 'rounded-lg px-3 py-2' : 'rounded-lg px-3 py-2.5'}
         style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}>
      <p className="text-[11.5px] text-white/50 leading-relaxed">
        <span className="text-white/70">{held.count} idea{held.count === 1 ? '' : 's'} held below your {held.bar} bar.</span>{' '}
        {held.bestScore > 0 && <>The best scored {held.bestScore}. </>}
        They stay in Venture Flow — FlowAgent will not ask you to approve an idea its own scoring rejected.
      </p>
    </div>
  )
}

export default function GraphPendingCards({ onCountChange }) {
  const [state, setState] = useState('loading')
  const [nodes, setNodes] = useState([])
  const [held, setHeld] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const paged = usePaged(nodes, PAGE_SIZE)

  const load = useCallback(async () => {
    try {
      const d = await learningGraphApi.getPending()
      setNodes(d.nodes ?? [])
      setHeld(d.heldBelowBar ?? null)
      setState('ok')
      onCountChange?.(d.total ?? (d.nodes ?? []).length)
    } catch (e) {
      // 404 means this daemon predates the endpoint — that is "feature absent",
      // not "nothing pending", and the two must not read the same.
      if (e?.status === 404) { setState('absent') }
      else { setError(e?.message ?? String(e)); setState('error') }
    }
  }, [onCountChange])

  useEffect(() => { load() }, [load])

  const act = async (fn, msg) => {
    setBusy(true)
    try { await fn(); showToast({ severity: 'success', title: msg, durationMs: 3000 }); await load() }
    catch (e) { showToast({ severity: 'warning', title: 'Action failed', body: e?.message ?? String(e) }) }
    finally { setBusy(false) }
  }

  if (state === 'loading') return <p className="text-[12px] text-white/30 py-4 text-center">Loading what the graph is holding…</p>
  if (state === 'absent') return null
  if (state === 'error') {
    return (
      <p className="text-[11.5px] text-amber-200/70 py-2">
        Could not read the graph review queue{error ? ` — ${error}` : ''}. Items may be waiting that are not shown here.
      </p>
    )
  }
  // Nothing to decide, but something is being withheld — say so. A queue that
  // silently shrinks looks broken, and "no ideas cleared the bar" is a real
  // finding about the pipeline, not an empty state.
  if (!nodes.length) return held?.count > 0 ? <HeldNote held={held} /> : null

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 pt-1">
        <Network size={12} className="text-sky-300/70" aria-hidden="true" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-sky-300/70">
          From the learning graph ({nodes.length})
        </span>
      </div>
      {held?.count > 0 && <HeldNote held={held} inline />}
      {paged.needsPaging && (
        <p className="text-[11px] text-white/30">
          Showing {paged.slice.length} of {paged.total} — decide these, then the next page.
        </p>
      )}
      <p className="text-[11.5px] text-white/40 leading-relaxed max-w-[680px]">
        FlowAgent recorded these but no autosave category covers them, so they are held here.
        Approving one lets it inform answers; dismissing removes it from the graph.
      </p>

      {paged.slice.map((n) => (
        <div key={n.id} className="rounded-xl overflow-hidden"
             style={{ background: 'rgba(56,189,248,0.03)', border: '1px solid rgba(56,189,248,0.18)' }}>
          <div className="px-4 py-2 flex items-center gap-2"
               style={{ background: 'rgba(56,189,248,0.08)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-sky-200/80">{label(n.type)}</span>
            <span className="ml-auto text-[10px] text-white/30">
              confidence {Math.round((n.confidence?.score ?? 0) * 100)}%
            </span>
          </div>

          <div className="px-4 py-3 space-y-2">
            <p className="text-[13px] text-white/85 leading-snug">{n.label}</p>
            {n.description && n.description !== n.label && (
              <p className="text-[11.5px] text-white/50 leading-relaxed">{n.description}</p>
            )}

            {n.evidence?.length > 0 && (
              <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(255,255,255,0.025)' }}>
                <div className="flex items-center gap-1.5 mb-1">
                  <Quote size={10} className="text-white/30" aria-hidden="true" />
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30">Why it is here</span>
                </div>
                {n.evidence.map((e) => (
                  <p key={e.id} className="text-[11px] text-white/45 leading-relaxed">{e.detail}</p>
                ))}
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 flex flex-wrap items-center gap-2" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <button
              onClick={() => act(() => learningGraphApi.confirmNode(n.id), `Approved — ${n.label.slice(0, 40)}`)}
              disabled={busy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-40"
              style={{ background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.35)', color: '#6ee7b7' }}
            >
              <Check size={12} aria-hidden="true" /> Approve
            </button>
            <button
              onClick={() => act(
                () => learningGraphApi.setNodeStatus(n.id, 'archived', 'Dismissed from review'),
                'Dismissed — removed from the graph',
              )}
              disabled={busy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/55 hover:bg-white/[0.06] disabled:opacity-40"
              style={{ border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <X size={12} aria-hidden="true" /> Dismiss
            </button>
          </div>
        </div>
      ))}

      {paged.needsPaging && (
        <Pagination
          page={paged.page}
          pageCount={paged.pageCount}
          total={paged.total}
          pageSize={PAGE_SIZE}
          onChange={paged.setPage}
        />
      )}
    </div>
  )
}
