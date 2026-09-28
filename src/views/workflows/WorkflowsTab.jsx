// src/views/workflows/WorkflowsTab.jsx
import { useState, useEffect, useRef } from 'react'

import { useNavigate } from 'react-router-dom'
import {
  Play, SlidersHorizontal, Pin, PinOff, X, Clock, Pencil,
  Database, Sparkles, Cpu, SendHorizontal, ShieldCheck, Zap as ZapExec,
  ScrollText, CalendarClock, CheckCircle2, XCircle, TrendingUp,
  Copy, FileCode, HelpCircle, Layers,
} from 'lucide-react'
import { WORKFLOWS } from './workflowData.js'
import Pagination from '../../components/ui/Pagination.jsx'
import { useWorkflowStatus } from './useWorkflowStatus.js'
import { getExecutions } from './executionStorage.js'
import { ContextMenu } from '../../components/ui/ContextMenu.jsx'
import { useContextMenu } from '../../hooks/useContextMenu.js'
import { useInViewCards } from '../../hooks/useInViewCards.js'
import { buildExplainPrompt } from '../../lib/flowAI/buildExplainPrompt.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'

// ── Integration label helpers ──────────────────────────────────────────────────

const INTEGRATION_TYPE_MAP = {
  telegram: 'telegram', daemon: 'local', docker_mcp: 'docker-mcp',
  higgsfield: 'higgsfield', fal: 'fal', buffer: 'buffer',
  desktop_commander: 'desktop-commander',
}
const INTEGRATION_DISPLAY = {
  telegram: 'Telegram', daemon: 'Daemon', docker_mcp: 'Docker MCP',
  higgsfield: 'Higgsfield', fal: 'Fal.ai', buffer: 'Buffer',
  desktop_commander: 'Desktop Commander',
}

// ── Step type config ───────────────────────────────────────────────────────────

