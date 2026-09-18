// What the source shows, and what it does not.
//
// The whole risk in this feature is the gap between "a grep found the name" and
// "the event fires". These tests exist to keep that gap visible: the audit may
// report evidence, and it may never report a fact it cannot have.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { auditInstrumentation, type SourceFile } from '../audit.js'
import { expectedEventNames, EXPECTED_FUNNELS } from '../contract.js'

const f = (path: string, text: string): SourceFile => ({ path, text })

const funnel = (r: ReturnType<typeof auditInstrumentation>, resource: string) =>
  r.funnels.find((x) => x.resource === resource)!

const evt = (r: ReturnType<typeof auditInstrumentation>, resource: string, event: string) =>
  funnel(r, resource).events.find((e) => e.event === event)!

/** A scan declared complete, so absences are conclusive and the wording can be
 *  checked without the partial-scan caveat swallowing everything. */
const auditAll = (files: SourceFile[]) =>
  auditInstrumentation(files, { filesTotal: files.length })

describe('the contract matches the request that was sent', () => {
  // The audit checks POSCHI against a list. If that list drifts from the
  // document they were given, the report describes a product failing a contract
  // nobody agreed to.
  it('names only events that appear in the instrumentation document', () => {
    const doc = readFileSync(
      join(process.cwd(), '..', 'docs', 'poschi', 'poschi-usability-instrumentation.md'),
      'utf8',
    )
    const missing = expectedEventNames().filter((name) => !doc.includes(name))
    expect(missing).toEqual([])
  })

  // The request names no event for these, deliberately: there is nothing to
  // fire one. Naming them here would have the audit report a gap against a
  // contract nobody agreed to, which is what this pair of assertions prevents.
  it('carries the two blocked stages without inventing event names for them', () => {
    const blocked = EXPECTED_FUNNELS.flatMap((x) => x.events).filter((e) => e.blockedBy)
    expect(blocked.map((e) => e.stage)).toEqual(['Services added', 'Availability published'])
    expect(blocked.map((e) => e.event)).toEqual([null, null])
  })
})

describe('what an appearance is worth', () => {
  it('reads a call as the strongest evidence', () => {
    const r = auditAll([f('src/a.ts', "track('booking_confirmed')")])
    expect(evt(r, 'booking_funnel', 'booking_confirmed').evidence).toBe('call')
  })

  // Declared is not emitted. A constant nothing calls is a name in a file.
  it('separates a declared constant from a call', () => {
    const r = auditAll([f('src/events.ts', "export const BOOKED = 'booking_confirmed'")])
    expect(evt(r, 'booking_funnel', 'booking_confirmed').evidence).toBe('declared')
  })

  it('treats a mention in a comment as a mention', () => {
    const r = auditAll([f('src/a.ts', '// TODO: fire booking_confirmed here one day')])
    expect(evt(r, 'booking_funnel', 'booking_confirmed').evidence).toBe('mentioned')
  })

  // A test asserting an event exists is not the product emitting it. Counting
  // it would make a well-tested absence look like a presence.
  it('does not count a test as instrumentation', () => {
    const r = auditAll([f('src/__tests__/a.test.ts', "track('booking_confirmed')")])
    expect(evt(r, 'booking_funnel', 'booking_confirmed').evidence).toBe('test_only')
    expect(funnel(r, 'booking_funnel').measurable).toBe(0)
  })

  it('reports nothing found as absent, with no sites', () => {
    const r = auditAll([f('src/a.ts', 'const x = 1')])
    const e = evt(r, 'booking_funnel', 'booking_confirmed')
    expect(e.evidence).toBe('absent')
    expect(e.sites).toEqual([])
  })

  it('points at where to look', () => {
    const r = auditAll([f('src/track.ts', "\n\nlogEvent('booking_requested')")])
    expect(evt(r, 'booking_funnel', 'booking_requested').sites[0])
      .toEqual({ path: 'src/track.ts', line: 3 })
  })
})

