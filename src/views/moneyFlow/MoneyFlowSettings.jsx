// src/views/moneyFlow/MoneyFlowSettings.jsx
// M10 — Settings at /money-flow/settings.
// Three sections: restart setup, export data, audit log viewer.

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import MoneyLayout from '../money/MoneyLayout.jsx'
import { getMoneyFlowAuditLog, clearMoneyFlowAuditLog } from '../../lib/moneyFlow/moneyFlowAudit.js'

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtTimestamp(iso) {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso ?? '—'
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function MoneyFlowSettings() {
  const navigate      = useNavigate()
  const onboarding    = useStoreSelector(s => s.moneyFlowOnboarding)
  const moneyFlowPlan = useStoreSelector(s => s.moneyFlowPlan)
  const { resetMoneyFlowOnboarding } = useStoreActions()

  const [confirmReset, setConfirmReset] = useState(false)
  const [auditLog, setAuditLog]         = useState(() => getMoneyFlowAuditLog())

  // Refresh log when settings page mounts (entries may have been added while on other routes)
  useEffect(() => { setAuditLog(getMoneyFlowAuditLog()) }, [])

  // ── Export handler ──────────────────────────────────────────────────────────
  const handleExport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      moneyFlowOnboarding: onboarding,
      moneyFlowPlan: moneyFlowPlan,
      auditLog: getMoneyFlowAuditLog(),
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `money-flow-export-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  return (
    <MoneyLayout activeTab="overview">
      {/* Back nav */}
      <button
        className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors mb-4"
        onClick={() => navigate('/money-flow')}
      >
        ← Back to Money Flow
      </button>

      <h1 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest mb-2">
        Money Flow Settings
      </h1>
      <p className="text-xs text-[color:var(--color-text-tertiary)] mb-4">
        How Money Flow guides you — education and observation only. Never financial advice.
      </p>

      {/* ── Section 1: Restart setup ────────────────────────────────────────── */}
      <div
        className="rounded-xl p-4 mt-4"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid rgba(255,255,255,0.08)' }}
        data-fm-feature="money-flow-settings-restart"
      >
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-1">
          Re-onboarding
        </p>
        <p className="text-sm text-[color:var(--color-text-secondary)] mb-3">
          Restart the Money Flow setup wizard. Your transaction history is preserved.
        </p>
        {!confirmReset ? (
          <button
            className="text-xs px-3 py-1.5 rounded-lg transition-colors"
            style={{
              background: 'rgba(239,68,68,0.12)',
              color: '#f87171',
              border: '1px solid rgba(239,68,68,0.25)',
            }}
            onClick={() => setConfirmReset(true)}
          >
            Restart setup
          </button>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              className="text-xs px-3 py-1.5 rounded-lg"
              style={{
                background: 'rgba(239,68,68,0.18)',
                color: '#f87171',
                border: '1px solid rgba(239,68,68,0.4)',
              }}
              onClick={() => {
                resetMoneyFlowOnboarding()
                navigate('/money-flow')
              }}
            >
              Yes, restart
            </button>
            <button
              className="text-xs px-3 py-1.5 rounded-lg"
              style={{
                background: 'rgba(255,255,255,0.05)',
                color: 'var(--color-text-secondary)',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
              onClick={() => setConfirmReset(false)}
            >
              Cancel
            </button>
            <span className="text-xs text-[color:var(--color-text-tertiary)]">
              This clears your profile. Transaction history is kept.
            </span>
          </div>
        )}
      </div>

      {/* ── Section 1b: Manage goals (re-run Goal Planner) ─────────────────── */}
      <div
        className="rounded-xl p-4 mt-4"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid rgba(255,255,255,0.08)' }}
        data-fm-feature="money-flow-settings-goals"
      >
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-1">
          Manage goals
        </p>
        <p className="text-sm text-[color:var(--color-text-secondary)] mb-3">
          Re-open the Goal Planner to add or adjust your financial goals. Your existing goals and plan history are preserved.
        </p>
        <button
          className="btn btn-teal text-xs"
          onClick={() => navigate('/money-flow/goals/new')}
        >
          Open Goal Planner →
        </button>
      </div>

      {/* ── Section 2: Export data ──────────────────────────────────────────── */}
      <div
        className="rounded-xl p-4 mt-4"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid rgba(255,255,255,0.08)' }}
        data-fm-feature="money-flow-settings-export"
      >
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-1">
          Export
        </p>
        <p className="text-sm text-[color:var(--color-text-secondary)] mb-3">
          Download a JSON snapshot of your Money Flow data — re-importable on a new device.
        </p>
        <button
          className="btn btn-primary text-xs"
          onClick={handleExport}
        >
          Export Money Flow data
        </button>
      </div>

      {/* ── Section 3: Audit log viewer ─────────────────────────────────────── */}
      <div
        className="rounded-xl p-4 mt-4"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid rgba(255,255,255,0.08)' }}
        data-fm-feature="money-flow-settings-audit"
      >
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)]">
            FlowAI recommendation log (last {auditLog.length})
          </p>
          {auditLog.length > 0 && (
            <button
              className="text-[10px] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
              onClick={() => {
                clearMoneyFlowAuditLog()
                setAuditLog([])
              }}
            >
              Clear
            </button>
          )}
        </div>

        {auditLog.length === 0 ? (
          <p className="text-sm text-[color:var(--color-text-tertiary)]">
            No recommendations applied yet. Use the 401(k) Planner or Debt Eliminator to start building a log.
          </p>
        ) : (
          <div className="space-y-2">
            {auditLog.slice(0, 20).map(entry => (
              <div
                key={entry.id}
                className="rounded-lg px-3 py-2"
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-[color:var(--color-text-primary)] truncate">
                      {entry.action}
                    </p>
                    <p className="text-[11px] text-[color:var(--color-text-tertiary)] truncate">
                      {entry.recommendation}
                    </p>
                  </div>
                  <div className="text-[10px] text-[color:var(--color-text-tertiary)] flex-shrink-0 text-right">
                    <p>{entry.feature.replace(/-/g, ' ')}</p>
                    <p>{fmtTimestamp(entry.timestamp)}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </MoneyLayout>
  )
}
