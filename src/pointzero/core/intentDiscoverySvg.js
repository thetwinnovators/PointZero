// src/pointzero/core/intentDiscoverySvg.js
//
// Vector (SVG) export of the Intent-Driven Discovery report.
//
// SVG has no flow layout: nothing wraps, nothing stacks, no box grows to fit
// its contents. So this is a small layout engine — every string is measured,
// wrapped and placed at an absolute coordinate, and every panel is rendered
// into a buffer first so its background can be drawn at the height its content
// turned out to need.
//
// It emits native <text> and <rect>, NOT <foreignObject> holding HTML.
// foreignObject is the one-line way to do this and it only renders in
// browsers — Illustrator, Figma, Inkscape and every rasteriser show a blank
// box. Measuring by hand costs this file; it buys a document that opens
// anywhere and stays editable as vector text.
//
// Layout, structure and palette mirror intentDiscoveryExport.js one-for-one:
// the same parsers feed both, so the SVG cannot drift from the page.

import {
  discoveryPreamble, discoverySections,
  parseLadder, parseAntiGoalExercise, parseAntiGoalCards,
  parseFuturesExercise, parseVerdict,
  ladderIssues, descentIssues, breachedAntiGoals,
} from './intentDiscovery.js'
import { measure, wrapLines, fontOf } from './textMeasure.js'

// RIGHT is the right margin line; named so the bundle never reads "W - MARGIN" (the minifier once made it look like a retired prefix).
const W = 1000, MARGIN = 40, RIGHT = 960, CW = 920   // RIGHT = W - MARGIN, CW = W - 2 * MARGIN

const C = {
  ink: '#231F20', ink2: '#231F20', ink3: '#231F20', muted: '#231F20',
  line: '#EBEBEB', line2: '#006E74', bg: '#FFFFFF', card: '#FFFFFF', soft: '#F3F2F4',
  ladder: '#006E74', anti: '#F92C1F', fut: '#005974', verd: '#01B27C',
  good: '#007C3C', warn: '#231F20', rose: '#231F20',
  tintLadder: '#E8F6F7', tintFut: '#E8F6F7', tintVerd: '#E8F8F3', tintDec: '#E8F8F3',
  tintWarn: '#EDE9DF', tintAmber: '#EDE9DF', tintRose: '#FFF2F0', tintGood: '#E8F8F3',
  bLadder: '#BFDBDC', bFut: '#82CCD6', bVerd: '#82D9BF', bDec: '#01B27C',
  bWarn: '#BCAF8C', bAmber: '#BCAF8C', bRose: '#FEB6AE', bGood: '#82D9BF',
}
const ACCENT = { ladder: C.ladder, antigoals: C.anti, futures: C.fut, verdict: C.verd }
const TINT   = { ladder: C.tintLadder, antigoals: C.tintRose, futures: C.tintFut, verdict: C.tintVerd }

// Hanken Grotesk for all of it, numbers and IDs included (typeface correction,
// 2026-12-02); the generic sans-serif where it is not installed.
const SANS = "'Hanken Grotesk Variable', 'Hanken Grotesk', sans-serif"
const MONO = SANS
// Public Sans for the title and section headings.
const HEAD = "'Public Sans Variable', 'Public Sans', sans-serif"

// ── text primitives ────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Markdown stripped to the characters that will actually be drawn. */
const plain = (s) => String(s ?? '')
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|$)/g, '$1$2')
  .replace(/`(.+?)`/g, '$1')
  .replace(/\s+/g, ' ')
  .trim()

const font = ({ size = 12, weight = 400, italic = false, mono = false, heading = false } = {}) =>
  fontOf({ size, weight, italic, family: heading ? HEAD : mono ? MONO : SANS })

// ── buffers ────────────────────────────────────────────────────────────────
// Content is drawn into a buffer in local coordinates starting at y=0. The
// buffer reports the height it consumed, the caller draws the background at
// that height, then places the buffer with a translate.

const mk = () => ({ parts: [], y: 0 })
const put = (b, s) => { b.parts.push(s); return b }
const svgOf = (b) => b.parts.join('')
const place = (b, inner, x, y) => put(b, `<g transform="translate(${r(x)},${r(y)})">${svgOf(inner)}</g>`)
const r = (n) => Math.round(n * 100) / 100

function rect(x, y, w, h, { fill = 'none', stroke, rx = 0, sw = 1 } = {}) {
  return `<rect x="${r(x)}" y="${r(y)}" width="${r(Math.max(0, w))}" height="${r(Math.max(0, h))}"`
    + (rx ? ` rx="${rx}"` : '') + ` fill="${fill}"`
    + (stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : '') + '/>'
}

