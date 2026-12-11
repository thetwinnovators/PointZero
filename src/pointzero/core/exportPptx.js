// src/pointzero/core/exportPptx.js
//
// PowerPoint export of a PointZero report.
//
// The deck is built from the SAME markdown the PDF export uses, so the two can
// never disagree about what the report contains. What differs is shape: a PDF
// is one long page, a deck is a sequence of fixed frames, so everything here is
// about pagination — measuring each block and deciding where a slide ends.
//
// Slides follow the PointZero brand: white canvas, a white content card with a
// hairline border, a teal spine (red, green or blue-teal for the few sections
// that carry a signal), all text 231F20 in Hanken Grotesk (headings and the score in Public Sans), emphasis from size, weight
// and teal only. The cover alone is 002F35 with white text.

import {
  SLIDE_W, SLIDE_H, shape, textBox, table, para, slideXml, packPptx, ptToPx, FACE,
} from './pptx/ooxml.js'
import { wrapLines, fontOf, HEADING_FAMILY } from './textMeasure.js'
import publicSansUrl from '../brand/fonts/public-sans-regular.fntdata?url'
import hankenGroteskUrl from '../brand/fonts/hanken-grotesk-regular.fntdata?url'
import { computeVerdict, wedgeLabel } from './shared.js'
import { provisional } from './assumptions.js'
import { unreviewedLabel } from './review.js'

const C = {
  ink: '#231F20', line: '#EBEBEB', bg: '#FFFFFF', card: '#FFFFFF', panel: '#E8F6F7', chip: '#F3F2F4',
  teal: '#006E74', cover: '#002F35', coverRule: '#4D9A9E', white: '#FFFFFF',
  anti: '#F92C1F', fut: '#0097AC', verd: '#007C3C', research: '#005974',
}

/** Which spine colour a section carries. Falls through to teal. */
function accentFor(title) {
  const t = String(title).toLowerCase()
  if (/anti-goal|guardrail/.test(t)) return C.anti
  if (/futures wheel|consequence/.test(t)) return C.fut
  if (/verdict|discovery verdict/.test(t)) return C.verd
  if (/competitive|research|market/.test(t)) return C.research
  if (/pain|risk|detract/.test(t)) return C.anti
  return C.teal
}

// ── geometry ───────────────────────────────────────────────────────────────

const PAD_X = 48
const CARD = { x: PAD_X, y: 118, w: SLIDE_W - PAD_X * 2, h: SLIDE_H - 118 - 56 }
const BODY = { x: CARD.x + 30, y: CARD.y + 26, w: CARD.w - 60, h: CARD.h - 52 }

// ── markdown → blocks ──────────────────────────────────────────────────────

const stripMd = (s) => String(s ?? '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
  .replace(/_(.+?)_/g, '$1')
  .replace(/`(.+?)`/g, '$1')
  .replace(/\[(.+?)\]\((.+?)\)/g, '$1')
  .trim()

/** Emphasis stripped but spacing preserved — trimming each fragment welds the
 *  runs together ("Composite Score:72 / 100"), since the space that separated
 *  them lives at the edge of a neighbouring fragment. */
const softMd = (s) => String(s ?? '')
  .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
  .replace(/_(.+?)_/g, '$1')
  .replace(/`(.+?)`/g, '$1')
  .replace(/\[(.+?)\]\((.+?)\)/g, '$1')
  .replace(/\s+/g, ' ')

/** `**bold** rest` → styled runs; the lead-in label keeps its emphasis as teal. */
function runsOf(text, base = {}) {
  const out = []
  const re = /\*\*(.+?)\*\*/g
  let last = 0, m
  const src = String(text ?? '')
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ ...base, t: softMd(src.slice(last, m.index)) })
    out.push({ ...base, t: softMd(m[1]).trim(), color: C.teal })
    last = m.index + m[0].length
  }
  if (last < src.length) out.push({ ...base, t: softMd(src.slice(last)) })
  if (out.length) {
    out[0].t = out[0].t.replace(/^\s+/, '')
    out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, '')
  }
  return out.filter((rn) => rn.t !== '')
}

const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l)
const cellsOf = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
const isDivider = (cells) => cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')

