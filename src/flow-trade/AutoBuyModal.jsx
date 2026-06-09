import { useState } from 'react'
import { Star, TrendingUp, TrendingDown, X, Zap } from 'lucide-react'
import { flowTradeApi } from './api.js'

/**
 * AutoBuyModal — confirmation step before the auto-buy fires.
 *
 * Props:
 *   signal    — the starred (best R/R) signal to place
 *   onConfirm — called after a successful order; parent should refresh positions
 *   onSkip    — called when user dismisses without placing
 */
export function AutoBuyModal({ signal, onConfirm, onSkip }) {
  const [placing, setPlacing] = useState(false)
  const [error,   setError]   = useState(null)
  const isLong = signal.direction === 'long'

  const handlePlace = async () => {
    setPlacing(true)
    setError(null)
    try {
      await flowTradeApi.placeOrder(signal.id, 1)
      onConfirm()
    } catch (err) {
      setError(err.message ?? 'Order failed — check daemon logs')
      setPlacing(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(6px)' }}
    >
      <div
        className="relative w-full max-w-sm rounded-xl border bg-[#0d0d11]"
        style={{
          borderColor: 'rgba(251,191,36,0.22)',
          boxShadow: '0 0 0 1px rgba(251,191,36,0.06), 0 24px 48px rgba(0,0,0,0.6), 0 0 40px rgba(251,191,36,0.07)',
        }}
      >
        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            <Star size={13} className="text-amber-400 fill-amber-400 flex-shrink-0" />
            <span className="text-[13px] font-semibold text-white/80">Best R/R — Auto-Buy Ready</span>
          </div>
          <button
            onClick={onSkip}
            className="text-white/25 hover:text-white/55 transition-colors rounded p-0.5"
          >
            <X size={13} />
          </button>
        </div>

        {/* ── Signal details ── */}
        <div className="px-5 py-4 space-y-3.5">
          {/* Symbol + direction */}
          <div className="flex items-center gap-2">
            <span className="text-[24px] font-bold text-white tracking-tight">{signal.symbol}</span>
            {isLong
              ? <TrendingUp  size={16} className="text-emerald-400" />
              : <TrendingDown size={16} className="text-red-400" />
            }
            <span className={`text-[12px] font-semibold ${isLong ? 'text-emerald-400' : 'text-red-400'}`}>
              {isLong ? 'LONG' : 'SHORT'}
            </span>
            <span className="ml-auto text-[11px] font-bold text-amber-400 bg-amber-400/10 border border-amber-400/25 px-2 py-0.5 rounded-full">
              {signal.risk_reward}:1 R/R
            </span>
          </div>

          {/* Rationale */}
          <p className="text-[12px] text-white/40 leading-relaxed">{signal.rationale}</p>

          {/* Price levels */}
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-3">
            <div>
              <div className="text-[10px] text-white/30 mb-1">Entry zone</div>
              <div className="text-[11px] text-white/65 font-mono leading-tight">
                ${signal.entry_zone_low?.toFixed(2)}<br />
                <span className="text-white/35">–${signal.entry_zone_high?.toFixed(2)}</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-white/30 mb-1">Stop</div>
              <div className="text-[12px] text-red-400 font-mono">${signal.stop_level?.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[10px] text-white/30 mb-1">Target</div>
              <div className="text-[12px] text-emerald-400 font-mono">${signal.target_level?.toFixed(2)}</div>
            </div>
          </div>

          {/* Order spec note */}
          <div className="flex items-center gap-1.5 text-[11px] text-white/30">
            <Zap size={10} className="text-amber-400/50 flex-shrink-0" />
            <span>1 share · bracket order with stop-loss + take-profit</span>
          </div>

          {/* Error */}
          {error && (
            <div className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-[12px] text-red-300 leading-snug">
              {error}
            </div>
          )}
        </div>

        {/* ── Actions ── */}
        <div className="flex gap-2.5 px-5 pb-5">
          <button
            onClick={onSkip}
            disabled={placing}
            className="flex-1 rounded-lg border border-white/[0.07] bg-white/[0.03] px-4 py-2.5 text-[13px] font-medium text-white/45 hover:text-white/65 hover:border-white/[0.13] transition-all disabled:opacity-40"
          >
            Skip
          </button>
          <button
            onClick={handlePlace}
            disabled={placing}
            className="flex-1 rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-[13px] font-semibold text-amber-300 hover:bg-amber-400/18 hover:border-amber-400/45 transition-all disabled:opacity-60"
          >
            {placing ? 'Placing…' : `Buy ${signal.symbol}`}
          </button>
        </div>
      </div>
    </div>
  )
}
