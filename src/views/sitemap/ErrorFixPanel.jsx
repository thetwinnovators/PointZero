// src/views/sitemap/ErrorFixPanel.jsx
// Side-by-side fix panel. Left column: error context. Right column: fix surface.
// Nine states: triaging | service/repair | service/assist | code/loading |
//              code/ready | code/reasoning-only | cannot-inspect-file |
//              needs-more-context | applied
//
// Props:
//   error    — one errorStore error record
//   onClose  — called when the panel is dismissed

import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import {
  Wrench, X, CheckCircle2, AlertTriangle, Loader2, ChevronRight,
  Bot, ExternalLink, Info, Lightbulb,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { triageError, runCodeFix, applyFix, validateDiff, pickBetterOllamaModel } from '../../diagnostics/errorFixer.js'
import { getFixGuidance, markFixed, markRejected } from '../../diagnostics/errorStore.js'
import { setOllamaModel, OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { DiffView } from './DiffView.jsx'

// ── Severity colours ──────────────────────────────────────────────────────────
const SEVERITY_COLOR = {
  critical: 'var(--color-danger)',
  high:     '#fb923c',
  medium:   '#facc15',
  low:      '#60a5fa',
}

// ── Left column — always the same regardless of panel state ──────────────────
function ErrorContext({ err, plan, guidance }) {
  return (
    <div className="flex flex-col gap-4 overflow-y-auto pr-4" style={{ flex: '0 0 38%' }}>
      {/* Type badge + message */}
      <div className="flex flex-col gap-2">
        <span
          className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded w-fit"
          style={{ background: `${SEVERITY_COLOR[guidance.severity] ?? '#60a5fa'}20`, color: SEVERITY_COLOR[guidance.severity] ?? '#60a5fa' }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: SEVERITY_COLOR[guidance.severity] ?? '#60a5fa' }}
          />
          {guidance.severity} · {guidance.category}
        </span>
        <p className="text-[12px] text-white/70 leading-5 break-words">{err.message}</p>
      </div>

      {/* Guidance */}
      <div
        className="rounded-lg p-3 text-[11px] text-white/45 leading-relaxed"
        style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
      >
        <div className="flex items-center gap-1.5 mb-1 text-white/30">
          <Info size={10} />
          <span className="text-[10px] font-medium uppercase tracking-wider">Guidance</span>
        </div>
        {guidance.suggestion}
      </div>

      {/* Triage decision chip */}
      {plan && (
        <div className="text-[10px] text-white/25 flex items-center gap-1.5">
          {plan.kind === 'none' ? <Lightbulb size={9} /> : <Wrench size={9} />}
          {plan.kind === 'service' && plan.action.mode === 'repair' && 'Service repair'}
          {plan.kind === 'service' && plan.action.mode === 'assist' && 'Navigation assist'}
          {plan.kind === 'code'    && 'Code fix'}
          {plan.kind === 'none'   && 'Guidance only'}
        </div>
      )}

      {/* Stack trace */}
      {err.stack && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-white/20 uppercase tracking-wider">Stack</span>
          <pre
            className="text-[10px] text-white/25 overflow-x-auto leading-4 whitespace-pre-wrap break-all rounded p-2"
            style={{ background: 'rgba(0,0,0,0.3)', maxHeight: '100%' }}
          >
            {err.stack.slice(0, 800)}
          </pre>
        </div>
      )}
    </div>
  )
}

// ── Right column states ───────────────────────────────────────────────────────

function StateTriaging() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 h-full text-white/30">
      <Loader2 size={20} className="animate-spin text-indigo-400/60" />
      <span className="text-[12px]">Analysing error…</span>
    </div>
  )
}

