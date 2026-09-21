// The competitive gap report, and the compliance report.
//
// Both make claims that are expensive to get wrong in opposite directions. A
// gap report that says a capability is missing when it exists sends somebody to
// rebuild it. A compliance report that reads as a verdict gets acted on without
// a lawyer, or filed and ignored. So these tests are mostly about the hedges.

import { describe, it, expect } from 'vitest'
import { runVentureLoop } from '../analyse.js'
import { findGaps, CAPABILITY_CATALOGUE } from '../competitors.js'
import { ventureDocSpec } from '../venturePdf.js'
import { analyseCompliance } from '../../compliance/analyse.js'
import { complianceDocSpec } from '../../compliance/compliancePdf.js'
import { buildDocMarkdown } from '../../reports/findingsMarkdown.js'

const META = { root: '/checkout', analysedAt: '2026-09-19T09:00:00.000Z' }
const f = (path: string, text: string) => ({ path, text })

const run = (files: Array<{ path: string; text: string }>) => runVentureLoop({
  files,
  trustCheckout: false,
  provenanceDetail: 'test',
  now: new Date(META.analysedAt),
})

describe('the capability catalogue', () => {
  // The other reports own these. Repeating them here would pad this one with
  // work already on somebody's list.
  it('leaves out what the other reports already cover', () => {
    const text = JSON.stringify(CAPABILITY_CATALOGUE.map((c) => c.capability)).toLowerCase()
    for (const owned of ['publish when they are free', 'open graph', 'find a provider']) {
      expect(text).not.toContain(owned)
    }
  })

  it('never ships a competitor claim as researched', () => {
    // Every seeded row is category knowledge. Marking one "confirmed" without a
    // fetched source is the failure this grade exists to prevent.
    for (const c of CAPABILITY_CATALOGUE) {
      expect(c.evidence).toBe('unverified')
      expect(c.source).toMatch(/No page was fetched/)
    }
  })

  it('gives every entry a competitor, an intent and a prompt', () => {
    for (const c of CAPABILITY_CATALOGUE) {
      expect(c.competitors.length).toBeGreaterThan(0)
      expect(c.intent.length).toBeGreaterThan(20)
      expect(c.recommendation.length).toBeGreaterThan(20)
      expect(c.next.length).toBeGreaterThan(20)
      expect(c.prompt).toMatch(/Acceptance:/)
    }
  })
})

describe('what counts as a gap', () => {
  it('reports a capability the source does not mention', () => {
    const r = run([f('src/a.ts', 'export const x = 1')])
    expect(r.gaps.map((g) => g.id)).toContain('waitlist')
  })

  it('does not report one the source does mention, and says where', () => {
    const r = run([f('src/Waitlist.tsx', 'export function Waitlist() { return null }')])
    expect(r.gaps.map((g) => g.id)).not.toContain('waitlist')
    const present = r.present.find((p) => p.id === 'waitlist')
    expect(present?.files).toContain('src/Waitlist.tsx')
  })

  it('says how absence was established, on every gap', () => {
    for (const g of run([f('src/a.ts', 'x')]).gaps) {
      expect(g.because).toMatch(/not in this copy/)
    }
  })

  it('counts an entry with no detector as unknown rather than as a gap', () => {
    const entry = { ...CAPABILITY_CATALOGUE[0]!, detect: null }
    const r = findGaps([f('src/a.ts', 'x')], [entry])
    expect(r.gaps).toHaveLength(0)
    expect(r.unknown.map((u) => u.id)).toEqual([entry.id])
  })
})