/** Card body with only its left edge rounded — the accent spine sits flush. */
function spine(x, y, w, h, rad, fill) {
  const x2 = x + w, y2 = y + h
  return `<path d="M${r(x + rad)},${r(y)} H${r(x2)} V${r(y2)} H${r(x + rad)}`
    + ` A${rad},${rad} 0 0 1 ${r(x)},${r(y2 - rad)} V${r(y + rad)}`
    + ` A${rad},${rad} 0 0 1 ${r(x + rad)},${r(y)} Z" fill="${fill}"/>`
}

/** Warning triangle. Drawn, not typed — the ⚠ glyph is missing from many of
 *  the fonts a vector editor will substitute. */
function warnTri(x, y, s, fill) {
  return `<path d="M${r(x + s / 2)},${r(y)} L${r(x + s)},${r(y + s * 0.88)} L${r(x)},${r(y + s * 0.88)} Z"`
    + ` fill="none" stroke="${fill}" stroke-width="1.3" stroke-linejoin="round"/>`
    + `<path d="M${r(x + s / 2)},${r(y + s * 0.3)} V${r(y + s * 0.58)}" stroke="${fill}" stroke-width="1.3" stroke-linecap="round"/>`
}

/**
 * Wrapped text run. Returns the height consumed and advances the buffer.
 * `bold` renders a leading emphasised run inline on the first line.
 */
function text(b, str, o = {}) {
  const {
    x = 0, w = CW, size = 12, weight = 400, fill = C.ink2, italic = false, mono = false, heading = false,
    lh = 1.5, spacing = 0, gap = 0, anchor, bold, boldFill = C.ink,
  } = o
  const s = String(str ?? '')
  if (!s.trim() && !bold) return 0
  const f = font({ size, weight, italic, mono, heading })
  const lineH = size * lh
  const attrs = `font-family="${heading ? HEAD : mono ? MONO : SANS}" font-size="${size}"`
    + (weight !== 400 ? ` font-weight="${weight}"` : '')
    + (italic ? ' font-style="italic"' : '')
    + (spacing ? ` letter-spacing="${spacing}"` : '')
    + (anchor ? ` text-anchor="${anchor}"` : '')
    + ` fill="${fill}"`

  let firstW = w, boldW = 0, bf
  if (bold) {
    bf = font({ size, weight: 600, mono })
    boldW = measure(bold, bf, spacing)
    firstW = Math.max(40, w - boldW - 5)
  }
  const lines = wrapLines(s, w, f, spacing, firstW)
  const base = (i) => r(b.y + i * lineH + size * 0.79)
  const tx = anchor === 'end' ? x + w : x

  let out = `<text ${attrs}>`
  lines.forEach((l, i) => {
    if (i === 0 && bold) {
      out += `<tspan x="${r(tx)}" y="${base(0)}" font-weight="600" fill="${boldFill}">${esc(bold)}</tspan>`
      if (l) out += `<tspan x="${r(tx + boldW + 5)}" y="${base(0)}">${esc(l)}</tspan>`
    } else {
      out += `<tspan x="${r(tx)}" y="${base(i)}">${esc(l)}</tspan>`
    }
  })
  out += '</text>'
  put(b, out)
  const h = lines.length * lineH + gap
  b.y += h
  return h
}

/** Small uppercase field label, matching the page's section labels. */
function label(b, str, o = {}) {
  if (!str) return
  text(b, String(str).toUpperCase(), {
    size: o.size ?? 9.5, weight: 600, fill: o.fill ?? C.ink3,
    spacing: 0.85, lh: 1.35, gap: o.gap ?? 6, w: o.w ?? CW, x: o.x ?? 0,
  })
}

/** Pill chip (L4, AG-2, 1st…). Returns its width so text can sit beside it. */
function chip(b, str, o = {}) {
  const { x = 0, y = 0, size = 9, fill = C.ink, bg = C.card, stroke = C.line, pad = 5.5, h = 16 } = o
  const w = measure(str, font({ size, weight: 600, mono: true }), 0.3) + pad * 2
  put(b, rect(x, y, w, h, { fill: bg, stroke, rx: 3 }))
  put(b, `<text font-family="${MONO}" font-size="${size}" font-weight="600" letter-spacing="0.3"`
    + ` fill="${fill}" x="${r(x + pad)}" y="${r(y + h / 2 + size * 0.36)}">${esc(str)}</text>`)
  return w
}

// ── prose ──────────────────────────────────────────────────────────────────