function StateServiceRepair({ plan, onConfirm, busy }) {
  const opLabels = {
    'switch-model': `Switch Ollama model to a 7B+ model (currently: ${OLLAMA_CONFIG.model})`,
    'reload-app':   'Hard-refresh the page to clear stale chunk cache',
    'retry-connection': 'Retry the failing connection health check',
    'restart-ollama': 'Restart the Ollama service',
  }
  return (
    <div className="flex flex-col gap-5 h-full">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] text-white/35 uppercase tracking-wider">Proposed fix</span>
        <p className="text-[13px] text-white/70 leading-5">
          {opLabels[plan.action.op] ?? plan.action.op}
        </p>
      </div>
      <div
        className="rounded-lg p-3 text-[11px] text-amber-300/60"
        style={{ background: 'rgba(251,191,36,0.05)', border: '1px solid rgba(251,191,36,0.12)' }}
      >
        This change updates your local settings only — no code files are modified.
      </div>
      <button
        onClick={onConfirm}
        disabled={busy}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium text-white/80 hover:text-white transition-colors disabled:opacity-40"
        style={{ background: 'rgba(99,102,241,0.20)', border: '1px solid rgba(99,102,241,0.30)' }}
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
        Confirm &amp; Apply
      </button>
    </div>
  )
}

function StateServiceAssist({ plan, onGo }) {
  const destLabels = {
    'open-connections':    '/connections — Integrations',
    'focus-integration':   '/connections — check the flagged integration',
    'open-log':            '/connections/log — Execution Log',
  }
  return (
    <div className="flex flex-col gap-5 h-full">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] text-white/35 uppercase tracking-wider">Navigation assist</span>
        <p className="text-[13px] text-white/70 leading-5">
          Navigate to {destLabels[plan.action.op] ?? plan.action.op} and check the connection status.
        </p>
      </div>
      <div
        className="rounded-lg p-3 text-[11px] text-sky-300/60"
        style={{ background: 'rgba(56,189,248,0.05)', border: '1px solid rgba(56,189,248,0.12)' }}
      >
        This opens the relevant page but does not dismiss the error — the error will clear once the underlying issue is resolved.
      </div>
      <button
        onClick={onGo}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium text-white/70 hover:text-white transition-colors"
        style={{ background: 'rgba(56,189,248,0.10)', border: '1px solid rgba(56,189,248,0.20)' }}
      >
        <ExternalLink size={13} />
        Open →
      </button>
    </div>
  )
}

function StateCodeLoading({ filePath }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 h-full text-white/30">
      <Loader2 size={20} className="animate-spin text-indigo-400/60" />
      <span className="text-[12px]">Reading <code className="text-white/40">{filePath}</code>…</span>
      <span className="text-[11px] text-white/20">Calling Ollama for a targeted fix</span>
    </div>
  )
}

function StateCodeReady({ fixResult, onApprove, onReject, busy }) {
  const validation = validateDiff(fixResult.original, fixResult.replacement, fixResult.fileContent)
  const canApprove = validation.ok && !busy

  const confColor = { high: 'text-emerald-400', medium: 'text-amber-400', low: 'text-rose-400' }

  return (
    <div className="flex flex-col gap-4 h-full overflow-y-auto">
      {/* Explanation + confidence */}
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] text-white/60 leading-5 flex-1">{fixResult.explanation}</p>
        <span className={`text-[10px] font-bold uppercase tracking-wider flex-shrink-0 ${confColor[fixResult.confidence] ?? 'text-white/40'}`}>
          {fixResult.confidence} confidence
        </span>
      </div>
      {fixResult.model && (
        <span className="text-[10px] text-white/20">Model: {fixResult.model}</span>
      )}

      {/* Validation warning */}
      {!validation.ok && (
        <div className="rounded-lg px-3 py-2 text-[11px] text-rose-300/70"
          style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.15)' }}>
          Validation: {validation.reason === 'syntax-imbalance'
            ? 'The patched file has unbalanced brackets — review carefully before approving.'
            : validation.reason}
        </div>
      )}

      {/* Diff view */}
      <DiffView
        original={fixResult.original}
        replacement={fixResult.replacement}
        filePath={fixResult.filePath}
      />

      {/* Actions */}
      <div className="flex gap-2 mt-auto pt-2">
        <button
          onClick={onApprove}
          disabled={!canApprove}
          className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium text-white/80 hover:text-white transition-colors disabled:opacity-30"
          style={{ background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.25)' }}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
          Approve &amp; Apply
        </button>
        <button
          onClick={onReject}
          disabled={busy}
          className="px-4 py-2.5 rounded-lg text-[13px] text-white/40 hover:text-white/60 transition-colors disabled:opacity-30"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        >
          Reject
        </button>
      </div>
    </div>
  )
}