/** Report markdown → a flat block list the paginator can measure. */
export function parseBlocks(md) {
  const lines = String(md ?? '').split(/\r?\n/)
  const out = []
  let para = [], fence = null

  const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join(' ') }); para = [] } }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const l = raw.trim()

    if (/^```/.test(l)) {
      if (fence) { out.push({ t: 'code', lines: fence }); fence = null }
      else { flush(); fence = [] }
      continue
    }
    if (fence) { fence.push(raw.replace(/\t/g, '  ')); continue }

    if (isTableRow(l)) {
      flush()
      const rows = []
      while (i < lines.length && isTableRow(lines[i].trim())) { rows.push(cellsOf(lines[i])); i++ }
      i--
      const body = rows.filter((rr) => !isDivider(rr))
      if (body.length) out.push({ t: 'table', header: body[0], rows: body.slice(1) })
      continue
    }

    if (!l) { flush(); continue }

    const h = l.match(/^(#{1,6})\s+(.*)$/)
    if (h) { flush(); out.push({ t: `h${h[1].length}`, text: h[2] }); continue }

    const q = l.match(/^>\s?(.*)$/)
    if (q) { flush(); out.push({ t: 'quote', text: q[1] }); continue }

    const li = raw.match(/^(\s*)[-*]\s+(.*)$/)
    if (li) { flush(); out.push({ t: 'li', text: li[2], depth: Math.min(2, Math.floor(li[1].length / 2)) }); continue }

    const num = raw.match(/^(\s*)(\d+)\.\s+(.*)$/)
    if (num) { flush(); out.push({ t: 'num', text: num[3], depth: Math.min(2, Math.floor(num[1].length / 2)) }); continue }

    // An intent-ladder rung is one line, one rung. Folded into a paragraph with
    // its neighbours the ladder reads as a single run-on sentence and the
    // structure the exercise exists to show is lost.
    const rung = l.match(/^(L\d)\s*[—–-]\s*([^│|]*)[│|]\s*(.+)$/)
    if (rung) {
      flush()
      out.push({ t: 'rung', lead: `${rung[1]} — ${rung[2].trim()}`, text: rung[3].trim() })
      continue
    }

    // A line opening with a bold label is its own statement, not a continuation.
    // The report header emits "**Composite Score:** …", "**Verdict:** …" and
    // "**Wedge:** …" on consecutive lines; markdown would fold all three into
    // one paragraph, which on a slide reads as a single run-on sentence.
    if (/^\*\*[^*]+\*\*/.test(l)) flush()
    para.push(l)
  }
  flush()
  if (fence) out.push({ t: 'code', lines: fence })
  return out
}

// ── measurement ────────────────────────────────────────────────────────────

const STYLE = {
  // Headings are teal and larger; the deck has no bold, so size and colour
  // carry the hierarchy. `head` only selects the heavier measuring weight.
  h3:    { size: 16,   head: true,  color: C.teal, after: 7,  before: 12, lh: 1.3 },
  h4:    { size: 13.5, head: true,  color: C.teal, after: 5,  before: 9,  lh: 1.3 },
  h5:    { size: 12.5, head: true,  color: C.teal, after: 4,  before: 7,  lh: 1.3 },
  p:     { size: 12,   head: false, color: C.ink,  after: 9,  before: 0,  lh: 1.4 },
  li:    { size: 12,   head: false, color: C.ink,  after: 5,  before: 0,  lh: 1.35 },
  num:   { size: 12,   head: false, color: C.ink,  after: 5,  before: 0,  lh: 1.35 },
  quote: { size: 13,   head: false, color: C.ink,  after: 10, before: 2,  lh: 1.4 },
  code:  { size: 10,   head: false, color: C.ink,  after: 10, before: 2,  lh: 1.35 },
  rung:  { size: 11.5, head: false, color: C.ink,  after: 5,  before: 0,  lh: 1.35 },
}
const styleOf = (b) => STYLE[b.t] ?? (b.t === 'h2' || b.t === 'h1' ? STYLE.h3 : STYLE.p)
const indentPx = (b) => (b.t === 'li' || b.t === 'num' ? 20 + (b.depth ?? 0) * 22 : 0)

/** Height a block will consume at width `w`. Tables measure their tallest cell
 *  per row, since PowerPoint grows rows to fit. */
function blockHeight(b, w) {
  if (b.t === 'table') return tableRowHeights(b, w).reduce((a, x) => a + x, 0) + 14
  const st = styleOf(b)
  // before/after are emitted as points; everything here is px, so convert.
  const gaps = ptToPx(st.after) + ptToPx(st.before)
  if (b.t === 'code') return b.lines.length * ptToPx(st.size) * st.lh + gaps
  const f = fontOf({ size: ptToPx(st.size), weight: st.head ? 600 : 400, ...(st.head ? { family: HEADING_FAMILY } : {}) })
  const src = b.t === 'rung' ? `${b.lead}   ${b.text}` : stripMd(b.text)
  const lines = wrapLines(src, w - indentPx(b), f).length
  return lines * ptToPx(st.size) * st.lh + gaps
}

function tableCols(b) {
  const cols = b.header.length
  const weight = b.header.map((_, ci) =>
    Math.max(String(b.header[ci] ?? '').length, ...b.rows.map((r) => String(r[ci] ?? '').length)))
  const total = weight.reduce((a, x) => a + x, 0) || cols
  // Clamp so one verbose column cannot squeeze the rest to nothing.
  return weight.map((x) => Math.min(0.5, Math.max(0.13, x / total)))
}

function tableRowHeights(b, w) {
  const share = tableCols(b, w)
  const f = fontOf({ size: ptToPx(10), weight: 400 })
  const rowH = (cells) => Math.max(26, 12 + Math.max(...share.map((s, ci) =>
    wrapLines(stripMd(cells[ci] ?? ''), share[ci] * w - 16, f).length)) * ptToPx(10) * 1.25)
  return [rowH(b.header), ...b.rows.map(rowH)]
}

// ── slide rendering ────────────────────────────────────────────────────────

function chrome(id, { eyebrow, title, accent, footL, footR, cardH = CARD.h }) {
  // The card is sized to what it holds, floored so a one-line slide still reads
  // as a panel and capped at the frame. A fixed-height card on a short slide
  // leaves a large empty white box that looks like content failed to render.
  const h = Math.min(CARD.h, Math.max(150, cardH))
  const s = []
  s.push(shape(id(), { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H, fill: C.bg }))
  s.push(shape(id(), { x: CARD.x, y: CARD.y, w: 8, h, fill: accent }))
  s.push(shape(id(), { x: CARD.x + 5, y: CARD.y, w: CARD.w - 5, h, fill: C.card, stroke: C.line }))
  if (eyebrow) {
    s.push(textBox(id(), {
      x: PAD_X + 4, y: 44, w: SLIDE_W - PAD_X * 2, h: 20,
      paras: [para([{ t: eyebrow.toUpperCase(), color: C.teal }], { size: 10, after: 0, lh: 1.2 })],
    }))
  }
  s.push(textBox(id(), {
    x: PAD_X + 4, y: 62, w: SLIDE_W - PAD_X * 2 - 90, h: 46,
    paras: [para([{ t: title, color: C.ink }], { size: 22, after: 0, lh: 1.15, heading: true })],
  }))
  s.push(textBox(id(), {
    x: PAD_X + 4, y: SLIDE_H - 46, w: SLIDE_W - PAD_X * 2 - 60, h: 20,
    paras: [para([{ t: footL, color: C.ink }], { size: 9, after: 0, lh: 1.2 })],
  }))
  s.push(textBox(id(), {
    x: SLIDE_W - PAD_X - 60, y: SLIDE_H - 46, w: 56, h: 20,
    paras: [para([{ t: footR, color: C.ink }], { size: 9, after: 0, lh: 1.2, align: 'r' })],
  }))
  return s
}

/** Render measured blocks into shapes inside the content card. */
function renderBlocks(id, blocks, accent) {
  const shapes = []
  let y = BODY.y
  // Consecutive text blocks share one text box: PowerPoint then reflows them
  // itself, so a wrapping estimate that is a line out cannot make paragraphs
  // collide. Only tables and quotes are positioned from our own measurement.
  let run = []

  const flushRun = () => {
    if (!run.length) return
    shapes.push(textBox(id(), { x: BODY.x, y: run[0].y, w: BODY.w, h: y - run[0].y + 4, paras: run.map((r) => r.p) }))
    run = []
    y += 6                           // slack, in case the run laid out taller
  }

  for (const b of blocks) {
    const h = blockHeight(b, BODY.w)

    if (b.t === 'table') {
      flushRun()
      const share = tableCols(b, BODY.w)
      shapes.push(table(id(), {
        x: BODY.x, y: y + 4, w: BODY.w, cols: share,
        rows: [b.header.map(stripMd), ...b.rows.map((r) => r.map(stripMd))],
        headFill: C.panel,
      }))
      y += h
      continue
    }

    if (b.t === 'quote') {
      flushRun()
      shapes.push(shape(id(), { x: BODY.x, y: y + 2, w: 3, h: h - 10, fill: accent }))
      shapes.push(textBox(id(), {
        x: BODY.x + 12, y, w: BODY.w - 12, h,
        paras: [para(runsOf(b.text, { color: C.ink }), { size: 13, lh: 1.4, after: 0 })],
      }))
      y += h
      continue
    }

    const st = styleOf(b)
    // Code sits on a block background, in Hanken Grotesk like all data (typeface correction §2).
    if (b.t === 'code') shapes.push(shape(id(), { x: BODY.x - 6, y: y + ptToPx(st.before) - 4, w: BODY.w + 12, h: h - ptToPx(st.after) - ptToPx(st.before) + 8, fill: C.chip, stroke: C.chip }))
    const p = b.t === 'code'
      ? b.lines.map((ln) => para([{ t: ln, color: C.ink }], { size: st.size, lh: st.lh, after: 0 }))
      : b.t === 'rung'
        ? [para([{ t: b.lead, color: C.teal }, { t: `   ${b.text}`, color: st.color }],
          { size: st.size, lh: st.lh, after: st.after })]
        : [para(runsOf(b.text, { color: st.color }), {
        size: st.size, color: st.color, lh: st.lh, heading: st.head,
        after: st.after, before: st.before,
        bullet: b.t === 'li' ? (b.depth ? 'sub' : true) : b.t === 'num' ? 'num' : undefined,
        indent: b.t === 'li' || b.t === 'num' ? (b.depth ?? 0) : 0,
      })]
    for (const one of p) run.push({ y, p: one })
    y += h
  }
  flushRun()
  return { shapes, used: y - BODY.y }
}

// ── deck composition ───────────────────────────────────────────────────────

const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1).trim()}…` : String(s ?? ''))

