// The product report: what it may claim, and what it must refuse.
//
// The risk in this document is not that it looks wrong. It is that it looks
// right while describing a different codebase, or asserts a user behaviour no
// repository can see. So these tests are mostly about restraint — the gate that
// stops a wrong-repo report, the grades that keep an inference from reading as
// a fact, and the ordering rule that has to be printed rather than assumed.

import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkProvenance, normaliseRepo } from '../provenance.js'
import { readLocalSource, routerFiles } from '../localRepo.js'
import { analyseLocal, parseRoutesAnyDialect } from '../fromLocal.js'
import { opportunitiesFrom, sortOpportunities } from '../opportunities.js'
import { structuralOpportunities } from '../structural.js'
import { buildRoadmap } from '../roadmap.js'
import { buildProductReportHtml } from '../productReportHtml.js'
import { renderProductReportPdf, productStrings } from '../productPdf.js'
import { renderProductReportMarkdown } from '../productMarkdown.js'
import { siteMapSvg, cellsFrom } from '../sitemapSvg.js'
import { journeySvg } from '../journeySvg.js'
import { auditInstrumentation } from '../../instrumentation/audit.js'

const ROUTER = `export const router = createBrowserRouter([
  { element: <Root />, children: [
    { path: "/login", Component: Login },
    { path: "/client/dashboard", Component: ClientDashboard },
    { path: "/stylist/invite-client", Component: InviteClient },
    { path: "/admin/users", Component: AdminUsers },
  ]},
])`

/** A checkout on disk, so the local reader is exercised rather than mocked. */
function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'poschi-'))
  for (const [p, text] of Object.entries(files)) {
    const full = join(root, p)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, text, 'utf8')
  }
  return root
}

const ANALYSIS = () => analyseLocal(
  checkout({ 'src/app/routes.tsx': ROUTER, 'src/app/pages/Login.tsx': 'export const Login = () => null' }),
  { now: new Date('2026-09-18T09:00:00.000Z') },
)

function full(a = ANALYSIS()) {
  const routes = a.map.sitemap.map((s) => ({ route: s.route, element: s.name }))
  const opps = sortOpportunities([
    ...opportunitiesFrom(a.audit, null),
    ...structuralOpportunities(routes, a.map.roles, a.map.guardsFound, 'src/app/routes.tsx'),
  ])
  return { a, opps, roadmap: buildRoadmap(opps) }
}

describe('provenance: the gate before any conclusion', () => {
  it('treats a url, a .git suffix and casing as the same repository', () => {
    expect(normaliseRepo('https://github.com/Owner/Name.git')).toBe('owner/name')
    expect(normaliseRepo('owner/name')).toBe('owner/name')
    expect(normaliseRepo('not a repo')).toBeNull()
  })

  // The mistake this exists for: an audit of -digital_book, presented under
  // POSCHI's name, with real file paths that look exactly like evidence.
  it('refuses loudly when the analysis is from a different repository', () => {
    const v = checkProvenance({
      expected: 'DigitalKEL/Houseofstyleapp',
      actual: 'thetwinnovators/-digital_book',
      ref: 'master',
      at: '2026-09-18T00:00:00.000Z',
    })
    expect(v.ok).toBe(false)
    if (v.ok) return
    expect(v.code).toBe('mismatch')
    expect(v.detail).toMatch(/Nothing in it is evidence about this product/)
    expect(v.detail).toMatch(/however specific it looks/)
  })

  it('separates having analysed nothing from having analysed the wrong thing', () => {
    const none = checkProvenance({ expected: 'a/b', actual: null, ref: null, at: null })
    expect(none.ok === false && none.code).toBe('none')
    const noExpectation = checkProvenance({ expected: null, actual: 'a/b', ref: 'main', at: null })
    expect(noExpectation.ok === false && noExpectation.code).toBe('no_expectation')
  })

  it('passes only when they match', () => {
    expect(checkProvenance({ expected: 'A/B', actual: 'a/b', ref: 'main', at: 'x' }).ok).toBe(true)
  })
})