function StateReasoningOnly({ fixResult, onOpenChat }) {
  return (
    <div className="flex flex-col gap-4 h-full">
      <div
        className="rounded-lg p-3 text-[11px] text-amber-300/70"
        style={{ background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.15)' }}
      >
        The model produced an explanation but couldn't pinpoint an exact block to replace. Review the suggestion manually.
      </div>
      {fixResult?.explanation && (
        <p className="text-[12px] text-white/55 leading-5">{fixResult.explanation}</p>
      )}
      <button
        onClick={onOpenChat}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] text-white/60 hover:text-white/80 transition-colors"
        style={{ background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.18)' }}
      >
        <Bot size={13} />
        Open in Chat →
      </button>
    </div>
  )
}

function StateCannotInspect({ failureReason, onRetry, onSwitchModel, onConfigureRoot }) {
  const navigate = useNavigate()
  if (failureReason) {
    return (
      <div className="flex flex-col gap-4 h-full">
        <FailureCard
          reason={failureReason}
          onRetry={onRetry}
          onSwitchModel={onSwitchModel}
          onConfigureRoot={onConfigureRoot}
        />
        <button
          onClick={() => navigate('/connections')}
          className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] text-white/60 hover:text-white/80 transition-colors"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        >
          <ExternalLink size={13} />
          Open /connections
        </button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4 h-full">
      <div
        className="rounded-lg p-3 text-[11px] text-rose-300/70"
        style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)' }}
      >
        Desktop Commander is not connected, or the file path is outside its allowed directory.
      </div>
      <p className="text-[11px] text-white/35 leading-5">
        Connect Desktop Commander in <code>/connections</code> and ensure it has access to the project root. Then set <code>VITE_PROJECT_ROOT</code> in <code>.env.local</code>.
      </p>
      <button
        onClick={() => navigate('/connections')}
        className="mt-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] text-white/60 hover:text-white/80 transition-colors"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
      >
        <ExternalLink size={13} />
        Open /connections
      </button>
    </div>
  )
}

// ── Failure card ──────────────────────────────────────────────────────────────

const FAILURE_META = {
  'no-project-root': {
    title: 'Code repair needs a project root',
    body: 'Set VITE_PROJECT_ROOT in your .env (e.g. VITE_PROJECT_ROOT=/path/to/project) so the fixer can locate source files.',
    actions: (handlers) => [{ label: 'Configure root', fn: handlers.onConfigureRoot }],
  },
  'no-stack-path': {
    title: 'Stack trace has no source file',
    body: 'No file:line reference was found in the stack. Manual inspection is needed.',
    actions: () => [],
  },
  'cannot-read-file': {
    title: 'Could not read source file',
    body: 'The source file could not be read — it may have been moved or is outside the project root.',
    actions: (handlers) => [{ label: 'Retry', fn: handlers.onRetry }],
  },
  'ollama-unreachable': {
    title: 'Local model is offline',
    body: 'Start Ollama (ollama serve) and ensure a model is pulled before using code repair.',
    actions: (handlers) => [{ label: 'Retry', fn: handlers.onRetry }],
  },
  'model-bad-json': {
    title: 'Model returned invalid output',
    body: 'The model did not return valid JSON. A larger model may give better results.',
    actions: (handlers) => [
      { label: 'Switch to 7B+ & retry', fn: handlers.onSwitchModel },
      { label: 'Retry same model', fn: handlers.onRetry },
    ],
  },
  'not-found': {
    title: 'Patch did not match source',
    body: 'The suggested patch could not be located in the current file. The file may have changed.',
    actions: (handlers) => [{ label: 'Re-read & retry', fn: handlers.onRetry }],
  },
  'syntax-imbalance': {
    title: 'Patch broke bracket balance',
    body: 'The replacement has unbalanced brackets/braces. Retrying with a larger model may fix this.',
    actions: (handlers) => [
      { label: 'Switch to 7B+ & retry', fn: handlers.onSwitchModel },
      { label: 'Retry', fn: handlers.onRetry },
    ],
  },
  'apply-failed': {
    title: 'File write failed',
    body: 'The fix was generated but could not be written to disk.',
    actions: (handlers) => [{ label: 'Retry', fn: handlers.onRetry }],
  },
  'unknown': {
    title: 'Fix attempt failed',
    body: 'An unexpected error occurred during code repair.',
    actions: (handlers) => [{ label: 'Retry', fn: handlers.onRetry }],
  },
}