describe('the gap document', () => {
  it('grades the competitor claim as unverified, never as verified', () => {
    const spec = ventureDocSpec(run([f('src/a.ts', 'x')]), META)
    expect(spec.findings.length).toBeGreaterThan(0)
    for (const finding of spec.findings) expect(finding.confidence).toBe('unverified')
  })

  it('names the competitors, the intent and carries the prompt', () => {
    const md = buildDocMarkdown(ventureDocSpec(run([f('src/a.ts', 'x')]), META))
    expect(md).toContain('Booksy')
    expect(md).toMatch(/The intent behind it/)
    expect(md).toMatch(/```text/)
    expect(md).toMatch(/Acceptance:/)
  })

  it('says on the cover that nothing was fetched', () => {
    const spec = ventureDocSpec(run([f('src/a.ts', 'x')]), META)
    expect(spec.standfirst).toMatch(/category knowledge and are marked unverified/)
    expect(JSON.stringify(spec.tocBand)).toMatch(/Nothing was fetched/)
  })

  it('prints what it checked and did not report', () => {
    const r = run([f('src/Waitlist.tsx', 'waitlist')])
    const md = buildDocMarkdown(ventureDocSpec(r, META))
    expect(md).toMatch(/Considered and not reported/)
    expect(md).toMatch(/already in the product/)
  })
})

describe('compliance', () => {
  // A recurring charge, spelled the way one actually is. This used to be
  // `export const subscription = 1`, and a variable of that name is no longer
  // enough: the gate it feeds decides whether federal negative-option rules are
  // reported at all, and the loose version matched the word "unsubscribe" in a
  // newsletter, putting those rules in a report for a site that bills nobody.
  const SUBS = [f('src/billing.ts', [
    "export const subscription_id = 'sub_1'",
    "export const billing_cycle = 'monthly'",
    'export function cancelSubscription() {}',
  ].join('\n'))]

  it('is not a verdict, and says so before any finding', () => {
    const r = analyseCompliance(SUBS)
    expect(r.caveat).toMatch(/not legal advice/)
    const spec = complianceDocSpec(r, META)
    expect(spec.standfirst).toBe(r.caveat)
  })

  it('attaches the subscription rules only when there is a subscription', () => {
    const withSubs = analyseCompliance(SUBS).findings.map((x) => x.id)
    const without = analyseCompliance([f('src/a.ts', 'x')]).findings.map((x) => x.id)
    expect(withSubs).toContain('auto-renewal-disclosure')
    expect(without).not.toContain('auto-renewal-disclosure')
  })

  it('credits a cancellation path that exists rather than reporting it as missing', () => {
    const found = analyseCompliance(SUBS).findings.find((x) => x.id === 'cancel-as-easy')
    expect(found?.severity).toBe('medium')
    expect(found?.isAbsence).toBe(false)
    expect(found?.title).toMatch(/exists/)
  })

  // The most expensive item in the report has the weakest evidence, and giving
  // it an implementation prompt would suggest it is a coding task.
  it('leaves worker classification to a lawyer, with no prompt', () => {
    const wc = analyseCompliance(SUBS).findings.find((x) => x.id === 'worker-classification')
    expect(wc?.confidence).toBe('hypothesis')
    expect(wc?.prompt).toBeNull()
    expect(wc?.next).toMatch(/counsel/)
  })

  it('gives every finding a next step, and a prompt only where code is the answer', () => {
    const r = analyseCompliance([
      ...SUBS,
      f('src/mail.ts', 'import nodemailer from "nodemailer"'),
      f('src/sms.ts', 'import twilio from "twilio"'),
    ])
    for (const x of r.findings) expect(x.next.length).toBeGreaterThan(20)
    const withPrompt = r.findings.filter((x) => x.prompt)
    expect(withPrompt.length).toBeGreaterThan(0)
    for (const x of withPrompt) expect(x.prompt).toMatch(/Acceptance:/)
  })

  it('says what would innocently explain an absence', () => {
    const r = analyseCompliance([...SUBS, f('src/mail.ts', 'sendEmail()')])
    const spam = r.findings.find((x) => x.id === 'can-spam-unsubscribe')
    expect(spam?.because).toMatch(/mail providers inject an unsubscribe/)
  })

  it('renders to markdown with the exposure map before the findings', () => {
    const r = analyseCompliance(SUBS)
    const md = buildDocMarkdown(complianceDocSpec(r, META))
    expect(md.indexOf('What the product does')).toBeLessThan(md.indexOf('## Findings'))
    expect(md).toMatch(/\| Sells subscriptions \| yes \|/)
  })
})
