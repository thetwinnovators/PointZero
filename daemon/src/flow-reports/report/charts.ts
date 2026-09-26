// daemon/src/flow-reports/report/charts.ts
//
// Charts, from Apache ECharts, rendered to SVG in Node.
//
// ── Why server-side, and why SVG ─────────────────────────────────────────────
//
// ECharts normally runs in a browser and draws to a canvas. Both halves of that
// are wrong here. The renderer loads the page with no network and prints it a
// moment later, so a chart still being drawn when `page.pdf()` runs is a blank
// rectangle in a document nobody looks at twice; and a canvas chart arrives in
// the PDF as a bitmap, which is soft on screen and worse on paper.
//
// `ssr: true` with the SVG renderer produces a finished string before the
// browser is opened, and that string goes into the PDF as vector art with a
// real text layer — the axis labels are selectable and searchable.
//
// ── Animation off is a correctness setting ───────────────────────────────────
//
// Every export records a sha256, and two renders of one run have to produce the
// same bytes. An animated chart serialises whatever frame it had reached.
//
// ── A chart repeats; it never introduces ─────────────────────────────────────
//
// Every value drawn here is one the prose also states. The point of a bar is
// that comparing fourteen sections by eye is something prose is bad at, not that
// carries information the sentences lack.

import * as echarts from 'echarts'
import {
  SEVERITY_COLOUR, SUCCESS, ACCENT_ON_LIGHT,
  INK, INK_SECONDARY, INK_TERTIARY, BORDER_LIGHT, WASH, BODY_STACK,
} from '../brand.js'
import type { Severity } from '../types.js'

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info']
const SEVERITY_NAME: Record<Severity, string> = {
  critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Informational',
}

/** Millimetres to the 96dpi pixels ECharts lays out in. */
const mm = (v: number): number => Math.round(v * (96 / 25.4))

/**
 * Render one chart.
 *
 * The instance is disposed every time rather than pooled: ECharts keeps state
 * per instance, and a pooled one carried the previous chart's axis extents into
 * the next in an early version of this — the bars were right and the scale was
 * from a different figure.
 */
function render(option: Record<string, unknown>, widthMm: number, heightMm: number): string {
  const chart = echarts.init(null, null, {
    renderer: 'svg', ssr: true, width: mm(widthMm), height: mm(heightMm),
  })
  try {
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: BODY_STACK, color: INK_SECONDARY },
      ...option,
    })
    // Width and height are set on the root so the SVG scales to the column it
    // lands in rather than to the pixel size it was laid out at.
    return chart.renderToSVGString()
      .replace(/^<svg width="\d+" height="\d+"/,
        `<svg width="${widthMm}mm" height="${heightMm}mm"`)
  } finally {
    chart.dispose()
  }
}

/**
 * Where a score sits. Bands, not a gradient: nobody can distinguish 61 from 64
 * by hue, and should not be asked to.
 *
 * Teal at the top, then the ink neutral, then two steps of the brand magenta.
 * The middle band is deliberately colourless — "workable" is neither good news
 * nor a problem, and giving it a colour would put a third claim on a scale that
 * only has two things to say.
 */
export function scoreColour(score: number | null): string {
  if (score === null) return INK_TERTIARY
  if (score >= 80) return SUCCESS.light
  if (score >= 60) return INK_SECONDARY
  if (score >= 40) return SEVERITY_COLOUR.high.light
  return SEVERITY_COLOUR.critical.light
}

export function scoreWord(score: number | null): string {
  if (score === null) return 'Insufficient evidence'
  if (score >= 80) return 'Healthy'
  if (score >= 60) return 'Workable'
  if (score >= 40) return 'Needs work'
  return 'Poor'
}

/**
 * The headline score, as a gauge.
 *
 * A null score draws the empty track and the words, rather than nothing. A gap
 * where a figure should be reads as a rendering fault; an explicit absence
 * reads as an absence, which is what it is.
 */
