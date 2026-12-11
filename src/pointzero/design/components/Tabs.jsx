// src/pointzero/design/components/Tabs.jsx — the one tab bar (component library, 2026-12-09).
//
// WAI-ARIA tabs with automatic activation: Left and Right move and select,
// Home and End go to the ends, Tab moves into the panel. One level of
// sub-tabs at most (approved): a tab with `sub` shows a second, quieter row
// under the first. The top row is the light tray of the project's phase tabs
// (selected: the dark bar with white text); the sub-tab row is underlined.
// A disabled tab is skipped by the arrow keys; selecting it with the pointer
// calls `onBlocked`, so the screen can say why it is locked (no dead ends).
//
// tabs: [{ id, label, icon?, count?, note? (read after the label), busy? (a spinner while it generates), disabled?, tone? ('project', folder look), sub?: [{ id, label, count? }] }]
//
// TabList is one row on its own, for a screen that keeps its own panels
// (rollout, 2026-12-09): look "tray" (the top row), "underline" (the
// sub-tab look as a single row; tone "agent" underlines in the .0
// colour), "folder" (each tab its own box, the chosen one open into its
// panel: the .0 window, user 2026-12-09) or "bar" (the dark bar of a section's parts). idFor(id) and panelFor(id) keep a screen's own tab and panel ids;
// a tab may carry entityId, title and content (drawn in place of the label,
// which then stays the accessible name). onChange(id, how) says how:
// 'click' or 'key'.

import { useId } from 'react'
import { Loader2 } from 'lucide-react'

const TOP = {
  row: 'flex flex-wrap gap-1 rounded-xs bg-primary-tint p-1',
  tab: 'inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xs px-4 text-caption font-semibold transition-[background-color,color] duration-200 ease-out-soft motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
  on: 'bg-bar text-page',
  off: 'text-ink hover:bg-page hover:text-heading',
  hover: 'bg-page text-heading',
  shut: 'cursor-not-allowed text-ink-muted',
  count: (on) => (on ? 'bg-page text-heading' : 'bg-page text-ink'),
}
const AGENT_ON = 'border-copilot font-semibold text-heading'
// The dark bar of a section's parts, sticky under the project header (user,
// 2026-12-08); the same look as the Segmented "bar" size.
const BAR = {
  row: 'flex max-w-full flex-wrap gap-1 rounded-xs bg-bar p-1',
  tab: 'inline-flex h-10 min-w-[9.5rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-xs px-6 text-body transition-[background-color,color] duration-200 ease-out-soft motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
  on: 'bg-signal font-semibold text-page', // the dot colour (user, 2026-12-09)
  off: 'text-page hover:bg-page/10',
  hover: 'bg-page/10 text-page',
  shut: 'cursor-not-allowed text-page/60',
  count: () => 'bg-page/15 text-page',
}
// Folder tabs (user, 2026-12-09: "visual separation and clarity that these
// are tabs"; later: "the font is smaller and the tabs feel more like tabs").
// Each tab has its own edge; the chosen one is taller, white and open at the
// bottom, so it reads as joined to the panel under it. A tab with tone
// "project" belongs to the open project and is tinted in the primary colour;
// the others are always there and stay grey. A gap separates the groups.
const FOLDER = {
  row: 'flex flex-nowrap items-end gap-1 border-b border-line',
  tab: '-mb-px inline-flex items-center gap-1.5 whitespace-nowrap rounded-t-md border border-line px-3 text-caption transition-[background-color,color,height] duration-200 ease-out-soft motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
  on: 'h-9 border-b-page bg-page font-semibold text-heading',
  off: 'h-8 bg-tray font-medium text-ink hover:bg-subtle hover:text-heading',
  hover: 'h-8 bg-subtle text-heading',
  shut: 'h-8 cursor-not-allowed bg-tray text-ink-muted',
  count: (on) => (on ? 'bg-primary-tint text-heading' : 'bg-page text-ink'),
  project: {
    on: 'h-9 border-b-page bg-page font-semibold text-primary',
    off: 'h-8 border-primary-soft bg-primary-tint font-medium text-ink hover:bg-primary-soft hover:text-heading',
  },
}
const SUB = {
  row: 'flex flex-wrap gap-1 border-b border-line',
  tab: '-mb-px inline-flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 px-4 text-body transition-[border-color,color] duration-200 ease-out-soft motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
  on: 'border-primary font-semibold text-heading',
  off: 'border-transparent text-ink hover:border-line-field hover:text-heading',
  hover: 'border-line-field text-heading',
  shut: 'cursor-not-allowed border-transparent text-ink-muted',
  count: () => 'bg-subtle text-ink',
}

// A left-side nav (user, 2026-12-10: "make this a left side fixed nav"):
// one tab per line, the chosen one tinted (no left bar: the design rules).
const SIDE = {
  row: 'flex flex-col gap-0.5',
  tab: 'flex min-h-10 items-center gap-1.5 rounded-xs px-3 py-2 text-left text-body transition-[color,background-color] duration-200 ease-out-soft motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
  on: 'bg-primary-tint font-semibold text-heading',
  off: 'text-ink hover:bg-subtle hover:text-heading',
  hover: 'bg-subtle text-heading',
  shut: 'cursor-not-allowed text-ink-muted',
  count: () => 'bg-subtle text-ink',
}

