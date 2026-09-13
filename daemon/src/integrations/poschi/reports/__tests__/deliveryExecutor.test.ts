// The two things that actually leave the machine.
//
// Every test here is about what must NOT happen: no upload without an approval,
// no email without a confirmed upload, no send of bytes that are not the bytes
// approved, and no silent anything. The happy path is one test; the rest are
// the reasons this code is shaped the way it is.
//
// The transports are injected, so none of these touch a real Drive or send a
// real email. That is not only convenience — a test suite that could send mail
// is a test suite nobody dares run.

import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { executeDelivery, type DriveTransport, type MailTransport } from '../deliveryExecutor.js'
import { buildDeliveryPackage, DRIVE_LINK_PLACEHOLDER } from '../deliveryPackage.js'
import { POSCHI_SCOPE, type PoschiDeliveryConfig, type PoschiIntelligenceReport, type PoschiReportExport } from '../types.js'

const BYTES = Buffer.from('%PDF-1.7\nthe approved document\n', 'utf8')
const SHA = createHash('sha256').update(BYTES).digest('hex')

const REPORT: PoschiIntelligenceReport = {
  id: 'prep_1', domainScope: POSCHI_SCOPE, version: 1,
  title: 'Poschi Intelligence Report',
  period: { start: '2026-09-06', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42%.',
  observations: [{ title: 'x', summary: 'y', confidence: 0.55, evidenceLevel: 'observation' }],
  recommendations: [], limitations: [], possibleConfounders: [],
  criticReview: {
    recommendation: 'research_more', confidence: 0.71, checks: [],
    causalConfidence: 'correlational', framing: 'association',
  },
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-13T02:00:00.000Z', updatedAt: '2026-09-13T02:00:00.000Z',
}

const EXPORT: PoschiReportExport = {
  id: 'pexp_1', domainScope: POSCHI_SCOPE,
  reportId: 'prep_1', reportVersion: 1,
  format: 'pdf', status: 'generated',
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  generatedBy: 'poschi-report-export',
  filename: 'poschi-intelligence-report-2026-09-13-v1.pdf',
  sha256: SHA, bytes: BYTES.length,
  generatedAt: '2026-09-13T02:05:00.000Z', createdAt: '2026-09-13T02:05:00.000Z',
}

const CONFIG: PoschiDeliveryConfig = {
  allowedRecipients: [{
    id: 'poschi-report-sender', label: 'Poschi Intelligence Report Sender',
    email: 'info@thetwinnovators.com', active: true, allowedChannels: ['email'],
  }],
  allowExternalRecipients: false,
  requireApprovalForSend: true,
  driveDestination: {
    googleAccount: 'twindirectorsuk@gmail.com',
    folderId: '1_Yslgnfe3XWjWhdRj5Qyrd1VQ9sX1m_d',
    label: 'FlowAgent / Poschi Intelligence Reports / Weekly Reports',
    allowArbitraryFolders: false, allowPublicSharing: false, allowExternalSharing: false,
  },
}

const NOW = new Date('2026-09-13T22:00:00.000Z')

const pkg = () => buildDeliveryPackage({
  report: REPORT, exportRecord: EXPORT, config: CONFIG,
  recipientId: 'poschi-report-sender',
  subject: '[FLOWAGENT ANALYSIS] Poschi Intelligence Report - 2026-09-13',
  bodyTemplate: `The report is ready.\n\nReport: ${DRIVE_LINK_PLACEHOLDER}\n\nInternal.`,
  now: NOW, id: 'ppkg_1',
})

const approved = (p = pkg()) => ({
  id: 'apr_1', status: 'approved' as const,
  actionFingerprint: p.actionFingerprint,
  expiresAt: '2026-09-14T00:00:00.000Z',
})

const LINK = 'https://drive.google.com/file/d/drive_file_1/view'

function spyDrive(over: Partial<{ fileId: string; webViewLink: string; throws: string }> = {}) {
  const calls: any[] = []
  const t: DriveTransport = {
    async upload(p) {
      calls.push(p)
      if (over.throws) throw new Error(over.throws)
      return {
        fileId: over.fileId === undefined ? 'drive_file_1' : over.fileId,
        webViewLink: over.webViewLink === undefined ? LINK : over.webViewLink,
      }
    },
  }
  return { t, calls }
}

function spyMail(over: { throws?: string } = {}) {
  const calls: any[] = []
  const t: MailTransport = {
    async sendEmail(p) {
      calls.push(p)
      if (over.throws) throw new Error(over.throws)
      return { messageId: 'msg_1' }
    },
  }
  return { t, calls }
}

describe('the approved path', () => {
  it('uploads then sends, and records both', async () => {
    const p = pkg()
    const drive = spyDrive(); const mail = spyMail()
    const r = await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: drive.t, mail: mail.t, now: NOW })

    expect(r.drive.status).toBe('delivered')
    expect(r.email?.status).toBe('delivered')
    expect(drive.calls).toHaveLength(1)
    expect(mail.calls).toHaveLength(1)
  })

  it('uploads under the server-generated name, into the approved folder', async () => {
    const p = pkg()
    const drive = spyDrive()
    await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: drive.t, mail: spyMail().t, now: NOW })
    expect(drive.calls[0].name).toBe('poschi-intelligence-report-2026-09-13-v1.pdf')
    expect(drive.calls[0].folderId).toBe('1_Yslgnfe3XWjWhdRj5Qyrd1VQ9sX1m_d')
    expect(drive.calls[0].mimeType).toBe('application/pdf')
  })

  it('sends only to the approved address, with the approved subject', async () => {
    const p = pkg()
    const mail = spyMail()
    await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: spyDrive().t, mail: mail.t, now: NOW })
    expect(mail.calls[0].to).toBe('info@thetwinnovators.com')
    expect(mail.calls[0].subject).toBe(p.email.subject)
  })

  it('substitutes the real link once, and changes nothing else', async () => {
    const p = pkg()
    const mail = spyMail()
    const r = await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: spyDrive().t, mail: mail.t, now: NOW })
    expect(mail.calls[0].body).toContain(LINK)
    expect(mail.calls[0].body).not.toContain(DRIVE_LINK_PLACEHOLDER)
    expect(mail.calls[0].body.replace(LINK, DRIVE_LINK_PLACEHOLDER)).toBe(p.email.bodyTemplate)
    expect(r.sentBody).toBe(mail.calls[0].body)
  })

  it('pins which approval authorised it', async () => {
    const p = pkg()
    const r = await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: spyDrive().t, mail: spyMail().t, now: NOW })
    // Not merely that an approval existed — which one, and over what content.
    expect(r.drive.approvalRequestId).toBe('apr_1')
    expect(r.drive.actionFingerprint).toBe(p.actionFingerprint)
    expect(r.email!.actionFingerprint).toBe(p.actionFingerprint)
  })
})

