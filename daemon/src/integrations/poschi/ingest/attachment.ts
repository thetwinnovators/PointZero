// daemon/src/integrations/poschi/ingest/attachment.ts
//
// Deciding whether a file is what it says it is.
//
// ── Three checks, because each is individually forgeable ─────────────────────
//
// The extension is chosen by whoever named the file. The MIME type is a header
// the sender wrote. Both are claims, not evidence, and a mail client will
// happily forward `metrics.json` declared `application/json` containing a PE
// executable. So the bytes get the final word: a magic-number check on the
// actual content is the only one of the three the sender cannot simply assert.
//
// None of the three is sufficient alone, which is why all three must agree
// rather than any one passing.
//
// ── Why JSON and CSV outrank PDF ─────────────────────────────────────────────
//
// A PDF is a rendering. Reading numbers back out of one means parsing a layout
// that was built for eyes, and every such parse is a guess that fails silently
// when the template changes. The JSON is the same figures before they were
// drawn. So the PDF is kept as the human artefact and never consulted for a
// value while structured data exists.
//
// ── Archives are refused outright in v1 ──────────────────────────────────────
//
// An archive is a container whose contents are unknown until expanded, and
// expanding attacker-supplied archives is its own class of bug: path traversal
// through crafted entry names, and decompression bombs that are small on the
// wire and enormous in memory. Nothing in this workflow needs one.

import { createHash } from 'node:crypto'

export type AttachmentRole = 'structured' | 'preview'

export interface AllowedType {
  mime: string
  extensions: string[]
  role: AttachmentRole
  /** Leading bytes that prove the type, where the format has them. Text
   *  formats do not, and are judged on decodability instead. */
  signature?: number[]
}

/**
 * What may arrive. `role` is the important column: `structured` files are read
 * for figures, `preview` files are stored and never parsed for a value.
 */
export const ALLOWED_TYPES: readonly AllowedType[] = [
  { mime: 'application/json', extensions: ['.json'], role: 'structured' },
  { mime: 'text/csv', extensions: ['.csv'], role: 'structured' },
  { mime: 'text/markdown', extensions: ['.md', '.markdown'], role: 'preview' },
  { mime: 'application/pdf', extensions: ['.pdf'], role: 'preview', signature: [0x25, 0x50, 0x44, 0x46] },
] as const

/**
 * Signatures that are refused however they are labelled.
 *
 * Listed explicitly rather than inferred, so the refusal can say what it found.
 * ZIP is here and stays here: an .xlsx and a .docx are also ZIPs, so allowing
 * the signature to support one format would admit every other container too.
 */
const REFUSED_SIGNATURES: Array<{ bytes: number[]; label: string }> = [
  { bytes: [0x50, 0x4b, 0x03, 0x04], label: 'a ZIP archive' },
  { bytes: [0x50, 0x4b, 0x05, 0x06], label: 'an empty ZIP archive' },
  { bytes: [0x1f, 0x8b], label: 'a gzip archive' },
  { bytes: [0x52, 0x61, 0x72, 0x21], label: 'a RAR archive' },
  { bytes: [0x37, 0x7a, 0xbc, 0xaf], label: 'a 7-Zip archive' },
  { bytes: [0x4d, 0x5a], label: 'a Windows executable' },
  { bytes: [0x7f, 0x45, 0x4c, 0x46], label: 'an ELF executable' },
  { bytes: [0xca, 0xfe, 0xba, 0xbe], label: 'a Mach-O or Java class file' },
  { bytes: [0x23, 0x21], label: 'a script with a shebang' },
]

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

export type AttachmentRejectionCode =
  | 'unsupported_extension'
  | 'unsupported_mime'
  | 'mime_extension_mismatch'
  | 'signature_mismatch'
  | 'refused_format'
  | 'too_large'
  | 'empty'
  | 'undecodable'

export interface AttachmentRejection {
  code: AttachmentRejectionCode
  detail: string
}

export interface ValidatedAttachment {
  /** Server-generated. The sender's filename is never used on disk — it is
   *  attacker-controlled text and a path-traversal surface for no benefit. */
  storedName: string
  /** The original, kept for display only, never for filesystem use. */
  declaredFilename: string
  mime: string
  role: AttachmentRole
  bytes: number
  /** SHA-256 of the content. The dedupe key, and what an audit record pins so
   *  "the same report" can be distinguished from "a report with the same id". */
  sha256: string
}

export type AttachmentCheck =
  | { ok: true; attachment: ValidatedAttachment }
  | { ok: false; rejections: AttachmentRejection[] }

