// src/views/workflows/WorkflowEditor.jsx
import { useState } from 'react'
import { X, Save, Loader2, AlertCircle } from 'lucide-react'
import { createWorkflow, updateWorkflow } from './workflowApi.js'

const SCHEDULE_PRESETS = [
  { label: 'Manual only', value: '' },
  { label: 'Every morning at 8 am', value: '0 8 * * *' },
  { label: 'Every weekday at 9 am', value: '0 9 * * 1-5' },
  { label: 'Every Monday at 8 am', value: '0 8 * * 1' },
  { label: 'Every day at noon', value: '0 12 * * *' },
  { label: 'Custom…', value: '__custom__' },
]

function isKnownPreset(cron) {
  return SCHEDULE_PRESETS.some((p) => p.value === (cron ?? ''))
}

// Basic 5-field cron syntax check. Accepts standard cron expressions like
// "0 8 * * *" or "0 9 * * 1-5". Does not validate field ranges exhaustively —
// the daemon will return null for nextRunAt on genuinely invalid expressions.
const CRON_RE = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/
function isValidCronSyntax(expr) {
  return !expr || CRON_RE.test(expr.trim())
}

export default function WorkflowEditor({ workflow = null, onClose, onSaved }) {
  const isNew = !workflow?.id

  const [name, setName]               = useState(workflow?.name ?? '')
  const [description, setDescription] = useState(workflow?.description ?? '')
  const [cronExpr, setCronExpr]       = useState(workflow?.cronExpr ?? '')
  const [stepsJson, setStepsJson]     = useState(
    workflow?.steps?.length
      ? JSON.stringify(workflow.steps, null, 2)
      : '[]'
  )
  // Derive initial customCron from the incoming workflow value once — no useEffect needed.
  // Using useState initializer avoids the stale-dep problem of useEffect([workflow]).
  const [customCron, setCustomCron]   = useState(
    () => !isKnownPreset(workflow?.cronExpr) && !!(workflow?.cronExpr)
  )
  const [saving, setSaving]           = useState(false)
  const [error, setError]             = useState(null)
  const [jsonError, setJsonError]     = useState(null)

  function validateStepsJson(val) {
    try { JSON.parse(val); setJsonError(null); return true }
    catch (e) { setJsonError(e.message); return false }
  }

  async function handleSave() {
    setError(null)
    if (!name.trim()) { setError('Name is required'); return }
    if (cronExpr && !isValidCronSyntax(cronExpr)) {
      setError('Invalid cron expression — expected 5 fields, e.g. "0 8 * * *"')
      return
    }
    let parsedSteps
    try { parsedSteps = JSON.parse(stepsJson) }
    catch (e) { setJsonError(e.message); return }
    const scheduleType = cronExpr ? 'cron' : 'manual'
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        scheduleType,
        cronExpr: cronExpr || null,
        steps: parsedSteps,
      }
      const saved = isNew
        ? await createWorkflow({ ...payload, createdBy: 'user' })
        : await updateWorkflow(workflow.id, payload)
      onSaved?.(saved)
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col bg-[#0d1117] border-l border-white/10 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <h2 className="text-sm font-semibold text-white">
          {isNew ? 'New Workflow' : 'Edit Workflow'}
        </h2>
        <button aria-label="Close" onClick={onClose} disabled={saving} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors disabled:opacity-40 disabled:pointer-events-none">
          <X size={16} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">

        {/* Name */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">Name <span className="text-red-400">*</span></label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Weekly Competitor Roundup"
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-white placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">Description</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="What does this workflow produce?"
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-white placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors resize-none"
          />
        </div>

        {/* Schedule */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">Schedule</label>
          <select
            value={customCron ? '__custom__' : cronExpr}
            onChange={(e) => {
              if (e.target.value === '__custom__') {
                setCustomCron(true)
              } else {
                setCustomCron(false)
                setCronExpr(e.target.value)
              }
            }}
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/30 transition-colors"
          >
            {SCHEDULE_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
          {customCron && (
            <input
              value={cronExpr}
              onChange={(e) => setCronExpr(e.target.value)}
              placeholder="cron expression e.g. 0 8 * * 1-5"
              className="mt-2 w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm font-mono text-white placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors"
            />
          )}
          {cronExpr && (
            <p className="mt-1 text-xs text-white/30">
              Daemon scheduler will notify you when this workflow is due.
            </p>
          )}
        </div>

        {/* Steps JSON */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">
            Steps <span className="text-white/20">(JSON array)</span>
          </label>
          <textarea
            value={stepsJson}
            onChange={(e) => { setStepsJson(e.target.value); validateStepsJson(e.target.value) }}
            rows={10}
            spellCheck={false}
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-xs font-mono text-emerald-300 placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors resize-none"
          />
          {jsonError && (
            <p className="mt-1 text-xs text-red-400 flex items-center gap-1">
              <AlertCircle size={11} /> {jsonError}
            </p>
          )}
          <p className="mt-1.5 text-xs text-white/25">
            Each step: <code className="text-white/40">{'{"id":"s1","type":"ai","label":"Draft post","detail":""}'}</code>
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-400 flex items-center gap-1.5">
            <AlertCircle size={13} /> {error}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-white/10 px-5 py-4 flex items-center justify-end gap-3">
        <button
          onClick={onClose}
          disabled={saving}
          className="px-3.5 py-1.5 text-sm rounded-lg text-white/50 hover:text-white transition-colors disabled:opacity-40 disabled:pointer-events-none"
        >
          Cancel
        </button>
        <button aria-label="Save"
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-4 py-1.5 text-sm rounded-lg bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 transition-colors"
        >
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          {saving ? 'Saving…' : isNew ? 'Create workflow' : 'Save changes'}
        </button>
      </div>
    </div>
  )
}
