// src/pointzero/views/sprint/ResearchPanel.jsx — web research for this sprint
// (research update §3.7, research run view): off until the person turns it
// on, with the required privacy notice; proposed queries the person can edit;
// progress, engines, failures and time range; Cancel; retry a failed query.
// Results arrive as drafts on the pillars and count only once confirmed.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Globe, Search, Square, RotateCcw, CheckCircle2, AlertTriangle, Loader2, Circle, ShieldAlert, Plus, Trash2, PlugZap, Settings as SettingsIcon, FilePlus2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Checkbox } from '../../design/components/Field.jsx'
import { Section } from './parts.jsx'
import { PILLAR_NAMES } from '../../core/coverage.js'
import { researchDownEffect } from '../../core/decision.js'
import { planResearch, startResearch, getResearchRun, cancelResearch, researchHealth, testResearch } from '../../core/api.js'
import { focusQuietly } from '../../ui/arrival.js'
import { showToast } from '../../ui/toastStore.js'

const PRIVACY_NOTICE = 'Web research sends your search queries to the search engines your SearXNG instance uses. Your project content is not sent unless it appears in a query.'

const RUN_STATE = {
  pending: { icon: Circle, word: 'Waiting' }, searching: { icon: Loader2, word: 'Searching', spin: true },
  summarising: { icon: Loader2, word: 'Summarising', spin: true }, done: { icon: CheckCircle2, word: 'Done' },
  failed: { icon: AlertTriangle, word: 'Failed' }, skipped: { icon: Circle, word: 'Skipped' },
  running: { icon: Loader2, word: 'Running', spin: true }, complete: { icon: CheckCircle2, word: 'Finished' },
  partial: { icon: AlertTriangle, word: 'Finished with problems' }, cancelled: { icon: Square, word: 'Cancelled' },
}

function StateLabel({ state }) {
  const m = RUN_STATE[state] ?? RUN_STATE.pending
  const Icon = m.icon
  return (
    <span className="inline-flex items-center gap-1 text-caption font-normal text-ink-soft">
      <Icon size={14} strokeWidth={1.5} className={`${m.spin ? 'animate-spin text-primary' : ''} ${state === 'failed' ? 'text-drop-accent' : ''}`} aria-hidden="true" />{m.word}
    </span>
  )
}

