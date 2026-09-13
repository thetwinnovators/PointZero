// daemon/src/integrations/poschi/ingest/envelope.ts
//
// Whether an email is one FlowAgent will open at all.
//
// ── Gmail, not a webhook ─────────────────────────────────────────────────────
//
// The spec asks for inbound-webhook signature verification. Gmail has no such
// thing — there is no endpoint a provider POSTs to, so there is no signature to
// check. What replaces it is stronger rather than weaker: FlowAgent PULLS over
// an OAuth-authenticated connection, so there is no unauthenticated surface for
// anyone to forge a delivery to in the first place. A forged webhook is a real
// attack; a forged pull would require the OAuth grant.
//
// SPF, DKIM and DMARC are likewise not computed here. Google evaluates them on
// receipt and records its verdicts in the `Authentication-Results` header, so
// this reads the verdict of the party that actually saw the SMTP transaction.
// Recomputing them from a fetched copy would be theatre — the envelope data
// needed is gone by then.
//
// ── Every check is an AND ────────────────────────────────────────────────────
//
// Sender alone is spoofable. The label alone is a filter the user could
// mis-apply. The subject prefix alone is a string anyone can type. None of the
// four is load-bearing on its own, and requiring all four means an attacker has
// to defeat the OAuth grant and Google's own authentication checks, not guess a
// convention.

export const POSCHI_SENDER = 'info@thetwinnovators.com'
export const POSCHI_MAILBOX = 'twindirectorsuk@gmail.com'
export const POSCHI_LABEL = 'FlowAgent/Poschi Reports'
export const POSCHI_SUBJECT_PREFIX = '[POSCHI INTELLIGENCE]'

/** The Gmail search. Narrow by construction: the label is the primary filter,
 *  so a mailbox-wide search never happens even if the other terms are wrong. */
export function poschiQuery(): string {
  return `label:"${POSCHI_LABEL}" from:${POSCHI_SENDER} has:attachment`
}

export type EnvelopeRejectionCode =
  | 'wrong_sender'
  | 'wrong_recipient'
  | 'missing_label'
  | 'bad_subject'
  | 'failed_authentication'
  | 'no_attachments'

export interface EnvelopeRejection {
  code: EnvelopeRejectionCode
  detail: string
}

export interface InboundEnvelope {
  messageId: string
  from: string
  to: string[]
  subject: string
  labels: string[]
  /** Gmail's own `Authentication-Results`, verbatim. Absent when the header was
   *  not present, which is treated as unverified rather than as passing. */
  authenticationResults?: string
  attachmentCount: number
}

export type EnvelopeCheck =
  | { ok: true }
  | { ok: false; rejections: EnvelopeRejection[] }

/** Pull just the address out of `Display Name <addr@host>`. */
export function addressOf(header: string): string {
  const s = String(header ?? '').trim()
  const angled = s.match(/<([^>]+)>/)
  return (angled ? angled[1]! : s).trim().toLowerCase()
}

/**
 * Read Google's verdicts.
 *
 * Missing is not passing. A header that is absent means nobody recorded a
 * result, and treating that as success would make the check disappear silently
 * the day the header format changes.
 */
export function authenticationVerdicts(header: string | undefined): {
  spf: string | null; dkim: string | null; dmarc: string | null
} {
  const h = String(header ?? '')
  const read = (name: string) => {
    const m = h.match(new RegExp(`\\b${name}=(\\w+)`, 'i'))
    return m ? m[1]!.toLowerCase() : null
  }
  return { spf: read('spf'), dkim: read('dkim'), dmarc: read('dmarc') }
}

export interface EnvelopePolicy {
  /**
   * Refuse mail whose DKIM or DMARC did not pass.
   *
   * Defaults to true. Off is for a first run against a mailbox whose sender has
   * not finished configuring DNS — it is a knowingly weaker posture and the
   * audit record says which mode produced the decision.
   */
  requireAuthentication?: boolean
}

/**
 * Check an envelope before anything is downloaded.
 *
 * Runs on headers alone, deliberately: the attachment is not fetched until the
 * envelope passes, so a message from the wrong sender never causes bytes to be
 * pulled into the process at all.
 */
export function checkEnvelope(env: InboundEnvelope, policy: EnvelopePolicy = {}): EnvelopeCheck {
  const out: EnvelopeRejection[] = []
  const requireAuth = policy.requireAuthentication !== false

  if (addressOf(env.from) !== POSCHI_SENDER) {
    out.push({
      code: 'wrong_sender',
      detail: `from "${addressOf(env.from) || 'nobody'}" — only ${POSCHI_SENDER} sends Poschi reports`,
    })
  }

  const recipients = (env.to ?? []).map(addressOf)
  if (!recipients.includes(POSCHI_MAILBOX)) {
    out.push({
      code: 'wrong_recipient',
      detail: `addressed to ${recipients.join(', ') || 'nobody'} — expected ${POSCHI_MAILBOX}`,
    })
  }

  if (!(env.labels ?? []).includes(POSCHI_LABEL)) {
    out.push({
      code: 'missing_label',
      detail: `not labelled "${POSCHI_LABEL}" — FlowAgent reads that label and nothing else`,
    })
  }

  if (!String(env.subject ?? '').trim().startsWith(POSCHI_SUBJECT_PREFIX)) {
    out.push({
      code: 'bad_subject',
      detail: `subject does not begin "${POSCHI_SUBJECT_PREFIX}"`,
    })
  }

  if (requireAuth) {
    const v = authenticationVerdicts(env.authenticationResults)
    const failed = (['dkim', 'dmarc'] as const).filter((k) => v[k] !== 'pass')
    if (failed.length > 0) {
      out.push({
        code: 'failed_authentication',
        detail: `Google recorded ${failed.map((k) => `${k}=${v[k] ?? 'nothing'}`).join(', ')}. `
          + 'A report claiming to be from Poschi that did not authenticate is the case this check exists for.',
      })
    }
  }

  if (!env.attachmentCount) {
    out.push({
      code: 'no_attachments',
      detail: 'no attachments — a Poschi report is its structured data, not its prose',
    })
  }

  return out.length > 0 ? { ok: false, rejections: out } : { ok: true }
}

// ── Deduplication ────────────────────────────────────────────────────────────
//
// Three independent keys, because they fail differently. A re-delivered message
// repeats its id. A regenerated report keeps its report id with new content. A
// report resent under a new id carries identical bytes. Checking one of the
// three leaves the other two as ways to analyse the same figures twice and
// count them as two findings.

export type DuplicateReason = 'message_id' | 'report_id' | 'attachment_hash'

export interface SeenKeys {
  messageIds: ReadonlySet<string>
  reportIds: ReadonlySet<string>
  attachmentHashes: ReadonlySet<string>
}

export function duplicateOf(
  candidate: { messageId: string; reportId?: string; attachmentHash?: string },
  seen: SeenKeys,
): DuplicateReason | null {
  if (seen.messageIds.has(candidate.messageId)) return 'message_id'
  if (candidate.reportId && seen.reportIds.has(candidate.reportId)) return 'report_id'
  if (candidate.attachmentHash && seen.attachmentHashes.has(candidate.attachmentHash)) return 'attachment_hash'
  return null
}

/** The idempotency key for one ingestion. Content-addressed, so the same report
 *  arriving twice by different routes resolves to one import. */
export function ingestionKey(input: { reportId: string; attachmentHash: string }): string {
  return `poschi:${input.reportId}:${input.attachmentHash.slice(0, 32)}`
}
