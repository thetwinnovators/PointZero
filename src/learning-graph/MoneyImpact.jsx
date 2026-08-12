// src/learning-graph/MoneyImpact.jsx
//
// "Money impact" — replaces the Local storage donut, which reported 0% of a
// 5.5 GB quota and could never say anything else.
//
// This slot answers the only two questions that make the app worth running:
// is it saving me money, and is it making me money? Both halves are drawn
// from real records, and where a number is paper, an estimate, or simply not
// known, it says so on the face of the panel. A money figure that flatters is
// worse than no money figure at all.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  PiggyBank, TrendingUp, TrendingDown, AlertTriangle, RefreshCw,
  ArrowRight, Cpu, Wallet, Telescope,
} from 'lucide-react'
import { flowTradeApi } from '../flow-trade/api.js'

const money = (n) => {
  if (n == null || !Number.isFinite(n)) return '—'
  const sign = n < 0 ? '−' : ''
  const v = Math.abs(n)
  return `${sign}$${v >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : v.toFixed(2)}`
}

/**
 * What the same local-model work would have cost on a hosted API.
 *
 * The rate is stated on screen because an unlabelled "you saved $X" built on a
 * private assumption is a made-up number wearing a dollar sign.
 */
const CLOUD_RATE_PER_CALL = 0.012   // ≈ mid-size hosted model, few-thousand-token call

function Row({ icon: Icon, label, value, detail, tone, to }) {
  const body = (
    <div className="flex items-start gap-2.5 py-2">
      <Icon size={13} className="flex-shrink-0 mt-0.5" style={{ color: tone }} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <span className="text-[12px] text-white/80">{label}</span>
        {detail && <span className="text-[10.5px] text-white/35 block leading-relaxed mt-0.5">{detail}</span>}
      </div>
      <span className="text-[13.5px] font-semibold tabular-nums flex-shrink-0" style={{ color: tone }}>{value}</span>
    </div>
  )
  return to ? <Link to={to} className="block hover:bg-white/[0.02] rounded-lg -mx-1 px-1 transition-colors">{body}</Link> : body
}

export default function MoneyImpact() {
  const [state, setState] = useState('loading')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setState('loading')
    Promise.allSettled([
      flowTradeApi.getPositions(),
      flowTradeApi.getStatus(),
    ]).then(([pos, status]) => {
      if (pos.status !== 'fulfilled') {
        setError(pos.reason?.message ?? 'daemon unavailable')
        setState('error')
        return
      }
      const positions = Array.isArray(pos.value) ? pos.value : (pos.value?.positions ?? [])
      const closed = positions.filter((p) => p.pnl != null)
      const realised = closed.reduce((s, p) => s + Number(p.pnl ?? 0), 0)
      const wins = closed.filter((p) => Number(p.pnl) > 0).length
      setData({
        closedCount: closed.length,
        realised,
        wins,
        openCount: positions.filter((p) => p.status === 'open').length,
        environment: status.status === 'fulfilled' ? (status.value?.environment ?? 'paper') : 'paper',
      })
      setState('ok')
    })
  }, [])

  useEffect(() => { load() }, [load])

  // Local-model usage is a genuine avoided cost, but only if it is counted
  // rather than guessed. Until a call ledger exists this stays absent instead
  // of inventing a figure.
  const llmCalls = null

  const earning = data?.realised ?? null
  const earningTone = earning == null ? 'rgba(255,255,255,0.45)' : earning >= 0 ? '#34d399' : '#fb7185'
  const isPaper = (data?.environment ?? 'paper') !== 'live'

  const headline = (() => {
    if (state === 'error') return 'Can’t read the trading record right now.'
    if (state === 'loading') return 'Checking…'
    if (!data?.closedCount) return 'No closed trades yet, so there is no money result to report.'
    const verb = earning >= 0 ? 'ahead' : 'down'
    return `${isPaper ? 'On paper, ' : ''}Flow Trade is ${verb} ${money(Math.abs(earning))} across ${data.closedCount} closed trades.`
  })()

  return (
    <div className="glass-panel p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[13px] font-semibold inline-flex items-center gap-1.5">
          <Wallet size={13} className="text-emerald-300/70" aria-hidden="true" />
          Money impact
        </h2>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-[color:var(--color-text-tertiary)]">what it saves · what it earns</span>
          <button onClick={load} title="Recheck" className="p-1 rounded text-white/30 hover:text-white/70">
            <RefreshCw size={10} className={state === 'loading' ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="text-[12.5px] leading-relaxed mb-1" style={{ color: earningTone }}>{headline}</p>

      {/* Paper is not money. Saying so once, plainly, beats a footnote nobody
          reads — and this number is currently a loss. */}
      {isPaper && data?.closedCount > 0 && (
        <p className="text-[11px] text-white/40 leading-relaxed mb-3">
          This is simulated money. Nothing here has touched your balance, and a paper loss is
          the cheapest possible place to find out a strategy does not work.
        </p>
      )}

      {state === 'ok' && (
        <div className="divide-y" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
          <Row
            icon={earning >= 0 ? TrendingUp : TrendingDown}
            label={isPaper ? 'Paper result, all closed trades' : 'Realised result'}
            value={money(earning)}
            detail={`${data.wins} of ${data.closedCount} closed profitably${data.openCount ? ` · ${data.openCount} open` : ''}`}
            tone={earningTone}
            to="/flow-trade?tab=journal"
          />

          <Row
            icon={Telescope}
            label="Opportunities in flight"
            value="Venture Flow"
            detail="Ideas scored for build-worthiness before you spend time on them"
            tone="#a78bfa"
            to="/venture-flow"
          />

          <Row
            icon={PiggyBank}
            label="Spending you could cut"
            value="Money Flow"
            detail="Recurring charges and habits, from your imported transactions"
            tone="#7dd3fc"
            to="/money-flow"
          />

          {/* Only shown once there is something real to count. */}
          {llmCalls != null && (
            <Row
              icon={Cpu}
              label="Avoided AI subscription cost"
              value={money(llmCalls * CLOUD_RATE_PER_CALL)}
              detail={`${llmCalls} local model runs · estimated at $${CLOUD_RATE_PER_CALL.toFixed(3)} per hosted call`}
              tone="#34d399"
            />
          )}
        </div>
      )}

      {state === 'ok' && llmCalls == null && (
        <p className="text-[10.5px] text-white/25 leading-relaxed mt-2">
          FlowAgent runs its model locally, so there is no per-call bill. That saving is not shown
          as a figure because nothing counts the runs yet — an estimate with no measurement behind
          it would just be a number with a dollar sign on it.
        </p>
      )}

      {state === 'error' && (
        <div className="rounded-lg px-3 py-2 flex items-start gap-2 mt-1"
             style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.2)' }}>
          <AlertTriangle size={11} className="text-amber-300/70 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <span className="text-[11px] text-white/55 leading-relaxed">
            The trading record lives on the daemon and it is not reachable ({error}). No result is
            being reported because none can be read — not because there isn’t one.
          </span>
        </div>
      )}

      <Link
        to="/flow-trade?tab=strategies"
        className="mt-3 flex items-center gap-1.5 text-[11px] text-white/30 hover:text-white/60 transition-colors"
      >
        See which strategies earned their place
        <ArrowRight size={10} aria-hidden="true" />
      </Link>
    </div>
  )
}
