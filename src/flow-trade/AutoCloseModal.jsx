import { useState } from 'react'
import { TrendingUp, TrendingDown, X, AlertTriangle, LogOut } from 'lucide-react'
import { flowTradeApi } from './api.js'

/**
 * AutoCloseModal — confirmation before closing an open position.
 *
 * Props:
 *   position  — Alpaca position object
 *   reason    — 'manual' | 'threshold'  (changes headline copy)
 *   pnlPct    — current P&L % (number) for threshold display
 *   onConfirm — called after successful close; parent should refresh positions
 *   onSkip    — called when user chooses to keep the position open
 */
export function AutoCloseModal({ position, reason, pnlPct = 0, onConfirm, onSkip }) {
  const [closing, setClosing] = useState(false)
  const [error,   setError]   = useState(null)

  const symbol  = position.symbol
  const upl     = parseFloat(position.unrealized_pl ?? 0)
  const isLong  = (position.side ?? 'long') === 'long'
  const isThreshold = reason === 'threshold'

  const handleClose = async () => {
    setClosing(true)
    setError(null)
    try {
      await flowTradeApi.closeAlpacaPosition(symbol)
      onConfirm()
    } catch (err) {
      setError(err.message ?? 'Close failed — check daemon logs')
      setClosing(false)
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
          borderColor: isThreshold ? 'rgba(239,68,68,0.28)' : 'rgba(255,255,255,0.10)',
          boxShadow: isThreshold
            ? '0 0 0 1px rgba(239,68,68,0.08), 0 24px 48px rgba(0,0,0,0.6), 0 0 40px rgba(239,68,68,0.07)'
            : '0 24px 48px rgba(0,0,0,0.6)',
        }}
      >
        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-2">
            {isThreshold
              ? <AlertTriangle size={13} className="text-red-400 flex-shrink-0" />
              : <LogOut       size={13} className="text-white/50 flex-shrink-0" />
            }
            <span className="text-[13px] font-semibold text-white/80">
              {isThreshold ? 'Position dropping — close now?' : `Close ${symbol}`}
            </span>
          </div>
          <button
            onClick={onSkip}
            className="text-white/25 hover:text-white/55 transition-colors rounded p-0.5"
          >
            <X size={13} />
          </button>
        </div>

        {/* ── Position details ── */}
        <div className="px-5 py-4 space-y-3.5">
          <div className="flex items-center gap-2">
            <span className="text-[24px] font-bold text-white tracking-tight">{symbol}</span>
            {isLong
              ? <TrendingUp  size={16} className="text-teal-400" />
              : <TrendingDown size={16} className="text-red-400" />
            }
            <span className={`text-[12px] font-semibold ${isLong ? 'text-teal-400' : 'text-red-400'}`}>
              {isLong ? 'LONG' : 'SHORT'}
            </span>
            <span className={`ml-auto text-[13px] font-bold numeric-display ${upl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {upl >= 0 ? '+' : ''}${upl.toFixed(2)}
            </span>
          </div>

          {/* P&L % indicator */}
          <div className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 ${
            upl >= 0
              ? 'border-emerald-500/20 bg-emerald-500/[0.06]'
              : 'border-red-500/25 bg-red-500/[0.08]'
          }`}>
            <span className="text-[12px] text-white/40 flex-1">Unrealised P&L</span>
            <span className={`text-[13px] font-semibold numeric-display ${upl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%
            </span>
          </div>

          {isThreshold && (
            <p className="text-[12px] text-white/40 leading-relaxed">
              Position has dropped past the −0.8% early-exit threshold. Closing now locks in
              the current loss before it reaches the hard bracket stop.
            </p>
          )}

          {/* Order spec note */}
          <div className="flex items-center gap-1.5 text-[11px] text-white/30">
            <LogOut size={10} className="text-white/25 flex-shrink-0" />
            <span>Market order · entire position · immediate execution</span>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-[12px] text-red-300 leading-snug">
              {error}
            </div>
          )}
        </div>

        {/* ── Actions ── */}
        <div className="flex flex-col gap-2 px-5 pb-5">
          <button
            onClick={handleClose}
            disabled={closing}
            className="w-full rounded-lg border border-red-500/35 bg-red-500/12 px-4 py-2.5 text-[13px] font-semibold text-red-300 hover:bg-red-500/20 hover:border-red-500/50 transition-all disabled:opacity-60"
          >
            {closing ? 'Closing…' : 'Yes, Close Position'}
          </button>
          <button
            onClick={onSkip}
            disabled={closing}
            className="w-full rounded-lg border border-white/[0.07] bg-white/[0.03] px-4 py-2.5 text-[13px] font-medium text-white/45 hover:text-white/65 hover:border-white/[0.13] transition-all disabled:opacity-40"
          >
            No, Keep Position Open
          </button>
        </div>
      </div>
    </div>
  )
}
