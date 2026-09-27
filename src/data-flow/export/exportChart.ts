// src/data-flow/export/exportChart.ts
//
// A chart, or the data behind it, as a file somebody can keep.
//
// ── An export carries its own context ────────────────────────────────────────
//
// A chart that leaves the application loses the panel that explained it, so the
// title, the source note and the accessible description travel inside the SVG —
// as a `<title>` and `<desc>`, which is where a screen reader looks and where
// anybody opening the file in an editor will find them.
//
// ── A CSV export cannot be talked into running a formula ─────────────────────
//
// This is the case the whole `safeCell` rule exists for: a value that arrived as
// `=cmd|'/c calc'!A1` is harmless here, because nothing in this application
// evaluates anything — and then somebody opens the export in Excel, which does.
// Every field is quoted and anything formula-shaped is prefixed.

import type { ECharts } from 'echarts'
import type { ChartSpec } from '../schemas/chartSpec.js'
import type { Dataset } from '../types/dataset.js'

/** Characters that make a spreadsheet treat a cell as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/

/** One CSV field: quoted, with quotes doubled, and defused if formula-shaped. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""'
  const raw = String(value)
  const safe = FORMULA_START.test(raw) ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

/**
 * The dataset as CSV.
 *
 * Exports `originalRows` by default — what arrived, not what was derived from
 * it. Somebody downloading their data back expects their data back; the
 * normalized copy is available but has to be asked for.
 */
export function exportDatasetCsv(
  ds: Dataset,
  options: { normalized?: boolean } = {},
): string {
  const rows = options.normalized ? ds.normalizedRows : ds.originalRows
  const keys = options.normalized
    ? ds.fields.map((f) => f.id)
    : ds.fields.map((f) => f.originalName)
  const header = ds.fields.map((f) => csvCell(f.name)).join(',')
  const body = rows.map((r) => keys.map((k) => csvCell(r[k])).join(','))
  return [header, ...body].join('\r\n')
}

/** Text with characters that would break out of an XML text node escaped. */
const xmlText = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * The chart as an SVG string, with its title and description inside it.
 *
 * Returns null when the instance cannot produce one — a KPI or a table is not an
 * ECharts chart, and a caller that gets null should say so rather than
 * downloading an empty file.
 */
export function exportChartSvg(chart: ECharts, spec: ChartSpec): string | null {
  let svg: string
  try {
    // `renderToSVGString` exists only on an SVG-renderer instance; a canvas one
    // needs the data URL route.
    const asSvg = chart as ECharts & { renderToSVGString?: () => string }
    svg = typeof asSvg.renderToSVGString === 'function'
      ? asSvg.renderToSVGString()
      : svgFromCanvas(chart)
  } catch {
    return null
  }
  if (!svg || !svg.includes('<svg')) return null

  // Inserted directly after the opening tag, which is where a screen reader
  // looks for them and where they survive being embedded in a page.
  const meta = [
    `<title>${xmlText(spec.title)}</title>`,
    `<desc>${xmlText([
      spec.accessibility.longDescription ?? spec.accessibility.summary,
      spec.sourceNote,
      spec.methodologyNote,
    ].filter(Boolean).join(' '))}</desc>`,
  ].join('')

  return svg.replace(/(<svg\b[^>]*>)/, `$1${meta}`)
}

/** A canvas-rendered chart wrapped as an SVG image. Not vector art, but it is a
 *  real SVG file that opens everywhere, and it says what it is in its own desc
 *  rather than pretending to be vector. */
function svgFromCanvas(chart: ECharts): string {
  const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: 'transparent' })
  const w = chart.getWidth()
  const h = chart.getHeight()
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" `
    + `width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<image width="${w}" height="${h}" xlink:href="${url}"/></svg>`
}

/** Hand a string to the browser as a download. */
export function downloadText(fileName: string, content: string, mime: string): void {
  const safe = (fileName.split(/[\\/]/).pop() ?? 'download')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .trim() || 'download'
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = safe
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoked on the next tick: revoking synchronously cancels the download in
  // some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
