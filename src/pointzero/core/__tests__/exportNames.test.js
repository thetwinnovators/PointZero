// Files PointZero generates in the browser carry no retired name (PRD §2,
// FR-25, FR-30): the PPTX deck (every XML part), the discovery HTML and SVG,
// the one-pager and the PRD markdown.

import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd } from 'node:process'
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
// The deck's embedded faces, as the browser would fetch them.
const fontFile = (f) => new Uint8Array(readFileSync(resolve(cwd(), 'src/pointzero/brand/fonts', f)))
const fonts = [
  { typeface: 'Public Sans', bytes: fontFile('public-sans-regular.fntdata') },
  { typeface: 'Hanken Grotesk', bytes: fontFile('hanken-grotesk-regular.fntdata') },
]

describe('generated files', () => {
  it('the PPTX deck, every part of it', async () => {
    const blob = await buildSprintPptx(item, md, new Date('2026-11-01'), { fonts })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const parts = Object.values(zip.files).filter((f) => !f.dir && !f.name.endsWith('.fntdata'))
    expect(parts.length).toBeGreaterThan(5)
    for (const f of parts) clean(await f.async('string'))
    expect(await zip.file('docProps/app.xml').async('string')).toContain('PointZero')
  })

  // Typeface correction (2026-12-02): the deck names and embeds Public Sans and Hanken Grotesk only.
  it('the PPTX deck sets and embeds only Public Sans and Hanken Grotesk', async () => {
    const fence = '`'.repeat(3)
    const notes = `${md}\n\n## Notes\n\n### A heading\n\nText.\n\n${fence}\nnpm run build\n${fence}\n`
    const blob = await buildSprintPptx({ ...item, intentDiscovery: undefined }, notes, new Date('2026-11-01'), { fonts })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const faces = new Set()
    for (const f of Object.values(zip.files).filter((x) => !x.dir && !x.name.endsWith('.fntdata'))) {
      for (const m of (await f.async('string')).matchAll(/typeface="([^"]*)"/g)) if (m[1]) faces.add(m[1])
    }
    expect([...faces].sort()).toEqual(['Hanken Grotesk', 'Public Sans'])

    // Embedded: listed in the presentation, related, typed, and the bytes are the font files.
    const pres = await zip.file('ppt/presentation.xml').async('string')
    expect(pres).toContain('embedTrueTypeFonts="1"')
    const listed = [...pres.matchAll(/<p:font typeface="([^"]+)"[^>]*\/><p:regular r:id="(rId\d+)"\/>/g)].map((m) => [m[1], m[2]])
    expect(listed.map((l) => l[0])).toEqual(['Public Sans', 'Hanken Grotesk'])
    const presRels = await zip.file('ppt/_rels/presentation.xml.rels').async('string')
    for (const [typeface, id] of listed) {
      const target = presRels.match(new RegExp(`Id="${id}" Type="[^"]+/font" Target="([^"]+)"`))?.[1]
      expect(target, typeface).toMatch(/^fonts\/font\d\.fntdata$/)
      const bytes = await zip.file(`ppt/${target}`).async('uint8array')
      expect(bytes).toEqual(fonts.find((f) => f.typeface === typeface).bytes)
    }
    expect(await zip.file('[Content_Types].xml').async('string')).toContain('<Default Extension="fntdata" ContentType="application/x-fontdata"/>')
  })

  it('the embedded faces are Embedded OpenType that allow embedding', () => {
    for (const f of fonts) {
      const b = Buffer.from(f.bytes)
      expect(b.readUInt32LE(0)).toBe(b.length)            // EOTSize
      expect(b.readUInt32LE(8)).toBe(0x00020001)          // Version
      expect(b.readUInt16LE(34)).toBe(0x504C)             // MagicNumber
      expect(b.readUInt16LE(32) & 0x0002).toBe(0)         // fsType: not restricted
      expect(b.toString('utf16le')).toContain(`${f.typeface} Regular`)
    }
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