function FailureCard({ reason, onRetry, onSwitchModel, onConfigureRoot }) {
  const meta = FAILURE_META[reason] ?? FAILURE_META['unknown']
  const actions = meta.actions({ onRetry, onSwitchModel, onConfigureRoot }).filter(a => a.fn)
  return (
    <div className="mx-4 mb-4 rounded-lg p-3 border border-rose-500/20 bg-rose-500/5">
      <p className="text-[12px] font-semibold text-rose-300 mb-1">{meta.title}</p>
      <p className="text-[11px] text-white/50 leading-relaxed mb-3">{meta.body}</p>
      {actions.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {actions.map((a) => (
            <button
              key={a.label}
              onClick={a.fn}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-white/5 hover:bg-white/10 text-white/60 hover:text-white/90 border border-white/10 transition-colors"
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function StateNeedsContext({ plan }) {
  return (
    <div className="flex flex-col gap-4 h-full">
      <div
        className="rounded-lg p-3 text-[11px] text-white/40 leading-relaxed"
        style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
      >
        <div className="font-medium text-white/50 mb-1">
          {plan.reason === 'server_only' && 'Server-side change required'}
          {plan.reason === 'credentials' && 'Credentials need updating'}
          {plan.reason === 'timeout'     && 'Service may be unresponsive'}
          {plan.reason === 'insufficient_context' && 'Not enough context for auto-repair'}
          {plan.reason === 'unknown'     && 'No automated fix available'}
        </div>
        {plan.suggestion}
      </div>
    </div>
  )
}

function StateApplied({ filePath, onClose }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 h-full">
      <CheckCircle2 size={32} className="text-emerald-400" />
      <div className="text-center">
        <p className="text-[13px] text-white/70 font-medium">Fix applied</p>
        <p className="text-[11px] text-white/35 mt-1">
          {filePath && <><code className="text-white/45">{filePath}</code>{' '}</>}
          {filePath ? 'has been updated.' : 'Setting applied.'}
          {' '}The error row is marked as fixed — it will disappear when you clear resolved errors.
        </p>
      </div>
      <button
        onClick={onClose}
        className="mt-2 px-5 py-2 rounded-lg text-[12px] text-white/60 hover:text-white/80 transition-colors"
        style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid var(--color-border-subtle)' }}
      >
        Close
      </button>
    </div>
  )
}

// ── Auto-retry reasons — try a bigger model once before showing failure card ──
const AUTO_RETRY_REASONS = new Set(['model-bad-json', 'syntax-imbalance', 'not-found'])

// ── Main panel ────────────────────────────────────────────────────────────────
export function ErrorFixPanel({ error, onClose }) {
  const navigate = useNavigate()

  const [phase,         setPhase        ] = useState('triaging')
  const [plan,          setPlan         ] = useState(null)
  const [fixResult,     setFixResult    ] = useState(null)
  const [busy,          setBusy         ] = useState(false)
  const [applyErr,      setApplyErr     ] = useState(null)
  const [failureReason, setFailureReason] = useState(null)
  const [retryModel,    setRetryModel   ] = useState(null)
  const [retryTick,     setRetryTick    ] = useState(0)

  const guidance = getFixGuidance(error)

  // Reset all transient state when the error changes
  useEffect(() => {
    setPhase('triaging')
    setPlan(null)
    setFixResult(null)
    setBusy(false)
    setApplyErr(null)
    setFailureReason(null)
    setRetryModel(null)
    setRetryTick(0)
  }, [error.id])

  // Run triage synchronously on mount, then kick off async code read if needed
  useEffect(() => {
    let cancelled = false

    const fp = triageError(error)
    setPlan(fp)

    if (fp.kind === 'service') {
      setPhase(fp.action.mode === 'repair' ? 'service_repair' : 'service_assist')
    } else if (fp.kind === 'none') {
      setPhase('none')
    } else if (fp.kind === 'code') {
      setPhase('code_loading')
      runCodeFix(error, retryModel ? { modelOverride: retryModel } : {}).then(async result => {
        if (cancelled) return

        // Handle discriminated failure
        if (result && result.failed === true) {
          // Auto-retry once with a bigger model for recoverable reasons
          if (AUTO_RETRY_REASONS.has(result.reason) && !retryModel) {
            const betterModel = await pickBetterOllamaModel()
            if (betterModel && betterModel !== (retryModel ?? OLLAMA_CONFIG.model)) {
              if (cancelled) return
              setRetryModel(betterModel)
              setRetryTick(t => t + 1)
              return
            }
          }
          setFailureReason(result.reason)
          setPhase('cannot_inspect')
          return
        }

        // Legacy null guard (defensive — runCodeFix no longer returns null)
        if (!result) {
          setPhase('cannot_inspect')
          return
        }

        if (!result.original) {
          setFixResult(result)
          setPhase('reasoning_only')
          return
        }
        setFixResult(result)
        setPhase('code_ready')
      })
    }

    return () => { cancelled = true }
  }, [error.id, retryTick]) // re-run when error changes or retryTick increments

  const handleServiceConfirm = useCallback(async () => {
    if (!plan || plan.kind !== 'service') return
    setBusy(true)
    try {
      if (plan.action.op === 'switch-model') {
        const newModel = await pickBetterOllamaModel()
        if (!newModel) {
          setPlan({ kind: 'none', reason: 'unknown',
            suggestion: 'No 7B+ model found in Ollama. Pull one first: ollama pull qwen2.5:7b' })
          setPhase('none')
          return
        }
        if (newModel !== OLLAMA_CONFIG.model) setOllamaModel(newModel)
      } else if (plan.action.op === 'reload-app') {
        window.location.reload()
        return
      }
      markFixed(error.id)
      setPhase('applied')
    } finally {
      setBusy(false)
    }
  }, [plan, error.id])

  const handleAssistGo = useCallback(() => {
    if (!plan || plan.kind !== 'service') return
    const dest = plan.action.op === 'open-log'          ? '/connections/log' :
                 plan.action.op === 'focus-integration'  ? '/connections'     :
                 '/connections'
    navigate(dest)
  }, [plan, navigate])

  const handleApprove = useCallback(async () => {
    if (!fixResult) return
    setBusy(true)
    setApplyErr(null)
    try {
      await applyFix(fixResult.absolutePath, fixResult.original, fixResult.replacement)
      markFixed(error.id)
      setPhase('applied')
    } catch (e) {
      setApplyErr(String(e?.message ?? e))
    } finally {
      setBusy(false)
    }
  }, [fixResult, error.id])

  const handleReject = useCallback(() => {
    markRejected(error.id)
    onClose()
  }, [error.id, onClose])

  const handleOpenChat = useCallback(() => {
    onClose()
  }, [onClose])

  const handleRetry = useCallback(() => {
    setFailureReason(null)
    setRetryModel(null)
    setPhase('triaging')
    setRetryTick(t => t + 1)
  }, [])

  const handleSwitchModel = useCallback(async () => {
    const betterModel = await pickBetterOllamaModel()
    if (!betterModel) {
      setFailureReason('ollama-unreachable')
      return
    }
    setRetryModel(betterModel)
    setFailureReason(null)
    setPhase('triaging')
    setRetryTick(t => t + 1)
  }, [])

  const handleConfigureRoot = useCallback(() => {
    // Body text in FailureCard already explains what to set;
    // navigate to connections where env vars can be configured.
    navigate('/connections')
  }, [navigate])

  return createPortal(
    <div
      className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-md flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="relative flex flex-col w-full rounded-xl overflow-hidden"
        style={{
          maxWidth: 900,
          height: '85vh',
          background: 'linear-gradient(160deg, var(--color-border-subtle) 0%, var(--color-bg-glass) 50%, var(--color-bg-glass-strong) 100%)',
          backdropFilter: 'blur(40px) saturate(180%)',
          WebkitBackdropFilter: 'blur(40px) saturate(180%)',
          border: '1px solid rgba(255,255,255,0.13)',
          boxShadow: '0 30px 80px rgba(0,0,0,0.65), 0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(255,255,255,0.05)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center gap-3 px-5 py-3.5 flex-shrink-0"
          style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
        >
          {plan?.kind === 'none'
            ? <Lightbulb size={14} className="text-amber-400/60" />
            : <Wrench size={14} className="text-indigo-400/60" />
          }
          <span className="text-[13px] font-medium text-white/60">Fix with AI</span>
          <button aria-label="Close"
            onClick={onClose}
            className="ml-auto text-white/25 hover:text-white/60 transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        {/* Body — two columns */}
        <div className="flex gap-5 p-5 overflow-hidden flex-1 min-h-0">
          {/* Left: error context — always visible */}
          <ErrorContext err={error} plan={plan} guidance={guidance} />

          {/* Divider */}
          <div className="w-px flex-shrink-0" style={{ background: 'var(--color-bg-glass-strong)' }} />

          {/* Right: fix surface */}
          <div className="flex-1 overflow-y-auto">
            {phase === 'triaging'       && <StateTriaging />}
            {phase === 'service_repair' && plan && <StateServiceRepair plan={plan} onConfirm={handleServiceConfirm} busy={busy} />}
            {phase === 'service_assist' && plan && <StateServiceAssist plan={plan} onGo={handleAssistGo} />}
            {phase === 'code_loading'   && plan?.kind === 'code' && <StateCodeLoading filePath={plan.filePath} />}
            {phase === 'code_ready'     && fixResult && (
              <>
                {applyErr && (
                  <div className="mb-3 rounded-lg px-3 py-2 text-[11px] text-rose-300/70"
                    style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.15)' }}>
                    Apply failed: {applyErr}
                  </div>
                )}
                <StateCodeReady fixResult={fixResult} onApprove={handleApprove} onReject={handleReject} busy={busy} />
              </>
            )}
            {phase === 'reasoning_only' && <StateReasoningOnly fixResult={fixResult} onOpenChat={handleOpenChat} />}
            {phase === 'cannot_inspect' && (
              <StateCannotInspect
                failureReason={failureReason}
                onRetry={handleRetry}
                onSwitchModel={handleSwitchModel}
                onConfigureRoot={handleConfigureRoot}
              />
            )}
            {phase === 'none'           && plan?.kind === 'none' && <StateNeedsContext plan={plan} />}
            {phase === 'applied'        && <StateApplied filePath={fixResult?.filePath ?? plan?.filePath ?? ''} onClose={onClose} />}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
