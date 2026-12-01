// Files PointZero generates in the browser carry no retired name (PRD §2,
// FR-25, FR-30): the PPTX deck (every XML part), the discovery HTML and SVG,
// the one-pager and the PRD markdown.

import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { RETIRED, OTHER_APPS, findRetired } from '../../../../scripts/pointzero/retiredNames.mjs'
import { buildSprintPptx } from '../exportPptx.js'
import { buildDiscoveryHtml } from '../intentDiscoveryExport.js'
import { buildDiscoverySvg } from '../intentDiscoverySvg.js'
import { buildOnePagerMarkdown, buildLandingPagePayload } from '../buildKit.js'
import { buildPrdMarkdown } from '../prd.js'

const ALL = [...RETIRED, ...OTHER_APPS]
const item = {
  id: 'pz_names', title: 'Allotment waiting lists', problemStatement: 'Waiting lists run for years.', status: 'complete',
  conceptTitle: 'PlotTracker', shortSummary: 'A tracker for plot allocation.', compositeScore: 84, verdict: 'BUILD',
  verdictRationale: 'Composite 84, no pillar below 4.', wedge: 'B2B_SAAS', assumptions: ['Councils will pay'],
  stage1: { who: 'applicants', what: 'no visibility' },
  stage2: [{ id: 'p1', title: 'No visibility', description: 'Applicants never hear back.', severity: 4 }],
  stage3: [{ id: 's1', title: 'Queue page', pitch: 'A public queue page.', addressesPainIds: ['p1'] }],
  stage5: { pillars: { Desirability: { score: 9 }, Feasibility: { score: 8 }, Viability: { score: 8 }, Defensibility: { score: 8 }, Responsibility: { score: 9 } } },
  stage6: { conceptTitle: 'PlotTracker', next30Days: ['Interview five officers'] },
  intentDiscovery: '## Intent ladder\n- Ship a queue page',
}
const md = '# PlotTracker\n\nA tracker for plot allocation.'
const clean = (text) => expect(findRetired(String(text), ALL)).toEqual([])

describe('generated files', () => {
  it('the PPTX deck, every part of it', async () => {
    const blob = await buildSprintPptx(item, md, new Date('2026-11-01'))
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const parts = Object.values(zip.files).filter((f) => !f.dir)
    expect(parts.length).toBeGreaterThan(5)
    for (const f of parts) clean(await f.async('string'))
    expect(await zip.file('docProps/app.xml').async('string')).toContain('PointZero')
  })

  it('the discovery HTML and SVG', () => {
    clean(buildDiscoveryHtml(item, item.intentDiscovery, new Date('2026-11-01')))
    clean(buildDiscoverySvg(item, item.intentDiscovery, new Date('2026-11-01')))
  })

  it('the one-pager, the landing-page prompt and the PRD', () => {
    clean(buildOnePagerMarkdown(item, { verdict: 'BUILD', rationale: item.verdictRationale }))
    clean(JSON.stringify(buildLandingPagePayload(item)))
    clean(buildPrdMarkdown(item, { now: new Date('2026-11-01') }))
  })
})