describe('reading a checkout', () => {
  it('finds source files and reports paths with forward slashes', () => {
    const src = readLocalSource(checkout({ 'src/a/b.ts': 'x', 'README.md': 'y' }))
    expect(src.files.map((f) => f.path)).toEqual(['src/a/b.ts'])
    expect(src.total).toBe(1)
  })

  // The SEO pass reads the entry HTML. Filtering it out made every head tag
  // report as absent, including a title that was plainly there.
  it('reads the entry html and robots.txt, not only source', () => {
    const src = readLocalSource(checkout({
      'index.html': '<title>T</title>', 'public/robots.txt': 'User-agent: *', 'src/a.ts': 'x',
    }))
    expect(src.files.map((f) => f.path).sort()).toEqual(['index.html', 'public/robots.txt', 'src/a.ts'])
  })

  it('skips dependency and build directories', () => {
    const src = readLocalSource(checkout({
      'src/a.ts': 'x', 'node_modules/pkg/index.js': 'y', 'dist/bundle.js': 'z',
    }))
    expect(src.files).toHaveLength(1)
  })

  it('prefers a file named for routing', () => {
    const files = [{ path: 'src/App.tsx', text: '' }, { path: 'src/routes.tsx', text: '' }]
    expect(routerFiles(files)[0]!.path).toBe('src/routes.tsx')
  })

  // An app mid-migration can have both. Taking only the first non-empty reader
  // would silently halve the product.
  it('reads both route dialects from one file', () => {
    const both = `<Route path="/jsx" element={<A />} />
      export const router = createBrowserRouter([{ path: "/cfg", Component: B }])`
    expect(parseRoutesAnyDialect(both).routes.map((r) => r.route).sort()).toEqual(['/cfg', '/jsx'])
  })
})

describe('opportunities are generated, never written', () => {
  it('produces nothing at all without an audit', () => {
    expect(opportunitiesFrom(null, null)).toEqual([])
    expect(structuralOpportunities([], {}, false, 'x')).toEqual([])
  })

  it('names the missing emitter as the thing others wait on', () => {
    const { opps } = full()
    const pipeline = opps.find((o) => o.id === 'event-pipeline')
    expect(pipeline?.status).toBe('verified')
    expect(opps.filter((o) => (o.blockedBy ?? []).includes('event-pipeline')).length)
      .toBeGreaterThan(0)
  })

  // The claim the router supports, and nothing beyond it.
  it('grades the discovery finding as a hypothesis, not a gap', () => {
    const { opps } = full()
    const d = opps.find((o) => o.id === 'discovery-surface')
    expect(d?.status).toBe('hypothesis')
    expect(d?.statusBecause).toMatch(/legitimate model/)
    // No implementation prompt: the next step is a question, and handing over a
    // prompt is how the wrong thing gets built quickly.
    expect(d?.prompt).toBeNull()
  })

  it('offers a prompt only where code is the right response', () => {
    const { opps } = full()
    for (const o of opps) {
      if (o.awaitingDecision) expect(o.prompt).toBeNull()
    }
    // And the pipeline keeps its prompt, though its dependency text mentions a
    // decision. That wording is what wrongly pushed it to the last phase once.
    expect(opps.find((o) => o.id === 'event-pipeline')?.prompt).toBeTruthy()
    expect(opps.find((o) => o.id === 'event-pipeline')?.awaitingDecision).toBeFalsy()
  })

  // The regression this pair exists for: the roadmap read the dependency prose,
  // matched "a decision on session identity", and put the event pipeline in
  // Later while the five funnels that require it sat in Next.
  it('does not treat a decision mentioned inside the work as a gate in front of it', () => {
    const { roadmap } = full()
    const phaseOf = (id: string) => roadmap.items.find((i) => i.opportunity.id === id)?.phase
    expect(phaseOf('event-pipeline')).toBe('now')
    for (const i of roadmap.items) {
      if ((i.opportunity.blockedBy ?? []).includes('event-pipeline')) {
        expect(i.phase).toBe('next')
      }
    }
  })

  it('carries a file for every finding that has one', () => {
    const { opps } = full()
    const guards = opps.find((o) => o.id === 'route-guards')
    expect(guards?.files).toContain('src/app/routes.tsx')
    expect(guards?.status).toBe('indicated')
  })
})

