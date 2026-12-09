// src/pointzero/views/sprint/PhaseParts.jsx — a tab's sub-tabs (user, 2026-12-08:
// the navigation follows the discovery and ideation process). The page title,
// the dark bar of sub-tabs that stays under the project header, and each sub-tab
// as its own page. The open sub-tab is in the address (?part=), so links, the
// Analysis menu and .0 can open it. Every sub-tab stays mounted, the
// others hidden, so the guide and Show me still reach their controls; reaching
// one ('pz:reveal') opens its sub-tab.

import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { PageAgentContext, PageTitleContext } from '../../design/components/pageAgent.js'
import { InRail } from './railContext.js'
import { useSearchParams } from 'react-router-dom'
import PhaseHeader from './PhaseHeader.jsx'
import { TabList } from '../../design/components/Tabs.jsx'
import { useGeneratingTabs } from './useGeneratingTabs.js'

export default function PhaseParts({ phase, title = null, description = null, actions = null, parts, children = null }) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('part')
  const part = parts.some((p) => p.id === requested) ? requested : parts[0]?.id
  const root = useRef(null)
  // A part that is generating shows a spinner on its tab (user, 2026-12-09).
  const generating = useGeneratingTabs()
  const choose = (id, { scroll = true } = {}) => {
    setParams((cur) => { const n = new URLSearchParams(cur); n.set('part', id); return n }, { replace: true })
    if (!scroll) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo?.({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
  }
  useEffect(() => {
    const el = root.current
    if (!el) return undefined
    const onReveal = (e) => {
      const id = e.target.closest?.('[data-phase-part]')?.dataset.phasePart
      if (id && id !== part) choose(id, { scroll: false })
    }
    el.addEventListener('pz:reveal', onReveal)
    return () => el.removeEventListener('pz:reveal', onReveal)
  })
  // One title per page (user, 2026-12-09): a sub-tab with a header of its own
  // makes that header the page title; this tab's header then steps aside.
  const [titled, setTitled] = useState(() => new Set())
  const claim = useCallback((id) => {
    setTitled((cur) => (cur.has(id) ? cur : new Set([...cur, id])))
    return () => setTitled((cur) => { if (!cur.has(id)) return cur; const n = new Set(cur); n.delete(id); return n })
  }, [])
  // Hidden sub-tabs stay mounted: only the open one hands its .0 actions to the page.
  const agents = useContext(PageAgentContext)
  const label = title ?? 'this tab'
  // The stage rail lists the sub-tabs (railContext.js): no second bar of them here.
  const inRail = useContext(InRail)
  const bar = parts.length > 1 && !inRail
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* The page is the open sub-tab, so its name is the title, as in the rail
          (user, 2026-12-09: "doesn't actually say the name of the page"). */}
      {/* In the stage rail even a single sub-tab is listed by its own name, so it titles the page too
          (user, 2026-12-09: "All of the title needs to make the navigation"). */}
      {title && !titled.has(part) && <PhaseHeader title={parts.length > 1 || inRail ? (parts.find((p) => p.id === part)?.label ?? title) : title} description={description} actions={actions} />}
      {bar && (
        // A click scrolls to the top; the arrow keys move without scrolling.
        <TabList pzId="phase.part.tab" label={`Parts of ${label}`} look="bar"
          tabs={parts.map((p) => ({ id: p.id, label: p.label, entityId: `${phase}:${p.id}`, busy: generating.parts.has(`${phase}:${p.id}`) }))}
          value={part} onChange={(id, how) => choose(id, { scroll: how === 'click' })}
          idFor={(id) => `${phase}-tab-${id}`} panelFor={(id) => `${phase}-part-${id}`}
          className="sticky top-[calc(var(--pz-sprint-top,8rem)-0.5rem)] z-[15] mx-auto shadow-raised" />
      )}
      {children}
      <div ref={root} className="contents">
        {parts.map((p) => {
          const on = p.id === part
          return (
            <div key={p.id} id={`${phase}-part-${p.id}`} data-phase={phase} data-phase-part={p.id} role={bar ? 'tabpanel' : undefined}
              aria-labelledby={bar ? `${phase}-tab-${p.id}` : undefined} hidden={!on}
              className={on ? 'pz-cascade flex min-w-0 flex-col gap-4' : undefined}>
              <PageAgentContext.Provider value={on ? agents : null}>
                <PageTitleContext.Provider value={title ? { claim, partId: p.id, actions } : null}>
                  {p.node}
                </PageTitleContext.Provider>
              </PageAgentContext.Provider>
            </div>
          )
        })}
      </div>
    </div>
  )
}
