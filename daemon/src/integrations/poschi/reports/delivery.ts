// daemon/src/integrations/poschi/reports/delivery.ts
//
// Preparing a report for delivery, and refusing to send anything else.
//
// ── The one rule ────────────────────────────────────────────────────────────
//
// Send exactly what was approved, to exactly whom was approved, or send
// nothing. Every function here exists to make a divergence between those two
// impossible rather than unlikely.
//
// The failure this guards is specific and quiet. A draft is shown, the user
// approves it, and something downstream regenerates the body, resolves the
// recipient again, or attaches a file. Nothing errors. The user's consent was
// to a message they can no longer see, and there is no artefact anywhere that
// records the difference. So the approval binds to a hash of the message, and
// the hash is recomputed immediately before sending.
//
// ── Why the recipient is an id, not an address ──────────────────────────────
//
// Delivery takes a recipient *id* and resolves it against a config allow-list.
// An address cannot be passed in at all, so there is no argument anywhere in
// this path that could carry one — a caller that wanted to mail somewhere else
// would have to edit the operator's config file, which is a different kind of
// act with a different audit trail.

import { fingerprintAction, type ApprovalRequest } from '../../../core/contracts/index.js'
import {
  POSCHI_SCOPE, isDeliverable,
  type DeliveryChannel, type PoschiDeliveryConfig, type PoschiDeliveryDraft,
  type PoschiIntelligenceReport, type PoschiReportRecipient,
} from './types.js'

export class PoschiDeliveryError extends Error {
  constructor(message: string, readonly code: PoschiDeliveryErrorCode) { super(message) }
}

export type PoschiDeliveryErrorCode =
  | 'unknown_recipient'
  | 'recipient_inactive'
  | 'channel_not_allowed'
  | 'external_recipient_refused'
  | 'report_not_deliverable'
  | 'report_not_found'
  | 'approval_missing'
  | 'approval_invalid'
  | 'draft_expired'
  | 'empty_message'

/** How long a draft stands before it has to be rebuilt. A message approved
 *  last week describes a report that may have been regenerated since. */
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000

/**
 * Resolve a recipient id against the allow-list.
 *
 * The only way an address enters this system. Four separate refusals, because
 * "we will not send there" and "we cannot send there yet" are different facts
 * and the operator fixing it needs to know which.
 */
export function resolveRecipient(
  config: PoschiDeliveryConfig,
  recipientId: string,
  channel: DeliveryChannel,
): PoschiReportRecipient {
  const found = (config.allowedRecipients ?? []).find((r) => r.id === recipientId)
  if (!found) {
    throw new PoschiDeliveryError(
      `no recipient "${recipientId}" in the allow-list. Allowed: `
      + `${(config.allowedRecipients ?? []).map((r) => r.id).join(', ') || 'none configured'}`,
      'unknown_recipient',
    )
  }
  if (!found.active) {
    throw new PoschiDeliveryError(`recipient "${recipientId}" is marked inactive`, 'recipient_inactive')
  }
  if (!found.allowedChannels.includes(channel)) {
    throw new PoschiDeliveryError(
      `recipient "${recipientId}" is not configured for ${channel} (allows: ${found.allowedChannels.join(', ') || 'nothing'})`,
      'channel_not_allowed',
    )
  }
  // There is no code path that honours `allowExternalRecipients: true`. It is
  // read here only so a config that sets it fails loudly rather than quietly
  // widening what can be reached.
  if (config.allowExternalRecipients) {
    throw new PoschiDeliveryError(
      'allowExternalRecipients is set, and this build has no path that honours it. '
      + 'Add the address to allowedRecipients instead.',
      'external_recipient_refused',
    )
  }
  return found
}

/**
 * The hash an approval binds to.
 *
 * Every field a reader would have judged when they said yes. Missing one is
 * the whole vulnerability: leave `attachments` out and a file can be added
 * after approval; leave `reportVersion` out and a regenerated report ships
 * under consent given for the old one.
 *
 * Field names are spelled out rather than spread from the draft, so adding a
 * field to the draft does not silently drop out of the binding — it has to be
 * added here deliberately, and the tests below check the list.
 */
export function draftFingerprint(draft: Pick<PoschiDeliveryDraft,
  'reportId' | 'reportVersion' | 'channel' | 'recipientId' | 'recipientEmail'
  | 'subject' | 'body' | 'attachments' | 'classification' | 'privacyLevel'>): string {
  return fingerprintAction({
    reportId: draft.reportId,
    reportVersion: draft.reportVersion,
    channel: draft.channel,
    recipientId: draft.recipientId,
    recipientEmail: draft.recipientEmail,
    subject: draft.subject,
    body: draft.body,
    // Normalised so attachment order cannot change the hash while changing
    // what is sent — and so adding one always does.
    attachments: [...(draft.attachments ?? [])]
      .map((a) => ({ filename: a.filename, contentType: a.contentType, bytes: a.bytes }))
      .sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0)),
    classification: draft.classification,
    privacyLevel: draft.privacyLevel,
  })
}

export interface CreateDraftInput {
  report: PoschiIntelligenceReport
  config: PoschiDeliveryConfig
  recipientId: string
  channel: DeliveryChannel
  subject: string
  body: string
  attachments?: PoschiDeliveryDraft['attachments']
  now?: Date
  id?: string
}

