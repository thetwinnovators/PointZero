// src/views/workflows/WorkflowRunModal.jsx
// Executes a workflow step-by-step.
// isRunnable workflows → real MCP tool calls (Ollama + Telegram + FlowAgent store).
// Non-runnable workflows → simulation with realistic timing.

import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, XCircle, Loader2, Circle, ShieldCheck, FileText } from 'lucide-react'
import { addExecution, createExecution, finaliseExecution } from './executionStorage.js'
import { executeWorkflow } from './workflowExecutor.js'
import DraggableModal from '../../components/ui/DraggableModal.jsx'

// ── Step timing (simulation fallback) ─────────────────────────────────────────

const STEP_DURATIONS = {
  read:     [600,  1200],
  ai:       [1400, 2800],
  compute:  [500,  900],
  send:     [400,  700],
  approval: [300,  500],
  exec:     [700,  1400],
}

function randomDuration(type) {
  const [min, max] = STEP_DURATIONS[type] ?? [500, 1000]
  return min + Math.random() * (max - min)
}

// ── Icons ──────────────────────────────────────────────────────────────────────

function StepIcon({ state }) {
  if (state === 'done')     return <CheckCircle2 size={13} className="text-emerald-400 flex-shrink-0" />
  if (state === 'failed')   return <XCircle       size={13} className="text-red-400 flex-shrink-0" />
  if (state === 'running')  return <Loader2       size={13} className="text-indigo-400 animate-spin flex-shrink-0" />
  if (state === 'approval') return <ShieldCheck   size={13} className="text-amber-400 flex-shrink-0" />
  return <Circle size={13} className="text-white/20 flex-shrink-0" />
}

// ── Main ───────────────────────────────────────────────────────────────────────

