// src/pointzero/views/compare/CompareView.jsx — compare sprints (PRD CP-11).
//
// Two or three sprints side by side: score and verdict (computed by code, and
// labelled provisional where it rests on unreviewed input), each pillar's
// score, how much is backed by evidence that is not the model's own,
// freshness, your decision, and how much of each sprint the AI wrote. The
// sprints are chosen in the address (?ids=a,b,c), so a comparison can be
// bookmarked.

import { Skeleton } from '../../design/components/Misc.jsx'
import { TechFrame, DataChip } from '../../design/components/Frame.jsx'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Columns3, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { VerdictBadge } from '../../design/components/Badge.jsx'
import { loadItems } from '../../core/storage.js'
import { computeCompositeScore } from '../../core/shared.js'
import { itemVerdict } from '../../core/sprintFlow.js'
import { coverageSummary } from '../../core/coverage.js'
import { overallFreshness } from '../../core/decision.js'
import { provisional } from '../../core/assumptions.js'
import { PILLAR_NAMES } from '../../core/pillars.js'
import { pillarKey } from '../../core/whatif.js'
import { ORIGIN_FIELDS, originOf, isAI } from '../../core/provenance.js'
import { projectName } from '../../core/projectName.js'

const MAX = 3
const DISPOSITION = { validated: 'Validated', parked: 'Parked', dropped: 'Dropped' }

/** "6 by the AI, 4 yours", with parts whose origin was never recorded said as such, not counted as yours. */
function originMix(list) {
  const ai = list.filter(isAI).length
  const you = list.filter((o) => o.by === 'you').length
  const unknown = list.length - ai - you
  return [ai && `${ai} by the AI`, you && `${you} yours`, unknown && `${unknown} not recorded`].filter(Boolean).join(', ')
}

function facts(it, now) {
  const pillars = it.stage5?.pillars ?? null
  const cov = coverageSummary(it, { now })
  const fresh = overallFreshness(it, now)
  const filled = ORIGIN_FIELDS.map((k) => originOf(it, k)).filter(Boolean)
  return {
    score: pillars ? computeCompositeScore(pillars) : null,
    verdict: itemVerdict(it, now),
    provisional: provisional(it),
    pillars: Object.fromEntries(PILLAR_NAMES.map((n) => [n, pillars ? pillars[pillarKey(it, n)]?.score ?? null : null])),
    backed: cov ? `${cov.evidence.backed} of ${cov.evidence.total}` : '—',
    fresh: fresh.fresh + fresh.aging + fresh.stale + fresh.undated ? `${fresh.fresh} fresh, ${fresh.stale} stale` : 'no web sources',
    decision: DISPOSITION[it.disposition?.value] ?? '—',
    ai: filled.length ? originMix(filled) : '—',
  }
}

export default function CompareView() {
  const [params, setParams] = useSearchParams()
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { loadItems().then(setItems).catch((e) => setError(String(e?.message ?? e))) }, [])
  const ids = (params.get('ids') ?? '').split(',').filter(Boolean).slice(0, MAX)
  const setIds = (next) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('ids', next.join(',')); return n })
  const now = useMemo(() => new Date(), [])
  const chosen = ids.map((id) => items?.find((x) => x.id === id)).filter(Boolean)
  const others = (items ?? []).filter((x) => !ids.includes(x.id) && x.status !== 'proposed')
  const cols = chosen.map((it) => ({ it, f: facts(it, now) }))
  const best = (get) => { const vals = cols.map((c) => get(c.f)).filter((v) => v != null); return vals.length > 1 ? Math.max(...vals) : null }
  const topScore = best((f) => f.score)

  const row = (label, render, key) => (
    <tr key={key ?? label} className="border-b border-line">
      <th scope="row" className="px-3 py-2 text-left text-caption text-ink-soft">{label}</th>
      {cols.map(({ it, f }) => <td key={it.id} className="px-3 py-2 text-body text-ink">{render(f, it)}</td>)}
    </tr>
  )

  return (
    <TechFrame>
    <div className="mx-auto flex max-w-[1080px] flex-col gap-5 px-6 py-10">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-h1 text-heading"><Columns3 size={24} strokeWidth={1.5} aria-hidden="true" />Compare projects</h1>
        <p className="text-body text-ink">Up to three projects side by side. Scores and verdicts are computed by PointZero, the same way as everywhere else.</p>
      </div>
      {error && <p className="text-body text-ink" role="alert">{error}</p>}
      {!items && !error && (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading projects">
          <Skeleton className="h-9 w-80" />
          <Skeleton className="h-64 w-full rounded-md" />
        </div>
      )}
      {items && chosen.length < MAX && (
        <label className="flex flex-wrap items-center gap-2 text-body text-ink">
          Add a project
          <select data-pz-id="compare.add" value="" onChange={(e) => e.target.value && setIds([...ids, e.target.value])}
            className="h-9 min-w-[16rem] rounded-none border border-line-field bg-page px-2 text-body text-ink">
            <option value="">Choose…</option>
            {others.map((x) => <option key={x.id} value={x.id}>{projectName(x)}</option>)}
          </select>
        </label>
      )}
      {items && chosen.length < 2 && <p className="text-body text-ink">Choose at least two projects to compare.</p>}
      {cols.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-line bg-page shadow-card">
          <table className="w-full min-w-[560px] border-collapse">
            <thead>
              <tr className="border-b border-line bg-subtle">
                <th scope="col" className="w-44 px-3 py-2 text-left text-caption text-ink-soft"><span className="sr-only">Measure</span></th>
                {cols.map(({ it }) => (
                  <th key={it.id} scope="col" className="px-3 py-2 text-left align-top">
                    <span className="flex items-start gap-1">
                      <Link to={`/sprints/${it.id}?phase=decide`} data-pz-id="compare.open" data-pz-entity-id={it.id} className="flex-1 text-body font-medium text-ink hover:text-primary hover:underline">{projectName(it)}</Link>
                      <Button pzId="compare.remove" data-pz-entity-id={it.id} variant="tertiary" size="icon" icon={X} aria-label={`Remove ${it.title} from the comparison`} onClick={() => setIds(ids.filter((x) => x !== it.id))} />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {row('Score', (f) => (f.score == null ? '—' : <span className="inline-flex items-center gap-1"><DataChip>{f.score}</DataChip>{f.score === topScore && <span className="text-caption font-normal">(highest)</span>}</span>))}
              {row('Verdict', (f) => (f.verdict ? <span className="flex flex-wrap items-center gap-1"><VerdictBadge verdict={f.verdict.verdict} title={f.verdict.rationale} provisional={f.provisional?.reason} /></span> : '—'))}
              {PILLAR_NAMES.map((n) => row(n, (f) => <span className="tabular-nums">{f.pillars[n] == null ? '—' : `${f.pillars[n]}/10`}</span>, n))}
              {row('Backed by evidence', (f) => f.backed)}
              {row('Web sources', (f) => f.fresh)}
              {row('Your decision', (f) => f.decision)}
              {row('Who wrote it', (f) => f.ai)}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </TechFrame>
  )
}
