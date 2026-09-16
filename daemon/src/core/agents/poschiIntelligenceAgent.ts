// daemon/src/core/agents/poschiIntelligenceAgent.ts
//
// Reads a validated Poschi report and writes what it shows.
//
// ── What this agent cannot do, and why that is the design ────────────────────
//
// It has no Gmail scope, no Drive scope, no delivery authority of any kind. It
// reads figures that already passed the inbound gate and produces evidence and
// a draft. Sending is a different capability with no analysis authority, so no
// single compromised path can both decide what the finding is and mail it to
// the business it is about. That separation is the whole security posture; it
// is expressed here as an empty `toolIds` and as scopes it does not declare.
//
// It also creates no memory candidates and proposes no graph edges. A client's
// booking funnel is not a FlowAgent lesson, and once Poschi figures are in
// general memory or the shared Context Graph they cannot be separated out
// again. `canCreateMemoryCandidates: false` makes the orchestrator refuse them
// even if a future edit here started returning some.
//
// ── Blocked is the common answer ─────────────────────────────────────────────
//
// Most runs of this agent will block, because most of the time there is no
// validated report waiting. That is reported as `blocked` with a shortfall
// saying what is missing, never as a report with nothing in it.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
} from '../contracts/index.js'
import { checkReportInput, type PoschiReportInput } from '../../integrations/poschi/ingest/schema.js'
import {
  buildReportDraft, evidenceFrom,
} from '../../integrations/poschi/analysis.js'
import { POSCHI_SCOPE } from '../../integrations/poschi/reports/types.js'
import { loadPoschiContext, POSCHI_CONTEXT_PATH } from '../../integrations/poschi/decisions/context.js'

export const POSCHI_INTELLIGENCE_DEFINITION: AgentDefinition = {
  id: 'poschi-intelligence',
  name: 'Poschi Intelligence',
  shortName: 'Poschi',
  category: 'domain',
  // Prototype until it has run against real reports. Understating is honest;
  // overstating is not, and the registration gate checks this against whether
  // an implementation exists rather than against what the definition claims.
  maturity: 'prototype',
  description: 'Reads validated Poschi reports and drafts an intelligence report. Cannot send anything.',
  capabilities: ['metric analysis', 'evidence creation', 'report drafting'],
  readableScopes: [`${POSCHI_SCOPE}.report_imports`, `${POSCHI_SCOPE}.metric_snapshots`],
  writableScopes: [`${POSCHI_SCOPE}.evidence`, `${POSCHI_SCOPE}.reports`],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  // Not a policy note — the orchestrator enforces it. Poschi findings must
  // never reach the user's own memory.
  canCreateMemoryCandidates: false,
  canRequestApproval: false,
  // No Gmail. No Drive. No web. It reads what the ingest gate already accepted.
  toolIds: [],
  status: 'available',
  statusMessage: 'Analyses imported Poschi reports. Has no authority to send or publish anything.',
}

/** Where a validated report arrives from. The ingest capability puts it in the
 *  task's prior outputs; nothing here fetches anything itself. */
function validatedInput(context: AgentContext): { report: PoschiReportInput | null; reason?: string } {
  const raw = context.priorOutputs?.poschiReport ?? context.task.inputs?.poschiReport
  if (!raw) return { report: null, reason: 'no validated Poschi report is attached to this task' }

  // Re-validated here even though ingestion already did it. The two checks are
  // reached by different paths — a task could be constructed by hand, replayed,
  // or created by a code path nobody has written yet — and this one sits where
  // the data is actually used.
  const check = checkReportInput(raw)
  if (!check.ok) {
    return {
      report: null,
      reason: `the attached report does not validate: ${check.rejections.slice(0, 3)
        .map((r) => `${r.path || 'root'} ${r.detail}`).join('; ')}`,
    }
  }
  return { report: check.report }
}

