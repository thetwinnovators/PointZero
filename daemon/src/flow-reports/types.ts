import type { Comprehension } from './comprehend/understand.js'
import type { TailoredText } from './comprehend/rewrite.js'
// daemon/src/flow-reports/types.ts
//
// The normalized shape every Flow Reports section is reduced to.
//
// ── Why a new model rather than the analysers' own ───────────────────────────
//
// The existing Poschi analysers each grew their own finding shape, and they
// disagree in two places that matter: severity has no `critical` band, and
// confidence is spelled `verified | indicated | hypothesis` rather than
// `high | medium | low`. Both spellings are defensible; what is not defensible
// is a report that renders two of them side by side and asks the reader to hold
// the mapping in their head.
//
// So this is the model the report is written against, and a normalizer maps
// each analyser's output into it. The analysers are left alone — they are under
// test and in use by the Poschi pages.
//
// ── Absence is a value here, not a gap ───────────────────────────────────────
//
// `score` is `number | null` and `null` means "not enough evidence to score".
// It is not zero. A section that could not be assessed and a section that was
// assessed and scored nothing are different facts, and every type in this file
// keeps them apart.

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'
export type Confidence = 'high' | 'medium' | 'low'
export type FindingStatus = 'open' | 'accepted_risk' | 'resolved' | 'not_applicable'

/** The ten sections a run covers. Ordered as the report presents them. */
export const REPORT_CATEGORIES = [
  'error_log',
  'product_intel',
  'engineering_quality',
  'monetization',
  'seo',
  'marketplace_health',
  'role_journeys',
  'competitive_gaps',
  'compliance',
  'security_qa',
] as const

export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

export const CATEGORY_LABEL: Record<ReportCategory, string> = {
  error_log: 'Error log & reports',
  product_intel: 'Product intel',
  engineering_quality: 'Engineering quality',
  monetization: 'Monetization',
  seo: 'SEO & link previews',
  marketplace_health: 'Marketplace health',
  role_journeys: 'Role journeys',
  competitive_gaps: 'Competitive gaps',
  compliance: 'Compliance',
  security_qa: 'Security QA',
}

export type EvidenceKind =
  | 'file' | 'config' | 'dependency' | 'metadata'
  | 'static_analysis' | 'user_input' | 'external_research'

export interface Evidence {
  kind: EvidenceKind
  /** Repository-relative only. An absolute path in a report is both a privacy
   *  leak and useless to anybody reading it on another machine. */
  path?: string
  lineStart?: number
  lineEnd?: number
  /** Already redacted by the time it reaches here. */
  excerpt?: string
  description: string
}

export interface ClaudeCodePrompt {
  title: string
  prompt: string
  intendedOutcome: string
  affectedPaths?: string[]
}

export interface Finding {
  id: string
  category: ReportCategory
  title: string
  summary: string
  severity: Severity
  confidence: Confidence
  status: FindingStatus
  impact: string
  recommendation: string
  rationale: string
  evidence: Evidence[]
  claudeCodePrompts: ClaudeCodePrompt[]
  limitations?: string[]
  /** True when the finding rests on something static analysis cannot settle,
   *  so the report can label it rather than letting a reader assume it was
   *  confirmed. */
  requiresManualValidation?: boolean
  /**
   * The same finding, written for this product by the local model.
   *
   * Prose only. It cannot change the severity, the evidence or the claim —
   * the analyser's own statement is still carried in `summary` and is printed
   * beside the rewrite, so a reader can see what was measured next to what
   * was said about it. Absent when the setting is off, when no model was
   * reachable, or when what came back did not validate.
   */
  tailored?: TailoredText
}

export type SectionStatus =
  | 'pending' | 'preparing' | 'in_progress' | 'completed'
  | 'completed_with_warnings' | 'skipped' | 'not_applicable' | 'failed'

