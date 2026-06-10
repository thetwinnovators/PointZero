import { useState, useEffect } from 'react'
import { Star, TrendingUp, TrendingDown, X, Zap, ShieldCheck, ShieldAlert, ShieldOff } from 'lucide-react'
import { flowTradeApi } from './api.js'
import { checkDataIntegrity, getMassiveApiKey } from './massiveDataLayer.js'

/**
 * AutoBuyModal — confirmation step before the auto-buy fires.
 *
 * Props:
 *   signal    — the starred (best R/R) signal to place
 *   onConfirm — called after a successful order; parent should refresh positions
 *   onSkip    — called when user dismisses without placing
 */
export function AutoBuyModal({ signal, onConfirm, onSkip }) {
  const [placing,      setPlacing]      = useState(false)
  const [error,        setError]        = useState(null)
  const [integrity,    setIntegrity]    = useState(null)   // data_integrity block or null
  const [checkingData, setCheckingData] = useState(false)
  const isLong = signal.direction === 'long'

  // ── Run data integrity check on mount ──────────────────────────────────────
  // Fetch Alpaca bars for the signal's symbol, then cross-check with Massive.
  // Fail-open: if bars can't be fetched or Massive is unavailable, we still
  // allow placing (integrity?.allow_entry defaults to true when null).
  useEffect(() => {
    let cancelled = false
    async function run() {
      const apiKey = getMassiveApiKey()
      if (!apiKey) return   // no key configured — skip check silently
      setCheckingData(true)
      try {
        const bars   = await flowTradeApi.getAlpacaBars(signal.symbol)
        if (cancelled) return
        const result = await checkDataIntegrity(signal.symbol, apiKey, bars ?? [])
        if (cancelled) return
        setIntegrity(result)
      } catch {
        // daemon offline or network error — fail-open
      } finally {
        if (!cancelled) setCheckingData(false)
      }
    }
    run()
    return () => { cancelled = true }
  }, [signal.symbol])

  const handlePlace = async () => {
    setPlacing(true)
    setError(null)
    try {
      await flowTradeApi.placeOrder(signal.id, 1)
      onConfirm()
    } catch (err) {
      const raw = err.message ?? 'Order failed — check daemon logs'
      // Unwrap nested Alpaca JSON so the user sees a clean sentence, not raw JSON.
      // e.g. 'Alpaca API 422: {"code":42210000,"message":"asset \"X\" cannot be sold short"}'
      let friendly = raw
      try {
        const m = raw.match(/Alpaca API \d+:\s*(\{[\s\S]*\})/)
        if (m) {
          const body = JSON.parse(m[1])
          if (body.code === 42210000) {
            friendly = `${signal.symbol} cannot be sold short on Alpaca. Skip this signal.`
          } else if (body.message) {
            friendly = body.message
          }
        }
      } catch { /* keep raw */ }
      setError(friendly)
      setPlacing(false)
    }
  }

  // Buy is blocked only when Massive explicitly disagrees (status = DISAGREEMENT).
  // COMPARISON_UNAVAILABLE → allow_entry = true → not blocked.
  const isBlocked = integrity?.allow_entry === false

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(6px)' }}
    >
      <div
        className="relative w-full max-w-sm rounded-xl border bg-[#0d0d11]"
        style={{
          borderColor: isBlocked ? 'rgba(239,68,68,0.28)' : 'rgba(251,191,36,0.22)',
          boxShadow: isBlocked
            ? '0 0 0 1px rgba(239,68,68,0.08), 0 24px 48px rgba(0,0,0,0.6), 0 0 40px rgba(239,68,68,0.07)'
            : '0 0 0 1px rgba(251,191,36,0.06), 0 24px 48px rgba(0,0,0,0.6), 0 0 40px rgba(251,191,36,0.07)',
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

          {/* ── Data integrity badge ── */}
          <DataIntegrityBadge checking={checkingData} integrity={integrity} />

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
            disabled={placing || isBlocked}
            title={isBlocked ? 'Blocked: Massive feed price disagreement — re-check next candle' : undefined}
            className={`flex-1 rounded-lg border px-4 py-2.5 text-[13px] font-semibold transition-all disabled:opacity-60 ${
              isBlocked
                ? 'border-red-500/30 bg-red-500/10 text-red-300 cursor-not-allowed'
                : 'border-amber-400/30 bg-amber-400/10 text-amber-300 hover:bg-amber-400/18 hover:border-amber-400/45'
            }`}
          >
            {placing ? 'Placing…' : isBlocked ? 'Blocked' : `Buy ${signal.symbol}`}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Data integrity status badge ───────────────────────────────────────────────

function DataIntegrityBadge({ checking, integrity }) {
  // No Massive key configured — render nothing; check is silently skipped
  if (!checking && integrity === null) return null

  if (checking) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
        <span className="h-2 w-2 rounded-full bg-white/20 animate-pulse flex-shrink-0" />
        <span className="text-[11px] text-white/30">Checking data integrity…</span>
      </div>
    )
  }

  const { status, reasons, volume_token: vt } = integrity

  if (status === 'OK') {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-teal-500/25 bg-teal-500/[0.07] px-3 py-2">
        <ShieldCheck size={12} className="text-teal-400 flex-shrink-0" />
        <span className="text-[11px] text-teal-300 flex-1">Data verified — Massive feed agrees</span>
        {vt?.confirm && (
          <span className="text-[10px] text-teal-400/60 font-mono flex-shrink-0">
            {vt.multiple}× vol
          </span>
        )}
      </div>
    )
  }

  if (status === 'COMPARISON_UNAVAILABLE') {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2">
        <ShieldOff size={12} className="text-amber-400/70 flex-shrink-0" />
        <span className="text-[11px] text-amber-300/60">Massive feed unavailable — proceeding on Alpaca only</span>
      </div>
    )
  }

  // DISAGREEMENT — buy button disabled
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/[0.08] px-3 py-2.5">
      <ShieldAlert size={12} className="text-red-400 flex-shrink-0 mt-0.5" />
      <div className="flex flex-col gap-0.5">
        <span className="text-[11px] text-red-300 font-medium">Data disagreement — entry blocked</span>
        <span className="text-[10px] text-red-300/55 leading-relaxed">
          {reasons.join(' · ')} · Will re-check next candle
        </span>
      </div>
    </div>
  )
}
