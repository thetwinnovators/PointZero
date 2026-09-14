// daemon/src/integrations/poschi/reports/autoSend.ts
//
// A copy of every reviewed report, to one configured mailbox.
//
// ── Why this is not executeDelivery ─────────────────────────────────────────
//
// `executeDelivery` sends an approved email carrying a link to an approved
// Drive upload, and `maySend` refuses without a confirmed upload because the
// message exists to deliver that link. This is a different operation: the
// report itself, attached, to the owner's own mailbox, with no Drive in the
// path. Reusing that function would mean uploading to Drive on every report
// to satisfy a gate that exists for a different purpose.
//
// ── What is NOT relaxed ─────────────────────────────────────────────────────
//
// The owner asked for auto-send, so the human approval step is gone. Nothing
// else is:
//
//   - The recipient is named by id and resolved against `allowedRecipients`.
//     A configured address that is not on the allow-list does not send. There
//     is no path here that takes an address as a string.
//   - `allowExternalRecipients` still governs. Auto-send cannot be the way an
//     external address starts receiving a client's business intelligence.
//   - The report must be reviewed and deliverable, same as filing.
//   - The PDF is re-hashed against the record before it goes out.
//   - Every attempt is recorded, sent or not, as a delivery outcome.
//
// What was removed is a click, not a check.

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  isDeliverable, POSCHI_SCOPE,
  type PoschiDeliveryConfig, type PoschiReportRecipient,
  type PoschiIntelligenceReport, type PoschiReportDeliveryOutcome,
} from './types.js'

export const AUTO_SEND_ACTOR = 'poschi-report-autosend'

/** Auto-send settings, carried on the delivery config.
 *
 *  A recipient ID rather than an address: the address itself lives on the
 *  allow-list and nowhere else, so turning auto-send on cannot also introduce
 *  a new destination. */
export interface PoschiAutoSendConfig {
  enabled: boolean
  recipientId: string
}

export type SendGate =
  | { ok: true; recipient: PoschiReportRecipient }
  | { ok: false; code: SendGateCode; reason: string }

export type SendGateCode =
  | 'disabled'
  | 'no_recipient_configured'
  | 'recipient_not_allowed'
  | 'recipient_inactive'
  | 'channel_not_allowed'
  | 'external_recipient'
  | 'not_reviewed'
  | 'wrong_scope'

/**
 * Whether this report may be copied to the configured mailbox.
 *
 * Every refusal names a code and a reason, because a report that silently does
 * not arrive is the failure this whole area keeps producing.
 */
export function maySendCopy(input: {
  report: PoschiIntelligenceReport
  config: PoschiDeliveryConfig
  autoSend: PoschiAutoSendConfig | undefined
}): SendGate {
  const { report, config, autoSend } = input

  if (!autoSend?.enabled) {
    return { ok: false, code: 'disabled', reason: 'auto-send is not enabled in the delivery config' }
  }
  if (!autoSend.recipientId) {
    return { ok: false, code: 'no_recipient_configured', reason: 'auto-send names no recipient' }
  }
  if (report.domainScope !== POSCHI_SCOPE) {
    return { ok: false, code: 'wrong_scope', reason: `the report is scoped "${report.domainScope}"` }
  }
  // Same bar as filing. An unreviewed draft in somebody's inbox is a finished
  // report as far as the reader can tell, and harder to recall than a document.
  if (!isDeliverable(report.state) || !report.criticReview) {
    return {
      ok: false,
      code: 'not_reviewed',
      reason: `the report is "${report.state}"${report.criticReview ? '' : ' with no Critic review'}`,
    }
  }

  const recipient = (config.allowedRecipients ?? []).find((r) => r.id === autoSend.recipientId)
  if (!recipient) {
    return {
      ok: false,
      code: 'recipient_not_allowed',
      reason: `auto-send names "${autoSend.recipientId}", which is not on the allow-list`,
    }
  }
  if (!recipient.active) {
    return { ok: false, code: 'recipient_inactive', reason: `"${recipient.id}" is marked inactive` }
  }
  if (!recipient.allowedChannels.includes('email')) {
    return {
      ok: false,
      code: 'channel_not_allowed',
      reason: `"${recipient.id}" is not permitted to receive email`,
    }
  }
  // Belt and braces. The allow-list is the gate, but an allow-list edited to
  // add an outside address should still need the external flag turned on.
  if (!config.allowExternalRecipients && !isOwnMailbox(recipient.email, config)) {
    return {
      ok: false,
      code: 'external_recipient',
      reason: `"${recipient.email}" is not the configured Google account, and external recipients are off`,
    }
  }
  return { ok: true, recipient }
}