function extensionOf(filename: string): string {
  const m = String(filename ?? '').toLowerCase().match(/(\.[a-z0-9]+)$/)
  return m ? m[1]! : ''
}

function startsWith(buf: Buffer, bytes: number[]): boolean {
  if (buf.length < bytes.length) return false
  return bytes.every((b, i) => buf[i] === b)
}

/** Whether a buffer is plausibly the text it claims to be. Control bytes that
 *  are not whitespace are the giveaway that something binary was relabelled. */
function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4096))
  for (const byte of sample) {
    if (byte === 0) return false
    if (byte < 0x09) return false
    if (byte > 0x0d && byte < 0x20) return false
  }
  return true
}

/**
 * Validate one attachment.
 *
 * Every rejection is collected, and the id is generated here rather than taken
 * from the message, so a caller cannot end up writing a file the sender named.
 */
export function checkAttachment(input: {
  filename: string
  declaredMime: string
  content: Buffer
  /** Supplied by the caller so stored names are deterministic in tests. */
  id?: string
}): AttachmentCheck {
  const out: AttachmentRejection[] = []
  const content = input.content ?? Buffer.alloc(0)
  const ext = extensionOf(input.filename)
  const declared = String(input.declaredMime ?? '').toLowerCase().split(';')[0]!.trim()

  if (content.length === 0) {
    return { ok: false, rejections: [{ code: 'empty', detail: 'the attachment is empty' }] }
  }
  if (content.length > MAX_ATTACHMENT_BYTES) {
    out.push({
      code: 'too_large',
      detail: `${content.length} bytes, over the ${MAX_ATTACHMENT_BYTES} limit`,
    })
  }

  // The bytes first — a refused format is refused whatever it is called, and
  // saying so before the naming complaints puts the real reason at the top.
  for (const refused of REFUSED_SIGNATURES) {
    if (startsWith(content, refused.bytes)) {
      out.push({
        code: 'refused_format',
        detail: `the content is ${refused.label}, which this pipeline does not accept in any form`,
      })
    }
  }

  const byExt = ALLOWED_TYPES.find((t) => t.extensions.includes(ext))
  const byMime = ALLOWED_TYPES.find((t) => t.mime === declared)

  if (!byExt) {
    out.push({
      code: 'unsupported_extension',
      detail: `"${ext || 'no extension'}" is not accepted `
        + `(allowed: ${ALLOWED_TYPES.flatMap((t) => t.extensions).join(', ')})`,
    })
  }
  if (!byMime) {
    out.push({
      code: 'unsupported_mime',
      detail: `"${declared || 'no MIME type'}" is not accepted `
        + `(allowed: ${ALLOWED_TYPES.map((t) => t.mime).join(', ')})`,
    })
  }
  if (byExt && byMime && byExt.mime !== byMime.mime) {
    out.push({
      code: 'mime_extension_mismatch',
      detail: `the name says ${byExt.mime} and the header says ${byMime.mime}. `
        + 'A file disagreeing with itself is not read.',
    })
  }

  const type = byExt && byMime && byExt.mime === byMime.mime ? byExt : null
  if (type) {
    if (type.signature && !startsWith(content, type.signature)) {
      out.push({
        code: 'signature_mismatch',
        detail: `the content does not begin like a ${type.mime}. Extension and header are both claims; `
          + 'the bytes are the evidence.',
      })
    }
    if (!type.signature && !looksLikeText(content)) {
      out.push({
        code: 'undecodable',
        detail: `declared ${type.mime} but the content contains binary bytes`,
      })
    }
  }

  if (out.length > 0) return { ok: false, rejections: out }

  const sha256 = createHash('sha256').update(content).digest('hex')
  const id = input.id ?? sha256.slice(0, 16)

  return {
    ok: true,
    attachment: {
      // Generated from the hash, not from anything the sender chose.
      storedName: `poschi-${id}${type!.extensions[0]}`,
      declaredFilename: String(input.filename ?? ''),
      mime: type!.mime,
      role: type!.role,
      bytes: content.length,
      sha256,
    },
  }
}

/**
 * Pick the attachment to read figures from.
 *
 * Structured wins, always, and a PDF alongside one is never consulted. Returns
 * null when nothing structured arrived — which is a rejection of the whole
 * email rather than a reason to fall back to parsing the PDF.
 */
export function primaryStructured(
  attachments: ValidatedAttachment[],
): ValidatedAttachment | null {
  // JSON before CSV: the schema is expressed in JSON, and a CSV of the same
  // figures has already lost the nesting that carries data quality.
  return attachments.find((a) => a.mime === 'application/json')
    ?? attachments.find((a) => a.mime === 'text/csv')
    ?? null
}
