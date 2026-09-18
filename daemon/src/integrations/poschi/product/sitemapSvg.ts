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
  anonymous: { fill: '#E8F0E4', stroke: '#7CAF6C', label: 'Anyone' },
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
 * The sitemap.
 *
 * Laid out as lanes of boxes rather than a tree, because the router is flat:
 * drawing a hierarchy that the product does not have would be inventing
 * structure, and the flatness is itself worth seeing.
 */
export function siteMapSvg(cells: SiteCell[], opts: SiteMapSvgOptions): string {
  const W = opts.width ?? 690
  const PAD = 10
  const BOX_W = 128
  const BOX_H = 30
  const GAP = 7
  const LANE_LABEL = 84

  const perRow = Math.max(1, Math.floor((W - PAD * 2 - LANE_LABEL) / (BOX_W + GAP)))
  const grouped = lanes(cells)

  let y = 30
  const parts: string[] = []

  if (cells.length === 0) {
    return `<svg viewBox="0 0 ${W} 80" xmlns="http://www.w3.org/2000/svg" role="img">`
      + `<text x="${PAD}" y="34" font-size="11" fill="#6b6b6b">No routes were read, so there is no `
      + `map to draw.</text>`
      + `<text x="${PAD}" y="52" font-size="9.5" fill="#9a9a9a">That is an absence of analysis, not `
      + `a product without screens.</text></svg>`
  }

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
        + `<text x="${cx + 6}" y="${cy + 12}" font-size="8.4" font-weight="600" fill="#2a2a2a">`
        + `${esc(fit(c.name, 21))}</text>`
        + `<text x="${cx + 6}" y="${cy + 23}" font-size="7" fill="#7a7a7a" font-family="monospace">`
        + `${esc(fit(c.route, 25))}</text>`,
      )
    })

    y += laneH + 20
  }

  // ── Legend. Every state that can be drawn is named, including the one that
  // does not appear — a reader must be able to tell that nothing was proposed
  // from the legend rather than by counting dashes.
  const hasProposed = cells.some((c) => c.origin === 'proposed')
  parts.push(`<line x1="${PAD}" y1="${y - 6}" x2="${W - PAD}" y2="${y - 6}" stroke="#e0e0e0" stroke-width="0.5" />`)
  parts.push(`<text x="${PAD}" y="${y + 8}" font-size="8" fill="#6b6b6b">`
    + `Solid = read from the router. Dashed = proposed in this report, not built`
    + `${hasProposed ? '' : ' (none here)'}. Colour and lane show who can reach it.</text>`)
  parts.push(`<text x="${PAD}" y="${y + 20}" font-size="7.5" fill="#9a9a9a">${esc(opts.source)}</text>`)

  return `<svg viewBox="0 0 ${W} ${y + 30}" xmlns="http://www.w3.org/2000/svg" role="img">`
    + `<text x="${PAD}" y="14" font-size="10" font-weight="600" fill="#2a2a2a">`
    + `Product map — ${cells.filter((c) => c.origin === 'router').length} screens in the router</text>`
    + parts.join('') + '</svg>'
}
