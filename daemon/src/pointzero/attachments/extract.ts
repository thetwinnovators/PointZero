// daemon/src/pointzero/attachments/extract.ts — text out of an attached file
// (unattended update §3, AT-9, AT-10). Local only: nothing here talks to the
// network.
//
// Supported: PDF (pdfjs-dist), DOCX (mammoth), PPTX (slide and note text,
// user 2026-12-07), TXT, Markdown, CSV, up to
// 20 MB. Anything else, an encrypted PDF, or a file whose text cannot be
// read is kept as "stored only" with a message saying why.

export const MAX_BYTES = 20 * 1024 * 1024
export const MAX_TEXT = 2_000_000
export const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
}

export interface Extracted {
  status: 'indexed' | 'unsupported' | 'encrypted' | 'unreadable' | 'empty'
  text: string
  pages: number | null
  message: string | null
}

export const extOf = (name: string): string => (String(name).toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1] ?? '')

/** The text of a file, or why there is none. Never throws. */
export async function extractText(name: string, buf: Buffer): Promise<Extracted> {
  const ext = extOf(name)
  if (!TYPES[ext]) return { status: 'unsupported', text: '', pages: null, message: `PointZero cannot read .${ext || '?'} files; it is kept as stored only. Readable types: PDF, DOCX, PPTX, TXT, Markdown, CSV.` }
  try {
    if (ext === 'pdf') return await pdfText(buf)
    if (ext === 'docx') return await docxText(buf)
    if (ext === 'pptx') return await pptxText(buf)
    const text = buf.toString('utf8').replace(/^﻿/, '')
    if (text.includes('\u0000')) return { status: 'unreadable', text: '', pages: null, message: 'This file is not plain text, so it cannot be read. It is kept as stored only.' }
    return done(text, null)
  } catch (e) {
    return { status: 'unreadable', text: '', pages: null, message: `The file could not be read (${String((e as Error)?.message ?? e).slice(0, 160)}). It is kept as stored only.` }
  }
}

function done(text: string, pages: number | null): Extracted {
  const clean = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!clean) return { status: 'empty', text: '', pages, message: pages ? 'The PDF has no text layer (it may be scanned images). It is kept as stored only.' : 'The file is empty.' }
  const cut = clean.length > MAX_TEXT
  return { status: 'indexed', text: clean.slice(0, MAX_TEXT), pages, message: cut ? `Only the first ${MAX_TEXT.toLocaleString('en')} characters are indexed; the rest of the file is too long to read.` : null }
}

async function pdfText(buf: Buffer): Promise<Extracted> {
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') return { status: 'unreadable', text: '', pages: null, message: 'The file is named .pdf but is not a PDF. It is kept as stored only.' }
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs')
  let doc: any
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise
  } catch (e: any) {
    if (e?.name === 'PasswordException') return { status: 'encrypted', text: '', pages: null, message: 'The PDF is password-protected, so it cannot be read. It is kept as stored only.' }
    throw e
  }
  const parts: string[] = []
  let size = 0
  for (let i = 1; i <= doc.numPages && size < MAX_TEXT; i++) {
    const page = await doc.getPage(i)
    const tc = await page.getTextContent()
    const text = tc.items.map((it: any) => `${it.str ?? ''}${it.hasEOL ? '\n' : ''}`).join('').trim()
    parts.push(text)
    size += text.length
  }
  const pages = doc.numPages
  await doc.destroy()
  return done(parts.join('\n\n'), pages)
}

async function docxText(buf: Buffer): Promise<Extracted> {
  if (buf.subarray(0, 4).toString('latin1') !== 'PK\u0003\u0004') return { status: 'unreadable', text: '', pages: null, message: 'The file is named .docx but is not a Word document. It is kept as stored only.' }
  const mammoth: any = (await import('mammoth')).default ?? (await import('mammoth'))
  const r = await mammoth.extractRawText({ buffer: buf })
  return done(String(r?.value ?? ''), null)
}

/**
 * A file laid out as it was written, for the person to read (user, 2026-12-09:
 * "make this wider and main the original format"). Word files come back as
 * HTML from mammoth (headings, lists, tables), which the app cleans again
 * before it shows it; TXT, Markdown and CSV as their own text. Other files
 * have no layout to give: the viewer shows the passages. Never throws.
 */
