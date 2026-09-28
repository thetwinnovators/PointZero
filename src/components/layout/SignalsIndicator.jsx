// What is going wrong, right now, without being asked.
//
// ── Why a pill and not a toast ───────────────────────────────────────────────
//
// Toasts were the obvious build and the wrong one. FlowAgent's failures arrive
// in bursts — five engines refuse within the same second, a retry loop fires
// forty times — and five toasts teach a person to dismiss without reading.
// After that the one that mattered is dismissed with the rest, and the feature
// has made things quieter than before it existed.
//
// So this sits still and changes colour. It is always visible, it never steals
// focus, and it costs a glance rather than a decision. Opening it is the act
// that marks things read, because "seen" should mean somebody looked.
//
// ── It is loud about exactly one thing ───────────────────────────────────────
//
// Silence. When nothing has gone wrong the pill says so in as many words,
// rather than disappearing — an indicator that vanishes when healthy is
// indistinguishable from an indicator that has broken, which is the failure
// mode this whole file exists to rule out.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Ban, Activity, Check, X, Trash2 } from 'lucide-react'
import {
  listSignals, signalCounts, markSeen, clearSignals, onSignals,
} from '../../lib/telemetry/signals.js'

const LEVEL = {
  error:    { color: '#f87171', Icon: AlertTriangle, label: 'Failed' },
  refused:  { color: '#fb923c', Icon: Ban,           label: 'Refused' },
  degraded: { color: '#fbbf24', Icon: Activity,      label: 'Degraded' },
  info:     { color: '#94a3b8', Icon: Activity,      label: 'Note' },
}

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.round(s / 60)}m`
  return `${Math.round(s / 3600)}h`
}

export default function SignalsIndicator() {
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState(null)
  const [, bump] = useState(0)
  const panelRef = useRef(null)
  const btnRef = useRef(null)

  // Re-render on every signal, and on a timer so the "12s ago" stays true —
  // a stale timestamp on a live panel is its own small lie.
  useEffect(() => {
    const off = onSignals(() => bump((n) => n + 1))
    const tick = setInterval(() => bump((n) => n + 1), 10_000)
    return () => { off(); clearInterval(tick) }
  }, [])

  useEffect(() => {
    if (!open) return
    markSeen()
    // ── Measured and portalled, because the top bar clips its children ───────
    //
    // The first version was an absolutely-positioned child of the header. The
    // header is a `.glass-panel`, which clips, so the panel rendered at full
    // size and was cropped to the 46px of bar it sat in — visible as a sliver
    // of its own title. It looked like a panel that had failed to open, in a
    // feature whose entire job is to stop things failing where nobody can see.
    //
    // `SettingsMenu` next to it already solved this the same way.
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect()
      if (!r) return
      // Right-aligned to the button, and never off the left edge on a narrow
      // window.
      setAnchor({ top: r.bottom + 8, right: Math.max(12, window.innerWidth - r.right) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  const counts = signalCounts()
  const rows = listSignals()
  const tone = counts.worst ? LEVEL[counts.worst] : null
  const healthy = counts.unseen === 0

  return (
    <div className="relative flex-shrink-0">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        aria-label={healthy ? 'Nothing is failing' : `${counts.unseen} things need looking at`}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium
          transition-colors hover:bg-white/[0.06]"
        style={{ color: tone?.color ?? 'rgba(255,255,255,0.32)' }}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${counts.worst === 'error' ? 'animate-pulse' : ''}`}
          style={{ background: tone?.color ?? '#34d399' }}
        />
        {healthy ? 'All clear' : counts.unseen}
      </button>

      {open && anchor && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Live signals"
          className="fixed z-[90] w-[420px] max-h-[min(520px,calc(100vh-96px))] overflow-hidden
            flex flex-col rounded-xl border border-white/[0.09] shadow-2xl"
          style={{
            top: anchor.top,
            right: anchor.right,
            background: 'linear-gradient(160deg, rgb(13,15,28) 0%, rgb(7,9,15) 100%)',
          }}
        >
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
              Live signals
            </p>
            <div className="flex items-center gap-1">
              {rows.length > 0 && (
                <button
                  onClick={clearSignals}
                  className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px]
                    text-white/30 transition-colors hover:bg-white/[0.06] hover:text-white/60"
                  aria-label="Clear the list"
                >
                  <Trash2 size={11} /> Clear
                </button>
              )}
              <button
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-white/30 transition-colors hover:bg-white/[0.06]
                  hover:text-white/70"
                aria-label="Close"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          <div className="overflow-y-auto">
            {rows.length === 0 && (
              <div className="flex flex-col items-center gap-1.5 px-4 py-9 text-center">
                <Check size={16} className="text-emerald-400/60" />
                <p className="text-[12px] text-white/45">Nothing has failed.</p>
                {/* Said rather than implied. An empty list means "nothing went
                    wrong", and the whole reason this exists is that an empty
                    list used to mean "something went wrong and nobody said". */}
                <p className="text-[11px] leading-relaxed text-white/25 max-w-[280px]">
                  Refusals, blank answers and calls that never arrived appear here as they
                  happen — not only the ones that raised an error.
                </p>
              </div>
            )}

            {rows.map((s) => {
              const { color, Icon, label } = LEVEL[s.level] ?? LEVEL.info
              return (
                <div
                  key={s.id}
                  className="flex gap-2.5 border-b border-white/[0.04] px-4 py-2.5 last:border-b-0"
                  style={{ background: s.seen ? 'transparent' : 'rgba(255,255,255,0.02)' }}
                >
                  <Icon size={12} className="mt-0.5 flex-shrink-0" style={{ color }} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[12px] font-medium text-white/80 leading-snug">
                        {s.title}
                        {/* A repeat count instead of a repeated row. Forty
                            identical entries would bury everything else, which
                            is a different way of hiding it. */}
                        {s.count > 1 && (
                          <span className="ml-1.5 text-[10px] text-white/35">×{s.count}</span>
                        )}
                      </p>
                      <span className="flex-shrink-0 text-[10px] text-white/25 tabular-nums">
                        {ago(s.lastAt)}
                      </span>
                    </div>
                    {s.detail && (
                      <p className="mt-0.5 text-[11px] leading-relaxed text-white/35 break-words">
                        {s.detail}
                      </p>
                    )}
                    <p className="mt-1 text-[9.5px] uppercase tracking-wider" style={{ color }}>
                      {label} · <span className="text-white/25">{s.source}</span>
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