function coverSlide(id, item, stamp) {
  const title = item.conceptTitle || item.title || 'Untitled idea'
  const v = item.verdict ? { verdict: item.verdict, rationale: item.verdictRationale ?? '' } : computeVerdict(item)
  const s = []
  s.push(shape(id(), { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H, fill: C.cover }))
  s.push(shape(id(), { x: 0, y: 0, w: SLIDE_W, h: 6, fill: C.coverRule }))
  s.push(textBox(id(), {
    x: 80, y: 150, w: SLIDE_W - 300, h: 24,
    paras: [para([{ t: 'POINTZERO · POINTZERO', color: C.white }], { size: 12, lh: 1.2, after: 0 })],
  }))
  s.push(textBox(id(), {
    x: 80, y: 186, w: SLIDE_W - 240, h: 130,
    paras: [para([{ t: title, color: C.white }], { size: 40, lh: 1.1, after: 0, heading: true })],
  }))
  if (item.problemStatement) {
    s.push(textBox(id(), {
      x: 80, y: 330, w: 760, h: 110,
      paras: [para([{ t: clip(stripMd(item.problemStatement), 320), color: C.white }], { size: 14, lh: 1.5, after: 0 })],
    }))
  }

  // Verdict / score strip
  let x = 80
  const chipRow = []
  if (v?.verdict) chipRow.push({ label: 'Verdict', value: provisional(item) ? `${v.verdict} (provisional)` : v.verdict, tone: C.verd })
  if (unreviewedLabel(item)) chipRow.push({ label: 'Review', value: 'Contains unreviewed content', tone: C.verd })
  if (item.compositeScore != null) chipRow.push({ label: 'Score', value: `${item.compositeScore} / 100`, tone: C.teal })
  if (item.wedge) chipRow.push({ label: 'Wedge', value: wedgeLabel(item.wedge), tone: C.research })
  for (const cch of chipRow) {
    const w = Math.max(190, 26 + cch.value.length * 9)
    s.push(shape(id(), { x, y: 470, w, h: 62, fill: C.card, stroke: C.line }))
    s.push(textBox(id(), {
      x: x + 14, y: 478, w: w - 24, h: 48,
      paras: [
        para([{ t: cch.label.toUpperCase(), color: C.ink }], { size: 9, lh: 1.2, after: 3 }),
        para([{ t: cch.value, color: cch.tone }], { size: 15, lh: 1.2, after: 0, heading: cch.label === 'Score' }),
      ],
    }))
    x += w + 14
  }

  s.push(textBox(id(), {
    x: 80, y: SLIDE_H - 62, w: SLIDE_W - 160, h: 22,
    paras: [para([{ t: `Generated ${stamp}`, color: C.white }], { size: 9.5, lh: 1.2, after: 0 })],
  }))
  return slideXml(s)
}

