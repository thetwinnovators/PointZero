// src/flow-reports/api.ts
//
// The browser's half of Flow Reports.
//
// ── The repository path never comes back ─────────────────────────────────────
//
// A project is created with a folder path and identified afterwards by its id.
// No response type below has a `repositoryPath` field, because no endpoint
// returns one: the daemon holds it, the analyser reads through it, and nothing
// that reaches a screen or an export knows where on disk the folder is. The
// display name is what a person sees.
//
// ── SSE goes through fetch, not EventSource ──────────────────────────────────
//
// EventSource cannot set an Authorization header — it is not in the spec — and
// the daemon requires one. So the stream is read off a ReadableStream the way
// every other live view in this app does it.

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'
export type Confidence = 'high' | 'medium' | 'low'

export interface Evidence {
  kind: string
  path?: string
  lineStart?: number
  lineEnd?: number
  description: string
}

export interface ClaudeCodePrompt {
  title: string
  prompt: string
  intendedOutcome: string
}

/** The plain reading of a finding, for somebody who will not be fixing it. */
export interface PlainLanguage {
  what: string
  soWhat: string
  ifIgnored: string
}

export interface Finding {
  id: string
  category: string
  title: string
  summary: string
  severity: Severity
  confidence: Confidence
  status: string
  impact: string
  recommendation: string
  rationale: string
  evidence: Evidence[]
  claudeCodePrompts: ClaudeCodePrompt[]
  limitations?: string[]
  requiresManualValidation?: boolean

  // ── Derived by the daemon, not stored ──
  //
  // These are functions of the finding, computed once on the way out by the
  // same code the Markdown renderer uses. Recomputing them here would be a
  // second implementation of "what does this mean", and the screen and the PDF
  // would eventually disagree with nothing to flag it. Optional because an
  // older daemon will not send them.
  /** The decision recorded against this finding, if there is one. Carried
   *  across scans of the same repository. A decision with no response against
   *  it does not close the finding — it is an unfinished resolution, and the
   *  page asks for the account that was never given. */
  resolution?: {
    status: string
    reason: string
    titleWhenResolved: string
    resolvedAt: string
    resolvedBy: string | null
    lastEditedAt: string | null
    lastEditedBy: string | null
    /** True when the finding's wording has moved since the reason was written. */
    titleChanged?: boolean
  }
  /** Every account of what was done about this finding, oldest first. Present
   *  whether or not anything was settled: a finding can be written about and
   *  still be open. */
  responses?: FindingResponse[]
  plain?: PlainLanguage
  /** The same finding written for this product by the local model. Prose
   *  only — it cannot change the severity, the evidence or the claim, and
   *  the measured statement is still carried in `title` and `summary`.
   *  Absent when the setting is off or the model was unreachable. */
  tailored?: {
    title: string
    whatItMeans: string
    whyItMatters: string
    whatToDo: string[]
  }
  /** True when `plain` is the section's general reading rather than one written
   *  for this finding, so the UI can say so instead of passing off a template
   *  as bespoke. */
  genericReading?: boolean
  steps?: string[]
}

export interface ReportSection {
  category: string
  status: string
  /** Null is a real answer: "insufficient evidence", never rendered as 0. */
  score: number | null
  summary: string
  findings: Finding[]
  limitations: string[]
  reason?: string | null
  startedAt?: string | null
  completedAt?: string | null
}

export interface ReportSummary {
  overallScore: number | null
  scoreExplanation: string
  narrative: string
  severityCounts: Record<Severity, number>
  priorities: string[]
  quickWins: string[]
  longerTerm: string[]
  couldNotVerify: string[]
  filesScanned: number
  filesSkipped: number
  /** What a person closed by hand, and the figure the scan itself produced.
   *  Kept apart from `overallScore` so a number somebody improved by ticking a
   *  box is never shown as one a scan measured. Absent until something is
   *  marked. */
  resolved?: { count: number; scoreAsMeasured: number | null }
}

export type FindingStatus =
  'open' | 'noted' | 'accepted_risk' | 'resolved' | 'not_applicable'

