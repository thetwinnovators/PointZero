// src/lib/pdf/generatePdf.js
//
// Browser-side PDF generation backing Flow.AI's `generate_pdf` tool.
// Dynamically imported from Chat.jsx so pdf-lib (a sizeable dep) stays out of
// the main bundle and is only fetched the first time a PDF is requested.

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const PAGE_W = 595.28 // A4 width in points
const PAGE_H = 841.89 // A4 height in points
const MARGIN = 56

// StandardFonts use WinAnsi encoding and THROW on characters they can't encode
// (em dashes, smart quotes, bullets, emoji, CJK). Map the common typographic
// characters to ASCII and drop anything else outside printable ASCII so a stray
// glyph from the model never blows up the whole document. Implemented with a
// numeric char-code map (not literal glyphs) to keep this file pure ASCII.
const CHAR_MAP = {
  0x2018: "'", 0x2019: "'", 0x201a: "'", 0x201b: "'", // single quotes
  0x201c: '"', 0x201d: '"', 0x201e: '"', // double quotes
  0x2013: '-', 0x2014: '-', // en / em dash
  0x2026: '...', // ellipsis
  0x00a0: ' ', 0x2007: ' ', 0x202f: ' ', // non-breaking spaces
  0x2022: '-', 0x25cf: '-', 0x25aa: '-', 0x2043: '-', // bullets
}

function toWinAnsi(text) {
  const str = String(text ?? '')
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    const mapped = CHAR_MAP[code]
    if (mapped !== undefined) { out += mapped; continue }
    // Keep tab (0x09), LF (0x0A), CR (0x0D) and printable ASCII (0x20-0x7E).
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code <= 0x7e)) {
      out += str[i]
    }
  }
  return out
}

/**
 * Build a simple multi-page PDF from a title + sections.
 *
 * @param {{ title?: string, sections?: Array<{ heading?: string, body?: string }> }} doc
 * @returns {Promise<Blob>} an application/pdf Blob ready to download
 */
export async function generatePdfBlob({ title, sections } = {}) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  pdf.setTitle(toWinAnsi(title || 'Document'))

  const maxW = PAGE_W - MARGIN * 2
  let page = pdf.addPage([PAGE_W, PAGE_H])
  let y = PAGE_H - MARGIN

  const newPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H])
    y = PAGE_H - MARGIN
  }

  // Draw a block of text, wrapping on word boundaries, honouring explicit
  // newlines, and paginating when we run off the bottom of the page.
  const draw = (text, { size = 11, fnt = font, color = rgb(0.1, 0.1, 0.13), after = 4 } = {}) => {
    const lineHeight = size * 1.35
    for (const para of toWinAnsi(text).split(/\n/)) {
      const words = para.split(/\s+/).filter(Boolean)
      if (words.length === 0) { y -= lineHeight; continue } // preserve blank lines
      let line = ''
      const flush = () => {
        if (y < MARGIN + lineHeight) newPage()
        if (line) page.drawText(line, { x: MARGIN, y, size, font: fnt, color })
        y -= lineHeight
        line = ''
      }
      for (const w of words) {
        const test = line ? `${line} ${w}` : w
        if (fnt.widthOfTextAtSize(test, size) > maxW && line) { flush(); line = w }
        else line = test
      }
      if (line) flush()
    }
    y -= after
  }

  draw(title || 'Document', { size: 22, fnt: bold, after: 16 })

  const list = Array.isArray(sections) ? sections : []
  if (list.length === 0) {
    draw('(No content provided.)', { size: 11, color: rgb(0.5, 0.5, 0.5) })
  } else {
    for (const s of list) {
      if (s?.heading) draw(s.heading, { size: 14, fnt: bold, after: 6 })
      if (s?.body) draw(s.body, { size: 11, after: 12 })
    }
  }

  const bytes = await pdf.save()
  return new Blob([bytes], { type: 'application/pdf' })
}