function contentsSlide(id, item, titles, stamp) {
  const s = chrome(id, {
    eyebrow: 'Contents', title: 'What this deck covers', accent: C.teal,
    footL: item.conceptTitle || item.title, footR: '2',
  })
  const half = Math.ceil(titles.length / 2)
  const cols = [titles.slice(0, half), titles.slice(half)]
  cols.forEach((col, ci) => {
    if (!col.length) return
    s.push(textBox(id(), {
      x: BODY.x + ci * (BODY.w / 2), y: BODY.y, w: BODY.w / 2 - 20, h: BODY.h,
      paras: col.map((t, i) => para(
        [{ t: `${String(ci * half + i + 1).padStart(2, '0')}   `, color: C.teal }, { t, color: C.ink }],
        { size: 12.5, lh: 1.35, after: 9 })),
    }))
  })
  s.push(textBox(id(), {
    x: BODY.x, y: BODY.y + BODY.h - 26, w: BODY.w, h: 22,
    paras: [para([{ t: `Generated ${stamp}`, color: C.ink }], { size: 9, lh: 1.2, after: 0 })],
  }))
  return slideXml(s)
}

/**
 * Split one report section into slides.
 * A sub-heading starts a fresh slide when the current one is already
 * substantially used — that keeps a topic whole without leaving near-empty
 * slides behind every minor heading.
 */