export interface ReportArtifact {
  /**
   * `markdown` and `pdf` are the whole report. `markdown:seo` and the like are
   * one domain on its own — written on every run, because assembling the text
   * is free. A `pdf:<domain>` appears here only after somebody has asked for
   * it, since rendering one is not.
   */
  format: 'markdown' | 'pdf' | `markdown:${string}` | `pdf:${string}`
  filename: string
  storageReference: string
  bytes: number
  sha256: string
  createdAt: string
}

export interface FlowReportRun {
  id: string
  projectId: string
  status: string
  progress: number
  currentStage: string | null
  startedAt: string | null
  completedAt: string | null
  durationMs: number | null
  analysisVersion: string
  summary: ReportSummary | null
  sections: ReportSection[]
  warnings: Array<{ stage: string; message: string; category?: string }>
  errors: Array<{ stage: string; message: string; category?: string }>
  artifacts: ReportArtifact[]
  createdAt: string
  updatedAt: string
}

export interface AnalysisSettings {
  depth: 'quick' | 'standard' | 'deep'
  includeTests: boolean
  includeDocs: boolean
  includeDependencyManifests: boolean
  excludeGenerated: boolean
  customIgnore: string[]
  networkResearch: boolean
  tailoredWriting: boolean
}

export interface FlowReportProject {
  id: string
  name: string
  repositoryDisplayName: string
  /**
   * Where the folder actually is.
   *
   * Only present on `getProject`, never on the list: the index shows every
   * project at once, and a path there would put a whole directory layout into
   * any screenshot of that page. On a single project's page it is the only way
   * to confirm the folder being read is the one that was meant — two folders
   * called `app` have the same display name.
   *
   * It stays out of every export. Reports carry repository-relative paths so
   * they are safe to send to somebody and mean something on another machine.
   */
  repositoryPath?: string
  settings: AnalysisSettings
  latestRunId: string | null
  createdAt: string
  updatedAt: string
}

export interface BrowseEntry {
  name: string
  path: string
  looksLikeRepository: boolean
}

export interface ProgressEvent {
  runId: string
  projectId: string
  status?: string
  progress?: number
  currentStage?: string
  section?: { category: string; status: string }
}

export interface RunLogEvent {
  id: number
  runId: string
  level: 'info' | 'warn' | 'error'
  stage: string | null
  message: string
  createdAt: string
}

// ── Transport ────────────────────────────────────────────────────────────────

let cached: { port: number; token: string } | null = null

async function info(): Promise<{ port: number; token: string } | null> {
  if (cached) return cached
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) return null
    cached = await r.json()
    return cached
  } catch {
    return null
  }
}

/** A daemon error carries the daemon's own sentence. Those sentences are
 *  written to be read by a person — replacing them with "Request failed" is
 *  throwing away the only useful part of the response. */
