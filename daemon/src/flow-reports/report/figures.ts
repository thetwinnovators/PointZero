// daemon/src/flow-reports/report/figures.ts
//
// The icon set. One glyph per section.
//
// ── Why this file is only icons ──────────────────────────────────────────────
//
// It began as a set of hand-drawn charts — a dial, a stacked bar, a ranking.
// Those are in `charts.ts` now, drawn by ECharts, and the hand-drawn ones are
// gone rather than kept beside them. Two implementations of "what colour is a
// score of 61" is the drift this codebase keeps paying for; one of them is
// always the one that did not get updated.
//
// Icons stay hand-drawn because a charting library has nothing to say about
// them, and because ten glyphs on one grid at one stroke weight look like a set
// in a way ten downloads never do.

import { ACCENT_ON_LIGHT } from '../brand.js'

/** Drawn on a 24-unit grid, single stroke, no fills. */
const GLYPHS: Record<string, string> = {
  error_log: 'M12 3 2 21h20L12 3Zm0 6v5m0 3.2v.1',
  product_intel: 'M4 20V9m5 11V4m5 16v-7m5 7V7',
  engineering_quality: 'M8 17 3 12l5-5m8 0 5 5-5 5m-2-13-4 16',
  monetization: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  seo: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 5 5',
  marketplace_health: 'M3 9h18l-2 11H5L3 9Zm4 0V6a5 5 0 0 1 10 0v3',
  role_journeys: 'M4 20a5 5 0 0 1 10 0M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8 16a5 5 0 0 0-3-4.6',
  accessibility: 'M12 2.5a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2ZM4.5 8.2h15M12 7.5v6m0 0-3.2 8m3.2-8 3.2 8',
  competitive_gaps: 'M4 12h6m4 0h6M9 7l-5 5 5 5m6-10 5 5-5 5',
  compliance: 'M12 2 4 6v6c0 5 3.4 8.9 8 10 4.6-1.1 8-5 8-10V6l-8-4Zm-3 9 2.5 2.5L16 9',
  security_qa: 'M5 11V8a7 7 0 0 1 14 0v3M4 11h16v10H4V11Zm8 4v3',

  // ── Not section names ──
  //
  // The three above the line are one per report section. These three are marks
  // used inside a document — beside a wedge, a thing to settle, a test that
  // says a step is done — and they are here rather than fetched because these
  // documents render in a headless browser with no network, where an icon font
  // from a CDN prints as an empty box.
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.3-4.3',
  check: 'm20 6-11 11-5-5',
}

/** Empty string for an unknown name, so a caller can interpolate it without
 *  checking and get nothing rather than a broken glyph. */
export function icon(name: string, sizeMm = 4.6, colour = ACCENT_ON_LIGHT): string {
  const d = GLYPHS[name]
  if (!d) return ''
  return `<svg viewBox="0 0 24 24" width="${sizeMm}mm" height="${sizeMm}mm" fill="none"
    stroke="${colour}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true"><path d="${d}"/></svg>`
}
