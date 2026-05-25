// Dispatcher for file → text extraction. Each format lives in its own module
// and is loaded lazily so the main bundle isn't bloated by parsers the user
// might never trigger.
//
// Returns { text, originalUrl?, kind? } on success, { error } on failure.
// `originalUrl` — a blob: URL pointing at the original file (valid for this
//   browser session only; created by the extractor when the format supports
//   native in-browser rendering, e.g. PDF). Revoked automatically by the
//   viewer on unmount.
// `kind` — extractor hint for the viewer ('pdf' | undefined).
// Callers (Documents bulk uploader, paste modal) decide how to surface
// failures.

const HANDLERS = {
  pdf:      () => import('./pdf.js').then((m) => m.extractPdf),
  docx:     () => import('./docx.js').then((m) => m.extractDocx),
  xlsx:     () => import('./xlsx.js').then((m) => m.extractXlsx),
  xls:      () => import('./xlsx.js').then((m) => m.extractXlsx),
  pptx:     () => import('./pptx.js').then((m) => m.extractPptx),
  eml:      () => import('./eml.js').then((m) => m.extractEml),
  txt:      () => Promise.resolve((f) => f.text()),
  md:       () => Promise.resolve((f) => f.text()),
  markdown: () => Promise.resolve((f) => f.text()),
}

// Pre-2007 binary Office formats. No good browser-side library; the practical
// fix is to convert in the original app, so we surface that hint immediately
// instead of failing with a cryptic error.
const LEGACY_HINTS = {
  doc: 'Save as .docx in Word, then re-upload.',
  ppt: 'Save as .pptx in PowerPoint, then re-upload.',
  xlsb: 'Save as .xlsx in Excel, then re-upload.',
}

export const SUPPORTED_EXTENSIONS = Object.keys(HANDLERS)

// Picker `accept` attribute — extensions plus a few MIME types so drag-drop
// and OS file pickers behave as expected.
export const ACCEPT_ATTR = [
  ...SUPPORTED_EXTENSIONS.map((e) => `.${e}`),
  'text/plain',
  'text/markdown',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'message/rfc822',
].join(',')

export function extensionOf(name) {
  const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/)
  return m ? m[1] : ''
}

export async function extractDocument(file) {
  const ext = extensionOf(file.name)
  const hint = LEGACY_HINTS[ext]
  if (hint) return { error: `Legacy .${ext} not supported — ${hint}` }

  const loader = HANDLERS[ext]
  if (!loader) return { error: `Unsupported format: .${ext || '?'}` }

  try {
    const handler = await loader()
    const out = await handler(file)
    // Handlers may return a plain string (legacy) or a structured object
    // { text, originalUrl?, kind? } for formats that support native rendering.
    const text = typeof out === 'string' ? out : out?.text
    if (!text || !String(text).trim()) {
      return { error: 'No text extracted (file may be empty, scanned, or image-only).' }
    }
    if (typeof out === 'object' && out !== null) {
      return {
        text:        String(text).trim(),
        originalUrl: out.originalUrl ?? null,
        kind:        out.kind ?? null,
      }
    }
    return { text: String(text).trim() }
  } catch (err) {
    return { error: err?.message || `Failed to parse .${ext}` }
  }
}
