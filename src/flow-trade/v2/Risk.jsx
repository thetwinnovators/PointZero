// src/flow-trade/v2/Risk.jsx
// §6.3 — Risk — account-level exposure, limits, open positions, P&L
import { AlertTriangle, CheckCircle2, TrendingUp, TrendingDown } from 'lucide-react'
import { T, MetricCard, SectionLabel } from './ui.jsx'
import { MOCK_POSITIONS, MOCK_RISK } from './mock.js'

// ── Position row in the DataTable ─────────────────────────────────────────────
function PositionRow({ pos }) {
  const isLong      = pos.direction === 'long'
  const dirColor    = isLong ? T.long : T.short
  const Icon        = isLong ? TrendingUp : TrendingDown
  const plPositive  = pos.pl >= 0
  const distToStop  = Math.abs(pos.current - pos.stopLevel).toFixed(2)
  const pastStop    = isLong ? pos.current < pos.stopLevel : pos.current > pos.stopLevel
  return (
    <tr
      style={{
        borderBottom: `0.5px solid ${T.borderDefault}`,
        background: pastStop ? 'rgba(248,113,113,0.06)' : 'transparent',
      }}
    >
      {/* Symbol + direction */}
      <td className="py-3 px-4">
        <div className="flex items-center gap-2">
          <span style={{ fontSize: 14, fontWeight: 500, color: T.fgPrimary, fontFamily: 'monospace' }}>{pos.symbol}</span>
          <Icon size={11} style={{ color: dirColor, flexShrink: 0 }} />
          <span style={{ fontSize: 10, fontWeight: 500, color: dirColor }}>{pos.direction}</span>
          {pastStop && <AlertTriangle size={11} style={{ color: T.danger }} />}
        </div>
      </td>

      {/* Entry → Current */}
      <td className="py-3 px-4">
        <span style={{ fontSize: 12, fontFamily: 'monospace', color: T.fgTertiary }}>${pos.entry.toFixed(2)}</span>
        <span style={{ fontSize: 11, color: T.fgTertiary, margin: '0 4px' }}>→</span>
        <span style={{ fontSize: 12, fontFamily: 'monospace', color: T.fgPrimary }}>${pos.current.toFixed(2)}</span>
      </td>

      {/* Unrealized P&L */}
      <td className="py-3 px-4">
        <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 500, color: plPositive ? T.success : T.danger }}>
          {plPositive ? '+' : ''}${pos.pl.toFixed(2)}
        </span>
        <span style={{ fontSize: 10, color: plPositive ? T.success : T.danger, marginLeft: 4 }}>
          ({plPositive ? '+' : ''}{pos.plPct.toFixed(2)}%)
        </span>
      </td>

      {/* Distance to stop */}
      <td className="py-3 px-4">
        <span style={{ fontSize: 12, fontFamily: 'monospace', color: pastStop ? T.danger : T.fgSecondary }}>
          ${distToStop}
        </span>
        {pastStop && (
          <span style={{ fontSize: 9, color: T.danger, marginLeft: 5, fontWeight: 600, textTransform: 'uppercase' }}>PAST STOP</span>
        )}
      </td>

      {/* Bracket status */}
      <td className="py-3 px-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1">
            <span className="w-1 h-1 rounded-full" style={{ background: T.success, flexShrink: 0 }} />
            <span style={{ fontSize: 10, color: T.fgTertiary }}>Entry filled</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1 h-1 rounded-full" style={{ background: T.warning, flexShrink: 0 }} />
            <span style={{ fontSize: 10, color: T.fgTertiary }}>Stop @ ${pos.stopLevel.toFixed(2)}</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1 h-1 rounded-full" style={{ background: T.warning, flexShrink: 0 }} />
            <span style={{ fontSize: 10, color: T.fgTertiary }}>Target @ ${pos.targetLevel.toFixed(2)}</span>
          </div>
        </div>
      </td>
    </tr>
  )
}

