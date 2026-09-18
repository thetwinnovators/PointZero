// daemon/src/integrations/poschi/errors/siteMapSvg.ts
//
// Where in the product the failures are.
//
// ── What a map adds, and what it must not imply ──────────────────────────────
//
// A list of three broken routes tells you what broke. It cannot tell you
// whether that is three screens out of five or three out of forty, and those
// are different situations calling for different decisions. Laid out against
// the product's own screens, the same three failures become a shape: clustered
// in one area, or spread across all of it.
//
// The danger is the obvious misreading. A screen with nothing on it has NOT
// been shown to work. It might have no traffic, no error reporting, or errors
// that never reach the reporter. So a quiet screen is drawn quiet — outlined,
// unfilled, labelled "nothing reported" in the key — and never green, never a
// tick, never anything a person would summarise as "fine". This chart can say
// where failures were seen. It cannot say where there are none.
//
// ── A route that failed always appears ───────────────────────────────────────
//
// Even when the supplied sitemap does not contain it. A map that quietly
// dropped an error because the route was missing from an out-of-date screen
// list would hide exactly the thing somebody most needs: a failure on a surface
// nobody remembered was there. Those are drawn in their own group and marked.

import type { ErrorGroup, ErrorRank } from './triage.js'
import type { PoschiSiteRouteInput } from '../ingest/errorSchema.js'
import { POSCHI_GREEN } from '../reports/brand.js'

const esc = (v: unknown): string =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const INK = '#10141C'
const MUTED = '#8A909C'
const QUIET = '#C9CDD4'
const ALERT = '#B8352E'
const WARN = '#B87A1F'

/** Fill per rank. The rank WORD is printed on every cell that has one, so the
 *  colour is reinforcement and never the carrier — this page will be read in
 *  greyscale and photocopied. */
const RANK_FILL: Record<ErrorRank, string> = { P0: ALERT, P1: WARN, P2: MUTED }
const RANK_ORDER: Record<ErrorRank, number> = { P0: 0, P1: 1, P2: 2 }

export interface SiteCell {
  route: string
  name: string
  section: string
  /** Null when nothing was reported for this screen. */
  rank: ErrorRank | null
  groups: number
  count: number | null
  /** True when the route failed but was not in the supplied sitemap. */
  unlisted: boolean
}

/** The first path segment, which is how a product of this shape is organised.
 *  A cron identifier is its own area: it is not a screen at all. */
function sectionOf(route: string): string {
  if (/^cron:/i.test(route)) return 'scheduled jobs'
  const seg = route.split('/').filter(Boolean)[0]
  return seg && !seg.startsWith(':') ? seg : 'top level'
}

/**
 * Every screen, with whatever was reported against it.
 *
 * Built from the sitemap where one was supplied, and from the failing routes
 * where one was not — in which case the map covers only what broke, and the
 * caller says so on the page rather than letting a partial map read as a whole
 * one.
 */
export function siteCells(groups: ErrorGroup[], sitemap: PoschiSiteRouteInput[]): SiteCell[] {
  const worst = new Map<string, { rank: ErrorRank; groups: number; count: number | null }>()
  for (const g of groups) {
    const prev = worst.get(g.route)
    const count = g.count === null ? prev?.count ?? null
      : (prev?.count ?? null) === null ? g.count : prev!.count! + g.count
    worst.set(g.route, {
      rank: prev && RANK_ORDER[prev.rank] <= RANK_ORDER[g.rank] ? prev.rank : g.rank,
      groups: (prev?.groups ?? 0) + 1,
      count,
    })
  }

  const cells: SiteCell[] = sitemap.map((m) => {
    const w = worst.get(m.route)
    return {
      route: m.route,
      name: m.name || m.route,
      section: m.section || sectionOf(m.route),
      rank: w?.rank ?? null,
      groups: w?.groups ?? 0,
      count: w?.count ?? null,
      unlisted: false,
    }
  })

  // Anything that failed on a route the sitemap does not carry. Never dropped.
  const listed = new Set(sitemap.map((m) => m.route))
  for (const [route, w] of worst) {
    if (listed.has(route)) continue
    cells.push({
      route,
      name: route,
      section: sectionOf(route),
      rank: w.rank,
      groups: w.groups,
      count: w.count,
      unlisted: sitemap.length > 0,
    })
  }

  return cells
}

const n0 = (v: number) => v.toLocaleString('en-US')

/**
 * The map.
 *
 * Grouped by area, one cell per screen, ordered worst first inside each area so
 * the eye lands on the failures without the quiet screens being hidden.
 */
