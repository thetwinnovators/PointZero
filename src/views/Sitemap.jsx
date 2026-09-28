// src/views/Sitemap.jsx
// Real app sitemap + runtime error log.
// Tree is derived from PAGE_REGISTRY (wired to the actual router).
// Errors are captured live via errorStore (console.error, window.onerror, etc.)

import { useState, useEffect, useCallback, useRef, useMemo, memo } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  Map as MapIcon, AlertTriangle, CheckCircle2, XCircle, Circle,
  ChevronRight, ExternalLink, Trash2, RefreshCw, X,
  Clock, Hash, FileCode, ArrowRight, AlertCircle, Info, Wrench, Lightbulb, Copy, Layers,
} from 'lucide-react'
import { ContextMenu } from '../components/ui/ContextMenu.jsx'
import { useContextMenu } from '../hooks/useContextMenu.js'
import {
  PAGE_REGISTRY, SECTION_REGISTRY,
  getSectionTopPages, getChildPages, getPageById,
  getOutgoingWidgets, getIncomingWidgets, WIDGET_CONNECTIONS,
  DATA_SYSTEM_NODES, DATA_TYPE_META, DATA_CONNECTIONS, MODAL_REGISTRY,
} from '../diagnostics/pageRegistry.js'
import {
  getErrors, clearErrors, dismissError, onErrorsChange, offErrorsChange, getFixGuidance,
} from '../diagnostics/errorStore.js'
import { triageError } from '../diagnostics/errorFixer.js'
import { ErrorFixPanel } from './sitemap/ErrorFixPanel.jsx'
import { buildExplainPrompt } from '../lib/flowAI/buildExplainPrompt.js'
import { getExplainEventsThisWeek } from '../lib/flowAI/explainTelemetry.js'
import { openChatWithMessage } from '../lib/chatPanelState.js'
import { RepoHealthPanel, DiagnosticsPanel } from './sitemap/HealthPanel.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'
import HowItWorks from '../components/ui/HowItWorks.jsx'

// ── Helpers ───────────────────────────────────────────────────────────────────

// Stable empty array / map — used as defaults so memo comparisons never see new refs
const EMPTY     = Object.freeze([])
const EMPTY_MAP = new Map()

function timeAgo(ts) {
  const secs = Math.floor((Date.now() - ts) / 1000)
  if (secs < 60)  return `${secs}s ago`
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`
  return `${Math.floor(secs / 86400)}d ago`
}

const STATUS_META = {
  landing:  { label: 'Landing',        color: '#818cf8', dotCls: 'bg-indigo-400'  },
  nav:      { label: 'Sidebar nav',    color: '#34d399', dotCls: 'bg-emerald-400' },
  child:    { label: 'Child page',     color: '#38bdf8', dotCls: 'bg-sky-400'     },
  tab:      { label: 'Tab / sub-view', color: '#38bdf8', dotCls: 'bg-sky-400'     },
  orphaned: { label: 'Unlinked',       color: 'var(--color-warning)', dotCls: 'bg-amber-400'   },
  redirect: { label: 'Redirect',       color: '#94a3b8', dotCls: 'bg-slate-400'   },
}

const SEVERITY_COLOR = { critical: '#ef4444', high: 'var(--color-danger)', medium: 'var(--color-warning)', low: '#38bdf8' }

// Injected once at module load — keeps it out of every render cycle
const ERROR_PULSE_STYLE = `
  @keyframes fm-error-pulse {
    0%, 100% { border-color: rgba(239, 68, 68, 0.55); }
    50%       { border-color: rgba(239, 68, 68, 0.1);  }
  }
  .fm-error-outline {
    animation: fm-error-pulse 2.6s ease-in-out infinite;
  }
`
if (typeof document !== 'undefined' && !document.getElementById('fm-error-pulse-style')) {
  const el = document.createElement('style')
  el.id = 'fm-error-pulse-style'
  el.textContent = ERROR_PULSE_STYLE
  document.head.appendChild(el)
}
const ERROR_TYPE_LABEL = {
  'console.error':      'console.error',
  'uncaught':           'Uncaught',
  'unhandled-rejection':'Promise',
  'manual':             'Manual',
}

function errorsForPage(errors, page) {
  return errors.filter(e => {
    if (e.pageId === page.id) return true
    if (e.routePath === page.path) return true
    if (!page.path.includes(':')) return false
    const pattern = page.path.replace(/\//g, '\\/').replace(/:[\w]+/g, '[^/]+')
    return new RegExp(`^${pattern}$`).test(e.routePath)
  })
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StatusDot({ status }) {
  const meta = STATUS_META[status] ?? STATUS_META.orphaned
  return (
    <span
      className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${meta.dotCls}`}
      title={meta.label}
    />
  )
}