function paginate(blocks) {
  const pages = []
  let page = [], used = 0
  const push = () => { if (page.length) { pages.push(page); page = []; used = 0 } }

  for (const b of blocks) {
    const h = blockHeight(b, BODY.w)

    // A major sub-heading near the foot of a full slide starts a new one, so a
    // topic never opens on the last line of a frame. Only h3 — breaking on
    // every h4/h5 too turned a 50k report into 66 mostly-empty slides.
    if (b.t === 'h3' && used > BODY.h * 0.55) push()
    if (used + h > BODY.h && page.length) push()

    // A table taller than a whole slide is split across slides, header repeated
    // on each — the alternative is a table running off the bottom of the frame.
    if (b.t === 'table' && h > BODY.h) {
      const heights = tableRowHeights(b, BODY.w)
      const room = () => BODY.h - heights[0] - 14
      let chunk = [], budget = room()
      for (const [i, row] of b.rows.entries()) {
        const rh = heights[i + 1]
        if (rh > budget && chunk.length) { pages.push([{ ...b, rows: chunk }]); chunk = []; budget = room() }
        chunk.push(row); budget -= rh
      }
      if (chunk.length) { page = [{ ...b, rows: chunk }]; used = room() - budget }
      continue
    }

    page.push(b); used += h
  }
  push()
  return pages
}

/** Sections of the report, in document order, each with its own blocks. */
function sectionsOf(md) {
  const blocks = parseBlocks(md)
  const out = []
  let cur = null
  for (const b of blocks) {
    if (b.t === 'h1') continue                       // the cover already carries it
    if (b.t === 'h2') { cur = { title: stripMd(b.text), blocks: [] }; out.push(cur); continue }
    if (!cur) { cur = { title: 'Overview', blocks: [] }; out.push(cur) }
    cur.blocks.push(b)
  }
  return out.filter((s) => s.blocks.length)
}

/**
 * Build the deck.
 * @param {object} item — the PointZero item.
 * @param {string} markdown — report markdown (the PDF export's own source).
 */
/**
 * The deck's two faces, to embed (typeface correction, 2026-12-02): static
 * Regular, Latin, built by scripts/pointzero/build-pptx-fonts.mjs. Fetched when
 * a deck is made, so the page itself does not carry them.
 */
export async function loadDeckFonts() {
  const get = async (url) => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`Could not load a deck font (${r.status})`)
    return new Uint8Array(await r.arrayBuffer())
  }
  const [ps, hg] = await Promise.all([get(publicSansUrl), get(hankenGroteskUrl)])
  return [{ typeface: FACE.heading, bytes: ps }, { typeface: FACE.body, bytes: hg }]
}

