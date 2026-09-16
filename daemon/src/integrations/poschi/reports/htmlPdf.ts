// daemon/src/integrations/poschi/reports/htmlPdf.ts
//
// HTML to PDF, through the browser the daemon already carries.
//
// ── Determinism is the requirement, not a nicety ─────────────────────────────
//
// The approval binds to a sha256 of these bytes, so the same report version has
// to render to the same file every time. Two things would break that and both
// are defaults:
//
//   `displayHeaderFooter` stamps a date. Off.
//   PDF metadata carries a creation time. Chromium writes one, so the bytes are
//   post-processed to stamp the report's own `updatedAt` instead — the same
//   value the old renderer used, chosen because it is stable for a version
//   while a clock is not.
//
// Without that, a document could never be shown to be the one that was
// approved, and the whole approval chain would be decorative.

import { chromium, type Browser } from 'playwright'
import { PDFDocument } from 'pdf-lib'

let shared: Browser | null = null

/** One browser for the process. Launching Chromium costs about a second, and a
 *  weekly report that takes a second longer is fine — a batch of twelve that
 *  launches twelve browsers is not. */
async function browser(): Promise<Browser> {
  if (shared && shared.isConnected()) return shared
  shared = await chromium.launch({ args: ['--font-render-hinting=none'] })
  return shared
}

export async function closeHtmlPdfBrowser(): Promise<void> {
  if (shared) { await shared.close().catch(() => {}); shared = null }
}

export interface HtmlPdfOptions {
  /** Stamped as the creation and modification date, so the bytes are stable for
   *  a given report version. Never the clock. */
  stamp: Date
  title: string
  subject?: string
}

export async function htmlToPdf(html: string, o: HtmlPdfOptions): Promise<Buffer> {
  const b = await browser()
  const page = await b.newPage()
  try {
    // `setContent` with no network: everything — font, marks, charts — is
    // inlined, so nothing can be missing because a fetch failed silently and
    // left a fallback face on a client's desk.
    await page.setContent(html, { waitUntil: 'load' })
    await page.emulateMedia({ media: 'print' })
    const raw = await page.pdf({
      width: '297mm',
      height: '210mm',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      margin: { top: '0', right: '0', bottom: '0', left: '0' },
    })

    // Restamp so the bytes do not change between two renders of one version.
    const doc = await PDFDocument.load(raw)
    doc.setTitle(o.title)
    if (o.subject) doc.setSubject(o.subject)
    doc.setProducer('FlowAgent')
    doc.setCreator('FlowAgent Poschi Report Export')
    doc.setCreationDate(o.stamp)
    doc.setModificationDate(o.stamp)
    return Buffer.from(await doc.save())
  } finally {
    await page.close().catch(() => {})
  }
}
