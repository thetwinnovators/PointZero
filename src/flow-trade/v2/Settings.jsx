// src/flow-trade/v2/Settings.jsx
// §6.5 — Settings — AI mode, thresholds, data feeds, appearance, account
import { useState, useEffect } from 'react'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { T, useT, SectionLabel, Card } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'

// ── AI Mode selector ──────────────────────────────────────────────────────────
const AI_MODES = [
  { id: 'off',       label: 'Off',             consequence: 'Scanner is paused. No analysis.' },
  { id: 'analyst',   label: 'Analyst',         consequence: 'AI reads and scores setups. No orders placed.' },
  { id: 'approval',  label: 'Approval-gated',  consequence: 'AI finds setups; you approve each trade before it executes.' },
  { id: 'autopilot', label: 'Autopilot',       consequence: 'AI places trades automatically. No confirmation required.' },
]

function ModeCard({ mode, active, onSelect, isLast }) {
  const T = useT()
  return (
    <button
      onClick={() => onSelect(mode.id)}
      className="text-left w-full transition-all duration-150 flex gap-0"
      style={{
        background: active ? 'rgba(45,212,191,0.08)' : 'transparent',
        borderBottom: isLast ? 'none' : `0.5px solid ${T.borderDefault}`,
        padding: 0,
        border: 'none',
        borderBottom: isLast ? 'none' : `0.5px solid ${T.borderDefault}`,
        cursor: 'pointer',
      }}
    >
      {/* Teal left accent bar */}
      <span
        className="self-stretch flex-shrink-0 transition-colors duration-150"
        style={{ width: 2, background: active ? '#2dd4bf' : 'transparent' }}
      />
      <div className="flex-1 px-3 py-2.5">
        <div className="flex items-center justify-between mb-0.5">
          <span style={{ fontSize: 12, fontWeight: 500, color: active ? '#2dd4bf' : T.fgSecondary }}>
            {mode.label}
          </span>
          {active && <CheckCircle2 size={24} style={{ color: '#2dd4bf' }} />}
        </div>
        <span style={{ fontSize: 10, color: T.fgTertiary, lineHeight: 1.4 }}>{mode.consequence}</span>
      </div>
    </button>
  )
}

// ── Numeric setting row ───────────────────────────────────────────────────────
// Keeps local display state so the user can type freely.
// Calls onChange only on blur or Enter — avoids an API call per keystroke.
function NumericRow({ label, value, unit, helper, min, max, step, onChange }) {
  const T = useT()
  const [local, setLocal] = useState(value)
  useEffect(() => { setLocal(value) }, [value])

  const commit = () => {
    const parsed = parseFloat(local)
    if (isFinite(parsed) && parsed >= min && parsed <= max) onChange(parsed)
    else setLocal(value)
  }

  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>{label}</div>
        {helper && <div style={{ fontSize: 10, color: T.fgTertiary, marginTop: 2 }}>{helper}</div>}
      </div>
      <div className="flex items-center gap-1.5 flex-shrink-0">
        <input
          type="number"
          value={local}
          min={min}
          max={max}
          step={step}
          onChange={e => setLocal(e.target.value)}
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
          className="rounded-lg text-right outline-none"
          style={{ width: 72, padding: '6px 10px', fontSize: 13, fontFamily: 'monospace', color: T.fgPrimary, background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}
          onFocus={e => e.target.style.borderColor = T.borderStrong}
        />
        {unit && <span style={{ fontSize: 11, color: T.fgTertiary, flexShrink: 0, width: 24 }}>{unit}</span>}
      </div>
    </div>
  )
}

// ── Toggle row ────────────────────────────────────────────────────────────────
function ToggleRow({ label, helper, enabled, onChange }) {
  const T = useT()
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>{label}</div>
        {helper && <div style={{ fontSize: 10, color: T.fgTertiary, marginTop: 2 }}>{helper}</div>}
      </div>
      <button
        onClick={() => onChange(!enabled)}
        className="flex-shrink-0 rounded-full relative transition-colors duration-200"
        style={{ width: 36, height: 20, background: enabled ? 'rgba(45,212,191,0.50)' : 'rgba(255,255,255,0.12)', border: `0.5px solid ${enabled ? 'rgba(45,212,191,0.6)' : 'rgba(255,255,255,0.15)'}` }}
      >
        <span
          className="absolute top-0.5 rounded-full transition-transform duration-200"
          style={{ width: 16, height: 16, background: 'white', transform: enabled ? 'translateX(18px)' : 'translateX(2px)' }}
        />
      </button>
    </div>
  )
}