export class DaemonError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'DaemonError'
    this.status = status
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const i = await info()
  if (!i) {
    throw new DaemonError(0,
      'The FlowAgent daemon is not reachable. Flow Reports runs inside it, so nothing here '
      + 'can work until it is running.')
  }
  const r = await fetch(`/api/daemon-proxy${path}`, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string> | undefined ?? {}),
      Authorization: `Bearer ${i.token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (!r.ok) {
    let message = `The daemon returned ${r.status}.`
    try {
      const body = await r.json()
      if (typeof body?.error === 'string') message = body.error
    } catch { /* not JSON; keep the status */ }
    throw new DaemonError(r.status, message)
  }
  return r
}

const json = async <T>(path: string, init?: RequestInit): Promise<T> =>
  (await call(path, init)).json() as Promise<T>

// ── Choosing a folder ────────────────────────────────────────────────────────

export const listRoots = () =>
  json<{ roots: Array<{ name: string; path: string }> }>('/flow-reports/roots')

export const browse = (path?: string) =>
  json<{ path: string; parent: string | null; entries: BrowseEntry[] }>(
    `/flow-reports/browse${path ? `?path=${encodeURIComponent(path)}` : ''}`)

// ── Projects ─────────────────────────────────────────────────────────────────

export const listProjects = async (): Promise<FlowReportProject[]> =>
  (await json<{ projects: FlowReportProject[] }>('/flow-reports/projects')).projects

/** One project, including `repositoryPath`. The list deliberately omits it. */
export const getProject = async (id: string): Promise<FlowReportProject> =>
  (await json<{ project: FlowReportProject }>(`/flow-reports/projects/${id}`)).project

export const createProject = async (input: {
  name?: string
  repositoryPath: string
  settings?: Partial<AnalysisSettings>
}): Promise<FlowReportProject> =>
  (await json<{ project: FlowReportProject }>('/flow-reports/projects', {
    method: 'POST', body: JSON.stringify(input),
  })).project

export const updateProject = (id: string, patch: {
  name?: string
  settings?: AnalysisSettings
}) => json<{ ok: true }>(`/flow-reports/projects/${id}`, {
  method: 'PATCH', body: JSON.stringify(patch),
})

export const deleteProject = (id: string) =>
  json<{ ok: true }>(`/flow-reports/projects/${id}`, { method: 'DELETE' })

// ── Runs ─────────────────────────────────────────────────────────────────────

export const listRuns = async (projectId: string): Promise<FlowReportRun[]> =>
  (await json<{ runs: FlowReportRun[] }>(`/flow-reports/projects/${projectId}/runs`)).runs

export const startRun = async (
  projectId: string, settings?: AnalysisSettings,
): Promise<FlowReportRun> =>
  (await json<{ run: FlowReportRun }>(`/flow-reports/projects/${projectId}/runs`, {
    method: 'POST', body: JSON.stringify(settings ? { settings } : {}),
  })).run

export const getRun = (runId: string) =>
  json<{ run: FlowReportRun; running: boolean }>(`/flow-reports/runs/${runId}`)

export const cancelRun = (runId: string) =>
  json<{ ok: true }>(`/flow-reports/runs/${runId}/cancel`, { method: 'POST' })

/** Remove a run. The daemon refuses one that is still going — that is a broken
 *  write, not a preference — and allows any that has finished. */
export const deleteRun = (runId: string) =>
  json<{ ok: true }>(`/flow-reports/runs/${runId}`, { method: 'DELETE' })

/** A run that has stopped, however it ended, and so can be removed. */
export const isDeletableRun = (r: FlowReportRun): boolean => TERMINAL.has(r.status)

/** A run that finished and produced nothing: no report to lose, and the dash
 *  the history list shows in place of a score. Removing one of these costs
 *  nothing, which is why it is asked about differently. */
export const isEmptyRun = (r: FlowReportRun): boolean =>
  TERMINAL.has(r.status) && !r.summary

/**
 * Mark a finding resolved, or put it back.
 *
 * Returns the whole run rather than the new score, because a decision moves the
 * section's number, the overall number and the counts at the top, and a caller
 * patching three of those by hand would eventually patch two. The daemon
 * recomputes and this replaces what is on screen with the result.
 *
 * `key` is the finding's title, lower-cased and trimmed — the same identity the
 * report de-duplicates on. Scoped to this run: it says work was done, and only
 * a later scan can confirm that.
 */
export const setFindingStatus = (
  runId: string, category: string, findingId: string, status: FindingStatus, reason?: string,
) =>
  json<{ run: FlowReportRun; running: boolean }>(
    `/flow-reports/runs/${runId}/findings/status`,
    { method: 'POST', body: JSON.stringify({ category, findingId, status, reason }) },
  )

// ── Responses ────────────────────────────────────────────────────────────────
//
// A finding holds many accounts of what was done about it. Each one is its own
// record so it can be read, revised and removed on its own, and each survives a
// rescan because it is keyed to the project and the finding rather than the run.

export interface FindingResponse {
  id: string
  body: string
  /** Typed here, or read out of a document. An edit never turns one into the
   *  other, so a reader can always tell where an account came from. */
  source: 'typed' | 'imported'
  sourceName: string | null
  createdAt: string
  createdBy: string | null
  editedAt: string | null
  editedBy: string | null
}

/** Add an account of what was done, and settle the status with it when one is
 *  given. Omitting the status records the account and leaves the finding open,
 *  which is what a note on work in progress is. */
export const addResponse = (
  runId: string, category: string, findingId: string, body: string, status?: FindingStatus,
) =>
  json<{ run: FlowReportRun; running: boolean }>(
    `/flow-reports/runs/${runId}/responses`,
    { method: 'POST', body: JSON.stringify({ category, findingId, body, status }) },
  )

export const editResponse = (responseId: string, runId: string, body: string) =>
  json<{ run: FlowReportRun | null }>(
    `/flow-reports/responses/${responseId}?runId=${encodeURIComponent(runId)}`,
    { method: 'PATCH', body: JSON.stringify({ body }) },
  )

/** Removing the last response on a closed finding reopens it and moves the
 *  score, which is why the recomputed run comes back rather than an
 *  acknowledgement. */
export const deleteResponse = (responseId: string, runId: string) =>
  json<{ run: FlowReportRun | null }>(
    `/flow-reports/responses/${responseId}?runId=${encodeURIComponent(runId)}`,
    { method: 'DELETE' },
  )

// ── Importing a response document ────────────────────────────────────────────

export interface ProposedResponse {
  category: string
  findingId: string
  findingTitle: string
  body: string
  status: FindingStatus
  /** The exact words the status was read from, so the preview shows its work. */
  verdictText: string
  verdictRule: string
  categoryMismatch?: { documentSection: string; actual: string }
}

export interface ImportPreview {
  documentTitle: string | null
  proposals: ProposedResponse[]
  unmatched: string[]
  unanswered: number
}

/** Say what a document would change. Writes nothing. The file is read in the
 *  browser and sent as text, so no path ever reaches the daemon. */
export const previewResponses = async (runId: string, text: string): Promise<ImportPreview> =>
  (await json<{ preview: ImportPreview }>(
    `/flow-reports/runs/${runId}/responses/preview`,
    { method: 'POST', body: JSON.stringify({ text }) },
  )).preview

/** Write the rows that survived the preview, in one transaction. */
export const applyResponses = (
  runId: string, sourceName: string, rows: ProposedResponse[],
) =>
  json<{ run: FlowReportRun; applied: number }>(
    `/flow-reports/runs/${runId}/responses/apply`,
    {
      method: 'POST',
      body: JSON.stringify({
        sourceName,
        rows: rows.map((r) => ({
          category: r.category, findingId: r.findingId, body: r.body, status: r.status,
        })),
      }),
    },
  )

export const runLog = async (runId: string): Promise<RunLogEvent[]> =>
  (await json<{ events: RunLogEvent[] }>(`/flow-reports/runs/${runId}/log`)).events

/**
 * Follow a run's progress.
 *
 * Resolves to a function that closes the stream. The caller gets every event,
 * including the first one describing the run's state at the moment of
 * connecting — so a page opened halfway through a run is not staring at an
 * empty bar.
 */
export async function subscribeRun(
  runId: string,
  onEvent: (e: ProgressEvent) => void,
): Promise<() => void> {
  const i = await info()
  if (!i) return () => {}

  const ctrl = new AbortController()

  void (async () => {
    try {
      const res = await fetch(`/api/daemon-proxy/flow-reports/runs/${runId}/events`, {
        headers: { Authorization: `Bearer ${i.token}`, Accept: 'text/event-stream' },
        signal: ctrl.signal,
      })
      if (!res.ok || !res.body) return

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const chunks = buf.split('\n\n')
        buf = chunks.pop() ?? ''
        for (const chunk of chunks) {
          if (!chunk.startsWith('data: ')) continue
          try { onEvent(JSON.parse(chunk.slice(6))) } catch { /* malformed frame */ }
        }
      }
    } catch { /* aborted, or the daemon went away; the poller covers it */ }
  })()

  return () => ctrl.abort()
}

/**
 * Fetch an artifact and hand it to the browser as a download.
 *
 * The blob URL is revoked on a delay rather than immediately: revoking it in
 * the same tick races the download in some browsers and produces an empty file.
 */
export async function downloadArtifact(
  /** `markdown`, `pdf`, or one domain's — `markdown:seo`, `pdf:security_qa`. */
  runId: string, format: string, filename: string,
): Promise<void> {
  // The colon in a per-domain format is legal in a path segment but encoding it
  // costs nothing and survives a proxy that disagrees.
  const res = await call(`/flow-reports/runs/${runId}/download/${encodeURIComponent(format)}`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

// ── Shared vocabulary ────────────────────────────────────────────────────────

export const CATEGORY_LABEL: Record<string, string> = {
  error_log: 'Error log & reports',
  product_intel: 'Product intel',
  engineering_quality: 'Engineering quality',
  monetization: 'Monetization',
  seo: 'SEO & link previews',
  marketplace_health: 'Marketplace health',
  role_journeys: 'Role journeys',
  accessibility: 'Accessibility',
  competitive_gaps: 'Competitive gaps',
  compliance: 'Compliance',
  security_qa: 'Security QA',
  marketing_opportunity: 'Marketing opportunity scan',
  data_architecture: 'Data architecture',
  cross_domain: 'Cross-domain synthesis',
  action_plan: 'Action plan',
}

/**
 * The sections, in the order the report presents them.
 *
 * ── This list is a copy, and it went stale ───────────────────────────────────
 *
 * The daemon has its own in `flow-reports/types.ts` and that one is canonical:
 * it decides which analysers run. This one decides what the page draws.
 *
 * When the Marketing opportunity scan was added to the daemon, this was not
 * touched, and the two consequences were different shapes of wrong. The report
 * view falls back to the raw id, so a finished section appeared under the
 * heading "marketing_opportunity". The progress checklist during a run iterates
 * THIS list, so the section never appeared at all — it ran, it finished, and
 * nothing on the page said either.
 *
 * A test asserts the two lists match, because nothing else will.
 */
export const REPORT_CATEGORIES = Object.keys(CATEGORY_LABEL)

export const STATUS_LABEL: Record<string, string> = {
  queued: 'Queued',
  preparing: 'Preparing',
  scanning: 'Scanning',
  analyzing: 'Analyzing',
  generating: 'Generating',
  completed: 'Completed',
  completed_with_warnings: 'Completed with warnings',
  failed: 'Failed',
  cancelled: 'Cancelled',
  pending: 'Pending',
  in_progress: 'Running',
  not_applicable: 'Not applicable',
  skipped: 'Skipped',
  // Two statuses that can be stored against a finding without closing it.
  // `accepted_risk` has been in the model since before responses existed and
  // never had a label, so it printed as its own key wherever it appeared.
  noted: 'Response on record',
  accepted_risk: 'Risk accepted',
}

export const TERMINAL = new Set(
  ['completed', 'completed_with_warnings', 'failed', 'cancelled'])

// ── Two hues, and steps within them ──────────────────────────────────────────
//
// Magenta for everything that wants attention, teal for everything that is
// fine, and steps within each for degree. The version before this gave every
// section its own hue and severity a second scale of rose, red, amber and
// indigo — four or five unrelated colours on every screen, which made a page
// about security findings look like a colour chart and left none of the colours
// meaning anything. Two hues is few enough that the rule is learned in a
// glance and never has to be explained.
//
// These match `daemon/src/flow-reports/brand.ts` step for step, so a finding is
// the same colour on screen as it is in the exported PDF.

/** One accent for every section. What tells them apart is the icon, the number
 *  and the name — the colour is free to mean something instead. */
export const SECTION_ACCENT = 'var(--color-accent)'

/**
 * Severity, across the duotone rather than within one half of it.
 *
 * ── Five steps of one hue was too few distinctions ───────────────────────────
 *
 * The version before this ran all five down the magenta ramp — #e879f9,
 * #d946ef, #c026d3, #a21caf. At the size these are set, 10.5pt chips on a dark
 * row, four adjacent steps of one hue read as one colour repeated: a row saying
 * "1 high" and a row saying "1 medium" were distinguishable only by the word,
 * which defeats the point of colouring them at all. One hue carries about three
 * steps at that size, not five.
 *
 * So the top three take the magenta, spread wide enough to separate — light,
 * mid, deep — and the bottom two leave it. Low takes the teal, which is the
 * duotone's "this is fine" colour and is the honest reading of a low-severity
 * finding; informational takes slate, because it is a note rather than a lesser
 * problem. Still two hues and a neutral; no rainbow, and five things you can
 * tell apart at a glance.
 *
 * Never shared with confidence: a reader who sees two colour scales cannot
 * tell which one means urgent, so confidence is set in words alone.
 */
/**
 * Severity, as a short spectrum from red to teal.
 *
 * ── Two failed attempts, and what each taught ────────────────────────────────
 *
 * Five steps down one magenta ramp meant "high" and "medium" were told apart
 * only by the word beside them — one hue carries about three steps at chip
 * size, not five. Widening the ramp put critical (#f5d0fe) and medium (#f0abfc)
 * a shade apart, which was the same failure with different numbers.
 *
 * So the ramp spans two hues instead of living inside one: rose at the top
 * where urgency belongs, through pink and magenta, to teal at the bottom where
 * the duotone already means "this is fine". Slate for informational, which is a
 * note rather than a lesser problem. Five steps nobody has to squint at, and
 * still no cyan, blue, green, violet or amber anywhere.
 *
 * Every value is light: on a near-black surface, rank cannot be carried by
 * darkness, because a dark foreground is simply unreadable. Prominence comes
 * from the fill behind the text — see `SEVERITY_CHIP`.
 */
export const SEVERITY_COLOUR: Record<Severity, string> = {
  critical: '#fb7185',
  high: '#f472b6',
  medium: '#e879f9',
  low: '#5eead4',
  info: 'var(--color-concept)',
}

/**
 * The chip a severity is set in.
 *
 * ── Darkness cannot carry rank on a dark interface ───────────────────────────
 *
 * The ramp ran light to dark, which is right on paper and backwards here: the
 * gravest severity came out brightest and the middle of the scale — #c026d3 as
 * text on a near-black row — was the hardest thing on the page to read. Rank
 * has to be carried by weight rather than by darkness, because every
 * foreground on a dark surface has to be light to be legible at all.
 *
 * So all five foregrounds are light, and prominence comes from the fill behind
 * them: critical is solid and reverses out, high and medium are washes of
 * decreasing strength, low and informational sit on a neutral. The ladder is
 * visible at a glance and every chip is readable.
 */
export const SEVERITY_CHIP: Record<Severity, { bg: string; fg: string; ring?: string }> = {
  critical: { bg: '#fb7185', fg: '#3b0713' },
  high: { bg: 'color-mix(in srgb, #f472b6 26%, transparent)', fg: '#fbcfe8',
    ring: 'color-mix(in srgb, #f472b6 50%, transparent)' },
  medium: { bg: 'color-mix(in srgb, #e879f9 15%, transparent)', fg: '#f0abfc' },
  low: { bg: 'color-mix(in srgb, #5eead4 15%, transparent)', fg: '#5eead4' },
  info: { bg: 'rgba(255,255,255,0.07)', fg: 'rgba(255,255,255,0.58)' },
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Informational',
}

export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

/**
 * Score bands. Words as well as colour, because a colour alone is not a reading
 * anyone can quote.
 *
 * Teal at the top, then nothing, then two steps of magenta. The middle band is
 * deliberately colourless: "workable" is neither good news nor a problem, and
 * giving it a colour would put a third claim on a scale with two things to say.
 */
export function scoreBand(score: number | null): {
  word: string
  colour: string
  /** A `FlowRing` palette name, so the score ring is the same component the
   *  rest of the app draws rather than a second dial doing the same job. */
  ring: 'teal' | 'magenta' | 'lavender' | 'rose'
} {
  if (score === null) {
    return { word: 'Insufficient evidence', colour: 'var(--color-text-tertiary)', ring: 'lavender' }
  }
  if (score >= 80) return { word: 'Healthy', colour: 'var(--color-success)', ring: 'teal' }
  if (score >= 60) {
    return { word: 'Workable', colour: 'var(--color-text-secondary)', ring: 'teal' }
  }
  if (score >= 40) {
    return { word: 'Needs work', colour: SEVERITY_COLOUR.medium, ring: 'magenta' }
  }
  return { word: 'Poor', colour: SEVERITY_COLOUR.high, ring: 'rose' }
}