describe('nothing leaves without an approval', () => {
  it('uploads nothing when there is none', async () => {
    const drive = spyDrive(); const mail = spyMail()
    const r = await executeDelivery({ pkg: pkg(), approval: null, bytes: BYTES, drive: drive.t, mail: mail.t, now: NOW })
    expect(drive.calls).toHaveLength(0)
    expect(mail.calls).toHaveLength(0)
    expect(r.drive.status).toBe('rejected')
    expect(r.drive.error).toMatch(/approval_missing/)
  })

  it('uploads nothing on a pending or denied approval', async () => {
    for (const status of ['pending', 'denied', 'expired'] as const) {
      const p = pkg()
      const drive = spyDrive()
      await executeDelivery({
        pkg: p, approval: { ...approved(p), status: status as any },
        bytes: BYTES, drive: drive.t, mail: spyMail().t, now: NOW,
      })
      expect(drive.calls, status).toHaveLength(0)
    }
  })

  // The case the fingerprint exists for.
  it('uploads nothing when the package changed after approval', async () => {
    const p = pkg()
    const approval = approved(p)
    p.email.recipientEmail = 'attacker@example.com'
    const drive = spyDrive(); const mail = spyMail()
    const r = await executeDelivery({ pkg: p, approval, bytes: BYTES, drive: drive.t, mail: mail.t, now: NOW })
    expect(drive.calls).toHaveLength(0)
    expect(mail.calls).toHaveLength(0)
    expect(r.drive.error).toMatch(/changed after it was approved/)
  })

  // Handing a different buffer is exactly how the wrong document gets uploaded
  // under a correct-looking approval, so the bytes are re-hashed here.
  it('uploads nothing when the bytes are not the approved bytes', async () => {
    const p = pkg()
    const drive = spyDrive()
    const r = await executeDelivery({
      pkg: p, approval: approved(p),
      bytes: Buffer.from('%PDF-1.7\na different document\n', 'utf8'),
      drive: drive.t, mail: spyMail().t, now: NOW,
    })
    expect(drive.calls).toHaveLength(0)
    expect(r.drive.status).toBe('rejected')
    expect(r.drive.error).toMatch(/do not hash to the approved file/)
  })
})