/** `fonts` defaults to loadDeckFonts(); tests pass the bytes. */
/**
 * A deck from markdown with its own cover (the client proposal, user 2026-12-10).
 * The pages are the report deck's: a section per "## " heading, paginated the
 * same way. `cover` is { kicker, title, lead, facts: [{ label, value }] };
 * `accent` colours the cover and each page's spine.
 */
export async function buildDeckPptx({ cover, markdown, accent = C.teal, eyebrow = '', footL = '', title = 'Presentation', author = 'PointZero', fonts } = {}) {
  let nextId = 100
  const id = () => ++nextId
  const c = []
  c.push(shape(id(), { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H, fill: accent }))
  if (cover?.kicker) c.push(textBox(id(), { x: 80, y: 120, w: SLIDE_W - 160, h: 26, paras: [para([{ t: String(cover.kicker).toUpperCase(), color: C.white }], { size: 12, lh: 1.2, after: 0 })] }))
  c.push(textBox(id(), { x: 80, y: 156, w: SLIDE_W - 240, h: 170, paras: [para([{ t: clip(cover?.title ?? title, 140), color: C.white }], { size: 36, lh: 1.12, after: 0, heading: true })] }))
  if (cover?.lead) c.push(textBox(id(), { x: 80, y: 340, w: 820, h: 110, paras: [para([{ t: clip(stripMd(cover.lead), 320), color: C.white }], { size: 15, lh: 1.5, after: 0 })] }))
  let x = 80
  for (const f of (cover?.facts ?? []).filter((f) => f?.value)) {
    const w = Math.max(170, 28 + String(f.value).length * 9)
    if (x + w > SLIDE_W - 60) break
    c.push(shape(id(), { x, y: 500, w, h: 66, fill: C.card, stroke: C.line }))
    c.push(textBox(id(), { x: x + 14, y: 508, w: w - 24, h: 52, paras: [
      para([{ t: String(f.label).toUpperCase(), color: C.ink }], { size: 9, lh: 1.2, after: 3 }),
      para([{ t: String(f.value), color: C.ink }], { size: 14, lh: 1.2, after: 0, heading: true }),
    ] }))
    x += w + 14
  }
  const slides = [slideXml(c)]
  for (const sec of sectionsOf(markdown)) {
    const pages = paginate(sec.blocks)
    pages.forEach((page, i) => {
      const { shapes, used } = renderBlocks(id, page, accent)
      const fr = chrome(id, { eyebrow, title: pages.length > 1 ? `${sec.title}  (${i + 1}/${pages.length})` : sec.title, accent, footL, footR: String(slides.length + 1), cardH: used + 52 })
      slides.push(slideXml([...fr, ...shapes]))
    })
  }
  return packPptx(slides, { title, author, fonts: fonts ?? await loadDeckFonts() })
}

export async function buildSprintPptx(item, markdown, generatedAt = new Date(), { fonts } = {}) {
  const title = item?.conceptTitle || item?.title || 'Untitled idea'
  const stamp = generatedAt.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })
  const sections = sectionsOf(markdown)

  let nextId = 100
  const id = () => ++nextId

  const slides = [coverSlide(id, item, stamp)]
  if (sections.length > 2) slides.push(contentsSlide(id, item, sections.map((s) => s.title), stamp))

  for (const sec of sections) {
    const accent = accentFor(sec.title)
    const pages = paginate(sec.blocks)
    pages.forEach((page, i) => {
      const { shapes, used } = renderBlocks(id, page, accent)
      const s = chrome(id, {
        eyebrow: 'PointZero',
        title: pages.length > 1 ? `${sec.title}  (${i + 1}/${pages.length})` : sec.title,
        accent,
        footL: title,
        footR: String(slides.length + 1),
        cardH: used + 52,
      })
      slides.push(slideXml([...s, ...shapes]))
    })
  }

  return packPptx(slides, { title: `${title} — PointZero`, author: 'PointZero', fonts: fonts ?? await loadDeckFonts() })
}

export async function downloadSprintPptx(item, markdown) {
  const blob = await buildSprintPptx(item, markdown)
  const slug = String(item?.conceptTitle || item?.title || 'sprint')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'sprint'
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${slug}-pointzero.pptx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