export function siteMapSvg(
  cells: SiteCell[],
  sitemapSupplied: boolean,
  { width = 470 } = {},
): string {
  if (cells.length === 0) {
    return '<div class="chart"><div class="chart-t">Where the failures are</div>'
      + '<p class="chart-none">No routes were reported and no sitemap was supplied, so there is nothing '
      + 'to map.</p></div>'
  }

  const bySection = new Map<string, SiteCell[]>()
  for (const c of cells) {
    const list = bySection.get(c.section) ?? []
    list.push(c)
    bySection.set(c.section, list)
  }
  for (const list of bySection.values()) {
    list.sort((a, b) =>
      (a.rank ? RANK_ORDER[a.rank] : 9) - (b.rank ? RANK_ORDER[b.rank] : 9)
      || (b.count ?? -1) - (a.count ?? -1)
      || a.route.localeCompare(b.route))
  }

  // ── Quiet areas are counted, not drawn one header at a time ──
  //
  // A product like this has a dozen areas holding a single screen — login,
  // signup, forgot-password. Drawn in full they are a dozen headings over a
  // dozen boxes, all of them empty, and the four that actually failed get lost
  // among them. They are summarised on one line instead.
  //
  // The summary keeps the number, which is the only thing they contribute: it
  // is what makes "4 screens" into "4 of 34". Dropping them would leave a map
  // of only the broken parts, which is the thing this chart exists to avoid.
  const withErrors: Array<[string, SiteCell[]]> = []
  const quiet: Array<[string, SiteCell[]]> = []
  for (const entry of bySection) {
    (entry[1].some((c) => c.rank) ? withErrors : quiet).push(entry)
  }

  // Areas carrying the worst failure first.
  withErrors.sort((a, b) => {
    const w = (l: SiteCell[]) => Math.min(...l.map((c) => (c.rank ? RANK_ORDER[c.rank] : 9)))
    return w(a[1]) - w(b[1]) || b[1].length - a[1].length
  })
  // A quiet area big enough to be worth seeing is still drawn; a one-screen one
  // is not.
  const QUIET_WORTH_DRAWING = 3
  const quietDrawn = quiet.filter(([, l]) => l.length >= QUIET_WORTH_DRAWING)
    .sort((a, b) => b[1].length - a[1].length)
  const quietFolded = quiet.filter(([, l]) => l.length < QUIET_WORTH_DRAWING)
  const sections = [...withErrors, ...quietDrawn]

  const COLS = 5
  const cellW = Math.floor((width - (COLS - 1) * 4) / COLS)
  const cellH = 22
  const gapY = 5
  const headH = 15

  let y = 0
  const parts: string[] = []
  for (const [section, list] of sections) {
    parts.push(`<text x="0" y="${y + 10}" font-size="8" font-weight="700" fill="${POSCHI_GREEN}"
      >${esc(section.toUpperCase())}</text>`)
    y += headH
    list.forEach((c, i) => {
      const col = i % COLS
      const rowY = y + Math.floor(i / COLS) * (cellH + gapY)
      const x = col * (cellW + 4)
      const fill = c.rank ? RANK_FILL[c.rank] : 'none'
      const stroke = c.rank ? RANK_FILL[c.rank] : QUIET
      const label = c.name.length > 22 ? `${c.name.slice(0, 21)}…` : c.name
      parts.push(`
        <rect x="${x}" y="${rowY}" width="${cellW}" height="${cellH}" rx="1.5"
              fill="${fill}" fill-opacity="${c.rank ? 0.14 : 0}"
              stroke="${stroke}" stroke-width="${c.rank ? 1.2 : 1}"
              stroke-dasharray="${c.rank ? '0' : '2 2'}"/>
        <text x="${x + 5}" y="${rowY + 11}" font-size="7.5" fill="${c.rank ? INK : MUTED}"
              >${esc(label)}${c.unlisted ? ' *' : ''}</text>
        <text x="${x + 5}" y="${rowY + 20}" font-size="6.5" fill="${c.rank ? RANK_FILL[c.rank] : QUIET}"
              >${c.rank
                ? esc(`${c.rank} · ${c.count === null ? 'count not sent' : `${n0(c.count)}×`}`)
                : 'nothing reported'}</text>`)
    })
    y += Math.ceil(list.length / COLS) * (cellH + gapY) + 4
  }

  // The folded areas, as one line that keeps their count.
  if (quietFolded.length > 0) {
    const screens = quietFolded.reduce((n, [, l]) => n + l.length, 0)
    // Named up to what fits on one line at this size, then counted. A list
    // that runs off the edge of the drawing loses the sentence it was part of,
    // and the sentence is the half that carries the meaning.
    const names = quietFolded.map(([name]) => name).sort()
    const FITS = 4
    const shown = names.slice(0, FITS).join(', ')
    const rest = names.length - FITS
    parts.push(`<text x="0" y="${y + 9}" font-size="7" fill="${MUTED}"
      >${esc(`Nothing was reported on ${screens} more screen${screens === 1 ? '' : 's'}, across ${
        shown}${rest > 0 ? ` and ${rest} other area${rest === 1 ? '' : 's'}` : ''}.`)}</text>`)
    y += 14
  }

  const key = `<g transform="translate(0,${y + 4})">
      ${(['P0', 'P1', 'P2'] as ErrorRank[]).map((r, i) => `
        <rect x="${i * 74}" y="0" width="9" height="9" rx="1" fill="${RANK_FILL[r]}" fill-opacity=".14"
              stroke="${RANK_FILL[r]}" stroke-width="1.2"/>
        <text x="${i * 74 + 13}" y="7.5" font-size="7" fill="${MUTED}">${r} failure</text>`).join('')}
      <rect x="222" y="0" width="9" height="9" rx="1" fill="none" stroke="${QUIET}" stroke-dasharray="2 2"/>
      <text x="235" y="7.5" font-size="7" fill="${MUTED}">nothing reported — not the same as working</text>
    </g>`

  const note = sitemapSupplied
    ? 'Screens marked * failed on a route the supplied sitemap does not list.'
    : 'No sitemap was supplied, so this map shows only the routes that failed. It cannot show how much '
      + 'of the product that is.'

  return `<div class="chart">
    <div class="chart-t">Where the failures are</div>
    <div class="chart-s">${cells.filter((c) => c.rank).length} of ${cells.length} screens reported an error</div>
    <svg width="${width}" height="${y + 20}" viewBox="0 0 ${width} ${y + 20}" role="img"
         aria-label="Map of screens and the errors reported on them">${parts.join('')}${key}</svg>
    <div class="chart-f">${esc(note)} An empty outline means nothing was reported for that screen — which
      may mean it works, or that nobody visited it, or that its errors never reach the reporter. This
      map shows where failures were seen, never where there are none.</div>
  </div>`
}
