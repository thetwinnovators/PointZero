// daemon/src/pointzero/report/coverage.ts
//
// The report's coverage matrix (UX review G3, §6.2): for every field a project
// stores (sprints/fields.ts), where it appears in the idea report and in the
// client report, or why it is left out. coverage.test.ts fails when a stored
// field is missing here, so a new field cannot silently stay out of the PDF.
//
// A section name is the heading the field prints under. `null` means the field
// does not apply to that kind of project (a client project has no six-stage
// run; an idea project has no client brief).

import { FIELDS } from '../sprints/fields.js'

export interface Coverage {
  idea: string | null
  client: string | null
  /** Set when the field is in neither report on purpose. */
  excluded?: string
}

const both = (s: string): Coverage => ({ idea: s, client: s })
const idea = (s: string): Coverage => ({ idea: s, client: null })
const client = (s: string): Coverage => ({ idea: null, client: s })
const out = (why: string): Coverage => ({ idea: null, client: null, excluded: why })

export const COVERAGE: Record<string, Coverage> = {
  // Cover
  id: both('Cover'),
  title: both('Cover'),
  conceptTitle: idea('Cover'),
  titleSource: out('Whose the name is; the cover prints the name itself.'),
  nameSuggestionDismissed: out('A concept name you chose not to use; the cover prints the concept name.'),
  shortSummary: idea('Cover'),
  status: both('Run details'),
  createdAt: both('Cover'),
  updatedAt: both('Run details'),
  projectMode: both('Cover'),
  projectType: both('Run details'),
  intakeAnswers: both('Run details: answers at the start'),
  desiredOutputs: both('Run details: outputs chosen at the start'),
  pathPlan: both('Run details: your path'),
  provenance: both('Cover (model) and the (AI) labels'),
  // Brief and framing
  problemStatement: { idea: 'The problem', client: 'Client brief and known facts' },
  problemDiscovery: idea('The discovery interview'),
  wedge: idea('Recommendation'),
  ideaScore: idea('Cover'),
  stage1: idea('The problem'),
  stage2: idea('What people hit'),
  stage3: idea('The solution'),
  stage4: idea('How it scored'),
  stage5: idea('How it scored; Evidence and sources'),
  stage6: idea('Before you build; Execution'),
  assumptions: idea('Before you build'),
  compositeScore: idea('Cover; How it scored'),
  pillarCoverage: idea('Cover'),
  verdict: idea('Cover; Recommendation'),
  verdictRationale: idea('Recommendation'),
  verdictHistory: idea('Decision and verdict history'),
  disposition: idea('Decision and verdict history'),
  evidenceSummary: idea('Evidence and sources'),
  // Documents
  intentDiscovery: idea('Curated information and data'),
  competitiveResearch: idea('Curated information and data'),
  aiConcept: idea('Curated information and data'),
  userTestingNotes: idea('Curated information and data'),
  prdNotes: idea('Curated information and data'),
  techSpecNotes: idea('Curated information and data'),
  followUpQuestions: idea('Interview guide and answers'),
  interviewAnswers: idea('Interview guide and answers'),
  buildKit: idea('Launch kit'),
  // Ledger and review
  copilotAssumptions: both('Assumptions and context'),
  projectContext: both('Assumptions and context'),
  // The review queue is working state: in the Markdown export and Review, not the PDF (user, 2026-12-09).
  reviewItems: out('The review queue is working state; the Markdown export keeps it, and the cover counts what waits.'),
  reviewSignoff: out('The review sign-off is working state; the Markdown export keeps it.'),
  // Run
  runLogs: both('Run details'),
  stageErrors: both('Run details'),
  error: both('Run details'),
  contextWarnings: both('Run details'),
  researchRuns: both('Run details; Cover (model)'),
  researchSettings: both('Run details; Evidence and sources (freshness)'),
  toolsUsed: both('Run details'),
  deepResearchEnabled: both('Run details'),
  source: both('Run details'),
  // Client discovery
  clientProfile: client('Client brief and known facts'),
  knownUnknown: client('Client brief and known facts'),
  anonymize: client('Cover (and every line, masked)'),
  businessModel: client('The business'),
  operationsMap: client('The business'),
  stakeholders: client('The business'),
  intents: client('Intents and value'),
  valueProposition: client('Intents and value'),
  personas: client('Personas'),
  journeys: client('CX & UX research'),
  uxFindings: client('CX & UX research'),
  uxSource: client('CX & UX research'),
  researchPlan: client('Research plan'),
  hypotheses: client('Hypothesis register and readiness'),
  questionsToAsk: client('Compiled questions, and the open ones under Risks and open questions'),
  // Left out on purpose
  markdownOutput: out('A Markdown copy of the stage output, which the report already prints section by section.'),
  stageRaw: out("The model's raw replies, kept for debugging; the parsed stage output is printed instead."),
  researchRaw: out('Raw search-engine responses, kept for debugging; the evidence they produced is printed.'),
  hypothesisRuns: out("The model's raw drafts of hypotheses; the register prints what came of them."),
  questionRuns: out("Agent .0's raw question drafts and what PointZero's checks refused; the questions print what came of them."),
  discoveryRuns: out("The model's raw drafts of discovery entries; the sections print what came of them."),
  copilotHistory: out('The Copilot conversation: private working notes, off by default (review §6.2).'),
  copilotSessions: out('Do it for me session logs: what Copilot did is in the ledger and the review queue.'),
  schemaVersion: out('A storage version number with no meaning for the reader.'),
  outputStatus: out('Fingerprints of what each output was made from, used to mark outputs stale; the outputs themselves are printed.'),
  clientResearch: out('Search results and suggested facts about the client; the facts you used are printed in the intake with their sources.'),
  proposal: out('The client proposal is its own deck with its own approved PDF; the report does not repeat it.'),
}

/** Stored fields the matrix does not account for (should be none). */
export const unmapped = (): string[] => FIELDS.map((f) => f.key).filter((k) => !COVERAGE[k])
