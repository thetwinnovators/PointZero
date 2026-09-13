// One approval, covering a file, a folder and a message.
//
// The tests here are mostly about the gap between "approved" and "sent". Every
// field in the fingerprint exists because changing it after approval would
// otherwise send something nobody agreed to, and each of those is tested by
// changing it and requiring a refusal. The awkward one is the Drive link, which
// cannot be fingerprinted because it does not exist until after the upload —
// so it is derived instead, and the tests check the derivation rather than
// pretending consent covered it.

import { describe, it, expect } from 'vitest'
import {
  buildDeliveryPackage, packageFingerprint, renderPackageForApproval,
  mayUpload, maySend, mayRetrySend, finalBody, PoschiPackageError,
  DRIVE_LINK_PLACEHOLDER, type PoschiDeliveryPackage, type UploadOutcome,
} from '../deliveryPackage.js'
import {
  POSCHI_SCOPE,
  type PoschiDeliveryConfig, type PoschiIntelligenceReport, type PoschiReportExport,
} from '../types.js'

const REPORT = (over: Partial<PoschiIntelligenceReport> = {}): PoschiIntelligenceReport => ({
  id: 'prep_1', domainScope: POSCHI_SCOPE, version: 3,
  title: 'Weekly Poschi Intelligence Report',
  period: { start: '2026-09-06', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42%.',
  observations: [{ title: 'x', summary: 'y', confidence: 0.6, evidenceLevel: 'observation' }],
  recommendations: [], limitations: [], possibleConfounders: [],
  criticReview: {
    recommendation: 'research_more', confidence: 0.6,
    checks: [{ name: 'sample size', passed: true, detail: 'ok' }],
    causalConfidence: 'correlational', framing: 'association',
  },
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-13T00:00:00.000Z', updatedAt: '2026-09-13T00:00:00.000Z',
  ...over,
})

const EXPORT = (over: Partial<PoschiReportExport> = {}): PoschiReportExport => ({
  id: 'pexp_1', domainScope: POSCHI_SCOPE,
  reportId: 'prep_1', reportVersion: 3,
  format: 'pdf', status: 'generated',
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  generatedBy: 'poschi-report-export',
  filename: 'poschi-intelligence-report-2026-09-13-v3.pdf',
  sha256: 'a'.repeat(64), bytes: 7302,
  generatedAt: '2026-09-13T01:00:00.000Z', createdAt: '2026-09-13T01:00:00.000Z',
  ...over,
})

const CONFIG = (over: Partial<PoschiDeliveryConfig> = {}): PoschiDeliveryConfig => ({
  allowedRecipients: [{
    id: 'poschi-report-sender',
    label: 'Poschi Intelligence Report Sender',
    email: 'info@thetwinnovators.com',
    active: true,
    allowedChannels: ['email'],
  }],
  allowExternalRecipients: false,
  requireApprovalForSend: true,
  driveDestination: {
    googleAccount: 'twindirectorsuk@gmail.com',
    folderId: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
    label: 'FlowAgent / Poschi Intelligence Reports / Weekly Reports',
    allowArbitraryFolders: false,
    allowPublicSharing: false,
    allowExternalSharing: false,
  },
  ...over,
})

const BODY = [
  'The weekly Poschi intelligence report for 2026-09-06 to 2026-09-13 is ready.',
  '',
  'Activation fell to 42%. This is an observed association; nothing in it shows a cause.',
  '',
  `Report: ${DRIVE_LINK_PLACEHOLDER}`,
  '',
  'Internal business intelligence, aggregate only.',
].join('\n')

const NOW = new Date('2026-09-13T02:00:00.000Z')

const pkg = (over: Partial<Parameters<typeof buildDeliveryPackage>[0]> = {}): PoschiDeliveryPackage =>
  buildDeliveryPackage({
    report: REPORT(), exportRecord: EXPORT(), config: CONFIG(),
    recipientId: 'poschi-report-sender',
    subject: '[FLOWAGENT ANALYSIS] Poschi Intelligence Report - 2026-09-13',
    bodyTemplate: BODY, now: NOW, id: 'ppkg_test',
    ...over,
  })

const approved = (p: PoschiDeliveryPackage) => ({
  status: 'approved' as const,
  actionFingerprint: p.actionFingerprint,
  expiresAt: '2026-09-14T00:00:00.000Z',
})

const uploaded = (over: Partial<UploadOutcome> = {}): UploadOutcome => ({
  status: 'uploaded',
  fileId: 'drive_file_1',
  webViewLink: 'https://drive.google.com/file/d/drive_file_1/view',
  folderId: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
  ...over,
})

describe('assembling the package', () => {
  it('resolves the file, the folder and the recipient into one record', () => {
    const p = pkg()
    expect(p.domainScope).toBe(POSCHI_SCOPE)
    expect(p.file.sha256).toBe('a'.repeat(64))
    expect(p.drive.folderId).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz')
    expect(p.drive.visibility).toBe('private')
    expect(p.email.recipientEmail).toBe('info@thetwinnovators.com')
    expect(p.actionFingerprint).toMatch(/^[0-9a-f]{32}$/)
  })

  it('refuses a report nobody has reviewed', () => {
    for (const state of ['draft', 'generated', 'under_critic_review'] as const) {
      expect(() => pkg({ report: REPORT({ state }) }), state).toThrow(PoschiPackageError)
    }
  })

  // Leaving this to the approval prompt would make the user the only thing
  // between a "do not proceed" verdict and the client's inbox.
  it('refuses a report the Critic told you not to proceed on', () => {
    expect(() => pkg({
      report: REPORT({ criticReview: { ...REPORT().criticReview!, recommendation: 'do_not_proceed' } }),
    })).toThrow(/do not proceed|recommended against/i)
  })

  it('refuses a report with no review at all', () => {
    expect(() => pkg({ report: REPORT({ criticReview: undefined }) })).toThrow(PoschiPackageError)
  })

  // A stale export beside a fresh report is how version 2's findings get
  // delivered as version 1's file.
  it('refuses an export that is not of this report version', () => {
    expect(() => pkg({ exportRecord: EXPORT({ reportVersion: 2 }) })).toThrow(/export is for/i)
    expect(() => pkg({ exportRecord: EXPORT({ reportId: 'prep_other' }) })).toThrow(/export is for/i)
  })

  it('refuses an export with no hash, because there is nothing to bind to', () => {
    expect(() => pkg({ exportRecord: EXPORT({ sha256: undefined }) })).toThrow(/nothing for an approval to bind/i)
  })
})

describe('the folder is not negotiable', () => {
  it('refuses when no destination is configured', () => {
    expect(() => pkg({ config: CONFIG({ driveDestination: undefined }) })).toThrow(/no Drive destination/i)
  })

  // The flags are read so that a config widening them fails loudly rather than
  // silently widening what can be reached.
  it('refuses a config that permits arbitrary folders', () => {
    const config = CONFIG()
    ;(config.driveDestination as any).allowArbitraryFolders = true
    expect(() => pkg({ config })).toThrow(/no path that honours it/i)
  })

  it('refuses a config that permits public or external sharing', () => {
    for (const flag of ['allowPublicSharing', 'allowExternalSharing']) {
      const config = CONFIG()
      ;(config.driveDestination as any)[flag] = true
      expect(() => pkg({ config }), flag).toThrow(/stay private/i)
    }
  })

  it('refuses a destination with no folder id', () => {
    const config = CONFIG()
    ;(config.driveDestination as any).folderId = '  '
    expect(() => pkg({ config })).toThrow(/no folder id/i)
  })
})

describe('the recipient is an id, never an address', () => {
  it('refuses an id that is not on the allow-list', () => {
    expect(() => pkg({ recipientId: 'somebody-else' })).toThrow(/allow-list/i)
  })

  it('refuses an inactive recipient', () => {
    const config = CONFIG()
    config.allowedRecipients[0]!.active = false
    expect(() => pkg({ config })).toThrow(/inactive/i)
  })

  it('refuses a config that opens external recipients', () => {
    expect(() => pkg({ config: CONFIG({ allowExternalRecipients: true }) })).toThrow(/no path that honours it/i)
  })
})

describe('the one place a link may go', () => {
  it('requires exactly one placeholder', () => {
    expect(() => pkg({ bodyTemplate: 'No link here.' })).toThrow(/exactly once/i)
    expect(() => pkg({ bodyTemplate: `${DRIVE_LINK_PLACEHOLDER} and ${DRIVE_LINK_PLACEHOLDER}` }))
      .toThrow(/exactly one position/i)
  })

  it('refuses an empty subject or body', () => {
    expect(() => pkg({ subject: '   ' })).toThrow(/does not compose one/i)
    expect(() => pkg({ bodyTemplate: '   ' })).toThrow(/does not compose one/i)
  })

  it('substitutes once, and changes nothing else', () => {
    const p = pkg()
    const link = 'https://drive.google.com/file/d/drive_file_1/view'
    const sent = finalBody(p, link)
    expect(sent).toContain(link)
    expect(sent).not.toContain(DRIVE_LINK_PLACEHOLDER)
    // Everything either side of the placeholder is byte-identical.
    expect(sent.replace(link, DRIVE_LINK_PLACEHOLDER)).toBe(p.email.bodyTemplate)
  })
})

describe('what the user is shown', () => {
  it('shows the whole message, the hash and the exact folder', () => {
    const text = renderPackageForApproval(pkg())
    expect(text).toContain('info@thetwinnovators.com')
    expect(text).toContain('1AbCdEfGhIjKlMnOpQrStUvWxYz')
    expect(text).toContain('a'.repeat(64))
    expect(text).toContain('Activation fell to 42%')
    expect(text).toContain('twindirectorsuk@gmail.com')
  })

  // A prompt that hid the substitution would be asking consent for a message
  // the reader cannot see the shape of.
  it('says where the link will land and that nothing else changes', () => {
    const text = renderPackageForApproval(pkg())
    expect(text).toContain(DRIVE_LINK_PLACEHOLDER)
    expect(text).toContain('Nothing else in this message changes')
  })

  it('says the report is linked rather than attached', () => {
    expect(renderPackageForApproval(pkg())).toContain('linked, not attached')
  })
})

// Every field in the fingerprint is there because changing it after approval
// would otherwise send something nobody agreed to.
describe('what invalidates an approval', () => {
  const mutations: Array<[string, (p: PoschiDeliveryPackage) => void]> = [
    ['the file hash', (p) => { p.file.sha256 = 'b'.repeat(64) }],
    ['the file size', (p) => { p.file.bytes = 99 }],
    ['the filename', (p) => { p.file.filename = 'something-else.pdf' }],
    ['the report version', (p) => { p.file.reportVersion = 4 }],
    ['the classification', (p) => { p.file.classification = 'public' as any }],
    ['the privacy level', (p) => { p.file.privacyLevel = 'redacted_summary' }],
    ['the Google account', (p) => { p.drive.googleAccount = 'someone@else.example' }],
    ['the destination folder', (p) => { p.drive.folderId = 'other_folder' }],
    ['the folder label', (p) => { p.drive.folderLabel = 'Somewhere Else' }],
    ['the visibility', (p) => { (p.drive as any).visibility = 'anyone-with-link' }],
    ['the recipient id', (p) => { p.email.recipientId = 'other' }],
    ['the recipient address', (p) => { p.email.recipientEmail = 'attacker@example.com' }],
    ['the subject', (p) => { p.email.subject = 'Something else entirely' }],
    ['the body', (p) => { p.email.bodyTemplate = `Rewritten. ${DRIVE_LINK_PLACEHOLDER}` }],
    ['an added attachment', (p) => {
      p.email.attachments = [{ filename: 'extra.pdf', contentType: 'application/pdf', bytes: 1, sha256: 'c' }]
    }],
  ]

  for (const [what, mutate] of mutations) {
    it(`refuses when ${what} changed`, () => {
      const p = pkg()
      const approval = approved(p)
      expect(mayUpload(p, approval, NOW).ok, `${what}: unchanged should pass`).toBe(true)
      mutate(p)
      const gate = mayUpload(p, approval, NOW)
      expect(gate.ok, what).toBe(false)
      expect(gate.ok === false && gate.code).toBe('approval_invalid')
    })
  }

  it('is stable when nothing changed', () => {
    expect(packageFingerprint(pkg())).toBe(packageFingerprint(pkg()))
  })

  // Order must not change the hash while changing what is sent — and adding one
  // always must.
  it('ignores attachment order but not attachment content', () => {
    const a = pkg(); const b = pkg()
    const one = { filename: 'a.pdf', contentType: 'application/pdf', bytes: 1, sha256: 'x' }
    const two = { filename: 'b.pdf', contentType: 'application/pdf', bytes: 2, sha256: 'y' }
    a.email.attachments = [one, two]
    b.email.attachments = [two, one]
    expect(packageFingerprint(a)).toBe(packageFingerprint(b))
    b.email.attachments = [one]
    expect(packageFingerprint(a)).not.toBe(packageFingerprint(b))
  })
})

describe('the upload gate', () => {
  it('allows an upload on a live approval', () => {
    const p = pkg()
    expect(mayUpload(p, approved(p), NOW).ok).toBe(true)
  })

  it('refuses without an approval at all', () => {
    const gate = mayUpload(pkg(), null, NOW)
    expect(gate.ok === false && gate.code).toBe('approval_missing')
  })

  it('refuses a pending or denied approval', () => {
    const p = pkg()
    for (const status of ['pending', 'denied', 'expired'] as const) {
      const gate = mayUpload(p, { ...approved(p), status: status as any }, NOW)
      expect(gate.ok, status).toBe(false)
    }
  })

  it('refuses an expired package', () => {
    const p = pkg()
    const gate = mayUpload(p, approved(p), new Date('2026-09-20T00:00:00.000Z'))
    expect(gate.ok === false && gate.code).toBe('package_expired')
  })
})

describe('the send gate', () => {
  it('refuses before the upload has been attempted', () => {
    const p = pkg()
    const gate = maySend(p, approved(p), null, NOW)
    expect(gate.ok === false && gate.code).toBe('upload_not_confirmed')
  })

  // The rule the whole ordering exists for.
  it('refuses after a failed upload, so no email links to nothing', () => {
    const p = pkg()
    const gate = maySend(p, approved(p), { status: 'failed', error: 'quota exceeded' }, NOW)
    expect(gate.ok === false && gate.code).toBe('upload_failed')
    expect(gate.ok === false && gate.reason).toContain('quota exceeded')
  })

  it('refuses a success with no file id or link', () => {
    const p = pkg()
    const gate = maySend(p, approved(p), { status: 'uploaded' }, NOW)
    expect(gate.ok === false && gate.code).toBe('upload_not_confirmed')
  })

  it('refuses a file that landed in a different folder', () => {
    const p = pkg()
    const gate = maySend(p, approved(p), uploaded({ folderId: 'somewhere_else' }), NOW)
    expect(gate.ok === false && gate.code).toBe('wrong_folder')
  })

  it('refuses when the uploaded bytes do not hash to the approved file', () => {
    const p = pkg()
    const gate = maySend(p, approved(p), uploaded({ uploadedSha256: 'b'.repeat(64) }), NOW)
    expect(gate.ok === false && gate.code).toBe('file_mismatch')
  })

  it('accepts a verified upload', () => {
    const p = pkg()
    expect(maySend(p, approved(p), uploaded({ uploadedSha256: 'a'.repeat(64) }), NOW).ok).toBe(true)
  })

  // Many APIs do not return a digest. Absent is tolerated; a mismatch never is.
  it('accepts an upload that reported no digest', () => {
    const p = pkg()
    expect(maySend(p, approved(p), uploaded(), NOW).ok).toBe(true)
  })

  it('still refuses if the package changed after the upload succeeded', () => {
    const p = pkg()
    const approval = approved(p)
    p.email.recipientEmail = 'attacker@example.com'
    expect(maySend(p, approval, uploaded(), NOW).ok).toBe(false)
  })
})

describe('retrying a failed send', () => {
  it('allows a retry against the same upload and the same approval', () => {
    const p = pkg()
    const up = uploaded()
    expect(mayRetrySend({
      pkg: p, approval: approved(p), upload: up, previousLink: up.webViewLink!, now: NOW,
    }).ok).toBe(true)
  })

  // A second upload makes a second file, and the recipient would receive a link
  // to a document nobody approved sending.
  it('refuses when the link changed between attempts', () => {
    const p = pkg()
    const gate = mayRetrySend({
      pkg: p,
      approval: approved(p),
      upload: uploaded({ webViewLink: 'https://drive.google.com/file/d/a_second_file/view' }),
      previousLink: 'https://drive.google.com/file/d/drive_file_1/view',
      now: NOW,
    })
    expect(gate.ok === false && gate.code).toBe('file_mismatch')
  })

  it('refuses when the message changed between attempts', () => {
    const p = pkg()
    const approval = approved(p)
    const up = uploaded()
    p.email.subject = 'Rewritten subject'
    expect(mayRetrySend({ pkg: p, approval, upload: up, previousLink: up.webViewLink!, now: NOW }).ok).toBe(false)
  })
})