function ErrorBadge({ count, errors = [] }) {
  const [tipPos, setTipPos] = useState(null)
  const badgeRef = useRef(null)
  if (!count) return null

  function handleMouseEnter() {
    if (badgeRef.current) {
      const r = badgeRef.current.getBoundingClientRect()
      setTipPos({
        x: Math.min(r.right + 8, window.innerWidth - 268),
        y: Math.min(r.top - 6,   window.innerHeight - 210),
      })
    }
  }

  return (
    <>
      <span
        ref={badgeRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={() => setTipPos(null)}
        className="flex-shrink-0 inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-px rounded-full leading-none cursor-default"
        style={{ background: 'rgba(239,68,68,0.25)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.35)' }}
      >
        <AlertTriangle size={7} style={{ flexShrink: 0 }} />
        {count > 9 ? '9+' : count}
      </span>

      {tipPos && createPortal(
        <div style={{
          position: 'fixed', left: tipPos.x, top: tipPos.y,
          zIndex: 9999, width: 258,
          background: 'rgba(11,12,22,0.97)',
          border: '1px solid rgba(239,68,68,0.22)',
          borderRadius: 'var(--radius-lg)', padding: '10px 12px',
          boxShadow: '0 10px 40px rgba(0,0,0,0.65)',
          pointerEvents: 'none', backdropFilter: 'blur(14px)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, color: '#fca5a5', marginBottom: 8 }}>
            <AlertTriangle size={9} />
            {count} error{count !== 1 ? 's' : ''} · click to inspect
          </div>
          {errors.slice(0, 2).map((err, i) => {
            const g = getFixGuidance(err)
            return (
              <div key={err.id} style={{ marginTop: i > 0 ? 7 : 0, paddingTop: i > 0 ? 7 : 0, borderTop: i > 0 ? '1px solid var(--color-bg-glass-strong)' : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
                  <span style={{
                    fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em',
                    padding: '1px 5px', borderRadius: 3,
                    background: `${SEVERITY_COLOR[g.severity]}22`, color: SEVERITY_COLOR[g.severity],
                  }}>{g.category}</span>
                  {err.count > 1 && <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)' }}>×{err.count}</span>}
                  <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.2)', marginLeft: 'auto' }}>{timeAgo(err.lastOccurredAt)}</span>
                </div>
                <div style={{ fontSize: 10, color: 'rgba(252,165,165,0.65)', lineHeight: 1.4, marginBottom: 3 }}>
                  {err.message.slice(0, 88)}{err.message.length > 88 ? '…' : ''}
                </div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.28)', lineHeight: 1.4 }}>
                  Fix: {g.suggestion.slice(0, 78)}{g.suggestion.length > 78 ? '…' : ''}
                </div>
              </div>
            )
          })}
          {count > 2 && (
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.2)', marginTop: 7 }}>
              +{count - 2} more error{count - 2 !== 1 ? 's' : ''}
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

// ── Page node chip ─────────────────────────────────────────────────────────────
const PageNode = memo(function PageNode({ page, pageErrors = EMPTY, errorsByPage = EMPTY_MAP, selectedId, onSelect, depth = 0 }) {
  const [tipPos, setTipPos]  = useState(null)
  const nodeRef              = useRef(null)
  const children      = getChildPages(page.id).filter(c => c.id !== page.id)
  const isSelected    = selectedId === page.id
  const statusColor   = STATUS_META[page.navStatus]?.color ?? '#94a3b8'
  const statusMeta    = STATUS_META[page.navStatus] ?? STATUS_META.orphaned
  const outWidgets    = getOutgoingWidgets(page.id)   // widgets ON this page → elsewhere
  const inWidgets     = getIncomingWidgets(page.id)   // widgets on other pages → this page

  function handleMouseEnter() {
    if (nodeRef.current) {
      const r = nodeRef.current.getBoundingClientRect()
      setTipPos({
        x: Math.min(r.right + 10, window.innerWidth - 244),
        y: Math.min(r.top,        window.innerHeight - 190),
      })
    }
  }

  return (
    <div>
      <button
        ref={nodeRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={() => setTipPos(null)}
        onClick={() => onSelect(page)}
        className="w-full text-left"
      >

        <div
          className={`rounded-lg px-3 py-2 transition-colors${pageErrors.length > 0 ? ' fm-error-outline' : ''}`}
          style={{
            background: isSelected
              ? 'rgba(255,255,255,0.09)'
              : (pageErrors.length > 0 ? 'rgba(239,68,68,0.04)' : 'rgba(255,255,255,0.03)'),
            borderWidth: '0.5px',
            borderStyle: 'solid',
            borderColor: pageErrors.length > 0
              ? undefined
              : isSelected ? statusColor : `${statusColor}60`,
          }}
        >
          <div className="flex items-center gap-1.5">
            <StatusDot status={page.navStatus} />
            <span className="text-[11.5px] font-medium text-white/75 truncate flex-1 leading-snug">
              {page.label}
            </span>
            {(page.navStatus === 'tab' || page.navStatus === 'child') && (
              <span style={{
                fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em',
                padding: '1px 4px', borderRadius: 3, flexShrink: 0,
                background: 'rgba(56,189,248,0.1)', color: 'rgba(125,211,252,0.65)',
                border: '0.5px solid rgba(56,189,248,0.25)',
              }}>
                {page.navStatus === 'tab' ? 'tab' : 'sub'}
              </span>
            )}
            <ErrorBadge count={pageErrors.length} errors={pageErrors} />
          </div>
          <div className="text-[10px] text-white/25 mt-0.5 font-mono truncate pl-3">
            {page.path}
          </div>

          {/* Outgoing widget connections (e.g. "→ Flow.AI Widget") */}
          {outWidgets.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5 pl-3">
              {outWidgets.map(w => (
                <span
                  key={w.id}
                  className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-px rounded-full"
                  style={{ background: 'transparent', color: 'var(--color-info)', border: '1px solid rgba(99,102,241,0.2)' }}
                  title={w.description}
                >
                  <svg width="7" height="7" viewBox="0 0 8 8" fill="none" style={{ flexShrink: 0 }}>
                    <circle cx="4" cy="4" r="3.5" stroke="var(--color-info)" strokeWidth="1"/>
                    <path d="M2.5 4h3M4 2.5l1.5 1.5L4 5.5" stroke="var(--color-info)" strokeWidth="0.8" strokeLinecap="round"/>
                  </svg>
                  {w.label}
                </span>
              ))}
            </div>
          )}

          {/* Incoming widget connections (e.g. "← 31 pages via widget") */}
          {inWidgets.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5 pl-3">
              {inWidgets.map(w => (
                <span
                  key={w.id}
                  className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-px rounded-full"
                  style={{ background: 'rgba(167,139,250,0.15)', color: '#c4b5fd', border: '1px solid rgba(167,139,250,0.25)' }}
                  title={`Linked from ${w.count} pages via ${w.label}`}
                >
                  <svg width="7" height="7" viewBox="0 0 8 8" fill="none" style={{ flexShrink: 0 }}>
                    <circle cx="4" cy="4" r="3.5" stroke="#c4b5fd" strokeWidth="1"/>
                    <path d="M5.5 4h-3M4 5.5L2.5 4 4 2.5" stroke="#c4b5fd" strokeWidth="0.8" strokeLinecap="round"/>
                  </svg>
                  {w.count} pages → here
                </span>
              ))}
            </div>
          )}

          {/* Data flow connections — colored chips per unique data type */}
          {(() => {
            const dataTypes = [...new Set(DATA_CONNECTIONS.filter(c => c.from === page.id).map(c => c.dataType))]
            if (!dataTypes.length) return null
            return (
              <div className="flex flex-wrap gap-1 mt-1.5 pl-3">
                {dataTypes.map(dt => {
                  const meta = DATA_TYPE_META[dt]
                  if (!meta) return null
                  return (
                    <span
                      key={dt}
                      className="text-[10px] font-medium px-1.5 py-px rounded-full"
                      style={{
                        background: 'transparent',
                        border: `0.5px solid ${meta.color}40`,
                        color: `${meta.color}bb`,
                      }}
                    >
                      {meta.label}
                    </span>
                  )
                })}
              </div>
            )
          })()}
        </div>
      </button>

      {/* Quick-view hover tooltip — rendered via portal so it escapes overflow:auto */}
      {tipPos && createPortal(
        <div
          style={{
            position:       'fixed',
            left:           tipPos.x,
            top:            tipPos.y,
            zIndex:         9999,
            width:          234,
            background:     'rgba(11,12,22,0.97)',
            border:         '1px solid rgba(255,255,255,0.12)',
            borderRadius:   'var(--radius-lg)',
            padding:        '10px 12px',
            boxShadow:      '0 10px 40px rgba(0,0,0,0.65)',
            pointerEvents:  'none',
            backdropFilter: 'blur(14px)',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.85)', marginBottom: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {page.label}
          </div>
          <div className="font-mono" style={{ fontSize: 10, color: 'rgba(255,255,255,0.28)', marginBottom: 8 }}>
            {page.path}
          </div>
          {page.description && (
            <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.42)', lineHeight: 1.5, marginBottom: 8 }}>
              {page.description}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, color: statusMeta.color }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: statusMeta.color, flexShrink: 0 }} />
              {statusMeta.label}
            </span>
            {pageErrors.length > 0 && (
              <span style={{ fontSize: 10, color: 'var(--color-danger)' }}>
                {pageErrors.length} error{pageErrors.length !== 1 ? 's' : ''}
              </span>
            )}
            {outWidgets.length > 0 && (
              <span style={{ fontSize: 10, color: 'var(--color-info)' }}>
                {outWidgets.length} widget link{outWidgets.length !== 1 ? 's' : ''}
              </span>
            )}
            {inWidgets.length > 0 && (
              <span style={{ fontSize: 10, color: '#c4b5fd' }}>
                ← {inWidgets[0].count} pages
              </span>
            )}
          </div>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.18)', marginTop: 6 }}>
            Click to open details
          </div>
        </div>,
        document.body,
      )}

      {/* Indented children */}
      {children.length > 0 && (
        <div
          className="mt-1.5 flex flex-col gap-1.5"
          style={{
            marginLeft: 10,
            paddingLeft: 10,
            borderLeft: `1px solid ${statusColor}35`,
          }}
        >
          {children.map(child => (
            <PageNode
              key={child.id}
              page={child}
              pageErrors={errorsByPage.get(child.id) ?? EMPTY}
              errorsByPage={errorsByPage}
              selectedId={selectedId}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </div>
      )}

      {/* Page-anchored modals (e.g. Flow Create Panel lives under /create) */}
      {(() => {
        const anchored = MODAL_REGISTRY.filter(m => m.parentPageId === page.id)
        if (!anchored.length) return null
        return (
          <div
            className="mt-1.5 flex flex-col gap-1.5"
            style={{ marginLeft: 10, paddingLeft: 10, borderLeft: '1px solid rgba(192,132,252,0.3)' }}
          >
            {anchored.map(modal => <ModalNode key={modal.id} modal={modal} />)}
          </div>
        )
      })()}
    </div>
  )
})

// ── Section column ─────────────────────────────────────────────────────────────
function SectionColumn({ section, errorsByPage, selectedId, onSelect }) {
  const topPages  = getSectionTopPages(section.id)
  const allInSection = PAGE_REGISTRY.filter(p => p.section === section.id)
  const totalErrors  = allInSection.reduce((acc, p) => acc + (errorsByPage.get(p.id)?.length ?? 0), 0)

  return (
    <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Connector from bar down to section header */}
      <div style={{ height: 24, display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: 1, height: '100%', background: `${section.color}50` }} />
      </div>

      {/* Section header */}
      <div
        className={`rounded-lg px-3 py-2 mb-3${totalErrors > 0 ? ' fm-error-outline' : ''}`}
        style={{
          background: totalErrors > 0 ? 'rgba(239,68,68,0.06)' : `${section.color}12`,
          borderWidth: totalErrors > 0 ? '0.5px' : '1px',
          borderStyle: 'solid',
          borderColor: totalErrors > 0 ? undefined : `${section.color}30`,
        }}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-semibold" style={{ color: section.color }}>
            {section.label}
          </span>
          {totalErrors > 0 && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1 py-px rounded" style={{ background: 'rgba(239,68,68,0.2)', color: '#fca5a5' }}>
              <AlertTriangle size={7} />
              {totalErrors}
            </span>
          )}
        </div>
        <div className="text-[10px] text-white/25 mt-0.5">
          {allInSection.length} page{allInSection.length !== 1 ? 's' : ''}
          {allInSection.length !== topPages.length && (
            <span style={{ opacity: 0.6 }}> · {topPages.length} top</span>
          )}
        </div>
      </div>

      {/* Connector from section header down to pages */}
      <div style={{ height: 12, display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: 1, height: '100%', background: `${section.color}30` }} />
      </div>

      {/* Pages */}
      <div className="flex flex-col gap-2">
        {topPages.map(page => (
          <PageNode
            key={page.id}
            page={page}
            pageErrors={errorsByPage.get(page.id) ?? EMPTY}
            errorsByPage={errorsByPage}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  )
}

// ── Modal node chip ────────────────────────────────────────────────────────────
function ModalNode({ modal }) {
  const [tipPos, setTipPos] = useState(null)
  const nodeRef             = useRef(null)
  const triggerPages = (modal.triggerPageIds ?? []).map(id => getPageById(id)?.label ?? id)

  function handleMouseEnter() {
    if (nodeRef.current) {
      const r = nodeRef.current.getBoundingClientRect()
      setTipPos({
        x: Math.min(r.right + 10, window.innerWidth - 244),
        y: Math.min(r.top,        window.innerHeight - 190),
      })
    }
  }

  return (
    <div>
      <div
        ref={nodeRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={() => setTipPos(null)}
        className="rounded-lg px-3 py-2"
        style={{
          background: 'rgba(192,132,252,0.04)',
          border: '0.5px dashed rgba(192,132,252,0.28)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <span className="inline-block w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: '#c084fc', opacity: 0.45 }} />
          <span className="text-[11.5px] font-medium text-white/65 truncate flex-1 leading-snug">
            {modal.label}
          </span>
          <span
            className="text-[10px] font-bold uppercase px-1 py-px rounded flex-shrink-0"
            style={{
              background: modal.scope === 'global' ? 'rgba(129,140,248,0.12)' : 'rgba(56,189,248,0.1)',
              color:      modal.scope === 'global' ? 'rgba(129,140,248,0.6)'  : 'rgba(56,189,248,0.6)',
              border:     `0.5px solid ${modal.scope === 'global' ? 'rgba(129,140,248,0.2)' : 'rgba(56,189,248,0.2)'}`,
            }}
          >
            {modal.scope === 'global' ? 'global' : 'page'}
          </span>
        </div>
        <div className="text-[10px] text-white/20 mt-0.5 truncate pl-3">
          {modal.trigger}
        </div>
        {triggerPages.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5 pl-3">
            {triggerPages.map(pg => (
              <span key={pg} className="text-[10px] px-1.5 py-px rounded"
                style={{ background: 'var(--color-bg-glass)', color: 'rgba(255,255,255,0.25)' }}>
                {pg}
              </span>
            ))}
          </div>
        )}
        {modal.scope === 'global' && !modal.triggerPageIds && (
          <div className="flex gap-1 mt-1.5 pl-3">
            <span className="text-[10px] px-1.5 py-px rounded"
              style={{ background: 'rgba(129,140,248,0.07)', color: 'rgba(129,140,248,0.45)' }}>
              All pages
            </span>
          </div>
        )}
      </div>

      {/* Hover tooltip */}
      {tipPos && createPortal(
        <div style={{
          position: 'fixed', left: tipPos.x, top: tipPos.y,
          zIndex: 9999, width: 234,
          background: 'rgba(11,12,22,0.97)',
          border: '1px solid rgba(192,132,252,0.2)',
          borderRadius: 'var(--radius-lg)', padding: '10px 12px',
          boxShadow: '0 10px 40px rgba(0,0,0,0.65)',
          pointerEvents: 'none', backdropFilter: 'blur(14px)',
        }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#c4b5fd', marginBottom: 4 }}>
            {modal.label}
          </div>
          {modal.description && (
            <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.42)', lineHeight: 1.5, marginBottom: 6 }}>
              {modal.description}
            </div>
          )}
          <div className="font-mono" style={{ fontSize: 10, color: 'rgba(255,255,255,0.2)' }}>
            {modal.sourceFile}
          </div>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.18)', marginTop: 6 }}>
            Overlay — not a route
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

// ── Overlays column ────────────────────────────────────────────────────────────
const OVERLAY_COLOR = '#c084fc'

function OverlaysColumn() {
  return (
    <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Connector from top bar down to header */}
      <div style={{ height: 24, display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: 1, height: '100%', background: `${OVERLAY_COLOR}38` }} />
      </div>

      {/* Section header */}
      <div
        className="rounded-lg px-3 py-2 mb-3"
        style={{
          background: 'rgba(192,132,252,0.05)',
          border: `0.5px dashed rgba(192,132,252,0.32)`,
        }}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-semibold" style={{ color: OVERLAY_COLOR }}>
            Overlays
          </span>
        </div>
        <div className="text-[10px] text-white/25 mt-0.5">
          {MODAL_REGISTRY.filter(m => !m.parentPageId).length} modal{MODAL_REGISTRY.filter(m => !m.parentPageId).length !== 1 ? 's' : ''} &amp; dialogs
        </div>
      </div>

      {/* Connector from header down to cards */}
      <div style={{ height: 12, display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: 1, height: '100%', background: `${OVERLAY_COLOR}20` }} />
      </div>

      {/* Modal cards — exclude those anchored to a specific page (shown inline there) */}
      <div className="flex flex-col gap-2">
        {MODAL_REGISTRY.filter(m => !m.parentPageId).map(modal => (
          <ModalNode key={modal.id} modal={modal} />
        ))}
      </div>
    </div>
  )
}

// ── Detail panel (centered modal) ─────────────────────────────────────────────
function DetailPanel({ page, errors, onClose }) {
  const navigate    = useNavigate()
  if (!page) return null
  const pageErrors  = errorsForPage(errors, page)
  const statusMeta  = STATUS_META[page.navStatus] ?? STATUS_META.orphaned
  return createPortal(
    /* Backdrop — matches SignalDetailModal exactly */
    <div
      className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-md flex items-center justify-center p-6"
      onClick={onClose}
    >
      {/* Modal panel — LIQUID_GLASS from SignalDetailModal */}
      <div
        className="relative flex flex-col w-full max-w-[640px] rounded-xl overflow-hidden"
        style={{
          height: '85vh',
          background: 'linear-gradient(160deg, var(--color-border-subtle) 0%, var(--color-bg-glass) 50%, var(--color-bg-glass-strong) 100%)',
          backdropFilter: 'blur(40px) saturate(180%)',
          WebkitBackdropFilter: 'blur(40px) saturate(180%)',
          border: '1px solid rgba(255,255,255,0.13)',
          boxShadow: '0 30px 80px rgba(0,0,0,0.65), 0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.18), inset 0 -1px 0 rgba(255,255,255,0.05)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col h-full overflow-hidden">

        {/* Header */}
        <div
          className="flex items-start gap-3 px-5 pt-5 pb-4 flex-shrink-0"
          style={{ borderBottom: '1px solid var(--color-bg-glass-strong)' }}
        >
          <div className="flex-1 min-w-0">
            <div className="text-[14px] font-semibold text-white/90 truncate">{page.label}</div>
            <div className="text-[11px] font-mono text-white/30 mt-0.5">{page.path}</div>
          </div>
          <button aria-label="Close"
            onClick={onClose}
            className="flex-shrink-0 p-1.5 rounded text-white/25 hover:text-white/60 transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">

          {/* Status row */}
          <div className="flex items-center gap-3 flex-wrap">
            <span
              className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border"
              style={{
                background: `${statusMeta.color}15`,
                borderColor: `${statusMeta.color}40`,
                color: statusMeta.color,
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: statusMeta.color }} />
              {statusMeta.label}
            </span>
            {pageErrors.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border border-red-500/30 bg-red-500/10 text-red-400">
                <AlertTriangle size={10} />
                {pageErrors.length} error{pageErrors.length !== 1 ? 's' : ''} this session
              </span>
            )}
            {pageErrors.length === 0 && (
              <span className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border border-emerald-500/25 bg-emerald-500/08 text-emerald-400/60">
                <CheckCircle2 size={10} />
                No errors
              </span>
            )}
          </div>

          {/* Description */}
          {page.description && (
            <p className="text-[12px] text-white/45 leading-relaxed">{page.description}</p>
          )}

          {/* Metadata */}
          <div className="flex flex-col gap-2">
            {page.sourceFile && (
              <div className="flex items-center gap-2 text-[11px]">
                <FileCode size={12} className="text-white/25 flex-shrink-0" />
                <span className="text-white/25">Source</span>
                <span className="font-mono text-white/45 truncate">{page.sourceFile}</span>
              </div>
            )}
            <div className="flex items-center gap-2 text-[11px]">
              <Hash size={12} className="text-white/25 flex-shrink-0" />
              <span className="text-white/25">Section</span>
              <span className="text-white/45 capitalize">{page.section ?? '—'}</span>
            </div>
          </div>

          {/* Navigation path */}
          <div>
            <div className="text-[10px] text-white/25 uppercase tracking-wider mb-2">Navigation path</div>
            {page.navPath ? (
              <div className="flex items-center flex-wrap gap-1">
                {page.navPath.map((segment, i) => (
                  <span key={i} className="flex items-center gap-1">
                    {i > 0 && <ArrowRight size={10} className="text-white/20" />}
                    <span
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                      style={{ background: 'var(--color-bg-glass-strong)', color: 'rgba(255,255,255,0.5)' }}
                    >
                      {segment === '/' ? 'Landing (/)' : segment}
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-amber-400/60 flex items-center gap-1.5">
                <AlertTriangle size={11} />
                No navigation path from landing. Direct URL access only.
              </p>
            )}
          </div>

          {/* Navigate button */}
          {page.navStatus !== 'redirect' && (
            <button
              onClick={() => { navigate(page.path.replace(/:[^/]+/g, '_preview')); onClose() }}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-[12px] font-medium transition-colors text-white/50 hover:text-white/70 hover:bg-white/[0.06] w-fit"
              style={{ border: '1px solid rgba(255,255,255,0.09)' }}
            >
              <ExternalLink size={11} />
              Navigate to page
            </button>
          )}

          {/* Widget connections — outgoing (widgets ON this page) */}
          {(() => {
            const outWidgets = getOutgoingWidgets(page.id)
            if (!outWidgets.length) return null
            return (
              <div>
                <div className="text-[10px] text-white/25 uppercase tracking-wider mb-3">
                  Outgoing connections ({outWidgets.length})
                </div>
                <div className="flex flex-col gap-2">
                  {outWidgets.map(widget => {
                    const target = getPageById(widget.targetPageId)
                    return (
                      <div
                        key={widget.id}
                        className="rounded-lg p-3 flex flex-col gap-1.5"
                        style={{ background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)' }}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-indigo-300">{widget.label}</span>
                          <ArrowRight size={10} className="text-indigo-400/50" />
                          <button
                            className="text-[10px] text-indigo-300/70 hover:text-indigo-300 underline"
                            onClick={() => { if (target) onClose(); }}
                          >
                            {target?.label ?? widget.targetPageId}
                          </button>
                        </div>
                        <p className="text-[10px] text-white/30 leading-relaxed">{widget.description}</p>
                        <div className="text-[10px] text-white/20 font-mono">{widget.sourceFile}</div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })()}

          {/* Widget connections — incoming (other pages linking TO this page) */}
          {(() => {
            const inWidgets = getIncomingWidgets(page.id)
            if (!inWidgets.length) return null
            return (
              <div>
                <div className="text-[10px] text-white/25 uppercase tracking-wider mb-3">
                  Incoming widget connections
                </div>
                {inWidgets.map(widget => (
                  <div
                    key={widget.id}
                    className="rounded-lg p-3 flex flex-col gap-2"
                    style={{ background: 'rgba(167,139,250,0.07)', border: '1px solid rgba(167,139,250,0.2)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-semibold text-violet-300">{widget.label}</span>
                      <span className="text-[10px] px-1.5 py-px rounded-full" style={{ background: 'rgba(167,139,250,0.2)', color: '#c4b5fd' }}>
                        {widget.count} source pages
                      </span>
                    </div>
                    <p className="text-[10px] text-white/30 leading-relaxed">{widget.description}</p>
                    <div className="text-[10px] text-white/25 uppercase tracking-wider mt-1 mb-1">Source pages</div>
                    <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                      {widget.sourcePageIds.map(srcId => {
                        const src = getPageById(srcId)
                        return src ? (
                          <span
                            key={srcId}
                            className="text-[10px] px-1.5 py-px rounded font-mono"
                            style={{ background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.4)' }}
                          >
                            {src.path}
                          </span>
                        ) : null
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )
          })()}

          {/* Errors for this page */}
          {pageErrors.length > 0 && (
            <div>
              <div className="text-[10px] text-white/25 uppercase tracking-wider mb-3">
                Errors ({pageErrors.length})
              </div>
              <div className="flex flex-col gap-3">
                {pageErrors.map(err => {
                  const guidance = getFixGuidance(err)
                  return (
                    <div
                      key={err.id}
                      className="rounded-lg p-3 flex flex-col gap-2"
                      style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.18)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                          style={{
                            background: `${SEVERITY_COLOR[guidance.severity]}25`,
                            color: SEVERITY_COLOR[guidance.severity],
                          }}
                        >
                          {guidance.category}
                        </span>
                        <div className="flex items-center gap-2 text-white/25 text-[10px] flex-shrink-0">
                          {err.count > 1 && <span>×{err.count}</span>}
                          <span>{timeAgo(err.lastOccurredAt)}</span>
                        </div>
                      </div>
                      <p className="text-[11px] text-red-300/70 leading-relaxed break-all">
                        {err.message.slice(0, 200)}{err.message.length > 200 ? '…' : ''}
                      </p>
                      <div
                        className="text-[10px] text-white/35 leading-relaxed rounded p-2"
                        style={{ background: 'rgba(255,255,255,0.03)' }}
                      >
                        <span className="text-white/20">Fix: </span>
                        {guidance.suggestion}
                      </div>
                      {err.stack && (
                        <details className="text-[10px]">
                          <summary className="text-white/20 cursor-pointer hover:text-white/40">Stack trace</summary>
                          <pre className="mt-1 text-white/25 overflow-x-auto leading-4 whitespace-pre-wrap break-all">
                            {err.stack.slice(0, 800)}
                          </pre>
                        </details>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
        </div>{/* end inner flex-col */}
      </div>{/* end modal panel */}
    </div>,
    document.body
  )
}

// ── Error log table ───────────────────────────────────────────────────────────
// ── Single error row — memoized so getFixGuidance only re-runs when err changes ─
const ErrorRow = memo(function ErrorRow({ err, idx, expandedId, setExpanded, onSelectPage, onFixError }) {
  const guidance   = useMemo(() => getFixGuidance(err), [err])
  const plan       = useMemo(() => triageError(err), [err.id, err.message, err.stack, err.count])
  const canFix     = plan && plan.kind !== 'none'
  const isExpanded = expandedId === err.id
  const errMenu    = useContextMenu()

  function buildErrItems() {
    const items = []
    if (canFix && onFixError) {
      items.push({ label: 'Fix with AI', icon: Wrench, onClick: () => onFixError(err) })
      items.push({ divider: true })
    }
    items.push({ label: 'Copy error message', icon: Copy, onClick: () => navigator.clipboard.writeText(err.message ?? '') })
    if (err.stack) {
      items.push({ label: 'Copy stack trace', icon: Copy, onClick: () => navigator.clipboard.writeText(err.stack ?? '') })
    }
    items.push({ divider: true })
    items.push({
      label: 'Explain Sitemap',
      icon: Layers,
      onClick: () => openChatWithMessage(
        buildExplainPrompt({ kind: 'feature', target: { viewId: 'sitemap', feature: { id: 'sitemap' } }, routeContext: null })
      ),
    })
    return items
  }

  return (
    <>
    <div
      style={{ borderTop: idx === 0 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}
      onContextMenu={(e) => errMenu.open(e, buildErrItems())}
    >
            <div className="flex items-stretch">
              {/* Expand / collapse trigger — takes up the whole row */}
              <button
                className="flex-1 min-w-0 text-left px-4 py-3 flex items-center gap-3 hover:bg-white/[0.03] transition-colors"
                onClick={() => setExpanded(isExpanded ? null : err.id)}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                  style={{ background: SEVERITY_COLOR[guidance.severity] }}
                />
                <span
                  className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded flex-shrink-0"
                  style={{ background: `${SEVERITY_COLOR[guidance.severity]}20`, color: SEVERITY_COLOR[guidance.severity] }}
                >
                  {ERROR_TYPE_LABEL[err.type] ?? err.type}
                </span>
                <span className="text-[11px] text-white/55 truncate flex-1">
                  {err.message.slice(0, 80)}{err.message.length > 80 ? '…' : ''}
                </span>
                <span
                  role="button"
                  tabIndex={0}
                  className="flex-shrink-0 text-[10px] text-indigo-400/60 hover:text-indigo-400 transition-colors px-1.5 py-0.5 rounded cursor-pointer"
                  style={{ background: 'rgba(99,102,241,0.08)' }}
                  onClick={(e) => { e.stopPropagation(); const p = PAGE_REGISTRY.find(pg => pg.id === err.pageId); if (p) onSelectPage(p) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); const p = PAGE_REGISTRY.find(pg => pg.id === err.pageId); if (p) onSelectPage(p) } }}
                  title="View page"
                >
                  {err.pageLabel}
                </span>
                <span className="flex-shrink-0 text-[10px] text-white/20">{timeAgo(err.lastOccurredAt)}</span>
                {err.count > 1 && (
                  <span className="flex-shrink-0 text-[10px] px-1.5 py-px rounded" style={{ background: 'var(--color-bg-glass-strong)', color: 'rgba(255,255,255,0.3)' }}>
                    ×{err.count}
                  </span>
                )}
                {err.fixStatus === 'fixed' && (
                  <span
                    className="flex-shrink-0 text-[10px] px-1.5 py-px rounded font-medium"
                    style={{ background: 'rgba(52,211,153,0.12)', color: 'rgba(110,231,183,0.70)' }}
                  >
                    Fixed
                  </span>
                )}
                <ChevronRight size={11} className={`flex-shrink-0 text-white/20 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
              </button>

              {/* Fix with AI — only when triage says we can actually do something */}
              {onFixError && err.fixStatus !== 'fixed' && canFix && (
                <button
                  title={plan.kind === 'service' ? 'Repair' : 'Fix with AI'}
                  onClick={(e) => { e.stopPropagation(); onFixError(err) }}
                  className="flex-shrink-0 flex items-center justify-center w-10 border-l transition-colors hover:bg-violet-500/10 group"
                  style={{ borderColor: 'rgba(255,255,255,0.05)' }}
                >
                  <Wrench size={12} className="text-white/15 group-hover:text-violet-400 transition-colors" />
                </button>
              )}
              {/* Guidance-only chip — replaces the misleading wrench */}
              {onFixError && err.fixStatus !== 'fixed' && !canFix && (
                <div
                  title={`Guidance only — ${plan?.reason ?? 'no automatic fix available'}`}
                  className="flex-shrink-0 flex items-center justify-center w-10 border-l"
                  style={{ borderColor: 'rgba(255,255,255,0.05)' }}
                >
                  <Lightbulb size={11} className="text-white/15" />
                </div>
              )}

              {/* Mark resolved — sits outside the expand button so it doesn't expand */}
              <button
                title="Mark as resolved"
                onClick={(e) => { e.stopPropagation(); dismissError(err.id) }}
                className="flex-shrink-0 flex items-center justify-center w-10 border-l transition-colors hover:bg-emerald-500/10 group"
                style={{ borderColor: 'rgba(255,255,255,0.05)' }}
              >
                <CheckCircle2
                  size={13}
                  className="text-white/15 group-hover:text-emerald-400 transition-colors"
                />
              </button>
            </div>

            {isExpanded && (
              <div className="px-4 pb-4 flex flex-col gap-3" style={{ background: 'rgba(0,0,0,0.2)' }}>
                {/* Fix guidance */}
                <div className="flex items-start gap-2 text-[11px] rounded-lg p-3" style={{ background: 'rgba(255,255,255,0.03)' }}>
                  <Info size={11} className="text-white/25 mt-0.5 flex-shrink-0" />
                  <div>
                    <span className="text-white/25">Fix: </span>
                    <span className="text-white/50">{guidance.suggestion}</span>
                  </div>
                </div>
                {/* Source location */}
                {(err.source || err.lineno) && (
                  <div className="text-[10px] text-white/25 font-mono">
                    {err.source}{err.lineno ? `:${err.lineno}` : ''}{err.colno ? `:${err.colno}` : ''}
                  </div>
                )}
                {/* Stack */}
                {err.stack && (
                  <pre className="text-[10px] text-white/20 overflow-x-auto leading-4 whitespace-pre-wrap break-all rounded p-2" style={{ background: 'rgba(0,0,0,0.3)', maxHeight: 160 }}>
                    {err.stack.slice(0, 600)}
                  </pre>
                )}
              </div>
            )}
          </div>
      <ContextMenu {...errMenu} open={errMenu.isOpen} onClose={errMenu.close} />
    </>
  )
})

const ErrorLogTable = memo(function ErrorLogTable({ errors, onSelectPage, onFixError }) {
  const [expanded, setExpanded] = useState(null)

  const sorted = useMemo(
    () => [...errors].sort((a, b) => b.lastOccurredAt - a.lastOccurredAt),
    [errors],
  )

  if (errors.length === 0) {
    return (
      <div className="flex items-center gap-2 text-[12px] text-white/25 py-4">
        <CheckCircle2 size={13} className="text-emerald-400/50" />
        No errors captured this session.
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-0 rounded-lg overflow-hidden" style={{ border: '1px solid var(--color-bg-glass-strong)' }}>
      {sorted.map((err, i) => (
        <ErrorRow
          key={err.id}
          err={err}
          idx={i}
          expandedId={expanded}
          setExpanded={setExpanded}
          onSelectPage={onSelectPage}
          onFixError={onFixError}
        />
      ))}
    </div>
  )
})

// ── Legend ────────────────────────────────────────────────────────────────────
function Legend() {
  return (
    <div className="flex items-center flex-wrap gap-4 text-[10px] text-white/30">
      {Object.entries(STATUS_META).map(([key, meta]) => (
        <div key={key} className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: meta.color }} />
          {meta.label}
        </div>
      ))}
      <div className="flex items-center gap-1.5">
        <span
          className="text-[10px] font-medium px-1.5 py-px rounded-full"
          style={{ background: 'rgba(99,102,241,0.2)', color: 'var(--color-info)', border: '1px solid rgba(99,102,241,0.3)' }}
        >
          → Widget
        </span>
        Outgoing widget link
      </div>
      <div className="flex items-center gap-1.5">
        <span
          className="text-[10px] font-medium px-1.5 py-px rounded-full"
          style={{ background: 'rgba(167,139,250,0.2)', color: '#c4b5fd', border: '1px solid rgba(167,139,250,0.3)' }}
        >
          ← N pages
        </span>
        Incoming widget links
      </div>
    </div>
  )
}

// ── Data-flow neural diagram ──────────────────────────────────────────────────
function DataFlowDiagram({ errors = [] }) {
  const [hoveredType, setHoveredType] = useState(null)
  const [hoveredNode, setHoveredNode] = useState(null) // page id, modal id, or sys id

  // F3-S4: static layout — computed once, never re-runs (PAGE/MODAL_REGISTRY are module-level constants)
  const { allPages, allModals, pageCY, modalCY, sysCY, svgH, modalOffset } = useMemo(() => {
    const ORDER = { landing: 0, nav: 1, child: 2, tab: 3, orphaned: 4, redirect: 5 }
    const pages  = [...PAGE_REGISTRY].sort((a, b) => (ORDER[a.navStatus] ?? 9) - (ORDER[b.navStatus] ?? 9))
    const modals = MODAL_REGISTRY

    const PAGE_GAP = 28, SYS_GAP = 48, PAD_TOP = 16, NODE_H = 22
    const pCY = {}
    pages.forEach((p, i) => { pCY[p.id] = PAD_TOP + i * PAGE_GAP + NODE_H / 2 })
    const modalOffset = PAD_TOP + pages.length * PAGE_GAP + 12
    const mCY = {}
    modals.forEach((m, i) => { mCY[m.id] = modalOffset + i * PAGE_GAP + NODE_H / 2 })
    const sCY = {}
    DATA_SYSTEM_NODES.forEach((s, i) => { sCY[s.id] = PAD_TOP + i * SYS_GAP + NODE_H / 2 })
    const h = Math.max(
      modalOffset + modals.length * PAGE_GAP + NODE_H,
      DATA_SYSTEM_NODES.length * SYS_GAP + PAD_TOP + NODE_H,
    ) + 24

    return { allPages: pages, allModals: modals, pageCY: pCY, modalCY: mCY, sysCY: sCY, svgH: h, modalOffset }
  }, [])

  // F3-S4: error-reactive — only recomputes when the errors array changes
  const { errorPageIds, errorCount } = useMemo(() => {
    const epIds = new Set(errors.map(e => e.pageId).filter(Boolean))
    errors.forEach(e => {
      if (!e.pageId && e.routePath) {
        const match = PAGE_REGISTRY.find(p => p.path === e.routePath)
        if (match) epIds.add(match.id)
      }
    })
    return { errorPageIds: epIds, errorCount: errors.length }
  }, [errors])

  const PAGE_X = 12, PAGE_W = 158, SYS_X = 700, SVG_W = 880, NODE_H = 22

  // Set of page IDs that have at least one data connection (from or to)
  const connectedPageIds = useMemo(
    () => new Set(DATA_CONNECTIONS.flatMap(c => [c.from, c.to])),
    []
  )

  const anyHover = hoveredType !== null || hoveredNode !== null

  function edgeHighlighted(conn) {
    if (hoveredType && conn.dataType === hoveredType) return true
    if (hoveredNode && (conn.from === hoveredNode || conn.to === hoveredNode)) return true
    return false
  }

  function leftNodeDimmed(nodeId) {
    if (!anyHover) return false
    if (hoveredNode === nodeId) return false
    if (hoveredType && DATA_CONNECTIONS.some(c => c.from === nodeId && c.dataType === hoveredType)) return false
    if (hoveredNode && DATA_SYSTEM_NODES.some(s => s.id === hoveredNode) &&
        DATA_CONNECTIONS.some(c => c.from === nodeId && c.to === hoveredNode)) return false
    return true
  }

  function sysDimmed(sysId) {
    if (!anyHover) return false
    if (hoveredNode === sysId) return false
    if (hoveredType && DATA_CONNECTIONS.some(c => c.to === sysId && c.dataType === hoveredType)) return false
    if (hoveredNode && (PAGE_REGISTRY.some(p => p.id === hoveredNode) || MODAL_REGISTRY.some(m => m.id === hoveredNode)) &&
        DATA_CONNECTIONS.some(c => c.from === hoveredNode && c.to === sysId)) return false
    return true
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <p className="text-[11px] text-white/30 leading-relaxed">
          Every data connection between pages and backend systems.
          Hover a legend chip or a node to highlight its flows.
        </p>
        {errorCount > 0 && (
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-medium flex-shrink-0 ml-4"
            style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5' }}
          >
            <AlertTriangle size={10} />
            {errorCount} error{errorCount !== 1 ? 's' : ''} · {errorPageIds.size} page{errorPageIds.size !== 1 ? 's' : ''}
          </div>
        )}
      </div>

      {/* Data-type legend */}
      <div className="flex flex-wrap gap-2 mb-6">
        {Object.entries(DATA_TYPE_META).map(([key, meta]) => {
          const count = DATA_CONNECTIONS.filter(c => c.dataType === key).length
          if (!count) return null
          const active = hoveredType === key
          return (
            <button
              key={key}
              onMouseEnter={() => setHoveredType(key)}
              onMouseLeave={() => setHoveredType(null)}
              className="flex items-center gap-1.5 text-[10px] px-2 py-1 rounded-full transition-all"
              style={{
                background:   active ? `${meta.color}22` : 'var(--color-bg-glass)',
                border:       `1px solid ${active ? meta.color + '55' : 'var(--color-border-subtle)'}`,
                color:        active ? meta.color : 'rgba(255,255,255,0.35)',
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: meta.color, flexShrink: 0 }} />
              {meta.label}
              <span style={{ opacity: 0.45 }}>({count})</span>
            </button>
          )
        })}
      </div>

      {/* Column labels */}
      <div className="flex justify-between text-[10px] text-white/20 uppercase tracking-widest mb-2 px-1">
        <span>Pages</span>
        <span>Data Systems</span>
      </div>

      {/* SVG diagram */}
      <div
        style={{
          overflowX: 'auto',
          borderRadius: 'var(--radius-lg)',
          background: 'rgba(0,0,0,0.18)',
          border: '1px solid var(--color-bg-glass-strong)',
        }}
      >
        <svg width={SVG_W} height={svgH} style={{ display: 'block' }}>

          {/* ── Edges ── */}
          {DATA_CONNECTIONS.map((conn, i) => {
            const py = pageCY[conn.from]
            const sy = sysCY[conn.to]
            if (py === undefined || sy === undefined) return null
            const meta        = DATA_TYPE_META[conn.dataType] ?? { color: '#ffffff' }
            const highlighted = edgeHighlighted(conn)
            const dimmed      = anyHover && !highlighted
            const x1 = PAGE_X + PAGE_W
            const y1 = py
            const x2 = SYS_X
            const y2 = sy
            const mx = (x1 + x2) / 2
            return (
              <g key={i}>
                <path
                  d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={meta.color}
                  strokeWidth={highlighted ? 1.8 : 0.75}
                  opacity={dimmed ? 0.04 : (highlighted ? 0.72 : 0.2)}
                  style={{ transition: 'opacity 0.12s, stroke-width 0.12s' }}
                />
                {highlighted && (() => {
                  const lx    = mx
                  const ly    = (y1 + y2) / 2
                  const lbl   = conn.label
                  const lw    = lbl.length * 5.8 + 12
                  const lh    = 14
                  return (
                    <g>
                      <rect
                        x={lx - lw / 2} y={ly - lh / 2}
                        width={lw} height={lh} rx={3}
                        fill="rgba(8,10,24,0.92)"
                        stroke={meta.color} strokeOpacity={0.4} strokeWidth={0.6}
                      />
                      <text
                        x={lx} y={ly + 4.5}
                        textAnchor="middle"
                        fill={meta.color} fillOpacity={0.9}
                        fontSize={9} fontWeight="500"
                        fontFamily="var(--font-sans)"
                      >
                        {lbl}
                      </text>
                    </g>
                  )
                })()}
              </g>
            )
          })}

          {/* ── Page nodes ── */}
          {allPages.map(page => {
            const cy      = pageCY[page.id]
            const sc      = STATUS_META[page.navStatus]?.color ?? '#94a3b8'
            const hasConn = connectedPageIds.has(page.id)
            const dimmed  = leftNodeDimmed(page.id)
            const hov     = hoveredNode === page.id
            const types   = [...new Set(DATA_CONNECTIONS.filter(c => c.from === page.id).map(c => c.dataType))]
            return (
              <g
                key={page.id}
                transform={`translate(${PAGE_X}, ${cy - NODE_H / 2})`}
                style={{ cursor: 'default' }}
                onMouseEnter={() => setHoveredNode(page.id)}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <rect
                  width={PAGE_W} height={NODE_H} rx={4}
                  fill={hov ? 'var(--color-bg-glass-strong)' : 'rgba(255,255,255,0.02)'}
                  stroke={sc}
                  strokeWidth={hov ? 1.2 : 0.5}
                  strokeOpacity={dimmed ? 0.1 : (hov ? 0.85 : (hasConn ? 0.38 : 0.18))}
                  style={{ transition: 'all 0.12s' }}
                />
                <circle cx={8} cy={NODE_H / 2} r={2.5}
                  fill={sc} opacity={dimmed ? 0.12 : (hasConn ? 0.65 : 0.25)} />
                <text
                  x={18} y={NODE_H / 2 + 3.5}
                  fill="rgba(255,255,255,0.7)"
                  fillOpacity={dimmed ? 0.15 : (hasConn ? 1 : 0.35)}
                  fontSize={9}
                  fontFamily="var(--font-sans)"
                  style={{ transition: 'fill-opacity 0.12s' }}
                >
                  {page.label.length > 19 ? page.label.slice(0, 18) + '…' : page.label}
                </text>
                {/* Tiny datatype dots on right edge */}
                {types.slice(0, 5).map((dt, di) => (
                  <circle
                    key={dt}
                    cx={PAGE_W - 5 - di * 8} cy={NODE_H / 2} r={2.2}
                    fill={DATA_TYPE_META[dt]?.color ?? '#fff'}
                    opacity={dimmed ? 0.07 : 0.5}
                  />
                ))}
                {/* Error indicator */}
                {errorPageIds.has(page.id) && (
                  <>
                    <circle cx={PAGE_W - 3} cy={3} r={4}
                      fill="#ef4444" fillOpacity={dimmed ? 0.15 : 0.15} />
                    <circle cx={PAGE_W - 3} cy={3} r={2.5}
                      fill="#ef4444" fillOpacity={dimmed ? 0.25 : 0.9} />
                  </>
                )}
              </g>
            )
          })}

          {/* ── Modal / Overlay nodes (grouped at bottom, after a divider) ── */}
          {allPages.length > 0 && (
            <line
              x1={PAGE_X} y1={modalOffset - 6}
              x2={PAGE_X + PAGE_W} y2={modalOffset - 6}
              stroke="rgba(192,132,252,0.2)" strokeWidth={0.5} strokeDasharray="3 3"
            />
          )}
          {allModals.map(modal => {
            const cy     = modalCY[modal.id]
            const dimmed = leftNodeDimmed(modal.id)
            const hov    = hoveredNode === modal.id
            return (
              <g
                key={modal.id}
                transform={`translate(${PAGE_X}, ${cy - NODE_H / 2})`}
                style={{ cursor: 'default' }}
                onMouseEnter={() => setHoveredNode(modal.id)}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <rect
                  width={PAGE_W} height={NODE_H} rx={4}
                  fill={hov ? 'rgba(192,132,252,0.07)' : 'rgba(192,132,252,0.02)'}
                  stroke="#c084fc"
                  strokeWidth={hov ? 1.2 : 0.5}
                  strokeOpacity={dimmed ? 0.08 : (hov ? 0.7 : 0.2)}
                  strokeDasharray={hov ? undefined : '3 2'}
                  style={{ transition: 'all 0.12s' }}
                />
                <circle cx={8} cy={NODE_H / 2} r={2.5}
                  fill="#c084fc" opacity={dimmed ? 0.1 : 0.4} />
                <text
                  x={18} y={NODE_H / 2 + 3.5}
                  fill="#c084fc"
                  fillOpacity={dimmed ? 0.12 : 0.5}
                  fontSize={9}
                  fontFamily="var(--font-sans)"
                  style={{ transition: 'fill-opacity 0.12s' }}
                >
                  {modal.label.length > 19 ? modal.label.slice(0, 18) + '…' : modal.label}
                </text>
              </g>
            )
          })}

          {/* ── System nodes ── */}
          {DATA_SYSTEM_NODES.map(sys => {
            const cy     = sysCY[sys.id]
            const dimmed = sysDimmed(sys.id)
            const hov    = hoveredNode === sys.id
            return (
              <g
                key={sys.id}
                transform={`translate(${SYS_X}, ${cy - NODE_H / 2})`}
                style={{ cursor: 'default' }}
                onMouseEnter={() => setHoveredNode(sys.id)}
                onMouseLeave={() => setHoveredNode(null)}
              >
                <rect
                  width={SYS_W} height={NODE_H} rx={5}
                  fill={hov ? `${sys.color}22` : `${sys.color}0c`}
                  stroke={sys.color}
                  strokeWidth={hov ? 1.2 : 0.6}
                  strokeOpacity={dimmed ? 0.12 : (hov ? 0.9 : 0.45)}
                  style={{ transition: 'all 0.12s' }}
                />
                <circle cx={9} cy={NODE_H / 2} r={2.8}
                  fill={sys.color} opacity={dimmed ? 0.15 : 0.75} />
                <text
                  x={19} y={NODE_H / 2 + 3.5}
                  fill={sys.color}
                  fillOpacity={dimmed ? 0.15 : 0.85}
                  fontSize={9.5}
                  fontFamily="var(--font-sans)"
                  style={{ transition: 'fill-opacity 0.12s' }}
                >
                  {sys.label}
                </text>
              </g>
            )
          })}

        </svg>
      </div>

      <div className="text-[10px] text-white/18 mt-3">
        {DATA_CONNECTIONS.length} connections · {allPages.length} pages · {allModals.length} overlays · {DATA_SYSTEM_NODES.length} data systems
      </div>
    </div>
  )
}

// ── Most-Explained features panel ──────────────────────────────────────────
function MostExplainedPanel() {
  const [rows, setRows] = useState([])

  useEffect(() => {
    getExplainEventsThisWeek().then(events => {
      const counts = {}
      for (const ev of events) {
        const key = ev.featureId || ev.viewId || 'unknown'
        counts[key] = (counts[key] ?? 0) + 1
      }
      const sorted = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([key, count]) => ({ key, count }))
      setRows(sorted)
    })
  }, [])

  if (rows.length === 0) return (
    <p className="text-[12px] text-[color:var(--color-text-tertiary)] px-4 py-3">
      No explain events this week yet. Right-click any card to try it.
    </p>
  )

  return (
    <div className="canvas-card rounded-lg overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[color:var(--color-border-subtle)]">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--color-text-tertiary)]">
          Most-explained features this week
        </span>
      </div>
      <ul className="divide-y divide-[color:var(--color-border-subtle)]">
        {rows.map(({ key, count }, i) => (
          <li key={key} className="flex items-center gap-3 px-4 py-2 text-[12px]">
            <span className="w-4 text-right text-[color:var(--color-text-tertiary)]">{i + 1}</span>
            <span className="flex-1 text-[color:var(--color-text-primary)] font-medium truncate">{key}</span>
            <span className="text-[color:var(--color-text-tertiary)]">{count}×</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
// ── AI debug helpers ──────────────────────────────────────────────────────────

// ── Main page ─────────────────────────────────────────────────────────────────
export default function Sitemap() {
  const [errors,      setErrors     ] = useState(() => getErrors())
  const [selectedPage, setSelectedPage] = useState(null)
  const [activeTab,   setActiveTab  ] = useState('sitemap') // 'sitemap' | 'dataflow' | 'errors'

  // Subscribe to live error updates
  useEffect(() => {
    const cb = (errs) => setErrors(errs)
    onErrorsChange(cb)
    return () => offErrorsChange(cb)
  }, [])

  const [fixingError, setFixingError] = useState(null)

  const handleClearErrors = useCallback(() => {
    clearErrors()
  }, [])

  // ── Stats — memoized so they don't recompute on every render ─────────────────
  const {
    totalPages, navPages, childPages, orphanPages, redirectPages, widgetEdges, modalCount,
  } = useMemo(() => ({
    totalPages:    PAGE_REGISTRY.length,
    navPages:      PAGE_REGISTRY.filter(p => p.navStatus === 'nav' || p.navStatus === 'landing').length,
    childPages:    PAGE_REGISTRY.filter(p => p.navStatus === 'child' || p.navStatus === 'tab').length,
    orphanPages:   PAGE_REGISTRY.filter(p => p.navStatus === 'orphaned').length,
    redirectPages: PAGE_REGISTRY.filter(p => p.navStatus === 'redirect').length,
    widgetEdges:   PAGE_REGISTRY.reduce((acc, p) => acc + getOutgoingWidgets(p.id).length, 0),
    modalCount:    MODAL_REGISTRY.length,
  }), []) // PAGE_REGISTRY is module-level static — never changes
  // F3-S2: index errors by pageId once so PageNode memo comparisons are stable
  const errorsByPage = useMemo(() => {
    const map = new Map()
    for (const e of errors) {
      if (e.pageId) {
        if (!map.has(e.pageId)) map.set(e.pageId, [])
        map.get(e.pageId).push(e)
      }
    }
    return map
  }, [errors])

  const errorCount   = errors.length
  const pagesWithErr = useMemo(() => new Set(errors.map(e => e.pageId).filter(Boolean)).size, [errors])

  // Stable references so ErrorLogTable (memo'd) can bail out on unrelated re-renders
  const handleSelectPageForErrors = useCallback(
    (p) => { setSelectedPage(p); setActiveTab('sitemap') },
    [], // setSelectedPage + setActiveTab are stable setter refs
  )
  const handleFixError = useCallback(
    (err) => { setSelectedPage(null); setFixingError(err) },
    [],
  )

  const TABS = [
    { id: 'sitemap',  label: 'Sitemap'  },
    { id: 'dataflow', label: `Data Flow` },
    { id: 'errors',      label: `Error Log${errorCount > 0 ? ` (${errorCount})` : ''}` },
    { id: 'repo-health', label: 'Repo Health' },
    { id: 'diagnostics', label: 'Diagnostics' },
  ]

  return (
    <div className="p-6 flex flex-col gap-6 min-h-full">
      {/* Page header */}
      <PageHeader
        icon={MapIcon}
        title="Sitemap"
        subtitle="Real-time app structure map and runtime error log."
        actions={
          <div className="flex items-center gap-2">
            {errorCount > 0 && (
              <button
                onClick={handleClearErrors}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-white/40 hover:text-white/60 transition-colors"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
              >
                <Trash2 size={11} />
                Clear errors
              </button>
            )}
            <button
              onClick={() => setErrors(getErrors())}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-white/40 hover:text-white/60 transition-colors"
              style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}
            >
              <RefreshCw size={11} />
              Refresh
            </button>
            <HowItWorks
              pageKey="sitemap"
              title="How Sitemap works"
              oneLiner="A live map of every route, data path, and recent error in FlowAgent — with one-click AI-assisted repair."
              steps={[
                { icon: MapIcon,       title: 'Browse routes',  body: 'The left tree lists every page in FlowAgent with its status and direct link.' },
                { icon: AlertTriangle, title: 'Inspect errors', body: 'Errors captured since last reload appear in the right panel with stack traces and context.' },
                { icon: Wrench,       title: 'Fix with AI',    body: 'Click "Fix with AI" on any error. Flow AI reads the source file, proposes a diff, and waits for your approval before writing.' },
              ]}
              caveats={[
                'Auto-fix proposals are AI-generated — always review the diff before approving.',
                'Error counts reset on page reload; check the daemon logs for persistent errors.',
              ]}
            />
          </div>
        }
      />

      {/* Stats bar */}
      <div className="flex flex-wrap gap-2">
        {[
          { label: 'Total pages',      value: totalPages    },
          { label: 'Sidebar nav',      value: navPages      },
          { label: 'Child / tab',      value: childPages    },
          { label: 'Unlinked',         value: orphanPages   },
          { label: 'Redirects',        value: redirectPages },
          { label: 'Widget links',     value: widgetEdges   },
          { label: 'Overlays',         value: modalCount    },
          { label: 'Errors (session)', value: errorCount    },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg px-3 py-2 border border-white/[0.07] flex items-center gap-2.5" style={{ background: 'rgba(255,255,255,0.025)' }}>
            <p className="text-[16px] font-semibold tabular-nums leading-none text-white/70">{value}</p>
            <p className="text-[10px] text-white/25 uppercase tracking-wide leading-tight">{label}</p>
          </div>
        ))}
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-[color:var(--color-border-subtle)]">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
              activeTab === t.id ? 'text-white' : 'text-[color:var(--color-text-tertiary)] hover:text-white'
            }`}
          >
            {t.id === 'errors' && errorCount > 0 && (
              <AlertTriangle size={11} className={activeTab === t.id ? 'text-red-400' : 'text-red-500/60'} />
            )}
            {t.label}
            {activeTab === t.id && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }} />
            )}
          </button>
        ))}
      </div>

      {/* ── SITEMAP TAB ────────────────────────────────────────────────────────── */}
      {activeTab === 'sitemap' && (
        <div>
          {/* Root node row — FlowAgent card + global modals + Legend */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingLeft: 82, paddingRight: 8, marginBottom: 0 }}>
            <div
              className="rounded-lg px-5 py-3 cursor-pointer transition-colors hover:bg-white/[0.07] flex-shrink-0"
              style={{
                background: 'rgba(129,140,248,0.12)',
                border: '1px solid rgba(129,140,248,0.35)',
                minWidth: 164,
                textAlign: 'center',
              }}
              onClick={() => setSelectedPage(PAGE_REGISTRY.find(p => p.id === 'flow-map'))}
            >
              <div className="text-[13px] font-semibold text-indigo-300">FlowAgent</div>
              <div className="text-[10px] text-indigo-300/50 font-mono mt-0.5">/</div>
            </div>

            {/* Global modals — shown inline next to the root card */}
            <div className="flex items-center gap-2 flex-shrink-0">
              {MODAL_REGISTRY.filter(m => m.scope === 'global' && !m.parentPageId).map(modal => (
                <div
                  key={modal.id}
                  className="rounded-lg px-2.5 py-1.5"
                  style={{
                    background: 'rgba(192,132,252,0.04)',
                    border: '0.5px dashed rgba(192,132,252,0.3)',
                  }}
                  title={modal.description}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="inline-block w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: '#c084fc', opacity: 0.45 }} />
                    <span className="text-[11px] font-medium text-white/60 whitespace-nowrap">{modal.label}</span>
                    <span
                      className="text-[10px] font-bold uppercase px-1 py-px rounded flex-shrink-0"
                      style={{ background: 'rgba(129,140,248,0.1)', color: 'rgba(129,140,248,0.55)', border: '0.5px solid rgba(129,140,248,0.2)' }}
                    >global</span>
                  </div>
                  <div className="text-[10px] text-white/20 mt-0.5 pl-3 truncate max-w-[160px]">{modal.trigger}</div>
                </div>
              ))}
            </div>

            {/* Legend pinned to the right */}
            <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end' }}>
              <Legend />
            </div>
          </div>

          {/* Root → sections connector */}
          <div style={{ display: 'flex', paddingLeft: 82 + 82 }}>
            <div style={{ width: 1, height: 24, background: 'rgba(129,140,248,0.35)' }} />
          </div>

          {/* Sections row — scrollable */}
          <div className="overflow-x-auto pb-4">
            <div
              style={{
                display: 'flex',
                gap: 8,
                borderTop: '1px solid rgba(255,255,255,0.1)',
                paddingTop: 0,
                width: '100%',
              }}
            >
              {SECTION_REGISTRY.map(section => (
                <SectionColumn
                  key={section.id}
                  section={section}
                  errorsByPage={errorsByPage}
                  selectedId={selectedPage?.id}
                  onSelect={setSelectedPage}
                />
              ))}
              <OverlaysColumn />
            </div>
          </div>

        </div>
      )}

      {/* ── DATA FLOW TAB ─────────────────────────────────────────────────────── */}
      {activeTab === 'dataflow' && (
        <DataFlowDiagram errors={errors} />
      )}

      {/* ── ERROR LOG TAB ──────────────────────────────────────────────────────── */}
      {activeTab === 'errors' && (
        <div>
          <div className="flex items-center justify-between gap-4 mb-4">
            {pagesWithErr > 0 ? (
              <p className="text-[12px] text-white/35">
                {pagesWithErr} page{pagesWithErr !== 1 ? 's' : ''} affected · click any row to expand · click the page label to open the page detail
              </p>
            ) : (
              <span />
            )}
          </div>
          <ErrorLogTable
            errors={errors}
            onSelectPage={handleSelectPageForErrors}
            onFixError={handleFixError}
          />
        </div>
      )}

      {/* ── REPO HEALTH TAB ────────────────────────────────────────────────────── */}
      {activeTab === 'repo-health' && (
        <RepoHealthPanel />
      )}

      {/* ── DIAGNOSTICS TAB ────────────────────────────────────────────────────── */}
      {activeTab === 'diagnostics' && (
        <div className="flex flex-col gap-6">
          <DiagnosticsPanel />
          <MostExplainedPanel />
        </div>
      )}

      {/* Detail panel */}
      {selectedPage && (
        <DetailPanel
          page={selectedPage}
          errors={errors}
          onClose={() => setSelectedPage(null)}
        />
      )}

      {/* Fix with AI panel */}
      {fixingError && (
        <ErrorFixPanel
          error={fixingError}
          onClose={() => setFixingError(null)}
        />
      )}
    </div>
  )
}
