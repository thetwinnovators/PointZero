// src/pointzero/views/ideas/IdeaTable.jsx — every sprint as a sortable table.
// Replaces the old Compare tab: the same pillar columns, plus status, verdict
// and both coverages, for every sprint rather than scored ones only. Client
// projects get their own table (no score): what is known and the hypotheses.
// White, on the page's teal-grey canvas (user, 2026-12-02).

import { isPractice } from '../../core/practice.js'
import { intentsOf, intentsLabel } from '../../core/intents.js'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { StatusChip, VerdictBadge } from '../../design/components/Badge.jsx'
import { provisional } from '../../core/assumptions.js'
import { Meter, UnitMeter } from '../../design/components/Misc.jsx'
import { factUnits } from '../../core/clientDiscovery.js'
import { PILLAR_NAMES } from '../../core/coverage.js'
import { timeAgo } from '../../core/shared.js'

const ABBR = { Desirability: 'Des', Feasibility: 'Fea', Viability: 'Via', Defensibility: 'Def', Responsibility: 'Res' }

function SortHeader({ k, sort, onSort, children, align = 'left', title }) {
  const active = sort.key === k
  const Arrow = sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`px-3 py-2 ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button
        type="button"
        data-pz-id="ideas.table.sort"
        data-pz-entity-id={k}
        onClick={() => onSort(k)}
        title={title}
        className="inline-flex items-center gap-1 text-caption text-page hover:text-primary-soft"
      >
        {children}
        {active && <Arrow size={12} strokeWidth={1.5} aria-hidden="true" />}
      </button>
    </th>
  )
}

/** Client projects have no score or pillars: what is known and the hypotheses instead (CD-3). */
function ClientTable({ rows, sort, onSort, onDelete }) {
  return (
    <div className="overflow-x-auto rounded-md border border-line bg-page">
      <table className="w-full border-collapse text-body">
        <thead className="border-b border-ink bg-ink">
          <tr>
            <SortHeader k="title" sort={sort} onSort={onSort}>Project</SortHeader>
            <th scope="col" className="px-3 py-2 text-left text-caption text-page">Status</th>
            <th scope="col" className="px-3 py-2 text-left text-caption text-page">What you know</th>
            <th scope="col" className="px-3 py-2 text-left text-caption text-page">Hypotheses</th>
            <SortHeader k="updated" sort={sort} onSort={onSort}>Updated</SortHeader>
            <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-line last:border-b-0 hover:bg-primary-tint" data-pz-entity="sprint" data-pz-entity-id={r.id}>
              <td className="max-w-[420px] px-3 py-2">
                <Link to={`/sprints/${r.id}`} data-pz-id="ideas.table.open" data-pz-entity-id={r.id} className="line-clamp-1 font-medium text-ink hover:text-primary hover:underline underline-offset-2">{r.title}</Link>
              </td>
              <td className="px-3 py-2"><StatusChip status={r.status} /></td>
              <td className="w-56 px-3 py-2">
                <span className="flex items-center gap-2">
                  <UnitMeter units={factUnits(r.item)} pct={r.known ?? 0} label="How much of the intake is known" valueText={`${r.known ?? 0}% known`} />
                  <span className="text-caption font-normal tabular-nums text-ink-soft">{r.known ?? 0}%</span>
                </span>
              </td>
              <td className="px-3 py-2 text-caption font-normal tabular-nums">
                {r.readiness ? `${r.readiness.total}, ${r.readiness.high} high priority${r.readiness.pending ? `, ${r.readiness.pending} to review` : ''}` : '—'}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-caption font-normal">{r.updatedAt ? timeAgo(r.updatedAt) : '—'}</td>
              <td className="px-3 py-2 text-right">
                <Button pzId="ideas.table.delete" data-pz-entity-id={r.id} variant="tertiary" size="icon" icon={Trash2} onClick={() => onDelete(r)} aria-label={`Delete ${r.title}`} title="Delete" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function IdeaTable({ rows, sort, onSort, onDelete, client = false }) {
  if (client) return <ClientTable rows={rows} sort={sort} onSort={onSort} onDelete={onDelete} />
  return (
    <div className="overflow-x-auto rounded-md border border-line bg-page">
      <table className="w-full border-collapse text-body">
        <thead className="border-b border-ink bg-ink">
          <tr>
            <SortHeader k="title" sort={sort} onSort={onSort}>Project</SortHeader>
            <th scope="col" className="px-3 py-2 text-left text-caption text-page">Status</th>
            <th scope="col" className="px-3 py-2 text-left text-caption text-page">Verdict</th>
            <SortHeader k="score" sort={sort} onSort={onSort} align="right">Score</SortHeader>
            <th scope="col" className="px-3 py-2 text-left text-caption text-page">Pillars</th>
            <th scope="col" className="px-3 py-2 text-left text-caption text-page">Evidence</th>
            {PILLAR_NAMES.map((p) => (
              <SortHeader key={p} k={p} sort={sort} onSort={onSort} align="right" title={p}>{ABBR[p]}</SortHeader>
            ))}
            <SortHeader k="updated" sort={sort} onSort={onSort}>Updated</SortHeader>
            <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const pc = r.coverage?.pillars
            const ev = r.coverage?.evidence
            return (
              <tr key={r.id} className="border-b border-line last:border-b-0 hover:bg-primary-tint" data-pz-entity="sprint" data-pz-entity-id={r.id}>
                <td className="max-w-[320px] px-3 py-2">
                  <Link to={`/sprints/${r.id}`} data-pz-id="ideas.table.open" data-pz-entity-id={r.id} className="line-clamp-1 font-medium text-ink hover:text-primary hover:underline underline-offset-2">
                    {r.title}
                  </Link>
                  {isPractice(r.item) && <span className="text-caption font-normal text-ink-soft">Practice project</span>}
                  <span className="block text-caption font-normal text-ink-soft">{intentsLabel(intentsOf(r.item))}{r.client ? ` · ${r.known}% known` : ''}</span>
                </td>
                <td className="px-3 py-2"><StatusChip status={r.status} /></td>
                <td className="px-3 py-2">{r.verdict ? <VerdictBadge verdict={r.verdict.verdict} title={r.verdict.rationale} provisional={provisional(r.item)?.reason} /> : <span className="text-caption font-normal">—</span>}</td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">{r.score ?? '—'}</td>
                <td className="px-3 py-2 text-caption font-normal tabular-nums">{pc ? `${pc.scored}/${pc.total}` : '—'}</td>
                <td className="px-3 py-2">{ev ? <Meter done={ev.backed} total={ev.total} what="Pillar" label="Evidence coverage" valueText={`${ev.backed}/${ev.total}`} /> : <span className="text-caption font-normal">—</span>}</td>
                {PILLAR_NAMES.map((p) => (
                  <td key={p} className="px-3 py-2 text-right tabular-nums">{r.pillarScores[p] ?? '—'}</td>
                ))}
                <td className="whitespace-nowrap px-3 py-2 text-caption font-normal">{r.updatedAt ? timeAgo(r.updatedAt) : '—'}</td>
                <td className="px-3 py-2 text-right">
                  <Button pzId="ideas.table.delete" data-pz-entity-id={r.id} variant="tertiary" size="icon" icon={Trash2} onClick={() => onDelete(r)} aria-label={`Delete ${r.title}`} title="Delete" />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