/** Whether an address belongs to the account FlowAgent is itself signed in as.
 *  Sending a copy to your own mailbox is not external delivery. */
function isOwnMailbox(email: string, config: PoschiDeliveryConfig): boolean {
  const own = config.driveDestination?.googleAccount
  return Boolean(own) && email.trim().toLowerCase() === own!.trim().toLowerCase()
}

/** The subject line. Derived, never supplied — it reaches a mail header. */
export function copySubject(report: PoschiIntelligenceReport): string {
  return `[POSCHI INTELLIGENCE] ${report.period.start} to ${report.period.end} `
    + `— ${report.criticReview?.recommendation.replace(/_/g, ' ') ?? 'unreviewed'}`
}

/**
 * The body.
 *
 * Deliberately short, and deliberately not a summary of the findings. The PDF
 * is attached and the document is filed; restating conclusions in an email
 * body creates a second version of the report that nothing reviews and nothing
 * can correct once it is in somebody's inbox.
 */
export function copyBody(report: PoschiIntelligenceReport, documentId: string | null): string {
  const review = report.criticReview
  return [
    `${report.title}`,
    `${report.period.start} to ${report.period.end} (${report.period.timezone})`,
    '',
    'The full report is attached as a PDF.',
    documentId ? `It is also filed in My Documents, under POSCHI, as ${documentId}.` : '',
    '',
    'Claim strength',
    `  Evidence design: ${review?.causalConfidence ?? 'not reviewed'}`,
    `  Strongest wording earned: ${review?.framing.replace(/_/g, ' ') ?? 'not reviewed'}`,
    `  Critic verdict: ${review?.recommendation.replace(/_/g, ' ') ?? 'not reviewed'}`,
    '',
    review && review.causalConfidence !== 'controlled'
      ? 'Nobody intervened in the data behind this report, so every explanation that fits the same numbers '
        + 'is still open. Nothing in it may be read as showing that one thing caused another.'
      : '',
    '',
    `Sent automatically by FlowAgent because auto-send is enabled for this mailbox. `
      + `Report ${report.id}, version ${report.version}.`,
  ].filter((l) => l !== '').join('\n')
}

export interface SendCopyResult {
  sent: boolean
  outcome: PoschiReportDeliveryOutcome
  /** True when this was stopped because the same report version had already
   *  been emailed. Not a failure. */
  duplicate?: boolean
}

/** Where sent report versions are remembered. */
export function sentLedgerPath(configDir: string): string {
  return join(configDir, 'poschi-autosend-sent.json')
}

/** The id a given report version sends under. Deterministic, so a repeat is
 *  recognisable rather than merely likely. */
export function outcomeIdFor(report: Pick<PoschiIntelligenceReport, 'id' | 'version'>): string {
  return `pdo_${report.id}_v${report.version}_autosend`
}

/**
 * Whether this report version has already gone out.
 *
 * Belt to the allow-list's braces, and the reason it exists is specific:
 * filing is idempotent by document id, so a re-trigger costs nothing, while an
 * email is not and a re-trigger costs a duplicate in somebody's inbox. That
 * asymmetry showed up in practice — one report, five copies — so the
 * irreversible half gets a guard the reversible half does not need.
 *
 * On disk rather than in memory: a restart must not make a sent report sendable
 * again.
 */
