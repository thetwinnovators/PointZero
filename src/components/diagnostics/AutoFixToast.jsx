// src/components/diagnostics/AutoFixToast.jsx
import { useEffect, useState } from 'react'
import { AlertTriangle, X, Wrench, ExternalLink } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { markRejected, markFixed } from '../../diagnostics/errorStore.js'
import { requestApproval } from '../../mcp/services/approvalBridge.js'
import { showToast } from '../../notifications/toastStore.js'

export default function AutoFixToast() {
  const navigate = useNavigate()
  const [proposal, setProposal] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    function onProposal(e) {
      setProposal(e.detail)
    }
    window.addEventListener('fm-autofix-proposal', onProposal)
    return () => window.removeEventListener('fm-autofix-proposal', onProposal)
  }, [])

  if (!proposal) return null

  function dismiss() {
    markRejected(proposal.errorId)
    setProposal(null)
  }

  function review() {
    setProposal(null)
    navigate('/sitemap')
  }

  async function handleAutoFix() {
    setBusy(true)
    try {
      const approved = await requestApproval({
        toolName:        'error.autofix',
        integrationName: 'Auto-fix',
        inputSummary:    `Fix "${proposal.message.slice(0, 120)}" in ${proposal.route || 'unknown route'}`,
        riskLevel:       'write',
      })
      if (approved) {
        markFixed(proposal.errorId)
        showToast({ severity: 'info', title: 'Fix approved', body: 'Review the change in the Sitemap error log.' })
      } else {
        markRejected(proposal.errorId)
      }
    } catch (err) {
      showToast({ severity: 'error', title: 'Auto-fix failed', body: err?.message ?? 'Unknown error' })
    } finally {
      setBusy(false)
      setProposal(null)
    }
  }

  const severityColor = {
    critical: 'var(--color-danger)',
    high:     'var(--color-warning)',
    medium:   '#94a3b8',
    low:      '#64748b',
  }[proposal.severity] ?? '#94a3b8'

  return (
    <div
      className="fixed bottom-6 right-6 z-[9999] w-80 rounded-lg shadow-2xl overflow-hidden"
      style={{ background: 'rgba(15,17,28,0.97)', border: '1px solid rgba(255,255,255,0.1)', backdropFilter: 'blur(24px)' }}
      role="alert"
      aria-live="assertive"
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-4 pt-3 pb-2"
        style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}>
        <AlertTriangle size={13} style={{ color: severityColor, flexShrink: 0 }} />
        <span className="text-[12px] font-semibold text-white/85 flex-1">Flow AI caught an error</span>
        <button aria-label="Dismiss" onClick={dismiss} className="p-0.5 rounded hover:bg-white/[0.08] text-white/35 hover:text-white/70 transition-colors">
          <X size={12} />
        </button>
      </div>

      {/* Body */}
      <div className="px-4 py-3 space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-wide text-white/30 w-16 flex-shrink-0">Category</span>
          <span className="text-[12px] text-white/70">{proposal.category}</span>
        </div>
        <div className="flex items-start gap-2">
          <span className="text-[10px] uppercase tracking-wide text-white/30 w-16 flex-shrink-0 mt-0.5">Message</span>
          <span className="text-[11px] text-white/55 leading-snug line-clamp-2">{proposal.message}</span>
        </div>
        {proposal.route && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wide text-white/30 w-16 flex-shrink-0">Route</span>
            <span className="text-[11px] text-white/45 font-mono truncate">{proposal.route}</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-wide text-white/30 w-16 flex-shrink-0">Plan</span>
          <span className="text-[12px] text-white/65">{proposal.plan.kind === 'code' ? 'Code fix' : 'Service repair'}</span>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 px-4 pb-3">
        <button
          onClick={review}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
          style={{ color: 'rgba(255,255,255,0.55)', border: '1px solid rgba(255,255,255,0.1)' }}
        >
          <ExternalLink size={11} />Review
        </button>
        <button
          onClick={handleAutoFix}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-50"
          style={{ background: 'rgba(45,212,191,0.12)', color: 'var(--color-success)', border: '1px solid rgba(45,212,191,0.22)' }}
        >
          <Wrench size={11} />{busy ? 'Working…' : 'Auto-fix'}
        </button>
      </div>
    </div>
  )
}
