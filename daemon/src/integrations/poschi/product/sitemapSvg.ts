// daemon/src/integrations/poschi/product/sitemapSvg.ts
//
// The product as a picture.
//
// ── What a sitemap has to be honest about ────────────────────────────────────
//
// Three different things could be drawn the same way and mean opposite things:
// a screen that exists, a screen somebody proposed, and a screen this analysis
// merely inferred. A diagram that renders them identically is worse than a
// list, because a picture reads as a survey of what IS.
//
// So every cell carries its origin, the legend states all three, and a proposed
// screen is drawn dashed and labelled. Nothing is drawn because a product like
// this usually has one.
//
// ── Colour is never the only carrier ─────────────────────────────────────────
//
// Role is shown by colour AND by the lane a screen sits in AND by a printed
// legend. A reader who is colour-blind, or who prints this in grey, still gets
// the grouping — and the grouping is the finding.

import type { PoschiSiteRouteInput } from '../ingest/errorSchema.js'
import type { DerivedRole } from '../sitemap/deriveSitemap.js'

export interface SiteCell {
  route: string
  name: string
  role: string
  /** Where this screen came from. Drawn differently for each. */
  origin: 'router' | 'proposed'
  /** Set on a proposed screen: what it would be for. */
  note?: string
}

/** Role → colour, and the words the legend prints. Kept together so the two
 *  cannot describe different things. */
const ROLE_STYLE: Record<string, { fill: string; stroke: string; label: string }> = {
  anonymous: { fill: '#E8F0E4', stroke: '#8A9E7A', label: 'Anyone' },
  client: { fill: '#E6EEF6', stroke: '#6E93B8', label: 'Client' },
  stylist: { fill: '#F2ECE2', stroke: '#B99B6B', label: 'Stylist' },
  provider: { fill: '#F2ECE2', stroke: '#B99B6B', label: 'Provider' },
  admin: { fill: '#EFE6EC', stroke: '#A3788F', label: 'Admin' },
  super_admin: { fill: '#EFE6EC', stroke: '#8A5F78', label: 'Super admin' },
  signed_in: { fill: '#ECECEC', stroke: '#9A9A9A', label: 'Signed in' },
  unknown: { fill: '#F4F4F4', stroke: '#C4C4C4', label: 'Not established' },
}

const styleFor = (role: string) => ROLE_STYLE[role] ?? ROLE_STYLE.unknown!

export function cellsFrom(
  sitemap: PoschiSiteRouteInput[],
  roles: Record<string, DerivedRole>,
  proposed: SiteCell[] = [],
): SiteCell[] {
  return [
    ...sitemap.map((s) => ({
      route: s.route,
      name: s.name,
      role: roles[s.route]?.role ?? 'unknown',
      origin: 'router' as const,
    })),
    ...proposed,
  ]
}

/** Group by role rather than by path. The question a reader has is who a screen
 *  is for; the path is how the router happens to spell it. */
