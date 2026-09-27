// src/data-flow/charts/ChartGlyph.tsx
//
// A small drawing of what a chart type looks like.
//
// ── A symbol, not a preview ──────────────────────────────────────────────────
//
// These are schematic: fixed shapes that say "bars" or "a ring", drawn from
// nothing. They are deliberately not miniature renders of the reader's data,
// for two reasons. Nineteen live ECharts instances on one screen is slow, and at
// forty pixels tall a real chart is an illegible smear that nonetheless looks
// like data — a reader would try to read it and take away something false.
//
// A glyph cannot be misread as a finding. It answers "which one is the bar
// chart", which is the only question a picker needs to answer at this size.

import { SERIES_COLORS } from './theme.js'
import type { ChartType } from '../schemas/chartSpec.js'

const A = SERIES_COLORS[0]  // accent
const B = SERIES_COLORS[1]  // cyan
const C = SERIES_COLORS[2]  // amber

const W = 44
const H = 28

/** Bars of the given heights, evenly spaced. Heights are fractions of the box. */
const bars = (heights: number[], color: string | string[] = A) => {
  const gap = 3
  const width = (W - gap * (heights.length - 1)) / heights.length
  return heights.map((h, i) => (
    <rect
      key={i}
      x={i * (width + gap)}
      y={H - h * H}
      width={width}
      height={h * H}
      rx={1}
      fill={Array.isArray(color) ? color[i % color.length] : color}
    />
  ))
}

const points = (ys: number[]): string =>
  ys.map((y, i) => `${(i / (ys.length - 1)) * W},${H - y * H}`).join(' ')

const LINE = [0.3, 0.55, 0.4, 0.8, 0.65]
const LINE_B = [0.15, 0.3, 0.55, 0.45, 0.9]

/** A pie wedge path from `from` to `to` turns, as a fraction of the circle. */
function wedge(cx: number, cy: number, r: number, from: number, to: number): string {
  const a1 = from * Math.PI * 2 - Math.PI / 2
  const a2 = to * Math.PI * 2 - Math.PI / 2
  const large = to - from > 0.5 ? 1 : 0
  return `M ${cx} ${cy} L ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)} `
    + `A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(a2)} ${cy + r * Math.sin(a2)} Z`
}

