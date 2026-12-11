// daemon/src/pointzero/sprints/fields.ts
//
// Every field a sprint carries, in one table.
//
// ── Why one table ────────────────────────────────────────────────────────────
// A sprint field used to need three edits that nothing checked: the route's
// allowlist, a database column, and the service's row mapping. Miss one and
// the field round-tripped to nothing with no error (PRD FR-15; the Launch Kit
// was lost that way for months). Here the allowlist, the schema and both
// directions of the mapping are generated from FIELDS, so adding a field is
// one line, and fields.test.ts fails if the table and the database disagree.
//
// kind:
//   text   string or null
//   int    integer or null
//   real   number or null
//   bool   stored 0/1, read as boolean
//   json   JSON; `empty` is what a missing value reads and writes as
//   now    timestamp; created_at keeps the first value, updated_at is set on
//          every write

export type FieldKind = 'text' | 'int' | 'real' | 'bool' | 'json' | 'now'

export interface FieldSpec {
  key: string            // property on the client item
  column: string         // column in the sprints table
  kind: FieldKind
  required?: boolean     // NOT NULL, and the PUT route refuses an item without it
  empty?: unknown        // json only: value for a missing/null field ([], {}, or null)
  sqlDefault?: string    // column DEFAULT, for NOT NULL columns
}

// 3: PointZero's first release. 4: web research fields (researchRuns,
// researchRaw, researchSettings). 5: disposition, kept apart from the run
// status (FR-20, FR-21). 6: pillarCoverage (FR-12), verdictHistory (FR-10),
// contextWarnings (FR-18). 7: copilotHistory (PRD §9.5). 8: copilotSessions,
// copilotAssumptions, projectContext (Do it for me). 9: reviewItems,
// reviewSignoff (the review queue). 10: provenance (who wrote each field).
// 11: projectMode, clientProfile, knownUnknown, anonymize (Client Discovery D1).
// 12: hypotheses, hypothesisRuns (the hypothesis register, D2).
// 13: businessModel, operationsMap, stakeholders, intents, discoveryRuns (D3).
// 14: valueProposition, personas, journeys, uxFindings, researchPlan, uxSource (D4).
// 15: projectType, intakeAnswers, desiredOutputs (One Start, P2).
// 16: pathPlan (One Start, P3).
// 17: outputStatus (One Start, P4).
// 18: clientResearch (Research the client).
// 19: proposal (the client proposal deck, its versions and its approval).
// 20: questionsToAsk, questionRuns (Questions to ask, validation plan).
// Upgrades are in db.ts.
export const SCHEMA_VERSION = 20

