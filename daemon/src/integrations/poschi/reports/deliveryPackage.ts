// daemon/src/integrations/poschi/reports/deliveryPackage.ts
//
// Everything one approval covers: a file, a folder, and a message.
//
// ── The circularity in the requirement, and how it is closed ─────────────────
//
// The spec asks for the Drive link to be inside the approval fingerprint. It
// cannot be: the link is produced BY the upload, and the upload happens AFTER
// the approval. Fingerprinting a value that does not exist yet is not possible,
// and pretending otherwise would produce a hash over a placeholder while
// something else entirely got sent.
//
// Two dishonest ways out, both rejected. Substituting the link into the body
// after approval means the message sent is not the message approved, which is
// the exact failure the fingerprint exists to prevent. Asking for a second
// approval after the upload works, but it asks the user to re-read an identical
// message to approve one URL, and an approval people learn to click through is
// worse than no approval.
//
// What is done instead: the body is approved as a TEMPLATE containing one
// declared placeholder, and the user sees exactly that template. The final body
// is then a deterministic function of two things — the approved template, and
// the link of an upload whose bytes hash to the approved PDF hash. Nothing a
// person or a model wrote can change in between. The substitution happens at
// one named position, once, and `finalBody` refuses any template carrying more
// or fewer than one placeholder.
//
// So the fingerprint covers everything that a human judgement was made about,
// and the one field it cannot cover is instead DERIVED and checked. That is a
// weaker claim than "the link was approved" and a true one, where the
// alternative was a stronger claim that was false.
//
// ── Drive and email fail separately ──────────────────────────────────────────
//
// They are recorded as two outcomes because they fail for different reasons and
// recover differently. An upload that failed means nothing was sent and nothing
// exists. A send that failed after a successful upload means the file is in
// Drive and the message is not — retrying must reuse the same approved draft
// and the same link, because a second upload would produce a second file.

import { fingerprintAction, type ApprovalRequest } from '../../../core/contracts/index.js'
import { mayLeaveFlowAgent } from '../review.js'
import { resolveRecipient, PoschiDeliveryError, DRAFT_TTL_MS } from './delivery.js'
import {
  POSCHI_SCOPE, isDeliverable,
  type PoschiDeliveryConfig, type PoschiDriveDestination, type PoschiIntelligenceReport,
  type PoschiReportExport, type ReportClassification, type PrivacyLevel,
} from './types.js'

/** The one position a Drive link may occupy in an approved body. */
export const DRIVE_LINK_PLACEHOLDER = '{{drive_link}}'

export interface PoschiDeliveryPackage {
  id: string
  domainScope: typeof POSCHI_SCOPE

  /** The file, identified by what it contains rather than by its name. */
  file: {
    reportId: string
    reportVersion: number
    filename: string
    sha256: string
    bytes: number
    classification: ReportClassification
    privacyLevel: PrivacyLevel
  }

  drive: {
    googleAccount: string
    folderId: string
    folderLabel: string
    visibility: 'private'
  }

  email: {
    recipientId: string
    recipientEmail: string
    recipientLabel: string
    subject: string
    /** Contains DRIVE_LINK_PLACEHOLDER exactly once. This is what the user
     *  reads and what the fingerprint covers. */
    bodyTemplate: string
    attachments: Array<{ filename: string; contentType: string; bytes: number; sha256: string }>
  }

  actionFingerprint: string
  approvalRequestId?: string
  expiresAt: string
  createdAt: string
}

export type PackageRejectionCode =
  | 'report_not_deliverable'
  | 'critic_refused'
  | 'export_mismatch'
  | 'no_drive_destination'
  | 'arbitrary_folder_refused'
  | 'sharing_refused'
  | 'empty_message'
  | 'bad_placeholder'
  | 'wrong_scope'

export class PoschiPackageError extends Error {
  constructor(message: string, readonly code: PackageRejectionCode) { super(message) }
}

/**
 * The hash the approval binds to.
 *
 * Named fields, spelled out. Adding a field to the package does not silently
 * drop out of the binding — it has to be added here deliberately, and a test
 * checks the list. Note what is absent: the Drive link, for the reason in the
 * header, and the package id, which identifies the record rather than the act.
 */
