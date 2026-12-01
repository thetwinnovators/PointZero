// src/pointzero/core/prdPdf.js
//
// The PRD as a file you can keep.
//
// Rendered here rather than through the browser's print dialog because the
// point is an artefact — something to reread next month and hand to whoever
// builds it. A print dialog produces whatever the page looked like, including
// the app's chrome and whatever the theme was.
//
// ── Deliberately plain ───────────────────────────────────────────────────────
//
// Two type sizes, one weight distinction, black on white. A PRD is read in
// order and acted on; there is nothing here for a colour to encode, and a
// styled document would only invite the reader to weigh sections by how they
// look. The one visual decision that carries meaning is that a section which
// recorded nothing is set in grey italic — so a gap is visible while skimming,
// which is when it matters.

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const PAGE = { w: 595.28, h: 841.89 }   // A4 portrait, points
const MARGIN = 56
const WIDTH = PAGE.w - MARGIN * 2

const INK = rgb(0.09, 0.1, 0.13)
const FAINT = rgb(0.45, 0.47, 0.52)
const RULE = rgb(0.85, 0.86, 0.88)

/** pdf-lib's standard fonts are WinAnsi, so anything outside it throws at draw
 *  time rather than at build time. Substituted rather than dropped: a missing
 *  character is a hole in a sentence, and an em dash silently vanishing is
 *  worse than one that became a hyphen. */
function toWinAnsi(text) {
  return String(text ?? '')
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[•●]/g, '-')
    // Anything still outside the printable Latin-1 range becomes a question
    // mark, which is visible. Dropping it would leave a sentence that reads
    // as though a word was never written.
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
}

function wrap(text, font, size, maxWidth) {
  const out = []
  for (const para of String(text).split('\n')) {
    if (!para.trim()) { out.push(''); continue }
    let line = ''
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(next, size) <= maxWidth) { line = next; continue }
      if (line) out.push(line)
      // A single word longer than the line still has to land somewhere.
      line = font.widthOfTextAtSize(word, size) <= maxWidth ? word : word.slice(0, 80)
    }
    if (line) out.push(line)
  }
  return out
}

/**
 * Markdown to PDF, for the subset `buildPrdMarkdown` emits.
 *
 * Not a markdown renderer: it handles exactly the constructs that function
 * produces — h1, h2, h3, bullets, numbered steps, blockquote, rule, and the
 * italic "not recorded" line. Anything wider would be a parser to maintain for
 * input we control.
 */
export async function renderPrdPdf(markdown, { title = 'Product Requirements' } = {}) {
  const doc = await PDFDocument.create()
  const body = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique)

  doc.setTitle(title)
  doc.setProducer('PointZero')
  doc.setCreationDate(new Date())

  let page = doc.addPage([PAGE.w, PAGE.h])
  let y = PAGE.h - MARGIN

  const room = (needed) => {
    if (y - needed >= MARGIN) return
    page = doc.addPage([PAGE.w, PAGE.h])
    y = PAGE.h - MARGIN
  }

  const draw = (text, { font = body, size = 10.5, colour = INK, indent = 0, gap = 4 } = {}) => {
    const lines = wrap(toWinAnsi(text), font, size, WIDTH - indent)
    for (const line of lines) {
      room(size + gap)
      if (line) page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color: colour })
      y -= size + gap
    }
  }

  for (const raw of String(markdown).split('\n')) {
    const line = raw.trimEnd()

    if (!line) { y -= 5; continue }

    if (line === '---') {
      room(14)
      page.drawLine({
        start: { x: MARGIN, y: y - 6 }, end: { x: PAGE.w - MARGIN, y: y - 6 },
        thickness: 0.6, color: RULE,
      })
      y -= 16
      continue
    }

    if (line.startsWith('### ')) { y -= 4; draw(line.slice(4), { font: bold, size: 11 }); continue }
    if (line.startsWith('## ')) { y -= 10; draw(line.slice(3), { font: bold, size: 13, gap: 6 }); continue }
    if (line.startsWith('# ')) { draw(line.slice(2), { font: bold, size: 20, gap: 8 }); continue }

    if (line.startsWith('> ')) {
      draw(line.slice(2), { font: italic, size: 9.5, colour: FAINT, indent: 10 })
      continue
    }

    // The "not recorded" marker. Grey italic so a gap is visible at a skim,
    // which is the only moment it can still change what you do.
    if (/^_.*_$/.test(line)) {
      draw(line.replace(/^_|_$/g, ''), { font: italic, size: 9.5, colour: FAINT })
      continue
    }

    if (line.startsWith('- ')) {
      draw(`•  ${stripEmphasis(line.slice(2))}`, { indent: 10 })
      continue
    }

    const numbered = line.match(/^(\d+)\.\s+(.*)$/)
    if (numbered) { draw(`${numbered[1]}.  ${stripEmphasis(numbered[2])}`, { indent: 10 }); continue }

    // A whole line that is only bold — the "Product Requirements Document"
    // strapline and the score line.
    if (/^\*\*.*\*\*$/.test(line)) { draw(stripEmphasis(line), { font: bold, size: 11 }); continue }

    draw(stripEmphasis(line))
  }

  return doc.save()
}

/** Inline `**bold**` is flattened rather than rendered: mixing fonts mid-line
 *  needs per-run measurement, and the emphasis carries no meaning a PRD reader
 *  depends on. Dropping the markers beats printing them. */
function stripEmphasis(s) {
  return String(s).replace(/\*\*(.+?)\*\*/g, '$1').replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '$1')
}
