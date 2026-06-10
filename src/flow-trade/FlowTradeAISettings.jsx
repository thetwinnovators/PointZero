// src/flow-trade/FlowTradeAISettings.jsx
import { useState } from 'react'
import { Power, AlertTriangle, XCircle, ShieldCheck } from 'lucide-react'
import { useTAStore, setTASettings } from './ai/taStore.js'
import { stopTAAgent } from './ai/taAgentController.js'
import { alpacaApi } from './ai/alpacaApi.js'
import { AIActivityLog } from './AIActivityLog.jsx'
import { Tip } from '../components/ui/Tip.jsx'
import { getMassiveApiKey, setMassiveApiKey } from './massiveDataLayer.js'

const MODES = [
  { id: 'off',       label: 'Off',            tip: 'Disable AI — no scanning or orders placed' },
  { id: 'analyst',   label: 'Analyst',        tip: 'Scores setups only; never places or cancels orders' },
  { id: 'approval',  label: 'Approval-gated', tip: 'AI surfaces entries for your approval before trading' },
  { id: 'autopilot', label: 'Autopilot',      tip: 'Places bracket orders automatically within your risk limits' },
]

async function flattenAll() {
  try {
    const positions = await alpacaApi.getPositions()
    const orders    = await alpacaApi.getOpenOrders()
    await Promise.all([
      ...positions.map(p => alpacaApi.closePosition(p.symbol)),
      ...(Array.isArray(orders) ? orders : []).map(o => alpacaApi.cancelOrder(o.id)),
    ])
  } catch (err) {
    alert(`Flatten error: ${err.message}`)
  }
}