export default function WorkflowRunModal({ workflow, trigger = 'Simulated', onClose }) {
  const steps          = workflow.steps ?? []
  const isReal         = workflow.isRunnable === true
  const needsUserInput = workflow.needsUserInput === true

  const [stepStates, setStepStates]   = useState(() => steps.map(() => 'idle'))
  const [phase, setPhase]             = useState(() => needsUserInput ? 'setup' : 'running')
  const [userTopic, setUserTopic]     = useState('')
  const [pendingApproval, setPending] = useState(false)
  const [artifactDeepLink, setArtifactDeepLink] = useState(null)
  const [generatedContent, setGeneratedContent] = useState('')
  const approvalResolveRef            = useRef(null)
  const navigate = useNavigate()

  // ── Callbacks for real executor ──────────────────────────────────────────────
  const onStepStart = useCallback((i) => {
    setStepStates((prev) => prev.map((s, idx) => idx === i ? 'running' : s))
  }, [])

  const onStepDone = useCallback((i, output) => {
    setStepStates((prev) => prev.map((s, idx) => idx === i ? 'done' : s))
    // Capture the latest AI-generated text so the user can read the actual draft
    // at the approval gate and after completion — not just the step labels.
    if (steps[i]?.type === 'ai' && output && String(output).trim()) {
      setGeneratedContent(String(output))
    }
  }, [steps])

  const onStepFailed = useCallback((i) => {
    setStepStates((prev) => prev.map((s, idx) => idx === i ? 'failed' : s))
  }, [])

  const onApprovalNeeded = useCallback((resolve) => {
    approvalResolveRef.current = resolve
    setStepStates((prev) => {
      const approvalIdx = prev.findIndex((s) => s === 'running')
      if (approvalIdx === -1) return prev
      return prev.map((s, idx) => idx === approvalIdx ? 'approval' : s)
    })
    setPending(true)
  }, [])

  const onArtifactSaved = useCallback((deepLink) => {
    setArtifactDeepLink(deepLink)
  }, [])

  function handleApprove() {
    setPending(false)
    setStepStates((prev) => prev.map((s) => s === 'approval' ? 'running' : s))
    approvalResolveRef.current?.(true)
    approvalResolveRef.current = null
  }

  function handleReject() {
    setPending(false)
    setStepStates((prev) => prev.map((s) => s === 'approval' ? 'failed' : s))
    approvalResolveRef.current?.(false)
    approvalResolveRef.current = null
  }

  // ── Simulation fallback (non-runnable workflows) ───────────────────────────
  const execRef = useRef(createExecution(workflow, trigger))

  useEffect(() => {
    if (phase !== 'running') return
    let cancelled = false

    async function runSimulation() {
      for (let i = 0; i < steps.length; i++) {
        if (cancelled) return
        setStepStates((prev) => prev.map((s, idx) => idx === i ? 'running' : s))
        await new Promise((r) => setTimeout(r, randomDuration(steps[i].type)))
        if (cancelled) return
        setStepStates((prev) => prev.map((s, idx) => idx === i ? 'done' : s))
      }
      if (!cancelled) {
        addExecution(finaliseExecution(execRef.current, 'success'))
        setPhase('success')
      }
    }

    async function runReal() {
      const status = await executeWorkflow(workflow, trigger, {
        onStepStart,
        onStepDone,
        onStepFailed,
        onApprovalNeeded,
        onArtifactSaved,
      }, userTopic)
      if (!cancelled) setPhase(status === 'success' ? 'success' : 'failed')
    }

    if (isReal) {
      runReal()
    } else {
      runSimulation()
    }

    return () => { cancelled = true }
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps

  const doneCount = stepStates.filter((s) => s === 'done').length
  const progress  = steps.length > 0 ? (doneCount / steps.length) * 100 : 0

  const isSimulated = !isReal
  const canClose = (phase === 'setup' || phase === 'success' || phase === 'failed') && !pendingApproval

  return (
    <DraggableModal
      title={workflow.name}
      onClose={canClose ? onClose : null}
    >
      {/* Workflow name badge row */}
      <div className="flex items-center gap-2 flex-wrap mb-3">
        {isSimulated && (
          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400/80 border border-amber-500/20">
            Simulated
          </span>
        )}
        {!isSimulated && phase === 'running' && (
          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-400/80 border border-indigo-500/20">
            Live
          </span>
        )}
        <div className="text-[11px] text-white/35">
          {trigger} · {steps.length} step{steps.length !== 1 ? 's' : ''}
          {isSimulated && ' · no real actions taken'}
        </div>
      </div>

      {/* ── Setup phase: topic input ─────────────────────────────────────── */}
      {phase === 'setup' && (
        <div className="flex flex-col gap-4">
          <div>
            <label className="text-[11px] font-medium text-white/50 mb-2 block uppercase tracking-wider">
              {workflow.requiredIntegrations?.includes('desktop_commander')
                ? 'Project or folder path'
                : 'What should this workflow focus on?'}
            </label>
            <textarea
              autoFocus
              value={userTopic}
              onChange={(e) => setUserTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && userTopic.trim()) {
                  setPhase('running')
                }
              }}
              placeholder={workflow.requiredIntegrations?.includes('desktop_commander')
                ? `e.g. "C:\\Users\\You\\Projects\\my-repo" or "/home/user/project"`
                : `e.g. "AI agents replacing SaaS — my take from this week's research"`}
              rows={3}
              className="w-full rounded-lg px-3 py-2.5 text-[12.5px] text-white/80 placeholder-white/20 resize-none focus:outline-none"
              style={{
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.10)',
                lineHeight: 1.55,
              }}
            />
            <div className="text-[10px] text-white/20 mt-1.5">
              {workflow.requiredIntegrations?.includes('desktop_commander')
                ? 'Paste the full path to your project folder or file. ⌘↵ to run.'
                : 'Paste a topic, a sentence from a document, or a specific angle. ⌘↵ to run.'}
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.06] text-white/50 hover:bg-white/[0.1] hover:text-white/70 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={() => setPhase('running')}
              disabled={!userTopic.trim()}
              className="px-4 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: 'rgba(217,70,239,0.22)', color: '#fae8ff' }}
            >
              Run workflow →
            </button>
          </div>
        </div>
      )}

      {/* Progress bar + steps — hidden during setup */}
      {phase !== 'setup' && (
        <>
          <div className="pt-1 pb-1">
            <div className="h-[3px] rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${progress}%`,
                  background:
                    phase === 'success' ? 'rgb(52,211,153)'
                    : phase === 'failed' ? 'rgb(248,113,113)'
                    : pendingApproval   ? 'rgb(251,191,36)'
                    : 'rgb(99,102,241)',
                }}
              />
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-[10px] text-white/25">
                {pendingApproval
                  ? 'Waiting for approval'
                  : phase === 'running' ? `Step ${doneCount + 1} of ${steps.length}`
                  : phase === 'success' ? 'Completed'
                  : 'Failed'}
              </span>
              <span className="text-[10px] text-white/25">{Math.round(progress)}%</span>
            </div>
          </div>

          {/* Steps */}
          <div className="flex flex-col gap-2 mt-3">
            {steps.map((step, i) => (
              <div
                key={step.id}
                className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg transition-colors ${
                  stepStates[i] === 'running'
                    ? 'bg-indigo-500/[0.08] border border-indigo-500/20'
                    : stepStates[i] === 'approval'
                    ? 'bg-amber-500/[0.08] border border-amber-500/20'
                    : stepStates[i] === 'done'
                    ? 'bg-emerald-500/[0.05] border border-emerald-500/10'
                    : stepStates[i] === 'failed'
                    ? 'bg-red-500/[0.07] border border-red-500/15'
                    : 'border border-white/[0.04]'
                }`}
              >
                <div className="mt-0.5">
                  <StepIcon state={stepStates[i]} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className={`text-[11.5px] font-medium leading-snug ${
                    stepStates[i] === 'idle' ? 'text-white/30' : 'text-white/75'
                  }`}>
                    {step.label}
                  </div>
                  {(stepStates[i] === 'running' || stepStates[i] === 'approval') && (
                    <div className={`text-[10px] mt-0.5 ${
                      stepStates[i] === 'approval' ? 'text-amber-300/60' : 'text-indigo-300/60'
                    }`}>
                      {step.detail}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Generated draft preview — the actual content produced, shown at the
              approval gate (so the user can read it before approving) and after a
              successful run. Applies to any content-generating workflow. */}
          {generatedContent && (pendingApproval || phase === 'success') ? (
            <div className="mt-3">
              <div className="flex items-center gap-1.5 mb-1.5">
                <FileText size={11} className="text-white/40 flex-shrink-0" />
                <span className="text-[10px] uppercase tracking-wider text-white/40 font-medium">
                  {pendingApproval ? 'Draft to review' : 'Generated draft'}
                </span>
              </div>
              <div
                className="rounded-lg px-3 py-2.5 text-[11.5px] leading-relaxed text-white/70 whitespace-pre-wrap max-h-52 overflow-y-auto"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                {generatedContent}
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* Approval gate */}
      {pendingApproval && (
        <div
          className="flex items-center gap-3 mt-4 pt-4"
          style={{ borderTop: '1px solid var(--color-bg-glass-strong)', background: 'rgba(251,191,36,0.04)', margin: '16px -18px -18px', padding: '16px 18px' }}
        >
          <ShieldCheck size={15} className="text-amber-400 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-medium text-amber-400">Approval required</div>
            <div className="text-[10px] text-white/30 mt-0.5">Review the step above before proceeding.</div>
          </div>
          <button
            onClick={handleReject}
            className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.06] text-white/50 hover:bg-white/[0.1] hover:text-white/70 transition-colors"
          >
            Reject
          </button>
          <button
            onClick={handleApprove}
            className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 transition-colors"
          >
            Approve
          </button>
        </div>
      )}

      {/* Footer — shown after completion */}
      {(phase === 'success' || phase === 'failed') && !pendingApproval && (
        <div
          className="flex items-center justify-between mt-4 pt-4"
          style={{ borderTop: '1px solid var(--color-bg-glass-strong)' }}
        >
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              {phase === 'success'
                ? <CheckCircle2 size={14} className="text-emerald-400" />
                : <XCircle      size={14} className="text-red-400" />
              }
              <span className={`text-[12px] font-medium ${phase === 'success' ? 'text-emerald-400' : 'text-red-400'}`}>
                {phase === 'success' ? (isSimulated ? 'Simulation complete' : 'Workflow complete') : (isSimulated ? 'Simulation failed' : 'Workflow failed')}
              </span>
            </div>
            <div className="text-[10px] text-white/25 pl-5">
              {isSimulated ? 'No messages sent, no files changed.' : 'Real tools were used where connected.'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* View result button — shown when artifact was saved or workflow has a static deepLink */}
            {phase === 'success' && (artifactDeepLink || workflow.output?.deepLink) && (
              <button
                onClick={() => {
                  onClose()
                  navigate(artifactDeepLink ?? workflow.output.deepLink)
                }}
                className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors"
                style={{ background: 'rgba(99,102,241,0.15)', color: 'rgb(165,180,252)', border: '1px solid rgba(99,102,241,0.25)' }}
              >
                View result →
              </button>
            )}
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.06] text-white/60 hover:bg-white/[0.1] hover:text-white/80 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </DraggableModal>
  )
}