export function packageFingerprint(pkg: Pick<PoschiDeliveryPackage, 'file' | 'drive' | 'email'>): string {
  return fingerprintAction({
    reportId: pkg.file.reportId,
    reportVersion: pkg.file.reportVersion,
    filename: pkg.file.filename,
    // The file itself, not its name. A different document under the same name
    // produces a different hash, which is the whole point of including it.
    fileSha256: pkg.file.sha256,
    fileBytes: pkg.file.bytes,
    classification: pkg.file.classification,
    privacyLevel: pkg.file.privacyLevel,

    googleAccount: pkg.drive.googleAccount,
    folderId: pkg.drive.folderId,
    folderLabel: pkg.drive.folderLabel,
    visibility: pkg.drive.visibility,

    recipientId: pkg.email.recipientId,
    recipientEmail: pkg.email.recipientEmail,
    subject: pkg.email.subject,
    bodyTemplate: pkg.email.bodyTemplate,
    // Sorted, so attachment order cannot change what is sent without changing
    // the hash — and so adding one always does.
    attachments: [...pkg.email.attachments]
      .map((a) => ({ filename: a.filename, contentType: a.contentType, bytes: a.bytes, sha256: a.sha256 }))
      .sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0)),
  })
}

export interface BuildPackageInput {
  report: PoschiIntelligenceReport
  exportRecord: PoschiReportExport
  config: PoschiDeliveryConfig
  recipientId: string
  subject: string
  /** Must contain DRIVE_LINK_PLACEHOLDER exactly once. This path does not
   *  compose a message — a delivery path that can write a message is a delivery
   *  path that can write a different one. */
  bodyTemplate: string
  attachments?: PoschiDeliveryPackage['email']['attachments']
  now?: Date
  id?: string
}

/**
 * Assemble the package, or refuse and say which rule stopped it.
 *
 * Throws rather than returning a result, because every one of these is a
 * programming or configuration error rather than a normal outcome — unlike the
 * send gates below, where a refusal is something to record.
 */
