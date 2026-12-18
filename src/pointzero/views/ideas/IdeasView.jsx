// src/pointzero/views/ideas/IdeasView.jsx — every sprint (PRD §6.2).
//
// Cards or a table; search by title; filters for status, verdict and source,
// kept in the URL (the home page's "in progress" pill links here with one
// set); New project always visible. Suggest ideas puts .0's suggestions
// in a Suggested Ideas section above the projects (user, 2026-12-07); they
// also wait on the Review page.
// Deleting hides the sprint at once and deletes it after 10 seconds unless
// Undo is pressed (PRD §6.3).

import { isPractice } from '../../core/practice.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { INTENTS, intentsOf, intentByKey } from '../../core/intents.js'
import { Plus, Telescope, LayoutGrid, Table2, ChevronLeft, ChevronRight, Lightbulb, SearchX, Search, X, SlidersHorizontal } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TechFrame } from '../../design/components/Frame.jsx'
import { TextField, SelectField } from '../../design/components/Field.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Segmented, EmptyState, Skeleton, Card } from '../../design/components/Misc.jsx'
import { ChoiceChips, PickChip } from '../../design/components/Tag.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import IdeaCard from './IdeaCard.jsx'
import IdeaTable from './IdeaTable.jsx'
import Suggested from './Suggested.jsx'
import { loadItems, saveItem, deleteItem } from '../../core/storage.js'
import { ideaRow, filterRows, sortRows } from '../../core/ideaRows.js'
import { scoutIdeas } from '../../core/api.js'
import { runSprint } from '../../core/runner.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { usePaged } from '../../ui/usePaged.js'

const PAGE = { cards: 12, table: 12 }

/** One list of projects (user, 2026-12-06: no more two kinds), narrowed by what each is for. */
function ProjectGroup({ group, rows, view, sort, onSort, onDelete, onRetry, retryBusy, actions = null, toolbar = null }) {
  const paged = usePaged(rows, PAGE[view])
  if (!rows.length) return null
  const id = `projects-${group.key}`
  return (
    <section aria-labelledby={`${id}-h`} data-pz-id="ideas.group" data-pz-entity-id={group.key} className="flex flex-col gap-4">
      {/* The heading, the view switch at its end, then search and filters right above
          the projects they narrow (user, 2026-12-08: "improve the page layout"). */}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex flex-1 flex-col gap-1">
          <h2 id={`${id}-h`} className="flex items-baseline gap-2 text-h2 text-heading">
            {group.title}<span className="font-data text-body font-normal text-ink-soft">{rows.length}</span>
          </h2>
          {group.description && <p className="max-w-[80ch] text-body text-ink">{group.description}</p>}
        </div>
        {actions}
      </div>
      {toolbar}
      {view === 'cards' ? (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(270px,1fr))]">
          {paged.slice.map((r, i) => <IdeaCard key={r.id} index={i} row={r} onDelete={onDelete} onRetry={onRetry} retryBusy={retryBusy} />)}
        </div>
      ) : (
        <IdeaTable rows={paged.slice} sort={sort} onSort={onSort} onDelete={onDelete} client={group.client} />
      )}
      {paged.pageCount > 1 && (
        <nav aria-label={`Pages of ${group.title}`} className="flex flex-col items-center gap-2 pt-2">
          <div className="flex items-center gap-2">
            <Button pzId="ideas.page.prev" size="inner" icon={ChevronLeft} onClick={() => paged.setPage(paged.page - 1)} disabled={paged.page <= 1} className="border-transparent!">Previous</Button>
            <ol className="flex items-center gap-1">
              {Array.from({ length: paged.pageCount }, (_, i) => i + 1).map((n) => (
                <li key={n}>
                  <button type="button" data-pz-id="ideas.page.number" data-pz-entity-id={n} onClick={() => paged.setPage(n)}
                    aria-label={`Page ${n}`} aria-current={n === paged.page ? 'page' : undefined}
                    className={`inline-flex h-10 min-w-10 items-center justify-center rounded-xs px-3 text-body font-semibold tabular-nums transition-colors duration-150 ${n === paged.page ? 'bg-primary text-page' : 'bg-page text-heading shadow-card hover:bg-primary-tint'}`}>
                    {n}
                  </button>
                </li>
              ))}
            </ol>
            <Button pzId="ideas.page.next" size="inner" onClick={() => paged.setPage(paged.page + 1)} disabled={paged.page >= paged.pageCount} className="border-transparent!">
              Next<ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </div>
          <span className="text-caption font-normal text-ink-soft tabular-nums">Page {paged.page} of {paged.pageCount} · {rows.length} project{rows.length === 1 ? '' : 's'}</span>
        </nav>
      )}
    </section>
  )
}
const UNDO_MS = 10_000
const STALE_RUN_MS = 5 * 60 * 1000

