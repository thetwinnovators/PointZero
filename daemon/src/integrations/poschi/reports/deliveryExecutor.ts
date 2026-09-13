// daemon/src/integrations/poschi/reports/deliveryExecutor.ts
//
// The two things that actually leave the machine.
//
// ── Order, and why it is not negotiable ──────────────────────────────────────
//
// Upload, confirm, then send. Never the other way, and never in parallel. An
// email sent first would carry a link to a file that does not exist yet, and
// the recipient would click it before the upload finished — or after it failed,
// in which case they have a broken link and a report that was never delivered.
// Running them together would produce the same race with better latency.
//
// ── Two outcomes, because they fail differently ──────────────────────────────
//
// A failed upload means nothing exists and nothing was sent: retry freely. A
// failed send AFTER a successful upload means the file is in Drive and the
// message is not — and a retry must reuse the SAME upload, because uploading
// again makes a second file and the recipient would receive a link to a
// document nobody approved sending. One combined "delivery failed" record
// cannot express that difference, so there are two.
//
// ── Every gate is re-checked here, not trusted from earlier ──────────────────
//
// The caller has already passed `mayUpload`. This calls it again immediately
// before the upload, and `maySend` again immediately before the send, because
// the interesting failure is a package that changed in between. A check that
// ran a second ago is not a check that runs now.

import { createHash } from 'node:crypto'
import type { ApprovalRequest } from '../../../core/contracts/index.js'
import {
  mayUpload, maySend, finalBody,
  type PoschiDeliveryPackage, type UploadOutcome, type PackageGate,
} from './deliveryPackage.js'
import { POSCHI_SCOPE, type PoschiReportDeliveryOutcome } from './types.js'

/** What the executor needs from Drive. Narrow on purpose: it can create a file
 *  and nothing else — no delete, no share, no list. */
export interface DriveTransport {
  upload(params: { name: string; mimeType: string; content: string; folderId?: string }): Promise<{
    fileId?: string | null
    webViewLink?: string | null
    name?: string | null
  }>
}

/** What it needs from Gmail. One verb. */
export interface MailTransport {
  sendEmail(params: { to: string; subject: string; body: string }): Promise<{ messageId?: string | null }>
}

export interface DeliveryResult {
  drive: PoschiReportDeliveryOutcome
  /** Absent when the upload failed — the email was never attempted, and an
   *  outcome record saying "failed" would imply it was. */
  email?: PoschiReportDeliveryOutcome
  upload?: UploadOutcome
  /** The message as actually sent, for the audit trail. Only present on a
   *  successful send. */
  sentBody?: string
}

function outcome(
  pkg: PoschiDeliveryPackage,
  channel: PoschiReportDeliveryOutcome['channel'],
  status: PoschiReportDeliveryOutcome['status'],
  approvalRequestId: string,
  extra: { destinationLabel: string; error?: string; deliveredAt?: string },
  now: Date,
): PoschiReportDeliveryOutcome {
  return {
    id: `pout_${now.getTime().toString(36)}_${createHash('sha256')
      .update(`${pkg.id}:${channel}:${now.getTime()}`).digest('hex').slice(0, 6)}`,
    domainScope: POSCHI_SCOPE,
    reportId: pkg.file.reportId,
    reportVersion: pkg.file.reportVersion,
    channel,
    recipientId: channel === 'email' ? pkg.email.recipientId : undefined,
    destinationLabel: extra.destinationLabel,
    status,
    approvalRequestId,
    // The fingerprint is on the outcome so an audit can show WHICH approval
    // authorised this, not merely that one existed.
    actionFingerprint: pkg.actionFingerprint,
    deliveredAt: extra.deliveredAt,
    error: extra.error,
    createdAt: now.toISOString(),
  }
}

/** A refusal is a recorded outcome, never an exception. An exception unwinds
 *  the stack and leaves nothing behind, and "why did this not send" is the
 *  question somebody will ask a week later. */
function refused(
  pkg: PoschiDeliveryPackage,
  channel: PoschiReportDeliveryOutcome['channel'],
  gate: Extract<PackageGate, { ok: false }>,
  approvalId: string,
  label: string,
  now: Date,
): PoschiReportDeliveryOutcome {
  return outcome(pkg, channel, 'rejected', approvalId, {
    destinationLabel: label,
    error: `${gate.code}: ${gate.reason}`,
  }, now)
}