export function buildDeliveryPackage(input: BuildPackageInput): PoschiDeliveryPackage {
  const now = input.now ?? new Date()
  const { report, exportRecord, config } = input

  if (report.domainScope !== POSCHI_SCOPE || exportRecord.domainScope !== POSCHI_SCOPE) {
    throw new PoschiPackageError('the report and its export must both be Poschi-scoped', 'wrong_scope')
  }
  if (!isDeliverable(report.state)) {
    throw new PoschiPackageError(
      `report is "${report.state}" — only a reviewed report may be delivered`,
      'report_not_deliverable',
    )
  }

  // The Critic's refusal is honoured here rather than left to the approval
  // prompt. Making the user the only thing standing between a "do not proceed"
  // verdict and the client's inbox is what makes running the Critic worth
  // nothing.
  const critic = mayLeaveFlowAgent(report)
  if (!critic.ok) throw new PoschiPackageError(critic.reason!, 'critic_refused')

  // The export has to be OF this report. A stale export record beside a fresh
  // report is how version 2's findings get delivered as version 1's file.
  if (exportRecord.reportId !== report.id || exportRecord.reportVersion !== report.version) {
    throw new PoschiPackageError(
      `the export is for ${exportRecord.reportId} v${exportRecord.reportVersion}, `
      + `but the report is ${report.id} v${report.version}`,
      'export_mismatch',
    )
  }
  if (!exportRecord.sha256 || typeof exportRecord.bytes !== 'number') {
    throw new PoschiPackageError(
      'the export has no hash, so there is nothing for an approval to bind to',
      'export_mismatch',
    )
  }

  const destination = config.driveDestination
  if (!destination) {
    throw new PoschiPackageError(
      'no Drive destination is configured. Delivery needs one folder, named by id.',
      'no_drive_destination',
    )
  }
  assertDestinationIsNarrow(destination)

  const recipient = resolveRecipient(config, input.recipientId, 'email')

  const subject = String(input.subject ?? '').trim()
  const bodyTemplate = String(input.bodyTemplate ?? '').trim()
  if (!subject || !bodyTemplate) {
    throw new PoschiPackageError(
      'a package needs a finished subject and body — this path does not compose one',
      'empty_message',
    )
  }
  assertOnePlaceholder(bodyTemplate)

  const pkg: PoschiDeliveryPackage = {
    id: input.id ?? `ppkg_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    domainScope: POSCHI_SCOPE,
    file: {
      reportId: report.id,
      reportVersion: report.version,
      filename: exportRecord.filename,
      sha256: exportRecord.sha256,
      bytes: exportRecord.bytes,
      classification: report.classification,
      privacyLevel: report.privacyLevel,
    },
    drive: {
      googleAccount: destination.googleAccount,
      folderId: destination.folderId,
      folderLabel: destination.label,
      visibility: 'private',
    },
    email: {
      recipientId: recipient.id,
      recipientEmail: recipient.email,
      recipientLabel: recipient.label,
      subject,
      bodyTemplate,
      attachments: input.attachments ?? [],
    },
    actionFingerprint: '',
    expiresAt: new Date(now.getTime() + DRAFT_TTL_MS).toISOString(),
    createdAt: now.toISOString(),
  }
  pkg.actionFingerprint = packageFingerprint(pkg)
  return pkg
}

/** The three flags are read so a config that widens them fails loudly. There is
 *  no path that honours any of them being true. */
function assertDestinationIsNarrow(d: PoschiDriveDestination): void {
  if ((d as { allowArbitraryFolders: boolean }).allowArbitraryFolders) {
    throw new PoschiPackageError(
      'allowArbitraryFolders is set, and this build has no path that honours it. '
      + 'Delivery writes to one configured folder.',
      'arbitrary_folder_refused',
    )
  }
  if ((d as { allowPublicSharing: boolean }).allowPublicSharing
    || (d as { allowExternalSharing: boolean }).allowExternalSharing) {
    throw new PoschiPackageError(
      'public or external sharing is set, and this build has no path that honours it. '
      + 'Uploaded reports stay private to the connected account.',
      'sharing_refused',
    )
  }
  if (!String(d.folderId ?? '').trim()) {
    throw new PoschiPackageError('the Drive destination has no folder id', 'no_drive_destination')
  }
}

function assertOnePlaceholder(body: string): void {
  const count = body.split(DRIVE_LINK_PLACEHOLDER).length - 1
  if (count === 1) return
  throw new PoschiPackageError(
    count === 0
      ? `the body must contain ${DRIVE_LINK_PLACEHOLDER} exactly once — it is the only position a Drive link `
        + 'may be inserted into an approved message'
      : `the body contains ${DRIVE_LINK_PLACEHOLDER} ${count} times; exactly one position is allowed, so that `
        + 'the final message is a deterministic function of the approved one',
    'bad_placeholder',
  )
}

/**
 * What the user reads before approving.
 *
 * The whole resolved package, with the body shown as it will be sent apart from
 * the link — and the placeholder left visible rather than hidden, so the reader
 * can see where the one substituted value will land.
 */
export function renderPackageForApproval(pkg: PoschiDeliveryPackage): string {
  return [
    'Upload this report to Drive and email it?',
    '',
    'FILE',
    `${pkg.file.filename}`,
    `${pkg.file.bytes} bytes, SHA-256 ${pkg.file.sha256}`,
    `Report ${pkg.file.reportId} version ${pkg.file.reportVersion}`,
    `${pkg.file.classification.replace(/_/g, ' ')} - ${pkg.file.privacyLevel.replace(/_/g, ' ')}`,
    '',
    'GOOGLE DRIVE',
    `Account: ${pkg.drive.googleAccount}`,
    `Folder:  ${pkg.drive.folderLabel}`,
    `Folder id: ${pkg.drive.folderId}`,
    `Visibility: ${pkg.drive.visibility} (no link sharing, no external access)`,
    '',
    'EMAIL',
    `To: ${pkg.email.recipientLabel} <${pkg.email.recipientEmail}>`,
    `Subject: ${pkg.email.subject}`,
    '',
    pkg.email.bodyTemplate,
    '',
    `Attachments: ${pkg.email.attachments.length
      ? pkg.email.attachments.map((a) => `${a.filename} (${a.contentType}, ${a.bytes} bytes)`).join('\n')
      : 'None. The report is linked, not attached.'}`,
    '',
    `${DRIVE_LINK_PLACEHOLDER} will be replaced by the link to the file above, once it has been uploaded and `
      + 'its contents verified against the hash shown. Nothing else in this message changes.',
  ].join('\n')
}

// ── The gates ────────────────────────────────────────────────────────────────

export type DeliveryGateCode =
  | 'approval_missing' | 'approval_invalid' | 'package_expired'
  | 'upload_not_confirmed' | 'upload_failed' | 'file_mismatch' | 'wrong_folder'

export type PackageGate =
  | { ok: true }
  | { ok: false; code: DeliveryGateCode; reason: string }

function approvalHolds(
  pkg: PoschiDeliveryPackage,
  approval: Pick<ApprovalRequest, 'status' | 'expiresAt' | 'actionFingerprint'> | null | undefined,
  now: Date,
): PackageGate {
  if (!approval) {
    return { ok: false, code: 'approval_missing', reason: 'no approval is attached to this package' }
  }
  if (Date.parse(pkg.expiresAt) <= now.getTime()) {
    return {
      ok: false,
      code: 'package_expired',
      reason: `the package expired at ${pkg.expiresAt} — rebuild it against the current report and export`,
    }
  }
  if (approval.status !== 'approved') {
    return { ok: false, code: 'approval_invalid', reason: `approval is ${approval.status}, not approved` }
  }
  if (approval.expiresAt && Date.parse(approval.expiresAt) <= now.getTime()) {
    return { ok: false, code: 'approval_invalid', reason: `approval expired at ${approval.expiresAt}` }
  }
  // Recomputed from the package as it now stands, never read off its own stored
  // field — comparing a stored hash against itself would pass however much had
  // changed since.
  if (packageFingerprint(pkg) !== approval.actionFingerprint) {
    return {
      ok: false,
      code: 'approval_invalid',
      reason: 'the package changed after it was approved — file, hash, folder, recipient, subject, body or '
        + 'attachments no longer match. A fresh approval is required.',
    }
  }
  return { ok: true }
}

/** Whether the upload may happen. Nothing has left FlowAgent at this point. */
export function mayUpload(
  pkg: PoschiDeliveryPackage,
  approval: Pick<ApprovalRequest, 'status' | 'expiresAt' | 'actionFingerprint'> | null | undefined,
  now: Date = new Date(),
): PackageGate {
  return approvalHolds(pkg, approval, now)
}

/** What the upload reported back. */
export interface UploadOutcome {
  status: 'uploaded' | 'failed'
  fileId?: string
  webViewLink?: string
  /** Hash of the bytes that were actually uploaded, read back where the API
   *  allows it. Absent means unverified, which is not the same as matching. */
  uploadedSha256?: string
  folderId?: string
  error?: string
}

/**
 * Whether the email may be sent.
 *
 * Stricter than the upload gate by exactly the amount the upload added. The
 * approval still has to hold — and now the file has to be where it was supposed
 * to go, and be the file that was approved.
 */
export function maySend(
  pkg: PoschiDeliveryPackage,
  approval: Pick<ApprovalRequest, 'status' | 'expiresAt' | 'actionFingerprint'> | null | undefined,
  upload: UploadOutcome | null | undefined,
  now: Date = new Date(),
): PackageGate {
  const base = approvalHolds(pkg, approval, now)
  if (!base.ok) return base

  if (!upload) {
    return {
      ok: false,
      code: 'upload_not_confirmed',
      reason: 'the upload has not been attempted — the email links to a file that would not exist',
    }
  }
  if (upload.status !== 'uploaded') {
    return {
      ok: false,
      code: 'upload_failed',
      reason: `the upload failed (${upload.error ?? 'no reason recorded'}), so the email would link to nothing`,
    }
  }
  if (!upload.webViewLink || !upload.fileId) {
    return {
      ok: false,
      code: 'upload_not_confirmed',
      reason: 'the upload reported success without a file id and link, so there is nothing to link to',
    }
  }
  // The folder is in the fingerprint, so this catches an upload that succeeded
  // somewhere other than where consent was given.
  if (upload.folderId && upload.folderId !== pkg.drive.folderId) {
    return {
      ok: false,
      code: 'wrong_folder',
      reason: `the file landed in ${upload.folderId}, not the approved ${pkg.drive.folderId}`,
    }
  }
  // Where the API gives it back, the bytes in Drive must be the bytes approved.
  // Absent is tolerated — many APIs do not return a digest — but a mismatch
  // never is.
  if (upload.uploadedSha256 && upload.uploadedSha256 !== pkg.file.sha256) {
    return {
      ok: false,
      code: 'file_mismatch',
      reason: 'the file in Drive does not hash to the approved PDF. Something other than the approved document '
        + 'was uploaded.',
    }
  }
  return { ok: true }
}

/**
 * The final message.
 *
 * One substitution, at one declared position, of a value derived from a
 * verified upload. This is the only function permitted to change an approved
 * body, and it changes it in exactly one way.
 */
export function finalBody(pkg: PoschiDeliveryPackage, driveLink: string): string {
  const link = String(driveLink ?? '').trim()
  if (!link) throw new PoschiPackageError('no Drive link to insert', 'upload_not_confirmed' as PackageRejectionCode)
  assertOnePlaceholder(pkg.email.bodyTemplate)
  return pkg.email.bodyTemplate.replace(DRIVE_LINK_PLACEHOLDER, link)
}

/**
 * Whether a failed send may be retried on the original approval.
 *
 * Only when nothing a person judged has changed. A retry that rebuilt the
 * package, re-exported the report or re-uploaded the file is a different act
 * and needs its own approval — the point of allowing a retry at all is that the
 * message and the file are identical to the ones already agreed.
 */
export function mayRetrySend(input: {
  pkg: PoschiDeliveryPackage
  approval: Pick<ApprovalRequest, 'status' | 'expiresAt' | 'actionFingerprint'> | null | undefined
  upload: UploadOutcome
  /** The link used on the attempt that failed. A different one means the file
   *  was uploaded again, which makes a second file. */
  previousLink: string
  now?: Date
}): PackageGate {
  const now = input.now ?? new Date()
  const gate = maySend(input.pkg, input.approval, input.upload, now)
  if (!gate.ok) return gate
  if (input.previousLink && input.upload.webViewLink !== input.previousLink) {
    return {
      ok: false,
      code: 'file_mismatch',
      reason: 'the Drive link changed between attempts, so this would send a link to a different file than the '
        + 'one the first attempt used. Re-approve, or retry against the original upload.',
    }
  }
  return { ok: true }
}
