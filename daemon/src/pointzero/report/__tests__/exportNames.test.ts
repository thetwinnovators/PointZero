// The sprint PDF carries no retired name (PRD §2, FR-25, FR-30): not in its
// body, not in its running header and footer, not in its document properties.
// Renders a real PDF (Playwright), so it is the slowest test here.

import { describe, it, expect, beforeAll } from 'vitest'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import { renderSprintHtml, renderSprintPdf, runningChrome, type SprintItem } from '../sprintPdf.js'

type Finder = (text: string, patterns?: unknown) => Array<{ name: string; excerpt: string }>
let findRetired: Finder, ALL: unknown

// Outside the daemon's rootDir, so loaded at run time rather than imported.
beforeAll(async () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const m = await import(pathToFileURL(resolve(here, '../../../../../scripts/pointzero/retiredNames.mjs')).href)
  findRetired = m.findRetired
  ALL = [...m.RETIRED, ...m.OTHER_APPS]
})

const item = {
  id: 'pz_names', title: 'Allotment waiting lists', problemStatement: 'Waiting lists run for years.', status: 'complete',
  conceptTitle: 'PlotTracker', shortSummary: 'A tracker for plot allocation.', compositeScore: 68, verdict: 'VALIDATE',
  verdictRationale: 'Composite 68 is promising; weakest pillar is Defensibility at 5/10.',
  problemDiscovery: '## 1. Who decides?\n**Who decides on allocation?**\nThe parks officer.',
  stage1: { who: 'applicants', what: 'no visibility', evidence: ['ten interviews'] },
  stage2: [{ id: 'p1', title: 'No visibility', description: 'Applicants never hear back.', severity: 4 }],
  stage3: [{ id: 's1', title: 'Queue page', pitch: 'A public queue page.', addressesPainIds: ['p1'] }],
  stage4: [{ name: 'Tech', weightPct: 20, modelScore: 7 }],
  stage5: { pillars: { Desirability: { score: 8 }, Feasibility: { score: 7 }, Viability: { score: 6 }, Defensibility: { score: 5 }, Responsibility: { score: 7 } }, compositeScore: 68 },
  stage6: { conceptTitle: 'PlotTracker', wedge: 'B2B_SAAS', next30Days: ['Interview five officers'] },
  createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:30:00.000Z',
} as unknown as SprintItem

describe('sprint PDF', () => {
  it('body and running header/footer name only PointZero', () => {
    const html = renderSprintHtml(item, '2026-11-01')
    const { header, footer } = runningChrome(item, '2026-11-01')
    expect(findRetired(html, ALL)).toEqual([])
    expect(findRetired(header + footer, ALL)).toEqual([])
    expect(header).toContain('PointZero')
    expect(footer).toContain('PointZero')
  })

  it('document properties name only PointZero', async () => {
    const bytes = await renderSprintPdf(item)
    // updateMetadata: false, or pdf-lib rewrites Producer to its own name while loading.
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    const props = [doc.getTitle(), doc.getAuthor(), doc.getSubject(), doc.getCreator(), doc.getProducer(), doc.getKeywords()].filter(Boolean).join(' | ')
    expect(findRetired(props, ALL)).toEqual([])
    expect(doc.getTitle()).toContain('PointZero')
    expect(doc.getProducer()).toBe('PointZero')
  }, 60_000)
})