const FILTERS = [
  { key: 'status', label: 'Status', options: [['all', 'Any status'], ['in-progress', 'In progress'], ['draft', 'Draft'], ['running', 'Running'], ['complete', 'Complete'], ['partial', 'Partial'], ['failed', 'Failed'], ['legacy', 'Imported']] },
  { key: 'verdict', label: 'Verdict', options: [['all', 'Any verdict'], ['BUILD', 'Build'], ['VALIDATE', 'Validate'], ['PARK', 'Park'], ['DROP', 'Drop'], ['none', 'No verdict yet']] },
  { key: 'decision', label: 'Decision', options: [['all', 'Any decision'], ['validated', 'Validated'], ['parked', 'Parked'], ['dropped', 'Dropped'], ['none', 'Not decided']] },
  { key: 'source', label: 'Source', options: [['all', 'Any source'], ['user', 'Yours'], ['scout', 'From .0']] },
]

// The four filters are used now and then, so they sit in a dialog behind one
// Filters button (user, 2026-12-09: "streamline this page"). What is set stays
// on the page as chips, each removable, so nothing is hidden.
function FiltersDialog({ open, onClose, filters, setFilter, onClear }) {
  const set = FILTERS.filter((f) => filters[f.key] !== 'all').length
  return (
    <Dialog open={open} onClose={onClose} pzId="ideas.filters.dialog" title="Filter your projects"
      description="Each filter narrows the list; together they combine. They are kept in the page address, so you can bookmark a view."
      footer={(
        <>
          {set > 0 && <Button pzId="ideas.filters.clear" variant="tertiary" onClick={onClear}>Clear filters</Button>}
          <Button pzId="ideas.filters.done" variant="primary" onClick={onClose}>Done</Button>
        </>
      )}>
      <div className="grid gap-4 pg-sm:grid-cols-2">
        {FILTERS.map((f) => (
          <SelectField key={f.key} pzId="ideas.filter" data-pz-entity-id={f.key} label={f.label} value={filters[f.key]}
            onChange={(e) => setFilter(f.key, e.target.value)}
            options={f.options.map(([value, label]) => ({ value, label }))} />
        ))}
      </div>
    </Dialog>
  )
}

function readView() {
  try { return localStorage.getItem('pz_ideas_view') === 'table' ? 'table' : 'cards' } catch { return 'cards' }
}

