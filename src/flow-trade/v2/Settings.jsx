// src/flow-trade/v2/Settings.jsx
// §6.5 — Settings — AI mode, thresholds, data feeds, appearance, account
import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { T, SectionLabel, Card } from './ui.jsx'

// ── AI Mode selector ──────────────────────────────────────────────────────────
const AI_MODES = [
  { id: 'off',       label: 'Off',             consequence: 'Scanner is paused. No analysis.' },
  { id: 'analyst',   label: 'Analyst',         consequence: 'AI reads and scores setups. No orders placed.' },
  { id: 'approval',  label: 'Approval-gated',  consequence: 'AI finds setups; you approve each trade before it executes.' },
  { id: 'autopilot', label: 'Autopilot',       consequence: 'AI places trades automatically. No confirmation required.' },
]

function ModeCard({ mode, active, onSelect, isLast }) {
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
          {active && <CheckCircle2 size={11} style={{ color: '#2dd4bf' }} />}
        </div>
        <span style={{ fontSize: 10, color: T.fgTertiary, lineHeight: 1.4 }}>{mode.consequence}</span>
      </div>
    </button>
  )
}

// ── Numeric setting row ───────────────────────────────────────────────────────
function NumericRow({ label, value, unit, helper, min, max, step, onChange }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>{label}</div>
        {helper && <div style={{ fontSize: 10, color: T.fgTertiary, marginTop: 2 }}>{helper}</div>}
      </div>
      <div className="flex items-center gap-1.5 flex-shrink-0">
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={e => onChange(parseFloat(e.target.value) || value)}
          className="rounded-lg text-right outline-none"
          style={{ width: 72, padding: '6px 10px', fontSize: 13, fontFamily: 'monospace', color: T.fgPrimary, background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}
          onFocus={e  => e.target.style.borderColor = T.borderStrong}
          onBlur={e   => e.target.style.borderColor = T.borderDefault}
        />
        {unit && <span style={{ fontSize: 11, color: T.fgTertiary, flexShrink: 0, width: 24 }}>{unit}</span>}
      </div>
    </div>
  )
}

