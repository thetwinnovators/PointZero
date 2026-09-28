// src/components/flowtask/TaskEditor.jsx
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Plus, Trash2, ChevronDown, Check } from 'lucide-react'
import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'

// ── Built-in automation tool catalogue ───────────────────────────────────────
// These are always available regardless of which MCP integrations are connected.
const BUILTIN_TOOLS = [
  { toolName: 'web_research',       displayName: 'Web Research',       group: 'Research'  },
  { toolName: 'web_scrape',         displayName: 'Web Scrape',         group: 'Research'  },
  { toolName: 'rss_fetch',          displayName: 'RSS Fetch',          group: 'Research'  },
  { toolName: 'file_read',          displayName: 'File Read',          group: 'Files'     },
  { toolName: 'file_write',         displayName: 'File Write',         group: 'Files'     },
  { toolName: 'file_append',        displayName: 'File Append',        group: 'Files'     },
  { toolName: 'telegram_notify',    displayName: 'Telegram Notify',    group: 'Notify'    },
  { toolName: 'email_send',         displayName: 'Email Send',         group: 'Notify'    },
  { toolName: 'flowagent_summarise',  displayName: 'FlowAgent Summarise',  group: 'FlowAgent'   },
  { toolName: 'flowagent_save_signal',displayName: 'FlowAgent Save Signal',group: 'FlowAgent'   },
  { toolName: 'llm_run',            displayName: 'LLM Run',            group: 'AI'        },
  { toolName: 'code_exec',          displayName: 'Code Exec',          group: 'AI'        },
  { toolName: 'schedule_cron',      displayName: 'Schedule Cron',      group: 'System'    },
  { toolName: 'http_request',       displayName: 'HTTP Request',       group: 'System'    },
]

