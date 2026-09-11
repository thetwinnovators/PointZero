// Sending exactly what was approved, to exactly whom was approved.
//
// The failure being guarded is quiet by nature. A draft is shown, the user
// approves it, and something downstream regenerates the body, re-resolves the
// recipient, or attaches a file. Nothing throws. The consent was to a message
// nobody can see any more, and no artefact records the difference.
//
// So most of what follows is one test written eight ways: change a field, and
// the approval must stop being valid.

import { describe, it, expect } from 'vitest'
import {
  createDeliveryDraft, draftFingerprint, mayDeliver, resolveRecipient,
  renderDraftForApproval, PoschiDeliveryError, DRAFT_TTL_MS,
} from '../delivery.js'
import {
  POSCHI_SCOPE, canTransitionReport, isDeliverable,
  DELIVERY_FORBIDDEN_SCOPES, DELIVERY_WRITABLE_SCOPES, isPoschiScoped,
  type PoschiDeliveryConfig, type PoschiIntelligenceReport,
} from '../types.js'

const CONFIG: PoschiDeliveryConfig = {
  allowedRecipients: [
    {
      id: 'poschi-owner', label: 'Poschi Owner / Admin', email: 'approved-admin@example.com',
      active: true, allowedChannels: ['email', 'poschi_admin'],
    },
    {
      id: 'poschi-analyst', label: 'Analyst', email: 'analyst@example.com',
      active: true, allowedChannels: ['poschi_admin'],
    },
    {
      id: 'poschi-former', label: 'Former Admin', email: 'former@example.com',
      active: false, allowedChannels: ['email'],
    },
  ],
  allowExternalRecipients: false,
  requireApprovalForSend: true,
}