// ── Settings ──────────────────────────────────────────────────────────────────
export function Settings() {
  const T = useT()
  const { aiMode: mode, setAiMode, ftSettings, saveFtSettings } = useV2()
  const massiveKeySet = !!localStorage.getItem('ft:massiveApiKey')

  const { convictionThreshold, riskPerTradePct, maxOpenPositions, dailyLossLimitPct, scanCadenceMin, etfOnly } = ftSettings

  const misconfig  = riskPerTradePct >= dailyLossLimitPct
  const impliedMax = dailyLossLimitPct > 0 ? Math.floor(dailyLossLimitPct / riskPerTradePct) : '—'

  // Autopilot starts automated order placement — require an explicit confirm
  // step before committing, unlike the other (harmless) modes.
  const [confirmAutopilot, setConfirmAutopilot] = useState(false)
  const selectMode = (id) => {
    if (id === 'autopilot' && mode !== 'autopilot') { setConfirmAutopilot(true); return }
    setConfirmAutopilot(false)
    setAiMode(id)
  }

  return (
    <div className="p-5">
      {/* Header */}
      <div className="mb-5">
        <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Settings</h2>
        <p style={{ fontSize: 12, color: T.fgTertiary }}>Changes apply on the next scan unless noted. Consequential changes require confirmation.</p>
      </div>

      {/* ── 2-column layout: AI Mode (fixed left) + everything else (right) ── */}
      <div className="flex gap-5 items-start">

        {/* ── Left: AI Mode (fixed width) ── */}
        <div className="flex flex-col gap-3" style={{ width: 260, flexShrink: 0 }}>
          <SectionLabel>AI mode</SectionLabel>
          <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
            {AI_MODES.map((m, i) => (
              <ModeCard key={m.id} mode={m} active={mode === m.id} onSelect={selectMode} isLast={i === AI_MODES.length - 1} />
            ))}
          </div>

          {/* Confirmation gate — shown BEFORE autopilot is committed */}
          {confirmAutopilot && (
            <div className="flex flex-col gap-2 rounded-lg px-3 py-2.5" style={{ background: 'rgba(248,113,113,0.10)', border: '0.5px solid rgba(248,113,113,0.35)' }}>
              <div className="flex items-start gap-2">
                <AlertTriangle size={13} style={{ color: T.danger, marginTop: 1, flexShrink: 0 }} />
                <span style={{ fontSize: 12, color: T.danger, lineHeight: 1.55 }}>
                  <strong>Enable Autopilot?</strong> The AI will place trades automatically with no per-trade confirmation. Make sure your risk settings and kill switch are where you want them.
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => { setAiMode('autopilot'); setConfirmAutopilot(false) }}
                  style={{ fontSize: 11, fontWeight: 600, color: '#fff', background: T.danger, border: 'none', borderRadius: 4, padding: '5px 10px', cursor: 'pointer' }}
                >
                  Confirm — enable Autopilot
                </button>
                <button
                  onClick={() => setConfirmAutopilot(false)}
                  style={{ fontSize: 11, fontWeight: 500, color: T.fgSecondary, background: 'rgba(255,255,255,0.06)', border: `0.5px solid ${T.borderDefault}`, borderRadius: 4, padding: '5px 10px', cursor: 'pointer' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Active-state reminder once autopilot is on */}
          {mode === 'autopilot' && !confirmAutopilot && (
            <div className="flex items-start gap-2 rounded-lg px-3 py-2.5" style={{ background: 'rgba(248,113,113,0.08)', border: '0.5px solid rgba(248,113,113,0.25)' }}>
              <AlertTriangle size={13} style={{ color: T.danger, marginTop: 1, flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: T.danger, lineHeight: 1.55 }}>
                <strong>Autopilot is active</strong> — trades place automatically. Use the kill switch to halt.
              </span>
            </div>
          )}
        </div>

        {/* ── Right: Thresholds → Account → Data feeds ── */}
        <div className="flex flex-col gap-5 flex-1 min-w-0">

          {/* Thresholds & Risk */}
          <div className="flex flex-col gap-3">
            <SectionLabel>Thresholds &amp; risk</SectionLabel>
            <Card>
              <div className="space-y-4">
                <NumericRow
                  label="Conviction threshold" unit="/5"
                  helper="Setups scoring below this are rejected at gate 5 and shown as 'below threshold'"
                  value={convictionThreshold} min={1} max={5} step={1}
                  onChange={v => saveFtSettings({ conviction_threshold: v })}
                />
                <NumericRow
                  label="Risk per trade" unit="%"
                  helper="Percent of equity risked on each position; shares = risk$ ÷ stop-distance, capped at 20% notional"
                  value={riskPerTradePct} min={0.1} max={2} step={0.1}
                  onChange={v => saveFtSettings({ risk_per_trade_pct: v })}
                />
                <NumericRow
                  label="Max open positions" unit=""
                  helper="Gate 1 rejects new setups once this limit is reached"
                  value={maxOpenPositions} min={1} max={10} step={1}
                  onChange={v => saveFtSettings({ max_open_positions: v })}
                />
                <NumericRow
                  label="Daily loss limit" unit="%"
                  helper="Circuit breaker halts trading when this % of equity is lost today"
                  value={dailyLossLimitPct} min={0.1} max={10} step={0.1}
                  onChange={v => saveFtSettings({ daily_loss_limit_pct: v })}
                />
                <NumericRow
                  label="Scan cadence" unit="min"
                  helper="Minutes between candle-close scans; shorter = more CPU + API load"
                  value={scanCadenceMin} min={1} max={60} step={1}
                  onChange={v => saveFtSettings({ scan_cadence_min: v })}
                />
                <ToggleRow
                  label="Approved instruments only"
                  helper="Autopilot only fills ETFs (SPY, QQQ, IWM, DIA, VOO…), gold (GLD, IAU), oil (USO), and bitcoin (IBIT, FBTC, BTCUSD). All other symbols shadow-trade to build scorecard data."
                  enabled={etfOnly}
                  onChange={v => saveFtSettings({ etf_only: v })}
                />
                <div
                  className="rounded-lg px-3 py-2.5 flex items-start gap-2"
                  style={{ background: misconfig ? 'rgba(248,113,113,0.08)' : 'rgba(255,255,255,0.025)', border: `0.5px solid ${misconfig ? 'rgba(248,113,113,0.25)' : T.borderDefault}` }}
                >
                  {misconfig
                    ? <AlertTriangle size={12} style={{ color: T.danger, marginTop: 1, flexShrink: 0 }} />
                    : <Info size={12} style={{ color: T.info, marginTop: 1, flexShrink: 0 }} />
                  }
                  <span style={{ fontSize: 11, color: misconfig ? T.danger : T.fgTertiary, lineHeight: 1.55 }}>
                    {misconfig
                      ? `Risk per trade (${riskPerTradePct}%) ≥ daily loss limit (${dailyLossLimitPct}%) — the circuit breaker is useless: one losing trade trips it.`
                      : `≈ daily-limit ÷ per-trade-risk = ${impliedMax} losing trades before circuit breaker trips.`
                    }
                  </span>
                </div>
              </div>
            </Card>
          </div>

          {/* Data feeds */}
          <div className="flex flex-col gap-3">
            <SectionLabel>Data feeds</SectionLabel>
            <Card>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>Canonical feed</div>
                    <div style={{ fontSize: 11, color: T.fgTertiary }}>Alpaca broker — authoritative for price and volume</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: T.success }} />
                    <span style={{ fontSize: 11, color: T.success }}>Connected</span>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>Comparison feed</div>
                    <div style={{ fontSize: 11, color: T.fgTertiary }}>Yahoo Finance proxy — cross-check only</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: T.success }} />
                    <span style={{ fontSize: 11, color: T.success }}>Available</span>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>Fallback feed</div>
                    <div style={{ fontSize: 11, color: T.fgTertiary }}>Massive (Polygon.io) — used automatically when Yahoo is unavailable</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: massiveKeySet ? '#2dd4bf' : T.fgTertiary }} />
                    <span style={{ fontSize: 11, color: massiveKeySet ? '#2dd4bf' : T.fgTertiary }}>
                      {massiveKeySet ? 'Connected' : 'No key found'}
                    </span>
                  </div>
                </div>
                <div style={{ fontSize: 10, color: T.fgTertiary, padding: '8px 0 0', borderTop: `0.5px solid ${T.borderDefault}`, lineHeight: 1.55 }}>
                  Feed disagreement pauses the trade leaf (gate 7). When Yahoo is unavailable, Polygon.io is tried automatically — confirmed prices show &ldquo;Polygon verified&rdquo;. If both feeds are down the badge shows &ldquo;Single feed&rdquo; and scanning continues (fail-open).
                </div>
              </div>
            </Card>
          </div>

        </div>
      </div>
    </div>
  )
}
