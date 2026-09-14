// Copying every reviewed report to one configured mailbox.
//
// The owner asked for auto-send, so the human approval step is gone. These
// tests are about what is NOT gone: the allow-list, the external-recipient
// flag, the review requirement, and the hash check on the bytes. What was
// removed is a click, not a check.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  maySendCopy, sendReportCopy, copySubject, copyBody, type PoschiAutoSendConfig,
} from '../autoSend.js'
import { buildRawMessage, safeFilename } from '../../../../adapters/gmailAdapter.js'
import { POSCHI_SCOPE, type PoschiDeliveryConfig, type PoschiIntelligenceReport } from '../types.js'

const REPORT = (over: Partial<PoschiIntelligenceReport> = {}): PoschiIntelligenceReport => ({
  id: 'prep_w37', domainScope: POSCHI_SCOPE, version: 1,
  title: 'Poschi Intelligence Report',
  period: { start: '2026-09-06', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42% from 61%.',
  observations: [], recommendations: [],
  limitations: [], possibleConfounders: [],
  criticReview: {
    recommendation: 'research_more', confidence: 0.7, checks: [],
    causalConfidence: 'correlational', framing: 'association',
  },
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-13T00:00:00.000Z', updatedAt: '2026-09-13T00:00:00.000Z',
  ...over,
})

const OWN = 'twindirectorsuk@gmail.com'

const CONFIG = (over: Partial<PoschiDeliveryConfig> = {}): PoschiDeliveryConfig => ({
  allowedRecipients: [{
    id: 'owner-mailbox', label: 'Owner mailbox', email: OWN,
    active: true, allowedChannels: ['email'],
  }],
  allowExternalRecipients: false,
  requireApprovalForSend: true,
  driveDestination: {
    googleAccount: OWN, folderId: 'folder_1', label: 'Weekly Reports',
    allowArbitraryFolders: false, allowPublicSharing: false, allowExternalSharing: false,
  },
  ...over,
})

const ON: PoschiAutoSendConfig = { enabled: true, recipientId: 'owner-mailbox' }

describe('the auto-send gate', () => {
  it('lets a reviewed report through to an allow-listed own mailbox', () => {
    const g = maySendCopy({ report: REPORT(), config: CONFIG(), autoSend: ON })
    expect(g.ok).toBe(true)
    if (!g.ok) return
    expect(g.recipient.email).toBe(OWN)
  })

  it('sends nothing when auto-send is off or unconfigured', () => {
    for (const autoSend of [undefined, { enabled: false, recipientId: 'owner-mailbox' }]) {
      expect(maySendCopy({ report: REPORT(), config: CONFIG(), autoSend }).ok).toBe(false)
    }
  })

  // The address lives on the allow-list and nowhere else, so enabling auto-send
  // cannot also introduce a destination.
  it('refuses a recipient id that is not on the allow-list', () => {
    const g = maySendCopy({
      report: REPORT(), config: CONFIG(), autoSend: { enabled: true, recipientId: 'somebody-else' },
    })
    expect(g.ok).toBe(false)
    if (g.ok) return
    expect(g.code).toBe('recipient_not_allowed')
  })

  it('refuses an inactive recipient, and one not cleared for email', () => {
    const inactive = CONFIG({
      allowedRecipients: [{ ...CONFIG().allowedRecipients[0]!, active: false }],
    })
    expect(maySendCopy({ report: REPORT(), config: inactive, autoSend: ON }).ok).toBe(false)

    const noEmail = CONFIG({
      allowedRecipients: [{ ...CONFIG().allowedRecipients[0]!, allowedChannels: ['poschi_admin'] }],
    })
    const g = maySendCopy({ report: REPORT(), config: noEmail, autoSend: ON })
    expect(g.ok).toBe(false)
    if (g.ok) return
    expect(g.code).toBe('channel_not_allowed')
  })

  // Auto-send must not become the way a client's business intelligence starts
  // reaching an outside address.
  it('refuses an address that is not the signed-in account while external is off', () => {
    const outside = CONFIG({
      allowedRecipients: [{
        id: 'owner-mailbox', label: 'Someone else', email: 'partner@example.com',
        active: true, allowedChannels: ['email'],
      }],
    })
    const g = maySendCopy({ report: REPORT(), config: outside, autoSend: ON })
    expect(g.ok).toBe(false)
    if (g.ok) return
    expect(g.code).toBe('external_recipient')
  })

  it('allows an outside address once external recipients are explicitly on', () => {
    const outside = CONFIG({
      allowExternalRecipients: true,
      allowedRecipients: [{
        id: 'owner-mailbox', label: 'Someone else', email: 'partner@example.com',
        active: true, allowedChannels: ['email'],
      }],
    })
    expect(maySendCopy({ report: REPORT(), config: outside, autoSend: ON }).ok).toBe(true)
  })

  // An unreviewed draft in an inbox is a finished report as far as the reader
  // can tell, and harder to recall than a document.
  it('refuses a report that has not been reviewed', () => {
    for (const r of [REPORT({ state: 'generated' }), REPORT({ criticReview: undefined })]) {
      const g = maySendCopy({ report: r, config: CONFIG(), autoSend: ON })
      expect(g.ok).toBe(false)
      if (g.ok) return
      expect(g.code).toBe('not_reviewed')
    }
  })

  it('refuses a report scoped somewhere other than Poschi', () => {
    const g = maySendCopy({
      report: REPORT({ domainScope: 'personal.memory' as any }), config: CONFIG(), autoSend: ON,
    })
    expect(g.ok).toBe(false)
  })
})

describe('what the copy says', () => {
  it('names the period and the verdict in the subject', () => {
    const s = copySubject(REPORT())
    expect(s).toContain('[POSCHI INTELLIGENCE]')
    expect(s).toContain('2026-09-13')
    expect(s).toContain('research more')
  })

  // A second version of the report that nothing reviews and nothing can correct
  // once it is in an inbox.
  it('does not restate the findings in the body', () => {
    const b = copyBody(REPORT(), 'doc_1')
    expect(b).not.toContain('Activation fell to 42%')
    expect(b).toContain('attached as a PDF')
    expect(b).toContain('doc_1')
  })

  it('carries the causal caveat', () => {
    expect(copyBody(REPORT(), null)).toContain('may be read as showing that one thing caused another')
  })
})

describe('sending', () => {
  const BYTES = Buffer.from('%PDF-1.7 pretend')
  const SHA = createHash('sha256').update(BYTES).digest('hex')
  const recipient = CONFIG().allowedRecipients[0]!

  function mailer() {
    const sent: any[] = []
    return {
      sent,
      mail: { sendEmail: async (p: any) => { sent.push(p); return { messageId: 'msg_1' } } },
    }
  }

  it('sends the PDF attached and records the delivery', async () => {
    const { mail, sent } = mailer()
    const r = await sendReportCopy({
      report: REPORT(), bytes: BYTES, expectedSha256: SHA,
      filename: 'report.pdf', documentId: 'doc_1', recipient, mail,
    })
    expect(r.sent).toBe(true)
    expect(r.outcome.status).toBe('delivered')
    expect(sent[0].to).toBe(OWN)
    expect(sent[0].attachments[0].filename).toBe('report.pdf')
    expect(sent[0].attachments[0].contentType).toBe('application/pdf')
    expect(sent[0].attachments[0].bytes).toBe(BYTES)
  })

  // The only thing between "the filed report" and whatever is in the buffer.
  it('refuses bytes that do not hash to the filed report', async () => {
    const { mail, sent } = mailer()
    const r = await sendReportCopy({
      report: REPORT(), bytes: Buffer.from('something else'), expectedSha256: SHA,
      filename: 'report.pdf', documentId: null, recipient, mail,
    })
    expect(r.sent).toBe(false)
    expect(r.outcome.status).toBe('rejected')
    expect(sent).toHaveLength(0)
  })

  it('records a failure rather than throwing it', async () => {
    const mail = { sendEmail: async () => { throw new Error('gmail said no') } }
    const r = await sendReportCopy({
      report: REPORT(), bytes: BYTES, expectedSha256: SHA,
      filename: 'report.pdf', documentId: null, recipient, mail: mail as any,
    })
    expect(r.sent).toBe(false)
    expect(r.outcome.status).toBe('failed')
    expect(r.outcome.error).toContain('gmail said no')
  })

  it('says the approval was standing config rather than naming one that does not exist', async () => {
    const { mail } = mailer()
    const r = await sendReportCopy({
      report: REPORT(), bytes: BYTES, expectedSha256: SHA,
      filename: 'report.pdf', documentId: null, recipient, mail,
    })
    expect(r.outcome.approvalRequestId).toBe('auto_send_standing_config')
  })
})

describe('the MIME encoding', () => {
  const decode = (raw: string) =>
    Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

  it('stays single-part with no attachments', () => {
    const m = decode(buildRawMessage({ to: 'a@b.c', subject: 'S', body: 'hello' }))
    expect(m).toContain('Content-Type: text/plain')
    expect(m).not.toContain('multipart/mixed')
    expect(m).toContain('hello')
  })

  it('wraps an attachment in a multipart body', () => {
    const m = decode(buildRawMessage({
      to: 'a@b.c', subject: 'S', body: 'see attached',
      attachments: [{ filename: 'r.pdf', contentType: 'application/pdf', bytes: Buffer.from('%PDF-') }],
    }))
    expect(m).toContain('multipart/mixed; boundary="flowagent_')
    expect(m).toContain('Content-Disposition: attachment; filename="r.pdf"')
    expect(m).toContain('Content-Transfer-Encoding: base64')
    expect(m).toContain(Buffer.from('%PDF-').toString('base64'))
  })

  // A filename reaches a header. A newline in it would end the header block and
  // let whatever follows be read as headers of its own.
  it('strips anything that could break out of the header', () => {
    expect(safeFilename('a\r\nBcc: attacker@example.com\r\n.pdf')).not.toContain('\n')
    expect(safeFilename('a"b\\c.pdf')).toBe('abc.pdf')
    expect(safeFilename('')).toBe('attachment')
    expect(safeFilename('x'.repeat(500)).length).toBeLessThanOrEqual(200)
  })

  it('does not let a crafted filename inject a header', () => {
    const m = decode(buildRawMessage({
      to: 'a@b.c', subject: 'S', body: 'b',
      attachments: [{
        filename: 'x\r\nBcc: attacker@example.com\r\nX: y.pdf',
        contentType: 'application/pdf', bytes: Buffer.from('1'),
      }],
    }))
    expect(m).not.toContain('attacker@example.com\r\n')
    expect(m).not.toMatch(/^Bcc:/m)
  })

  it('wraps base64 at 76 characters, as RFC 2045 asks', () => {
    const m = decode(buildRawMessage({
      to: 'a@b.c', subject: 'S', body: 'b',
      attachments: [{ filename: 'r.pdf', contentType: 'application/pdf', bytes: Buffer.alloc(500, 0x41) }],
    }))
    const b64Lines = m.split('\r\n').filter((l) => /^[A-Za-z0-9+/=]{20,}$/.test(l))
    expect(b64Lines.length).toBeGreaterThan(1)
    for (const l of b64Lines) expect(l.length).toBeLessThanOrEqual(76)
  })
})

describe('never sending the same report version twice', () => {
  const BYTES = Buffer.from('%PDF-1.7 pretend')
  const SHA = createHash('sha256').update(BYTES).digest('hex')
  const recipient = CONFIG().allowedRecipients[0]!
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'poschi-ledger-')) })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  const send = (mail: any) => sendReportCopy({
    report: REPORT(), bytes: BYTES, expectedSha256: SHA,
    filename: 'r.pdf', documentId: null, recipient, mail, configDir: dir,
  })

  // Filing is idempotent by document id, so a re-trigger costs nothing. An
  // email is not, and a re-trigger costs a duplicate in somebody's inbox. That
  // asymmetry is not hypothetical: one report went out as five copies.
  it('sends once and refuses the repeat', async () => {
    const sent: any[] = []
    const mail = { sendEmail: async (p: any) => { sent.push(p); return { messageId: 'm' } } }
    expect((await send(mail)).sent).toBe(true)
    const second = await send(mail)
    expect(second.sent).toBe(false)
    expect(second.duplicate).toBe(true)
    expect(sent).toHaveLength(1)
  })

  it('does not record a send that failed, so it can be retried', async () => {
    const failing = { sendEmail: async () => { throw new Error('gmail said no') } }
    expect((await send(failing)).sent).toBe(false)

    const sent: any[] = []
    const working = { sendEmail: async (p: any) => { sent.push(p); return { messageId: 'm' } } }
    expect((await send(working)).sent).toBe(true)
    expect(sent).toHaveLength(1)
  })

  // The reading that duplicates mail is "nothing has been sent", so an
  // unreadable ledger must not produce it.
  it('refuses rather than sends when the ledger cannot be read', async () => {
    writeFileSync(join(dir, 'poschi-autosend-sent.json'), '{ not json')
    const sent: any[] = []
    const mail = { sendEmail: async (p: any) => { sent.push(p); return { messageId: 'm' } } }
    expect((await send(mail)).sent).toBe(false)
    expect(sent).toHaveLength(0)
  })

  it('tracks versions separately, so a regenerated report still goes out', async () => {
    const sent: any[] = []
    const mail = { sendEmail: async (p: any) => { sent.push(p); return { messageId: 'm' } } }
    await send(mail)
    const v2 = await sendReportCopy({
      report: REPORT({ version: 2 }), bytes: BYTES, expectedSha256: SHA,
      filename: 'r.pdf', documentId: null, recipient, mail, configDir: dir,
    })
    expect(v2.sent).toBe(true)
    expect(sent).toHaveLength(2)
  })
})
