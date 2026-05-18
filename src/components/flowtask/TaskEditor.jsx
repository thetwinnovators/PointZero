// src/components/flowtask/TaskEditor.jsx
import { useEffect, useState } from 'react'
import { X, Plus, Trash2 } from 'lucide-react'

const SCHEDULE_TYPES = [
  { id: 'cron',   label: 'Recurring (Cron)' },
  { id: 'once',   label: 'One-time'          },
  { id: 'manual', label: 'Manual only'       },
]

const CRON_PRESETS = [
  { label: 'Every hour',           value: '0 * * * *'   },
  { label: 'Daily at 9am',         value: '0 9 * * *'   },
  { label: 'Weekdays at 9am',      value: '0 9 * * 1-5' },
  { label: 'Monday 9am',           value: '0 9 * * 1'   },
  { label: '1st of month 8am',     value: '0 8 1 * *'   },
]

const TIMEZONES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Denver',
  'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Europe/Berlin',
  'Asia/Tokyo', 'Asia/Singapore', 'Australia/Sydney',
]

const EMPTY_FORM = {
  title: '', description: '', goal: '', scheduleType: 'cron',
  cronExpr: '0 9 * * *', scheduledAt: '', timezone: 'UTC',
  enabled: true, requiresApproval: false, expectedDurationSec: '',
  toolPlan: '', checklist: [],
}

