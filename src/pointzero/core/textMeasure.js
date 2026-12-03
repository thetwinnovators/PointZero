// src/pointzero/core/textMeasure.js
//
// Glyph measurement and greedy line wrapping, shared by the exporters that
// have to lay text out themselves — SVG (no flow layout at all) and PPTX
// (PowerPoint wraps, but slide pagination has to be decided before it does).

let ctx2d

/**
 * Width of `str` in px. Uses real font metrics via canvas when a DOM is
 * available and a calibrated estimate when it isn't, so exporters can run
 * headless (tests, node scripts) without throwing.
 */
export function measure(str, f, spacing = 0) {
  if (ctx2d === undefined) {
    try { ctx2d = document.createElement('canvas').getContext('2d') } catch { ctx2d = null }
  }
  const extra = spacing * String(str).length
  if (ctx2d) { ctx2d.font = f; return ctx2d.measureText(str).width + extra }
  const size = parseFloat(String(f).match(/(\d+(?:\.\d+)?)px/)?.[1] ?? '12')
  const bold = /\b[67]00\b/.test(String(f))
  return String(str).length * size * (bold ? 0.56 : 0.52) + extra
}

/** The app's two families as the browser knows them (self-hosted, design/tokens.css). */
export const BODY_FAMILY = '"Hanken Grotesk Variable", sans-serif'
export const HEADING_FAMILY = '"Public Sans Variable", sans-serif'

/** CSS font shorthand, the form `measure` expects. */
export const fontOf = ({ size = 12, weight = 400, italic = false, family = BODY_FAMILY } = {}) =>
  `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`

/**
 * Greedy wrap into lines that fit `restW`. `firstW` narrows the first line so
 * it can share space with something beside it (a bold lead-in, an icon).
 * A single token wider than the column is hard-broken rather than overflowing.
 */
export function wrapLines(text, restW, f, spacing = 0, firstW = restW) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean)
  const lines = []
  let cur = ''
  const limit = () => (lines.length ? restW : firstW)
  for (let word of words) {
    while (measure(word, f, spacing) > restW && word.length > 1) {
      let cut = word.length
      while (cut > 1 && measure(word.slice(0, cut), f, spacing) > restW) cut--
      if (cur) { lines.push(cur); cur = '' }
      lines.push(word.slice(0, cut))
      word = word.slice(cut)
    }
    const next = cur ? `${cur} ${word}` : word
    if (cur && measure(next, f, spacing) > limit()) { lines.push(cur); cur = word }
    else cur = next
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

/** Number of lines `text` needs at the given width — pagination's basic unit. */
export const lineCount = (text, w, f, spacing = 0) => wrapLines(text, w, f, spacing).length