export function alreadySent(outcomeId: string, configDir: string): boolean {
  const p = sentLedgerPath(configDir)
  if (!existsSync(p)) return false
  try {
    const ledger = JSON.parse(readFileSync(p, 'utf8'))
    return Array.isArray(ledger?.sent) && ledger.sent.includes(outcomeId)
  } catch {
    // An unreadable ledger must not be read as "nothing has been sent" — that
    // is the reading that duplicates mail. Treat it as already sent and let the
    // refusal be visible.
    return true
  }
}

export function recordSent(outcomeId: string, configDir: string): void {
  const p = sentLedgerPath(configDir)
  let sent: string[] = []
  try {
    if (existsSync(p)) {
      const ledger = JSON.parse(readFileSync(p, 'utf8'))
      if (Array.isArray(ledger?.sent)) sent = ledger.sent
    }
  } catch { /* start a fresh ledger rather than lose the write */ }
  if (!sent.includes(outcomeId)) sent.push(outcomeId)
  // Bounded. A year of weekly reports is 52 entries; this is generous.
  writeFileSync(p, JSON.stringify({ sent: sent.slice(-500) }, null, 2), 'utf8')
}

/**
 * Send the copy, and record what happened either way.
 *
 * Never throws: this runs from an event subscriber whose errors are swallowed
 * by design, so an exception escaping here would be a report that silently did
 * not arrive.
 */
export async function sendReportCopy(input: {
  report: PoschiIntelligenceReport
  bytes: Buffer
  expectedSha256: string
  filename: string
  documentId: string | null
  recipient: PoschiReportRecipient
  /** Where the sent-ledger lives. Omit to skip the duplicate guard, which only
   *  a test should do. */
  configDir?: string
  mail: {
    sendEmail(p: {
      to: string; subject: string; body: string
      attachments?: Array<{ filename: string; contentType: string; bytes: Buffer }>
    }): Promise<{ messageId?: string | null }>
  }
  now?: Date
}): Promise<SendCopyResult> {
  const { report, bytes, expectedSha256, filename, documentId, recipient, mail } = input
  const now = input.now ?? new Date()
  const iso = now.toISOString()

  const base = {
    id: outcomeIdFor(report),
    domainScope: POSCHI_SCOPE as typeof POSCHI_SCOPE,
    reportId: report.id,
    reportVersion: report.version,
    channel: 'email' as const,
    recipientId: recipient.id,
    destinationLabel: `${recipient.label} <${recipient.email}>`,
    // No human approval: this is standing config, and the record says so rather
    // than naming an approval that does not exist.
    approvalRequestId: 'auto_send_standing_config',
    actionFingerprint: expectedSha256,
    createdAt: iso,
  }

  // Already gone out? Checked before anything else, because the cost of the
  // mistake this prevents is a duplicate in somebody's inbox.
  if (input.configDir && alreadySent(base.id, input.configDir)) {
    return {
      sent: false,
      duplicate: true,
      outcome: { ...base, status: 'rejected', error: 'this report version has already been emailed' },
    }
  }

  // The bytes have to be the bytes the record describes. Cheap, and the only
  // thing standing between "the approved report" and whatever is in the buffer.
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (actual !== expectedSha256) {
    return {
      sent: false,
      outcome: {
        ...base,
        status: 'rejected',
        error: `the PDF does not hash to the filed report (${actual.slice(0, 16)}… vs `
          + `${expectedSha256.slice(0, 16)}…)`,
      },
    }
  }

  try {
    const res = await mail.sendEmail({
      to: recipient.email,
      subject: copySubject(report),
      body: copyBody(report, documentId),
      attachments: [{ filename, contentType: 'application/pdf', bytes }],
    })
    if (input.configDir) recordSent(base.id, input.configDir)
    return {
      sent: true,
      outcome: {
        ...base,
        status: 'delivered',
        deliveredAt: iso,
        // The provider's own id for the message, so a delivery can be traced
        // back to a specific send rather than only to a report version.
        destinationLabel: res.messageId
          ? `${base.destinationLabel} [${res.messageId}]`
          : base.destinationLabel,
      },
    }
  } catch (e) {
    return {
      sent: false,
      outcome: { ...base, status: 'failed', error: e instanceof Error ? e.message : String(e) },
    }
  }
}