export const FIELDS: readonly FieldSpec[] = [
  { key: 'id',                  column: 'id',                    kind: 'text', required: true },
  { key: 'title',               column: 'title',                 kind: 'text', required: true },
  { key: 'problemStatement',    column: 'problem_statement',     kind: 'text', required: true },
  { key: 'status',              column: 'status',                kind: 'text', sqlDefault: "'draft'" },
  { key: 'wedge',               column: 'wedge',                 kind: 'text' },
  { key: 'ideaScore',           column: 'idea_score',            kind: 'int' },
  { key: 'shortSummary',        column: 'short_summary',         kind: 'text' },
  { key: 'conceptTitle',        column: 'concept_title',         kind: 'text' },
  { key: 'markdownOutput',      column: 'markdown_output',       kind: 'text' },
  { key: 'assumptions',         column: 'assumptions_json',      kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'evidenceSummary',     column: 'evidence_summary_json', kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'toolsUsed',           column: 'tools_used_json',       kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'runLogs',             column: 'run_logs_json',         kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'error',               column: 'error_message',         kind: 'text' },
  { key: 'createdAt',           column: 'created_at',            kind: 'now' },
  { key: 'updatedAt',           column: 'updated_at',            kind: 'now' },
  { key: 'stage1',              column: 'stage1_json',           kind: 'json', empty: null },
  { key: 'stage2',              column: 'stage2_json',           kind: 'json', empty: null },
  { key: 'stage3',              column: 'stage3_json',           kind: 'json', empty: null },
  { key: 'stage4',              column: 'stage4_json',           kind: 'json', empty: null },
  { key: 'stage5',              column: 'stage5_json',           kind: 'json', empty: null },
  { key: 'stage6',              column: 'stage6_json',           kind: 'json', empty: null },
  { key: 'stageErrors',         column: 'stage_errors_json',     kind: 'json', empty: {}, sqlDefault: "'{}'" },
  { key: 'stageRaw',            column: 'stage_raw_json',        kind: 'json', empty: {}, sqlDefault: "'{}'" },
  { key: 'compositeScore',      column: 'composite_score',       kind: 'real' },
  { key: 'schemaVersion',       column: 'schema_version',        kind: 'int' },
  { key: 'deepResearchEnabled', column: 'deep_research_enabled', kind: 'bool', sqlDefault: '0' },
  { key: 'source',              column: 'source',                kind: 'text' },
  { key: 'aiConcept',           column: 'ai_concept',            kind: 'text' },
  // Whose the name is, and a concept name you chose not to use (usability test, 2026-12-03).
  { key: 'titleSource',         column: 'title_source',          kind: 'text' },
  { key: 'nameSuggestionDismissed', column: 'name_suggestion_dismissed', kind: 'text' },
  { key: 'userTestingNotes',    column: 'user_testing_notes',    kind: 'text' },
  { key: 'prdNotes',            column: 'prd_notes',             kind: 'text' },
  { key: 'techSpecNotes',       column: 'tech_spec_notes',       kind: 'text' },
  { key: 'followUpQuestions',   column: 'followup_questions',    kind: 'text' },
  // What people said in live interviews, one answer per follow-up question (schema 14).
  { key: 'interviewAnswers',    column: 'interview_answers_json', kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'problemDiscovery',    column: 'problem_discovery',     kind: 'text' },
  { key: 'verdict',             column: 'verdict',               kind: 'text' },
  { key: 'verdictRationale',    column: 'verdict_rationale',     kind: 'text' },
  { key: 'buildKit',            column: 'build_kit_json',        kind: 'json', empty: null },
  { key: 'competitiveResearch', column: 'competitive_research',  kind: 'text' },
  { key: 'intentDiscovery',     column: 'intent_discovery',      kind: 'text' },
  // ── Web research (schema 4) ──
  // Runs: queries, time ranges, engines, failures, progress, timestamps.
  { key: 'researchRuns',        column: 'research_runs_json',    kind: 'json', empty: [], sqlDefault: "'[]'" },
  // Raw SearXNG responses and raw model output per run, for debugging (RS-19).
  { key: 'researchRaw',         column: 'research_raw_json',     kind: 'json', empty: {}, sqlDefault: "'{}'" },
  // Per sprint: { enabled, timeRange, freshMonths?, agingMonths? }. Off by default.
  { key: 'researchSettings',    column: 'research_settings_json', kind: 'json', empty: null },
  // ── Schema 5 ──
  // What the person decided after the verdict: { value: 'validated' | 'parked'
  // | 'dropped', reason, decidedAt }, or null. The run status stays as it was.
  { key: 'disposition',         column: 'disposition_json',      kind: 'json', empty: null },
  // ── Schema 6 ──
  // { scored, total, unmapped: string[] }: which of the five pillars the
  // scorecard scored, computed by code (FR-11, FR-12). Shown beside the score.
  { key: 'pillarCoverage',      column: 'pillar_coverage_json',  kind: 'json', empty: null },
  // [{ at, from, to, note, cause }]: every change of verdict, with why (FR-10).
  { key: 'verdictHistory',      column: 'verdict_history_json',  kind: 'json', empty: [], sqlDefault: "'[]'" },
  // { stage1: { estimatedTokens, numCtx }, … }: prompts that came close to the
  // model's context limit on the last run (FR-18).
  { key: 'contextWarnings',     column: 'context_warnings_json', kind: 'json', empty: {}, sqlDefault: "'{}'" },
  // ── Schema 7 ──
  // The Copilot conversation for this sprint (PRD §9.5): the last 50
  // messages, with the drafts it proposed and what happened to them.
  { key: 'copilotHistory',      column: 'copilot_history_json',  kind: 'json', empty: [], sqlDefault: "'[]'" },
  // ── Schema 8 ──
  // Do it for me sessions on this sprint (Copilot update DF-9, DF-11, DF-12):
  // plan, step statuses, approvals, results; the last 10, saved after every step.
  { key: 'copilotSessions',     column: 'copilot_sessions_json', kind: 'json', empty: [], sqlDefault: "'[]'" },
  // The assumptions ledger (clarify-first CF-4): what Copilot assumed or
  // drafted, and whether the person has reviewed it. Unreviewed entries make
  // the verdict Provisional (UA-4). Not the stage 6 `assumptions` list.
  { key: 'copilotAssumptions',  column: 'copilot_assumptions_json', kind: 'json', empty: [], sqlDefault: "'[]'" },
  // Clarified answers (target user, goal, geography, …) so Copilot does not
  // ask again (CF-9).
  { key: 'projectContext',      column: 'project_context_json',  kind: 'json', empty: null },
  // ── Schema 9 ──
  // The review queue (unattended update §2.5): decisions waiting, provisional
  // choices, generated content to verify, errors and flagged details, each
  // with its state and history. Pending items make the verdict Provisional.
  { key: 'reviewItems',         column: 'review_items_json',     kind: 'json', empty: [], sqlDefault: "'[]'" },
  // { by, at } once nothing is pending (RV-7).
  { key: 'reviewSignoff',       column: 'review_signoff_json',   kind: 'json', empty: null },
  // ── Schema 10 ──
  // Who wrote each content field: { [field]: { by: 'ai' | 'you' | 'ai-edited',
  // model, via, at, editedAt } } (src/pointzero/core/provenance.js).
  { key: 'provenance',          column: 'provenance_json',       kind: 'json', empty: {}, sqlDefault: "'{}'" },
  // ── Schema 11 (Client Discovery update §6, phase D1) ──
  // Which kind of project: 'idea' (Evaluate an idea) or 'client_discovery'
  // (Understand a client). Every project before schema 11 is an idea.
  { key: 'projectMode',         column: 'project_mode',          kind: 'text', sqlDefault: "'idea'" },
  // The intake: { [field]: value } for the client fields in
  // src/pointzero/core/clientDiscovery.js (client name, industry, the problem…).
  { key: 'clientProfile',       column: 'client_profile_json',   kind: 'json', empty: null },
  // Where each intake fact came from: { [field]: { state, source } }, state
  // 'known-client' | 'known-public' | 'assumed' | 'unknown' | 'unavailable'
  // (Can't find out: left out while the field has no answer). Completeness is
  // computed from it by code, never stored.
  { key: 'knownUnknown',        column: 'known_unknown_json',    kind: 'json', empty: {}, sqlDefault: "'{}'" },
  // { enabled, alias }: whether the client's name is masked in prompts, the
  // UI, reports and file names, and what replaces it.
  { key: 'anonymize',           column: 'anonymize_json',        kind: 'json', empty: null },
  // The hypothesis register (D2): statement, type, basis, evidence status,
  // risk, how to check it, history. Confidence, priority and readiness are
  // computed from it by code, never stored.
  { key: 'hypotheses',          column: 'hypotheses_json',       kind: 'json', empty: [], sqlDefault: "'[]'" },
  // Each "Draft from Frame" run with the model's raw output, kept (newest 5).
  { key: 'hypothesisRuns',      column: 'hypothesis_runs_json',  kind: 'json', empty: [], sqlDefault: "'[]'" },
  // Business Understanding and intents (D3): Canvas cards, operations steps,
  // stakeholders and business/user/UI intents (with links and conflicts), each
  // labelled with where it came from; model drafts stay Pending review.
  { key: 'businessModel',       column: 'business_model_json',   kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'operationsMap',       column: 'operations_map_json',   kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'stakeholders',        column: 'stakeholders_json',     kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'intents',             column: 'intents_json',          kind: 'json', empty: [], sqlDefault: "'[]'" },
  // The Value Proposition Canvas cards (user, 2026-12-02), like the Canvas cards.
  { key: 'valueProposition',    column: 'value_proposition_json', kind: 'json', empty: [], sqlDefault: "'[]'" },
  // The model's raw answers when drafting those sections (newest 8).
  { key: 'discoveryRuns',       column: 'discovery_runs_json',   kind: 'json', empty: [], sqlDefault: "'[]'" },
  // Personas and CX & UX research (D4): hypothesis personas, journey maps
  // with a label on every cell, heuristic review findings and the research
  // questions behind the research plan; and the description of the current UI
  // that the heuristic review reads.
  { key: 'personas',            column: 'personas_json',         kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'journeys',            column: 'journeys_json',         kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'uxFindings',          column: 'ux_findings_json',      kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'researchPlan',        column: 'research_plan_json',    kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'uxSource',            column: 'ux_source_json',        kind: 'json', empty: null },
  // ── Schema 15 (One Start, Curated Path update §6, phase P2) ──
  // What the project looks like: 'idea', 'client' or 'mixed', inferred from
  // the start questions and changeable (src/pointzero/core/questionnaire.js).
  // project_mode still picks the workspace until the path-driven one (P4).
  { key: 'projectType',         column: 'project_type',          kind: 'text', empty: null },
  // The start questions: { [question]: { value, label, question, by:
  // 'you' | 'copilot' | 'start' | 'skipped', at } }.
  { key: 'intakeAnswers',       column: 'intake_answers_json',   kind: 'json', empty: {}, sqlDefault: "'{}'" },
  // The outputs chosen at the start: [{ key, name, depth?, skip? }]
  // (src/pointzero/core/outputs.js keys).
  { key: 'desiredOutputs',      column: 'desired_outputs_json',  kind: 'json', empty: [], sqlDefault: "'[]'" },
  // ── Schema 16 (P3) ── The path you approved (pathBuilder.js pathPlanOf):
  // { version, steps: [{ key, name, depth, skip, minutes, runs, autoAdded,
  // reason, why, ready }], order, settings, totals, stages, verdict,
  // approvedAt, approvedBy, history }. Computed by code, never the model.
  { key: 'pathPlan',            column: 'path_plan_json',        kind: 'json', empty: null },
  // ── Schema 17 (P4) ── What each output was made from, for stale outputs
  // (src/pointzero/core/outputState.js): { [outputKey]: { hash, inputs:
  // { [inputKey]: hash | null }, at, keptAt? } }. Fingerprints, computed by code.
  { key: 'outputStatus',        column: 'output_status_json',    kind: 'json', empty: {}, sqlDefault: "'{}'" },
  // ── Schema 18 ── Research the client (src/pointzero/core/clientResearch.js):
  // { ranAt, queries, results, suggestions, problem } from the last search.
  { key: 'clientResearch',      column: 'client_research_json',  kind: 'json', empty: null },
  // ── Schema 19 ── The client proposal (src/pointzero/core/proposal.js): the
  // draft deck, its last versions, and who approved which version when.
  { key: 'proposal',            column: 'proposal_json',         kind: 'json', empty: null },
  // ── Schema 20 ── Questions to ask (src/pointzero/core/questions.js): the
  // questions for the client meeting with their answers, and Agent .0's last
  // drafting runs (raw answer and what was refused).
  { key: 'questionsToAsk',      column: 'questions_to_ask_json', kind: 'json', empty: [], sqlDefault: "'[]'" },
  { key: 'questionRuns',        column: 'question_runs_json',    kind: 'json', empty: [], sqlDefault: "'[]'" },
]