export interface ReportSectionResult {
  category: ReportCategory
  status: SectionStatus
  /** null means the evidence did not support a score. Never coerce to 0. */
  score: number | null
  summary: string
  findings: Finding[]
  limitations: string[]
  /** Set when status is `skipped`, `not_applicable` or `failed`. The report
   *  prints it rather than leaving a blank section that reads as "all clear". */
  reason?: string
  startedAt?: string
  completedAt?: string
}

export type RunStatus =
  | 'queued' | 'preparing' | 'scanning' | 'analyzing' | 'generating'
  | 'completed' | 'completed_with_warnings' | 'failed' | 'cancelled'

export interface AnalysisWarning {
  stage: string
  message: string
  category?: ReportCategory
}

export interface AnalysisError {
  stage: string
  message: string
  category?: ReportCategory
}

export interface ReportSummary {
  /** null when too few sections produced a score to mean anything. */
  overallScore: number | null
  /** Why the score is what it is, in words. A number without this is an
   *  opaque judgement, which is the thing this feature is not. */
  scoreExplanation: string
  narrative: string
  priorities: string[]
  quickWins: string[]
  longerTerm: string[]
  /** What the run could not establish. Always present, even when empty. */
  couldNotVerify: string[]
  severityCounts: Record<Severity, number>
  filesScanned: number
  filesSkipped: number
}

export interface AnalysisSettings {
  depth: 'quick' | 'standard' | 'deep'
  includeTests: boolean
  includeDocs: boolean
  includeDependencyManifests: boolean
  excludeGenerated: boolean
  customIgnore: string[]
  /** Off by default. When on, the UI must disclose what leaves the machine. */
  networkResearch: boolean
  /**
   * Rewrite each finding for THIS product using the local model.
   *
   * On by default: without it the findings are a fixed catalogue, so the same
   * sentences appear whatever repository was analysed, and the report cannot
   * say anything about your product that somebody did not anticipate.
   *
   * The cost is time — roughly one model call per section, which takes a run
   * from about twenty seconds to about two minutes. Turn it off for a quick
   * re-run when only the measurements have changed.
   */
  tailoredWriting: boolean
}

export const DEFAULT_SETTINGS: AnalysisSettings = {
  depth: 'standard',
  includeTests: true,
  includeDocs: true,
  includeDependencyManifests: true,
  excludeGenerated: true,
  customIgnore: [],
  networkResearch: false,
  tailoredWriting: true,
}

export interface ReportArtifact {
  format: 'markdown' | 'pdf'
  filename: string
  /** Relative to the Flow Reports artifact directory, never an absolute path,
   *  so the value is meaningless to anything outside the daemon. */
  storageReference: string
  bytes: number
  sha256: string
  createdAt: string
}

export interface FlowReportProject {
  id: string
  name: string
  repositoryDisplayName: string
  /** Local only. Never serialised into a report, and not returned by the list
   *  API unless a caller explicitly asks for diagnostics. */
  repositoryPath: string
  settings: AnalysisSettings
  latestRunId: string | null
  createdAt: string
  updatedAt: string
}

export interface FlowReportRun {
  id: string
  projectId: string
  status: RunStatus
  /** 0..1. Derived from completed work, never from a timer. */
  progress: number
  currentStage: string | null
  startedAt: string | null
  completedAt: string | null
  durationMs: number | null
  analysisVersion: string
  summary: ReportSummary | null
  /** What the product IS, read from the repository before anything was
   *  measured. Null when no local model was reachable — the measurements are
   *  unaffected and the report says which part is missing. */
  comprehension: Comprehension | null
  sections: ReportSectionResult[]
  warnings: AnalysisWarning[]
  errors: AnalysisError[]
  artifacts: ReportArtifact[]
  createdAt: string
  updatedAt: string
}

export interface RunEvent {
  id: number
  runId: string
  level: 'info' | 'warn' | 'error'
  stage: string | null
  message: string
  createdAt: string
}

/** Bumped when a change would make two runs incomparable. Printed on every
 *  report so an old one can be read in the light of what produced it. */
export const ANALYSIS_VERSION = '1.0.0'
