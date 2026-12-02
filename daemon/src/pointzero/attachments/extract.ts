// daemon/src/pointzero/attachments/extract.ts — text out of an attached file
// (unattended update §3, AT-9, AT-10). Local only: nothing here talks to the
// network.
//
// Supported: PDF (pdfjs-dist), DOCX (mammoth), TXT, Markdown, CSV, up to
// 20 MB. Anything else, an encrypted PDF, or a file whose text cannot be
// read is kept as "stored only" with a message saying why.

export const MAX_BYTES = 20 * 1024 * 1024
export const MAX_TEXT = 2_000_000
export const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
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
  if (!TYPES[ext]) return { status: 'unsupported', text: '', pages: null, message: `PointZero cannot read .${ext || '?'} files; it is kept as stored only. Readable types: PDF, DOCX, TXT, Markdown, CSV.` }
  try {
    if (ext === 'pdf') return await pdfText(buf)
    if (ext === 'docx') return await docxText(buf)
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
