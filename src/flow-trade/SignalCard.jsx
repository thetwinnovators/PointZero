import { useEffect, useState, memo } from 'react'
import { TrendingUp, TrendingDown, Clock, Star } from 'lucide-react'
import { streamChat } from '../lib/llm/ollama.js'
import { SignalDetailModal } from './SignalDetailModal.jsx'
import { useInView } from '../hooks/useInView.js'

const SETUP_META = {
  momentum_breakout: { label: 'MOMENTUM',     color: 'bg-blue-500/15 text-blue-300 border-blue-500/25'    },
  vwap_reclaim:      { label: 'VWAP RECLAIM', color: 'bg-violet-500/15 text-violet-300 border-violet-500/25' },
  orb:               { label: 'ORB',          color: 'bg-orange-500/15 text-orange-300 border-orange-500/25' },
}

const STATUS_COLOR = {
  active:       'text-emerald-400',
  expired:      'text-white/25',
  risk_blocked: 'text-red-400',
}

// Stagger delay per card index: 0s, 4s, 8s, 12s … so all visible cards don't
// hammer Ollama simultaneously on page load. 4 s is enough for one response to
// finish on GPU before the next card fires. Capped at 20 s so late-position
// cards still appear within a reasonable window.
const STAGGER_MS = 4_000
const MAX_STAGGER_MS = 20_000

function useRecommendation(signal, enabled, index = 0) {
  const [rec, setRec] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    setRec('')
    setDone(false)
    if (!enabled) return
    if (signal.status !== 'active') return
    const ctrl  = new AbortController()
    const delay = Math.min(index * STAGGER_MS, MAX_STAGGER_MS)
    const setup = (signal.setup_type ?? '').replace(/_/g, ' ').toUpperCase()
    const messages = [
      { role: 'system', content: 'You are a concise day trading assistant. Give a single direct actionable recommendation in 1-2 sentences. No disclaimers. No "I" statements.' },
      { role: 'user', content: `Signal: ${signal.symbol} ${setup} ${signal.direction?.toUpperCase()} — entry $${signal.entry_zone_low?.toFixed(2)}–$${signal.entry_zone_high?.toFixed(2)}, stop $${signal.stop_level?.toFixed(2)}, target $${signal.target_level?.toFixed(2)}, R/R ${signal.risk_reward}:1. ${signal.rationale}. What should the trader do right now?` },
    ]
    let timer
    ;(async () => {
      await new Promise((res) => { timer = setTimeout(res, delay) })
      if (ctrl.signal.aborted) return
      let text = ''
      for await (const token of streamChat(messages, { signal: ctrl.signal, temperature: 0.4, num_ctx: 4096, num_predict: 80 })) {
        text += token
        setRec(text)
      }
      if (!ctrl.signal.aborted) setDone(true)
    })()
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [signal.id, signal.status, enabled, index]) // eslint-disable-line react-hooks/exhaustive-deps

  return [rec, done]
}

