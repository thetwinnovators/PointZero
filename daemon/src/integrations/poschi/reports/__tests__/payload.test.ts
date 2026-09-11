// What may leave FlowAgent as a published report.
//
// The connector already strips personal fields on the way in, so in principle
// none of this should ever fire. The duplication is deliberate: the two guards
// fail for different reasons. The inbound redactor is bypassed by anything that
// did not come through the connector — a figure pasted into a summary, a
// hand-written paragraph, a code path nobody has written yet. This one sits
// where data actually leaves and does not care how it arrived.

import { describe, it, expect } from 'vitest'
import { checkPublicationPayload, buildPublication, looksLikePhoneNumber } from '../payload.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport } from '../types.js'

const REPORT: PoschiIntelligenceReport = {
  id: 'prep_1', domainScope: POSCHI_SCOPE, version: 3,
  title: 'Weekly Poschi Intelligence Report',
  period: { start: '2026-09-04', end: '2026-09-11', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42% for providers who joined this month, from 61%.',
  observations: [{
    title: 'Activation is down for the newest cohort',
    summary: 'Of providers who registered in the last 30 days, 42% reached a first booking.',
    confidence: 0.6, evidenceLevel: 'observation',
    metric: 'provider_activation_rate', currentValue: 0.42, comparisonValue: 0.61,
    trend: 'down', sampleSize: 318,
  }],
  recommendations: [{ action: 'Trial a guided activation checklist', priority: 'high', requiresApproval: true }],
  limitations: ['Product data records what providers did, not why.'],
  possibleConfounders: ['Cohort maturity — the newest cohort is always the least activated.'],
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-11T00:00:00.000Z', updatedAt: '2026-09-11T00:00:00.000Z',
}

const APPROVAL = {
  approvalRequestId: 'apr_1',
  actionFingerprint: 'abc123',
  approvedAt: '2026-09-11T10:00:00.000Z',
}

const good = () => buildPublication(REPORT, APPROVAL, new Date('2026-09-11T10:05:00.000Z'))

describe('a clean report', () => {
  it('passes', () => {
    const check = checkPublicationPayload(good())
    expect(check.ok, check.ok ? '' : JSON.stringify(check.rejections)).toBe(true)
  })

  it('carries aggregates, the approval, and its own provenance', () => {
    const p = good()
    expect(p.source).toEqual({ system: 'flowagent', agentId: 'poschi-intelligence', domainScope: POSCHI_SCOPE })
    expect(p.approval.actionFingerprint).toBe('abc123')
    expect(p.observations[0]!.sampleSize).toBe(318)
    // Limitations and confounders travel with the report, so they cannot be
    // lost between the review and the thing the reader is handed.
    expect(p.limitations).toHaveLength(1)
    expect(p.possibleConfounders).toHaveLength(1)
  })

  it('copies named fields only, so a new report field cannot leak by spread', () => {
    const withExtra = { ...REPORT, internalDebugDump: { rows: [{ email: 'a@b.c' }] } } as any
    const p = buildPublication(withExtra, APPROVAL)
    expect((p as any).internalDebugDump).toBeUndefined()
    expect(checkPublicationPayload(p).ok).toBe(true)
  })
})

describe('rejects rather than redacts', () => {
  // Silently stripping a field would mean the report that was reviewed and the
  // report that was published are different documents.
  it('refuses a personal field at any depth, and names its path', () => {
    const p: any = good()
    p.observations[0].providerName = 'Aisha K'
    const check = checkPublicationPayload(p)
    expect(check.ok).toBe(false)
    expect(check.ok === false && check.rejections[0]!.path).toMatch(/observations\[0\]/)
  })

  it('refuses raw record collections', () => {
    for (const field of ['bookings', 'payments', 'payouts', 'messages', 'rows', 'records']) {
      const p: any = good()
      p[field] = [{ id: 1 }]
      const check = checkPublicationPayload(p)
      expect(check.ok, field).toBe(false)
    }
  })

  it('refuses intake and agreement content', () => {
    for (const field of ['intake', 'intake_form', 'agreements']) {
      const p: any = good()
      p[field] = 'anything'
      expect(checkPublicationPayload(p).ok, field).toBe(false)
    }
  })

  // The case field-name matching alone would miss, and the one that would
  // actually happen: prose written by a person or a model.
  it('catches an email address written into the summary', () => {
    const p: any = good()
    p.executiveSummary = 'Activation fell. Contact aisha@salon.example for detail.'
    const check = checkPublicationPayload(p)
    expect(check.ok).toBe(false)
    expect(check.ok === false && check.rejections[0]!.detail).toMatch(/email address/i)
  })

  it('catches a phone number in an observation', () => {
    const p: any = good()
    p.observations[0].summary = 'Providers reported this on +44 7700 900123.'
    expect(checkPublicationPayload(p).ok).toBe(false)
  })

  it('catches a card number and an IBAN', () => {
    const card: any = good()
    card.executiveSummary = 'Refunds hit 4111 1111 1111 1111 this week.'
    expect(checkPublicationPayload(card).ok).toBe(false)

    const iban: any = good()
    iban.limitations = ['Payouts to GB29NWBK60161331926819 were excluded.']
    expect(checkPublicationPayload(iban).ok).toBe(false)
  })

  it('catches credentials in prose and in fields', () => {
    const prose: any = good()
    prose.executiveSummary = 'Fetched with Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 for the window.'
    const check = checkPublicationPayload(prose)
    expect(check.ok).toBe(false)
    expect(check.ok === false && check.rejections.some((r) => r.code === 'credential')).toBe(true)

    const field: any = good()
    field.apiKey = 'sk_' + 'live_abcdefghijklmnop0123'
    expect(checkPublicationPayload(field).ok).toBe(false)
  })

  it('leaves legitimate numbers alone', () => {
    const p: any = good()
    p.executiveSummary = 'Activation moved from 61% to 42% across 318 providers in 2026.'
    p.observations[0].summary = 'Rate 0.42 against a baseline of 0.61 over 30 days.'
    // A guard that rejects ordinary metrics would be turned off within a week.
    expect(checkPublicationPayload(p).ok).toBe(true)
  })

  it('collects every rejection, not just the first', () => {
    const p: any = good()
    p.customerName = 'A Person'
    p.bookings = []
    p.executiveSummary = 'Reach them at a@b.example'
    const check = checkPublicationPayload(p)
    expect(check.ok).toBe(false)
    // The person fixing a report wants the whole list.
    expect(check.ok === false && check.rejections.length).toBeGreaterThanOrEqual(3)
  })
})

describe('scope and shape', () => {
  it('refuses a publication that is not Poschi-scoped', () => {
    const p: any = good()
    p.source.domainScope = 'personal.memory'
    const check = checkPublicationPayload(p)
    expect(check.ok).toBe(false)
    expect(check.ok === false && check.rejections.some((r) => r.code === 'wrong_scope')).toBe(true)
  })

  it('refuses a classification other than internal business intelligence', () => {
    const p: any = good()
    p.classification = 'public'
    expect(checkPublicationPayload(p).ok).toBe(false)
  })

  it('names every missing required field', () => {
    const check = checkPublicationPayload({})
    expect(check.ok).toBe(false)
    const missing = check.ok === false ? check.rejections.filter((r) => r.code === 'missing_field') : []
    expect(missing.map((m) => m.path)).toContain('reportId')
    expect(missing.map((m) => m.path)).toContain('approval')
  })

  it('refuses a payload large enough to be carrying rows', () => {
    const p: any = good()
    p.limitations = Array.from({ length: 20000 }, (_, i) => `limitation number ${i} stated at length`)
    const check = checkPublicationPayload(p)
    expect(check.ok).toBe(false)
    expect(check.ok === false && check.rejections.some((r) => r.code === 'too_large')).toBe(true)
  })

  it('refuses a non-object outright', () => {
    for (const bad of [null, undefined, 'a string', 42]) {
      expect(checkPublicationPayload(bad).ok, String(bad)).toBe(false)
    }
  })
})

// The distinction a regex could not hold: a phone number and a date are both
// punctuated digit runs, and a rule loose enough for one catches the other.
describe('telling a phone number from a figure', () => {
  it('catches US numbers in every format people write them', () => {
    for (const n of [
      '(555) 123-4567',
      '555-123-4567',
      '555.123.4567',
      '555 123 4567',
      '+1 (555) 123-4567',
      '+1-555-123-4567',
      '1-555-123-4567',
      'call us at (212) 555-0147 for detail',
      'reach 415-555-0100 during business hours',
      '1 (800) 555-0199 ext 12',
    ]) {
      expect(looksLikePhoneNumber(n), n).toBe(true)
    }
  })

  // No punctuation to give it away, so only the shape is left. North American
  // area codes never begin with 0 or 1, which is the whole rule.
  it('catches an unformatted US number on shape alone', () => {
    for (const n of ['5551234567', '15551234567', '+15551234567', '2125550147', 'order 8005551212 shipped']) {
      expect(looksLikePhoneNumber(n), n).toBe(true)
    }
  })

  it('leaves a ten-digit timestamp alone, because it starts with 1', () => {
    // A Unix timestamp in seconds begins with 1 for the next two centuries, so
    // it falls out of the area-code rule without being special-cased.
    expect(looksLikePhoneNumber('unix timestamp 1789121470 recorded')).toBe(false)
    expect(looksLikePhoneNumber('epoch ms 1789121470914')).toBe(false)
    expect(looksLikePhoneNumber('0123456789')).toBe(false)
  })

  it('still catches international numbers', () => {
    for (const n of ['+44 7700 900123', 'call 020 7946 0958 for detail', '(0161) 496 0123']) {
      expect(looksLikePhoneNumber(n), n).toBe(true)
    }
  })

  it('leaves dates, metrics and identifiers alone', () => {
    for (const n of [
      'between 2026-09-04 and 2026-09-11',
      'Activation moved from 61% to 42% across 318 providers in 2026.',
      'Rate 0.42 against a baseline of 0.61 over 30 days.',
      '1,240 bookings in the period',
      'revenue of $1,250,000 this quarter',
      'cohort of 318 providers over 90 days',
      '2026 Q3 saw 4500 bookings',
      'version 3 of report prep_1',
    ]) {
      // A guard that rejects ordinary reporting is a guard that gets removed.
      expect(looksLikePhoneNumber(n), n).toBe(false)
    }
  })

  it('ignores runs too short or too long to be a number', () => {
    expect(looksLikePhoneNumber('12 345')).toBe(false)
    expect(looksLikePhoneNumber('1 2345 6789 0123 4567 8901')).toBe(false)
  })
})