export default function TaskEditor({ task, onSave, onClose }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (task) {
      setForm({
        title:               task.title ?? '',
        description:         task.description ?? '',
        goal:                task.goal ?? '',
        scheduleType:        task.scheduleType ?? 'cron',
        cronExpr:            task.cronExpr ?? '0 9 * * *',
        scheduledAt:         task.scheduledAt
          ? new Date(task.scheduledAt).toISOString().slice(0, 16) : '',
        timezone:            task.timezone ?? 'UTC',
        enabled:             task.enabled ?? true,
        requiresApproval:    task.requiresApproval ?? false,
        expectedDurationSec: task.expectedDurationSec != null ? String(task.expectedDurationSec) : '',
        toolPlan:            task.toolPlan?.join(', ') ?? '',
        checklist:           task.checklist?.map((c) => ({
          label:   c.label   ?? '',
          toolRef: c.toolRef ?? '',
        })) ?? [],
      })
    } else {
      setForm(EMPTY_FORM)
    }
  }, [task])

  function set(key, val) { setForm((f) => ({ ...f, [key]: val })) }

  function addChecklist() { set('checklist', [...form.checklist, { label: '', toolRef: '' }]) }
  function updateChecklist(i, field, val) {
    const next = [...form.checklist]
    next[i] = { ...next[i], [field]: val }
    set('checklist', next)
  }
  function removeChecklist(i) { set('checklist', form.checklist.filter((_, idx) => idx !== i)) }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!form.title.trim()) return
    setSaving(true)
    try {
      await onSave({
        title:               form.title.trim(),
        description:         form.description.trim() || null,
        goal:                form.goal.trim() || null,
        scheduleType:        form.scheduleType,
        cronExpr:            form.scheduleType === 'cron' ? form.cronExpr.trim() : null,
        scheduledAt:         form.scheduleType === 'once' && form.scheduledAt
          ? new Date(form.scheduledAt).getTime() : null,
        timezone:            form.timezone,
        enabled:             form.enabled,
        requiresApproval:    form.requiresApproval,
        expectedDurationSec: form.expectedDurationSec ? Number(form.expectedDurationSec) : null,
        toolPlan:            form.toolPlan.trim()
          ? form.toolPlan.split(',').map((s) => s.trim()).filter(Boolean) : null,
        checklist:           form.checklist
          .filter((c) => c.label.trim())
          .map((c) => ({ label: c.label.trim(), toolRef: c.toolRef.trim() || undefined })),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-[520px] max-h-[85vh] flex flex-col rounded-2xl overflow-hidden"
        style={{
          background: '#0b0e1a',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.7)',
        }}
      >
        {/* Header */}
        <div className="flex items-center px-5 py-4 border-b flex-shrink-0"
          style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
          <h2 className="text-[14px] font-semibold flex-1">{task ? 'Edit Task' : 'New Task'}</h2>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-white/[0.06]"
            style={{ color: 'rgba(255,255,255,0.4)' }}>
            <X size={14} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-5 space-y-4">

          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Title *</label>
            <input required value={form.title} onChange={(e) => set('title', e.target.value)}
              placeholder="e.g. Weekly venture digest" className="glass-input w-full text-sm" />
          </div>

          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Description</label>
            <textarea value={form.description} onChange={(e) => set('description', e.target.value)}
              placeholder="What does this task do?" rows={2}
              className="glass-input w-full text-sm resize-none" />
          </div>

          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Goal</label>
            <input value={form.goal} onChange={(e) => set('goal', e.target.value)}
              placeholder="What outcome are we driving toward?" className="glass-input w-full text-sm" />
          </div>

          {/* Schedule type */}
          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1.5">Schedule Type</label>
            <div className="flex gap-2">
              {SCHEDULE_TYPES.map(({ id, label }) => (
                <button key={id} type="button" onClick={() => set('scheduleType', id)}
                  className={`flex-1 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
                    form.scheduleType === id
                      ? 'text-white border-teal-500/40 bg-teal-500/10'
                      : 'text-white/40 border-white/[0.08] hover:border-white/20'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Cron */}
          {form.scheduleType === 'cron' && (
            <div>
              <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1.5">Cron Expression</label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {CRON_PRESETS.map(({ label, value }) => (
                  <button key={value} type="button" onClick={() => set('cronExpr', value)}
                    className="text-[10px] px-2 py-1 rounded transition-colors text-white/40 hover:text-white/70"
                    style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                    {label}
                  </button>
                ))}
              </div>
              <input value={form.cronExpr} onChange={(e) => set('cronExpr', e.target.value)}
                placeholder="0 9 * * 1" className="glass-input w-full text-sm font-mono" />
            </div>
          )}

          {/* One-time */}
          {form.scheduleType === 'once' && (
            <div>
              <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Run At</label>
              <input type="datetime-local" value={form.scheduledAt}
                onChange={(e) => set('scheduledAt', e.target.value)}
                className="glass-input w-full text-sm" />
            </div>
          )}

          {/* Timezone */}
          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Timezone</label>
            <select value={form.timezone} onChange={(e) => set('timezone', e.target.value)}
              className="glass-input w-full text-sm">
              {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select>
          </div>

          {/* Options */}
          <div className="flex gap-5">
            <label className="flex items-center gap-2 text-[12px] text-white/55 cursor-pointer">
              <input type="checkbox" checked={form.enabled}
                onChange={(e) => set('enabled', e.target.checked)} className="accent-teal-500" />
              Enabled
            </label>
            <label className="flex items-center gap-2 text-[12px] text-white/55 cursor-pointer">
              <input type="checkbox" checked={form.requiresApproval}
                onChange={(e) => set('requiresApproval', e.target.checked)} className="accent-teal-500" />
              Requires Approval
            </label>
          </div>

          {/* Expected duration */}
          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Expected Duration (seconds)</label>
            <input type="number" min="0" value={form.expectedDurationSec}
              onChange={(e) => set('expectedDurationSec', e.target.value)}
              placeholder="e.g. 300" className="glass-input w-full text-sm" />
          </div>

          {/* Tool plan */}
          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Tool Plan (comma-separated)</label>
            <input value={form.toolPlan} onChange={(e) => set('toolPlan', e.target.value)}
              placeholder="web_research, file_write, telegram_notify"
              className="glass-input w-full text-sm" />
          </div>

          {/* Checklist */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[11px] text-white/35 uppercase tracking-wide">Checklist Steps</label>
              <button type="button" onClick={addChecklist}
                className="flex items-center gap-1 text-[11px] transition-colors"
                style={{ color: 'rgba(45,212,191,0.6)' }}>
                <Plus size={11} /> Add step
              </button>
            </div>
            {form.checklist.map((item, i) => (
              <div key={i} className="flex items-center gap-2 mb-1.5">
                <input value={item.label} onChange={(e) => updateChecklist(i, 'label', e.target.value)}
                  placeholder={`Step ${i + 1}`} className="glass-input flex-1 text-[12px] py-1.5" />
                <input value={item.toolRef} onChange={(e) => updateChecklist(i, 'toolRef', e.target.value)}
                  placeholder="tool" className="glass-input w-24 text-[12px] py-1.5 font-mono" />
                <button type="button" onClick={() => removeChecklist(i)}
                  className="p-1.5 rounded hover:bg-white/[0.06]" style={{ color: 'rgba(255,255,255,0.25)' }}>
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>

        </form>

        {/* Footer */}
        <div className="flex justify-end gap-2 px-5 py-4 border-t flex-shrink-0"
          style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
          <button type="button" onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-[13px] text-white/45 hover:text-white/70 transition-colors">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving || !form.title.trim()}
            className="px-4 py-1.5 rounded-lg text-[13px] font-medium transition-colors disabled:opacity-40"
            style={{
              background: 'rgba(13,148,136,0.15)',
              border: '1px solid rgba(45,212,191,0.25)',
              color: '#2dd4bf',
            }}
          >
            {saving ? 'Saving…' : task ? 'Save Changes' : 'Create Task'}
          </button>
        </div>
      </div>
    </div>
  )
}