// ── ToolPlanPicker ────────────────────────────────────────────────────────────
function ToolPlanPicker({ value, onChange }) {
  const [open, setOpen]       = useState(false)
  const [query, setQuery]     = useState('')
  const containerRef          = useRef(null)
  const inputRef              = useRef(null)

  // Merge live MCP tools with builtins (dedup by toolName)
  const mcpTools = localMCPStorage.listTools().map((t) => ({
    toolName:    t.toolName,
    displayName: t.displayName,
    group:       t.tags?.[0] ?? 'MCP',
  }))
  const allTools = [...mcpTools]
  const builtinNames = new Set(mcpTools.map((t) => t.toolName))
  for (const b of BUILTIN_TOOLS) {
    if (!builtinNames.has(b.toolName)) allTools.push(b)
  }

  // Filter by query
  const q = query.toLowerCase()
  const filtered = q
    ? allTools.filter((t) =>
        t.toolName.toLowerCase().includes(q) ||
        t.displayName.toLowerCase().includes(q)
      )
    : allTools

  // Group for display
  const groups = {}
  for (const t of filtered) {
    if (!groups[t.group]) groups[t.group] = []
    groups[t.group].push(t)
  }

  // Close on outside click / Escape
  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false)
    }
    function onKey(e) { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function toggle(toolName) {
    onChange(
      value.includes(toolName)
        ? value.filter((n) => n !== toolName)
        : [...value, toolName]
    )
  }

  function addCustom() {
    const name = query.trim()
    if (!name || value.includes(name)) return
    onChange([...value, name])
    setQuery('')
  }

  // Is the typed query a new custom name?
  const isCustomNew = query.trim() && !allTools.some(
    (t) => t.toolName.toLowerCase() === query.trim().toLowerCase()
  )

  return (
    <div ref={containerRef} className="relative">
      {/* Pill container (acts as the trigger) */}
      <div
        className="glass-input w-full min-h-[36px] flex flex-wrap items-center gap-1 px-2 py-1.5 cursor-text"
        style={{ paddingRight: 28 }}
        onClick={() => { setOpen(true); setTimeout(() => inputRef.current?.focus(), 0) }}
      >
        {value.length === 0 && !open && (
          <span className="text-[13px]" style={{ color: 'rgba(255,255,255,0.2)' }}>
            Select tools…
          </span>
        )}
        {value.map((name) => {
          const meta = allTools.find((t) => t.toolName === name)
          return (
            <span
              key={name}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium flex-shrink-0"
              style={{
                background: 'rgba(99,102,241,0.15)',
                border:     '1px solid rgba(99,102,241,0.3)',
                color:      'var(--color-info)',
              }}
            >
              {meta?.displayName ?? name}
              <button aria-label="Toggle"
                type="button"
                onClick={(e) => { e.stopPropagation(); toggle(name) }}
                className="hover:opacity-70 transition-opacity"
                style={{ color: 'rgba(165,180,252,0.6)', lineHeight: 1 }}
              >
                <X size={9} />
              </button>
            </span>
          )
        })}
        {open && (
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); if (isCustomNew) addCustom() }
            }}
            placeholder="Search or type custom…"
            className="flex-1 min-w-[120px] bg-transparent outline-none text-[12px]"
            style={{ color: 'rgba(255,255,255,0.75)' }}
          />
        )}
        {/* Chevron */}
        <ChevronDown
          size={13}
          style={{
            position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
            color: 'rgba(255,255,255,0.2)', pointerEvents: 'none',
            transition: 'transform 0.15s',
            ...(open ? { transform: 'translateY(-50%) rotate(180deg)' } : {}),
          }}
        />
      </div>

      {/* Dropdown */}
      {open && (
        <div
          className="absolute left-0 right-0 z-[10001] bottom-full mb-1 rounded-lg overflow-hidden"
          style={{
            background:  '#0e1224',
            border:      '1px solid var(--color-border-subtle)',
            boxShadow:   '0 12px 32px rgba(0,0,0,0.6)',
            maxHeight:   220,
            overflowY:   'auto',
          }}
        >
          {/* "Add custom" row */}
          {isCustomNew && (
            <button
              type="button"
              onClick={addCustom}
              className="w-full text-left flex items-center gap-2 px-3 py-2 text-[12px] hover:bg-white/[0.04] transition-colors border-b"
              style={{ borderColor: 'var(--color-bg-glass-strong)', color: 'var(--color-info)' }}
            >
              <Plus size={11} />
              Add "{query.trim()}" as custom tool
            </button>
          )}

          {filtered.length === 0 && !isCustomNew && (
            <div className="px-3 py-4 text-[12px] text-center" style={{ color: 'rgba(255,255,255,0.2)' }}>
              No tools found
            </div>
          )}

          {Object.entries(groups).map(([group, tools]) => (
            <div key={group}>
              <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest"
                style={{ color: 'rgba(255,255,255,0.2)' }}>
                {group}
              </div>
              {tools.map((t) => {
                const selected = value.includes(t.toolName)
                return (
                  <button aria-label="Toggle"
                    key={t.toolName}
                    type="button"
                    onClick={() => toggle(t.toolName)}
                    className="w-full text-left flex items-center gap-2.5 px-3 py-2 text-[12px] transition-colors hover:bg-white/[0.04]"
                    style={{ color: selected ? 'var(--color-info)' : 'rgba(255,255,255,0.65)' }}
                  >
                    <span
                      className="flex-shrink-0 w-4 h-4 rounded flex items-center justify-center"
                      style={{
                        background: selected ? 'rgba(99,102,241,0.3)' : 'rgba(255,255,255,0.05)',
                        border:     selected ? '1px solid rgba(99,102,241,0.5)' : '1px solid rgba(255,255,255,0.12)',
                      }}
                    >
                      {selected && <Check size={9} style={{ color: 'var(--color-info)' }} />}
                    </span>
                    <span className="flex-1 truncate">{t.displayName}</span>
                    <span className="text-[10px] font-mono" style={{ color: 'rgba(255,255,255,0.2)' }}>
                      {t.toolName}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Form constants ────────────────────────────────────────────────────────────
const SCHEDULE_TYPES = [
  { id: 'cron',   label: 'Recurring (Cron)' },
  { id: 'once',   label: 'One-time'          },
  { id: 'manual', label: 'Manual only'       },
]

const CRON_PRESETS = [
  { label: 'Every hour',       value: '0 * * * *'   },
  { label: 'Daily at 9am',     value: '0 9 * * *'   },
  { label: 'Weekdays at 9am',  value: '0 9 * * 1-5' },
  { label: 'Monday 9am',       value: '0 9 * * 1'   },
  { label: '1st of month 8am', value: '0 8 1 * *'   },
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
  toolPlan: [],   // array of tool names
  checklist: [],
}

// ── Main editor ───────────────────────────────────────────────────────────────
export default function TaskEditor({ task, defaults, onSave, onClose }) {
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
        toolPlan:            Array.isArray(task.toolPlan) ? task.toolPlan : (task.toolPlan ?? []),
        checklist:           task.checklist?.map((c) => ({
          label:   c.label   ?? '',
          toolRef: c.toolRef ?? '',
        })) ?? [],
      })
    } else {
      // Merge any pre-fill defaults (e.g. from clicking a calendar day)
      setForm({ ...EMPTY_FORM, ...(defaults ?? {}) })
    }
  }, [task, defaults])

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
        toolPlan:            form.toolPlan.length > 0 ? form.toolPlan : null,
        checklist:           form.checklist
          .filter((c) => c.label.trim())
          .map((c) => ({ label: c.label.trim(), toolRef: c.toolRef.trim() || undefined })),
      })
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-[540px] flex flex-col rounded-xl overflow-hidden"
        style={{
          maxHeight: 'min(92vh, 820px)',
          background: '#0b0e1a',
          border: '1px solid var(--color-border-subtle)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.7)',
        }}
      >
        {/* Header */}
        <div className="flex items-center px-5 py-4 border-b flex-shrink-0"
          style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
          <h2 className="text-[14px] font-semibold flex-1">{task ? 'Edit Task' : 'New Task'}</h2>
          <button aria-label="Close" onClick={onClose} className="p-1.5 rounded-md hover:bg-white/[0.06]"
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
                    style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}>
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

          {/* Tool plan — multi-select picker */}
          <div>
            <label className="block text-[11px] text-white/35 uppercase tracking-wide mb-1">Tool Plan</label>
            <ToolPlanPicker
              value={form.toolPlan}
              onChange={(tools) => set('toolPlan', tools)}
            />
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
                <button aria-label="Remove checklist" type="button" onClick={() => removeChecklist(i)}
                  className="p-1.5 rounded hover:bg-white/[0.06]" style={{ color: 'rgba(255,255,255,0.25)' }}>
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>

        </form>

        {/* Footer */}
        <div className="flex justify-end gap-2 px-5 py-4 border-t flex-shrink-0"
          style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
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
              color: 'var(--color-success)',
            }}
          >
            {saving ? 'Saving…' : task ? 'Save Changes' : 'Create Task'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
