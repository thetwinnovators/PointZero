// src/pointzero/views/design-system/DesignSystemView.jsx — the component library page (/design-system).
//
// One page for designers and developers (approved mockup, phase 3 plan): the
// foundations, every component with live examples, the inventory and example
// screens built only from library parts. It reads no project data and changes
// nothing: the examples use fake data, and the downloads are made in the
// browser from the app's own token and component CSS.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Download, FileJson, FileCode2 } from 'lucide-react'
import tokensCss from '../../design/tokens.css?raw'
import baseCss from '../../design/base.css?raw'
import { tokensJson } from '../../core/designTokens.js'
import Button from '../../design/components/Button.jsx'
import { SearchField } from '../../design/components/SearchField.jsx'
import { Table } from '../../design/components/Table.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { GROUPS, ALL_ENTRIES, RELEVANCE, matches } from './catalog/index.js'
import { Entry } from './Entry.jsx'
import { ColourSection, TypeSection, LayoutSection, ShapeSection, MotionSection } from './Foundations.jsx'
import { ExampleScreens } from './ExampleScreens.jsx'

const FOUNDATIONS = [
  ['colour', 'Colour', ColourSection], ['type', 'Typography', TypeSection], ['layout', 'Spacing, grid and density', LayoutSection],
  ['shape', 'Shape and depth', ShapeSection], ['motion', 'Icons, motion and focus', MotionSection],
]

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function BackToTop() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const on = () => setShown(window.scrollY > window.innerHeight)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  if (!shown) return null
  const go = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
    document.getElementById('ds-title')?.focus({ preventScroll: true })
  }
  return (
    <div className="fixed right-4 z-[20] bottom-[calc(var(--pz-footer-h,0px)+1rem)] md:right-8 md:bottom-[calc(var(--pz-footer-h,0px)+2rem)]">
      <Button pzId="ds.top" variant="secondary" size="inner" icon={ArrowUp} onClick={go} className="shadow-card">Back to top</Button>
    </div>
  )
}

function Contents({ query, setQuery, count, groups }) {
  const link = 'block py-1 text-caption font-normal text-ink hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-focus'
  return (
    <nav aria-label="Contents" className="flex flex-col gap-4">
      <SearchField pzId="ds.search" label="Search the library" value={query} onChange={setQuery} placeholder="Name, token or part" count={query ? count : null} countLabel="components" />
      <div className="flex flex-col gap-4">
        {!query && (
          <div>
            <p className="mb-1 text-overline text-ink-soft">Foundations</p>
            {FOUNDATIONS.map(([id, title]) => <a key={id} data-pz-id="ds.nav" data-pz-entity-id={`f-${id}`} href={`#f-${id}`} className={link}>{title}</a>)}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.id}>
            <p className="mb-1 text-overline text-ink-soft">{g.title}</p>
            {g.entries.map((e) => <a key={e.id} data-pz-id="ds.nav" data-pz-entity-id={`c-${e.id}`} href={`#c-${e.id}`} className={link}>{e.name}</a>)}
          </div>
        ))}
        {!query && (
          <div>
            <p className="mb-1 text-overline text-ink-soft">The whole library</p>
            <a data-pz-id="ds.nav" data-pz-entity-id="inventory" href="#inventory" className={link}>Inventory</a>
            <a data-pz-id="ds.nav" data-pz-entity-id="examples" href="#examples" className={link}>Example screens</a>
          </div>
        )}
      </div>
    </nav>
  )
}

const INVENTORY_COLUMNS = [
  { key: 'name', label: 'Component', sortable: true },
  { key: 'groupTitle', label: 'Group', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'relevance', label: 'For PointZero', sortable: true, render: (r) => (r.relevance === 'R' ? 'Recommended' : 'For completeness') },
  { key: 'builtFrom', label: 'Built from', render: (r) => (r.builtFrom?.length ? r.builtFrom.join(', ') : 'A primitive'), sortValue: (r) => (r.builtFrom ?? []).join(',') },
  { key: 'usedBy', label: 'Used by', render: (r) => (r.usedBy?.length ? r.usedBy.join(', ') : 'No screen yet'), sortValue: (r) => (r.usedBy ?? []).length },
]

