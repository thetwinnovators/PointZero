// src/pointzero/ui/chat/replyMarkdown.js — Agent .0 replies, from the model's
// Markdown to plain data (chat formatting, phase 4; style guide in the shared
// notes, chat-format/phase-2-style-guide.md).
//
// Three steps, all pure:
//   normalizeReply  repairs small-model habits (bullet characters, "1)",
//                   "**Label**:", "([F1])", a missing table separator row)
//                   without adding, removing or rewording any word;
//   parseReply      lines to blocks (headings, two-level lists, tables,
//                   quotes, code, key: value lines, paragraphs);
//   parseInline     a block's text to inline tokens (code, bold, emphasis,
//                   links, [F1] tags, line breaks).
//
// Nothing here makes HTML: ReplyBody.jsx turns the tokens into React
// elements, so markup the model writes (<script>, <img onerror>, <iframe>)
// stays text. Links keep only http, https, mailto and in-app paths; images
// show their alt text. Every scan is a single pass or an indexOf with a
// "no closer after here" memo, so a hostile reply cannot make it slow.

import { safeExternalUrl, isAppPath } from '../safeUrl.js'

const MAX_INLINE_DEPTH = 4

// ── Normalizer ───────────────────────────────────────────────────────────────

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const BULLET_CHARS_RE = /^(\s*)[•·▪‣◦●○∙](?=\s)/
const STAR_PLUS_RE = /^(\s*)[*+](?=[ \t])/
const PAREN_NUM_RE = /^(\s*)(\d{1,9})\)(?=[ \t])/
const HEADING_NOSPACE_RE = /^(#{2,6})(?=[A-Z])/
const LEAD_BOLD_COLON_RE = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+)?\*\*([^*\n]{1,60}?)\*\*\s*:(?=\s)/
const MARKUP_ONLY_RE = /^\s*(?:(?:[-*+•]|\d{1,9}[.)])[ \t]+)?(?:`{1,3}[\w+#.-]*|~{1,3}[\w+#.-]*|#{1,6}|[-*+•]|\d{1,9}[.)]?|>+|\|[\s|:-]*|\*{1,2}|_{1,2}|\[F?\d{0,2})?\s*$/

/** A fenced code line opens or closes a fence. */
function fenceOf(line) {
  const m = line.match(FENCE_RE)
  if (!m) return null
  // An opening ``` fence has no backtick in its info string (CommonMark).
  if (m[1][0] === '`' && m[2].includes('`')) return null
  return { char: m[1][0], len: m[1].length, info: m[2].trim() }
}

/** The cells of a pipe row, splitting on | that is not escaped. */
export function splitRow(line) {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue }
    cur += s[i]
  }
  cells.push(cur.trim())
  return cells
}

const isSeparatorRow = (line) => {
  const t = line.trim()
  return t.includes('-') && t.includes('|') && /^[\s|:-]+$/.test(t)
}
const isPipeRow = (line) => line.includes('|') && line.trim().length > 1 && !isSeparatorRow(line)

/**
 * Small-model repairs, outside code fences only. With `streaming`, a last
 * line that is still only markup (a "```" or "- " or "| --- |" being typed)
 * is held back until more arrives, so half-written syntax never shows.
 */