// ── Per-trade risk model ──────────────────────────────────────────────────────
function RiskModel() {
  return (
    <div
      className="rounded-lg p-4 space-y-2"
      style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
    >
      <SectionLabel>Per-trade risk model</SectionLabel>
      <div style={{ fontSize: 12, color: T.fgTertiary, lineHeight: 1.65 }}>
        Size = <span style={{ fontFamily: 'monospace', color: T.fgSecondary }}>risk$ ÷ stop-distance</span>{' '}
        where risk$ = equity × 1%.{' '}
        A wider stop means fewer shares — the position size adjusts automatically so every trade risks the same dollar amount.
      </div>
      <div className="grid grid-cols-2 gap-3 pt-1">
        {[
          { label: 'Equity at risk / trade', value: '$284', sub: '1% of $28,420' },
          { label: 'Max positions',          value: '3',    sub: 'currently 2 open' },
          { label: 'Daily loss limit',       value: '$568', sub: '2% of equity' },
          { label: 'Implied max losing days',value: '2',    sub: 'limit ÷ per-trade risk' },
        ].map(({ label, value, sub }) => (
          <div key={label} className="rounded-lg p-3" style={{ background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}>
            <div style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>{label}</div>
            <div style={{ fontSize: 16, fontWeight: 500, fontFamily: 'monospace', color: T.fgPrimary }}>{value}</div>
            <div style={{ fontSize: 10, color: T.fgTertiary }}>{sub}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Risk screen ───────────────────────────────────────────────────────────────
export function Risk() {
  const r = MOCK_RISK
  const plLimitUsed = Math.abs(r.dailyPL) / r.dailyLossLimit

  return (
    <div className="flex flex-col h-full overflow-y-auto p-5 gap-5">
      {/* Header */}
      <div>
        <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Risk</h2>
        <p style={{ fontSize: 12, color: T.fgTertiary }}>Account-level exposure, open positions, and circuit-breaker state.</p>
      </div>

      {/* Metric cards row */}
      <div className="flex gap-3 flex-wrap">
        <MetricCard
          label="Equity"
          value={`$${r.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          sub="Paper account"
        />
        <MetricCard
          label="Daily P&L"
          value={`${r.dailyPL >= 0 ? '+' : ''}$${r.dailyPL.toFixed(2)}`}
          sub={`vs −$${r.dailyLossLimit.toFixed(0)} limit (${(plLimitUsed * 100).toFixed(0)}% used)`}
          valueColor={r.dailyPL >= 0 ? T.success : T.danger}
          progress={plLimitUsed}
        />
        <MetricCard
          label="Open positions"
          value={`${r.openPositions}/${r.maxPositions}`}
          sub={`${r.maxPositions - r.openPositions} slot${r.maxPositions - r.openPositions !== 1 ? 's' : ''} available`}
        />
        <MetricCard
          label="Total exposure"
          value={`${r.totalExposure.toFixed(1)}%`}
          sub="of equity in open trades"
        />
      </div>

      {/* Open positions table */}
      <div>
        <SectionLabel>Open positions</SectionLabel>
        {MOCK_POSITIONS.length > 0 ? (
          <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
            <table className="w-full" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: T.bgTertiary }}>
                  {['Symbol / dir.', 'Entry → current', 'Unrealized P&L', 'Dist. to stop', 'Bracket status'].map(h => (
                    <th key={h} className="py-2 px-4 text-left" style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MOCK_POSITIONS.map(p => <PositionRow key={p.symbol} pos={p} />)}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-lg p-6 text-center" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
            <span style={{ fontSize: 13, color: T.fgTertiary }}>No open positions.</span>
          </div>
        )}
      </div>

      {/* Circuit breaker panel */}
      <div
        className="rounded-lg p-4 flex items-start gap-3"
        style={{
          background: r.circuitBreakerTripped ? 'rgba(248,113,113,0.08)' : 'rgba(45,212,191,0.05)',
          border: `0.5px solid ${r.circuitBreakerTripped ? 'rgba(248,113,113,0.25)' : 'rgba(45,212,191,0.18)'}`,
        }}
      >
        {r.circuitBreakerTripped
          ? <AlertTriangle size={16} style={{ color: T.danger, flexShrink: 0, marginTop: 1 }} />
          : <CheckCircle2  size={16} style={{ color: T.success, flexShrink: 0, marginTop: 1 }} />
        }
        <div>
          <div style={{ fontSize: 13, fontWeight: 500, color: r.circuitBreakerTripped ? T.danger : T.success, marginBottom: 2 }}>
            {r.circuitBreakerTripped ? 'Circuit breaker tripped — trading halted' : 'Circuit breaker: armed and monitoring'}
          </div>
          <div style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.55 }}>
            {r.circuitBreakerTripped
              ? 'Daily loss limit of $568 reached. No new positions until manual reset or next session open.'
              : `Daily loss limit $${r.dailyLossLimit.toFixed(0)} · ${(plLimitUsed * 100).toFixed(0)}% consumed · resets at market close.`
            }
          </div>
        </div>
      </div>

      {/* Per-trade risk model */}
      <RiskModel />
    </div>
  )
}