export default function DesignSystemView() {
  const [query, setQuery] = useState('')
  const titleRef = useRef(null)

  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, entries: ALL_ENTRIES.filter((e) => e.group === g.id && matches(e, query)) })).filter((g) => g.entries.length), [query])
  const count = groups.reduce((n, g) => n + g.entries.length, 0)
  const totals = useMemo(() => ({
    all: ALL_ENTRIES.length,
    reuse: ALL_ENTRIES.filter((e) => e.status === 'Reuse').length,
    merge: ALL_ENTRIES.filter((e) => e.status === 'Merge').length,
    created: ALL_ENTRIES.filter((e) => e.status === 'New').length,
    pageOnly: ALL_ENTRIES.filter((e) => e.status === 'Page only').length,
  }), [])

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-10 md:px-8">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-16 lg:max-h-[calc(100dvh-5rem)] lg:self-start lg:overflow-y-auto lg:pr-2 pz-scroll">
          <Contents query={query} setQuery={setQuery} count={count} groups={groups} />
        </aside>

        <div className="flex min-w-0 flex-col gap-14">
          <header className="flex flex-col gap-4">
            <h1 id="ds-title" ref={titleRef} tabIndex={-1} className="text-h1 text-heading focus:outline-none">Component library</h1>
            <p className="max-w-[68ch] text-lead text-ink">Every part PointZero screens are built from: the foundations, {totals.all} components with live examples, and how they fit together. Build new screens from these parts; if one is missing, add it here first.</p>
            <ul className="flex flex-wrap gap-2" aria-label="What the library holds">
              <li><Chip>{totals.reuse} reused as they are</Chip></li>
              <li><Chip>{totals.merge} merged from copies</Chip></li>
              <li><Chip>{totals.created} new</Chip></li>
              <li><Chip>{totals.pageOnly} shown for reference only</Chip></li>
            </ul>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button pzId="ds.download" data-pz-entity-id="tokens-css" variant="secondary" size="inner" icon={Download} onClick={() => download('pointzero-tokens.css', 'text/css', tokensCss)}>Tokens as CSS</Button>
              <Button pzId="ds.download" data-pz-entity-id="tokens-json" variant="secondary" size="inner" icon={FileJson} onClick={() => download('pointzero-tokens.json', 'application/json', tokensJson(tokensCss))}>Tokens as JSON</Button>
              <Button pzId="ds.download" data-pz-entity-id="base-css" variant="secondary" size="inner" icon={FileCode2} onClick={() => download('pointzero-components.css', 'text/css', baseCss)}>Component CSS</Button>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-caption font-normal text-ink-soft">
              <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-2 w-2 rounded-pill bg-heading" />Defined: taken from the app or an approved decision</span>
              <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-2 w-2 rounded-pill border-[1.5px] border-ink-soft" />Derived: worked out to fill a gap, open to change</span>
              <span>{RELEVANCE.R} or {RELEVANCE.C.toLowerCase()}, on each component</span>
            </div>
          </header>

          {!query && (
            <div className="flex flex-col gap-14">
              <h2 className="sr-only">Foundations</h2>
              {FOUNDATIONS.map(([id, , Section]) => <Section key={id} />)}
            </div>
          )}

          {groups.length === 0 && (
            <EmptyState title={`No components match "${query}"`} action={<Button pzId="ds.search" data-pz-entity-id="clear-empty" variant="secondary" onClick={() => setQuery('')}>Show everything</Button>}>
              Try a shorter word, a token name such as primary, or a part such as Button.
            </EmptyState>
          )}

          {groups.map((g) => (
            <div key={g.id} className="flex flex-col gap-14">
              <h2 className="-mb-8 text-overline text-ink-soft">{g.title}</h2>
              {g.entries.map((e) => <Entry key={e.id} entry={e} />)}
            </div>
          ))}

          {!query && (
            <>
              <section id="inventory" aria-labelledby="inventory-h" className="scroll-mt-24 border-t border-line pt-8">
                <h2 id="inventory-h" className="text-h2 text-heading">Inventory</h2>
                <p className="mt-2 mb-6 max-w-[68ch] text-body text-ink">Every component, what it is built from and which screens use it. Sort by any column.</p>
                <Table pzId="ds.demo" caption="All library components" hideCaption columns={INVENTORY_COLUMNS} rows={ALL_ENTRIES} density="compact" initialSort={{ key: 'groupTitle', dir: 'asc' }} />
              </section>
              <ExampleScreens />
            </>
          )}
        </div>
      </div>
      <BackToTop />
    </div>
  )
}