// ── Derive a BUY / HOLD / SELL verdict from the streaming recommendation text ──
const VERDICT_STYLES = {
  BUY:  'text-emerald-400 bg-emerald-400/10 border-emerald-400/25',
  HOLD: 'text-amber-400  bg-amber-400/10  border-amber-400/25',
  SELL: 'text-red-400    bg-red-400/10    border-red-400/25',
}
// direction-aware: a SHORT signal's action is SELL, a LONG signal's is BUY.
// "enter" alone is ambiguous ("enter a short position") so we gate on direction
// first and only fall back to keyword scanning for the HOLD case.
function parseVerdict(text, direction) {
  if (!text || text.length < 4) return null
  const t = text.toLowerCase()
  // If the AI explicitly says to pass regardless of direction → HOLD
  if (/\b(avoid|skip|pass|stay out|do not|don't|too risky|wait|hold off)\b/.test(t)) return 'HOLD'
  if (direction === 'short') {
    // For short signals, acting = SELL; only HOLD if AI recommends caution
    return /\b(sell|short|enter|place|initiate|take)\b/.test(t) ? 'SELL' : 'HOLD'
  } else {
    // For long signals, acting = BUY
    return /\b(buy|long|enter|place|initiate|take|add|accumulate)\b/.test(t) ? 'BUY' : 'HOLD'
  }
}

// F2-F2: memo prevents re-render on every SignalFeed clock tick
export const SignalCard = memo(function SignalCard({ signal, inPosition = false, hasPendingOrder = false, index = 0, isBestRR = false }) {
  const meta     = SETUP_META[signal.setup_type] ?? SETUP_META.momentum_breakout
  const isActive = signal.status === 'active'
  const isLong   = signal.direction === 'long'
  const [modalOpen, setModalOpen] = useState(false)
  const [cardRef, inView] = useInView({ rootMargin: '300px 0px' })
  const [rec, recDone] = useRecommendation(signal, inView, index)
  const verdict = parseVerdict(rec, signal.direction)

  return (
    <>
    {modalOpen && (
      <SignalDetailModal
        signal={signal}
        recommendation={rec}
        onClose={() => setModalOpen(false)}
      />
    )}
    <article
      ref={cardRef}
      onClick={isActive ? () => setModalOpen(true) : undefined}
      className={`rounded-lg border p-4 transition-all duration-150 ${
        isActive
          ? 'bg-white/[0.02] hover:bg-white/[0.04] border-white/[0.08] hover:border-white/[0.15] hover:shadow-[0_4px_24px_rgba(0,0,0,0.45)] cursor-pointer'
          : 'border-white/[0.04] opacity-50'
      }`}
    >
      <div className="flex flex-col gap-2">
        <span className={`self-start text-[10px] font-semibold px-2 py-0.5 rounded-full border ${meta.color}`}>
          {meta.label}
        </span>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-semibold text-white">{signal.symbol}</span>
            {isBestRR && (
              <Star size={10} className="text-amber-400 fill-amber-400 flex-shrink-0" title="Highest R/R ratio" />
            )}
            {isLong
              ? <TrendingUp  size={13} className="text-emerald-400" />
              : <TrendingDown size={13} className="text-red-400" />
            }
            <span className={`text-[11px] font-medium ${isLong ? 'text-emerald-400' : 'text-red-400'}`}>
              {isLong ? 'LONG' : 'SHORT'}
            </span>
            {inPosition ? (
              <span className="ml-auto text-[10px] font-semibold text-amber-400 bg-amber-400/10 border border-amber-400/25 px-1.5 py-0.5 rounded-full">
                IN POSITION
              </span>
            ) : hasPendingOrder ? (
              <span className="ml-auto text-[10px] font-semibold text-teal-400 bg-teal-400/10 border border-teal-400/25 px-1.5 py-0.5 rounded-full">
                ORDER PENDING
              </span>
            ) : (
              <span className={`ml-auto text-[10px] font-medium ${STATUS_COLOR[signal.status] ?? 'text-white/40'}`}>
                {signal.status.replace('_', ' ').toUpperCase()}
              </span>
            )}
          </div>

          <p className="mt-1.5 text-[12px] text-white/50 leading-relaxed">{signal.rationale}</p>

          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
            <div>
              <div className="text-[12px] text-white/30 mb-0.5">Entry zone</div>
              <div className="text-[14px] text-white/70 font-mono">
                ${signal.entry_zone_low.toFixed(2)}–${signal.entry_zone_high.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-white/30 mb-0.5">Stop</div>
              <div className="text-[14px] text-red-400 font-mono">${signal.stop_level.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[12px] text-white/30 mb-0.5">Target</div>
              <div className="text-[14px] text-emerald-400 font-mono">${signal.target_level.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[12px] text-white/30 mb-0.5">R/R</div>
              <div className="text-[14px] text-white/70">{signal.risk_reward}:1</div>
            </div>
          </div>

          {isActive && (
            <button
              onClick={() => setModalOpen(true)}
              className="w-full mt-3 text-left group cursor-pointer"
            >
              <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-3 group-hover:shadow-[0_2px_8px_rgba(0,0,0,0.45)] group-hover:bg-white/[0.05] group-hover:border-white/[0.12] transition-all">
                {verdict ? (
                  <div className="flex items-start gap-2.5">
                    <span className={`flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded border ${VERDICT_STYLES[verdict]}`}>
                      {verdict}
                    </span>
                    <p className="text-[11px] text-white/50 leading-relaxed line-clamp-2">{rec}</p>
                  </div>
                ) : inView && !recDone ? (
                  <div className="flex flex-col gap-1.5">
                    <div className="h-[8px] w-10 rounded bg-white/[0.06] fm-skeleton" />
                    <div className="h-[3px] rounded-full bg-white/[0.06] fm-skeleton w-full" />
                    <div className="h-[3px] rounded-full bg-white/[0.06] fm-skeleton w-4/5" />
                  </div>
                ) : (
                  <div className="h-[44px]" />
                )}
              </div>
            </button>
          )}

          <div className="flex items-center gap-1 mt-3 text-[10px] text-white/20">
            <Clock size={9} />
            <span>{new Date(signal.fired_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>
      </div>
    </article>
    </>
  )
})