describe('the funnel reading', () => {
  it('names the blind stage rather than only counting it', () => {
    const r = auditAll([f('src/a.ts', "track('stylist_profile_viewed'); track('booking_confirmed')")])
    const b = funnel(r, 'booking_funnel')
    expect(b.measurable).toBe(2)
    expect(b.blind).toBe(1)
    expect(b.reading).toContain('"Booking requested"')
    expect(b.reading).toMatch(/counted against the last stage that does emit/)
  })

  // The sentence that stops a reader trusting a number the funnel cannot
  // support.
  it('says outright when a funnel measures nothing', () => {
    const r = auditAll([f('src/a.ts', 'const x = 1')])
    expect(funnel(r, 'booking_funnel').reading).toMatch(/came from somewhere other than these events/)
  })

  // "Add the event" is advice nobody can follow when the feature does not
  // exist, so the two are counted apart and worded apart.
  it('separates a stage blocked on a missing feature from one missing tracking', () => {
    const r = auditAll([f('src/a.ts', "track('provider_setup_opened')")])
    const s = funnel(r, 'provider_profile_setup_funnel')
    expect(s.blockedOnFeature).toBe(2)
    expect(s.blind).toBe(1)
    expect(s.reading).toMatch(/missing feature rather than\s+missing tracking/)
  })

  it('says so plainly when a funnel is fully instrumented', () => {
    const src = EXPECTED_FUNNELS
      .find((x) => x.resource === 'invitation_funnel')!.events
      .map((e) => `track('${e.event}')`).join('\n')
    expect(funnel(auditAll([f('src/a.ts', src)]), 'invitation_funnel').reading)
      .toMatch(/All 2 stages .* have an event/)
  })
})

describe('the plumbing', () => {
  it('finds the emitter helpers that exist', () => {
    expect(auditAll([f('src/a.ts', "export function track(name) {}\ntrack('x')")]).emitters)
      .toContain('track')
  })

  it('reports no emitters at all rather than an empty success', () => {
    expect(auditAll([f('src/a.ts', 'const x = 1')]).emitters).toEqual([])
  })

  // The request asked them not to add a vendor. Finding one is a finding.
  it('flags a third-party analytics vendor', () => {
    expect(auditAll([f('package.json', '"posthog-js": "^1.0.0"')]).vendors).toContain('posthog')
  })

  it('reports whether the entities two stages depend on exist', () => {
    const r = auditAll([f('supabase/schema.sql', 'create table availability (id uuid)')])
    expect(r.entities.find((e) => e.name === 'availability')?.found).toBe(true)
    expect(r.entities.find((e) => e.name === 'service')?.found).toBe(false)
  })

  it('accepts a supabase query as a declaration of the table', () => {
    const r = auditAll([f('src/api.ts', "supabase.from('services').select()")])
    expect(r.entities.find((e) => e.name === 'service')?.found).toBe(true)
  })

  // The false positive this was rewritten for. A ServiceAgreement is an
  // agreement between two people, not a catalogue of services, and reporting
  // the entity as present would have deleted a real product gap from the
  // roadmap rather than adding a phantom one.
  it('does not read ServiceAgreement as a service entity', () => {
    const r = auditAll([f('src/pages/Dashboard.tsx', 'interface ServiceAgreement { id: string }')])
    expect(r.entities.find((e) => e.name === 'service')?.found).toBe(false)
  })

  it('does not read the bare word in prose as an entity', () => {
    const r = auditAll([f('README.md.ts', '// availability is planned for a later release')])
    expect(r.entities.find((e) => e.name === 'availability')?.found).toBe(false)
  })
})

describe('what a partial scan is allowed to claim', () => {
  // Absence is the weaker claim. Not finding a name in half the files says
  // nothing about the other half, and reporting it as a gap sends somebody to
  // build something that may already be there.
  it('marks every absence inconclusive when the scan was partial', () => {
    const r = auditInstrumentation([f('src/a.ts', 'const x = 1')], { filesTotal: 400 })
    expect(r.complete).toBe(false)
    expect(r.caveat).toMatch(/every absence below is inconclusive/)
    expect(r.caveat).toContain('1 of 400')
  })

  it('still refuses to call a found name an emitted event when complete', () => {
    const r = auditAll([f('src/a.ts', "track('booking_confirmed')")])
    expect(r.complete).toBe(true)
    expect(r.caveat).toMatch(/only shows that it appears in the source/)
    expect(r.caveat).toMatch(/whether the event fires/)
  })

  it('does not claim completeness when the total is unknown', () => {
    expect(auditInstrumentation([f('src/a.ts', 'x')]).complete).toBe(false)
  })
})