const STEP_CONFIG = {
  read:     { Icon: Database,       color: 'text-sky-400',     bg: 'bg-sky-500/10' },
  ai:       { Icon: Sparkles,       color: 'text-purple-400',  bg: 'bg-purple-500/10' },
  compute:  { Icon: Cpu,            color: 'text-indigo-400',  bg: 'bg-indigo-500/10' },
  send:     { Icon: SendHorizontal, color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
  approval: { Icon: ShieldCheck,    color: 'text-amber-400',   bg: 'bg-amber-500/10' },
  exec:     { Icon: ZapExec,        color: 'text-red-400',     bg: 'bg-red-500/10' },
}

// ── Style helpers ──────────────────────────────────────────────────────────────

export function approvalColor(mode) {
  switch (mode) {
    case 'Auto':              return 'text-emerald-400'
    case 'Approval required': return 'text-amber-400'
    case 'Read only':         return 'text-sky-400'
    case 'Restricted':        return 'text-red-400'
    default:                  return 'text-white/35'
  }
}

export function dotClass(state) {
  return state === 'runnable' ? 'bg-emerald-400' : state === 'degraded' ? 'bg-amber-400' : 'bg-red-400/70'
}

export function dotTitle(state, missing) {
  if (state === 'runnable') return 'All integrations connected'
  if (state === 'degraded') return `Missing: ${missing.join(', ')}`
  return `Offline — connect: ${missing.join(', ')}`
}

// ── WorkflowCard ───────────────────────────────────────────────────────────────

function WorkflowCard({ workflow, onPin, isPinned, onClick, onRun, onEditWorkflow }) {
  const { connectionState, isRunnable, missingIntegrations } = useWorkflowStatus(workflow)
  const menu = useContextMenu()

  function handleRun(e) {
    e.stopPropagation()
    onRun?.(workflow)
  }

  function handlePin(e) {
    e.stopPropagation()
    onPin(workflow.id, !isPinned)
  }

  function buildItems() {
    const items = []
    if (workflow.isRunnable !== false) {
      items.push({ label: 'Run now', icon: Play, onClick: () => onRun?.(workflow) })
    }
    items.push({ label: isPinned ? 'Unpin' : 'Pin to top', icon: Pin, onClick: () => onPin?.(workflow.id, !isPinned) })
    if (onEditWorkflow) {
      items.push({ label: 'Edit', icon: FileCode, onClick: () => onEditWorkflow?.(workflow) })
    }
    items.push({ divider: true })
    items.push({ label: 'Copy name', icon: Copy, onClick: () => navigator.clipboard.writeText(workflow.name) })
    items.push({ divider: true })
    items.push({
      label: `Explain this workflow`,
      icon: HelpCircle,
      onClick: () => openChatWithMessage(
        buildExplainPrompt({ kind: 'entity', target: { viewId: 'workflows', entity: { type: 'workflow', id: workflow.id, label: workflow.name } }, routeContext: null })
      ),
    })
    items.push({
      label: 'Explain Workflows',
      icon: Layers,
      onClick: () => openChatWithMessage(
        buildExplainPrompt({ kind: 'feature', target: { viewId: 'workflows', feature: { id: 'workflows' } }, routeContext: null })
      ),
    })
    return items
  }

  return (
    <div
      className="canvas-card group relative flex flex-col rounded-lg p-4 transition-all cursor-pointer bg-white/[0.025] border border-white/[0.07] hover:bg-white/[0.045] hover:border-white/[0.15]"
      data-fm-entity="workflow"
      data-fm-entity-id={workflow.id}
      data-fm-entity-label={workflow.name}
      onClick={onClick}
      onContextMenu={(e) => menu.open(e, buildItems())}
    >
      <button
        onClick={handlePin}
        className={`absolute top-3 right-3 p-1 rounded transition-all ${
          isPinned
            ? 'opacity-100 text-indigo-400 hover:text-indigo-300'
            : 'opacity-0 group-hover:opacity-100 text-white/25 hover:text-white/60'
        }`}
        title={isPinned ? 'Unpin' : 'Pin to top'}
      >
        {isPinned ? <PinOff size={11} /> : <Pin size={11} />}
      </button>

      <div className="text-[13px] font-semibold text-white/85 pr-5 leading-snug">{workflow.name}</div>
      <div className="text-[11.5px] text-white/40 mt-1.5 leading-relaxed line-clamp-2 flex-1 min-h-[2.75rem]">
        {workflow.description}
      </div>

      <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/[0.05]">
        <div className="flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotClass(connectionState)}`}
            title={dotTitle(connectionState, missingIntegrations)}
          />
          <span className={`text-[10px] font-medium ${approvalColor(workflow.approvalMode)}`}>
            {workflow.approvalMode}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-white/25">{workflow.triggerType}</span>
          <button
            onClick={(e) => { e.stopPropagation(); onEditWorkflow?.(workflow) }}
            className="p-1 rounded text-white/30 hover:text-white/70 transition-colors"
            title="Edit workflow"
          >
            <Pencil size={13} />
          </button>
          {isRunnable && (
            <button
              onClick={handleRun}
              className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 hover:text-indigo-300 transition-colors"
              title={`Run ${workflow.name}`}
            >
              <Play size={10} />
            </button>
          )}
          {!isRunnable && workflow.requiredIntegrations?.includes('desktop_commander') && (
            <a
              href="/connections"
              onClick={(e) => e.stopPropagation()}
              className="text-[10px] text-indigo-400/70 hover:text-indigo-400 transition-colors whitespace-nowrap"
              title="Connect Desktop Commander to run this workflow"
            >
              Connect DC →
            </a>
          )}
        </div>
      </div>
      <ContextMenu {...menu} open={menu.isOpen} onClose={menu.close} />
    </div>
  )
}

// ── WorkflowDrawer ─────────────────────────────────────────────────────────────

// ── Drawer helpers ─────────────────────────────────────────────────────────────

function relativeTime(ts) {
  if (!ts) return null
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60)  return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60)  return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24)  return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function inferOutputDestination(workflow) {
  if (workflow.output?.label) return workflow.output.label
  switch (workflow.output?.kind) {
    case 'health_panel':  return `Health: ${workflow.output.panelName || 'Dashboard'}`
    case 'content_draft': return 'Flow Drafts'
    case 'venture_idea':  return 'Venture Flow'
    case 'generated_doc': return 'Generated Docs (PDF + Markdown)'
    case 'notification':  return workflow.output.viaTelegram ? 'In-app + Telegram' : 'In-app notification'
    default:              return 'In-app notification'
  }
}

