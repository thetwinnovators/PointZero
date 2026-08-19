// src/flow-trade/v2/AutopilotReadiness.jsx
//
// "When will autopilot place real paper trades again, and what is it waiting
// for?"
//
// Shadow mode is deliberate — a setup trades only once its own record clears
// the ladder — but the ladder was invisible. A quiet autopilot and a broken one
// looked identical, and nothing on screen distinguished "one more trade" from
// "a losing record that will never qualify". Those call for opposite responses:
// wait, or retire the setup.
//
// Every number here comes from /flow-trade/autopilot-readiness, which runs the
// scorecard's own gate constants. Nothing is recomputed in the browser, so this
// panel cannot report "ready" while the engine still refuses to trade.

import { useEffect, useState } from 'react'
import { ShieldCheck, ShieldAlert, Clock, TrendingDown, AlertTriangle, ChevronDown, ChevronRight, Check } from 'lucide-react'
import { useT } from './ui.jsx'
import { flowTradeApi } from '../api.js'

const REFRESH_MS = 60_000


/**
 * Cleared, or how far off.
 *
 * A filled tick means the lane is placing real trades. Everything else gets a
 * ring, and the ring is deliberately not a countdown: it fills with closed
 * trades only while evidence is the single thing missing. When expectancy or
 * drawdown is the blocker, it reports gates passed instead — those can move
 * either way, and a ring creeping toward full while a losing lane drifts
 * further from qualifying would be the opposite of the truth.
 */