/** Markdown-ish source split into the block kinds this report actually uses. */
function proseBlocks(src) {
  const out = []
  let para = []
  const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join(' ') }); para = [] } }
  for (const raw of String(src ?? '').split(/\r?\n/)) {
    const l = raw.trim()
    if (!l || /^```/.test(l)) { flush(); continue }
    const q  = l.match(/^>\s?(.*)$/)
    const ul = l.match(/^[-*]\s+(.*)$/)
    const ol = l.match(/^(\d+)\.\s+(.*)$/)
    if (q)  { flush(); out.push({ t: 'q',  text: q[1] });  continue }
    if (ul) { flush(); out.push({ t: 'li', text: ul[1] }); continue }
    if (ol) { flush(); out.push({ t: 'li', text: ol[2] }); continue }
    if (/^#{1,6}\s/.test(l)) { flush(); out.push({ t: 'h', text: l.replace(/^#+\s*/, '') }); continue }
    para.push(l)
  }
  flush()
  return out
}

/** A bullet whose leading **Label:** should stay emphasised. */
function boldPrefix(s) {
  const m = String(s ?? '').match(/^\*\*(.+?)\*\*\s*:?\s*([\s\S]*)$/)
  if (!m) return null
  const head = m[1].replace(/:\s*$/, '')
  if (head.length > 42 || !m[2].trim()) return null
  return { head: `${head}:`, rest: m[2].trim() }
}

function prose(b, src, w, o = {}) {
  const size = o.size ?? 11.5, fill = o.fill ?? C.ink2, lh = 1.55
  const blocks = proseBlocks(src)
  blocks.forEach((blk, i) => {
    const last = i === blocks.length - 1
    if (blk.t === 'li') {
      const bp = boldPrefix(blk.text)
      const tx = 13
      put(b, rect(2.3, b.y + size * 0.72 - 1.7, 3.4, 3.4, { fill: C.ink }))
      const inner = mk()
      text(inner, bp ? bp.rest : plain(blk.text), { w: w - tx, size, fill, lh, bold: bp?.head, boldFill: C.ink })
      place(b, inner, tx, b.y)
      b.y += inner.y + (last ? 0 : 4)
    } else if (blk.t === 'q') {
      const inner = mk()
      text(inner, plain(blk.text), { w: w - 14, size: size + 1.5, fill: C.ink, lh: 1.5 })
      put(b, rect(0, b.y, 2.5, inner.y, { fill: C.line2, rx: 1.25 }))
      place(b, inner, 14, b.y)
      b.y += inner.y + (last ? 0 : 8)
    } else if (blk.t === 'h') {
      text(b, plain(blk.text), { w, size: size + 1, weight: 600, fill: C.ink, lh: 1.45, gap: last ? 0 : 5 })
    } else {
      text(b, plain(blk.text), { w, size, fill, lh, gap: last ? 0 : 8 })
    }
  })
  return b.y
}

// ── containers ─────────────────────────────────────────────────────────────

/** Draw `fn`'s content, then the background sized to what it needed. */
function panel(b, w, o, fn) {
  const pad = o.pad ?? 13
  const inner = mk()
  fn(inner, w - pad * 2)
  const h = inner.y + pad * 2
  put(b, rect(0, b.y, w, h, { fill: o.fill ?? C.soft, stroke: o.stroke ?? C.line, rx: o.rx ?? 4 }))
  place(b, inner, pad, b.y)
  b.y += h + (o.gap ?? 11)
  return h
}

/** Two columns of equal width, both stretched to the taller one. */
function split(b, w, o, leftFn, rightFn) {
  const pad = o.pad ?? 13
  const colW = w / 2
  const L = mk(), R = mk()
  leftFn(L, colW - pad * 2)
  rightFn(R, colW - pad * 2)
  const h = Math.max(L.y, R.y) + pad * 2
  if (o.leftFill) put(b, rect(0, b.y, colW, h, { fill: o.leftFill }))
  if (o.rightFill) put(b, rect(colW, b.y, colW, h, { fill: o.rightFill }))
  put(b, `<path d="M${r(colW)},${r(b.y)} V${r(b.y + h)}" stroke="${C.line}" stroke-width="1"/>`)
  place(b, L, pad, b.y + pad)
  place(b, R, colW + pad, b.y + pad)
  b.y += h
  return h
}

/** White bordered card. Content is measured first so the border fits it. */
function card(b, w, fn, o = {}) {
  const inner = mk()
  fn(inner, w)
  const h = inner.y
  put(b, rect(0, b.y, w, h, { fill: C.card, stroke: C.line, rx: 4 }))
  place(b, inner, 0, b.y)
  b.y += h + (o.gap ?? 10)
  return h
}

/** Tinted band across the top of a card. */
function head(b, w, fn, fill = C.soft) {
  const pad = 13
  const inner = mk()
  fn(inner, w - pad * 2)
  const h = inner.y + pad * 2
  put(b, rect(0, b.y, w, h, { fill }))
  put(b, `<path d="M0,${r(b.y + h)} H${r(w)}" stroke="${C.line}" stroke-width="1"/>`)
  place(b, inner, pad, b.y + pad)
  b.y += h
}

// ── exercise renderers (mirroring IntentDiscoveryView.jsx) ──────────────────

function rungs(b, w, list, direction) {
  if (!list.length) return
  const top = Math.max(...list.map((x) => x.level))
  const bot = Math.min(...list.map((x) => x.level))
  const focus = direction === 'up' ? top : bot
  list.forEach((rg, i) => {
    const lead = rg.level === focus
    const ind = (direction === 'up' ? top - rg.level : rg.level - bot) * 14
    const rw = w - ind
    const inner = mk()
    const cw = chip(inner, `L${rg.level}`, { stroke: C.ladder })
    const tb = mk()
    if (rg.tag) text(tb, rg.tag.toUpperCase(), { size: 8.5, weight: 600, fill: C.muted, spacing: 0.7, lh: 1.3, gap: 2, w: rw - cw - 32 })
    text(tb, plain(rg.text), { size: 11.5, weight: lead ? 600 : 400, fill: lead ? C.ink : C.ink2, lh: 1.45, w: rw - cw - 32 })
    place(inner, tb, cw + 10, 0)
    inner.y = Math.max(16, tb.y)
    put(b, rect(ind, b.y, rw, inner.y + 20, {
      fill: lead ? C.tintLadder : C.soft, stroke: lead ? C.bLadder : C.line, rx: 4,
    }))
    place(b, inner, ind + 11, b.y + 10)
    b.y += inner.y + 20 + (i === list.length - 1 ? 0 : 6)
  })
}

function ladderSvg(b, w, body) {
  const d = parseLadder(body)
  if (!d) return prose(b, body, w)
  const issues = [...ladderIssues(d), ...descentIssues(d)]

  if (d.rungs.length) { label(b, 'Climbing up — why does the request matter?'); rungs(b, w, d.rungs, 'up'); b.y += 16 }
  if (d.topRung)      { label(b, 'Choosing the correct top rung'); prose(b, d.topRung, w); b.y += 16 }
  if (d.down.length)  { label(b, 'Climbing down — how would we know it happened?'); rungs(b, w, d.down, 'down'); b.y += 16 }

  if (d.coreIntent) {
    panel(b, w, { fill: C.tintLadder, stroke: C.bLadder }, (p, pw) => {
      label(p, 'Core intent — solution-neutral', { fill: C.ink, w: pw })
      text(p, plain(d.coreIntent), { w: pw, size: 13.5, fill: C.ink, lh: 1.55 })
      if (d.intentRationale) {
        p.y += 9
        put(p, `<path d="M0,${r(p.y - 4)} H${r(pw)}" stroke="${C.bLadder}" stroke-width="1"/>`)
        prose(p, d.intentRationale, pw, { size: 11 })
      }
    })
  }

  if (issues.length) {
    panel(b, w, { fill: C.tintWarn, stroke: C.bWarn }, (p, pw) => {
      label(p, 'Framework check failed', { fill: C.warn, w: pw })
      issues.forEach((is, i) => {
        put(p, warnTri(0, p.y + 1, 11, C.warn))
        const t = mk()
        text(t, is.text, { w: pw - 18, size: 11, fill: C.ink2, lh: 1.5 })
        place(p, t, 18, p.y)
        p.y += t.y + (i === issues.length - 1 ? 0 : 7)
      })
    })
  }

  if (d.measures.length) {
    label(b, `Outcome measures — what success actually looks like (${d.measures.length})`)
    d.measures.forEach((m, i) => card(b, w, (cb, cw) => {
      head(cb, cw, (h2, hw) => {
        const nw = measure(String(i + 1).padStart(2, '0'), font({ size: 10, weight: 600, mono: true }))
        put(h2, `<text font-family="${MONO}" font-size="10" font-weight="600" fill="${C.muted}" x="0" y="${r(h2.y + 10)}">${String(i + 1).padStart(2, '0')}</text>`)
        const t = mk()
        text(t, plain(m.title), { w: hw - nw - 8, size: 12.5, weight: 600, fill: C.ink, lh: 1.4 })
        place(h2, t, nw + 8, h2.y)
        h2.y += t.y
      })
      split(cb, cw, { leftFill: C.tintGood, rightFill: C.tintWarn },
        (col, colw) => {
          label(col, 'Genuine success', { fill: C.good, w: colw })
          m.genuine.forEach((g) => prose(col, `- ${g}`, colw, { size: 10.5 }))
        },
        (col, colw) => {
          label(col, 'Merely shipping', { fill: C.warn, w: colw })
          m.merely.forEach((g) => prose(col, `- ${g}`, colw, { size: 10.5 }))
        })
    }))
    b.y += 6
  } else if (d.outcomeMeasures.length) {
    label(b, 'Outcome measures')
    d.outcomeMeasures.forEach((m) => prose(b, `- ${m}`, w))
    b.y += 16
  }

  if (d.fit)     { label(b, 'Intent fit assessment'); prose(b, d.fit, w); b.y += 16 }
  if (d.summary) {
    panel(b, w, { fill: C.tintLadder, stroke: C.bLadder }, (p, pw) => {
      label(p, 'In one line', { fill: C.ink, w: pw })
      prose(p, d.summary, pw, { size: 12, fill: C.ink })
    })
  }
}

function antiSvg(b, w, body) {
  const ex = parseAntiGoalExercise(body)
  if (!ex) {
    const rows = parseAntiGoalCards(body)
    if (!rows) return prose(b, body, w)
    rows.forEach((row, i) => card(b, w, (cb, cw) => {
      split(cb, cw, { leftFill: C.tintRose },
        (col, colw) => { label(col, `AG-${row.n || i + 1} · must not happen`, { fill: C.rose, w: colw }); text(col, plain(row.antiGoal), { w: colw, size: 11.5, lh: 1.5 }) },
        (col, colw) => { label(col, 'Guardrail', { fill: C.ink, w: colw }); text(col, plain(row.guardrail), { w: colw, size: 11.5, lh: 1.5 }) })
      if (row.note) head(cb, cw, (f, fw) => text(f, plain(row.note), { w: fw, size: 10.5, fill: C.ink3, lh: 1.5 }))
    }))
    return
  }

  if (ex.context) {
    panel(b, w, { fill: C.soft, stroke: C.line }, (p, pw) => {
      label(p, 'What these defend', { w: pw })
      prose(p, ex.context, pw)
    })
  }

  ex.cards.forEach((c) => card(b, w, (cb, cw) => {
    split(cb, cw, { leftFill: C.tintRose },
      (col, colw) => {
        const idw = chip(col, c.agId, { stroke: C.anti })
        put(col, `<text font-family="${SANS}" font-size="9.5" font-weight="600" letter-spacing="0.85" fill="${C.rose}" x="${r(idw + 7)}" y="${r(col.y + 11.5)}">MUST NOT HAPPEN</text>`)
        col.y += 22
        if (c.antiTitle) text(col, plain(c.antiTitle), { w: colw, size: 12, weight: 600, fill: C.ink, lh: 1.4, gap: 3 })
        text(col, plain(c.antiGoal), { w: colw, size: 11.5, fill: C.ink2, lh: 1.5 })
      },
      (col, colw) => {
        const idw = chip(col, c.gId, { stroke: C.verd })
        put(col, `<text font-family="${SANS}" font-size="9.5" font-weight="600" letter-spacing="0.85" fill="${C.ink}" x="${r(idw + 7)}" y="${r(col.y + 11.5)}">GUARDRAIL</text>`)
        col.y += 22
        if (c.guardTitle) text(col, plain(c.guardTitle), { w: colw, size: 12, weight: 600, fill: C.ink, lh: 1.4, gap: 3 })
        text(col, plain(c.guardrail), { w: colw, size: 11.5, fill: C.ink2, lh: 1.5 })
        if (c.spec) {
          col.y += 9
          put(col, `<path d="M0,${r(col.y - 4)} H${r(colw)}" stroke="${C.line}" stroke-width="1"/>`)
          const rowsSpec = [['Mechanism', c.spec.mechanism], ['Trigger', c.spec.trigger], ['Verified by', c.spec.verification]]
          rowsSpec.filter(([, v]) => v).forEach(([k, v]) => {
            text(col, k.toUpperCase(), { w: colw, size: 8.5, weight: 600, fill: C.muted, spacing: 0.7, lh: 1.3, gap: 1 })
            text(col, plain(v), { w: colw, size: 10.5, fill: C.ink2, lh: 1.45, gap: 5 })
          })
        }
      })
    if (c.prevents || c.rationale) {
      head(cb, cw, (f, fw) => {
        if (c.prevents) text(f, plain(c.prevents), { w: fw, size: 10.5, fill: C.ink2, lh: 1.5, bold: `${c.gId} prevents`, boldFill: C.ink, gap: c.rationale ? 6 : 0 })
        if (c.rationale) prose(f, c.rationale, fw, { size: 10.5, fill: C.ink3 })
      })
    }
  }))
}

function branchTree(b, w, sec) {
  const breach = breachedAntiGoals(`${sec.second} ${sec.thirds.join(' ')}`)
  const inner = mk()
  const cw = chip(inner, '2nd', { stroke: '#7A7480' })
  const t = mk()
  text(t, plain(sec.second), { w: w - cw - 22, size: 11.5, fill: C.ink2, lh: 1.5 })
  place(inner, t, cw + 8, 0)
  inner.y = Math.max(16, t.y) + (sec.thirds.length ? 7 : 0)

  sec.thirds.forEach((th, i) => {
    const row = mk()
    const c3 = chip(row, '3rd', { stroke: '#BEBBC1', size: 8.5, h: 15 })
    const t3 = mk()
    text(t3, plain(th), { w: w - c3 - 46, size: 11, fill: C.ink3, lh: 1.45 })
    place(row, t3, c3 + 8, 0)
    row.y = Math.max(15, t3.y)
    put(inner, `<path d="M14,${r(inner.y)} V${r(inner.y + row.y)}" stroke="${C.line}" stroke-width="1"/>`)
    place(inner, row, 26, inner.y)
    inner.y += row.y + (i === sec.thirds.length - 1 ? 0 : 6)
  })

  if (breach.length) {
    inner.y += 6
    put(inner, warnTri(0, inner.y + 0.5, 10, C.warn))
    text(inner, `Breaches ${breach.join(', ')}`, { x: 15, w: w - 15, size: 10, weight: 600, fill: C.warn, lh: 1.4 })
  }
  put(b, `<path d="M0,${r(b.y)} V${r(b.y + inner.y)}" stroke="${breach.length ? C.bWarn : C.bFut}" stroke-width="2"/>`)
  place(b, inner, 12, b.y)
  b.y += inner.y
}

function futuresSvg(b, w, body) {
  const d = parseFuturesExercise(body)
  if (!d) return prose(b, body, w)

  if (d.central) {
    panel(b, w, { fill: C.tintFut, stroke: C.bFut }, (p, pw) => {
      label(p, 'Central change', { fill: C.fut, w: pw })
      text(p, plain(d.central), { w: pw, size: 13.5, fill: C.ink, lh: 1.55, gap: d.centralNote ? 6 : 0 })
      if (d.centralNote) text(p, plain(d.centralNote), { w: pw, size: 11, fill: C.muted, lh: 1.5 })
    })
  }

  if (d.effects.length) {
    label(b, d.legacy ? 'Consequence branches' : `First-order effects (${d.effects.length})`)
    d.effects.forEach((e, i) => card(b, w, (cb, cw) => {
      if (e.title) {
        head(cb, cw, (h2, hw) => {
          const nw = measure(String(i + 1).padStart(2, '0'), font({ size: 10, weight: 600, mono: true }))
          put(h2, `<text font-family="${MONO}" font-size="10" font-weight="600" fill="${C.muted}" x="0" y="${r(h2.y + 10)}">${String(i + 1).padStart(2, '0')}</text>`)
          const t = mk()
          text(t, plain(e.title), { w: hw - nw - 8, size: 12.5, weight: 600, fill: C.ink, lh: 1.4, gap: e.intro ? 4 : 0 })
          if (e.intro) text(t, plain(e.intro), { w: hw - nw - 8, size: 10.5, fill: C.muted, lh: 1.45 })
          place(h2, t, nw + 8, h2.y)
          h2.y += t.y
        }, C.tintFut)
      }
      const bodyBuf = mk()
      e.branches.forEach((br, bi) => {
        if (bi) {
          bodyBuf.y += 11
          put(bodyBuf, `<path d="M0,${r(bodyBuf.y - 5)} H${r(cw - 28)}" stroke="${C.line}" stroke-width="1"/>`)
        }
        const row = mk()
        const c1 = chip(row, '1st', { stroke: '#0097AC' })
        const t1 = mk()
        text(t1, plain(br.first), { w: cw - 28 - c1 - 8, size: 11.5, fill: C.ink2, lh: 1.5 })
        place(row, t1, c1 + 8, 0)
        row.y = Math.max(16, t1.y)
        place(bodyBuf, row, 0, bodyBuf.y)
        bodyBuf.y += row.y
        br.seconds.forEach((sec) => { bodyBuf.y += 7; branchTree(bodyBuf, cw - 28, sec) })
      })
      place(cb, bodyBuf, 14, cb.y + 13)
      cb.y += bodyBuf.y + 26
    }))
    b.y += 6
  }

  if (d.blindSpots.length) {
    label(b, `Blind spots surfaced (${d.blindSpots.length})`)
    d.blindSpots.forEach((bs, i) => {
      const br = breachedAntiGoals(bs)
      const inner = mk()
      put(inner, warnTri(0, inner.y + 1, 12, C.warn))
      const t = mk()
      text(t, plain(bs), { w: w - 26 - 20, size: 11.5, fill: C.ink2, lh: 1.5 })
      if (br.length) text(t, `Connects to ${br.join(', ')}`, { w: w - 46, size: 10, weight: 600, fill: C.warn, lh: 1.4, gap: 0 })
      place(inner, t, 20, inner.y)
      inner.y += t.y
      put(b, rect(0, b.y, w, inner.y + 20, { fill: C.tintAmber, stroke: C.bAmber, rx: 4 }))
      place(b, inner, 12, b.y + 10)
      b.y += inner.y + 20 + (i === d.blindSpots.length - 1 ? 0 : 7)
    })
    b.y += 16
  }

  if (d.summary) {
    panel(b, w, { fill: C.tintFut, stroke: C.bFut }, (p, pw) => {
      label(p, 'What the change actually is', { fill: C.fut, w: pw })
      prose(p, d.summary, pw, { size: 12, fill: C.ink })
    })
  }
}

function verdictSvg(b, w, body) {
  const d = parseVerdict(body)
  if (!d) return prose(b, body, w)

  if (d.decisionLine) {
    panel(b, w, { fill: C.tintDec, stroke: C.bDec, pad: 15 }, (p, pw) => {
      label(p, 'Decision', { fill: C.good, w: pw })
      text(p, plain(d.decisionLine), { w: pw, size: 15, weight: 600, fill: C.ink, lh: 1.45, gap: d.decisionNote ? 7 : 0 })
      if (d.decisionNote) text(p, plain(d.decisionNote), { w: pw, size: 11, fill: C.ink3, lh: 1.5 })
    })
  }
  if (d.prose) {
    panel(b, w, { fill: C.soft, stroke: C.line }, (p, pw) => { label(p, 'Position', { w: pw }); prose(p, d.prose, pw, { size: 11.5 }) })
  }
  if (d.reframed) {
    panel(b, w, { fill: C.tintVerd, stroke: C.bVerd }, (p, pw) => {
      label(p, 'Reframed request — what the project scopes', { fill: C.good, w: pw })
      text(p, plain(d.reframed), { w: pw, size: 12.5, fill: C.ink, lh: 1.55 })
    })
  }
  if (d.why || d.conditions.length) {
    panel(b, w, { fill: C.soft, stroke: C.line }, (p, pw) => {
      label(p, 'Why this is the correct verdict', { w: pw })
      if (d.why) prose(p, d.why, pw, { size: 11.5 })
      if (d.conditions.length) {
        p.y += 10
        const colW = (pw - 9) / 2
        let rowTop = p.y
        for (let i = 0; i < d.conditions.length; i += 2) {
          const pair = d.conditions.slice(i, i + 2)
          const bufs = pair.map((c) => {
            const m = plain(c).match(/^([^:]{2,40}):\s*(.+)$/)
            const cb = mk()
            if (m) {
              label(cb, m[1].trim(), { fill: C.ink, w: colW - 22, gap: 4 })
              text(cb, m[2].trim(), { w: colW - 22, size: 10.5, fill: C.ink2, lh: 1.5 })
            } else {
              text(cb, plain(c), { w: colW - 22, size: 10.5, fill: C.ink2, lh: 1.5 })
            }
            return cb
          })
          const h = Math.max(...bufs.map((x) => x.y)) + 18
          bufs.forEach((cb, j) => {
            const x = j * (colW + 9)
            put(p, rect(x, rowTop, colW, h, { fill: C.card, stroke: C.line, rx: 4 }))
            place(p, cb, x + 11, rowTop + 9)
          })
          rowTop += h + 9
        }
        p.y = rowTop - 9
      }
    })
  }
}

const RENDER = { ladder: ladderSvg, antigoals: antiSvg, futures: futuresSvg, verdict: verdictSvg }
const PRE_TAG = { request: 'AS STATED', assumptions: 'INFERRED, NOT VERIFIED', questions: 'STILL UNKNOWN' }
const PRE_TOP = { request: '#7A7480', assumptions: '#BCAF8C', questions: C.fut }

// ── document ───────────────────────────────────────────────────────────────

export function buildDiscoverySvg(item, markdown, generatedAt = new Date()) {
  const title    = item?.conceptTitle || item?.title || 'Untitled idea'
  const sections = discoverySections(markdown)
  const preamble = discoveryPreamble(markdown)
  const doc = mk()
  doc.y = MARGIN

  // Header
  const hb = mk()
  text(hb, 'INTENT-DRIVEN DISCOVERY', { size: 10, weight: 600, fill: C.ladder, spacing: 1.3, lh: 1.3, gap: 7, w: CW })
  text(hb, title, { size: 25, weight: 600, fill: C.ink, lh: 1.25, gap: 9, w: CW, heading: true })
  text(hb, 'The request pressure-tested before scoping: the intent beneath it, the boundaries that must hold, '
    + 'what it sets in motion, and the position that follows. Where this conflicts with the original problem '
    + 'statement, this supersedes it.', { size: 12.5, fill: C.ink3, lh: 1.55, gap: 9, w: CW * 0.78 })
  text(hb, `Generated ${generatedAt.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}`,
    { size: 10.5, fill: C.muted, lh: 1.3, w: CW })
  place(doc, hb, MARGIN, doc.y)
  doc.y += hb.y + 26

  // Framing row — three equal cards, all as tall as the tallest.
  if (preamble.length) {
    const gap = 14
    const colW = (CW - gap * (preamble.length - 1)) / preamble.length
    const bufs = preamble.map((s) => {
      const cb = mk()
      text(cb, s.title, { size: 12, weight: 600, fill: C.ink, lh: 1.4, w: colW - 28 - 8 })
      prose(cb, s.body, colW - 28, { size: 10.5 })
      return cb
    })
    const h = Math.max(...bufs.map((x) => x.y)) + 28
    preamble.forEach((s, i) => {
      const x = MARGIN + i * (colW + gap)
      put(doc, rect(x, doc.y, colW, h, { fill: C.card, stroke: C.line, rx: 4 }))
      put(doc, rect(x, doc.y, colW, 2.5, { fill: PRE_TOP[s.id] ?? C.muted }))
      put(doc, `<text font-family="${SANS}" font-size="8.5" font-weight="600" letter-spacing="0.7" fill="${C.muted}"`
        + ` text-anchor="end" x="${r(x + colW - 14)}" y="${r(doc.y + 24)}">${esc(PRE_TAG[s.id] ?? '')}</text>`)
      place(doc, bufs[i], x + 14, doc.y + 14)
    })
    doc.y += h + 20
  }

  // Exercises
  for (const s of sections) {
    const accent = ACCENT[s.id] ?? C.ladder
    const pad = 20
    const inner = mk()
    const num = String(s.n)
    const nw = measure(num, font({ size: 11, weight: 600, mono: true })) + 13
    put(inner, rect(0, 0, nw, 20, { fill: TINT[s.id] ?? C.tintLadder, rx: 3 }))
    put(inner, `<text font-family="${MONO}" font-size="11" font-weight="600" fill="${accent}"`
      + ` x="${r(nw / 2)}" y="14" text-anchor="middle">${num}</text>`)
    const th = mk()
    text(th, s.title, { size: 16.5, weight: 600, fill: C.ink, lh: 1.3, w: CW - pad * 2 - nw - 10, heading: true })
    place(inner, th, nw + 10, 0)
    inner.y = Math.max(20, th.y) + 5
    text(inner, s.caption, { size: 11, italic: true, fill: C.muted, lh: 1.45, gap: 15, w: CW - pad * 2 })

    const bodyBuf = mk()
    ;(RENDER[s.id] ?? ((bb, ww, src) => prose(bb, src, ww)))(bodyBuf, CW - pad * 2, s.body)
    place(inner, bodyBuf, 0, inner.y)
    inner.y += bodyBuf.y

    const h = inner.y + pad * 2
    put(doc, rect(MARGIN, doc.y, CW, h, { fill: accent, rx: 4 }))           // accent spine
    put(doc, spine(MARGIN + 3, doc.y, CW - 3, h, 4, C.card))               // card face
    put(doc, `<path d="M${MARGIN + 3},${r(doc.y)} H${r(MARGIN + CW - 4)}`
      + ` A4,4 0 0 1 ${r(MARGIN + CW)},${r(doc.y + 4)} V${r(doc.y + h - 4)}`
      + ` A4,4 0 0 1 ${r(MARGIN + CW - 4)},${r(doc.y + h)} H${MARGIN + 3}"`
      + ` fill="none" stroke="${C.line}" stroke-width="1"/>`)
    place(doc, inner, MARGIN + 3 + pad, doc.y + pad)
    doc.y += h + 18
  }

  // Footer
  put(doc, `<path d="M${MARGIN},${r(doc.y)} H${r(RIGHT)}" stroke="${C.line}" stroke-width="1"/>`)
  doc.y += 15
  put(doc, `<text font-family="${SANS}" font-size="10" fill="${C.muted}" x="${MARGIN}" y="${r(doc.y)}">PointZero · Intent-driven discovery</text>`)
  put(doc, `<text font-family="${SANS}" font-size="10" fill="${C.muted}" text-anchor="end" x="${r(RIGHT)}" y="${r(doc.y)}">${esc(title)}</text>`)
  doc.y += MARGIN - 10

  const H = Math.ceil(doc.y)
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<title>Intent-Driven Discovery — ${esc(title)}</title>
<rect width="${W}" height="${H}" fill="${C.bg}"/>
${svgOf(doc)}
</svg>`
}

const slugOf = (item) => String(item?.conceptTitle || item?.title || 'discovery')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'discovery'

export function downloadDiscoverySvg(item, markdown) {
  const svg = buildDiscoverySvg(item, markdown)
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `intent-driven-discovery-${slugOf(item)}.svg`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
