// src/components/ui/ApprovalDialog.jsx
import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { AlertTriangle, Check, X } from 'lucide-react'
import { setApprovalHandler } from '../../mcp/services/approvalBridge.js'
import { emit } from '../../notifications/notificationsApi.js'
import { pendingApprovalsStore } from '../../notifications/pendingApprovalsStore.js'
import { DiffView } from '../../views/sitemap/DiffView.jsx'

const ApprovalContext = createContext({ requestApproval: async () => false })

export function useApproval() { return useContext(ApprovalContext) }

export function ApprovalDialogProvider({ children }) {
  const [pending, setPending] = useState(null)

  const requestApproval = useCallback((req) => {
    const approvalId = `apr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    const expiresAt  = Date.now() + 5 * 60_000

    // Emit a persistent alert — survives navigation and page refresh in the bell
    emit({
      eventType: 'approval_required',
      severity:  'warning',
      title:     `Approval required: ${req.toolName}`,
      body:      (req.inputSummary ?? 'Click to review in the notifications tray.').slice(0, 200),
      metadata:  { approvalId, ...req, expiresAt },
    }).catch(() => { /* daemon offline — modal still works */ })

    return new Promise((resolve) => {
      // Stored in module-level Map so NotificationTray can find it after navigation
      const entry = { req, expiresAt, resolve: null, timerId: null }

      const resolveApproval = (ok) => {
        const stored = pendingApprovalsStore.get(approvalId)
        if (stored?.timerId) clearTimeout(stored.timerId)
        pendingApprovalsStore.delete(approvalId)
        setPending(null)
        // Emit a follow-up status alert for audit trail
        emit({
          eventType: ok ? 'approval_approved' : 'approval_denied',
          severity:  ok ? 'success' : 'info',
          title:     `${ok ? 'Approved' : 'Denied'}: ${req.toolName}`,
          metadata:  { approvalId, decision: ok ? 'approved' : 'denied' },
        }).catch(() => {})
        resolve(ok)
      }

      entry.resolve = resolveApproval
      // Auto-deny after 5 minutes so the tool call doesn't hang forever
      entry.timerId = setTimeout(() => {
        if (!pendingApprovalsStore.has(approvalId)) return
        pendingApprovalsStore.delete(approvalId)
        setPending((p) => (p?.approvalId === approvalId ? null : p))
        emit({
          eventType: 'approval_expired',
          severity:  'info',
          title:     `Approval expired: ${req.toolName}`,
          body:      'The 5-minute window passed without a decision. The action was denied.',
          metadata:  { approvalId, decision: 'expired' },
        }).catch(() => {})
        resolve(false)
      }, 5 * 60_000)

      pendingApprovalsStore.set(approvalId, entry)
      setPending({ approvalId, ...req, resolve: resolveApproval })
    })
  }, [])

  useEffect(() => {
    setApprovalHandler(requestApproval)
    return () => setApprovalHandler(null)
  }, [requestApproval])

  return (
    <ApprovalContext.Provider value={{ requestApproval }}>
      {children}
      {pending && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          {/* Backdrop click intentionally does nothing — use Deny or Approve buttons */}
          <div className="glass-panel-strong w-full max-w-md mx-4 p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/25">
                <AlertTriangle size={16} className="text-amber-300" />
              </div>
              <div>
                <h2 className="text-[15px] font-medium text-white/90">Approval required</h2>
                <p className="text-[12px] text-white/50">
                  {pending.riskLevel === 'publish' ? 'Destructive operation' : 'Write operation'}
                  {pending.integrationName ? ` on ${pending.integrationName}` : ''}
                </p>
              </div>
            </div>
            <div className="rounded-lg border border-white/8 bg-white/3 p-3 mb-5">
              <div className="text-[11px] uppercase tracking-widest text-white/35 mb-1">Tool</div>
              <div className="text-[13px] font-mono text-white/85 mb-3">{pending.toolName}</div>
              {pending.diffView ? (
                <DiffView
                  original={pending.diffView.original}
                  replacement={pending.diffView.replacement}
                  filePath={pending.diffView.filePath}
                />
              ) : pending.inputSummary ? (
                <>
                  <div className="text-[11px] uppercase tracking-widest text-white/35 mb-1">Input</div>
                  <div className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-all max-h-40 overflow-auto">{pending.inputSummary}</div>
                </>
              ) : null}
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => pending.resolve(false)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] text-white/70 hover:bg-white/5 transition-colors"
              >
                <X size={14} /> Deny
              </button>
              <button
                onClick={() => pending.resolve(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500/20 border border-emerald-500/30 text-emerald-200 text-[13px] hover:bg-emerald-500/30 transition-colors"
              >
                <Check size={14} /> Approve
              </button>
            </div>
          </div>
        </div>
      )}
    </ApprovalContext.Provider>
  )
}
