// src/pointzero/design/components/Chart.jsx — Charts (component library,
// 2026-12-09): one small, accessible SVG chart for values across a few
// categories or over time. Columns (vertical only: no horizontal bar charts
// anywhere, user rule 2026-12-08) or lines.
//
// The chart rules (phase 3 plan §3, dataviz method):
//   one y axis, from zero, with round ticks and a recessive hairline grid;
//   series colours from --color-data-1..4 in fixed order, then Other;
//   thin marks: columns at most 24 px with a 4 px rounded end, 2 px lines,
//   markers of 8 px or more in a different shape per series, ringed in white;
//   a legend for two or more series, plus a few direct labels (the highest
//   value of each series, or the series name at the end of each line);
//   every text in text colours, never a series colour;
//   a tooltip on hover and keyboard focus, for each category;
//   "Show as table" gives the same numbers as a table.
// Keyboard: the plot is one tab stop; arrow keys, Home and End move between
// categories and Escape hides the tooltip. Each category reads its values.

import { useEffect, useId, useRef, useState } from 'react'
import { Segmented, Skeleton } from './Misc.jsx'
import { Table } from './Table.jsx'
import { foldSeries, niceTicks, formatNumber, columnPath, markerPath, describePoint } from './chartScale.js'

const LABEL_H = 18 // one line of 14 px text

/** The series' key: a short line and its marker for lines, a swatch for columns. Decorative. */
function Key({ s, type }) {
  return (
    <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true" focusable="false" className="shrink-0">
      {type === 'line' && <path d="M1,7H21" stroke={s.colour} strokeWidth="2" strokeLinecap="round" />}
      {type === 'line'
        ? <path d={markerPath(s.shape, 11, 7, 4)} fill={s.shape === 'ring' ? 'var(--color-page)' : s.colour} stroke={s.shape === 'ring' ? s.colour : 'none'} strokeWidth="2" />
        : <rect x="4" y="1" width="14" height="12" rx="2" fill={s.colour} />}
    </svg>
  )
}

function Marker({ s, cx, cy }) {
  const ring = s.shape === 'ring'
  return (
    <path
      d={markerPath(s.shape, cx, cy)}
      fill={ring ? 'var(--color-page)' : s.colour}
      stroke={ring ? s.colour : 'var(--color-page)'}
      strokeWidth="2"
      paintOrder="stroke"
    />
  )
}

/**
 * @param {object} p
 * @param {string} p.title          what the chart shows ("Bookings per week")
 * @param {string} [p.description]  one line under the title: the period, the source
 * @param {'column'|'line'} [p.type]
 * @param {string[]} p.categories   the x axis, in order
 * @param {{ id: string, name: string, values: (number|null)[] }[]} p.series
 * @param {string} [p.yLabel]       what the y axis counts ("Bookings")
 * @param {(v: number) => string} [p.format]
 * @param {any} [p.empty]           shown when there are no values: an EmptyState with its action
 */
