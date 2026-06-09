import { useEffect, useState, memo } from 'react'
import { TrendingUp, TrendingDown, Clock } from 'lucide-react'
import { streamChat, chatJson } from '../lib/llm/ollama.js'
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

  useEffect(() => {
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
    })()
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [signal.id, signal.status, enabled, index]) // eslint-disable-line react-hooks/exhaustive-deps

  return rec
}

// ── Analyst rating (buy / hold / sell %) via Ollama ──────────────────────────
function useAnalystRating(signal, enabled, index = 0) {
  const [rating, setRating] = useState(null)
  useEffect(() => {
    if (!enabled || signal.status !== 'active') return
    const ctrl  = new AbortController()
    // Offset analyst rating by half a stagger period relative to recommendation
    // so the two calls from the same card don't fire simultaneously either.
    const delay = Math.min(index * STAGGER_MS + STAGGER_MS / 2, MAX_STAGGER_MS)
    const setup = (signal.setup_type ?? '').replace(/_/g, ' ').toUpperCase()
    let timer
    ;(async () => {
      await new Promise((res) => { timer = setTimeout(res, delay) })
      if (ctrl.signal.aborted) return
      const r = await chatJson(
        [
          {
            role: 'system',
            content:
              'You are a sell-side analyst consensus model. Return ONLY valid JSON with no explanation: ' +
              '{"buy":N,"hold":N,"sell":N} where N are integers that sum to exactly 100. ' +
              'Higher R/R and clear momentum → more buy conviction. Low R/R or ambiguous setup → more hold/sell.',
          },
          {
            role: 'user',
            content:
              `${signal.symbol} ${setup} ${signal.direction?.toUpperCase()} — ` +
              `entry $${signal.entry_zone_low?.toFixed(2)}–$${signal.entry_zone_high?.toFixed(2)}, ` +
              `stop $${signal.stop_level?.toFixed(2)}, target $${signal.target_level?.toFixed(2)}, ` +
              `R/R ${signal.risk_reward}:1. ${signal.rationale}`,
          },
        ],
        { signal: ctrl.signal, temperature: 0.15, num_ctx: 2048 },
      )
      if (r && typeof r.buy === 'number' && typeof r.hold === 'number' && typeof r.sell === 'number') {
        // Clamp to 100 total in case the model drifts slightly
        const total = r.buy + r.hold + r.sell || 100
        setRating({
          buy:  Math.round((r.buy  / total) * 100),
          hold: Math.round((r.hold / total) * 100),
          sell: Math.round((r.sell / total) * 100),
        })
      }
    })().catch(() => {})
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [signal.id, signal.status, enabled, index]) // eslint-disable-line react-hooks/exhaustive-deps
  return rating
}

// ── Single analyst rating bar row ─────────────────────────────────────────────
function AnalystBar({ label, pct, barClass }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-white/35 w-6 flex-shrink-0">{label}</span>
      <span className="text-[10px] font-mono text-white/45 w-7 text-right flex-shrink-0">{pct}%</span>
      <div className="flex-1 h-[3px] rounded-full bg-white/[0.06]">
        <div className={`h-full rounded-full transition-all duration-700 ${barClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

// F2-F2: memo prevents re-render on every SignalFeed clock tick
export const SignalCard = memo(function SignalCard({ signal, inPosition = false, hasPendingOrder = false, index = 0 }) {
  const meta     = SETUP_META[signal.setup_type] ?? SETUP_META.momentum_breakout
  const isActive = signal.status === 'active'
  const isLong   = signal.direction === 'long'
  const [modalOpen, setModalOpen] = useState(false)
  const [cardRef, inView] = useInView({ rootMargin: '300px 0px' })
  const rec    = useRecommendation(signal, inView, index)
  const rating = useAnalystRating(signal, inView, index)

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
                {rating ? (
                  <div className="flex flex-col gap-1.5">
                    <div className="text-[9px] font-semibold uppercase tracking-widest text-white/20 mb-0.5">
                      Analyst Rating
                    </div>
                    <AnalystBar label="Buy"  pct={rating.buy}  barClass="bg-teal-400" />
                    <AnalystBar label="Hold" pct={rating.hold} barClass="bg-white/30" />
                    <AnalystBar label="Sell" pct={rating.sell} barClass="bg-red-400/70" />
                  </div>
                ) : inView ? (
                  <div className="flex flex-col gap-1.5">
                    <div className="text-[9px] font-semibold uppercase tracking-widest text-white/20 mb-0.5">Analyst Rating</div>
                    {['Buy', 'Hold', 'Sell'].map((l) => (
                      <div key={l} className="flex items-center gap-2">
                        <span className="text-[10px] text-white/35 w-6">{l}</span>
                        <div className="flex-1 h-[3px] rounded-full bg-white/[0.06] fm-skeleton" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="h-[52px]" />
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
