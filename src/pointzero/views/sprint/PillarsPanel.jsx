// src/pointzero/views/sprint/PillarsPanel.jsx — Pillars and evidence on Decide
// (user, 2026-12-08: "remove all repeating data"). Each pillar score appears
// once: its shape on the radar against a benchmark, and its row with the score,
// how far it is from the benchmark, and its evidence. "Try other scores"
// replaces the old What if section: drag a point on the radar or pick a number
// in a row; the gauge shows the result. Nothing is saved and evidence is not
// simulated. Nothing here computes a score: core/whatif.js and decision.js do.

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ArrowUp, ArrowDown, FlaskConical, Gauge, RotateCcw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { Segmented, EmptyState } from '../../design/components/Misc.jsx'
import EvidencePanel from './EvidencePanel.jsx'
import { pillarBenchmark, AVERAGE_MIN } from '../../core/decision.js'
import { loadItems } from '../../core/storage.js'
import { LIFT_RULES } from '../../core/evidenceLift.js'

const BENCH = {
  build: { label: 'The Build line', line: 'the Build line' },
  average: { label: 'Your other projects', line: 'your average' },
}

function freshnessLine(f) {
  const parts = [f.fresh && `${f.fresh} fresh`, f.aging && `${f.aging} aging`, f.stale && `${f.stale} stale`, f.undated && `${f.undated} undated`].filter(Boolean)
  return parts.length ? parts.join(', ') : 'no dated web sources'
}

// Radar geometry: five axes, 0 at the centre, 10 at the rim.
// Larger since 2026-12-09 (user: "make the graph larger"): a bigger radius in a wider column.
const R = { cx: 180, cy: 170, r: 130 }
const VB = { x: -70, y: 0, w: 500, h: 320 }
const pct = (x, y) => ({ left: `${((x - VB.x) / VB.w) * 100}%`, top: `${((y - VB.y) / VB.h) * 100}%` })
const angle = (i, n) => -Math.PI / 2 + (i * 2 * Math.PI) / n
const point = (i, n, v, r = R.r) => [R.cx + Math.cos(angle(i, n)) * (r * v) / 10, R.cy + Math.sin(angle(i, n)) * (r * v) / 10]
const shape = (vals) => vals.map((v, i) => point(i, vals.length, v ?? 0).join(',')).join(' ')
const clamp = (n) => Math.max(0, Math.min(10, Math.round(n)))

function Radar({ rows, bench, tries, setTry }) {
  const svg = useRef(null)
  const [drag, setDrag] = useState(null)
  const n = rows.length
  const real = rows.map((r) => r.score ?? 0)
  const tried = rows.map((r) => tries?.[r.key] ?? r.score ?? 0)
  // The score along a pillar's axis under the pointer, snapped to whole numbers.
  const valueAt = (i, e) => {
    const m = svg.current?.getScreenCTM?.()
    if (!m) return null
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    const a = angle(i, n)
    return clamp((((q.x - R.cx) * Math.cos(a) + (q.y - R.cy) * Math.sin(a)) / R.r) * 10)
  }
  const move = (e) => {
    if (drag == null) return
    const v = valueAt(drag, e)
    if (v != null && v !== tried[drag]) setTry(rows[drag].key, v)
  }
  const key = (i) => (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, Home: -10, End: 10 }[e.key]
    if (d == null) return
    e.preventDefault()
    setTry(rows[i].key, clamp(tried[i] + d))
  }
  return (
    <div className="relative">
    <svg ref={svg} viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} className="w-full touch-none select-none" role="group"
      aria-label={`Pillar scores${bench ? ` against ${BENCH[bench.kind].line}` : ''}${tries ? ', with your try' : ''}`}
      onPointerMove={move} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}>
      {[2.5, 5, 7.5, 10].map((v) => <polygon key={v} points={shape(rows.map(() => v))} fill="none" className="stroke-line" />)}
      {rows.map((r, i) => {
        const [x, y] = point(i, n, 10)
        return <line key={r.key} x1={R.cx} y1={R.cy} x2={x} y2={y} className="stroke-line" />
      })}
      {bench && <polygon points={shape(rows.map((r) => bench.scores[r.name] ?? 0))} fill="none" strokeWidth="2" strokeDasharray="6 4" className="stroke-ink-soft" />}
      <polygon points={shape(real)} strokeWidth="2" className="fill-primary-soft/60 stroke-primary" />
      {real.map((v, i) => { const [x, y] = point(i, n, v); return <circle key={i} cx={x} cy={y} r="4" strokeWidth="2" className="fill-primary stroke-page" /> })}
      {tries && (
        <>
          <polygon points={shape(tried)} fill="none" strokeWidth="2" strokeDasharray="4 3" className="stroke-copilot" />
          {tried.map((v, i) => {
            const [x, y] = point(i, n, v)
            return (
              <circle key={i} cx={x} cy={y} r="10" strokeWidth="2" tabIndex={0} role="slider"
                aria-label={`${rows[i].name}: try a score`} aria-valuemin={0} aria-valuemax={10} aria-valuenow={v}
                aria-valuetext={`${v} out of 10${v !== rows[i].score ? `, now ${rows[i].score}` : ''}`}
                data-pz-id="decide.whatif.handle" data-pz-entity-id={rows[i].key}
                className="cursor-grab fill-copilot stroke-page outline-none focus-visible:stroke-heading active:cursor-grabbing"
                onPointerDown={(e) => { e.preventDefault(); svg.current?.setPointerCapture?.(e.pointerId); setDrag(i) }}
                onKeyDown={key(i)} />
            )
          })}
        </>
      )}
    </svg>
    {rows.map((r, i) => {
      const [lx, ly] = point(i, n, 10, R.r + 12)
      const tx = Math.abs(lx - R.cx) < 4 ? '-50%' : lx > R.cx ? '0' : '-100%'
      const ty = ly < R.cy - 20 ? '-100%' : ly > R.cy + 20 ? '0' : '-50%'
      return <span key={r.key} aria-hidden="true" className="pointer-events-none absolute whitespace-nowrap text-caption text-ink" style={{ ...pct(lx, ly), transform: `translate(${tx}, ${ty})` }}>{r.name}</span>
    })}
    </div>
  )
}