function glyphFor(type: ChartType) {
  switch (type) {
    case 'bar':
      return bars([0.45, 0.75, 0.55, 1])
    case 'groupedBar':
      return bars([0.5, 0.8, 0.35, 0.6, 0.7, 1], [A, B, A, B, A, B])
    case 'histogram':
      return (
        <g>
          {[0.2, 0.45, 0.8, 1, 0.7, 0.35, 0.15].map((h, i) => (
            <rect
              key={i}
              x={i * (W / 7)}
              y={H - h * H}
              width={W / 7 - 0.8}
              height={h * H}
              fill={A}
            />
          ))}
        </g>
      )
    case 'horizontalBar':
      return (
        <g>
          {[1, 0.7, 0.85, 0.45].map((w, i) => (
            <rect key={i} x={0} y={i * 7.4} width={w * W} height={5.4} rx={1} fill={A} />
          ))}
        </g>
      )
    case 'stackedBar':
    case 'stackedBar100': {
      const full = type === 'stackedBar100'
      const cols = [[0.55, 0.3], [0.35, 0.45], [0.6, 0.35], [0.4, 0.25]]
      const gap = 3
      const width = (W - gap * 3) / 4
      return (
        <g>
          {cols.map(([top, bottom], i) => {
            const b = full ? 0.45 : bottom!
            const t = full ? 0.55 : top!
            return (
              <g key={i}>
                <rect x={i * (width + gap)} y={H - b * H} width={width} height={b * H} fill={B} />
                <rect
                  x={i * (width + gap)}
                  y={H - (b + t) * H}
                  width={width}
                  height={t * H}
                  fill={A}
                />
              </g>
            )
          })}
        </g>
      )
    }
    case 'line':
      return <polyline points={points(LINE)} fill="none" stroke={A} strokeWidth={1.6} />
    case 'multiLine':
      return (
        <g fill="none" strokeWidth={1.6}>
          <polyline points={points(LINE)} stroke={A} />
          <polyline points={points(LINE_B)} stroke={B} />
        </g>
      )
    case 'area':
      return (
        <g>
          <path d={`M 0,${H} L ${points(LINE)} L ${W},${H} Z`} fill={A} opacity={0.28} />
          <polyline points={points(LINE)} fill="none" stroke={A} strokeWidth={1.4} />
        </g>
      )
    case 'stackedArea':
      return (
        <g>
          <path d={`M 0,${H} L ${points(LINE)} L ${W},${H} Z`} fill={A} opacity={0.3} />
          <path
            d={`M 0,${H} L ${points(LINE_B.map((y) => y * 0.5))} L ${W},${H} Z`}
            fill={B}
            opacity={0.45}
          />
        </g>
      )
    case 'scatter':
      return (
        <g fill={A}>
          {[[6, 20], [14, 12], [20, 17], [27, 7], [34, 11], [39, 4]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={2.2} />
          ))}
        </g>
      )
    case 'bubble':
      return (
        <g>
          <circle cx={9} cy={19} r={3} fill={A} opacity={0.85} />
          <circle cx={20} cy={12} r={5} fill={A} opacity={0.7} />
          <circle cx={33} cy={17} r={3.8} fill={B} opacity={0.75} />
          <circle cx={38} cy={6} r={2.2} fill={C} opacity={0.85} />
        </g>
      )
    case 'pie':
      return (
        <g transform={`translate(${W / 2 - 14} 0)`}>
          <circle cx={14} cy={14} r={13} fill={B} opacity={0.55} />
          <path d={wedge(14, 14, 13, 0, 0.35)} fill={A} />
          <path d={wedge(14, 14, 13, 0.35, 0.58)} fill={C} opacity={0.9} />
        </g>
      )
    case 'donut':
      return (
        <g transform={`translate(${W / 2 - 14} 0)`}>
          <circle cx={14} cy={14} r={13} fill={B} opacity={0.55} />
          <path d={wedge(14, 14, 13, 0, 0.35)} fill={A} />
          <path d={wedge(14, 14, 13, 0.35, 0.58)} fill={C} opacity={0.9} />
          <circle cx={14} cy={14} r={6} fill="#0b0d18" />
        </g>
      )
    case 'heatmap': {
      const cells = [0.25, 0.9, 0.45, 0.7, 0.3, 1, 0.5, 0.2, 0.65, 0.85, 0.35, 0.55]
      return (
        <g>
          {cells.map((v, i) => (
            <rect
              key={i}
              x={(i % 4) * 11}
              y={Math.floor(i / 4) * 9.4}
              width={9.6}
              height={8}
              rx={0.8}
              fill={A}
              opacity={0.15 + v * 0.75}
            />
          ))}
        </g>
      )
    }
    case 'treemap':
      return (
        <g>
          <rect x={0} y={0} width={24} height={28} rx={1} fill={A} opacity={0.85} />
          <rect x={25.5} y={0} width={18.5} height={16} rx={1} fill={B} opacity={0.75} />
          <rect x={25.5} y={17.5} width={9} height={10.5} rx={1} fill={C} opacity={0.7} />
          <rect x={35.5} y={17.5} width={8.5} height={10.5} rx={1} fill={A} opacity={0.4} />
        </g>
      )
    case 'funnel':
      return (
        <g>
          <path d={`M 0,0 L ${W},0 L ${W - 5},7 L 5,7 Z`} fill={A} />
          <path d={`M 5.6,8 L ${W - 5.6},8 L ${W - 11},15 L 11,15 Z`} fill={B} opacity={0.85} />
          <path d={`M 11.6,16 L ${W - 11.6},16 L ${W - 16},23 L 16,23 Z`} fill={C} opacity={0.8} />
        </g>
      )
    case 'kpi':
      return (
        <g>
          <rect x={4} y={5} width={36} height={11} rx={2} fill={A} />
          <rect x={12} y={19} width={20} height={4} rx={1.5} fill={A} opacity={0.35} />
        </g>
      )
    // A schematic landmass, not a real coastline. It reads as "a map" at this
    // size, which is the only thing a picker glyph has to do.
    case 'pointMap':
    case 'bubbleMap':
    case 'choropleth': {
      const land = [
        'M 2,7 L 9,4 L 15,6 L 17,11 L 12,16 L 6,15 L 3,11 Z',
        'M 20,3 L 30,3 L 34,7 L 31,12 L 24,11 L 19,7 Z',
        'M 26,14 L 33,13 L 36,18 L 32,24 L 26,22 L 24,17 Z',
        'M 37,5 L 43,6 L 43,13 L 38,14 L 36,9 Z',
      ]
      if (type === 'choropleth') {
        const shades = [0.85, 0.45, 0.65, 0.25]
        return (
          <g>
            {land.map((d, i) => (
              <path key={i} d={d} fill={A} opacity={shades[i]} />
            ))}
          </g>
        )
      }
      const dots: Array<[number, number, number]> = type === 'bubbleMap'
        ? [[9, 10, 3.4], [26, 7, 2.2], [30, 18, 4.2], [40, 9, 1.8]]
        : [[9, 10, 2.1], [26, 7, 2.1], [30, 18, 2.1], [40, 9, 2.1], [14, 13, 2.1]]
      return (
        <g>
          {land.map((d, i) => (
            <path key={i} d={d} fill={A} opacity={0.16} />
          ))}
          {dots.map(([x, y, r], i) => (
            <circle key={`d${i}`} cx={x} cy={y} r={r} fill={i % 2 ? B : A} opacity={0.9} />
          ))}
        </g>
      )
    }
    case 'table':
      return (
        <g>
          <rect x={0} y={0} width={W} height={6} rx={1} fill={A} opacity={0.75} />
          {[8, 15, 22].map((y) => (
            <g key={y} fill={A} opacity={0.3}>
              <rect x={0} y={y} width={13} height={5} rx={1} />
              <rect x={15.5} y={y} width={13} height={5} rx={1} />
              <rect x={31} y={y} width={13} height={5} rx={1} />
            </g>
          ))}
        </g>
      )
    default:
      return <rect x={0} y={0} width={W} height={H} rx={2} fill={A} opacity={0.2} />
  }
}

/**
 * The glyph for a chart type.
 *
 * `aria-hidden` throughout: the type is named in text beside it, so announcing
 * the picture as well would read the same thing twice.
 */
export function ChartGlyph({
  type, className = '',
}: { type: ChartType; className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {glyphFor(type)}
    </svg>
  )
}

export default ChartGlyph