function DrawerRow({ label, children }) {
  return (
    <div className="flex items-center justify-between py-[5px]">
      <span className="text-[10.5px] text-white/30">{label}</span>
      <span className="text-[10.5px] text-white/65 text-right">{children}</span>
    </div>
  )
}

// ── WorkflowDrawer ─────────────────────────────────────────────────────────────

export function WorkflowDrawer({ workflow, integrations, onClose, onPin, isPinned, onRun }) {
  const { connectionState, isRunnable } = useWorkflowStatus(workflow)
  const navigate = useNavigate()

  // Last execution for this workflow
  const lastExec = getExecutions().find((e) => e.workflowId === workflow.id) ?? null
  const lastRunLabel = lastExec ? relativeTime(lastExec.startedAt) : 'Never run'
  const outputDest   = inferOutputDestination(workflow)

  return (
    <div
      className="flex-shrink-0 flex flex-col overflow-hidden"
      style={{ width: '380px', background: 'rgb(13,13,21)', borderLeft: '1px solid var(--color-border-subtle)', boxShadow: '-12px 0 40px rgba(0,0,0,0.4)' }}
    >
        {/* Header */}
        <div
          className="flex items-start gap-3 px-5 pt-5 pb-4"
          style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
        >
          <div className="flex-1 min-w-0">
            <div className="text-[14px] font-semibold text-white/90 leading-snug">{workflow.name}</div>
            <div className="text-[11.5px] text-white/45 mt-1 leading-relaxed">{workflow.description}</div>
          </div>
          <button aria-label="Close"
            onClick={onClose}
            className="flex-shrink-0 mt-0.5 p-1.5 rounded text-white/25 hover:text-white/60 transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        {/* Why you need this */}
        {workflow.whyYouNeedThis && (
          <div
            className="px-5 py-3"
            style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
          >
            <div className="text-[10px] uppercase tracking-wider text-white/25 mb-1.5">Why you need this</div>
            <p className="text-[11.5px] text-white/55 leading-relaxed">{workflow.whyYouNeedThis}</p>
          </div>
        )}

        {/* Meta chips */}
        <div
          className="px-5 py-3 flex flex-wrap gap-1.5"
          style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
        >
          {[workflow.category, workflow.subgroup, workflow.triggerType, `${workflow.valueLevel} value`, `${workflow.riskLevel} risk`]
            .filter(Boolean)
            .map((label) => (
              <span key={label} className="text-[10px] px-2 py-0.5 rounded border bg-white/[0.04] text-white/45 border-white/10">
                {label}
              </span>
            ))}
          <span className={`text-[10px] px-2 py-0.5 rounded border bg-white/[0.04] border-white/10 ${approvalColor(workflow.approvalMode)}`}>
            {workflow.approvalMode}
          </span>
          {workflow.moneyImpactType && (
            <span className="text-[10px] px-2 py-0.5 rounded border bg-emerald-500/[0.07] text-emerald-400/70 border-emerald-500/15 inline-flex items-center gap-1">
              <TrendingUp size={8} />
              {workflow.moneyImpactType}
            </span>
          )}
        </div>

        {/* Run status */}
        <div
          className="px-5 py-3"
          style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
        >
          <div className="text-[10px] uppercase tracking-wider text-white/25 mb-1.5">Run status</div>
          <DrawerRow label="Last run">
            {lastExec ? (
              <span className="flex items-center gap-1.5">
                {lastExec.status === 'success'
                  ? <CheckCircle2 size={10} className="text-emerald-400" />
                  : <XCircle      size={10} className="text-red-400" />
                }
                <span className={lastExec.status === 'success' ? 'text-emerald-400' : 'text-red-400'}>
                  {lastRunLabel}
                </span>
              </span>
            ) : '—'}
          </DrawerRow>
          <DrawerRow label="Next run">
            {workflow.schedule ?? (workflow.triggerType === 'Manual' ? 'On demand' : workflow.triggerType === 'Event-based' ? 'On event' : '—')}
          </DrawerRow>
          <DrawerRow label="Output to">{outputDest}</DrawerRow>
          <DrawerRow label="Money impact">{workflow.moneyImpactType ?? '—'}</DrawerRow>
        </div>

        {/* Integrations */}
        <div
          className="px-5 py-3"
          style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
        >
          <div className="text-[10px] uppercase tracking-wider text-white/25 mb-2">Required integrations</div>
          {workflow.requiredIntegrations.map((key) => {
            const type = INTEGRATION_TYPE_MAP[key] ?? key
            const integration = integrations.find((i) => i.type === type)
            const status = integration?.status ?? 'disconnected'
            const d =
              status === 'connected' ? 'bg-emerald-400' :
              status === 'error'     ? 'bg-red-400' :
              status === 'pending'   ? 'bg-amber-400' : 'bg-white/20'
            return (
              <div key={key} className="flex items-center justify-between py-1">
                <span className="text-[11.5px] text-white/60">{INTEGRATION_DISPLAY[key] ?? key}</span>
                <div className="flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${d}`} />
                  <span className="text-[10px] text-white/35 capitalize">{status}</span>
                </div>
              </div>
            )
          })}
        </div>

        {/* Tools */}
        {workflow.requiredTools?.length > 0 && (
          <div
            className="px-5 py-3"
            style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
          >
            <div className="text-[10px] uppercase tracking-wider text-white/25 mb-2">Tools used</div>
            <div className="flex flex-wrap gap-1.5">
              {workflow.requiredTools.map((tool) => (
                <span
                  key={tool}
                  className="text-[10px] px-2 py-0.5 rounded font-mono text-white/45 border border-white/8"
                  style={{ background: 'var(--color-bg-glass)' }}
                >
                  {tool}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Steps */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="text-[10px] uppercase tracking-wider text-white/25 mb-3">Workflow steps</div>
          {(workflow.steps ?? []).map((step, i) => {
            const cfg = STEP_CONFIG[step.type] ?? STEP_CONFIG.read
            const { Icon } = cfg
            const isLast = i === (workflow.steps?.length ?? 0) - 1
            return (
              <div key={step.id} className="flex gap-3">
                <div className="flex flex-col items-center flex-shrink-0">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center ${cfg.bg}`}>
                    <Icon size={10} className={cfg.color} />
                  </div>
                  {!isLast && <div className="w-px flex-1 my-1 min-h-[14px]" style={{ background: 'var(--color-bg-glass-strong)' }} />}
                </div>
                <div className="pb-3 min-w-0">
                  <div className="text-[12px] font-medium text-white/75 leading-snug">{step.label}</div>
                  {step.detail && (
                    <div className="text-[11px] text-white/35 mt-0.5 leading-relaxed">{step.detail}</div>
                  )}
                </div>
              </div>
            )
          })}
          {!workflow.steps?.length && (
            <div className="text-[11.5px] text-white/25 italic">No steps defined yet.</div>
          )}
        </div>

        {/* Footer actions */}
        <div
          className="px-5 py-4 flex flex-col gap-2"
          style={{ borderTop: '1px solid var(--color-bg-glass-strong)' }}
        >
          {/* Primary: Run / Connect */}
          {isRunnable ? (
            <button
              onClick={() => onRun?.(workflow)}
              className="flex items-center justify-center gap-2 py-2 rounded-lg text-[12px] font-medium text-indigo-300 transition-colors hover:brightness-110"
              style={{ background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.2)' }}
            >
              <Play size={12} />
              Run now
            </button>
          ) : (
            <div
              className="flex items-center justify-center py-2 rounded-lg text-[11px] text-white/25"
              style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
            >
              Connect integrations to run
            </div>
          )}

          {/* Secondary: View log + Edit schedule + Pin */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => { onClose(); navigate('/workflows?tab=executions') }}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] text-white/40 border border-white/[0.08] hover:text-white/65 hover:border-white/15 transition-colors"
            >
              <ScrollText size={11} />
              View log
            </button>
            {workflow.triggerType === 'Scheduled' && (
              <button
                onClick={() => { onClose(); navigate('/workflows?tab=scheduled') }}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] text-white/40 border border-white/[0.08] hover:text-white/65 hover:border-white/15 transition-colors"
              >
                <CalendarClock size={11} />
                Edit schedule
              </button>
            )}
            <button
              onClick={() => onPin(workflow.id, !isPinned)}
              className={`p-1.5 rounded-lg border transition-colors ${
                isPinned
                  ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/15'
                  : 'border-white/[0.08] text-white/30 hover:text-white/60 hover:border-white/15'
              }`}
              title={isPinned ? 'Unpin' : 'Pin to top'}
            >
              {isPinned ? <PinOff size={13} /> : <Pin size={13} />}
            </button>
          </div>
        </div>
    </div>
  )
}

// ── Filter panel helpers ───────────────────────────────────────────────────────

function CheckItem({ label, checked, onToggle }) {
  // ── The label had nothing to label ────────────────────────────────────────
  //
  // This was a <label> around a <div onClick> and a <span onClick>, with no
  // form control anywhere inside it. A <label> forwards a click to its control;
  // with no control there was nothing to forward to, so the two handlers were
  // the whole mechanism and the filter was reachable by mouse alone.
  //
  // A real checkbox, visually hidden rather than display:none — which would
  // take it out of the tab order and defeat the point — restores the tab stop,
  // the space key, the checked state announcement and the label association,
  // all without a line of keyboard handling. The div below is now decoration
  // and says so.
  return (
    <label className="flex items-center gap-2 py-[5px] cursor-pointer group select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="sr-only peer"
      />
      <div
        aria-hidden="true"
        className={`w-3.5 h-3.5 rounded flex items-center justify-center border flex-shrink-0 transition-colors
          peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400/70 ${
          checked ? 'bg-indigo-500 border-indigo-400' : 'border-white/20 group-hover:border-white/40'
        }`}
      >
        {checked && (
          <svg width="8" height="6" viewBox="0 0 8 6" fill="none">
            <path d="M1 3L3 5L7 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      <span className="text-[11px] text-white/50 group-hover:text-white/75 transition-colors leading-none">
        {label}
      </span>
    </label>
  )
}


function FilterSection({ title, options, selected, onToggle, onClear }) {
  return (
    <div className="mb-4">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] uppercase tracking-wider text-white/25 font-medium">{title}</span>
        {selected.length > 0 && (
          <button onClick={onClear} className="text-[10px] text-indigo-400/60 hover:text-indigo-400 transition-colors">
            Clear
          </button>
        )}
      </div>
      {options.map((opt) => (
        <CheckItem key={opt} label={opt} checked={selected.includes(opt)} onToggle={() => onToggle(opt)} />
      ))}
    </div>
  )
}

// ── ScheduleToggle ────────────────────────────────────────────────────────────

export function ScheduleToggle({ enabled, onToggle }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onToggle() }}
      className={`relative flex-shrink-0 w-8 h-[18px] rounded-full transition-colors ${
        enabled ? 'bg-indigo-500' : 'bg-white/15 hover:bg-white/25'
      }`}
      title={enabled ? 'Disable schedule' : 'Enable schedule'}
    >
      <span
        className={`absolute top-[3px] w-3 h-3 rounded-full bg-white shadow transition-all ${
          enabled ? 'left-[17px]' : 'left-[3px]'
        }`}
      />
    </button>
  )
}

// ── ScheduledRow ──────────────────────────────────────────────────────────────

export function ScheduledRow({ workflow, isEnabled, onToggle, onOpen }) {
  const { connectionState, missingIntegrations } = useWorkflowStatus(workflow)

  return (
    <div
      className="flex items-center gap-4 px-4 py-3 rounded-lg cursor-pointer transition-colors hover:bg-white/[0.03]"
      onClick={() => onOpen(workflow)}
    >
      <ScheduleToggle enabled={isEnabled} onToggle={onToggle} />

      {/* Name + description */}
      <div className="flex-1 min-w-0">
        <div className="text-[12.5px] font-medium text-white/80 truncate leading-snug">{workflow.name}</div>
        <div className="text-[10.5px] text-white/30 mt-0.5 truncate">{workflow.description}</div>
      </div>

      {/* Schedule */}
      <div className="flex items-center gap-1.5 flex-shrink-0 w-36">
        <Clock size={10} className="text-white/20 flex-shrink-0" />
        <span className="text-[11px] text-white/50 font-mono">{workflow.schedule ?? '—'}</span>
      </div>

      {/* Category */}
      <span
        className="text-[10px] px-2 py-0.5 rounded flex-shrink-0 border border-white/[0.07] text-white/35"
        style={{ background: 'rgba(255,255,255,0.03)' }}
      >
        {workflow.category}
      </span>

      {/* Approval */}
      <span className={`text-[10px] flex-shrink-0 w-32 ${approvalColor(workflow.approvalMode)}`}>
        {workflow.approvalMode}
      </span>

      {/* Connection */}
      <div className="flex items-center gap-1.5 flex-shrink-0 w-20">
        <span
          className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotClass(connectionState)}`}
          title={dotTitle(connectionState, missingIntegrations)}
        />
        <span className="text-[10px] text-white/30 capitalize">{connectionState}</span>
      </div>

      {/* Last run */}
      <div className="text-[10px] text-white/20 flex-shrink-0 w-14 text-right">—</div>
      {/* Next run */}
      <div className="text-[10px] text-white/20 flex-shrink-0 w-14 text-right">—</div>
    </div>
  )
}

// ── Shared constants (also used by ScheduledTab) ─────────────────────────────

export const SCHEDULED = WORKFLOWS.filter((w) => w.triggerType === 'Scheduled')

const WORKFLOWS_PAGE_SIZE = 12

// ── WorkflowsTab ───────────────────────────────────────────────────────────────

const ALL_CATEGORIES = [...new Set(WORKFLOWS.map((w) => w.category))]
const ALL_APPROVAL   = [...new Set(WORKFLOWS.map((w) => w.approvalMode))]
const ALL_TRIGGERS   = [...new Set(WORKFLOWS.map((w) => w.triggerType))]
const ALL_SUBGROUPS  = [...new Set(WORKFLOWS.map((w) => w.subgroup).filter(Boolean))]

export default function WorkflowsTab({ onWorkflowSelect, pinnedIds = [], onPin, onRun, onEditWorkflow }) {
  const [filterOpen,       setFilterOpen]       = useState(true)
  const [selCategories,    setSelCategories]    = useState([])
  const [selApproval,      setSelApproval]      = useState([])
  const [selTriggers,      setSelTriggers]      = useState([])
  const [selSubgroups,     setSelSubgroups]     = useState([])
  const [page,             setPage]             = useState(1)
  const workflowsRef = useRef(null)
  useInViewCards(workflowsRef)

  function toggle(setter, value) {
    setter((prev) => prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value])
  }

  // Reset to page 1 whenever any filter changes
  useEffect(() => { setPage(1) }, [
    selCategories.join(','),
    selApproval.join(','),
    selTriggers.join(','),
    selSubgroups.join(','),
  ])

  const activeCount = selCategories.length + selApproval.length + selTriggers.length + selSubgroups.length

  const filtered = WORKFLOWS.filter((w) => {
    if (selCategories.length && !selCategories.includes(w.category))         return false
    if (selApproval.length   && !selApproval.includes(w.approvalMode))       return false
    if (selTriggers.length   && !selTriggers.includes(w.triggerType))        return false
    if (selSubgroups.length  && !selSubgroups.includes(w.subgroup ?? ''))    return false
    return true
  })

  const runnableCount  = filtered.filter((w) => w.isRunnable).length
  const scheduledCount = filtered.filter((w) => w.triggerType === 'Scheduled').length

  const pinnedFiltered = filtered.filter((w) => pinnedIds.includes(w.id))
  const unpinned       = filtered.filter((w) => !pinnedIds.includes(w.id))

  const wfPageCount  = Math.ceil(unpinned.length / WORKFLOWS_PAGE_SIZE)
  const pagedUnpinned = unpinned.slice((page - 1) * WORKFLOWS_PAGE_SIZE, page * WORKFLOWS_PAGE_SIZE)

  return (
    <>
      <div className="flex gap-5 items-start">
        {/* Filter sidebar — LEFT */}
        {filterOpen && (
          <div
            className="flex-shrink-0 w-[196px]"
            style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid var(--color-bg-glass-strong)', borderRadius: 'var(--radius-lg)', padding: '14px 16px' }}
            data-fm-feature="workflows-palette"
          >
            <div className="flex items-center justify-between mb-4">
              <span className="text-[11px] font-medium text-white/50">Filters</span>
              <button aria-label="Close the filters" onClick={() => setFilterOpen(false)} className="text-white/20 hover:text-white/55 transition-colors">
                <X size={12} />
              </button>
            </div>
            <FilterSection title="Category" options={ALL_CATEGORIES} selected={selCategories} onToggle={(v) => toggle(setSelCategories, v)} onClear={() => setSelCategories([])} />
            <FilterSection title="Approval" options={ALL_APPROVAL}   selected={selApproval}   onToggle={(v) => toggle(setSelApproval, v)}   onClear={() => setSelApproval([])} />
            <FilterSection title="Trigger"  options={ALL_TRIGGERS}   selected={selTriggers}   onToggle={(v) => toggle(setSelTriggers, v)}   onClear={() => setSelTriggers([])} />
            {ALL_SUBGROUPS.length > 0 && (
              <FilterSection title="Subgroup" options={ALL_SUBGROUPS} selected={selSubgroups} onToggle={(v) => toggle(setSelSubgroups, v)} onClear={() => setSelSubgroups([])} />
            )}
            {activeCount > 0 && (
              <button
                onClick={() => { setSelCategories([]); setSelApproval([]); setSelTriggers([]); setSelSubgroups([]) }}
                className="w-full mt-1 text-[11px] py-1.5 rounded-lg border border-white/10 text-white/35 hover:text-white/60 hover:border-white/20 transition-colors"
              >
                Clear all
              </button>
            )}
          </div>
        )}

        {/* Main content */}
        <div ref={workflowsRef} className="flex-1 min-w-0" data-fm-feature="workflows-canvas">
          {/* Top bar */}
          <div className="flex items-center gap-3 mb-5">
            <button
              onClick={() => setFilterOpen((o) => !o)}
              className={`flex items-center gap-1.5 text-[11px] px-2.5 py-1.5 rounded-lg border transition-colors flex-shrink-0 ${
                filterOpen || activeCount > 0
                  ? 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25'
                  : 'text-white/35 border-white/10 hover:text-white/60 hover:border-white/20'
              }`}
            >
              <SlidersHorizontal size={11} />
              Filter
              {activeCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-indigo-500/30 text-indigo-200 text-[10px] flex items-center justify-center font-bold">
                  {activeCount}
                </span>
              )}
            </button>
            <div className="flex items-center gap-3 text-[11px] text-white/30">
              <span>{filtered.length} workflow{filtered.length !== 1 ? 's' : ''}</span>
              <span className="text-white/15">·</span>
              <span>{runnableCount} runnable</span>
              <span className="text-white/15">·</span>
              <span>{scheduledCount} scheduled</span>
            </div>
          </div>

          {/* Pinned */}
          {pinnedFiltered.length > 0 && (
            <div className="mb-6">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/25 mb-3">
                <Pin size={9} /> Pinned
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {pinnedFiltered.map((wf) => (
                  <WorkflowCard key={wf.id} workflow={wf} onPin={onPin} isPinned onClick={() => onWorkflowSelect?.(wf)} onRun={onRun} onEditWorkflow={onEditWorkflow} />
                ))}
              </div>
              <div className="mt-5 h-px bg-white/[0.04]" />
            </div>
          )}

          {/* Grid */}
          {unpinned.length > 0 ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {pagedUnpinned.map((wf) => (
                  <WorkflowCard
                    key={wf.id}
                    workflow={wf}
                    onPin={onPin}
                    isPinned={pinnedIds.includes(wf.id)}
                    onClick={() => onWorkflowSelect?.(wf)}
                    onRun={onRun}
                    onEditWorkflow={onEditWorkflow}
                  />
                ))}
              </div>
              {wfPageCount > 1 && (
                <Pagination
                  page={page}
                  pageCount={wfPageCount}
                  total={unpinned.length}
                  pageSize={WORKFLOWS_PAGE_SIZE}
                  onChange={setPage}
                />
              )}
            </>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 text-white/25 text-sm">No workflows match the selected filters.</div>
          ) : null}
        </div>

    </div>

    </>
  )
}