export default function IdeasView() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const filters = {
    query: params.get('q') ?? '',
    status: params.get('status') ?? 'all',
    verdict: params.get('verdict') ?? 'all',
    source: params.get('source') ?? 'all',
    decision: params.get('decision') ?? 'all',
    intent: params.get('intent') ?? 'all',
  }
  const setFilter = (key, value) => {
    const next = new URLSearchParams(params)
    const param = key === 'query' ? 'q' : key
    if (!value || value === 'all') next.delete(param); else next.set(param, value)
    setParams(next, { replace: true })
  }
  const filtered = filters.query || ['status', 'verdict', 'source', 'decision', 'intent'].some((k) => filters[k] !== 'all')

  const [items, setItems] = useState(null)
  const [hidden, setHidden] = useState(() => new Set())
  const [view, setView] = useState(readView)
  const [sort, setSort] = useState({ key: 'updated', dir: 'desc' })
  const [scouting, setScouting] = useState(false)
  const [later, setLater] = useState(() => new Set())
  const [ideaBusy, setIdeaBusy] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const abortRef = useRef(null)

  const refresh = useCallback(async () => {
    try {
      setItems(await loadItems())
      setLoadError(null)
    } catch (e) {
      setLoadError(e?.message ?? String(e))
    }
  }, [])

  // First load, and recovery of runs left "running" by a closed tab.
  useEffect(() => {
    let live = true
    ;(async () => {
      let all
      try { all = await loadItems() } catch (e) { if (live) setLoadError(e?.message ?? String(e)); return }
      if (!live) return
      setItems(all)
      const stuck = all.filter((it) => it.status === 'running' && Date.now() - new Date(it.updatedAt).getTime() > STALE_RUN_MS)
      if (!stuck.length) return
      await Promise.all(stuck.map((it) => saveItem({
        ...it, status: 'failed', error: 'The run was interrupted (the tab was closed). Press Retry to start it again.', updatedAt: new Date().toISOString(),
      })))
      if (live) setItems(await loadItems())
    })()
    return () => { live = false; abortRef.current?.abort() }
  }, [])

  const changeView = (v) => {
    setView(v)
    try { localStorage.setItem('pz_ideas_view', v) } catch { /* kept for this visit only */ }
  }
  const changeSort = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))

  // Every filter but the intent; the intent pills count from these.
  const beforeIntent = useMemo(() => {
    const own = (items ?? []).filter((i) => i.status !== 'proposed' && !isPractice(i) && !hidden.has(i.id)).map((i) => ideaRow(i))
    return sortRows(filterRows(own, filters), sort.key, sort.dir)
  }, [items, hidden, filters.query, filters.status, filters.verdict, filters.source, filters.decision, sort]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = filters.intent === 'all' ? beforeIntent : beforeIntent.filter((r) => intentsOf(r.item).includes(filters.intent))
  const chosen = intentByKey(filters.intent)
  const total = (items ?? []).filter((i) => i.status !== 'proposed' && !isPractice(i) && !hidden.has(i.id)).length

  function handleDelete(row) {
    setHidden((h) => new Set(h).add(row.id))
    const unhide = () => setHidden((h) => { const n = new Set(h); n.delete(row.id); return n })
    let undone = false
    const timer = setTimeout(async () => {
      if (undone) return
      try {
        await deleteItem(row.id)
        await refresh()
      } catch {
        unhide()
        showToast({ severity: 'error', title: 'Could not delete the project', body: 'The PointZero server did not answer. It is back in the list; try again once the server is running.' })
      }
    }, UNDO_MS)
    showToast({
      severity: 'info', title: 'Project deleted', body: row.title, durationMs: UNDO_MS,
      actions: [{ label: 'Undo', onClick: (id) => { undone = true; clearTimeout(timer); unhide(); dismissToast(id) } }],
    })
  }

  async function handleRetry(item) {
    if (retrying) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRetrying(true)
    const reset = { ...item, status: 'running', error: null, runLogs: ['Retrying the analysis…'], updatedAt: new Date().toISOString() }
    try {
      await saveItem(reset)
      await refresh()
      await runSprint(reset, () => { refresh() }, ctrl.signal)
    } catch { /* the runner saves its errors on the sprint */ } finally {
      setRetrying(false)
      abortRef.current = null
      refresh()
    }
  }

  // Approve, Dismiss and Later on a suggestion, as on the Review page.
  async function onIdea(fn, ok) {
    setIdeaBusy(true)
    try { await fn(); showToast(ok); await refresh() } catch (err) { showToast({ severity: 'error', title: 'Could not save it', body: err?.message ?? String(err) }) } finally { setIdeaBusy(false) }
  }
  const proposals = (items ?? []).filter((i) => i.status === 'proposed' && !later.has(i.id))

  async function scout() {
    setScouting(true)
    try {
      const res = await scoutIdeas()
      if (res.state === 'saved') {
        showToast({ severity: 'success', title: `.0 suggested ${res.saved} idea${res.saved === 1 ? '' : 's'}`, body: 'They are above your projects, under Suggested Ideas.', durationMs: 6000 })
        await refresh()
      } else if (res.state === 'insufficient-evidence') {
        showToast({ severity: 'info', title: 'Nothing to scout from yet', body: res.message ?? 'Run a few projects first; .0 works from them.',
          actions: [{ label: 'Start a project', onClick: (id) => { dismissToast(id); navigate('/') } }] })
      } else if (res.state === 'llm-failed') {
        showToast({ severity: 'warning', title: '.0 could not suggest ideas', body: `${res.message ?? 'The model did not answer'}. Check that Ollama is running and a model is installed.`,
          actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); scout() } }, { label: 'Open Settings', onClick: (id) => { dismissToast(id); navigate('/settings#settings-model') } }] })
      } else {
        showToast({ severity: 'info', title: 'No new ideas', body: res.skippedDuplicates > 0 ? `${res.skippedDuplicates} candidate${res.skippedDuplicates === 1 ? '' : 's'} repeated projects you already have.` : 'Nothing well grounded this time. Try again after more projects.' })
      }
    } catch (e) {
      showToast({ severity: 'error', title: 'Suggesting ideas failed', body: `${e?.message ?? e}. Check that the PointZero server is running.`,
        actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); scout() } }] })
    } finally { setScouting(false) }
  }

  // The page's own actions sit in its header; Cards/Table sits with the projects (user, 2026-12-08).
  const pageActions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button pzId="ideas.new-sprint" variant="primary" size="inner" icon={Plus} to="/">New project</Button>
      <Button variant="agent" pzId="ideas.scout" size="inner" icon={Telescope} onClick={scout} loading={scouting} className="border-transparent!">
        {scouting ? 'Scouting…' : 'Suggest ideas'}
      </Button>
    </div>
  )
  const viewToggle = (
    <Segmented
      pzId="ideas.view-toggle"
      size="lg"
      label="Show as"
      value={view}
      onChange={changeView}
      options={[{ value: 'cards', label: 'Cards', icon: LayoutGrid }, { value: 'table', label: 'Table', icon: Table2 }]}
    />
  )
  const showGroups = items !== null && total > 0 && rows.length > 0
  // What each project is for, as pills with counts (user, 2026-12-06).
  const intentPills = (
    <ChoiceChips pzId="ideas.intent.filter" label="Show projects for" value={filters.intent} onChange={(v) => setFilter('intent', v)}
      options={[{ key: 'all', label: 'All' }, ...INTENTS].map((x) => ({
        value: x.key,
        label: x.label,
        count: x.key === 'all' ? beforeIntent.length : beforeIntent.filter((r) => intentsOf(r.item).includes(x.key)).length,
      }))} />
  )
  const [filtersOpen, setFiltersOpen] = useState(false)
  const setCount = FILTERS.filter((f) => filters[f.key] !== 'all').length
  const clearFilters = () => {
    const next = new URLSearchParams(params)
    for (const f of FILTERS) next.delete(f.key)
    setParams(next, { replace: true })
  }
  // One row (user, 2026-12-09: "a single row design and place the search and filter to the
  // far right"): what each project is for on the left, search and Filters on the right.
  const toolbar = (
    <Card radius="md" className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
      {intentPills}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {FILTERS.filter((f) => filters[f.key] !== 'all').map((f) => (
          <PickChip key={f.key} pzId="ideas.filter.remove" entityId={f.key}
            label={`${f.label}: ${f.options.find(([v]) => v === filters[f.key])?.[1] ?? filters[f.key]}`}
            onRemove={() => setFilter(f.key, 'all')} />
        ))}
        {filtered && (
          <Button pzId="ideas.clear-filters" variant="tertiary" size="sm" icon={X} onClick={() => setParams({}, { replace: true })}>Clear</Button>
        )}
        <div className="w-full pg-sm:w-72">
          <TextField pzId="ideas.search" aria-label="Search by title" type="search" icon={Search} className="h-9! rounded-xs! hover:border-primary-soft!" value={filters.query} onChange={(e) => setFilter('query', e.target.value)} placeholder="Search by title" />
        </div>
        <Button pzId="ideas.filters" variant="secondary" size="inner" icon={SlidersHorizontal} className="h-9! text-caption!" onClick={() => setFiltersOpen(true)}
          aria-label={setCount ? `Filters, ${setCount} set` : 'Filters'}>
          Filters{setCount > 0 && <span className="font-data font-normal tabular-nums" aria-hidden="true">{setCount}</span>}
        </Button>
      </div>
      <FiltersDialog open={filtersOpen} onClose={() => setFiltersOpen(false)} filters={filters} setFilter={setFilter} onClear={clearFilters} />
    </Card>
  )

  return (
    <TechFrame wide grid>
      {/* The graph-paper grid behind the page, as on Review (user, 2026-12-04). */}
      <div className="flex w-full flex-col gap-8 px-10 py-8">
        {/* The page's heading and its own actions (user, 2026-12-08: "improve the page layout"). */}
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-h1 text-heading">Projects</h1>
            <p className="text-body text-ink">Every project, what it is for, and where it stands.</p>
          </div>
          {pageActions}
        </div>

        {loadError && (
          <div role="alert" className="rounded-md border border-drop-accent bg-drop-tint px-4 py-3 text-body text-ink">
            Could not load your projects: {loadError}. Check that the PointZero server is running, then
            <Button pzId="ideas.reload" variant="tertiary" size="sm" onClick={refresh} className="ml-1">try again</Button>
          </div>
        )}

        {scouting && <Generating label=".0 is suggesting ideas from your projects…" />}

        {/* Suggested Ideas, above the projects (user, 2026-12-07). */}
        <Suggested proposals={proposals} busy={ideaBusy} heading="Suggested Ideas"
          onApprove={(it, edits) => onIdea(() => saveItem({ ...it, ...edits, status: 'draft', updatedAt: new Date().toISOString() }), { severity: 'success', title: 'Added to your projects', body: edits?.title ?? it.title, durationMs: 4000 })}
          onReject={(it) => onIdea(() => deleteItem(it.id), { severity: 'info', title: 'Suggestion dismissed', body: it.title, durationMs: 3000 })}
          onDefer={(it) => setLater((d) => new Set(d).add(it.id))} />

        {/* With nothing to list, the toolbar stays so a filter can be changed. */}
        {!showGroups && total > 0 && toolbar}

        {items === null && !loadError ? (
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]" role="status" aria-label="Loading projects">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-56" />)}
          </div>
        ) : total === 0 && !loadError ? (
          <EmptyState icon={Lightbulb} title="No projects yet" action={<Button pzId="ideas.empty.start" variant="primary" icon={Plus} to="/">Start a project</Button>}>
            Describe a problem and PointZero analyses it, scores it and tells you whether to build, validate, park or drop it.
          </EmptyState>
        ) : rows.length === 0 && filtered ? (
          <EmptyState icon={SearchX} title="No projects match" action={<Button pzId="ideas.clear-filters" onClick={() => setParams({}, { replace: true })}>Clear search and filters</Button>}>
            {total} project{total === 1 ? ' is' : 's are'} hidden by the search or filters.
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-8">
            <ProjectGroup
              group={chosen ? { key: chosen.key, client: false, title: chosen.label, description: `What you walk away with: ${chosen.outcome.charAt(0).toLowerCase()}${chosen.outcome.slice(1)}` } : { key: 'all', client: false, title: 'Your projects', description: '' }}
              rows={rows} view={view} sort={sort} onSort={changeSort} onDelete={handleDelete} onRetry={handleRetry} retryBusy={retrying} actions={viewToggle} toolbar={toolbar} />
          </div>
        )}
      </div>
    </TechFrame>
  )
}