export const FIELD_KEYS: ReadonlySet<string> = new Set(FIELDS.map((f) => f.key))

export const VALID_STATUS: ReadonlySet<string> = new Set([
  'proposed',                                                  // scouted, waiting for approval
  'draft', 'running', 'complete', 'failed', 'partial',         // runtime
  'legacy',                                                    // imported v1 item
  'validated', 'parked', 'dropped',                            // post-verdict dispositions
])

const SQL_TYPE: Record<FieldKind, string> = { text: 'TEXT', int: 'INTEGER', real: 'REAL', bool: 'INTEGER', json: 'TEXT', now: 'TEXT' }

/** The column definition for a field, as used in CREATE TABLE / ADD COLUMN. */
export function columnSql(f: FieldSpec): string {
  const pk = f.key === 'id' ? ' PRIMARY KEY' : ''
  const notNull = f.required || f.kind === 'now' || f.sqlDefault != null ? ' NOT NULL' : ''
  const def = f.sqlDefault != null ? ` DEFAULT ${f.sqlDefault}` : ''
  return `${f.column} ${SQL_TYPE[f.kind]}${pk}${notNull}${def}`
}

/** Client item → column values, in FIELDS order. */
export function toRow(item: Record<string, any>, now: string): unknown[] {
  return FIELDS.map((f) => {
    const v = item[f.key]
    switch (f.kind) {
      case 'json': return v == null ? (f.empty == null ? null : JSON.stringify(f.empty)) : JSON.stringify(v)
      case 'bool': return v ? 1 : 0
      case 'now':  return f.key === 'createdAt' ? (v ?? now) : now
      case 'int':  return f.key === 'schemaVersion' ? (v ?? SCHEMA_VERSION) : (v ?? null)
      // A missing value for a NOT NULL text column (status) takes its default
      // instead of failing the write.
      default:     return v ?? (f.sqlDefault ? f.sqlDefault.replace(/^'|'$/g, '') : null)
    }
  })
}

/** Database row → client item. */
export function fromRow(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {}
  for (const f of FIELDS) {
    const v = row[f.column]
    switch (f.kind) {
      case 'json': {
        if (v == null) { out[f.key] = f.empty ?? null; break }
        try { out[f.key] = JSON.parse(v) } catch { out[f.key] = f.empty ?? null }
        break
      }
      case 'bool': out[f.key] = !!v; break
      case 'int':  out[f.key] = v ?? (f.key === 'schemaVersion' ? SCHEMA_VERSION : null); break
      default:     out[f.key] = v ?? null
    }
  }
  return out
}