function RunView({ run, onRetryQuery, busy }) {
  if (!run) return null
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line p-3 bg-page" aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <StateLabel state={run.status} />
        <span className="text-caption font-normal text-ink-soft">Started {new Date(run.startedAt).toLocaleString()}</span>
        <span className="text-caption font-normal text-ink-soft">Time range: {run.timeRange === 'any' ? 'any date' : `last ${run.timeRange}`}</span>
      </div>
      {run.message && <p role="alert" className="rounded-md border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">{run.message}</p>}
      {run.warnings?.map((w, i) => <p key={i} className="flex items-start gap-1.5 text-caption font-normal text-ink-soft"><AlertTriangle size={14} strokeWidth={1.5} className="mt-px text-park-accent" aria-hidden="true" />{w}</p>)}
      {run.health && !run.health.ok && run.health.message && <p className="text-caption font-normal text-ink-soft">Search service: {run.health.message}</p>}
      <table className="w-full text-caption">
        <caption className="sr-only">Pillars in this run</caption>
        <thead><tr className="border-b border-line text-left"><th className="py-1 font-medium">Pillar</th><th className="font-medium">Status</th><th className="font-medium">Sources</th><th className="font-medium">Claims kept</th><th className="font-medium">Dates read from pages</th></tr></thead>
        <tbody>
          {run.pillars?.map((p) => (
            <tr key={p.pillar} className="border-b border-line last:border-0">
              <td className="py-1">{p.pillar}</td>
              <td><StateLabel state={p.status} />{p.error && <span className="block font-normal">{p.error}</span>}</td>
              <td className="tabular-nums">{p.sources}{p.droppedForSpace ? ` (+${p.droppedForSpace} left out for space)` : ''}</td>
              <td className="tabular-nums">{p.claims}{p.unsourced?.length ? ` (${p.unsourced.length} dropped: no valid source)` : ''}</td>
              <td className="tabular-nums">{p.datesFromPages}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {run.queries?.length > 0 && (
        <details open={run.status === 'running'}>
          <summary data-pz-id="decide.research.queries-log" className="cursor-pointer text-caption text-primary">Queries ({run.queries.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {run.queries.map((q, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 rounded-sm bg-subtle px-2 py-1 text-caption font-normal text-ink-soft">
                <StateLabel state={q.status} />
                <span className="font-medium">{q.pillar}</span>
                <span>“{q.query}”</span>
                <span>{q.resultCount} results</span>
                {q.engines?.length > 0 && <span>via {q.engines.join(', ')}</span>}
                {q.failedEngines?.length > 0 && <span>failed: {q.failedEngines.map((f) => f.engine ?? f.name ?? String(f)).join(', ')}</span>}
                {q.timeRangeIgnored && <span>time range ignored by the engines</span>}
                {q.cachedAt && <span>from cache</span>}
                {q.error && <span>{q.error}</span>}
                {q.status === 'failed' && run.status !== 'running' && (
                  <Button pzId="decide.research.retry-query" data-pz-entity-id={`${q.pillar}:${i}`} variant="tertiary" size="sm" icon={RotateCcw} disabled={busy} onClick={() => onRetryQuery(q)}>Retry</Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/**
 * Usability test, 2026-12-03 (F8): the search service reached no engines and
 * nothing said so where the research would appear. What failed, what it means
 * for the verdict, and what to do: test again, change the service, or add your
 * own evidence (the project stays usable without web research).
 */
function ResearchDown({ item, problem, testing, onTest }) {
  const toEvidence = () => {
    const el = document.getElementById('decide-pillars')
    el?.scrollIntoView?.({ block: 'start' })
    focusQuietly(el?.querySelector('h2') ?? el)
  }
  return (
    <div data-pz-id="decide.research.down" role="status" className="flex flex-col gap-3 rounded-md border border-drop-accent bg-drop-tint px-4 py-3">
      <p className="flex items-start gap-2 text-body font-medium text-ink">
        <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />
        Web research is not working right now
      </p>
      <dl className="flex flex-col gap-2 text-body text-ink">
        <div><dt className="text-caption text-ink-soft">What failed</dt><dd>{problem}</dd></div>
        <div><dt className="text-caption text-ink-soft">What it means for the verdict</dt><dd>{researchDownEffect(item)}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button pzId="decide.research.test" variant="secondary" size="sm" icon={PlugZap} loading={testing} onClick={onTest}>Test the connection</Button>
        <Button pzId="decide.research.add-evidence" variant="secondary" size="sm" icon={FilePlus2} onClick={toEvidence}>Add your own evidence</Button>
        <Button pzId="decide.research.settings" variant="tertiary" size="sm" icon={SettingsIcon} to="/settings">Change the search service in Settings</Button>
      </div>
    </div>
  )
}

export default function ResearchPanel({ s, suggestPillars = [] }) {
  const { item } = s
  const enabled = !!item.researchSettings?.enabled
  const [pillars, setPillars] = useState(() => new Set(suggestPillars.length ? suggestPillars : PILLAR_NAMES))
  const [queries, setQueries] = useState(null)
  const [planning, setPlanning] = useState(false)
  const [runId, setRunId] = useState(null)
  const [health, setHealth] = useState(null)
  const [testing, setTesting] = useState(false)
  const poll = useRef(null)
  const runs = Array.isArray(item.researchRuns) ? item.researchRuns : []
  const run = (runId && runs.find((r) => r.id === runId)) || runs.at(-1) || null
  const active = run?.status === 'running'

  useEffect(() => {
    if (!enabled) return
    researchHealth().then((r) => setHealth(r.health ?? null)).catch(() => setHealth({ ok: false, message: 'The PointZero server did not answer.' }))
  }, [enabled])

  async function test() {
    setTesting(true)
    try {
      const r = await testResearch()
      setHealth(r.health ?? null)
      showToast(r.health?.ok
        ? { severity: 'success', title: 'Web research is working', body: r.health.message ?? 'The search service answered with results.', durationMs: 6000 }
        : { severity: 'warning', title: 'Web research is still not working', body: r.health?.message ?? 'The search service did not answer.', durationMs: 8000 })
    } catch {
      setHealth({ ok: false, message: 'The PointZero server did not answer.' })
    } finally { setTesting(false) }
  }
  // A failed health check, or a finished run that found nothing because the service failed.
  const lastFailed = run && !active && ['failed', 'partial'].includes(run.status) && run.health && !run.health.ok
  const problem = health && !health.ok ? (health.message ?? 'The search service did not answer.') : !health && lastFailed ? (run.health.message ?? run.message) : null

  const watch = useCallback((id) => {
    clearInterval(poll.current)
    poll.current = setInterval(async () => {
      try {
        const r = await getResearchRun(item.id, id)
        if (r.status !== 'running') {
          clearInterval(poll.current)
          await s.refresh()
          showToast({ severity: r.status === 'complete' ? 'success' : 'warning', title: 'Web research finished', body: 'New sources are drafts on the pillars. Review and confirm them below.', durationMs: 8000 })
        } else {
          await s.refresh()
        }
      } catch { clearInterval(poll.current) }
    }, 2000)
  }, [item.id, s])

  useEffect(() => () => clearInterval(poll.current), [])
  useEffect(() => { if (active && !poll.current && run) watch(run.id) }, [active, run, watch])

  async function turnOn(on) {
    await s.save({ ...s.latest.current, researchSettings: { ...(item.researchSettings ?? {}), enabled: on, timeRange: item.researchSettings?.timeRange ?? 'year' }, updatedAt: new Date().toISOString() })
  }

  async function plan() {
    setPlanning(true)
    try {
      const r = await planResearch(item.id, [...pillars])
      setQueries(r.queries ?? {})
    } catch (e) {
      showToast({ severity: 'error', title: 'Could not propose queries', body: `${e?.message ?? e}` })
    } finally { setPlanning(false) }
  }

  async function start(body) {
    try {
      const { runId: id } = await startResearch(item.id, body)
      setRunId(id)
      await s.refresh()
      watch(id)
    } catch (e) {
      showToast({ severity: 'error', title: 'Web research did not start', body: `${e?.message ?? e}` })
    }
  }

  const editQuery = (p, i, value) => setQueries((q) => ({ ...q, [p]: q[p].map((x, j) => (j === i ? { ...x, query: value } : x)) }))
  const dropQuery = (p, i) => setQueries((q) => ({ ...q, [p]: q[p].filter((_, j) => j !== i) }))
  const addQuery = (p) => setQueries((q) => ({ ...q, [p]: [...(q[p] ?? []), { query: '', category: 'general' }].slice(0, 4) }))

  return (
    <Section id="decide-research" title="Web research" icon={Globe}>
      <p className="flex items-start gap-2 rounded-md border border-line bg-subtle px-3 py-2 text-caption font-normal text-ink-soft">
        <ShieldAlert size={16} strokeWidth={1.5} className="mt-px flex-shrink-0 text-primary" aria-hidden="true" />
        <span><span className="font-medium">Privacy: </span>{PRIVACY_NOTICE}</span>
      </p>
      <Checkbox
        pzId="decide.research.enable"
        label="Use web research for this project"
        description="Off by default. Sources found are drafts until you confirm each one."
        checked={enabled}
        onChange={(e) => turnOn(e.target.checked)}
        disabled={active}
      />
      {enabled && (
        <>
          {problem ? <ResearchDown item={item} problem={problem} testing={testing} onTest={test} /> : health?.ok && (
            <p className="flex items-center gap-1.5 text-caption font-normal text-ink-soft">
              <CheckCircle2 size={14} strokeWidth={1.5} className="text-build" aria-hidden="true" />
              Search service: working{health.message ? `. ${health.message}` : ''}
            </p>
          )}
          <fieldset className="flex flex-col gap-2" disabled={active}>
            <legend className="text-caption text-ink-soft">Pillars to research</legend>
            <div className="flex flex-wrap gap-3">
              {PILLAR_NAMES.map((p) => (
                <label key={p} className="flex items-center gap-1.5 text-body text-ink">
                  <input
                    type="checkbox" data-pz-id="decide.research.pillar" data-pz-entity-id={p}
                    checked={pillars.has(p)} className="h-4 w-4 accent-primary"
                    onChange={(e) => setPillars((cur) => { const n = new Set(cur); if (e.target.checked) n.add(p); else n.delete(p); return n })}
                  />{p}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button pzId="decide.research.plan" variant="secondary" size="sm" icon={Search} onClick={plan} loading={planning} disabled={!pillars.size || active}>
              {queries ? 'Propose queries again' : 'Propose queries'}
            </Button>
            {active && run && <Button pzId="decide.research.cancel" variant="destructive" size="sm" icon={Square} onClick={() => cancelResearch(item.id, run.id).catch(() => {})}>Cancel research</Button>}
          </div>

          {queries && !active && (
            <div className="flex flex-col gap-3 rounded-md border border-line p-3 bg-page">
              <p className="text-caption font-normal text-ink-soft">These are the exact queries that will be sent. Edit or remove any before running.</p>
              {Object.entries(queries).filter(([p]) => pillars.has(p)).map(([p, list]) => (
                <div key={p} className="flex flex-col gap-1.5">
                  <h3 className="text-caption text-ink-soft">{p}</h3>
                  {list.map((q, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <label className="sr-only" htmlFor={`q-${p}-${i}`}>{p} query {i + 1}</label>
                      <input id={`q-${p}-${i}`} data-pz-id="decide.research.query" data-pz-entity-id={`${p}:${i}`} value={q.query} onChange={(e) => editQuery(p, i, e.target.value)} maxLength={200} className="h-9 flex-1 rounded-none border border-line-field bg-page px-3 text-body text-ink" />
                      <Button pzId="decide.research.remove-query" data-pz-entity-id={`${p}:${i}`} variant="tertiary" size="icon" icon={Trash2} aria-label={`Remove ${p} query ${i + 1}`} onClick={() => dropQuery(p, i)} />
                    </div>
                  ))}
                  {list.length < 4 && <Button pzId="decide.research.add-query" data-pz-entity-id={p} variant="tertiary" size="sm" icon={Plus} onClick={() => addQuery(p)} className="self-start">Add a query</Button>}
                </div>
              ))}
              <Button
                pzId="decide.research.run" variant="secondary" icon={Globe} className="self-start"
                onClick={() => start({ pillars: [...pillars], queries: Object.fromEntries(Object.entries(queries).filter(([p]) => pillars.has(p)).map(([p, l]) => [p, l.filter((q) => q.query.trim())])) })}
              >Search the web</Button>
            </div>
          )}

          <RunView run={run} busy={active} onRetryQuery={(q) => start({ pillars: [q.pillar], queries: { [q.pillar]: [{ query: q.query, category: q.category ?? 'general' }] } })} />
        </>
      )}
    </Section>
  )
}