export function normalizeReply(text, { streaming = false } = {}) {
  let t = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ')
  // The action block is for the app, not the person: hidden while it streams
  // in, and removed if it is still there (engine.js strips it at the end).
  const action = t.search(/```action\b/i)
  if (action >= 0) {
    const close = t.indexOf('```', action + 3)
    t = close >= 0 ? t.slice(0, action) + t.slice(close + 3) : t.slice(0, action)
  }
  const lines = t.split('\n')
  const lastOpen = streaming && !t.endsWith('\n')
  const out = []
  let fence = null
  let fenceAt = -1
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    const f = fenceOf(line)
    if (fence) {
      if (f && f.char === fence.char && f.len >= fence.len && !f.info) fence = null
      out.push(line)
      continue
    }
    if (f) { fence = f; fenceAt = i; out.push(line); continue }
    line = line
      .replace(BULLET_CHARS_RE, '$1-')
      .replace(STAR_PLUS_RE, '$1-')
      .replace(PAREN_NUM_RE, '$1$2.')
      .replace(HEADING_NOSPACE_RE, '$1 ')
    // "### **Title**" is a heading already; the bold adds nothing.
    const hb = line.match(/^(\s{0,3}#{1,6}\s+)\*\*([^*\n]+)\*\*\s*$/)
    if (hb) line = `${hb[1]}${hb[2]}`
    // "**Label**: text" and "**Label** : text" become "**Label:** text".
    line = line.replace(LEAD_BOLD_COLON_RE, (_, pre = '', label) => `${pre}**${label.trim()}:**`)
    // "([F1])", "([F1], [F2])", "[F1, F2]" and "[F1][F2]": the tags alone.
    line = line
      .replace(/\(\s*((?:\[F\d{1,2}\][\s,;]*)+)\)/g, (_, tags) => tags.replace(/[\s,;]+/g, ' ').trim())
      .replace(/\[F(\d{1,2})((?:\s*,\s*F?\d{1,2})+)\]/g, (_, a, rest) => [a, ...rest.split(',').slice(1)].map((n) => `[F${n.trim().replace(/^F/, '')}]`).join(' '))
      .replace(/\](?=\[F\d{1,2}\])/g, '] ')
    // A table without its separator row: add one, so it shows as a table.
    const nextComplete = i + 1 < lines.length && !(lastOpen && i + 1 === lines.length - 1)
    if (isPipeRow(line) && !isPipeRow(out.at(-1) ?? '') && !isSeparatorRow(out.at(-1) ?? '') && nextComplete
      && isPipeRow(lines[i + 1]) && !isSeparatorRow(lines[i + 1]) && line.trim().startsWith('|') && lines[i + 1].trim().startsWith('|')) {
      out.push(line, `| ${splitRow(line).map(() => '---').join(' | ')} |`)
      continue
    }
    out.push(line)
  }
  // A fence opened on the last line is still being typed ("```js" may become "```json").
  const openedLast = fence && fenceAt === lines.length - 1
  if (lastOpen && out.length && (openedLast || (!fence && MARKUP_ONLY_RE.test(out.at(-1))))) out.pop()
  else if (lastOpen && fence && out.length && /^\s*`{1,2}\s*$/.test(out.at(-1))) out.pop()
  return out.join('\n')
}

// ── Blocks ───────────────────────────────────────────────────────────────────

const LIST_RE = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*)$/
const QUOTE_RE = /^ {0,3}>/

function headingOf(line) {
  const m = line.match(/^ {0,3}(#{1,6})(?:[ \t]+|$)/)
  if (!m) return null
  let text = line.slice(m[0].length).trim()
  // Closing hashes ("## Title ##") are not part of the title.
  let j = text.length
  while (j > 0 && text[j - 1] === '#') j--
  if (j < text.length && (j === 0 || text[j - 1] === ' ')) text = text.slice(0, j).trimEnd()
  return { level: m[1].length, text }
}

function isRule(line) {
  const t = line.replace(/\s/g, '')
  return t.length >= 3 && /^[-*_]+$/.test(t) && new Set(t).size === 1
}

const isBlank = (l) => !l.trim()
const isTableStart = (lines, i) => isPipeRow(lines[i]) && i + 1 < lines.length && isSeparatorRow(lines[i + 1])

function startsBlock(lines, i) {
  const l = lines[i]
  return !!(fenceOf(l) || headingOf(l) || QUOTE_RE.test(l) || isRule(l) || LIST_RE.test(l) && /\S/.test(l.replace(LIST_RE, '$3')) || isTableStart(lines, i))
}

/** "Term: value" with a short term (a few words, no sentence inside it). */
const KV_RE = /^(?:\*\*)?([^*:\n]{1,40}?)(?::\*\*|\*\*:|:)[ \t]+(\S.*)$/
function keyValue(line) {
  const m = line.trim().match(KV_RE)
  if (!m) return null
  const term = m[1].trim()
  if (!term || term.split(/\s+/).length > 5 || /[.!?;,]|https?$/i.test(term) || /^\d/.test(term)) return null
  return { term, value: m[2].trim() }
}

/** A list item's lead-in term ("Cost: …" or "**Cost:** …"), kept apart for the Label style. */
function leadIn(text) {
  const m = text.match(/^(?:\*\*([^*\n]{1,48}?):\*\*|([^*:\n`[\]]{1,48}?):)[ \t]+(?=\S)/)
  if (!m) return { lead: null, text }
  const term = (m[1] ?? m[2]).trim()
  if (!term || term.split(/\s+/).length > 6 || /[.!?;]/.test(term) || /^https?$/i.test(term)) return { lead: null, text }
  return { lead: term, text: text.slice(m[0].length) }
}