export function FlowTradeAISettings() {
  const { settings, lastScanAt, nextScanAt } = useTAStore()
  const { mode } = settings
  const isActive = mode === 'approval' || mode === 'autopilot'

  // Massive API key state — persisted in localStorage
  const [massiveKey,      setMassiveKeyState] = useState(() => getMassiveApiKey())
  const [massiveKeySaved, setMassiveKeySaved] = useState(false)
  function saveMassiveKey() {
    setMassiveApiKey(massiveKey.trim())
    setMassiveKeySaved(true)
    setTimeout(() => setMassiveKeySaved(false), 2000)
  }

  function handleFlatten() {
    if (!confirm('Cancel all AI-placed orders and close all AI positions? This cannot be undone.')) return
    setTASettings({ mode: 'off' })
    stopTAAgent()
    flattenAll()
  }

  return (
    <div className="space-y-4 p-3 flex flex-col h-full">
      {/* Liveness banner */}
      {isActive && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300/80">
          <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" />
          <span>
            Scans run while this tab is active. Bracket orders protect open positions if the tab closes.
            {lastScanAt && <> · Last scan: {new Date(lastScanAt).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})}</>}
            {nextScanAt && <> · Next: {new Date(nextScanAt).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})}</>}
          </span>
        </div>
      )}

      {/* Mode pill */}
      <div>
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">AI Mode</p>
        <div className="flex gap-1 flex-wrap">
          {MODES.map(m => (
            <Tip key={m.id} text={m.tip} pos="bottom">
              <button
                onClick={() => setTASettings({ mode: m.id })}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                  mode === m.id
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'bg-white/[0.04] text-white/50 border border-white/[0.08] hover:text-white/70'
                }`}
              >
                {m.label}
              </button>
            </Tip>
          ))}
        </div>
      </div>

      {/* Settings grid */}
      <div className="grid grid-cols-2 gap-3 text-[11px]">
        {[
          { label: 'Score threshold (1–5)', key: 'threshold',    min: 1,     max: 5,    step: 1,     tip: 'Only act on setups scoring ≥ this value (1 = any, 5 = best only)' },
          { label: 'Risk % per trade',      key: 'riskPct',      min: 0.001, max: 0.05, step: 0.001, display: v => `${(v*100).toFixed(1)}%`, tip: 'Max equity risked per trade, sized by stop-to-entry distance' },
          { label: 'Max positions',         key: 'maxPositions', min: 1,     max: 5,    step: 1,     tip: 'Halt new entries once this many AI positions are open' },
          { label: 'Daily loss limit %',    key: 'dailyLossPct', min: 0.005, max: 0.10, step: 0.005, display: v => `${(v*100).toFixed(1)}%`, tip: "AI pauses if today's P&L drops below this % of account equity" },
        ].map(({ label, key, min, max, step, display, tip }) => (
          <div key={key}>
            <p className="text-white/40 mb-1 flex items-center gap-1">
              {label}
              <Tip text={tip} pos="top">
                <span className="text-white/20 cursor-default select-none text-[9px] leading-none">ⓘ</span>
              </Tip>
            </p>
            <div className="flex items-center gap-2">
              <input
                type="range" min={min} max={max} step={step}
                value={settings[key]}
                onChange={e => setTASettings({ [key]: parseFloat(e.target.value) })}
                className="flex-1 accent-indigo-400"
              />
              <span className="text-white/70 w-12 text-right font-mono">
                {display ? display(settings[key]) : settings[key]}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Cadence */}
      <div>
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-1.5">Scan cadence</p>
        <div className="flex gap-2">
          {[
            { c: 15, tip: 'Scan at each 15-minute candle close' },
            { c: 5,  tip: 'Scan at each 5-minute candle close' },
          ].map(({ c, tip }) => (
            <Tip key={c} text={tip} pos="top">
              <button
                onClick={() => setTASettings({ cadenceMin: c })}
                className={`px-3 py-1 rounded text-[11px] border transition-colors ${
                  settings.cadenceMin === c
                    ? 'bg-white/[0.10] text-white border-white/20'
                    : 'bg-transparent text-white/40 border-white/[0.08] hover:text-white/60'
                }`}
              >
                {c}m candle
              </button>
            </Tip>
          ))}
        </div>
      </div>

      {/* Data integrity — Massive API key */}
      <div className="pt-1 border-t border-white/[0.06]">
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-1.5 flex items-center gap-1">
          <ShieldCheck size={9} className="text-white/25" />
          Data integrity (Massive)
        </p>
        <div className="flex gap-2 items-center">
          <input
            type="password"
            value={massiveKey}
            onChange={e => setMassiveKeyState(e.target.value)}
            placeholder="Polygon / Massive API key"
            className="flex-1 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-white/65 placeholder-white/20 outline-none focus:border-white/20 transition-colors font-mono"
          />
          <button
            onClick={saveMassiveKey}
            className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
              massiveKeySaved
                ? 'bg-teal-500/15 border-teal-500/30 text-teal-300'
                : 'bg-white/[0.05] border-white/[0.09] text-white/50 hover:text-white/70'
            }`}
          >
            {massiveKeySaved ? 'Saved ✓' : 'Save'}
          </button>
        </div>
        <p className="mt-1 text-[10px] text-white/20 leading-relaxed">
          Cross-checks Alpaca bars against Massive (polygon.io) before new entries. Leave empty to skip.
        </p>
      </div>

      {/* Kill controls */}
      <div className="flex gap-2 pt-1 border-t border-white/[0.06]">
        <Tip text="Stop the AI agent; open positions remain intact" pos="top">
          <button
            onClick={() => { setTASettings({ mode: 'off' }); stopTAAgent() }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] bg-white/[0.06] text-white/60 hover:text-white/80 border border-white/[0.08] transition-colors"
          >
            <Power size={11} /> Halt scanning
          </button>
        </Tip>
        <Tip text="Cancel all AI orders and close every open position immediately" pos="top">
          <button
            onClick={handleFlatten}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] bg-rose-500/10 text-rose-400 border border-rose-500/20 hover:bg-rose-500/20 transition-colors"
          >
            <XCircle size={11} /> Flatten all
          </button>
        </Tip>
      </div>

      {/* Activity log */}
      <div className="flex-1 min-h-0 flex flex-col">
        <p className="text-[10px] uppercase tracking-wide text-white/30 mb-2">Activity log</p>
        <AIActivityLog />
      </div>
    </div>
  )
}