export function createPoschiIntelligenceAgent(): FlowAgentCapability {
  return {
    definition: POSCHI_INTELLIGENCE_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /poschi/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      const { report, reason } = validatedInput(context)

      if (!report) {
        return {
          status: 'blocked',
          summary: `No Poschi report to analyse — ${reason}.`,
          outputs: {},
          shortfall: {
            kind: 'data',
            needed: 'A Poschi report that has passed the inbound gate, attached to this task.',
            had: reason ?? 'nothing',
            // Nothing re-runs ingestion between attempts, so retrying this
            // reads the same absent report and blocks identically.
            selfClearing: false,
          },
          nextRecommendedAction: 'Ingest a Poschi report first.',
        }
      }

      // Read the same way the delivery config is read: a local file the daemon
      // owns, not a tool call. The agent still reaches nothing outside this
      // machine, and `toolIds` stays empty.
      const businessContext = loadPoschiContext()
      // The version comes off the task when one was set, which is how a
      // regeneration produces v2 of a report rather than a second v1 of it.
      // A first analysis sets nothing and `buildReportDraft` defaults to 1.
      const version = Number((context.task.inputs as any)?.reportVersion)
      const draft = buildReportDraft({
        report,
        agentId: POSCHI_INTELLIGENCE_DEFINITION.id,
        context: businessContext,
        ...(Number.isFinite(version) && version >= 1 ? { version } : {}),
      })
      const evidence = report.metrics.map((m) =>
        evidenceFrom(report, m, POSCHI_INTELLIGENCE_DEFINITION.id, context.task.id))

      const thin = report.metrics.filter((m) => m.validity === 'insufficient' || m.validity === 'limited')

      return {
        status: 'completed',
        // "Not reviewed yet" was true at the instant this ran and never got
        // updated, so the agent's own drawer showed it against every completed
        // run forever — a working pipeline reading as a stuck one. It states
        // the handoff instead, which stays true.
        summary: `Drafted a Poschi report from ${report.metrics.length} metric(s) over `
          + `${report.period.from} to ${report.period.to}. Handing to the Critic for review.`,
        outputs: {
          // Named so the Critic step downstream can find them without guessing.
          poschiReportDraft: draft,
          poschiReportId: report.reportId,
          domainScope: POSCHI_SCOPE,
        },
        evidenceCandidates: evidence,
        assumptions: [
          // Stated either way. A reader has to be able to tell a report built
          // with business context from one built without it, and a thin section
          // with no explanation reads as "nothing to suggest".
          businessContext.state === 'loaded'
            ? `Business context was read from ${POSCHI_CONTEXT_PATH}; its levers and changes are taken at `
              + 'face value and nothing here verifies them.'
            : `No business context was usable (${businessContext.state}), so only diagnostic actions could `
              + 'be derived — nothing here knows what Poschi could change.',
          'The sender\'s own validity ratings are taken at face value; nothing here verifies them.',
          'Figures are read from a recognised field name, or from the correspondence between a baseline key '
            + 'and the figure it names — previous_period_no_show_rate identifies no_show_rate. Where two '
            + 'readings are equally good, or none is, the figure is reported as not stated rather than '
            + 'guessed at.',
        ],
        risks: [
          'Every metric comes from one system and one instrumentation, so agreement between them is weaker '
            + 'corroboration than it appears.',
          ...(thin.length
            ? [`${thin.length} metric(s) were marked insufficient or limited by the sender and should not carry `
              + 'a conclusion on their own.']
            : []),
        ],
        // Capped low on purpose: this is a first pass over one extract, and the
        // Critic has not seen it. See CONFIDENCE_FOR in analysis.ts.
        confidence: Math.min(0.5, Math.max(0, ...draft.observations.map((o) => o.confidence))),
        // Deliberately absent: no memoryCandidates, no graphProposals, no
        // createdTasks. Poschi findings stay in the Poschi namespace, and the
        // tests below assert that this stays true.
        nextRecommendedAction: 'Run the Critic over the draft before anyone reads it as a finding.',
      }
    },
  }
}