function alignOf(cell) {
  const c = cell.trim()
  if (c.startsWith(':') && c.endsWith(':')) return 'center'
  if (c.endsWith(':')) return 'right'
  return null
}

const NUMERIC_RE = /^[-+−]?[$£€]?\s?\d[\d,.]*\s?(?:%|k|m|x)?$/i

/**
 * Blocks: { type, src, ... } where `src` is the block's own source text, so
 * a block that has stopped changing can keep its rendering while the rest of
 * the reply streams in.
 */
export function parseReply(text) {
  const lines = String(text ?? '').split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const start = i
    const src = () => lines.slice(start, i).join('\n')

    if (isBlank(line)) { i++; continue }

    const f = fenceOf(line)
    if (f) {
      i++
      const body = []
      let closed = false
      while (i < lines.length) {
        const g = fenceOf(lines[i])
        if (g && g.char === f.char && g.len >= f.len && !g.info) { closed = true; i++; break }
        body.push(lines[i])
        i++
      }
      blocks.push({ type: 'code', lang: f.info.split(/\s+/)[0].slice(0, 24).toLowerCase(), code: body.join('\n'), closed, src: src() })
      continue
    }

    const h = headingOf(line)
    if (h) {
      i++
      if (h.text) blocks.push({ type: 'heading', level: h.level, text: h.text, src: src() })
      continue
    }

    if (isRule(line)) { i++; blocks.push({ type: 'rule', src: src() }); continue }

    if (isTableStart(lines, i)) {
      const headers = splitRow(lines[i])
      const align = splitRow(lines[i + 1]).map(alignOf)
      i += 2
      const rows = []
      while (i < lines.length && isPipeRow(lines[i]) && !isBlank(lines[i])) {
        const cells = splitRow(lines[i])
        rows.push(headers.map((_, c) => cells[c] ?? ''))
        i++
      }
      const numeric = headers.map((_, c) => rows.length > 0 && rows.every((r) => NUMERIC_RE.test(r[c].replace(/\*\*/g, '').trim())))
      blocks.push({ type: 'table', headers, align, numeric, rows, src: src() })
      continue
    }

    if (QUOTE_RE.test(line)) {
      const body = []
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        // Nested quotes are shown at one level.
        body.push(lines[i].replace(/^(?:\s{0,3}>\s?)+/, ''))
        i++
      }
      const paras = body.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
      blocks.push({ type: 'quote', paras, src: src() })
      continue
    }

    const li = line.match(LIST_RE)
    if (li && li[3] !== undefined && li[3].trim()) {
      blocks.push(readList(lines, i, (next) => { i = next }))
      continue
    }

    // Paragraph: until a blank line or the start of another block.
    const body = [line.trim()]
    i++
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) { body.push(lines[i].trim()); i++ }
    const kv = body.length >= 2 ? body.map(keyValue) : null
    if (kv && kv.every(Boolean)) blocks.push({ type: 'pairs', items: kv, src: src() })
    else blocks.push({ type: 'paragraph', text: body.join('\n'), src: src() })
  }
  return blocks
}

/** A list of two levels at most: deeper items are shown at the second level. */
function readList(lines, from, done) {
  const first = lines[from].match(LIST_RE)
  const base = first[1].length
  const ordered = /\d/.test(first[2])
  const list = { type: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, items: [] }
  let i = from
  let last = null // the item text continues on following lines
  while (i < lines.length) {
    const line = lines[i]
    const m = line.match(LIST_RE)
    if (m && m[3] !== undefined && m[3].trim()) {
      const indent = m[1].length
      const isOrdered = /\d/.test(m[2])
      const level = indent - base >= 2 && list.items.length ? 2 : 1
      if (level === 1) {
        if (isOrdered !== ordered) break
        const item = { ...leadIn(m[3].trim()), sub: [] }
        list.items.push(item)
        last = item
      } else {
        const parent = list.items.at(-1)
        let sub = parent.sub.at(-1)
        if (!sub || sub.ordered !== isOrdered) {
          sub = { ordered: isOrdered, start: isOrdered ? parseInt(m[2], 10) : 1, items: [] }
          parent.sub.push(sub)
        }
        const item = leadIn(m[3].trim())
        sub.items.push(item)
        last = item
      }
      i++
      continue
    }
    if (isBlank(line)) {
      // A loose list (blank lines between items) is still one list.
      let j = i
      while (j < lines.length && isBlank(lines[j])) j++
      const n = j < lines.length ? lines[j].match(LIST_RE) : null
      if (n && n[3] !== undefined && n[3].trim() && (n[1].length - base >= 2 || /\d/.test(n[2]) === ordered)) { i = j; last = null; continue }
      // An indented paragraph under an item belongs to it.
      if (j < lines.length && /^ {2,}\S/.test(lines[j]) && list.items.length && !LIST_RE.test(lines[j])) {
        const target = last ?? list.items.at(-1)
        target.text += `\n${lines[j].trim()}`
        i = j + 1
        last = target
        continue
      }
      break
    }
    // A wrapped line continues the item, unless it starts a block of its own.
    if (last && !startsBlock(lines, i)) { last.text += `\n${line.trim()}`; i++; continue }
    break
  }
  list.src = lines.slice(from, i).join('\n')
  done(i)
  return list
}

