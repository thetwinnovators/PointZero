// daemon/src/integrations/poschi/reports/types.ts
//
// Poschi intelligence reports, and the records that deliver them.
//
// ── Everything here is namespaced, deliberately ─────────────────────────────
//
// `domainScope: 'business:poschi'` is on every record, and the delivery path
// writes nowhere else. A report about a client's booking funnel is not a
// FlowAgent lesson, and a PDF export of one is not a finding about the world —
// letting either drift into general outcomes or the shared Context Graph would
// mix a customer's business data into the user's own memory with no way to
// separate them again afterwards.
//
// ── Two capabilities, not one ───────────────────────────────────────────────
//
// Analysis and delivery are separated because they need different authority.
// The intelligence agent reads aggregates and writes reports; it cannot send
// anything. Delivery sends exactly what was approved and cannot read the raw
// data or change a finding. Neither can do the other's job, which means no
// single compromised path can both invent a conclusion and mail it out.

export const POSCHI_SCOPE = 'business:poschi' as const
export type PoschiScope = typeof POSCHI_SCOPE

// ── The report ───────────────────────────────────────────────────────────────

export type ReportClassification = 'internal_business_intelligence'
export type PrivacyLevel = 'aggregate_only' | 'redacted_summary'

/** How strong a statement an observation is. Kept separate from `confidence`
 *  because "we are sure we saw this" and "this has been tested" are different
 *  claims — the same separation the Critic's causal ladder enforces. */
export type EvidenceLevel = 'observation' | 'hypothesis' | 'validated'

export interface ReportObservation {
  title: string
  summary: string
  /** 0-1. How sure of the observation, never of the explanation. */
  confidence: number
  evidenceLevel: EvidenceLevel
  /** What was measured, and against what. Null baseline is honest — a number
   *  with nothing to compare it to is a number. */
  metric?: string
  currentValue?: number | string
  comparisonValue?: number | string | null
  trend?: 'up' | 'down' | 'flat' | 'unknown'
  /** How many records stand behind it. Null means unstated, which is not zero. */
  sampleSize?: number | null
}

/**
 * The Critic's verdict, as it travels on the report.
 *
 * `causalConfidence` is imported from the agent layer rather than restated
 * here. It is the vocabulary the whole system uses for what a claim is entitled
 * to say, and a second copy that drifted would let a report be labelled
 * "controlled" by an exporter while the Critic still called it correlational.
 */
export interface ReportCriticReview {
  recommendation: 'proceed' | 'revise' | 'research_more' | 'do_not_proceed'
  /** 0-1, about the review itself rather than about the finding. */
  confidence: number
  checks: Array<{ name: string; passed: boolean; detail: string }>
  causalConfidence: import('../../../core/agents/causal.js').CausalConfidence
  /** The strongest wording the evidence entitles the report to use. */
  framing: import('../../../core/agents/causal.js').Framing
  /** The cheapest thing that would settle it. */
  nextBestTest?: string
}

export interface ReportRecommendation {
  action: string
  priority: 'low' | 'medium' | 'high' | 'critical'
  /** Whether acting on it needs the user's say-so. Almost always true, and
   *  stated per recommendation so a report cannot imply otherwise. */
  requiresApproval: boolean
  /** Where in the repository this would land, when a lever named it. Optional:
   *  a recommendation derived without a context file has no repository. */
  repoPaths?: string[]
  /** The flag gating that area, when one is recorded. What a staged rollout
   *  would actually be switched on with. */
  featureFlag?: string | null
  /** Which metric this responds to, when it came from a decision about one.
   *  Carried so a renderer can put the movement next to the recommendation
   *  rather than leaving the reader to find it three sections earlier.
   *  Optional: a fallback recommendation is about the report, not a metric. */
  metric?: string
}

/**
 * The lifecycle a report moves through.
 *
 * Delivery states are deliberately NOT on this list. A report is delivered by
 * zero, one or several channels, each tracked on its own record — collapsing
 * that into the report's status would make "emailed" and "published" mutually
 * exclusive, and would leave a report that was emailed but not published with
 * no honest state to be in.
 */
export type ReportState =
  | 'draft'
  | 'generated'
  | 'under_critic_review'
  | 'ready_for_owner_review'
  | 'archived'
  | 'superseded'

export const REPORT_STATES: readonly ReportState[] = [
  'draft', 'generated', 'under_critic_review', 'ready_for_owner_review', 'archived', 'superseded',
] as const

/** Legal moves. A report cannot reach owner review without having been through
 *  the Critic — that is the whole point of the sequence. */
export const REPORT_TRANSITIONS: Readonly<Record<ReportState, readonly ReportState[]>> = {
  draft:                  ['generated', 'superseded'],
  generated:              ['under_critic_review', 'archived', 'superseded'],
  under_critic_review:    ['ready_for_owner_review', 'generated', 'superseded'],
  ready_for_owner_review: ['archived', 'superseded'],
  archived:               ['superseded'],
  superseded:             [],
}