/**
 * Build the immutable draft.
 *
 * Nothing is generated here — the subject and body arrive fully formed, and
 * this refuses an empty one rather than composing something to fill the gap.
 * A delivery path that can write a message is a delivery path that can write a
 * different message.
 */
export function createDeliveryDraft(input: CreateDraftInput): PoschiDeliveryDraft {
  const now = input.now ?? new Date()

  if (!isDeliverable(input.report.state)) {
    throw new PoschiDeliveryError(
      `report is "${input.report.state}" — only a reviewed report may be delivered`,
      'report_not_deliverable',
    )
  }
  const subject = String(input.subject ?? '').trim()
  const body = String(input.body ?? '').trim()
  if (!subject || !body) {
    throw new PoschiDeliveryError(
      'a draft needs a finished subject and body — this path does not compose one',
      'empty_message',
    )
  }

  const recipient = resolveRecipient(input.config, input.recipientId, input.channel)

  const draft: PoschiDeliveryDraft = {
    id: input.id ?? `pdraft_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    domainScope: POSCHI_SCOPE,
    reportId: input.report.id,
    reportVersion: input.report.version,
    channel: input.channel,
    recipientId: recipient.id,
    recipientEmail: recipient.email,
    recipientLabel: recipient.label,
    subject,
    body,
    attachments: input.attachments ?? [],
    classification: input.report.classification,
    privacyLevel: input.report.privacyLevel,
    actionFingerprint: '',
    expiresAt: new Date(now.getTime() + DRAFT_TTL_MS).toISOString(),
    createdAt: now.toISOString(),
  }
  draft.actionFingerprint = draftFingerprint(draft)
  return draft
}

/** What the user is shown before approving. The entire resolved message —
 *  a prompt that summarises what it is about to send is asking consent for the
 *  summary. */
export function renderDraftForApproval(draft: PoschiDeliveryDraft): string {
  return [
    `Send Poschi Intelligence Report?`,
    ``,
    `Channel:`,
    draft.channel === 'email' ? 'Email' : 'Poschi Admin Reports Inbox',
    ``,
    `Recipient:`,
    `${draft.recipientLabel} <${draft.recipientEmail}>`,
    ``,
    `Subject:`,
    draft.subject,
    ``,
    `Body:`,
    draft.body,
    ``,
    `Attachments:`,
    draft.attachments.length
      ? draft.attachments.map((a) => `${a.filename} (${a.contentType}, ${a.bytes} bytes)`).join('\n')
      : 'None',
    ``,
    `Classification:`,
    `${draft.classification.replace(/_/g, ' ')} — ${draft.privacyLevel.replace(/_/g, ' ')}`,
    ``,
    `Report ${draft.reportId} version ${draft.reportVersion}`,
  ].join('\n')
}

export type DeliveryGate =
  | { ok: true; draft: PoschiDeliveryDraft }
  | { ok: false; code: PoschiDeliveryErrorCode; reason: string }

/**
 * The check immediately before sending.
 *
 * Recomputes the fingerprint from the draft as it now stands and compares it
 * against the approval. Anything that changed — a rewritten body, a different
 * recipient, an added attachment, a regenerated report — produces a different
 * hash and the send is refused.
 *
 * Returns a result rather than throwing, because a refusal here is a normal
 * outcome that has to be recorded as a delivery outcome, not an exception that
 * unwinds the call stack and leaves nothing behind.
 */
export function mayDeliver(
  draft: PoschiDeliveryDraft,
  approval: Pick<ApprovalRequest, 'status' | 'expiresAt' | 'actionFingerprint'> | null | undefined,
  now: Date = new Date(),
): DeliveryGate {
  if (!approval) {
    return { ok: false, code: 'approval_missing', reason: 'no approval request is attached to this draft' }
  }
  if (Date.parse(draft.expiresAt) <= now.getTime()) {
    return {
      ok: false,
      code: 'draft_expired',
      reason: `the draft expired at ${draft.expiresAt} — rebuild it against the current report`,
    }
  }

  if (approval.status !== 'approved') {
    return { ok: false, code: 'approval_invalid', reason: `approval is ${approval.status}, not approved` }
  }
  if (approval.expiresAt && Date.parse(approval.expiresAt) <= now.getTime()) {
    return { ok: false, code: 'approval_invalid', reason: `approval expired at ${approval.expiresAt}` }
  }

  // Re-derived from the draft as it now stands, never read off the draft's own
  // stored field — comparing a stored hash against itself would pass however
  // much the message had changed since.
  //
  // The core check is not delegated to `approvalStillValid`: that helper hashes
  // whatever object it is handed, and the binding here is over a specific
  // named field list (see draftFingerprint). Passing the draft through it would
  // hash a different shape and never match.
  if (draftFingerprint(draft) !== approval.actionFingerprint) {
    return {
      ok: false,
      code: 'approval_invalid',
      reason: 'the message changed after it was approved — recipient, subject, body, attachments, '
        + 'classification or report version no longer match. A fresh approval is required.',
    }
  }
  return { ok: true, draft }
}