export function Chart({ pzId, title, description = null, type = 'column', categories, series, yLabel = null, format = formatNumber, height = 260, loading = false, empty = null }) {
  const id = useId()
  const [view, setView] = useState('chart')
  const [width, setWidth] = useState(640)
  const [active, setActive] = useState(null)
  const [focusAt, setFocusAt] = useState(0)
  const wrap = useRef(null)
  const marks = useRef([])

  const folded = foldSeries(series)
  const all = folded.flatMap((s) => s.values).filter((v) => Number.isFinite(v))
  const none = !all.length
  const showChart = view === 'chart' && !loading && !none

  useEffect(() => {
    const el = wrap.current
    if (!showChart || !el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [showChart])

  const n = categories.length
  const ticks = niceTicks(none ? 1 : Math.max(...all))
  const yMax = ticks[ticks.length - 1]
  const lineLabels = type === 'line' && folded.length > 1
  const m = { top: 28, right: lineLabels ? 128 : 16, bottom: 34, left: 52 }
  const plotW = Math.max(40, width - m.left - m.right)
  const plotH = height - m.top - m.bottom
  const band = plotW / Math.max(1, n)
  const cx = (i) => m.left + band * (i + 0.5)
  const y = (v) => m.top + plotH - (v / yMax) * plotH
  const longest = Math.max(...categories.map((c) => c.length)) * 8 + 8
  const every = Math.max(1, Math.ceil(longest / band))

  // Columns: at most 24 px wide, 2 px of white between neighbours.
  const k = folded.length
  const barW = Math.max(4, Math.min(24, (band * 0.72 - 2 * (k - 1)) / k))
  const groupW = k * barW + 2 * (k - 1)
  const barX = (i, j) => cx(i) - groupW / 2 + j * (barW + 2)

  // Direct labels, sparingly. Columns: each series' highest value, unless
  // another label already sits on that category. Lines: the series' name at
  // its end, dropped (the legend carries it) when two would touch.
  const capLabels = []
  if (type === 'column') {
    const used = new Set()
    folded.forEach((s, j) => {
      let at = -1
      s.values.forEach((v, i) => { if (Number.isFinite(v) && (at < 0 || v > s.values[at])) at = i })
      if (at < 0 || used.has(at)) return
      used.add(at)
      capLabels.push({ key: s.id, x: barX(at, j) + barW / 2, y: y(s.values[at]) - 8, text: format(s.values[at]) })
    })
  }
  let endLabels = []
  if (type === 'line') {
    endLabels = folded.map((s) => {
      let i = s.values.length - 1
      while (i >= 0 && !Number.isFinite(s.values[i])) i -= 1
      return i < 0 ? null : { key: s.id, x: cx(i) + 12, y: y(s.values[i]) + 5, text: folded.length > 1 ? (s.name.length > 14 ? `${s.name.slice(0, 13)}…` : s.name) : format(s.values[i]) }
    }).filter(Boolean)
    const ys = endLabels.map((l) => l.y).sort((a, b) => a - b)
    if (ys.some((v, i) => i > 0 && v - ys[i - 1] < LABEL_H)) endLabels = []
  }

  function linePath(s) {
    let d = ''
    let pen = false
    s.values.forEach((v, i) => {
      if (!Number.isFinite(v)) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${cx(i)},${y(v)}`
      pen = true
    })
    return d
  }

  function move(i, e) {
    const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key]
    if (e.key === 'Escape') { setActive(null); return }
    if (next == null) return
    e.preventDefault()
    const to = Math.min(n - 1, Math.max(0, next))
    setFocusAt(to)
    setActive(to)
    marks.current[to]?.focus()
  }

  const nameOf = (s) => (s.holds ? `Other (${s.holds.join(', ')})` : s.name)
  const named = folded.map((s) => ({ ...s, name: nameOf(s) }))
  const tipLeft = active == null ? 0 : Math.min(width - 104, Math.max(104, cx(active)))

  return (
    <figure className="flex flex-col gap-3" aria-labelledby={`${id}-t`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p id={`${id}-t`} className="text-label text-heading">{title}</p>
          {description && <p className="text-caption font-normal text-ink-soft">{description}</p>}
        </div>
        {!none && !loading && <Segmented pzId={pzId} label={`${title}: view`} value={view} onChange={setView} options={[{ value: 'chart', label: 'Chart' }, { value: 'table', label: 'Show as table' }]} />}
      </div>

      {folded.length > 1 && !none && !loading && view === 'chart' && (
        <ul aria-label="Legend" className="flex flex-wrap gap-x-5 gap-y-1">
          {named.map((s) => <li key={s.id} className="flex items-center gap-1.5 text-caption font-normal text-ink"><Key s={s} type={type} />{s.name}</li>)}
        </ul>
      )}

      {loading && <div style={{ height }}><Skeleton className="h-full w-full" /></div>}
      {loading && <p className="sr-only" role="status">Loading the chart</p>}

      {!loading && none && empty}

      {!loading && !none && view === 'table' && (
        <Table
          pzId={pzId}
          caption={title}
          hideCaption
          columns={[
            { key: 'category', label: 'Category' },
            ...named.map((s) => ({ key: s.id, label: s.name, numeric: true, render: (r) => format(r[s.id]) })),
          ]}
          rows={categories.map((c, i) => Object.fromEntries([['id', String(i)], ['category', c], ...folded.map((s) => [s.id, s.values[i] ?? null])]))}
        />
      )}

      {showChart && (
        <div ref={wrap} className="relative w-full">
          {yLabel && <p aria-hidden="true" className="absolute left-0 top-0 text-caption font-normal text-ink-soft">{yLabel}</p>}
          <svg width={width} height={height} role="group" aria-labelledby={`${id}-t`} aria-describedby={`${id}-k`} className="block max-w-full overflow-visible" onMouseLeave={() => setActive(null)}>
            <g aria-hidden="true">
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={m.left} x2={m.left + plotW} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth="1" shapeRendering="crispEdges" />
                  <text x={m.left - 8} y={y(t) + 5} textAnchor="end" className="fill-ink-soft text-caption font-normal tabular-nums">{format(t)}</text>
                </g>
              ))}
              {categories.map((c, i) => (i % every === 0 ? (
                <text key={c} x={cx(i)} y={height - 10} textAnchor="middle" className="fill-ink-soft text-caption font-normal">{c}</text>
              ) : null))}
            </g>

            {categories.map((c, i) => (
              <g
                key={c}
                ref={(el) => { marks.current[i] = el }}
                data-pz-id={pzId}
                data-pz-entity-id={`point-${i}`}
                role="img"
                aria-label={describePoint(c, named, i, format)}
                tabIndex={i === focusAt ? 0 : -1}
                onFocus={() => { setFocusAt(i); setActive(i) }}
                onBlur={() => setActive(null)}
                onMouseEnter={() => setActive(i)}
                onKeyDown={(e) => move(i, e)}
                className="group/mark outline-none"
              >
                <rect
                  x={cx(i) - band / 2 + 1}
                  y={m.top - 4}
                  width={Math.max(0, band - 2)}
                  height={plotH + 4}
                  className={`${active === i ? 'fill-tray' : 'fill-transparent'} stroke-transparent group-focus-visible/mark:stroke-focus`}
                  strokeWidth="2"
                />
                {type === 'line' && active === i && <line x1={cx(i)} x2={cx(i)} y1={m.top} y2={m.top + plotH} stroke="var(--color-line-field)" strokeWidth="1" />}
                {type === 'column' && folded.map((s, j) => (Number.isFinite(s.values[i])
                  ? <path key={s.id} d={columnPath(barX(i, j), y(s.values[i]), barW, m.top + plotH - y(s.values[i]))} fill={s.colour} />
                  : null))}
              </g>
            ))}

            {type === 'line' && (
              <g aria-hidden="true" pointerEvents="none">
                {folded.map((s) => <path key={s.id} d={linePath(s)} fill="none" stroke={s.colour} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
                {folded.map((s) => s.values.map((v, i) => (Number.isFinite(v) ? <Marker key={`${s.id}-${i}`} s={s} cx={cx(i)} cy={y(v)} /> : null)))}
              </g>
            )}

            <g aria-hidden="true" pointerEvents="none">
              {capLabels.map((l) => <text key={l.key} x={l.x} y={l.y} textAnchor="middle" className="fill-ink text-caption font-semibold tabular-nums">{l.text}</text>)}
              {endLabels.map((l) => <text key={l.key} x={l.x} y={l.y} className="fill-ink text-caption font-normal">{l.text}</text>)}
              <line x1={m.left} x2={m.left + plotW} y1={m.top + plotH} y2={m.top + plotH} stroke="var(--color-ink-muted)" strokeWidth="1" shapeRendering="crispEdges" />
            </g>
          </svg>
          <p id={`${id}-k`} className="sr-only">Use the arrow keys to move between {n} points; each reads its values. The table view has the same numbers.</p>

          {active != null && (
            <div aria-hidden="true" className="pointer-events-none absolute z-10 w-52 -translate-x-1/2 rounded-card border border-line bg-page px-3 py-2 shadow-pop" style={{ left: tipLeft, top: m.top }}>
              <p className="text-caption font-semibold text-heading">{categories[active]}</p>
              <ul className="mt-1 flex flex-col gap-0.5">
                {named.map((s) => (
                  <li key={s.id} className="flex items-center gap-1.5 text-caption font-normal text-ink">
                    <Key s={s} type={type} />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className="tabular-nums">{format(s.values[active])}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </figure>
  )
}