export interface ExecuteInput {
  pkg: PoschiDeliveryPackage
  approval: Pick<ApprovalRequest, 'id' | 'status' | 'expiresAt' | 'actionFingerprint'> | null | undefined
  /** The exact bytes the export produced. Hashed again here — see below. */
  bytes: Buffer
  drive: DriveTransport
  mail: MailTransport
  now?: Date
}

/**
 * Upload the approved file, then send the approved message.
 *
 * Returns outcomes rather than throwing. Every exit produces at least a Drive
 * outcome, so there is no path where delivery was attempted and nothing records
 * what happened.
 */
export async function executeDelivery(input: ExecuteInput): Promise<DeliveryResult> {
  const { pkg, approval, bytes, drive, mail } = input
  const now = input.now ?? new Date()
  const approvalId = approval?.id ?? 'none'
  const driveLabel = `${pkg.drive.folderLabel} (${pkg.drive.folderId})`

  // ── The bytes have to be the approved bytes ──
  //
  // Checked here rather than trusting the caller. The approval binds to a hash
  // of the file; handing this function a different buffer is exactly how the
  // wrong document gets uploaded under a correct-looking approval.
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (actual !== pkg.file.sha256) {
    return {
      drive: outcome(pkg, 'poschi_admin', 'rejected', approvalId, {
        destinationLabel: driveLabel,
        error: `the bytes supplied do not hash to the approved file (${actual.slice(0, 16)}… `
          + `vs ${pkg.file.sha256.slice(0, 16)}…)`,
      }, now),
    }
  }

  // ── Gate, then upload ──
  const uploadGate = mayUpload(pkg, approval, now)
  if (!uploadGate.ok) {
    return { drive: refused(pkg, 'poschi_admin', uploadGate, approvalId, driveLabel, now) }
  }

  let upload: UploadOutcome
  try {
    const res = await drive.upload({
      // The server-generated name, never anything a user typed.
      name: pkg.file.filename,
      mimeType: 'application/pdf',
      content: bytes.toString('base64'),
      folderId: pkg.drive.folderId,
    })
    upload = {
      status: res.fileId && res.webViewLink ? 'uploaded' : 'failed',
      fileId: res.fileId ?? undefined,
      webViewLink: res.webViewLink ?? undefined,
      folderId: pkg.drive.folderId,
      error: res.fileId && res.webViewLink
        ? undefined
        : 'Drive accepted the file but returned no id or link, so there is nothing to link to',
    }
  } catch (e: any) {
    upload = { status: 'failed', error: String(e?.message ?? e).slice(0, 200) }
  }

  if (upload.status !== 'uploaded') {
    // No email outcome. The send was never attempted, and a record saying
    // "failed" would imply it was tried and refused by Gmail.
    return {
      upload,
      drive: outcome(pkg, 'poschi_admin', 'failed', approvalId, {
        destinationLabel: driveLabel,
        error: upload.error ?? 'the upload failed with no reason recorded',
      }, now),
    }
  }

  const driveOutcome = outcome(pkg, 'poschi_admin', 'delivered', approvalId, {
    destinationLabel: driveLabel,
    deliveredAt: now.toISOString(),
  }, now)

  // ── Gate again, then send ──
  //
  // Stricter than the first gate by exactly what the upload added: the file now
  // has to be where consent said, and be the file consent named.
  const sendGate = maySend(pkg, approval, upload, now)
  if (!sendGate.ok) {
    return {
      upload,
      drive: driveOutcome,
      email: refused(pkg, 'email', sendGate, approvalId, pkg.email.recipientEmail, now),
    }
  }

  // The one permitted substitution, at the one declared position.
  const body = finalBody(pkg, upload.webViewLink!)

  try {
    const sent = await mail.sendEmail({
      to: pkg.email.recipientEmail,
      subject: pkg.email.subject,
      body,
    })
    return {
      upload,
      drive: driveOutcome,
      sentBody: body,
      email: outcome(pkg, 'email', 'delivered', approvalId, {
        destinationLabel: pkg.email.recipientEmail,
        deliveredAt: now.toISOString(),
      }, now),
    }
  } catch (e: any) {
    // The file stays in Drive. Deleting it on a send failure would make a retry
    // need a fresh upload, a fresh link and therefore a fresh approval — which
    // is the opposite of what a retry is for.
    return {
      upload,
      drive: driveOutcome,
      email: outcome(pkg, 'email', 'failed', approvalId, {
        destinationLabel: pkg.email.recipientEmail,
        error: String(e?.message ?? e).slice(0, 200),
      }, now),
    }
  }
}
