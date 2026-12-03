// Typeface correction (2026-12-02): the sprint PDF embeds Public Sans and
// Hanken Grotesk and no other font, the running header and footer and a code
// block included (Chromium sets <pre> and <code> in its monospace face unless
// told otherwise).

import { describe, it, expect, afterAll } from 'vitest'
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib'
import { renderSprintPdf, type SprintItem } from '../sprintPdf.js'
import { renderClientPdf } from '../clientPdf.js'
import { closeHtmlPdfBrowser } from '../htmlPdf.js'
import { fontFace } from '../brand.js'

const item = {
  id: 'pz_fonts',
  conceptTitle: 'PlotTracker',
  shortSummary: 'A tracker for plot allocation.',
  problemStatement: 'Waiting lists for allotments run for years and applicants never hear back.',
  verdict: 'VALIDATE',
  verdictRationale: 'Composite 64: worth testing with two councils.',
  compositeScore: 64,
  status: 'complete',
  stage2: [{ id: 'p1', title: 'No visibility', description: 'Applicants never hear back.', severity: 'critical' }],
  stage3: [{ id: 's1', title: 'Queue page', pitch: 'A public queue page.', addressesPainIds: ['p1'] }],
  stage5: { pillars: { Desirability: { weight: 25, score: 8 } } },
  stage6: { next30Days: ['Interview five officers — success = three agree to a pilot'] },
  intentDiscovery: '## What they are trying to do\n\nRun `plot-tracker` with ID `pz_123` and keep the list moving.\n\n```\nnpm run build\n```\n',
} as unknown as SprintItem

/** Every font name the PDF carries (BaseFont and FontName), without the subset prefix. */
async function embeddedFonts(pdf: Buffer): Promise<string[]> {
  const doc = await PDFDocument.load(pdf)
  const names = new Set<string>()
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue
    for (const key of ['BaseFont', 'FontName']) {
      const v = obj.get(PDFName.of(key))
      if (v instanceof PDFName) names.add(v.decodeText().replace(/^[A-Z]{6}\+/, ''))
    }
  }
  return [...names].sort()
}

describe('the sprint PDF', () => {
  afterAll(() => closeHtmlPdfBrowser())

  it('has both faces on disk to embed', () => {
    expect(fontFace().missing).toEqual([])
  })

  it('embeds Public Sans and Hanken Grotesk only', async () => {
    const pdf = await renderSprintPdf(item, { stamp: new Date('2026-11-01') })
    const fonts = await embeddedFonts(pdf)
    expect(fonts.length).toBeGreaterThan(0)
    for (const f of fonts) expect(f).toMatch(/^(Public-?Sans|Hanken-?Grotesk)(-|$)/i)
    expect(fonts.some((f) => /^Public-?Sans/i.test(f))).toBe(true)
    expect(fonts.some((f) => /^Hanken-?Grotesk/i.test(f))).toBe(true)
  }, 90_000)

  it('the client report renders and embeds the same two faces only', async () => {
    const pdf = await renderClientPdf({
      id: 'pz_client_fonts', title: 'Repeat prescriptions are slow', projectMode: 'client_discovery',
      problemStatement: 'Patients call several times to ask whether a refill is ready.',
      hypotheses: [{ id: 'h1', statement: 'Patients would use a status page.', type: 'user', status: 'assumed', risk: 'high' }],
    } as unknown as SprintItem, { stamp: new Date('2026-11-01'), attachments: [] })
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(5)
    for (const f of await embeddedFonts(pdf)) expect(f).toMatch(/^(Public-?Sans|Hanken-?Grotesk)(-|$)/i)
  }, 90_000)
})