export function canTransitionReport(from: ReportState, to: ReportState): boolean {
  return (REPORT_TRANSITIONS[from] ?? []).includes(to)
}

/** States a report may be delivered or exported from. Delivering a draft would
 *  send a finding nobody reviewed. */
export const DELIVERABLE_STATES: readonly ReportState[] = ['ready_for_owner_review', 'archived'] as const

export function isDeliverable(state: ReportState): boolean {
  return DELIVERABLE_STATES.includes(state)
}

export interface PoschiIntelligenceReport {
  id: string
  domainScope: PoschiScope

  /** Bumped on every regeneration. The fingerprint binds to it, so a report
   *  regenerated after approval cannot be delivered under the old consent. */
  version: number

  title: string
  period: { start: string; end: string; timezone: string }

  classification: ReportClassification
  privacyLevel: PrivacyLevel

  executiveSummary: string
  observations: ReportObservation[]
  recommendations: ReportRecommendation[]

  /** The decisions behind the recommendations — the explanations that fit, and
   *  the actions under each. Carried on the record so both renderers stay pure
   *  and neither has to re-read the context file. */
  decisions?: import('../decisions/decide.js').MetricDecision[]

  /** What to say about the business context file: absent, refused, or loaded
   *  with warnings. On the record for the same reason — a renderer that re-read
   *  the file could describe a different file from the one these decisions were
   *  built from, and "no context is configured" must reach the page. */
  decisionContextNote?: string[]

  /** What the owner said must not be proposed, flattened from the context
   *  file's constraints. Carried so the Claude Code prompts can refuse work
   *  that breaks them without the renderers reading the file. */
  decisionConstraints?: string[]

  /** What each metric earned the right to be drawn as, decided once from the
   *  inbound payload and the context, and stored.
   *
   *  On the record for the same reason as the decisions, and one more: a chart
   *  is the strongest claim in the document, so the PDF and the UI must draw
   *  the same one. Two renderers each deciding for themselves is two chances to
   *  join points that should not be joined, and only one of them gets tested. */
  charts?: import('../charts/eligibility.js').ChartSpec[]

  /** Where people stop, and which screens they stall on — derived from the
   *  ordered stages and per-surface aggregates in the inbound payload.
   *
   *  On the record for the same reason as the charts. It also answers the
   *  owner's two plainest questions, and until it was carried here it was
   *  ingested, checked for personal fields, and then read by nothing. */
  usability?: import('../charts/usability.js').UsabilityReading[]

  /** What the data cannot tell you, carried on the report itself so it travels
   *  with every export and every delivery. */
  limitations: string[]
  possibleConfounders: string[]

  /** Which aggregate populations the findings are about — "providers who
   *  registered in the last 30 days", not a list of providers. Named on the
   *  report because "activation is down" is not a finding until you know among
   *  whom. */
  affectedGroups?: string[]

  /** How the evidence was gathered, in counts. Not the evidence itself: a
   *  reader needs to know it rests on three sources rather than one, and does
   *  not need the sources pasted into a PDF. */
  evidenceSummary?: string[]

  /** What the data could not see, as distinct from what it showed. Absence of a
   *  field is not absence of the thing. */
  dataQuality?: string[]

  /** The Critic's verdict, carried on the report so it travels with every
   *  export. A report delivered without the review that qualified it is the
   *  review not having happened, as far as the reader can tell. */
  criticReview?: ReportCriticReview

  /** Which declared Poschi resources it was built from. Named, so a reader can
   *  check the report against its inputs. */
  sourceResourceKeys: string[]

  state: ReportState

  createdByAgentId: string
  createdAt: string
  updatedAt: string
}

// ── Delivery ─────────────────────────────────────────────────────────────────

export type DeliveryChannel = 'email' | 'poschi_admin'

export interface PoschiReportRecipient {
  id: string
  label: string
  email: string
  active: boolean
  allowedChannels: DeliveryChannel[]
}

/**
 * The one Drive folder reports may be written to.
 *
 * A folder id rather than a name, and exactly one of them. An agent that could
 * name a destination could name a shared folder, and "upload the report" would
 * quietly become "publish the report" without any step in the chain looking
 * different. The three `allow*` flags are false and there is no code path that
 * honours any of them being true — they exist so a config that sets one fails
 * loudly rather than silently widening what can be reached.
 */
export interface PoschiDriveDestination {
  googleAccount: string
  folderId: string
  /** Shown at approval. An id is unreadable, and consent to a string of
   *  characters nobody can interpret is not informed consent. */
  label: string
  allowArbitraryFolders: false
  allowPublicSharing: false
  allowExternalSharing: false
}