/** Heading levels relative to the reply: the shallowest is A (h3), the next B (h4), the rest C (h5). */
export function headingTags(blocks) {
  const levels = [...new Set(blocks.filter((b) => b.type === 'heading').map((b) => b.level))].sort((a, b) => a - b)
  return Object.fromEntries(levels.map((l, i) => [l, Math.min(3 + i, 5)]))
}

// ── Inline ───────────────────────────────────────────────────────────────────

/** A link target the reply may use, or null: http, https, mailto and in-app paths only. */
export function safeReplyHref(raw) {
  const v = String(raw ?? '').trim().replace(/^<|>$/g, '')
  if (!v || v.length > 2048 || /\s/.test(v) || [...v].some((ch) => ch.charCodeAt(0) < 32)) return null
  if (isAppPath(v)) return { kind: 'app', href: v }
  if (/^mailto:/i.test(v)) return /^mailto:[^\s@<>()"'\\,;:]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/i.test(v) ? { kind: 'mailto', href: v } : null
  const ext = safeExternalUrl(v)
  return ext ? { kind: 'external', href: ext } : null
}

const isWordChar = (c) => !!c && /[\p{L}\p{N}]/u.test(c)
const PUNCT = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'

/**
 * Inline tokens: text, br, code, strong, em, link, cite, image (shown as its
 * alt text). Markup that is not closed stays as typed, so a reply that is
 * still streaming shows "**Cost" until the closing ** arrives.
 */
export function parseInline(src, depth = 0, { links = true } = {}) {
  const s = String(src ?? '')
  if (depth > MAX_INLINE_DEPTH) return s ? [{ t: 'text', v: s }] : []
  const out = []
  let buf = ''
  const flush = () => { if (buf) { out.push({ t: 'text', v: buf }); buf = '' } }
  const none = new Map() // delimiter → position from which it has no closer
  const find = (key, from) => {
    const n = none.get(key)
    if (n !== undefined && from >= n) return -1
    const j = s.indexOf(key, from)
    if (j < 0) none.set(key, Math.min(n ?? Infinity, from))
    return j
  }

  let i = 0
  while (i < s.length) {
    const c = s[i]

    if (c === '\\' && PUNCT.includes(s[i + 1] ?? ' ')) { buf += s[i + 1]; i += 2; continue }
    if (c === '\n') { flush(); out.push({ t: 'br' }); i++; continue }

    if (c === '`') {
      let n = 1
      while (s[i + n] === '`') n++
      const fence = '`'.repeat(n)
      let j = find(fence, i + n)
      while (j >= 0 && (s[j + n] === '`' || s[j - 1] === '`')) j = find(fence, j + 1)
      if (j > i + n) {
        let code = s.slice(i + n, j)
        if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ')) code = code.slice(1, -1)
        flush(); out.push({ t: 'code', v: code.replace(/\n/g, ' ') }); i = j + n; continue
      }
      buf += fence; i += n; continue
    }

    if (c === '[') {
      const tag = s.slice(i, i + 5).match(/^\[F(\d{1,2})\]/)
      if (tag) { flush(); out.push({ t: 'cite', tag: `F${tag[1]}` }); i += tag[0].length; continue }
    }

    if ((c === '[' || (c === '!' && s[i + 1] === '[')) && links) {
      const open = c === '!' ? i + 1 : i
      const close = find(']', open + 1)
      if (close > open && s[close + 1] === '(' && !s.slice(open + 1, close).includes('[')) {
        // The target may hold balanced brackets ("alert(1)"); look at most 2 KB ahead.
        let end = -1
        for (let j = close + 2, depth = 0; j < s.length && j - close < 2050; j++) {
          if (s[j] === '\n') break
          if (s[j] === '(') depth++
          else if (s[j] === ')') { if (depth === 0) { end = j; break } depth-- }
        }
        if (end > close + 1) {
          const label = s.slice(open + 1, close)
          const target = s.slice(close + 2, end).trim().split(/\s+/)[0]
          flush()
          if (c === '!') out.push({ t: 'image', alt: label })
          else {
            const href = safeReplyHref(target)
            out.push(href ? { t: 'link', ...href, c: parseInline(label, depth + 1, { links: false }) } : { t: 'span', c: parseInline(label, depth + 1, { links: false }) })
          }
          i = end + 1
          continue
        }
      }
    }

    if (links && (c === 'h' || c === 'H') && !isWordChar(s[i - 1]) && /^https?:\/\//i.test(s.slice(i, i + 8))) {
      let j = i
      while (j < s.length && !/[\s<>"`]/.test(s[j])) j++
      let url = s.slice(i, j)
      while (url && (".,;:!?']*_".includes(url.at(-1)) || (url.endsWith(')') && !url.includes('(')))) url = url.slice(0, -1)
      const href = safeReplyHref(url)
      if (href && url.length > 8) { flush(); out.push({ t: 'link', ...href, c: [{ t: 'text', v: url }] }); i += url.length; continue }
    }

    if (c === '*' || c === '_') {
      const two = s[i + 1] === c
      const key = two ? c + c : c
      const after = s[i + key.length]
      const opens = after && !/\s/.test(after) && after !== c && !(c === '_' && isWordChar(s[i - 1]))
      if (opens) {
        let j = find(key, i + key.length)
        // A single * must not close on half of a **.
        while (j >= 0 && !two && (s[j + 1] === c || s[j - 1] === c)) j = find(key, j + 2)
        if (j > i + key.length && !/\s/.test(s[j - 1]) && !(c === '_' && isWordChar(s[j + key.length]))) {
          flush()
          out.push({ t: two ? 'strong' : 'em', c: parseInline(s.slice(i + key.length, j), depth + 1, { links }) })
          i = j + key.length
          continue
        }
      }
      buf += key; i += key.length; continue
    }

    buf += c
    i++
  }
  flush()
  return out
}

// ── Plain text (Copy reply) ──────────────────────────────────────────────────

export function inlinePlain(tokens) {
  return tokens.map((k) => {
    if (k.t === 'text' || k.t === 'code') return k.v
    if (k.t === 'br') return '\n'
    if (k.t === 'cite') return `[${k.tag}]`
    if (k.t === 'image') return `[${k.alt}]`
    return inlinePlain(k.c ?? [])
  }).join('')
}

const plain = (s) => inlinePlain(parseInline(s))

/** The reply as it reads on screen: "-" and "1." markers, tables as tab-separated rows, no action block. */
export function replyPlainText(text) {
  const out = []
  for (const b of parseReply(normalizeReply(text))) {
    if (b.type === 'heading') out.push(plain(b.text))
    else if (b.type === 'paragraph') out.push(plain(b.text))
    else if (b.type === 'pairs') out.push(b.items.map((p) => `${plain(p.term)}: ${plain(p.value)}`).join('\n'))
    else if (b.type === 'quote') out.push(b.paras.map(plain).join('\n\n'))
    else if (b.type === 'code') out.push(b.code)
    else if (b.type === 'table') out.push([b.headers, ...b.rows].map((r) => r.map(plain).join('\t')).join('\n'))
    else if (b.type === 'list') {
      const item = (it, marker, pad) => `${pad}${marker} ${it.lead ? `${plain(it.lead)}: ` : ''}${plain(it.text).replace(/\n/g, `\n${pad}   `)}`
      out.push(b.items.map((it, n) => [
        item(it, b.ordered ? `${b.start + n}.` : '-', ''),
        ...it.sub.flatMap((sub) => sub.items.map((x, k) => item(x, sub.ordered ? `${String.fromCharCode(97 + ((sub.start - 1 + k) % 26))}.` : '-', '   '))),
      ].join('\n')).join('\n'))
    }
  }
  return out.filter(Boolean).join('\n\n')
}