function GateMark({ ready, progress = 0, basis = 'gates', gatesPassed = 0, gatesTotal = 3, losing = false, blocked = false }) {
  if (blocked) {
    // No ring: the drawdown high-water mark only rises, so this lane has no
    // path back to the bar. A partial ring would imply one.
    return (
      <span
        className="grid place-items-center rounded-full flex-shrink-0"
        style={{ width: 22, height: 22, background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.4)' }}
        title="Cannot qualify — drawdown ceiling is a one-way gate"
        aria-label="Permanently blocked"
      >
        <span style={{ width: 9, height: 1.5, background: '#f87171', borderRadius: 1 }} />
      </span>
    )
  }
  if (ready) {
    return (
      <span
        className="grid place-items-center rounded-full flex-shrink-0"
        style={{ width: 22, height: 22, background: 'rgba(45,212,191,0.18)', border: '1px solid rgba(45,212,191,0.45)' }}
        title="Cleared — placing real paper trades"
        aria-label="Cleared"
      >
        <Check size={13} strokeWidth={3} style={{ color: '#2dd4bf' }} />
      </span>
    )
  }
  const R = 9, C = 2 * Math.PI * R
  const pct = Math.max(0, Math.min(1, progress))
  const stroke = losing ? '#f87171' : '#818cf8'
  const label = basis === 'samples'
    ? `${Math.round(pct * 100)}% of the trades needed`
    : `${gatesPassed} of ${gatesTotal} requirements met`
  return (
    <span className="relative grid place-items-center flex-shrink-0" style={{ width: 22, height: 22 }} title={label} aria-label={label}>
      <svg width="22" height="22" viewBox="0 0 22 22">
        <circle cx="11" cy="11" r={R} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
        {pct > 0 && (
          <circle
            cx="11" cy="11" r={R} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round"
            strokeDasharray={`${C * pct} ${C}`} transform="rotate(-90 11 11)"
          />
        )}
      </svg>
    </span>
  )
}

export function AutopilotReadiness({ defaultOpen = false }) {
  const T = useT()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [open, setOpen] = useState(defaultOpen)

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const j = await flowTradeApi.getAutopilotReadiness()
        if (alive) { setData(j); setError(null) }
      } catch (e) {
        // A failed fetch must not render as "nothing is ready" — that is a
        // statement about the engine, and we would not have heard from it.
        if (alive) setError(e?.message ?? String(e))
      }
    }
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => { alive = false; clearInterval(t) }
  }, [])

  if (error) {
    return (
      <Shell T={T} tone="warn">
        <div className="flex items-start gap-2.5">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" style={{ color: '#f59e0b' }} />
          <div>
            <div className="text-[13px] font-semibold" style={{ color: T.fgPrimary }}>
              Autopilot status unavailable
            </div>
            <div className="text-[11.5px] mt-0.5" style={{ color: T.fgSecondary }}>
              Could not reach the trading daemon — {error}. This is not the same as
              &ldquo;nothing is ready&rdquo;; the engine has not been asked.
            </div>
          </div>
        </div>
      </Shell>
    )
  }

  if (!data) return null

  const { placingRealTrades, readyLanes, totalLanes, gate, halts, blocked, nearest = [], note } = data
  const haltReason = halts?.killSwitch ? 'Kill switch is on'
    : halts?.dailyLossBlocked ? 'Daily loss limit reached'
    : halts?.consecLossBlocked ? 'Consecutive-loss limit reached'
    : null

  return (
    <Shell T={T} tone={placingRealTrades ? 'ok' : 'info'}>
      <div className="flex items-start gap-2.5">
        {placingRealTrades
          ? <ShieldCheck size={15} className="mt-0.5 flex-shrink-0" style={{ color: T.success }} />
          : <ShieldAlert size={15} className="mt-0.5 flex-shrink-0" style={{ color: '#818cf8' }} />}

        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold" style={{ color: T.fgPrimary }}>
            {placingRealTrades
              ? `Auto-trading live — ${readyLanes} of ${totalLanes} setups cleared`
              : 'Shadow trading only — no setup has cleared the bar yet'}
          </div>

          {/* An account-level halt outranks every setup, so it is said first:
              otherwise a cleared setup that still cannot trade looks broken. */}
          {haltReason && (
            <div className="text-[11.5px] mt-1 font-medium" style={{ color: '#f59e0b' }}>
              {haltReason} — nothing will place until this clears, cleared setups included.
            </div>
          )}

          <div className="text-[11.5px] mt-1 leading-relaxed" style={{ color: T.fgSecondary }}>
            A setup starts placing real paper trades once its own record passes all three:{' '}
            <strong style={{ color: T.fgPrimary }}>{gate.minSample}+ closed trades</strong>,{' '}
            <strong style={{ color: T.fgPrimary }}>expectancy ≥ {gate.minExpectancyR}R</strong>, and{' '}
            <strong style={{ color: T.fgPrimary }}>drawdown ≤ {gate.maxDDR}R</strong>. Each
            strategy × regime × symbol-group earns this separately.
          </div>

          {/* The aggregate tells you which KIND of wait this is. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px]" style={{ color: T.fgSecondary }}>
            {blocked.needSamples > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock size={11} /> {blocked.needSamples} still gathering evidence
              </span>
            )}
            {blocked.needExpectancy > 0 && (
              <span className="inline-flex items-center gap-1">
                <TrendingDown size={11} /> {blocked.needExpectancy} not yet profitable enough
              </span>
            )}
            {blocked.needDrawdown > 0 && (
              <span className="inline-flex items-center gap-1" style={{ color: '#f87171' }}>
                <AlertTriangle size={11} /> {blocked.needDrawdown} permanently blocked by drawdown
              </span>
            )}
            {blocked.disabled > 0 && (
              <span className="inline-flex items-center gap-1" style={{ color: '#f87171' }}>
                {blocked.disabled} disabled — needs manual re-enable
              </span>
            )}
          </div>

          {/* Counts ready lanes too — a fully-cleared board would otherwise
              hide the list that proves it. */}
          {(nearest.length > 0 || (data.ready ?? []).length > 0) && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="mt-2 inline-flex items-center gap-1 text-[11px] transition-colors"
              style={{ color: '#818cf8' }}
              aria-expanded={open}
            >
              {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              {open ? 'Hide' : 'Show'} each setup's status
            </button>
          )}

          {open && (
            <div className="mt-2 flex flex-col gap-1.5">
              {[...(data.ready ?? []).map((l) => ({ ...l, isReady: true })),
                ...nearest.map((l) => ({ ...l, isReady: false }))].map((l, i) => (
                <div
                  key={`${l.strategy}|${l.regime}|${l.bucket}|${i}`}
                  className="rounded-md px-2.5 py-2 text-[11px] flex items-start gap-2.5"
                  style={l.isReady ? {
                    // Cleared lanes read as cleared at a glance, before any text
                    // is parsed — the gradient carries the state, the tick
                    // confirms it.
                    background: 'linear-gradient(90deg, rgba(45,212,191,0.16) 0%, rgba(45,212,191,0.05) 55%, rgba(45,212,191,0.02) 100%)',
                    border: '0.5px solid rgba(45,212,191,0.35)',
                  } : {
                    background: 'rgba(255,255,255,0.03)',
                    border: `0.5px solid ${T.borderDefault}`,
                  }}
                >
                  <GateMark
                    ready={l.isReady}
                    progress={l.progress}
                    basis={l.progressBasis}
                    gatesPassed={l.gatesPassed}
                    gatesTotal={l.gatesTotal}
                    losing={l.losingRecord}
                    blocked={l.permanentlyBlocked}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: T.fgPrimary }}>
                        {l.strategy} · {l.regime} · {l.bucket}
                      </span>
                      <span style={{ color: l.expectancyR >= gate.minExpectancyR ? T.success : T.danger }}>
                        {l.expectancyR >= 0 ? '+' : ''}{l.expectancyR}R over {l.samples}
                      </span>
                    </div>
                    <div className="mt-0.5" style={{ color: T.fgSecondary }}>
                      {l.isReady ? (
                        <span style={{ color: T.success }}>Cleared — placing real paper trades.</span>
                      ) : (
                        <>
                          Needs: {l.needs.join(' · ')}
                          {/* Enough evidence and still losing is not "nearly there" —
                              more trades at a losing average move it further away. */}
                          {l.losingRecord && !l.permanentlyBlocked && (
                            <span style={{ color: '#f87171' }}> — record is losing, more trades will not fix this on their own</span>
                          )}
                          {l.permanentlyBlocked && (
                            <span style={{ color: '#f87171' }}> — the drawdown high-water mark never falls, so trading well cannot clear this</span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* A trade count is not a date, and must not be read as one. */}
          {note && (
            <div className="text-[10.5px] mt-2 italic" style={{ color: T.fgTertiary }}>
              {note}
            </div>
          )}
        </div>
      </div>
    </Shell>
  )
}

function Shell({ T, tone, children }) {
  const bg = tone === 'ok' ? 'rgba(45,212,191,0.06)'
    : tone === 'warn' ? 'rgba(245,158,11,0.06)'
    : 'rgba(129,140,248,0.06)'
  const border = tone === 'ok' ? 'rgba(45,212,191,0.2)'
    : tone === 'warn' ? 'rgba(245,158,11,0.2)'
    : 'rgba(129,140,248,0.2)'
  return (
    <div className="rounded-lg px-4 py-3" style={{ background: bg, border: `0.5px solid ${border}` }}>
      {children}
    </div>
  )
}


/**
 * The Autopilot tab.
 *
 * As a Dashboard banner this had to stay small, so the lane detail hid behind a
 * disclosure and the question "what is it waiting for" needed a click to answer.
 * On its own tab there is room to show it open, which is the point of the page.
 */
export function AutopilotReadinessScreen() {
  const T = useT()
  return (
    <div className="p-4 flex flex-col gap-4">
      <div>
        <h2 className="text-[15px] font-semibold" style={{ color: T.fgPrimary }}>
          Autopilot readiness
        </h2>
        <p className="text-[11.5px] mt-1 max-w-2xl leading-relaxed" style={{ color: T.fgSecondary }}>
          Autopilot places real paper trades only for setups that have earned it. Every
          other signal is still taken — as a shadow trade that costs nothing and feeds the
          record below. This page shows which setups have cleared the bar, and for the
          rest, exactly what is missing.
        </p>
      </div>
      <AutopilotReadiness defaultOpen />
    </div>
  )
}

export default AutopilotReadiness