describe('the roadmap ordering', () => {
  it('puts what nothing blocks first, and what waits on a decision last', () => {
    const { roadmap } = full()
    const phases = roadmap.items.map((i) => i.phase)
    expect(phases.indexOf('now')).toBeLessThan(phases.lastIndexOf('next'))
    expect(phases.lastIndexOf('next')).toBeLessThan(phases.lastIndexOf('later'))
  })

  it('puts the pipeline at the very top of Now', () => {
    const { roadmap } = full()
    expect(roadmap.items.find((i) => i.phase === 'now')!.opportunity.id).toBe('event-pipeline')
  })

  // A different order is a different roadmap, so the rule has to be checkable
  // rather than a mood.
  it('prints the rule that produced the order', () => {
    expect(full().roadmap.rule).toMatch(/Ordered by dependency, not by size or by score/)
  })

  it('says why each item sits where it does', () => {
    for (const i of full().roadmap.items) expect(i.placement.length).toBeGreaterThan(40)
  })
})

describe('the diagrams', () => {
  it('draws a legend naming proposed screens even when there are none', () => {
    const { a } = full()
    const svg = siteMapSvg(cellsFrom(a.map.sitemap, a.map.roles), { source: 'x' })
    expect(svg).toContain('Dashed = proposed in this report, not built (none here)')
  })

  // An empty map must read as an absence of analysis, not as a product with no
  // screens.
  it('says so rather than drawing an empty product', () => {
    const svg = siteMapSvg([], { source: 'x' })
    expect(svg).toMatch(/No routes were read/)
    expect(svg).toMatch(/not a product without screens/)
  })

  it('draws a journey with no measurable transition and says so', () => {
    const audit = auditInstrumentation([{ path: 'src/a.ts', text: 'const x = 1' }], { filesTotal: 1 })
    const svg = journeySvg(audit.funnels.find((f) => f.resource === 'booking_funnel')!)
    expect(svg).toContain('0 of 2 step-to-step transitions can be measured')
    expect(svg).toMatch(/No drop-off in this journey can be calculated/)
  })
})

describe('the document', () => {
  it('states the checkout and that a folder has no commit', () => {
    const { a, opps, roadmap } = full()
    const html = buildProductReportHtml(a, opps, roadmap).html
    expect(html).toMatch(/This is a folder, not a clone/)
    expect(html).toMatch(/no commit and no branch/)
  })

  it('prints the grade and its reason on every brief', () => {
    const { a, opps, roadmap } = full()
    const html = buildProductReportHtml(a, opps, roadmap).html
    for (const label of ['Verified', 'Indicated', 'Hypothesis']) expect(html).toContain(label)
    expect(html).toMatch(/What the grades mean/)
  })

  // A sketch that reads as a survey of what exists is the failure mode of every
  // report like this.
  it('marks a concept as proposed, in the drawing itself', () => {
    const { a, opps, roadmap } = full()
    const html = buildProductReportHtml(a, opps, roadmap, {
      concepts: [{ title: 'A directory', caption: 'c', boxes: ['one', 'two'], after: 'after' }],
    }).html
    expect(html).toContain('PROPOSED — does not exist in the product')
    expect(html).toMatch(/Read this as a question, not a plan/)
  })

  it('renders a PDF, and the same analysis twice gives the same bytes', async () => {
    const { a, opps, roadmap } = full()
    const one = await renderProductReportPdf(a, opps, roadmap)
    expect(one.ok).toBe(true)
    if (!one.ok) return
    expect(one.bytes.subarray(0, 5).toString()).toBe('%PDF-')
    const two = await renderProductReportPdf(a, opps, roadmap)
    expect(two.ok && two.sha256).toBe(one.sha256)
  }, 120_000)
})

describe('what may be printed', () => {
  it('scans the route paths and the file paths, not only the copy', () => {
    const { a, opps } = full()
    const keys = productStrings(a, opps).map(([k]) => k)
    expect(keys.some((k) => /sitemap\[\d+\]\.route/.test(k))).toBe(true)
    expect(keys.some((k) => /\.files\[\d+\]/.test(k))).toBe(true)
  })

  // Source passed no ingest gate. A fixture named for the customer whose bug it
  // reproduces is a real convention, and the path is what gets printed.
  it('refuses a document whose evidence carries an address', async () => {
    const a = analyseLocal(checkout({
      'src/app/routes.tsx': ROUTER,
      'src/fixtures/sam.brown@example.com.ts': 'export const x = 1',
    }), { now: new Date('2026-09-18T09:00:00.000Z') })
    const opps = [{
      id: 'x', title: 't', area: 'a', need: 'n',
      evidence: 'seen in sam.brown@example.com.ts', files: ['src/fixtures/sam.brown@example.com.ts'],
      status: 'verified' as const, statusBecause: 'b', validation: 'v', measure: 'm',
      dependencies: [], prompt: null,
    }]
    const r = await renderProductReportPdf(a, opps, buildRoadmap(opps))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.detail).toMatch(/passed no ingest gate/)
  })
})