const REPORT: PoschiIntelligenceReport = {
  id: 'prep_1', domainScope: POSCHI_SCOPE, version: 3,
  title: 'Weekly Poschi Intelligence Report',
  period: { start: '2026-09-04', end: '2026-09-11', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Provider activation fell for the newest cohort.',
  observations: [], recommendations: [], limitations: [], possibleConfounders: [],
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-11T00:00:00.000Z', updatedAt: '2026-09-11T00:00:00.000Z',
}

const draft = (over: Partial<Parameters<typeof createDeliveryDraft>[0]> = {}) => createDeliveryDraft({
  report: REPORT, config: CONFIG, recipientId: 'poschi-owner', channel: 'email',
  subject: 'Weekly Poschi Intelligence Report — 11 September 2026',
  body: 'Provider activation fell for the newest cohort. Full report attached in the admin inbox.',
  ...over,
})

const approvalFor = (d: ReturnType<typeof draft>, over: Record<string, unknown> = {}) => ({
  status: 'approved' as const,
  actionFingerprint: d.actionFingerprint,
  expiresAt: undefined,
  ...over,
})

describe('recipient allow-list', () => {
  it('resolves an allowed recipient for an allowed channel', () => {
    const r = resolveRecipient(CONFIG, 'poschi-owner', 'email')
    expect(r.email).toBe('approved-admin@example.com')
  })

  it('refuses a recipient that is not on the list, and says who is', () => {
    const err = (() => { try { resolveRecipient(CONFIG, 'someone-else', 'email') } catch (e) { return e as PoschiDeliveryError } })()!
    expect(err.code).toBe('unknown_recipient')
    expect(err.message).toMatch(/poschi-owner/)
  })

  // The important one: there is no argument anywhere in this path that takes an
  // address, so this is the only door and it is shut.
  it('offers no way to name an arbitrary address', () => {
    for (const attempt of ['attacker@example.com', 'poschi-owner@evil.example', '']) {
      expect(() => resolveRecipient(CONFIG, attempt, 'email')).toThrow(PoschiDeliveryError)
    }
  })

  it('refuses an inactive recipient', () => {
    const err = (() => { try { resolveRecipient(CONFIG, 'poschi-former', 'email') } catch (e) { return e as PoschiDeliveryError } })()!
    expect(err.code).toBe('recipient_inactive')
  })

  it('refuses a channel the recipient is not configured for', () => {
    const err = (() => { try { resolveRecipient(CONFIG, 'poschi-analyst', 'email') } catch (e) { return e as PoschiDeliveryError } })()!
    expect(err.code).toBe('channel_not_allowed')
  })

  it('refuses outright when allowExternalRecipients is set', () => {
    // No code path honours it. Reading it here means a config that sets it
    // fails loudly rather than quietly widening what can be reached.
    const err = (() => {
      try { resolveRecipient({ ...CONFIG, allowExternalRecipients: true }, 'poschi-owner', 'email') }
      catch (e) { return e as PoschiDeliveryError }
    })()!
    expect(err.code).toBe('external_recipient_refused')
  })
})

describe('the draft', () => {
  it('resolves the address in full, so the prompt shows what will be used', () => {
    const d = draft()
    expect(d.recipientEmail).toBe('approved-admin@example.com')
    expect(d.domainScope).toBe(POSCHI_SCOPE)
    expect(d.reportVersion).toBe(3)
    expect(d.actionFingerprint).toHaveLength(32)
  })

  it('refuses to deliver a report nobody has reviewed', () => {
    for (const state of ['draft', 'generated', 'under_critic_review'] as const) {
      const err = (() => {
        try { draft({ report: { ...REPORT, state } }) } catch (e) { return e as PoschiDeliveryError }
      })()!
      expect(err.code, state).toBe('report_not_deliverable')
    }
  })

  it('will not compose a message to fill a gap', () => {
    // A delivery path that can write a message can write a different message.
    for (const over of [{ subject: '' }, { body: '   ' }]) {
      const err = (() => { try { draft(over) } catch (e) { return e as PoschiDeliveryError } })()!
      expect(err.code).toBe('empty_message')
    }
  })

  it('expires, because a message approved last week describes an older report', () => {
    const now = new Date('2026-09-11T12:00:00.000Z')
    const d = draft({ now })
    expect(Date.parse(d.expiresAt) - now.getTime()).toBe(DRAFT_TTL_MS)
  })

  it('shows the whole message for approval, not a summary of it', () => {
    const rendered = renderDraftForApproval(draft())
    // Consent to a summary is not consent to what the summary described.
    expect(rendered).toContain('approved-admin@example.com')
    expect(rendered).toContain('Weekly Poschi Intelligence Report — 11 September 2026')
    expect(rendered).toContain('Provider activation fell for the newest cohort')
    expect(rendered).toContain('version 3')
    expect(rendered).toContain('None')
  })
})

describe('the approval binding', () => {
  it('lets an unchanged draft through', () => {
    const d = draft()
    expect(mayDeliver(d, approvalFor(d)).ok).toBe(true)
  })

  it('sends nothing without an approval', () => {
    const d = draft()
    const gate = mayDeliver(d, null)
    expect(gate.ok).toBe(false)
    expect(gate.ok === false && gate.code).toBe('approval_missing')
  })

  it('sends nothing on an approval that was denied or is still pending', () => {
    const d = draft()
    for (const status of ['pending', 'denied', 'expired', 'cancelled'] as const) {
      const gate = mayDeliver(d, approvalFor(d, { status }))
      expect(gate.ok, status).toBe(false)
    }
  })

  // Eight variations of the same rule: change what was approved, lose the
  // approval. Each is a field a reader would have judged before saying yes.
  const mutations: Array<[string, (d: ReturnType<typeof draft>) => void]> = [
    ['recipient email', (d) => { d.recipientEmail = 'someone-else@example.com' }],
    ['recipient id',    (d) => { d.recipientId = 'poschi-analyst' }],
    ['subject',         (d) => { d.subject = 'Urgent: act now' }],
    ['body',            (d) => { d.body = 'Different conclusion entirely.' }],
    ['attachments',     (d) => { d.attachments = [{ filename: 'x.pdf', contentType: 'application/pdf', bytes: 10 }] }],
    ['report id',       (d) => { d.reportId = 'prep_other' }],
    ['report version',  (d) => { d.reportVersion = 4 }],
    ['channel',         (d) => { d.channel = 'poschi_admin' }],
    ['privacy level',   (d) => { d.privacyLevel = 'redacted_summary' }],
  ]
  for (const [what, mutate] of mutations) {
    it(`refuses when the ${what} changed after approval`, () => {
      const d = draft()
      const approval = approvalFor(d)
      mutate(d)
      const gate = mayDeliver(d, approval)
      expect(gate.ok, what).toBe(false)
      expect(gate.ok === false && gate.code).toBe('approval_invalid')
      expect(gate.ok === false && gate.reason).toMatch(/fresh approval/i)
    })
  }

  it('is not fooled by the draft carrying its own updated fingerprint', () => {
    const d = draft()
    const approval = approvalFor(d)
    d.body = 'Different conclusion entirely.'
    // The obvious mistake: recompute and store, then compare stored to stored.
    d.actionFingerprint = draftFingerprint(d)
    expect(mayDeliver(d, approval).ok).toBe(false)
  })

  it('refuses an expired draft even when the approval still stands', () => {
    const now = new Date('2026-09-11T12:00:00.000Z')
    const d = draft({ now })
    const later = new Date(now.getTime() + DRAFT_TTL_MS + 1000)
    const gate = mayDeliver(d, approvalFor(d), later)
    expect(gate.ok).toBe(false)
    expect(gate.ok === false && gate.code).toBe('draft_expired')
  })

  it('refuses an expired approval even on a fresh draft', () => {
    const d = draft()
    const gate = mayDeliver(d, approvalFor(d, { expiresAt: '2020-01-01T00:00:00.000Z' }))
    expect(gate.ok).toBe(false)
  })

  it('hashes attachments by content, not by order', () => {
    const a = { filename: 'a.pdf', contentType: 'application/pdf', bytes: 1 }
    const b = { filename: 'b.pdf', contentType: 'application/pdf', bytes: 2 }
    const one = draft({ attachments: [a, b] })
    const two = draft({ attachments: [b, a] })
    // Reordering changes nothing about what is sent, so it must not change the
    // hash — while adding one always must.
    expect(draftFingerprint(one)).toBe(draftFingerprint(two))
    expect(draftFingerprint(draft({ attachments: [a] }))).not.toBe(draftFingerprint(one))
  })
})

describe('report lifecycle', () => {
  it('cannot reach owner review without passing the Critic', () => {
    expect(canTransitionReport('generated', 'ready_for_owner_review')).toBe(false)
    expect(canTransitionReport('generated', 'under_critic_review')).toBe(true)
    expect(canTransitionReport('under_critic_review', 'ready_for_owner_review')).toBe(true)
  })

  it('treats superseded as terminal', () => {
    expect(canTransitionReport('superseded', 'draft')).toBe(false)
    expect(canTransitionReport('superseded', 'ready_for_owner_review')).toBe(false)
  })

  it('only lets a reviewed report be delivered', () => {
    expect(isDeliverable('ready_for_owner_review')).toBe(true)
    expect(isDeliverable('draft')).toBe(false)
    expect(isDeliverable('under_critic_review')).toBe(false)
    expect(isDeliverable('superseded')).toBe(false)
  })
})

describe('scope isolation', () => {
  it('writes only inside the Poschi namespace', () => {
    for (const s of DELIVERY_WRITABLE_SCOPES) {
      expect(isPoschiScoped(s), s).toBe(true)
    }
  })

  it('names the general FlowAgent scopes it must never touch', () => {
    // The subtle half. A thing that mails a report obviously should not change
    // a payout — but a client's business intelligence reaching the user's own
    // memory or the shared graph cannot be separated out again afterwards.
    expect(DELIVERY_FORBIDDEN_SCOPES).toContain('personal.memory.write')
    expect(DELIVERY_FORBIDDEN_SCOPES).toContain('flowagent.general_context_graph.write')
  })

  it('cannot read raw Poschi data or metrics', () => {
    expect(DELIVERY_FORBIDDEN_SCOPES).toContain('business:poschi.raw_records.read')
    expect(DELIVERY_FORBIDDEN_SCOPES).toContain('business:poschi.metrics.read')
  })

  it('cannot write any Poschi business record', () => {
    for (const s of ['customer', 'provider', 'booking', 'payment', 'payout', 'settings']) {
      expect(DELIVERY_FORBIDDEN_SCOPES, s).toContain(`poschi.${s}.write`)
    }
  })

  it('shares nothing between the writable and forbidden lists', () => {
    const writable = new Set(DELIVERY_WRITABLE_SCOPES)
    for (const f of DELIVERY_FORBIDDEN_SCOPES) expect(writable.has(f), f).toBe(false)
  })
})

describe('the credential never travels', () => {
  it('does not appear in a rendered draft', () => {
    const d = draft()
    const rendered = renderDraftForApproval(d)
    for (const secret of ['Bearer', 'token', 'api_key', 'password']) {
      expect(rendered.toLowerCase()).not.toContain(secret.toLowerCase())
    }
  })

  it('does not appear in the draft record', () => {
    expect(JSON.stringify(draft())).not.toMatch(/bearer |secret|password|api[-_]?key/i)
  })
})