export function overallGauge(score: number | null, widthMm = 58): string {
  // ── Matched to the health ring the application already draws ───────────────
  //
  // `MoneyFinancePlan` shows a score as a near-complete ring: one even stroke
  // width, square ends, the label above the number and the word beneath, and
  // no tick marks. This was a three-quarter arc with rounded caps, which is a
  // different object doing the same job — two dials in one product that do not
  // look alike is one of them being wrong.
  //
  // The gap at the foot is what makes it read as a scale rather than a pie.
  return render({
    series: [{
      type: 'gauge',
      startAngle: 268, endAngle: -88,
      min: 0, max: 100, radius: '92%', center: ['50%', '50%'],
      progress: {
        show: score !== null, width: 13, roundCap: false,
        itemStyle: { color: scoreColour(score) },
      },
      axisLine: {
        roundCap: false,
        lineStyle: { width: 13, color: [[1, score === null ? WASH : `${scoreColour(score)}22`]] },
      },
      pointer: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { show: false },
      anchor: { show: false },
      title: {
        offsetCenter: [0, '-30%'], fontSize: 10, color: INK_TERTIARY,
        fontFamily: BODY_STACK,
      },
      detail: {
        offsetCenter: [0, '2%'],
        fontSize: score === null ? 14 : 36, fontWeight: 600,
        color: score === null ? INK_TERTIARY : INK,
        fontFamily: BODY_STACK,
        formatter: () => (score === null ? 'No score' : String(score)),
      },
      data: [{ value: score ?? 0, name: score === null ? '' : 'Score' }],
    }],
  }, widthMm, widthMm)
}

/**
 * The severity mix, as one proportional bar.
 *
 * Twelve highs beside five lows becomes a shape rather than two numbers to hold
 * in mind. A severity with no findings contributes no width but keeps its entry
 * in the legend, because "none of these" is the useful thing to be able to see.
 */
export function severityDistribution(
  counts: Record<Severity, number>,
  widthMm = 255,
): string {
  const total = SEVERITIES.reduce((n, s) => n + (counts[s] ?? 0), 0)
  if (total === 0) return ''

  return render({
    grid: { left: 0, right: 0, top: 4, bottom: 34, containLabel: false },
    xAxis: { type: 'value', max: total, show: false },
    yAxis: { type: 'category', data: [''], show: false },
    legend: {
      bottom: 0, itemWidth: 11, itemHeight: 11, itemGap: 18,
      textStyle: { fontSize: 11, color: INK_SECONDARY, fontFamily: BODY_STACK },
      // Every severity in the legend, including the empty ones.
      data: SEVERITIES.map((s) => `${SEVERITY_NAME[s]} (${counts[s] ?? 0})`),
    },
    series: SEVERITIES.map((s) => ({
      name: `${SEVERITY_NAME[s]} (${counts[s] ?? 0})`,
      type: 'bar', stack: 'all', barWidth: 26,
      itemStyle: { color: SEVERITY_COLOUR[s].light },
      label: {
        show: (counts[s] ?? 0) / total > 0.06,
        color: '#fff', fontWeight: 600, fontSize: 12, fontFamily: BODY_STACK,
      },
      data: [counts[s] ?? 0],
    })),
  }, widthMm, 30)
}

export interface RankRow {
  label: string
  score: number | null
  findings: number
}

/**
 * The sections that produced a score, ranked worst first.
 *
 * Worst first because the question a reader brings to this page is "where is
 * the problem", not "what is the alphabet". Unscored sections sit at the bottom
 * with an empty track and the words, so nobody reads them as zero.
 */
export function sectionRankingChart(rows: RankRow[], widthMm = 255): string {
  // ── The array is built bottom-up ──
  //
  // ECharts puts category index 0 at the BOTTOM of a horizontal bar chart, so
  // "worst first" means the worst entry has to be LAST in this array. Sorting
  // it the way it reads — worst to best — produced a chart with the healthiest
  // section at the top and the unscored ones above everything, which is the
  // exact opposite of the question the page is answering.
  const ordered = [...rows].sort((a, b) => {
    if (a.score === null && b.score === null) return b.label.localeCompare(a.label)
    if (a.score === null) return -1
    if (b.score === null) return 1
    return b.score - a.score
  })

  return render({
    grid: { left: 118, right: 46, top: 4, bottom: 4 },
    xAxis: { type: 'value', max: 100, show: false },
    yAxis: {
      type: 'category',
      data: ordered.map((r) => r.label),
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { fontSize: 11, color: INK_SECONDARY, fontFamily: BODY_STACK },
    },
    series: [
      // The track, so an unscored row is visibly an empty scale rather than a
      // missing bar.
      {
        type: 'bar', stack: 'bg', barWidth: 13, silent: true,
        itemStyle: { color: WASH }, data: ordered.map(() => 100),
        z: 1,
      },
      {
        type: 'bar', barWidth: 13, barGap: '-100%', z: 2,
        data: ordered.map((r) => ({
          value: r.score ?? 0,
          itemStyle: { color: scoreColour(r.score) },
        })),
        label: {
          show: true, position: 'right', distance: 8,
          fontSize: 11, fontWeight: 600, color: INK, fontFamily: BODY_STACK,
          formatter: (p: { dataIndex: number }) => {
            const r = ordered[p.dataIndex]!
            return r.score === null ? 'no score' : String(r.score)
          },
        },
      },
    ],
  }, widthMm, Math.max(38, ordered.length * 7.6 + 4))
}