// ── The same report, as text ────────────────────────────────────────────────
//
// An opportunity is not a finding: it carries an evidence grade and no
// severity. The risk in a second format is that it acquires one on the way out
// — a "High" beside something the code merely permits — so that is what most of
// these check.
describe('the Markdown export', () => {
  it('grades opportunities by evidence and never prints a severity', () => {
    const { a, opps, roadmap } = full()
    const r = renderProductReportMarkdown(a, opps, roadmap)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toMatch(/\*\*Evidence: (Verified|Indicated|Hypothesis)\*\*/)
    expect(r.markdown).not.toContain('Severity:')
  })

  it('carries every opportunity, with the grade’s reason beside the grade', () => {
    const { a, opps, roadmap } = full()
    const r = renderProductReportMarkdown(a, opps, roadmap)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(opps.length).toBeGreaterThan(0)
    for (const o of opps) {
      expect(r.markdown).toContain(o.title)
      expect(r.markdown).toContain(o.statusBecause)
    }
  })

  it('states the provenance before anything it derived from it', () => {
    const { a, opps, roadmap } = full()
    const r = renderProductReportMarkdown(a, opps, roadmap)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown.indexOf('## What this was read from'))
      .toBeLessThan(r.markdown.indexOf('## Opportunities'))
    expect(r.markdown).toMatch(/a folder, not a clone/)
  })

  // A router with no guards is the hinge. "unknown" must not read as "public".
  it('says an unresolved audience is unresolved, not public', () => {
    const { a, opps, roadmap } = full()
    const r = renderProductReportMarkdown(a, opps, roadmap)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(a.map.guardsFound).toBe(false)
    expect(r.markdown).toMatch(/applies no route-level guards/)
    expect(r.markdown).toMatch(/not that the screen is public/)
  })

  it('prints the roadmap in phase order with the rule that produced it', () => {
    const { a, opps, roadmap } = full()
    const r = renderProductReportMarkdown(a, opps, roadmap)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const now = r.markdown.indexOf('## Roadmap — Now')
    const later = r.markdown.indexOf('## Roadmap — Later')
    if (now > -1 && later > -1) expect(now).toBeLessThan(later)
    expect(r.markdown).toContain(roadmap.rule)
  })

  // A wireframe IS the proposal. A list of its box labels is a worse proposal,
  // not the same one in text, so the section says where the drawing is.
  it('says a concept’s drawing is in the PDF rather than flattening it', () => {
    const { a, opps, roadmap } = full()
    const r = renderProductReportMarkdown(a, opps, roadmap, {
      concepts: [{ title: 'A sketch', caption: 'cap', boxes: ['one', 'two'], after: 'after' }],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toContain('A sketch')
    expect(r.markdown).toMatch(/wireframe itself is in the PDF/)
    expect(r.markdown).toMatch(/Read this as a question, not a plan/)
  })

  it('refuses on the same evidence the PDF refuses on', () => {
    const a = analyseLocal(checkout({ 'src/app/routes.tsx': ROUTER }), {
      now: new Date('2026-09-18T09:00:00.000Z'),
    })
    const opps = [{
      id: 'x', title: 't', area: 'a', need: 'n', evidence: 'e',
      files: ['src/fixtures/sam.brown@example.com.ts'],
      status: 'verified' as const, statusBecause: 'b', validation: 'v', measure: 'm',
      dependencies: [], prompt: null,
    }]
    const r = renderProductReportMarkdown(a, opps, buildRoadmap(opps))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.detail).toMatch(/passed no ingest gate/)
  })

  it('renders identical text for one analysis', () => {
    const { a, opps, roadmap } = full()
    const one = renderProductReportMarkdown(a, opps, roadmap)
    const two = renderProductReportMarkdown(a, opps, roadmap)
    expect(one.ok && two.ok).toBe(true)
    if (!one.ok || !two.ok) return
    expect(two.sha256).toBe(one.sha256)
  })
})
