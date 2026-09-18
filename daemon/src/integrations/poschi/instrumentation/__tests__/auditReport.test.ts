// The audit as a document.
//
// Two things are checked here. That the pages say what the audit found, in
// words a reader can act on. And that the export refuses to print what it
// should not — this document is assembled from source code, which is the one
// input in this integration that passed no gate on the way in.

import { describe, it, expect } from 'vitest'
import { auditInstrumentation, type SourceFile } from '../audit.js'
import { buildAuditReportHtml } from '../auditReportHtml.js'
import { renderAuditReportPdf, auditStrings } from '../auditPdf.js'

const META = { repo: 'owner/app', ref: 'main', auditedAt: '2026-09-18T09:00:00.000Z' }

const f = (path: string, text: string): SourceFile => ({ path, text })
const audit = (files: SourceFile[]) =>
  auditInstrumentation(files, { filesTotal: files.length })

const NOTHING = audit([f('src/a.ts', 'const x = 1')])
const SOME = audit([
  f('src/analytics.ts', "export function track(n: string) {}"),
  f('src/book.ts', "track('booking_requested')\ntrack('booking_confirmed')"),
])

const html = (a = NOTHING) => buildAuditReportHtml(a, META).html

describe('the document', () => {
  it('leads with what it cannot establish, not with the numbers', () => {
    const h = html()
    expect(h).toContain('Finding a name is evidence, not proof')
    expect(h).toMatch(/Source code shows what is written, not what runs/)
  })

  it('prints a page per funnel, each naming its digest resource', () => {
    const h = html()
    for (const r of ['provider_signup_funnel', 'booking_funnel', 'appointment_outcome']) {
      expect(h).toContain(r)
    }
  })

  // The heading is the finding. A reader who scans headings and stops must
  // still come away with the right answer.
  it('says in the heading whether a funnel can be measured', () => {
    expect(html()).toContain('Booking cannot be measured.')
    expect(html(SOME)).toMatch(/Booking has 1 stage that cannot be seen/)
  })

  it('shows where a stage was found, so it can be checked', () => {
    expect(html(SOME)).toContain('src/book.ts:1')
  })

  // The two stages with no event are not failures to instrument, and the
  // document must not print them as though they were.
  it('marks a stage nobody asked for an event for as exactly that', () => {
    expect(html()).toContain('No event asked for')
    expect(html()).toMatch(/no service entity/)
  })

  it('names the missing emitter as the one blocker under everything else', () => {
    expect(html()).toMatch(/Build the emitter first/)
    // Whitespace-tolerant: the copy wraps across lines in the template.
    expect(html()).toMatch(/every stage in this document is blocked on\s+the same thing/)
  })

  // With an emitter present that step is not the advice, and printing it would
  // send somebody to build something they have.
  it('drops that step once an emitter exists', () => {
    expect(html(SOME)).not.toMatch(/Build the emitter first/)
  })

  it('carries the scan caveat into the contents page', () => {
    expect(html(auditInstrumentation([f('src/a.ts', 'x')], { filesTotal: 400 })))
      .toMatch(/every absence below is inconclusive/)
  })
})

describe('what may be printed', () => {
  // Source is full of what the gate exists to catch: a seeded address in a
  // fixture, a customer id in a comment above the bug it explains.
  it('scans the file paths, not only the copy', () => {
    const a = audit([f('src/fixtures/sam.brown@example.com.ts', "track('booking_confirmed')")])
    const paths = auditStrings(a, META).filter(([k]) => k.endsWith('.site'))
    expect(paths.length).toBeGreaterThan(0)
  })

  it('refuses a document whose evidence carries an address', async () => {
    const a = audit([f('src/fixtures/sam.brown@example.com.ts', "track('booking_confirmed')")])
    const r = await renderAuditReportPdf(a, META)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejections[0]!.detail).toMatch(/passed no ingest gate/)
  })

  it('leaves an ordinary audit alone', async () => {
    const r = await renderAuditReportPdf(SOME, META)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(r.stages).toBe(15)
    expect(r.measurable).toBe(2)
  }, 60_000)

  // Two renders of one audit must be one file, or nothing downstream can show
  // that a document is the one somebody approved.
  it('renders the same bytes twice from the same audit', async () => {
    const a = await renderAuditReportPdf(SOME, META)
    const b = await renderAuditReportPdf(SOME, META)
    expect(a.ok && b.ok && a.sha256).toBe(b.ok ? b.sha256 : 'different')
  }, 90_000)
})
