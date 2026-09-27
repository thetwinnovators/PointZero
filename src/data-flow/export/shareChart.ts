// src/data-flow/export/shareChart.ts
//
// Getting a chart out of FlowAgent in a form somebody can paste somewhere else.
//
// ── The copied HTML has to stand on its own ──────────────────────────────────
//
// It goes into a document, an email, a wiki, a static site — somewhere with none
// of this application's CSS and no idea what `--color-accent` is. So every
// colour is a literal, every rule is an inline style, and the chart is real SVG
// markup rather than a link to anything here. Pasted into a blank file it
// renders; that is the test.
//
// ── And it carries the same context the panel did ────────────────────────────
//
// The title, the accessible summary, the notes from `prepareData` and the source
// line all travel with it. A chart that leaves the workspace without the
// sentence saying "showing the top 30 of 412" is a chart that will be read as
// showing all 412.
//
// ── Everything is escaped ────────────────────────────────────────────────────
//
// Column names, titles and category values all originate in somebody's file.
// They are text being put into HTML, so they are escaped on the way in — and the
// spec's own free-text fields already passed the validator's check for markup,
// which makes this the second of two independent barriers rather than the only
// one.

import type { ECharts } from 'echarts'
import type { ChartSpec } from '../schemas/chartSpec.js'
import type { PreparedData } from '../charts/prepareData.js'
import type { Dataset } from '../types/dataset.js'
import { exportDatasetCsv } from './exportChart.js'

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/** The chart's own SVG markup, or null when this instance cannot produce any. */
export function chartSvg(chart: ECharts): string | null {
  const asSvg = chart as ECharts & { renderToSVGString?: () => string }
  if (typeof asSvg.renderToSVGString !== 'function') return null
  try {
    const svg = asSvg.renderToSVGString()
    return svg && svg.includes('<svg') ? svg : null
  } catch {
    return null
  }
}

/** An SVG sized to its container rather than to the pixels it was drawn at, so
 *  the pasted chart fits whatever it lands in. */
function responsive(svg: string): string {
  const width = /\bwidth="(\d+(?:\.\d+)?)"/.exec(svg)?.[1]
  const height = /\bheight="(\d+(?:\.\d+)?)"/.exec(svg)?.[1]
  let out = svg
  if (width && height && !/viewBox=/.test(svg)) {
    out = out.replace(/<svg\b/, `<svg viewBox="0 0 ${width} ${height}"`)
  }
  return out
    .replace(/(<svg\b[^>]*?)\swidth="[^"]*"/, '$1')
    .replace(/(<svg\b[^>]*?)\sheight="[^"]*"/, '$1')
    .replace(/<svg\b/, '<svg style="width:100%;height:auto;display:block"')
}

export interface HtmlOptions {
  /** A light background and dark text, for pasting into a document rather than
   *  a dark page. The chart itself keeps the colours it was drawn with. */
  forLightBackground?: boolean
  /** Leaves out the notes and source line. Off by default, and turning it on is
   *  a choice somebody makes rather than a default that quietly drops context. */
  omitNotes?: boolean
}

/**
 * A self-contained HTML fragment for one chart.
 *
 * Returns null when there is no SVG to embed — a KPI or a table, or a chart that
 * has not finished drawing. The caller says so rather than copying an empty
 * figure to the clipboard.
 */
export function chartAsHtml(
  chart: ECharts,
  spec: ChartSpec,
  data: PreparedData,
  options: HtmlOptions = {},
): string | null {
  const svg = chartSvg(chart)
  if (!svg) return null

  const light = options.forLightBackground ?? false
  const ink = light ? '#0b0d18' : 'rgba(255,255,255,0.92)'
  const quiet = light ? 'rgba(11,13,24,0.55)' : 'rgba(255,255,255,0.45)'
  const faint = light ? 'rgba(11,13,24,0.42)' : 'rgba(255,255,255,0.34)'
  const surface = light ? '#ffffff' : '#0b0d18'
  const font = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

  const notes = options.omitNotes
    ? []
    : [...data.notes, spec.sourceNote, spec.methodologyNote].filter(Boolean) as string[]

  return [
    `<figure style="margin:0;padding:16px;background:${surface};border-radius:8px;`
    + `font-family:${font};max-width:860px">`,
    `<figcaption style="margin:0 0 10px">`,
    `<h3 style="margin:0;font-size:15px;font-weight:600;color:${ink}">${esc(spec.title)}</h3>`,
    spec.subtitle
      ? `<p style="margin:2px 0 0;font-size:12px;color:${quiet}">${esc(spec.subtitle)}</p>`
      : '',
    `</figcaption>`,
    // The text alternative travels with the picture. A chart pasted into a
    // document without one is unreadable to anybody who cannot see it, and the
    // document is where that matters most.
    `<p style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);`
    + `white-space:nowrap">`
    + `${esc(spec.accessibility.longDescription ?? spec.accessibility.summary)}</p>`,
    `<div role="img" aria-label="${esc(spec.accessibility.ariaLabel)}">${responsive(svg)}</div>`,
    notes.length > 0
      ? `<div style="margin-top:10px">${notes.map((n) =>
        `<p style="margin:0 0 2px;font-size:11px;line-height:1.5;color:${faint}">${esc(n)}</p>`)
        .join('')}</div>`
      : '',
    `</figure>`,
  ].filter(Boolean).join('')
}

/** A whole page, for saving rather than pasting. */
export function chartAsHtmlDocument(
  chart: ECharts,
  spec: ChartSpec,
  data: PreparedData,
  options: HtmlOptions = {},
): string | null {
  const fragment = chartAsHtml(chart, spec, data, options)
  if (!fragment) return null
  const bg = options.forLightBackground ? '#f5f5f7' : '#05070f'
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n`
    + `<meta name="viewport" content="width=device-width,initial-scale=1">\n`
    + `<title>${esc(spec.title)}</title>\n</head>\n`
    + `<body style="margin:0;padding:24px;background:${bg}">\n${fragment}\n</body>\n</html>\n`
}

/** Everything about a chart as plain text, for a message or a comment box. */
export function chartAsText(spec: ChartSpec, data: PreparedData): string {
  const lines = [spec.title, '', spec.accessibility.summary]
  if (data.categories.length > 0 && data.series.length > 0) {
    lines.push('')
    for (const s of data.series) {
      const label = data.series.length > 1 ? `${s.name}: ` : ''
      lines.push(label + data.categories
        .map((c, i) => `${c} ${s.values[i] ?? '—'}`)
        .join('; '))
    }
  }
  if (data.notes.length > 0) lines.push('', ...data.notes)
  if (spec.sourceNote) lines.push(spec.sourceNote)
  return lines.join('\n')
}

export const chartAsCsv = (ds: Dataset): string => exportDatasetCsv(ds)

/**
 * Put text on the clipboard.
 *
 * Falls back to a hidden textarea and `execCommand`, because the async
 * clipboard API needs a secure context and this application is served over
 * plain http on localhost in development — where "copy" silently doing nothing
 * would be the first thing somebody tried.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* fall through to the older path */ }

  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    area.style.pointerEvents = 'none'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}