/**
 * One click on the number you want (user, 2026-12-08: "more frictionless").
 * Not the library's Segmented (rollout, 2026-12-09): eleven options where it
 * takes two to four, every option shares the pillar as its entity id, and the
 * real score carries a title and an underline that Segmented has no room for.
 */
function Picker({ row, value, setTry }) {
  return (
    <div role="radiogroup" aria-label={`Try a score for ${row.name}`} className="flex min-w-0 items-center gap-0.5">
      {Array.from({ length: 11 }, (_, v) => (
        <button key={v} type="button" role="radio" aria-checked={value === v}
          title={v === row.score ? 'The real score' : undefined}
          data-pz-id="decide.whatif.pillar" data-pz-entity-id={row.key}
          onClick={() => setTry(row.key, v)}
          className={`h-8 min-w-0 max-w-11 flex-1 text-caption tabular-nums ${value === v ? 'bg-copilot font-semibold text-page' : 'bg-subtle text-ink hover:bg-copilot-tint hover:text-copilot'} ${v === row.score ? 'shadow-[inset_0_-3px_0_var(--color-primary)]' : ''}`}
        >{v}</button>
      ))}
    </div>
  )
}

function Delta({ score, base, line }) {
  if (score == null || base == null) return null
  const d = Math.round((score - base) * 10) / 10
  if (d === 0) return <span className="text-caption font-normal text-ink">On {line}</span>
  const Icon = d > 0 ? ArrowUp : ArrowDown
  return (
    <span className={`inline-flex items-center gap-1 text-caption font-normal ${d > 0 ? 'text-build' : 'text-ink'}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />{Math.abs(d)} {d > 0 ? 'above' : 'below'} {line}
    </span>
  )
}

function PillarRow({ s, row, now, bench, trying, value, setTry, RerunScorecard }) {
  const [open, setOpen] = useState(false)
  const line = bench ? BENCH[bench.kind].line : null
  return (
    // Very light teal while closed, white when opened (user, 2026-12-06).
    <li className={`border-b border-line last:border-0 transition-colors duration-200 ${open ? 'bg-page' : 'bg-primary-tint/50'}`} data-pz-entity="pillar" data-pz-entity-id={row.name}>
      {/* The parts wrap to new lines as the card narrows; they never squeeze (user, 2026-12-08). */}
      <button type="button" data-pz-id="decide.pillar.toggle" data-pz-entity-id={row.key} aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-3 text-left hover:bg-primary-tint @max-[399px]:grid-cols-1 @min-[560px]:grid-cols-[minmax(140px,1fr)_160px_minmax(200px,1.3fr)]">
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-1.5 whitespace-nowrap text-body font-semibold text-heading">
            {open ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}
            {row.name}
          </span>
          <span className="pl-5.5 text-caption font-normal text-ink-soft">
            {row.mapped
              ? <>Weight {row.weight}{row.key !== row.name ? ` (named “${row.key}” in the scorecard)` : ''}</>
              : <>{row.reason === 'duplicate' ? 'A second name for a pillar already scored' : 'Not one of the five pillars'}; left out of the score</>}
          </span>
        </span>
        <span className="flex flex-col items-end @max-[399px]:flex-row @max-[399px]:items-baseline @max-[399px]:gap-2.5 @min-[560px]:items-start">
          <span className="font-heading text-h3 tabular-nums text-heading">{row.score == null ? '—' : row.score}<span className="text-caption font-normal text-ink-soft">/10</span></span>
          {row.mapped && bench && <Delta score={row.score} base={bench.scores[row.name]} line={line} />}
          {row.mapped && <LiftNote row={row} />}
        </span>
        <span className="col-span-full flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption font-normal text-ink-soft @min-[560px]:col-span-1">
          {row.qualifying
            ? <Chip tone="build">Backed</Chip>
            : <Chip tone="drop" className="font-semibold">Not backed</Chip>}
          <span>{row.counts.discovery} yours, {row.counts.web} confirmed web, {row.counts.drafts} to review</span>
        </span>
      </button>
      {trying && row.mapped && row.score != null && <div className="px-3 pb-3"><Picker row={row} value={value} setTry={setTry} /></div>}
      {open && (
        <div className="px-3 pb-4 pg-md:pl-8">
          {!row.mapped && (
            // Never a dead end (user, 2026-12-08): stage 5 can score the five pillars again.
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <p className="text-caption font-normal text-ink-soft">Evidence here does not count toward the verdict, because this is not one of the five pillars.</p>
              <RerunScorecard s={s} entity={row.key} />
            </div>
          )}
          <p className="mb-2 text-caption font-normal text-ink-soft">Web sources: {freshnessLine(row.freshness)}{row.freshness.oldest ? `; oldest ${row.freshness.oldest.slice(0, 10)}` : ''}.</p>
          <EvidencePanel s={s} pillar={row.key} now={now} />
        </div>
      )}
    </li>
  )
}

/**
 * What checked evidence did to the pillar (user, 2026-12-10): .0's own score
 * stays visible whenever the evidence moved it, held it or was mixed.
 */
function LiftNote({ row }) {
  const l = row.lift
  if (!l || row.modelScore == null) return null
  if (l.mixed) return <span className="text-caption font-normal text-ink" data-pz-role="lift">Evidence both ways: .0's {row.modelScore} kept, review it</span>
  if (row.score !== row.modelScore) {
    const d = row.score - row.modelScore
    return (
      <span className="flex flex-col text-caption font-normal text-ink" data-pz-role="lift">
        <span>.0 gave {row.modelScore}</span>
        <span>Evidence {d > 0 ? `+${d}` : d}</span>
      </span>
    )
  }
  if (l.floor != null || l.ceiling != null) return <span className="text-caption font-normal text-ink-soft" data-pz-role="lift">.0's {row.modelScore} held by the evidence</span>
  return null
}

/** How evidence moves a score: the rules and the table the code reads (evidenceLift.js). */
function LiftRules() {
  return (
    <details className="flex flex-col gap-3 border-t border-line pt-3">
      <summary data-pz-id="decide.evidence.rules" className="cursor-pointer text-body font-semibold text-primary">How evidence moves a score</summary>
      <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5 text-body text-ink">
        <li>Only evidence a person has checked counts: their name, a source (a project file or a link) and a date inside the freshness window. .0 can suggest evidence from the files, but a person ticks it.</li>
        <li>Evidence sets a floor for its pillar, from the same scale .0 scores against. It never adds on top: a pillar already above the floor stays where it is.</li>
        <li>Evidence that weakens a pillar sets a ceiling instead. When a pillar has evidence both ways, it keeps .0's score and asks you to review.</li>
        <li>The model's own scores are never changed or hidden. Untick or remove the evidence and the pillar goes back.</li>
        <li>Build still needs a score of 70 or more and checked evidence on at least 3 of the 5 pillars. Each change to the verdict is kept in its history with the evidence that caused it.</li>
      </ol>
      <table className="mt-3 w-full border-collapse text-left text-body text-ink">
        <thead>
          <tr className="border-b border-line text-caption text-ink-soft">
            <th scope="col" className="py-2 pr-4 font-semibold">Kind of evidence</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Supports: pillar at least</th>
            <th scope="col" className="py-2 font-semibold">Weakens: pillar at most</th>
          </tr>
        </thead>
        <tbody>
          {LIFT_RULES.map((r) => (
            <tr key={r.id} className="border-b border-line last:border-0">
              <td className="py-2 pr-4">{r.kinds}</td>
              <td className="py-2 pr-4 tabular-nums">{r.floor ?? 'No change (context only)'}</td>
              <td className="py-2 tabular-nums">{r.ceiling ?? 'No change'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-caption font-normal text-ink-soft">10 is never reached through evidence alone.</p>
    </details>
  )
}

/**
 * The benchmark switch. "Your other projects" reads the project list only when
 * chosen, and says why it is off when fewer than two other projects are scored.
 */
function useBenchmark(item, kind) {
  const [items, setItems] = useState(null)
  useEffect(() => {
    if (kind !== 'average' || items) return undefined
    let live = true
    loadItems().then((list) => { if (live) setItems(Array.isArray(list) ? list : []) }).catch(() => { if (live) setItems([]) })
    return () => { live = false }
  }, [kind, items])
  if (kind === 'build') return { bench: pillarBenchmark('build'), loading: false }
  if (!items) return { bench: null, loading: true }
  return { bench: pillarBenchmark('average', { items, excludeId: item.id }), loading: false }
}

export default function PillarsPanel({ s, rows, now, tries, setTries, RerunScorecard }) {
  const [kind, setKind] = useState('build')
  const { bench, loading } = useBenchmark(s.item, kind)
  const axes = rows.filter((r) => r.mapped)
  const trying = tries != null
  const setTry = (key, v) => setTries((t) => ({ ...(t ?? {}), [key]: v }))
  const moved = trying && axes.some((r) => tries[r.key] != null && tries[r.key] !== r.score)
  const tryable = axes.some((r) => r.score != null)
  return (
    <div className="flex flex-col gap-4 @container/pillars">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-caption font-normal text-ink-soft">Compare with</span>
        <Segmented pzId="decide.benchmark" label="Compare with" value={kind} onChange={setKind}
          options={Object.entries(BENCH).map(([k, b]) => ({ value: k, label: b.label }))} />
        {tryable && (
          <Button pzId="decide.whatif.toggle" variant={trying ? 'agent' : 'secondary'} size="sm" icon={FlaskConical} aria-pressed={trying}
            className="ml-auto" onClick={() => setTries(trying ? null : {})}>Try other scores</Button>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 @min-[840px]/pillars:grid-cols-[420px_minmax(0,1fr)] @min-[840px]/pillars:gap-8">
        <figure className="mx-auto flex w-full max-w-[420px] flex-col gap-2 @min-[840px]/pillars:sticky @min-[840px]/pillars:top-[calc(var(--pz-sprint-top,8rem)+1rem)] @min-[840px]/pillars:mx-0">
          <Radar rows={axes} bench={bench} tries={tries} setTry={setTry} />
          <figcaption className="flex flex-col gap-1 text-caption font-normal text-ink-soft">
            <span className="inline-flex items-center gap-2"><span className="w-5 border-t-2 border-primary" aria-hidden="true" />This project</span>
            {bench && (
              <span className="inline-flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-ink-soft" aria-hidden="true" />
                {bench.kind === 'build' ? 'The Build line: 7 on every pillar, a score of 70' : `Your other projects: the average of ${bench.count} scored projects, a score of ${bench.score}`}
              </span>
            )}
            {kind === 'average' && !bench && (loading ? <span>Reading your other projects…</span> : (
              // Never a dead end (user, 2026-12-09): The Build line is one click away.
              <span className="flex flex-col items-start gap-1">
                <span>{`Nothing to compare with yet: this needs at least ${AVERAGE_MIN} other projects with all five pillars scored.`}</span>
                <Button pzId="decide.benchmark.use-build" variant="inline" onClick={() => setKind('build')}>Compare with The Build line</Button>
              </span>
            ))}
            {trying && <span className="inline-flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-copilot" aria-hidden="true" />Your try (not saved)</span>}
          </figcaption>
        </figure>

        {rows.length ? (
          <ul className="overflow-hidden rounded-md border border-line bg-page @container" aria-label="Pillars">
            {rows.map((r) => (
              <PillarRow key={r.name} s={s} row={r} now={now} bench={bench} trying={trying} value={tries?.[r.key] ?? r.score} setTry={setTry} RerunScorecard={RerunScorecard} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={Gauge} title="No pillars to show" action={<RerunScorecard s={s} entity="pillars" />}>
            The scorecard came back without its pillars. Run stage 5 again to score the five pillars from what you have.
          </EmptyState>
        )}
      </div>

      <LiftRules />

      {trying && (
        <div className="flex flex-wrap items-center gap-2 border border-dashed border-copilot bg-copilot-tint px-3 py-2" role="note">
          <p className="flex-1 text-caption font-normal text-ink">
            Drag a purple point on the radar, or select a number on a pillar. Nothing is saved, and evidence is not simulated: Build still needs outside evidence on at least {Math.ceil(0.6 * axes.length)} of the {axes.length} pillars.
          </p>
          {moved && <Button pzId="decide.whatif.reset" variant="tertiary" size="sm" icon={RotateCcw} onClick={() => setTries({})}>Reset</Button>}
        </div>
      )}
    </div>
  )
}