function lanes(cells: SiteCell[]): Array<[string, SiteCell[]]> {
  const by = new Map<string, SiteCell[]>()
  for (const c of cells) {
    if (!by.has(c.role)) by.set(c.role, [])
    by.get(c.role)!.push(c)
  }
  // Widest audience first, which is also the order the error triage ranks by.
  const order = ['anonymous', 'client', 'stylist', 'provider', 'signed_in', 'admin', 'super_admin', 'unknown']
  return [...by.entries()].sort(
    (a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99),
  )
}

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Truncate to fit a box, with an ellipsis so a clipped name looks clipped. */
function fit(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`
}

export interface SiteMapSvgOptions {
  width?: number
  /** Printed under the title. The provenance line — which checkout, when. */
  source: string
}

/**
 * How tall this may be drawn, in viewBox units at the default width.
 *
 * ── Measured, not chosen ─────────────────────────────────────────────────────
 *
 * A map sheet renders the drawing 994px wide and gives it 451px above the band
 * pinned to its foot, so anything past an aspect of 0.454 runs underneath. At
 * 690 units wide that is 313 units of height, and the budget sits under it.
 *
 * It used to draw 482 — one fixed box size, one row at a time, unbounded in the
 * number of screens — and at 34 screens the sheet ran 166px past its page even
 * after the fitter had scaled it as small as it will go. The product report
 * printed 23 pages for 22 sheets, and the extra page carried no header and no
 * handling footer.
 *
 * The first attempt at this budget read 604px, which was measured on the sheet
 * while it was still overflowing: the band had been pushed down the page by the
 * very drawing being measured. A budget taken from a broken layout is the
 * layout's own opinion of itself.
 */
const MAX_H = 300

/**
 * Layouts, most readable first. The first that fits is the one drawn.
 *
 * Denser means narrower boxes, which means shorter labels — so this steps down
 * only as far as it has to, and a small product still gets the roomy version.
 * Nothing is ever dropped: a label that will not fit is cut with an ellipsis,
 * which is visible, and a map with fewer screens on it than the product has
 * would be a lie a picture tells very convincingly.
 */
const PAD = 10
const LANE_LABEL = 84

const LAYOUTS = [
  { boxW: 128, boxH: 30, gap: 7, laneGap: 20 },
  { boxW: 104, boxH: 28, gap: 6, laneGap: 17 },
  { boxW: 88, boxH: 28, gap: 6, laneGap: 16 },
  { boxW: 76, boxH: 26, gap: 5, laneGap: 14 },
  { boxW: 66, boxH: 24, gap: 5, laneGap: 12 },
] as const

type Layout = (typeof LAYOUTS)[number]

const perRowFor = (l: Layout, w: number, laneLabel: number, pad: number) =>
  Math.max(1, Math.floor((w - pad * 2 - laneLabel) / (l.boxW + l.gap)))

/** The height this layout would draw, without drawing it. */
function heightOf(
  l: Layout,
  groups: Array<[string, SiteCell[]]>,
  w: number,
  laneLabel: number,
  pad: number,
): number {
  const perRow = perRowFor(l, w, laneLabel, pad)
  let y = 30
  for (const [, group] of groups) {
    const rows = Math.ceil(group.length / perRow)
    y += rows * (l.boxH + l.gap) - l.gap + l.laneGap
  }
  return y + 30
}

/**
 * The map, split across as many sheets as it takes.
 *
 * ── Why splitting beats shrinking ────────────────────────────────────────────
 *
 * Squeezing 34 screens into the height one sheet allows means boxes narrow
 * enough to cut every label to about nine characters. "Client lookbook detail"
 * becomes "Client lo…", and a map whose labels are all prefixes has stopped
 * being a map — the reader can see the shape but not read the product.
 *
 * A lane is the unit that moves, because the lane IS the finding: who can reach
 * what. Splitting mid-lane would put half an audience on each of two sheets and
 * invite the reader to compare two halves as if they were wholes.
 *
 * Each sheet carries the whole legend, for the same reason each carries the
 * handling footer: a page that travels alone has to explain itself.
 */
export function siteMapPages(cells: SiteCell[], opts: SiteMapSvgOptions): string[] {
  const W = opts.width ?? 690
  const grouped = lanes(cells)
  if (grouped.length === 0) return [siteMapSvg(cells, opts)]

  const fits = (page: Array<[string, SiteCell[]]>) =>
    heightOf(LAYOUTS[0]!, page, W, LANE_LABEL, PAD) <= MAX_H

  const pages: Array<Array<[string, SiteCell[]]>> = []
  let page: Array<[string, SiteCell[]]> = []

  for (const lane of grouped) {
    // A lane that will not fit beside what is already here starts a sheet. One
    // that will not fit even alone stays alone and is drawn denser — stepping
    // the layout down for that sheet only, so one crowded audience does not
    // shrink the labels of every other.
    if (page.length > 0 && !fits([...page, lane])) {
      pages.push(page)
      page = []
    }
    page.push(lane)
  }
  if (page.length > 0) pages.push(page)

  return pages.map((p, i) => drawMap(p, {
    ...opts,
    total: cells.filter((c) => c.origin === 'router').length,
    continued: i > 0,
    anyProposed: cells.some((c) => c.origin === 'proposed'),
  }))
}

interface DrawOptions extends SiteMapSvgOptions {
  /** Screens in the whole product, which every sheet states — a sheet showing
   *  two lanes must not read as a product with two audiences. */
  total: number
  continued: boolean
  /** Whether the product has any proposed screen at all, so a sheet carrying
   *  none still says the dashed state exists and is unused. */
  anyProposed: boolean
}

/**
 * One sheet of the map.
 *
 * Laid out as lanes of boxes rather than a tree, because the router is flat:
 * drawing a hierarchy that the product does not have would be inventing
 * structure, and the flatness is itself worth seeing.
 */
function drawMap(grouped: Array<[string, SiteCell[]]>, opts: DrawOptions): string {
  const W = opts.width ?? 690

  // The roomiest layout that fits, or the densest there is. A single lane too
  // crowded for even that is drawn whole and over-tall rather than cut —
  // `poschiLayout.test.ts` is what says so, instead of a reader never knowing.
  const layout = LAYOUTS.find((l) => heightOf(l, grouped, W, LANE_LABEL, PAD) <= MAX_H)
    ?? LAYOUTS[LAYOUTS.length - 1]!
  const { boxW: BOX_W, boxH: BOX_H, gap: GAP, laneGap: LANE_GAP } = layout
  const perRow = perRowFor(layout, W, LANE_LABEL, PAD)

  // Labels are cut to the box rather than to a fixed count, so a denser layout
  // shortens them instead of overflowing them. The divisors are the measured
  // advance widths of the two faces at the sizes used below.
  const nameChars = Math.max(6, Math.floor((BOX_W - 12) / 5.6))
  const routeChars = Math.max(8, Math.floor((BOX_W - 12) / 4.6))

  let y = 30
  const parts: string[] = []

  for (const [role, group] of grouped) {
    const st = styleFor(role)
    const rows = Math.ceil(group.length / perRow)
    const laneH = rows * (BOX_H + GAP) - GAP

    parts.push(`<text x="${PAD}" y="${y + 11}" font-size="9" font-weight="600" fill="#3a3a3a">`
      + `${esc(st.label)}</text>`)
    parts.push(`<text x="${PAD}" y="${y + 23}" font-size="8" fill="#9a9a9a">`
      + `${group.length} screen${group.length === 1 ? '' : 's'}</text>`)

    group.forEach((c, i) => {
      const cx = PAD + LANE_LABEL + (i % perRow) * (BOX_W + GAP)
      const cy = y + Math.floor(i / perRow) * (BOX_H + GAP)
      const dashed = c.origin === 'proposed'
      parts.push(
        `<rect x="${cx}" y="${cy}" width="${BOX_W}" height="${BOX_H}" rx="3" `
        + `fill="${dashed ? '#FFFFFF' : st.fill}" stroke="${st.stroke}" stroke-width="${dashed ? 1 : 0.8}"`
        + `${dashed ? ' stroke-dasharray="3 2"' : ''} />`
        + `<text x="${cx + 6}" y="${cy + BOX_H * 0.4}" font-size="8.4" font-weight="600" fill="#2a2a2a">`
        + `${esc(fit(c.name, nameChars))}</text>`
        + `<text x="${cx + 6}" y="${cy + BOX_H * 0.77}" font-size="7" fill="#7a7a7a" font-family="monospace">`
        + `${esc(fit(c.route, routeChars))}</text>`,
      )
    })

    y += laneH + LANE_GAP
  }

  // ── Legend. Every state that can be drawn is named, including the one that
  // does not appear — a reader must be able to tell that nothing was proposed
  // from the legend rather than by counting dashes. Repeated on every sheet,
  // because a sheet that travels alone has to explain itself.
  const shown = grouped.reduce((n, [, g]) => n + g.length, 0)
  parts.push(`<line x1="${PAD}" y1="${y - 6}" x2="${W - PAD}" y2="${y - 6}" stroke="#e0e0e0" stroke-width="0.5" />`)
  parts.push(`<text x="${PAD}" y="${y + 8}" font-size="8" fill="#6b6b6b">`
    + `Solid = read from the router. Dashed = proposed in this report, not built`
    + `${opts.anyProposed ? '' : ' (none here)'}. Colour and lane show who can reach it.</text>`)
  parts.push(`<text x="${PAD}" y="${y + 20}" font-size="7.5" fill="#9a9a9a">${esc(opts.source)}</text>`)

  // The heading names what is on THIS sheet and what the product has, so a
  // sheet showing two audiences cannot be read as the whole map.
  const heading = shown === opts.total
    ? `Product map — ${opts.total} screens in the router`
    : `Product map${opts.continued ? ', continued' : ''} — ${shown} of ${opts.total} screens, `
      + `${grouped.map(([r]) => styleFor(r).label).join(' and ')}`

  return `<svg viewBox="0 0 ${W} ${y + 30}" xmlns="http://www.w3.org/2000/svg" role="img">`
    + `<text x="${PAD}" y="14" font-size="10" font-weight="600" fill="#2a2a2a">`
    + `${esc(heading)}</text>`
    + parts.join('') + '</svg>'
}

/**
 * The whole map on one drawing.
 *
 * Kept for callers that want a single picture regardless of height. The report
 * uses `siteMapPages`, which splits it so no sheet overflows.
 */
export function siteMapSvg(cells: SiteCell[], opts: SiteMapSvgOptions): string {
  const W = opts.width ?? 690
  if (cells.length === 0) {
    return `<svg viewBox="0 0 ${W} 80" xmlns="http://www.w3.org/2000/svg" role="img">`
      + `<text x="${PAD}" y="34" font-size="11" fill="#6b6b6b">No routes were read, so there is no `
      + `map to draw.</text>`
      + `<text x="${PAD}" y="52" font-size="9.5" fill="#9a9a9a">That is an absence of analysis, not `
      + `a product without screens.</text></svg>`
  }
  return drawMap(lanes(cells), {
    ...opts,
    total: cells.filter((c) => c.origin === 'router').length,
    continued: false,
    anyProposed: cells.some((c) => c.origin === 'proposed'),
  })
}
