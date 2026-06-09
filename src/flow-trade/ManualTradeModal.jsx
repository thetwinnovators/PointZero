import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, TrendingUp, TrendingDown, Check, Loader } from 'lucide-react'
import { flowTradeApi } from './api.js'

const LIQUID_GLASS = {
  background: 'linear-gradient(160deg, var(--color-border-subtle) 0%, var(--color-bg-glass) 50%, var(--color-bg-glass-strong) 100%)',
  backdropFilter: 'blur(40px) saturate(180%)',
  WebkitBackdropFilter: 'blur(40px) saturate(180%)',
  border: '1px solid rgba(255,255,255,0.13)',
  boxShadow: '0 30px 80px rgba(0,0,0,0.65), 0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(255,255,255,0.05)',
}

function PriceRow({ label, value, color = 'text-white/70' }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-white/[0.05] last:border-0">
      <span className="text-[11px] text-white/35 uppercase tracking-wider">{label}</span>
      <span className={`text-[13px] font-mono font-semibold ${color}`}>{value}</span>
    </div>
  )
}

export function ManualTradeModal({ symbol, quote, onClose }) {
  const [direction, setDirection] = useState('long')
  const [qty,       setQty]       = useState(1)
  const [stopPct,   setStopPct]   = useState(1.5)
  const [targetPct, setTargetPct] = useState(3.0)
  const [orderState, setOrderState]   = useState('idle')   // idle | loading | success | error
  const [orderResult, setOrderResult] = useState(null)
  const [orderError,  setOrderError]  = useState('')

  const isLong  = direction === 'long'
  const price   = quote?.price ?? null
  const stopLvl    = price ? (isLong ? price * (1 - stopPct   / 100) : price * (1 + stopPct   / 100)) : null
  const targetLvl  = price ? (isLong ? price * (1 + targetPct / 100) : price * (1 - targetPct / 100)) : null
  const riskPerShare  = price && stopLvl   ? Math.abs(price - stopLvl).toFixed(2)   : '—'
  const rewardPerShare = price && targetLvl ? Math.abs(targetLvl - price).toFixed(2) : '—'
  const rr = (price && stopLvl && targetLvl && Math.abs(price - stopLvl) > 0)
    ? (Math.abs(targetLvl - price) / Math.abs(price - stopLvl)).toFixed(1)
    : '—'

  async function handlePlace() {
    setOrderState('loading')
    setOrderError('')
    try {
      const result = await flowTradeApi.manualOrder(symbol, direction, qty, stopPct, targetPct)
      setOrderResult(result)
      setOrderState('success')
    } catch (err) {
      setOrderError(err?.message ?? 'Order failed')
      setOrderState('error')
    }
  }

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-md flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[420px] rounded-xl overflow-hidden"
        style={LIQUID_GLASS}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/[0.07]">
          <span className="text-[19px] font-bold text-white/90 font-mono">{symbol}</span>
          {quote?.changePct != null && (
            <span className={`text-[12px] font-semibold ${quote.changePct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {quote.changePct >= 0 ? '+' : ''}{quote.changePct.toFixed(2)}%
            </span>
          )}
          {price != null && (
            <span className="text-[14px] font-mono text-white/55 ml-auto">${price.toFixed(2)}</span>
          )}
          <button onClick={onClose} className="p-1.5 rounded-lg text-white/30 hover:text-white/70 hover:bg-white/[0.06] transition-colors ml-2">
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 space-y-5">

          {/* Direction toggle */}
          <div>
            <div className="text-[10px] text-white/30 uppercase tracking-wider mb-2">Direction</div>
            <div className="flex rounded-lg overflow-hidden border border-white/[0.08]">
              <button
                onClick={() => setDirection('long')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[12px] font-semibold transition-all ${
                  isLong
                    ? 'bg-emerald-500/15 text-emerald-400 border-r border-emerald-500/20'
                    : 'text-white/25 hover:text-white/45 border-r border-white/[0.06]'
                }`}
              >
                <TrendingUp size={13} /> Long
              </button>
              <button
                onClick={() => setDirection('short')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[12px] font-semibold transition-all ${
                  !isLong
                    ? 'bg-red-500/15 text-red-400'
                    : 'text-white/25 hover:text-white/45'
                }`}
              >
                <TrendingDown size={13} /> Short
              </button>
            </div>
          </div>

          {/* Inputs row */}
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'Shares', value: qty, setValue: setQty, min: 1, step: 1, suffix: '' },
              { label: 'Stop %', value: stopPct, setValue: setStopPct, min: 0.1, step: 0.1, suffix: '%' },
              { label: 'Target %', value: targetPct, setValue: setTargetPct, min: 0.1, step: 0.1, suffix: '%' },
            ].map(({ label, value, setValue, min, step }) => (
              <div key={label}>
                <div className="text-[10px] text-white/30 uppercase tracking-wider mb-1.5">{label}</div>
                <input
                  type="number"
                  min={min}
                  step={step}
                  value={value}
                  onChange={(e) => setValue(Math.max(min, parseFloat(e.target.value) || min))}
                  className="w-full rounded-lg px-3 py-2 text-[13px] font-mono text-white/85 outline-none transition-colors"
                  style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--color-border-subtle)' }}
                  onFocus={(e) => e.target.style.borderColor = 'rgba(255,255,255,0.25)'}
                  onBlur={(e)  => e.target.style.borderColor = 'var(--color-border-subtle)'}
                />
              </div>
            ))}
          </div>

          {/* Computed levels */}
          {price && (
            <div className="rounded-lg border border-white/[0.06] px-4 py-1 bg-white/[0.015]">
              <PriceRow label="Entry (market)" value={`$${price.toFixed(2)}`} />
              <PriceRow label="Stop loss"      value={stopLvl   ? `$${stopLvl.toFixed(2)}`   : '—'} color="text-red-400" />
              <PriceRow label="Target"         value={targetLvl ? `$${targetLvl.toFixed(2)}` : '—'} color="text-emerald-400" />
              <PriceRow label="Risk / share"   value={`$${riskPerShare}`} />
              <PriceRow label="Reward / share" value={`$${rewardPerShare}`} />
              <PriceRow label="R / R"          value={rr !== '—' ? `${rr}:1` : '—'} color="text-violet-300" />
            </div>
          )}

          {/* Feedback */}
          {orderState === 'success' && orderResult && (
            <div className="rounded-lg border border-emerald-500/25 px-4 py-3 flex items-start gap-2.5"
              style={{ background: 'rgba(52,211,153,0.07)' }}>
              <Check size={14} className="text-emerald-400 mt-0.5 flex-shrink-0" />
              <div>
                <div className="text-[13px] font-semibold text-emerald-300">Bracket order placed</div>
                <div className="text-[11px] text-white/35 mt-1">
                  {orderResult.qty} × {orderResult.symbol} · market ~<span className="font-mono text-white/55">${orderResult.entryPrice?.toFixed(2)}</span>
                  &nbsp;· stop&nbsp;<span className="font-mono text-red-400/70">${orderResult.stopLevel?.toFixed(2)}</span>
                  &nbsp;· target&nbsp;<span className="font-mono text-emerald-400/70">${orderResult.targetLevel?.toFixed(2)}</span>
                </div>
              </div>
            </div>
          )}
          {orderState === 'error' && (
            <div className="text-[11px] text-red-400/80 px-1">{orderError}</div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-white/[0.07] flex items-center justify-between gap-3"
          style={{ background: 'rgba(0,0,0,0.25)', backdropFilter: 'blur(8px)' }}>
          <div className="text-[10px] text-white/20 leading-relaxed">
            Market order · bracket auto-attached
          </div>
          <button
            onClick={handlePlace}
            disabled={orderState === 'loading' || orderState === 'success' || !price}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-[13px] font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              background: isLong
                ? 'linear-gradient(135deg, rgba(45,212,191,0.18) 0%, rgba(20,184,166,0.12) 100%)'
                : 'linear-gradient(135deg, rgba(239,68,68,0.18) 0%, rgba(220,38,38,0.12) 100%)',
              border: isLong ? '1px solid rgba(45,212,191,0.30)' : '1px solid rgba(239,68,68,0.30)',
              color: isLong ? 'rgba(94,234,212,0.90)' : 'rgba(252,165,165,0.9)',
              boxShadow: (orderState === 'loading' || orderState === 'success')
                ? 'none'
                : isLong ? '0 0 14px rgba(45,212,191,0.18)' : '0 0 14px rgba(239,68,68,0.15)',
            }}
          >
            {orderState === 'loading'
              ? <Loader size={13} className="animate-spin" />
              : isLong ? <TrendingUp size={13} /> : <TrendingDown size={13} />
            }
            {orderState === 'loading' ? 'Placing…' : isLong ? 'Buy' : 'Sell'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