function TabRow({ pzId, base, label, tabs, value, onChange, onBlocked, look, panelId, stretch, idFor = null, panelFor = null, tone = 'primary', className = '' }) {
  const L = look === 'side' ? SIDE : look === 'sub' ? SUB : look === 'bar' ? BAR : look === 'folder' ? FOLDER : TOP
  const on_ = look === 'sub' && tone === 'agent' ? AGENT_ON : L.on
  const tabId = idFor ?? ((id) => `${base}-${look}-${id}`)
  const open = tabs.filter((t) => !t.disabled)

  function move(e, t) {
    const i = open.findIndex((x) => x.id === t.id)
    let next = null
    const fwd = look === 'side' ? 'ArrowDown' : 'ArrowRight'
    const back = look === 'side' ? 'ArrowUp' : 'ArrowLeft'
    if (e.key === fwd) next = open[(i + 1) % open.length]
    else if (e.key === back) next = open[(i - 1 + open.length) % open.length]
    else if (e.key === 'Home') next = open[0]
    else if (e.key === 'End') next = open.at(-1)
    if (!next) return
    e.preventDefault()
    onChange(next.id, 'key')
    document.getElementById(tabId(next.id))?.focus()
  }

  return (
    <div role="tablist" aria-label={label} aria-orientation={look === 'side' ? 'vertical' : undefined} className={`${L.row} ${className}`}>
      {tabs.map((t, i) => {
        const on = t.id === value
        const Icon = t.icon
        const forced = t.forceState === 'hover' ? L.hover : t.forceState === 'focus' ? 'outline-2 outline-offset-2 outline-focus' : ''
        const tone = t.tone && L[t.tone] ? L[t.tone] : null
        const gap = tone && i > 0 && tabs[i - 1].tone !== t.tone ? 'ml-2' : ''
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={tabId(t.id)}
            aria-selected={on}
            aria-controls={panelFor ? panelFor(t.id) : panelId}
            aria-disabled={t.disabled ? 'true' : undefined}
            tabIndex={on ? 0 : -1}
            data-pz-id={pzId}
            data-pz-entity-id={t.entityId ?? t.id}
            title={t.title}
            onClick={() => (t.disabled ? onBlocked?.(t.id) : onChange(t.id, 'click'))}
            onKeyDown={(e) => move(e, t)}
            className={`${L.tab} ${gap} ${stretch ? 'flex-1' : ''} ${on ? tone?.on ?? on_ : t.disabled ? L.shut : forced || tone?.off || L.off}`}
          >
            {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" />}
            {t.content ? <><span aria-hidden="true" className="inline-flex items-center">{t.content}</span><span className="sr-only">{t.label}</span></> : t.label}
            {t.count != null && <span className={`inline-flex min-w-6 justify-center rounded-pill px-2 text-caption font-semibold ${L.count(on)}`}>{t.count}</span>}
            {t.busy && <><Loader2 size={16} strokeWidth={2} className="animate-spin motion-reduce:animate-none" aria-hidden="true" data-pz-tab-busy="" /><span className="sr-only">(generating)</span></>}
            {t.note && <span className="sr-only">({t.note})</span>}
          </button>
        )
      })}
    </div>
  )
}

/** One row of tabs; the screen draws the panels (see the header note). */
export function TabList({ pzId, label, tabs, value, onChange, onBlocked, look = 'tray', tone = 'primary', idFor = null, panelFor = null, stretch = false, className = '' }) {
  const base = useId()
  return (
    <TabRow pzId={pzId} base={base} label={label} tabs={tabs} value={value} onChange={onChange} onBlocked={onBlocked}
      look={look === 'underline' ? 'sub' : look === 'bar' || look === 'folder' || look === 'side' ? look : 'top'} panelId={undefined} panelFor={panelFor} idFor={idFor} tone={tone} stretch={stretch} className={className} />
  )
}

/**
 * `value` is the selected tab; `subValue` the selected sub-tab of it (when it
 * has `sub`). The panel holds `children` and is named by the selected tab
 * (or sub-tab). `stretch` makes the top tabs share the row's width.
 */
export function Tabs({ pzId, label, tabs, value, onChange, subValue = null, onSubChange, onBlocked, stretch = false, panelClassName = 'pt-5', children }) {
  const base = useId()
  const panelId = `${base}-panel`
  const active = tabs.find((t) => t.id === value) ?? tabs[0]
  const subs = active?.sub ?? null
  const subActive = subs ? (subs.find((s) => s.id === subValue) ?? subs[0]) : null
  const labelledBy = subActive ? `${base}-sub-${subActive.id}` : `${base}-top-${active?.id}`
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <TabRow pzId={pzId} base={base} label={label} tabs={tabs} value={active?.id} onChange={onChange} onBlocked={onBlocked} look="top" panelId={panelId} stretch={stretch} />
      {subs && (
        <TabRow pzId={pzId} base={base} label={`Parts of ${active.label}`} tabs={subs} value={subActive.id} onChange={onSubChange} look="sub" panelId={panelId} />
      )}
      <div role="tabpanel" id={panelId} aria-labelledby={labelledBy} tabIndex={0}
        className={`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${panelClassName}`}>
        {children}
      </div>
    </div>
  )
}