// ── Toggle row ────────────────────────────────────────────────────────────────
function ToggleRow({ label, helper, enabled, onChange }) {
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
export function Settings({ aiMode: aiModeProp, onAiModeChange }) {
  const [modeLocal, setModeLocal] = useState('analyst')
  const mode    = aiModeProp !== undefined ? aiModeProp : modeLocal
  const setMode = id => { setModeLocal(id); onAiModeChange?.(id) }
  const [threshold,   setThreshold]   = useState(4)
  const [riskPct,     setRiskPct]     = useState(1.0)
  const [maxPos,      setMaxPos]      = useState(3)
  const [lossLimit,   setLossLimit]   = useState(2.0)
  const [scanCadence, setScanCadence] = useState(15)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [density,     setDensity]     = useState('comfortable')
  const [expertDefault, setExpertDefault] = useState(false)

  const misconfig  = riskPct >= lossLimit
  const impliedMax = lossLimit > 0 ? Math.floor(lossLimit / riskPct) : '—'

  return (
    <div className="p-5">
      {/* Header */}
      <div className="mb-5">
        <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Settings</h2>
        <p style={{ fontSize: 12, color: T.fgTertiary }}>Changes apply on the next scan unless noted. Consequential changes require confirmation.</p>
      </div>

      {/* ── 3-column grid ── */}
      <div className="grid gap-5" style={{ gridTemplateColumns: '1fr 1fr 1fr', alignItems: 'start' }}>

        {/* ── Column 1: AI Mode ── */}
        <div className="flex flex-col gap-3">
          <SectionLabel>AI mode</SectionLabel>
          <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
            {AI_MODES.map((m, i) => (
              <ModeCard key={m.id} mode={m} active={mode === m.id} onSelect={setMode} isLast={i === AI_MODES.length - 1} />
            ))}
          </div>
          {mode === 'autopilot' && (
            <div className="flex items-start gap-2 rounded-lg px-3 py-2.5" style={{ background: 'rgba(248,113,113,0.08)', border: '0.5px solid rgba(248,113,113,0.25)' }}>
              <AlertTriangle size={13} style={{ color: T.danger, marginTop: 1, flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: T.danger, lineHeight: 1.55 }}>
                <strong>Autopilot places trades automatically</strong> without any confirmation. Ensure your risk settings are correct before activating.
              </span>
            </div>
          )}
        </div>

        {/* ── Column 2: Thresholds & Risk ── */}
        <div className="flex flex-col gap-3">
          <SectionLabel>Thresholds &amp; risk</SectionLabel>
          <Card>
            <div className="space-y-4">
              <NumericRow
                label="Conviction threshold" unit="/5"
                helper="Setups scoring below this are rejected at gate 5 and shown as 'below threshold'"
                value={threshold} min={1} max={5} step={1} onChange={setThreshold}
              />
              <NumericRow
                label="Risk per trade" unit="%"
                helper="Percent of equity risked on each position; determines share size from stop-distance"
                value={riskPct} min={0.1} max={5} step={0.1} onChange={setRiskPct}
              />
              <NumericRow
                label="Max open positions" unit=""
                helper="Gate 1 rejects new setups once this limit is reached"
                value={maxPos} min={1} max={10} step={1} onChange={setMaxPos}
              />
              <NumericRow
                label="Daily loss limit" unit="%"
                helper="Circuit breaker halts trading when this % of equity is lost today"
                value={lossLimit} min={0.1} max={10} step={0.1} onChange={setLossLimit}
              />
              <NumericRow
                label="Scan cadence" unit="min"
                helper="Minutes between candle-close scans; shorter = more CPU + API load"
                value={scanCadence} min={1} max={60} step={1} onChange={setScanCadence}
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
                    ? `Risk per trade (${riskPct}%) ≥ daily loss limit (${lossLimit}%) — the circuit breaker is useless: one losing trade trips it.`
                    : `≈ daily-limit ÷ per-trade-risk = ${impliedMax} losing trades before circuit breaker trips.`
                  }
                </span>
              </div>
            </div>
          </Card>
        </div>

        {/* ── Column 3: Data Feeds + Appearance + Account ── */}
        <div className="flex flex-col gap-5">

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
                <div style={{ fontSize: 10, color: T.fgTertiary, padding: '8px 0 0', borderTop: `0.5px solid ${T.borderDefault}`, lineHeight: 1.55 }}>
                  Feed disagreement pauses the trade leaf (gate 7). A down comparison feed shows &ldquo;cross-check unavailable&rdquo; and does not halt scanning (fail-open).
                </div>
              </div>
            </Card>
          </div>

          {/* Appearance & accessibility */}
          <div className="flex flex-col gap-3">
            <SectionLabel>Appearance &amp; accessibility</SectionLabel>
            <Card>
              <div className="space-y-4">
                <ToggleRow label="Reduce motion" helper="Disables slide/fade animations; respects prefers-reduced-motion" enabled={reducedMotion} onChange={setReducedMotion} />
                <ToggleRow label="Expert mode by default" helper="Opens Stock details in ICT-fluent register instead of plain English" enabled={expertDefault} onChange={setExpertDefault} />
                <div className="flex items-center justify-between">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>Density</div>
                    <div style={{ fontSize: 10, color: T.fgTertiary }}>Compact reduces row height on Dashboard and journal</div>
                  </div>
                  <div className="flex gap-1 rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
                    {['comfortable', 'compact'].map(d => (
                      <button
                        key={d}
                        onClick={() => setDensity(d)}
                        className="px-3 py-1.5 transition-colors duration-120 capitalize"
                        style={{ fontSize: 11, color: density === d ? T.fgPrimary : T.fgTertiary, background: density === d ? 'rgba(255,255,255,0.07)' : 'transparent' }}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* Account & broker */}
          <div className="flex flex-col gap-3">
            <SectionLabel>Account &amp; broker</SectionLabel>
            <Card>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary }}>Alpaca paper account</div>
                    <div style={{ fontSize: 11, color: T.fgTertiary }}>Paper trading — no real capital at risk</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 size={12} style={{ color: T.success }} />
                    <span style={{ fontSize: 11, color: T.success }}>Authenticated</span>
                  </div>
                </div>
                <div style={{ borderTop: `0.5px solid ${T.borderDefault}`, paddingTop: 12 }}>
                  <div style={{ fontSize: 11, color: T.fgTertiary }}>
                    Credentials stored at <code style={{ fontFamily: 'monospace', color: T.fgSecondary }}>~/.flowagent/alpaca-paper.json</code>.
                    Rotate via the System panel → Credentials.
                  </div>
                </div>
              </div>
            </Card>
          </div>

        </div>
      </div>
    </div>
  )
}
