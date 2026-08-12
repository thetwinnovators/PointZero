// src/learning-graph/MoneyImpact.jsx
//
// "Money impact" — the two questions that decide whether the app is worth
// running: is it saving me money, is it making me money.
//
// Today the answer to both is no, and the panel says so. An earlier version of
// this file listed "Opportunities in flight → Venture Flow" and "Spending you
// could cut → Money Flow", which were links dressed as value: one points at
// ideas that do not clear the user's bar, the other at a module that is not
// finished. A panel that implies progress it cannot evidence is the same
// failure as the empty one it replaced.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  TrendingUp, TrendingDown, AlertTriangle, RefreshCw, ArrowRight,
  Wallet, Target, Lightbulb, Flag, Activity,
} from 'lucide-react'
import { flowTradeApi } from '../flow-trade/api.js'
import { loadItems } from '../venture-flow/ventureFlowStorage.js'

const money = (n) => {
  if (n == null || !Number.isFinite(n)) return '—'
  const v = Math.abs(n)
  return `${n < 0 ? '−' : ''}$${v >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : v.toFixed(2)}`
}

// Mirrors the daemon's LTD_V5 gate, so "how close" here means the same thing
// the engine means when it decides whether a lane may place real orders.
const LTD = { minSample: 20, minExpectancyR: 0.05, maxDDR: 5 }

/**
 * The lane with the fewest blockers between it and real capital.
 *
 * `scorecard-effective` already returns the version-preferred row per lane —
 * the exact rows the gate acts on — so filtering by version here would discard
 * most of them and wrongly report that nothing is close.
 */
function closestLane(rows) {
  const live = rows.filter((r) => {
    if (r.status === 'disabled') return false
    // A lane with no R ledger reports expectancy 0.00, which looks like "one
    // blocker away" when it actually has no evidence at all. Exclude it rather
    // than let an absence of data masquerade as near-success.
    const hasR = (r.total_r ?? 0) !== 0 || (r.max_dd_r ?? 0) !== 0
    return (r.sample_size ?? 0) > 0 && hasR
  })

  let best = null
  for (const r of live) {
    const n = r.sample_size ?? 0
    const exp = n ? (r.total_r ?? 0) / n : 0
    const dd = r.max_dd_r ?? 0

    const blockers = []
    // Sample count is a waiting problem — time fixes it. Expectancy and
    // drawdown are edge problems, and no amount of patience fixes those, so
    // they are weighted far heavier when picking what is genuinely closest.
    let weight = 0
    if (n < LTD.minSample) { blockers.push(`${LTD.minSample - n} more trades`); weight += 1 }
    if (exp < LTD.minExpectancyR) { blockers.push(`its edge to turn positive (now ${exp.toFixed(2)}R)`); weight += 10 }
    if (dd > LTD.maxDDR) { blockers.push(`drawdown back under ${LTD.maxDDR}R (now ${dd.toFixed(1)}R, and it only ratchets up)`); weight += 20 }

    const cand = { name: `${r.strategy} · ${r.regime}`.replace(/_/g, ' '), blockers, weight, n, exp, dd }
    if (!best || cand.weight < best.weight || (cand.weight === best.weight && cand.n > best.n)) best = cand
  }
  return best
}

/** The three targets. Stated up front so every number below is read as
 *  distance-to-goal rather than as a bare fact. */
export const GOALS = {
  paperResult:  { target: 100_000, label: '+$100,000' },
  lanesLive:    { target: 1,       label: 'first strategy cleared' },
  ideasClearing:{ target: 1,       label: 'first idea at 85+' },
}

function Row({ icon: Icon, label, value, detail, tone, to, progress, target }) {
  const body = (
    <div className="flex items-start gap-2.5 py-2">
      <Icon size={13} className="flex-shrink-0 mt-0.5" style={{ color: tone }} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[12px] text-white/80">{label}</span>
          {target && <span className="text-[10px] text-white/25">target {target}</span>}
        </div>
        {detail && <span className="text-[10.5px] text-white/35 block leading-relaxed mt-0.5">{detail}</span>}
        {progress != null && (
          <div className="h-[3px] rounded-full overflow-hidden mt-1.5" style={{ background: 'rgba(255,255,255,0.06)' }}>
            <div className="h-full rounded-full"
                 style={{ width: `${Math.max(0, Math.min(100, progress * 100))}%`, background: tone }} />
          </div>
        )}
      </div>
      {value && <span className="text-[13px] font-semibold tabular-nums flex-shrink-0" style={{ color: tone }}>{value}</span>}
    </div>
  )
  return to ? <Link to={to} className="block hover:bg-white/[0.02] rounded-lg -mx-1 px-1 transition-colors">{body}</Link> : body
}