export interface PoschiDeliveryConfig {
  allowedRecipients: PoschiReportRecipient[]
  /** Off, and there is no code path that honours it being on — it exists so a
   *  config that sets it true fails loudly rather than silently widening. */
  allowExternalRecipients: boolean
  requireApprovalForSend: boolean
  /** Absent when Drive delivery has not been set up. Null is a normal state and
   *  is reported as such; it is not an error. */
  driveDestination?: PoschiDriveDestination

  /** A standing instruction to copy every reviewed report to one allow-listed
   *  mailbox. Names a recipient id, never an address — the address lives on the
   *  allow-list and nowhere else, so enabling this cannot also introduce a
   *  destination. Absent means off. */
  autoSend?: { enabled: boolean; recipientId: string }
}

/**
 * An immutable statement of exactly what will be sent.
 *
 * Created before approval and never edited: the approval binds to this
 * content, and editing it afterwards is how "approve a summary, send a
 * different one" happens. A change means a new draft and a fresh approval.
 */
export interface PoschiDeliveryDraft {
  id: string
  domainScope: PoschiScope

  reportId: string
  reportVersion: number

  channel: DeliveryChannel

  recipientId: string
  /** Resolved from the allow-list at draft time and shown in full before
   *  approval. An approval prompt that hides the actual address is not consent
   *  to send to that address. */
  recipientEmail: string
  recipientLabel: string

  subject: string
  body: string
  attachments: Array<{ filename: string; contentType: string; bytes: number }>

  classification: ReportClassification
  privacyLevel: PrivacyLevel

  /** Hash over every field a reader would care about. See draftFingerprint. */
  actionFingerprint: string

  approvalRequestId?: string
  expiresAt: string
  createdAt: string
}

export type DeliveryStatus = 'delivered' | 'failed' | 'rejected' | 'expired'

export interface PoschiReportDeliveryOutcome {
  id: string
  domainScope: PoschiScope

  reportId: string
  reportVersion: number

  channel: DeliveryChannel
  recipientId?: string
  destinationLabel: string

  status: DeliveryStatus

  approvalRequestId: string
  actionFingerprint: string

  deliveredAt?: string
  error?: string
  createdAt: string
}

// ── Export ───────────────────────────────────────────────────────────────────

export type ExportFormat = 'pdf' | 'markdown'
export type ExportStatus = 'generating' | 'generated' | 'downloaded' | 'failed' | 'expired'

export interface PoschiReportExport {
  id: string
  domainScope: PoschiScope

  reportId: string
  reportVersion: number
  format: ExportFormat
  status: ExportStatus

  classification: ReportClassification
  privacyLevel: PrivacyLevel

  generatedBy: 'poschi-report-export' | 'poschi-report-delivery'
  requestedByUserId?: string

  artifactId?: string
  /** Server-generated. A filename built from user input is a path-traversal
   *  and header-injection surface for no benefit. */
  filename: string

  /** SHA-256 of the rendered bytes.
   *
   *  What the approval fingerprint binds to, and what proves the file uploaded
   *  to Drive is the file that was approved. Without it "the approved PDF" is a
   *  description rather than a thing. */
  sha256?: string
  bytes?: number

  generatedAt?: string
  downloadedAt?: string
  expiresAt?: string
  error?: string
  createdAt: string
}

// ── Scope isolation ──────────────────────────────────────────────────────────

/** Everything the delivery capability may write. Nothing outside this list,
 *  and nothing outside the Poschi namespace. */
export const DELIVERY_WRITABLE_SCOPES: readonly string[] = [
  'business:poschi.delivery_drafts',
  'business:poschi.delivery_events',
  'business:poschi.delivery_outcomes',
  'business:poschi.audit_events',
  'business:poschi.report_exports',
] as const

/**
 * Scopes the delivery capability must never touch, stated rather than implied.
 *
 * Two groups, and both matter. The Poschi writes are the obvious ones — a thing
 * that mails a report has no business changing a payout. The FlowAgent ones are
 * subtler and more important: a customer's business intelligence must not flow
 * into the user's personal memory or the shared Context Graph, because once
 * there it cannot be separated out again.
 */
export const DELIVERY_FORBIDDEN_SCOPES: readonly string[] = [
  'personal.memory.write',
  'flowagent.general_context_graph.write',
  'business:poschi.metrics.read',
  'business:poschi.raw_records.read',
  'poschi.customer.write',
  'poschi.provider.write',
  'poschi.booking.write',
  'poschi.payment.write',
  'poschi.payout.write',
  'poschi.settings.write',
] as const

export function isPoschiScoped(scope: string): boolean {
  return String(scope ?? '').startsWith(`${POSCHI_SCOPE}.`) || scope === POSCHI_SCOPE
}
