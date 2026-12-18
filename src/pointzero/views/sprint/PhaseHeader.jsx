// src/pointzero/views/sprint/PhaseHeader.jsx — the top of every project phase
// page (user, 2026-12-08): the title and a short description on the left, up
// to 120 characters wide, and everything the page offers on the right: the download for
// the open section first, then the page's own buttons. One band, then the
// section tabs, then the content: no row of its own for the download or the
// buttons, so the content starts higher ("so much wasted space before the
// actual content").
//
// One title per page (user, 2026-12-09): a sub-tab's own header becomes the
// page title and its tab's header steps aside (PhaseParts.jsx). The page's one
// .0 button sits at the far right of the title row (pageAgent.js).

import { useContext, useLayoutEffect, useRef } from 'react'
import { PageAgentContext, PageEyebrowContext, PageTitleContext } from '../../design/components/pageAgent.js'

/** Where the page's one .0 button goes: the first of these on the page. */
function AgentSlot() {
  const agents = useContext(PageAgentContext)
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!agents || !el) return undefined
    agents.addSlot(el)
    return () => agents.removeSlot(el)
  }, [agents])
  return agents ? <span ref={ref} className="contents" /> : null
}

// level 3: a sub-tab's own header inside a tab (user, 2026-12-08), under the tab's h2.
export default function PhaseHeader({ title, description, download = null, actions = null, note = null, level = 2 }) {
  const part = useContext(PageTitleContext)
  const { claim, partId } = part ?? {}
  useLayoutEffect(() => (claim ? claim(partId) : undefined), [claim, partId])
  // Inside a sub-tab this header is the page title, with its tab's own buttons too.
  const pageTitle = !!part || level !== 3
  const H = pageTitle ? 'h2' : 'h3'
  const extra = part?.actions ?? null
  // The page title follows the navigation (user, 2026-12-09): the stage in teal
  // above, the page (the open sub-tab) as the title.
  const eyebrow = useContext(PageEyebrowContext)
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-col gap-x-10 gap-y-3 pg-lg:flex-row pg-lg:items-start pg-lg:justify-between">
        {/* Wider than a reading column (user, 2026-12-08: "make this wider for all of the pages"). */}
        <div className="flex min-w-0 max-w-[120ch] flex-1 flex-col gap-1.5">
          {pageTitle && eyebrow && eyebrow !== title && <p className="text-body font-semibold text-title">{eyebrow}</p>}
          <H className={pageTitle ? 'text-h1 text-heading' : 'text-h3 text-heading'}>{title}</H>
          {description && <p className="text-body text-ink">{description}</p>}
        </div>
        {/* Always on the title row from 1024 px (user, 2026-12-09: "top right ... on the same row as the title"). */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 empty:hidden pg-lg:max-w-[55%] pg-lg:shrink-0 pg-lg:justify-end pg-lg:pt-0.5">
          {/* The same place on every page (user, 2026-12-08: "not consistently placed"). */}
          {download}
          {(actions || extra) && <div className="flex flex-wrap items-center gap-2">{actions}{extra}</div>}
          <AgentSlot />
        </div>
      </div>
      {note && <div className="text-caption font-normal text-ink-soft">{note}</div>}
    </header>
  )
}