/**
 * Findings per area of the codebase.
 *
 * The companion to the flow diagram: the diagram says what the areas are and
 * how they connect, this says which of them the findings landed in. Coloured by
 * the worst severity present, because a count alone lets twelve informational
 * notes outrank one critical.
 */
export function findingsByAreaChart(
  areas: Array<{ name: string; findings: number; worst: Severity | null }>,
  widthMm = 255,
): string {
  const ranked = [...areas].filter((a) => a.findings > 0)
    .sort((a, b) => b.findings - a.findings).slice(0, 10)
  if (ranked.length === 0) return ''

  return render({
    grid: { left: 108, right: 40, top: 4, bottom: 4 },
    xAxis: { type: 'value', show: false },
    yAxis: {
      type: 'category', data: ranked.map((a) => a.name),
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: {
        fontSize: 11, color: INK_SECONDARY, fontFamily: BODY_STACK,
        formatter: (v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v),
      },
    },
    series: [{
      type: 'bar', barWidth: 13,
      data: ranked.map((a) => ({
        value: a.findings,
        itemStyle: { color: a.worst ? SEVERITY_COLOUR[a.worst].light : ACCENT_ON_LIGHT },
      })),
      label: {
        show: true, position: 'right', distance: 8,
        fontSize: 11, fontWeight: 600, color: INK, fontFamily: BODY_STACK,
      },
    }],
  }, widthMm, Math.max(30, ranked.length * 7.6 + 4))
}

/**
 * Severity by section, stacked.
 *
 * The ranking chart answers "which section is worst"; this answers "worst in
 * what way". A section at 45 made of one critical and a section at 45 made of
 * nine mediums are different problems with different owners.
 */
export function severityByCategoryChart(
  rows: Array<{ label: string; counts: Record<Severity, number> }>,
  widthMm = 255,
): string {
  const withAny = rows.filter((r) => SEVERITIES.some((s) => (r.counts[s] ?? 0) > 0))
  if (withAny.length === 0) return ''
  const ordered = [...withAny].sort((a, b) => {
    const t = (r: typeof a) => SEVERITIES.reduce((n, s) => n + (r.counts[s] ?? 0), 0)
    return t(a) - t(b)
  })

  return render({
    grid: { left: 118, right: 24, top: 4, bottom: 32 },
    xAxis: { type: 'value', show: false },
    yAxis: {
      type: 'category', data: ordered.map((r) => r.label),
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { fontSize: 11, color: INK_SECONDARY, fontFamily: BODY_STACK },
    },
    legend: {
      bottom: 0, itemWidth: 11, itemHeight: 11, itemGap: 16,
      textStyle: { fontSize: 10.5, color: INK_SECONDARY, fontFamily: BODY_STACK },
    },
    series: SEVERITIES.map((s) => ({
      name: SEVERITY_NAME[s], type: 'bar', stack: 'sev', barWidth: 13,
      itemStyle: { color: SEVERITY_COLOUR[s].light },
      data: ordered.map((r) => r.counts[s] ?? 0),
    })),
  }, widthMm, Math.max(44, ordered.length * 7.6 + 34))
}

/** The border token, re-exported so a caller styling a figure frame does not
 *  have to import two modules to do it. */
export const FIGURE_BORDER = BORDER_LIGHT