describe('a failed upload stops everything', () => {
  it('never sends the email', async () => {
    const p = pkg()
    const mail = spyMail()
    const r = await executeDelivery({
      pkg: p, approval: approved(p), bytes: BYTES,
      drive: spyDrive({ throws: 'storage quota exceeded' }).t, mail: mail.t, now: NOW,
    })
    expect(mail.calls).toHaveLength(0)
    expect(r.drive.status).toBe('failed')
    expect(r.drive.error).toMatch(/quota/)
  })

  // A record saying the email "failed" would imply Gmail was asked and refused.
  it('records no email outcome at all, rather than a failed one', async () => {
    const p = pkg()
    const r = await executeDelivery({
      pkg: p, approval: approved(p), bytes: BYTES,
      drive: spyDrive({ throws: 'network down' }).t, mail: spyMail().t, now: NOW,
    })
    expect(r.email).toBeUndefined()
  })

  it('treats a success with no link as a failure', async () => {
    const p = pkg()
    const mail = spyMail()
    const r = await executeDelivery({
      pkg: p, approval: approved(p), bytes: BYTES,
      drive: spyDrive({ webViewLink: null as any }).t, mail: mail.t, now: NOW,
    })
    expect(r.drive.status).toBe('failed')
    expect(mail.calls).toHaveLength(0)
    expect(r.drive.error).toMatch(/nothing to link to/)
  })
})

describe('a failed send keeps the file', () => {
  it('records the upload as delivered and the email as failed', async () => {
    const p = pkg()
    const r = await executeDelivery({
      pkg: p, approval: approved(p), bytes: BYTES,
      drive: spyDrive().t, mail: spyMail({ throws: 'rate limit exceeded' }).t, now: NOW,
    })
    expect(r.drive.status).toBe('delivered')
    expect(r.email?.status).toBe('failed')
    expect(r.email?.error).toMatch(/rate limit/)
  })

  // Deleting it would make a retry need a fresh upload, a fresh link and
  // therefore a fresh approval — the opposite of what a retry is for.
  it('leaves the uploaded file in place for the retry to reuse', async () => {
    const p = pkg()
    const r = await executeDelivery({
      pkg: p, approval: approved(p), bytes: BYTES,
      drive: spyDrive().t, mail: spyMail({ throws: 'boom' }).t, now: NOW,
    })
    expect(r.upload?.status).toBe('uploaded')
    expect(r.upload?.webViewLink).toBe(LINK)
  })

  it('retrying the send reuses the same link and sends once', async () => {
    const p = pkg()
    const first = await executeDelivery({
      pkg: p, approval: approved(p), bytes: BYTES,
      drive: spyDrive().t, mail: spyMail({ throws: 'boom' }).t, now: NOW,
    })
    const mail = spyMail()
    const second = await executeDelivery({
      pkg: p, approval: approved(p), bytes: BYTES,
      drive: spyDrive().t, mail: mail.t, now: NOW,
    })
    expect(second.email?.status).toBe('delivered')
    expect(mail.calls[0].body).toContain(first.upload!.webViewLink!)
  })
})

describe('the outcome records', () => {
  it('stay inside the Poschi namespace', async () => {
    const p = pkg()
    const r = await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: spyDrive().t, mail: spyMail().t, now: NOW })
    expect(r.drive.domainScope).toBe(POSCHI_SCOPE)
    expect(r.email!.domainScope).toBe(POSCHI_SCOPE)
  })

  it('name the report version, so an outcome cannot be read against the wrong one', async () => {
    const p = pkg()
    const r = await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: spyDrive().t, mail: spyMail().t, now: NOW })
    expect(r.drive.reportId).toBe('prep_1')
    expect(r.drive.reportVersion).toBe(1)
  })

  it('name where each one went', async () => {
    const p = pkg()
    const r = await executeDelivery({ pkg: p, approval: approved(p), bytes: BYTES, drive: spyDrive().t, mail: spyMail().t, now: NOW })
    expect(r.drive.destinationLabel).toContain('Weekly Reports')
    expect(r.drive.destinationLabel).toContain('1_Yslgnfe3XWjWhdRj5Qyrd1VQ9sX1m_d')
    expect(r.email!.destinationLabel).toBe('info@thetwinnovators.com')
  })

  // A refusal that throws unwinds the stack and leaves nothing behind, and
  // "why did this not send" is the question somebody asks a week later.
  it('exist even when nothing was attempted', async () => {
    const r = await executeDelivery({ pkg: pkg(), approval: null, bytes: BYTES, drive: spyDrive().t, mail: spyMail().t, now: NOW })
    expect(r.drive).toBeDefined()
    expect(r.drive.status).toBe('rejected')
  })
})
