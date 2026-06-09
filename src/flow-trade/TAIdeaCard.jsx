// src/flow-trade/TAIdeaCard.jsx
import { useState } from 'react'
import { ShieldCheck, TrendingUp, TrendingDown, Clock, CheckCircle2, XCircle } from 'lucide-react'
import { approveTrade } from './ai/taAgentController.js'
import { removeFromApprovalQueue } from './ai/taStore.js'

const PROTOCOL_LABEL = { A: 'True Breakout', B: 'Fakeout Reversal', C: 'Continuation', D: 'Liquidity Hunt' }
const SCORE_COLOR = { 5: 'text-emerald-400', 4: 'text-teal-400', 3: 'text-amber-400', 2: 'text-orange-400', 1: 'text-rose-400' }

function execTime(at) {
  try { return new Date(at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) }
  catch { return '' }
}

export function TAIdeaCard({ idea, mode }) {
  const [status, setStatus] = useState(null) // null | 'approving' | 'placed' | 'vetoed'
  const [vetoReason, setVetoReason] = useState('')

  // ── Normalize field names ───────────────────────────────────────────────────
  // analyzeSymbol() returns LLM field names; TAIdeaCard was built against a
  // different display schema. Handle both shapes with fallbacks.
  const tp          = idea.plan ?? idea.tradePlan
  const direction   = idea.direction ?? idea.tradePlan?.side ?? null
  const score       = idea.score ?? idea.confluenceScore ?? 0
  const protocol    = idea.protocol ?? idea.protocolMatched
  const verdictType = idea.verdict_type ?? (tp ? 'TRADE' : 'WATCH')
  const structure   = idea.structure ?? idea.marketStructure
  const candleText  = idea.entry_candle ?? idea.candleBehavior
  const rejDetail   = idea.rejection_detail ?? idea.verdict

  // Trendline summary — handle both legacy object shape and LLM string
  const tl = idea.trendline
  const trendlineStr = tl && typeof tl === 'object'
    ? `${tl.type} · ${tl.basis} · ${tl.anchors}anc · ${tl.touches}tch`
    : (idea.trendlineValidity ?? '—')

  // Confluence summary — handle legacy boolean shape and LLM matrix
  const cf = idea.confluence
  const cm = idea.confluenceMatrix
  let confluenceStr
  if (cf) {
    const sweepStr = cf.liquidity_sweep ? 'sweep ✓' : 'no sweep'
    const fvgMit   = cf.fvg != null ? (cf.fvg.mitigated ? 'FVG mitigated' : 'FVG unmitigated') : 'FVG none'
    confluenceStr  = `${sweepStr} · ${fvgMit}`
  } else if (cm) {
    const parts   = [cm.supportResistance, cm.fvgPresence].filter(Boolean)
    confluenceStr = parts.length ? parts.join(' · ') : 'no sweep · FVG none'
  } else {
    confluenceStr = 'no sweep · FVG none'
  }

  async function handleApprove() {
    setStatus('approving')
    const result = await approveTrade(idea)
    if (result.placed) {
      removeFromApprovalQueue(idea.tradePlan?.clientOrderId ?? idea.clientOrderId)
      setStatus('placed')
    } else {
      setVetoReason(result.reason)
      setStatus('vetoed')
    }
  }

  function handleDismiss() {
    removeFromApprovalQueue(idea.tradePlan?.clientOrderId ?? idea.clientOrderId)
  }

  const scoreColor = SCORE_COLOR[score] ?? 'text-white/50'
  const isLong = direction?.toUpperCase() === 'LONG'
  // Money-card accent: teal = long, magenta = short, indigo = analysis-only (no plan).
  const accent = !tp ? '#6366f1' : isLong ? '#2dd4bf' : '#d946ef'
  const exec = idea.execution

  return (
    <div
      className="glass-panel relative overflow-hidden rounded-lg p-4 transition-all hover:brightness-110 hover:shadow-[0_8px_40px_rgba(0,0,0,0.45)]"
      style={{ backgroundImage: `radial-gradient(90% 72% at 0% 0%, ${accent}1f, ${accent}00 55%), linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0) 62%)` }}
    >
      <div className="flex gap-3">
        {/* Directional accent bar (money-card concept) */}
        <span aria-hidden="true" className="w-0.5 shrink-0 self-stretch rounded-full" style={{ background: accent }} />

        <div className="min-w-0 flex-1 space-y-2.5">
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-white/40">AI Trendline</span>
              <span className="text-[12px] font-semibold text-white">{idea.symbol}</span>
              {direction
                ? isLong
                  ? <TrendingUp size={13} className="text-teal-400" />
                  : <TrendingDown size={13} className="text-rose-400" />
                : null}
              <span className={`text-[10px] font-semibold uppercase ${isLong ? 'text-teal-400' : 'text-rose-400'}`}>
                {direction?.toLowerCase() ?? '—'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={`text-[11px] font-bold ${scoreColor}`}>
                {verdictType === 'TRADE' || score > 0 ? `${score}/5` : '—'}
              </span>
              <span className="text-[10px] text-white/30">·</span>
              <span className="text-[10px] text-white/50">Protocol {protocol}</span>
              {protocol && protocol !== 'NONE' && protocol !== 'none' && (
                <span className="text-[9px] text-white/30">({PROTOCOL_LABEL[protocol]})</span>
              )}
            </div>
          </div>

          {/* Analysis — aligned label/value rows for scannability */}
          <div className="space-y-1.5 text-[11px] leading-relaxed">
            {[
              ['Structure',  structure],
              ['Trendline',  trendlineStr],
              ['Confluence', confluenceStr],
              ['Candle',     candleText],
            ].map(([label, value]) => (
              <div key={label} className="flex gap-2">
                <span className="w-[64px] shrink-0 text-[9px] font-semibold uppercase tracking-wider text-white/30 pt-px">{label}</span>
                <span className="flex-1 min-w-0 text-white/65">{value}</span>
              </div>
            ))}
          </div>

          {/* Rejection — shown when not a TRADE card */}
          {verdictType !== 'TRADE' && (
            <div className="rounded-md border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-semibold uppercase tracking-wider text-white/30">
                  {idea.failed_gate ? `${idea.failed_gate} ·` : ''} {verdictType}
                </span>
              </div>
              {rejDetail && (
                <p className="text-[11px] leading-relaxed text-rose-400/80">{rejDetail}</p>
              )}
              {idea.score_breakdown?.length > 0 && (
                <p className="text-[10px] text-white/30">
                  Conditions met: {idea.score_breakdown.join(' · ')}
                </p>
              )}
            </div>
          )}

          {/* Trade plan — Entry / Stop / Target as labeled columns */}
          {tp && (
            <div className="pt-2 border-t border-white/[0.06]">
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-white/30">Entry</div>
                  <div className="font-mono text-white">${tp.entry?.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-white/30">Stop</div>
                  <div className="font-mono text-rose-400">${tp.stop?.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-white/30">Target</div>
                  <div className="font-mono text-teal-400">${tp.target?.toFixed(2)}</div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-white/40">
                <span>Shares <span className="text-white/60">{tp.shares}</span></span>
                <span>Exposure <span className="text-white/60">{tp.exposure_pct}%</span></span>
                <span>RR <span className="text-white/60">{tp.rr}×</span></span>
              </div>
            </div>
          )}

          {/* Mode-specific actions */}
          {mode === 'approval' && tp && (
            <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between gap-2">
              {status === null && (
                <>
                  <button
                    onClick={handleApprove}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors"
                    style={{ background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}
                  >
                    <ShieldCheck size={12} /> Approve →
                  </button>
                  <button
                    onClick={handleDismiss}
                    className="px-3 py-1.5 rounded-lg text-[11px] text-white/40 hover:text-white/70 transition-colors"
                  >
                    Dismiss
                  </button>
                </>
              )}
              {status === 'approving' && (
                <span className="text-[11px] text-white/40 animate-pulse">Placing order…</span>
              )}
              {status === 'placed' && (
                <span className="flex items-center gap-1 text-[11px] text-emerald-400">
                  <CheckCircle2 size={12} /> Placed ✓
                </span>
              )}
              {status === 'vetoed' && (
                <span className="flex items-center gap-1 text-[11px] text-rose-400">
                  <XCircle size={12} /> Vetoed: {vetoReason}
                </span>
              )}
            </div>
          )}

          {/* Autopilot — truthful execution status (placed / vetoed / error), not an optimistic guess */}
          {mode === 'autopilot' && tp && (
            <div className="pt-1 border-t border-white/[0.06] text-[10px]">
              {!exec && (
                <span className="text-white/30 flex items-center gap-1"><Clock size={10} /> Pending…</span>
              )}
              {exec?.status === 'placed' && (
                <span className="text-emerald-400 flex items-center gap-1"><CheckCircle2 size={11} /> Placed ✓ at {execTime(exec.at)}</span>
              )}
              {exec?.status === 'vetoed' && (
                <span className="text-amber-400 flex items-center gap-1"><XCircle size={11} /> Vetoed: {exec.reason}</span>
              )}
              {exec?.status === 'error' && (
                <span className="text-rose-400 flex items-center gap-1"><XCircle size={11} /> Error: {exec.reason}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