export type Layout = { kind: 'html'; html: string } | { kind: 'text'; ext: string; text: string } | { kind: 'passages' }
export const MAX_LAYOUT = 8 * 1024 * 1024
export async function layoutOf(name: string, buf: Buffer): Promise<Layout> {
  const ext = extOf(name)
  try {
    if (ext === 'docx') {
      if (buf.subarray(0, 4).toString('latin1') !== 'PK\u0003\u0004') return { kind: 'passages' }
      const mammoth: any = (await import('mammoth')).default ?? (await import('mammoth'))
      const r = await mammoth.convertToHtml({ buffer: buf })
      let html = String(r?.value ?? '')
      // Pictures make it too big: the same document without them.
      if (html.length > MAX_LAYOUT) {
        const plain = await mammoth.convertToHtml({ buffer: buf }, { convertImage: mammoth.images.imgElement(() => ({ src: '' })) })
        html = String(plain?.value ?? '')
      }
      return html.trim() && html.length <= MAX_LAYOUT ? { kind: 'html', html } : { kind: 'passages' }
    }
    if (ext === 'txt' || ext === 'md' || ext === 'csv') {
      const text = buf.toString('utf8')
      return text.length <= MAX_LAYOUT ? { kind: 'text', ext, text } : { kind: 'passages' }
    }
  } catch { /* fall back to the passages */ }
  return { kind: 'passages' }
}

const XML_ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unxml = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : XML_ENTITY[e.toLowerCase()] ?? m)

/** The words on a DrawingML part (a slide, its notes): one line per paragraph. */
export function drawingText(xml: string): string {
  return xml.split(/<\/a:p>/)
    .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => unxml(m[1] ?? '')).join('').trim())
    .filter(Boolean).join('\n')
}

async function pptxText(buf: Buffer): Promise<Extracted> {
  if (buf.subarray(0, 4).toString('latin1') !== 'PK\u0003\u0004') return { status: 'unreadable', text: '', pages: null, message: 'The file is named .pptx but is not a PowerPoint file. It is kept as stored only.' }
  const mod: any = await import('jszip')
  const zip = await (mod.default ?? mod).loadAsync(buf)
  const num = (name: string): number => Number(name.match(/(\d+)\.xml$/)?.[1] ?? 0)
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b))
  const parts: string[] = []
  let size = 0
  for (const name of slides) {
    if (size > MAX_TEXT) break
    const n = num(name)
    const body = drawingText(await zip.file(name).async('string'))
    const notesFile = zip.file(`ppt/notesSlides/notesSlide${n}.xml`)
    // A notes page repeats the slide number as text; keep the real notes only.
    const notes = notesFile ? drawingText(await notesFile.async('string')).split('\n').filter((l: string) => !/^\d+$/.test(l)).join('\n') : ''
    const text = [`Slide ${n}`, body, notes ? `Notes: ${notes}` : ''].filter(Boolean).join('\n')
    parts.push(text)
    size += text.length
  }
  return done(parts.join('\n\n'), slides.length || null)
}

/** Split text into passages of about `size` characters on paragraph breaks (AT-9). */
export function chunkText(text: string, size = 900): string[] {
  const paras = text.split(/\n{2,}/)
  const out: string[] = []
  let cur = ''
  for (const p of paras) {
    if (p.length > size) {
      if (cur) { out.push(cur); cur = '' }
      for (let i = 0; i < p.length; i += size) out.push(p.slice(i, i + size))
      continue
    }
    if ((cur + '\n\n' + p).length > size && cur) { out.push(cur); cur = p } else cur = cur ? `${cur}\n\n${p}` : p
  }
  if (cur) out.push(cur)
  return out.slice(0, 3000)
}

const STOP = new Set(['the', 'and', 'for', 'are', 'was', 'what', 'how', 'why', 'who', 'does', 'this', 'that', 'with', 'from', 'about', 'have', 'has', 'can', 'you', 'your', 'our', 'their', 'they', 'which', 'when', 'into', 'there', 'will', 'would', 'should', 'could', 'say', 'says', 'tell', 'me', 'file', 'document'])
export const terms = (q: string): string[] => [...new Set(String(q).toLowerCase().match(/[a-z0-9][a-z0-9'-]{2,}/g) ?? [])].filter((t) => !STOP.has(t))

/** A passage's relevance to the terms: hits, with a little weight for rarer, longer terms. */
export function score(text: string, ts: string[]): number {
  if (!ts.length) return 0
  const low = text.toLowerCase()
  let s = 0
  for (const t of ts) {
    const n = low.split(t).length - 1
    if (n) s += (1 + Math.log(n)) * (t.length > 6 ? 1.5 : 1)
  }
  return s
}