export default function MoneyImpact() {
  const [state, setState] = useState('loading')
  const [d, setD] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setState('loading')
    Promise.allSettled([
      flowTradeApi.getPositions(),
      flowTradeApi.getScorecardEffective().catch(() => flowTradeApi.getScorecard()),
      loadItems(),
      flowTradeApi.getShadowTrades ? flowTradeApi.getShadowTrades() : Promise.reject(new Error("no shadow endpoint")),
    ]).then(([pos, sc, items, shadows]) => {
      if (pos.status !== 'fulfilled') {
        setError(pos.reason?.message ?? 'daemon unavailable')
        setState('error')
        return
      }
      const positions = Array.isArray(pos.value) ? pos.value : (pos.value?.positions ?? [])
      const closed = positions.filter((p) => p.pnl != null)
      const rows = sc.status === 'fulfilled' ? (Array.isArray(sc.value) ? sc.value : (sc.value?.entries ?? [])) : []
      const ideas = items.status === 'fulfilled' ? (items.value ?? []) : []
      const scores = ideas.map((i) => i.compositeScore).filter((n) => typeof n === 'number')

      setD({
        closedCount: closed.length,
        realised: closed.reduce((s, p) => s + Number(p.pnl ?? 0), 0),
        wins: closed.filter((p) => Number(p.pnl) > 0).length,
        laneCount: rows.length,
        promoted: rows.filter((r) => r.status === 'limited' || r.status === 'full').length,
        closest: closestLane(rows),
        ideaCount: ideas.length,
        bestScore: scores.length ? Math.max(...scores) : null,
        above85: scores.filter((s) => s >= 85).length,
        resolvedThisWeek: shadows.status === 'fulfilled'
          ? (() => {
              const list = Array.isArray(shadows.value) ? shadows.value : (shadows.value?.trades ?? [])
              const cut = Date.now() - 7 * 86_400_000
              return list.filter((t) => t.closed_at && Date.parse(t.closed_at) >= cut).length
            })()
          : null,
      })
      setState('ok')
    })
  }, [])

  useEffect(() => { load() }, [load])

  const earning = d?.realised ?? null
  const tone = earning == null ? 'rgba(255,255,255,0.45)' : earning >= 0 ? '#34d399' : '#fb7185'
  const nothingWorking = d && d.promoted === 0 && d.above85 === 0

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

      {/* The verdict, not a hint of one. */}
      {state === 'ok' && (
        <p className="text-[12.5px] leading-relaxed mb-1" style={{ color: nothingWorking ? '#fb7185' : tone }}>
          {nothingWorking
            ? 'Neither goal is being served yet. Nothing here has made or saved you money.'
            : `Flow Trade is ${earning >= 0 ? 'ahead' : 'down'} ${money(Math.abs(earning))} across ${d.closedCount} closed trades.`}
        </p>
      )}

      {state === 'ok' && nothingWorking && (
        <p className="text-[11px] text-white/40 leading-relaxed mb-3">
          That is the honest position, and it is worth more than an encouraging one — you can act on it.
        </p>
      )}

      {state === 'ok' && (
        <div className="divide-y" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
          <Row
            icon={earning >= 0 ? TrendingUp : TrendingDown}
            label="Paper result"
            target={GOALS.paperResult.label}
            value={money(earning)}
            detail={earning < 0
              ? `${money(Math.abs(earning))} below zero, ${money(GOALS.paperResult.target - earning)} short of target · ${d.wins} of ${d.closedCount} closed profitably`
              : `${d.wins} of ${d.closedCount} closed profitably · simulated money, never your balance`}
            tone={tone}
            progress={earning > 0 ? earning / GOALS.paperResult.target : 0}
            to="/flow-trade?tab=journal"
          />

          <Row
            icon={Target}
            label="Strategies cleared to trade real capital"
            target={GOALS.lanesLive.label}
            value={`${d.promoted} / ${d.laneCount}`}
            detail={d.promoted === 0
              ? (d.closest
                  ? `Closest is ${d.closest.name} — needs ${d.closest.blockers.join(' and ')}.`
                  : 'No lane is close to clearing the validation ladder.')
              : 'Promoted lanes may place real orders at reduced size.'}
            tone={d.promoted === 0 ? '#fb7185' : '#34d399'}
            progress={Math.min(1, d.promoted / GOALS.lanesLive.target)}
            to="/flow-trade?tab=strategies"
          />

          <Row
            icon={Lightbulb}
            label="Ideas clearing 85"
            target={GOALS.ideasClearing.label}
            value={`${d.above85} / ${d.ideaCount}`}
            detail={d.above85 === 0 && d.bestScore != null
              ? `Best scores ${d.bestScore} — ${85 - d.bestScore} points short across ${d.ideaCount} ideas.`
              : 'Ideas scored above your threshold.'}
            tone={d.above85 === 0 ? '#fb7185' : '#34d399'}
            progress={d.above85 > 0 ? 1 : (d.bestScore ? Math.max(0, (d.bestScore - 50) / 35) : 0)}
            to="/venture-flow"
          />
        </div>
      )}

      {/* What is actually running toward these targets right now. Naming the
          count keeps it a fact rather than reassurance — 144 resolutions is
          real ladder progress; zero would have been worth knowing too. */}
      {state === 'ok' && d.resolvedThisWeek != null && (
        <div className="mt-3 rounded-lg px-3 py-2"
             style={{ background: 'rgba(52,211,153,0.05)', border: '1px solid rgba(52,211,153,0.18)' }}>
          <div className="flex items-center gap-1.5 mb-1">
            <Activity size={11} className="text-emerald-300/80" aria-hidden="true" />
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-emerald-300/80">
              Working on it now
            </span>
          </div>
          <p className="text-[11.5px] text-white/60 leading-relaxed">
            {d.resolvedThisWeek > 0
              ? `${d.resolvedThisWeek} shadow trades resolved in the last 7 days, each one evidence the ladder needs before any strategy can touch real capital.`
              : 'No shadow trades resolved in the last 7 days — the ladder is not advancing, so no lane is getting closer.'}
          </p>
        </div>
      )}

      {/* One action, chosen because it is the shortest path to the first lane
          that can actually trade — not a list of everything that could be done. */}
      {state === 'ok' && nothingWorking && d.closest && (
        <div className="mt-3 rounded-lg px-3 py-2"
             style={{ background: 'rgba(56,189,248,0.06)', border: '1px solid rgba(56,189,248,0.22)' }}>
          <div className="flex items-center gap-1.5 mb-1">
            <Flag size={11} className="text-sky-300/80" aria-hidden="true" />
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-sky-300/80">
              Highest-leverage next move
            </span>
          </div>
          <p className="text-[11.5px] text-white/65 leading-relaxed">
            Get <span className="text-white/85">{d.closest.name}</span> over the line — it needs{' '}
            {d.closest.blockers.join(' and ')}. Until one lane is promoted, the trading half of
            FlowAgent cannot earn anything, however good the research gets.
          </p>
        </div>
      )}

      {state === 'error' && (
        <div className="rounded-lg px-3 py-2 flex items-start gap-2 mt-1"
             style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.2)' }}>
          <AlertTriangle size={11} className="text-amber-300/70 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <span className="text-[11px] text-white/55 leading-relaxed">
            The record lives on the daemon and it is not reachable ({error}). No result is reported
            because none can be read — not because there isn’t one.
          </span>
        </div>
      )}

      <Link to="/flow-trade?tab=strategies"
            className="mt-3 flex items-center gap-1.5 text-[11px] text-white/30 hover:text-white/60 transition-colors">
        See the full validation ladder
        <ArrowRight size={10} aria-hidden="true" />
      </Link>
    </div>
  )
}
