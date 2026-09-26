// daemon/src/flow-reports/routes.ts
//
// The HTTP surface for Flow Reports.
//
// ── Where the folder path may and may not go ─────────────────────────────────
//
// It never reaches an export, a finding, a piece of evidence or a run payload.
// Those get repository-relative paths only, which is what makes a report safe
// to send to somebody: an absolute path is both a privacy leak and useless on
// another machine. A test asserts no absolute path appears anywhere in a
// stored run.
//
// It is also kept off the project INDEX, because that page lists every project
// at once — a path there puts the whole of somebody's directory layout into
// every screenshot of it.
//
// It IS returned for a single project, to the page showing that project. The
// version that withheld it everywhere had already written down the reason it
// was wrong: "a typo there is a scan of the wrong tree, and nothing in the
// result would say so". A user watching a run had no way to confirm which
// folder was being read — the display name is a basename, and two folders
// called `app` look identical. This endpoint is loopback-only and behind the
// daemon token, and it tells somebody where their own files are.
//
// ── Browsing is listing, not reading ─────────────────────────────────────────
//
// `/browse` returns directory names and nothing else. It never opens a file,
// never reports a file's size or contents, and never descends on its own. It
// exists because a text box asking a user to type an absolute path is both
// hostile and a worse security posture — a typo there is a scan of the wrong
// tree, and nothing in the result would say so.

import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve, dirname, basename, parse } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { openRepository } from './scanner/boundary.js'
import { readArtifact, removeArtifact, writeArtifact, type WrittenArtifact } from './report/artifacts.js'
import { sectionMetrics } from './report/metrics.js'
import { previewResponseDocument } from './responseImport.js'
import { allAnalyzers } from './analyzers/adapters.js'
import { describePlainly, isGenericReading, actionSteps } from './report/plainLanguage.js'
import type { AnalysisJobManager } from './jobManager.js'
import type { FlowReportStore } from './store.js'
import {
  CATEGORY_LABEL, DEFAULT_SETTINGS, FINDING_STATUSES,
  type AnalysisSettings, type FindingStatus, type FlowReportRun, type ReportCategory,
} from './types.js'

/** A run in one of these has stopped for good, however it ended. Defined once:
 *  the progress stream and the delete route both have to agree about what
 *  "finished" means, and two copies of a list eventually become two lists. */
const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  'completed', 'completed_with_warnings', 'failed', 'cancelled',
])

/** Directories nobody is choosing as a repository, and that cost seconds to
 *  stat on Windows. Hidden by default rather than refused. */
const BORING = new Set([
  'node_modules', '.git', '$RECYCLE.BIN', 'System Volume Information',
  'AppData', 'Windows', 'Program Files', 'Program Files (x86)', 'ProgramData',
])

interface BrowseEntry {
  name: string
  path: string
  /** A hint for the picker, not a requirement. A folder without a manifest is
   *  still a legitimate choice and is not marked as an error. */
  looksLikeRepository: boolean
}

function browse(target: string): {
  path: string
  parent: string | null
  entries: BrowseEntry[]
} {
  const here = resolve(target)
  const entries: BrowseEntry[] = []

  for (const name of readdirSync(here)) {
    if (name.startsWith('.') || BORING.has(name)) continue
    const full = join(here, name)
    try {
      // `statSync` follows a link, which is what a person clicking a folder
      // expects. The boundary check on open is what stops a link being used to
      // escape; this is only deciding what to draw.
      if (!statSync(full).isDirectory()) continue
    } catch {
      // Unreadable: a permission-denied directory is not shown rather than
      // shown and then failing on click.
      continue
    }
    entries.push({
      name,
      path: full,
      looksLikeRepository: ['package.json', '.git', 'go.mod', 'pyproject.toml', 'Cargo.toml']
        .some((m) => existsSync(join(full, m))),
    })
  }

  entries.sort((a, b) => a.name.localeCompare(b.name))
  const up = dirname(here)
  return { path: here, parent: up === here ? null : up, entries }
}

/**
 * Add the derived parts of a finding on the way out.
 *
 * ── Derived here rather than in the browser ──────────────────────────────────
 *
 * The plain-language reading and the ordered steps are not stored: they are
 * functions of the finding, and storing them would mean a run analysed last
 * month keeps last month's wording. Computing them in the browser instead would
 * mean two implementations of "what does this finding mean", which is the drift
 * this codebase keeps paying for — the screen and the PDF would eventually say
 * different things about the same finding, and nothing would flag it.
 *
 * So the same functions the Markdown renderer uses run here, once, and both
 * consumers read the result.
 */
function enrich(run: FlowReportRun): FlowReportRun {
  return {
    ...run,
    sections: run.sections.map((s) => ({
      ...s,
      findings: s.findings.map((f) => ({
        ...f,
        plain: describePlainly(f),
        genericReading: isGenericReading(f),
        steps: actionSteps(f),
      })),
    })),
  }
}

function cleanSettings(raw: unknown): AnalysisSettings {
  const s = (raw ?? {}) as Partial<AnalysisSettings>
  return {
    depth: ['quick', 'standard', 'deep'].includes(String(s.depth))
      ? s.depth as AnalysisSettings['depth'] : DEFAULT_SETTINGS.depth,
    includeTests: s.includeTests ?? DEFAULT_SETTINGS.includeTests,
    includeDocs: s.includeDocs ?? DEFAULT_SETTINGS.includeDocs,
    includeDependencyManifests:
      s.includeDependencyManifests ?? DEFAULT_SETTINGS.includeDependencyManifests,
    excludeGenerated: s.excludeGenerated ?? DEFAULT_SETTINGS.excludeGenerated,
    customIgnore: Array.isArray(s.customIgnore)
      ? s.customIgnore.filter((v) => typeof v === 'string').slice(0, 100) : [],
    // Off unless explicitly turned on, every time. A default that survives a
    // round trip through the client is a default that can be flipped by a bug.
    networkResearch: s.networkResearch === true,
    // On unless explicitly turned off, which is the mirror of the rule above:
    // this one costs time rather than privacy, so a client that forgets to
    // send it should get the better report and not the faster one.
    tailoredWriting: s.tailoredWriting !== false,
  }
}

/**
 * Render one section as a PDF, now, and keep it.
 *
 * Rebuilt from the section's own Markdown, which is the same source the
 * combined PDF is built from — so the two cannot disagree about what the
 * section says. `repoMap` is null: the scan that drew it is long finished by
 * the time anybody clicks download, and a diagram redrawn from nothing would be
 * a picture of an empty repository rather than an honest omission.
 *
 * In-flight renders are shared. Two people clicking the same download would
 * otherwise launch two browsers to produce identical bytes.
 */
const rendering = new Map<string, Promise<WrittenArtifact>>()

async function renderSectionPdf(
  store: FlowReportStore,
  run: FlowReportRun,
  section: FlowReportRun['sections'][number],
  source: { storageReference: string },
): Promise<WrittenArtifact> {
  const key = `${run.id}:${section.category}`
  const existing = rendering.get(key)
  if (existing) return existing

  const task = (async () => {
    const md = readArtifact(source.storageReference)
    if (!md) throw new Error('the Markdown for this section is no longer on disk')

    const project = store.getProject(run.projectId)
    const projectName = project?.name ?? 'Report'
    const label = CATEGORY_LABEL[section.category] ?? section.category

    const counts = (['critical', 'high', 'medium', 'low', 'info'] as const)
      .reduce((acc, sev) => {
        acc[sev] = section.findings.filter((f) => f.severity === sev).length
        return acc
      }, {} as Record<'critical' | 'high' | 'medium' | 'low' | 'info', number>)

    const { renderReportPdf } = await import('./report/pdf.js')
    const pdf = await renderReportPdf(md.toString('utf8'), {
      projectName: `${projectName} — ${label}`,
      repositoryDisplayName: project?.repositoryDisplayName ?? projectName,
      analysisMode: 'Single domain',
      generatedAt: (run.completedAt ?? run.startedAt ?? '').slice(0, 10),
      runStatus: run.status,
      overallScore: section.score == null ? 'Insufficient evidence' : `${section.score} / 100`,
      overallScoreValue: section.score,
      severityCounts: counts,
      sections: [{
        category: section.category,
        status: section.status,
        score: section.score,
        findings: section.findings.length,
        counts,
        metrics: sectionMetrics(section.findings),
        reason: section.reason ?? null,
      }],
      repoMap: null,
    }, { stamp: new Date(run.completedAt ?? Date.now()) })

    const written = writeArtifact(run.id, projectName, 'pdf', pdf.bytes, section.category)
    store.saveArtifact(run.id, written)
    return written
  })()

  rendering.set(key, task)
  try { return await task } finally { rendering.delete(key) }
}

export function registerFlowReportRoutes(
  app: FastifyInstance,
  store: FlowReportStore,
  manager: AnalysisJobManager,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Choosing a folder ──────────────────────────────────────────────────────

  app.get('/flow-reports/browse', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as { path?: string }
    const target = q.path && isAbsolute(q.path) ? q.path : homedir()
    if (!existsSync(target)) {
      return reply.code(404).send({ error: 'That folder no longer exists.' })
    }
    try {
      return browse(target)
    } catch (err: any) {
      return reply.code(403).send({ error: `That folder could not be read: ${err?.message}` })
    }
  })

  /** The volumes a person can start from, so the picker is not anchored to one
   *  home directory on a machine with several drives. */
  app.get('/flow-reports/roots', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const roots = [{ name: 'Home', path: homedir() }]
    if (process.platform === 'win32') {
      for (const letter of 'CDEFGH') {
        const drive = `${letter}:\\`
        if (existsSync(drive)) roots.push({ name: drive, path: drive })
      }
    } else {
      roots.push({ name: '/', path: '/' })
    }
    return { roots }
  })

  // ── Projects ───────────────────────────────────────────────────────────────

  app.get('/flow-reports/projects', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    // No repository path in this payload, by construction.
    return { projects: store.listProjects() }
  })

  app.post('/flow-reports/projects', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as { name?: string; repositoryPath?: string; settings?: unknown }
    const path = String(body.repositoryPath ?? '')
    if (!path) return reply.code(400).send({ error: 'A repository folder is required.' })

    // Validated before anything is stored, so a project can never exist
    // pointing at something that was never a readable directory.
    const opened = openRepository(path)
    if (!opened.ok) return reply.code(400).send({ error: opened.reason })

    const displayName = basename(opened.boundary.root) || parse(opened.boundary.root).root
    const name = String(body.name ?? '').trim() || displayName

    const project = store.createProject({
      name,
      repositoryDisplayName: displayName,
      repositoryPath: opened.boundary.root,
      settings: cleanSettings(body.settings),
    })
    const { repositoryPath: _omit, ...safe } = project
    return reply.code(201).send({ project: safe })
  })

  /**
   * One project, including where it reads from.
   *
   * Separate from the list on purpose: the index must not carry paths, and the
   * page for a single project must, so somebody can check that the folder being
   * analysed is the one they meant.
   */
  app.get('/flow-reports/projects/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const project = store.getProject((req.params as any).id as string)
    if (!project) return reply.code(404).send({ error: 'not found' })
    return { project }
  })

  app.patch('/flow-reports/projects/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    if (!store.getProject(id)) return reply.code(404).send({ error: 'not found' })
    const body = req.body as { name?: string; settings?: unknown }
    if (typeof body.name === 'string' && body.name.trim()) store.renameProject(id, body.name.trim())
    if (body.settings !== undefined) store.updateSettings(id, cleanSettings(body.settings))
    return { ok: true }
  })

  app.delete('/flow-reports/projects/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    if (!store.getProject(id)) return reply.code(404).send({ error: 'not found' })
    store.deleteProject(id)
    return { ok: true }
  })

  // ── Runs ───────────────────────────────────────────────────────────────────

  app.get('/flow-reports/projects/:id/runs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    if (!store.getProject(id)) return reply.code(404).send({ error: 'not found' })
    return { runs: store.listRuns(id) }
  })

  app.post('/flow-reports/projects/:id/runs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const project = store.getProject(id)
    if (!project) return reply.code(404).send({ error: 'not found' })

    // One run at a time per project. Two concurrent runs would write two sets
    // of artifacts into the same project and the newest download would be
    // whichever finished last, not whichever was asked for last.
    const inFlight = store.listRuns(id).find((r) => manager.isRunning(r.id))
    if (inFlight) {
      return reply.code(409).send({ error: 'A run is already in progress for this project.', runId: inFlight.id })
    }

    const body = (req.body ?? {}) as { settings?: unknown }
    const settings = body.settings === undefined ? project.settings : cleanSettings(body.settings)
    const run = await manager.start(id, allAnalyzers(), { settings })
    return reply.code(202).send({ run })
  })

  app.get('/flow-reports/runs/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const run = store.getRun((req.params as any).id)
    if (!run) return reply.code(404).send({ error: 'not found' })
    return { run: enrich(run), running: manager.isRunning(run.id) }
  })

  /**
   * Resolve a finding, edit the reason on one already resolved, or reopen it.
   *
   * ── What this records, and what it does not claim ──────────────────────────
   *
   * That a person says work was done, and why. It is not a measurement and the
   * report never presents it as one: the score moves, the figure the scan
   * produced is kept beside it, and only a fresh scan can confirm that anything
   * actually changed.
   *
   * The reason is required and is checked here as well as in the browser, so
   * the rule holds for anything that reaches this endpoint. A resolution with
   * no reason is a mis-click that outlives everyone's memory of it.
   *
   * Held against the project, so the next scan of the same repository inherits
   * it rather than asking the same questions again.
   */
  app.post('/flow-reports/runs/:id/findings/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    const body = (req.body ?? {}) as {
      category?: string; findingId?: string; status?: string; reason?: string
    }
    const status = String(body.status ?? '') as FindingStatus
    if (!(FINDING_STATUSES as readonly string[]).includes(status)) {
      return reply.code(400).send({ error: `status must be one of ${FINDING_STATUSES.join(', ')}` })
    }

    // Checked against the run rather than taken on trust, so an id that matches
    // nothing cannot be stored and then silently do nothing for ever.
    const section = run.sections.find((s) => s.category === body.category)
    const finding = section?.findings.find((f) => f.id === String(body.findingId ?? ''))
    if (!section || !finding) {
      return reply.code(404).send({ error: 'no finding in this run matches that id' })
    }

    if (status === 'open') {
      store.reopenFinding(run.projectId, section.category, finding.id)
      return { run: enrich(store.getRun(id)!), running: manager.isRunning(id) }
    }

    const reason = String(body.reason ?? '').trim()

    // A finding that already carries a response can change status without
    // being made to say the same thing twice. The rule was ever "nothing is
    // resolved without a stated reason", and a response is that statement —
    // requiring a fresh one here would mean typing a second account of work
    // that has already been written about, or leaving the status wrong.
    if (!reason) {
      if ((finding.responses ?? []).length === 0) {
        return reply.code(400).send({ error: 'A resolution reason is required.' })
      }
      store.upsertResolutionStatus({
        projectId: run.projectId,
        category: section.category,
        findingId: finding.id,
        status,
        title: finding.title,
        by: null,
      })
      return { run: enrich(store.getRun(id)!), running: manager.isRunning(id) }
    }

    store.resolveWithReason({
      projectId: run.projectId,
      category: section.category,
      findingId: finding.id,
      status,
      reason,
      title: finding.title,
      // Null on a single-user installation, which has nobody to attribute it
      // to. Recorded rather than invented: a name made up here would be worse
      // than no name at all.
      by: null,
    })

    // Nothing else to write. Reading a run applies the resolutions and derives
    // the scores from them, so the database keeps the numbers the run measured
    // and this hands back the adjusted view by the same path the page, the
    // Markdown and the PDF all use.
    const fresh = store.getRun(id)!
    return { run: enrich(fresh), running: manager.isRunning(id) }
  })

  /**
   * Add a response to a finding, and settle its status at the same time when
   * one is given.
   *
   * The two travel together because they are one act for the person doing it:
   * here is what I did, and it is resolved. Sending no status records the
   * account and leaves the finding open, which is what a note on work in
   * progress is.
   *
   * The finding is checked against the run rather than taken on trust, so an id
   * matching nothing cannot be stored and then sit there doing nothing for ever.
   */
  app.post('/flow-reports/runs/:id/responses', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    const body = (req.body ?? {}) as {
      category?: string; findingId?: string; body?: string; status?: string
    }
    const section = run.sections.find((s) => s.category === body.category)
    const finding = section?.findings.find((f) => f.id === String(body.findingId ?? ''))
    if (!section || !finding) {
      return reply.code(404).send({ error: 'no finding in this run matches that id' })
    }

    const text = String(body.body ?? '').trim()
    if (!text) return reply.code(400).send({ error: 'A resolution reason is required.' })

    const status = body.status ? String(body.status) as FindingStatus : undefined
    if (status && !(FINDING_STATUSES as readonly string[]).includes(status)) {
      return reply.code(400).send({ error: `status must be one of ${FINDING_STATUSES.join(', ')}` })
    }

    store.addResponse({
      projectId: run.projectId,
      category: section.category,
      findingId: finding.id,
      body: text,
      source: 'typed',
    })

    if (status && status !== 'open') {
      store.saveResolution({
        projectId: run.projectId,
        category: section.category,
        findingId: finding.id,
        status: status as Exclude<FindingStatus, 'open'>,
        // The text lives in the response now. This column is left empty rather
        // than holding a second copy that would drift from it.
        reason: '',
        title: finding.title,
      })
    }

    return { run: enrich(store.getRun(id)!), running: manager.isRunning(id) }
  })

  /**
   * Revise the wording of one response.
   *
   * Keyed by response id alone: a response belongs to the project, and the one
   * written against last week's run is the same record when this week's run
   * reads it back. `runId` says which run to recompute and hand back, nothing
   * more.
   */
  /**
   * Read a response document against this run and say what it would change.
   *
   * Reads nothing from disk and writes nothing. The document arrives as text
   * that the browser read with FileReader, so the daemon gains no filesystem
   * surface — its rules say it reads only inside the selected repository root,
   * and a file somebody picked from anywhere else would be an exception to that
   * for no gain.
   */
  app.post('/flow-reports/runs/:id/responses/preview', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    const text = String(((req.body ?? {}) as { text?: string }).text ?? '')
    if (!text.trim()) return reply.code(400).send({ error: 'The file was empty.' })

    return { preview: previewResponseDocument(text, run) }
  })

  /**
   * Apply the rows somebody accepted in the preview.
   *
   * Every row is re-checked against the run rather than trusted on the way back
   * in. The preview's output has been through a browser and a person since it
   * was produced, and a findingId matching nothing would otherwise be written
   * and then sit there doing nothing for ever.
   */
  app.post('/flow-reports/runs/:id/responses/apply', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    const body = (req.body ?? {}) as {
      sourceName?: string
      rows?: Array<{ category?: string; findingId?: string; body?: string; status?: string }>
    }
    const incoming = Array.isArray(body.rows) ? body.rows : []
    if (incoming.length === 0) return reply.code(400).send({ error: 'Nothing was selected.' })

    const rows: Array<{
      category: string; findingId: string; findingTitle: string
      body: string; status: FindingStatus
    }> = []

    for (const row of incoming) {
      const section = run.sections.find((s) => s.category === row.category)
      const finding = section?.findings.find((f) => f.id === String(row.findingId ?? ''))
      if (!section || !finding) {
        return reply.code(404).send({
          error: `no finding in this run matches ${row.category}/${row.findingId}`,
        })
      }
      const text = String(row.body ?? '').trim()
      if (!text) {
        return reply.code(400).send({ error: `no response text for ${finding.title}` })
      }
      const status = String(row.status ?? 'noted') as FindingStatus
      if (!(FINDING_STATUSES as readonly string[]).includes(status)) {
        return reply.code(400).send({
          error: `status must be one of ${FINDING_STATUSES.join(', ')}`,
        })
      }
      rows.push({
        category: section.category,
        findingId: finding.id,
        findingTitle: finding.title,
        body: text,
        status,
      })
    }

    const applied = store.applyImport({
      projectId: run.projectId,
      sourceName: String(body.sourceName ?? 'an uploaded document'),
      rows,
    })

    return { run: enrich(store.getRun(id)!), applied }
  })

  app.patch('/flow-reports/responses/:responseId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const responseId = (req.params as any).responseId as string
    const runId = String((req.query as any).runId ?? '')
    const text = String(((req.body ?? {}) as { body?: string }).body ?? '').trim()
    if (!text) return reply.code(400).send({ error: 'A resolution reason is required.' })
    if (!store.editResponse(responseId, text)) {
      return reply.code(404).send({ error: 'no such response' })
    }
    const run = store.getRun(runId)
    return { run: run ? enrich(run) : null }
  })

  /**
   * Remove one response.
   *
   * If it was the last one on a closed finding, that finding reopens. Nothing
   * here does that deliberately — `isClosedBy` counts responses, so it follows
   * — but it does mean the score moves, which is why the recomputed run goes
   * back rather than an acknowledgement.
   */
  app.delete('/flow-reports/responses/:responseId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const responseId = (req.params as any).responseId as string
    const runId = String((req.query as any).runId ?? '')
    if (!store.deleteResponse(responseId)) {
      return reply.code(404).send({ error: 'no such response' })
    }
    const run = store.getRun(runId)
    return { run: run ? enrich(run) : null }
  })

  /**
   * Delete a run that has finished, whether or not it produced a report.
   *
   * An earlier version of this refused a run with a summary, on the grounds
   * that a report somebody could still read and a point on the history line are
   * worth keeping. That is a good argument for a warning and a bad one for a
   * prohibition: it is their history, and a report kept against their wishes is
   * not being kept for them. The warning lives in the confirmation instead.
   *
   * A run still going is still refused. The manager is writing to it, and
   * pulling the rows out from under it would leave the half of the write that
   * had not happened yet with nowhere to land — which is not a preference about
   * what to keep, it is a broken write.
   */
  app.delete('/flow-reports/runs/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    if (manager.isRunning(id) || !TERMINAL_RUN_STATUSES.has(run.status)) {
      return reply.code(409).send({ error: 'This run is still going. Cancel it first.' })
    }

    for (const reference of store.deleteRun(id)) {
      try { removeArtifact(reference) } catch { /* the rows are gone either way */ }
    }
    return { ok: true }
  })

  app.post('/flow-reports/runs/:id/cancel', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    manager.cancel(id)

    // A run this manager is not running cannot be stopped by asking it to stop.
    // That is what left a spinner at 84% with a Cancel button that did nothing:
    // the daemon had restarted, the job was gone, and only the row remained.
    // Pressing Cancel on one of those now closes the row itself.
    if (!manager.isRunning(id) && !TERMINAL_RUN_STATUSES.has(run.status)) {
      store.updateRun(id, {
        status: 'cancelled',
        completedAt: new Date().toISOString(),
      })
    }
    return { ok: true }
  })

  /** The diagnostic log, for the panel that shows what the run actually did. */
  app.get('/flow-reports/runs/:id/log', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    if (!store.getRun(id)) return reply.code(404).send({ error: 'not found' })
    const q = req.query as { limit?: string }
    return { events: store.listEvents(id, q.limit ? Number(q.limit) : 200) }
  })

  // ── Live progress ──────────────────────────────────────────────────────────
  //
  // `reply.raw.writeHead` bypasses Fastify's pipeline, so CORS headers are set
  // by hand — safe because the daemon binds to 127.0.0.1.

  app.get('/flow-reports/runs/:id/events', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    const origin = (req.headers.origin as string | undefined) ?? '*'
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
    })

    const send = (payload: unknown) => {
      reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`)
    }

    // Current state first, so a client that connects late is not staring at an
    // empty bar for a run that is already three sections in.
    send({ runId: id, status: run.status, progress: run.progress, currentStage: run.currentStage })

    if (TERMINAL_RUN_STATUSES.has(run.status)) {
      reply.raw.end()
      return
    }

    const unsub = manager.subscribe((e) => {
      if (e.runId !== id) return
      send(e)
      if (e.status && TERMINAL_RUN_STATUSES.has(e.status)) reply.raw.end()
    })

    req.raw.on('close', unsub)
    await new Promise<void>(() => {})
  })

  // ── Downloads ──────────────────────────────────────────────────────────────

  app.get('/flow-reports/runs/:id/download/:format', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id, format } = req.params as { id: string; format: string }
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    let artifact = run.artifacts.find((a) => a.format === format)

    // A single-domain PDF is rendered the first time somebody asks for one.
    //
    // Rendering all ten during the run launched a browser apiece: a two-hundred
    // second run went past ten minutes and left thirty-eight Chromium processes
    // behind, to produce nine documents nobody opened. The Markdown for every
    // domain is written during the run because it is free; the PDF is not, so
    // it waits until it is wanted — and once rendered it is saved, so the second
    // request is a file read.
    const wantsSectionPdf = /^pdf:(.+)$/.exec(format)
    if (!artifact && wantsSectionPdf) {
      const category = wantsSectionPdf[1] as ReportCategory
      const source = run.artifacts.find((a) => a.format === `markdown:${category}`)
      const section = run.sections.find((sc) => sc.category === category)
      if (!source || !section) {
        return reply.code(404).send({
          error: `This run has no ${CATEGORY_LABEL[category] ?? category} report to render from.`,
        })
      }
      try {
        artifact = await renderSectionPdf(store, run, section, source)
      } catch (err: any) {
        return reply.code(500).send({
          error: `That section could not be rendered as a PDF: ${String(err?.message ?? err)}. `
            + 'The Markdown for it is available and complete.',
        })
      }
    }

    if (!artifact) {
      return reply.code(404).send({
        error: `This run has no ${format} report. Its absence is recorded in the run's warnings.`,
      })
    }

    // Re-checked against the boundary rather than trusted, because the value
    // arrived from a database row.
    let bytes: Buffer | null
    try {
      bytes = readArtifact(artifact.storageReference)
    } catch (err: any) {
      return reply.code(400).send({ error: String(err?.message ?? err) })
    }
    if (!bytes) {
      return reply.code(410).send({
        error: 'The file was recorded but is no longer on disk. Re-run the analysis to produce it again.',
      })
    }

    return reply
      .header('Content-Type', format === 'pdf' ? 'application/pdf' : 'text/markdown; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${artifact.filename}"`)
      .header('X-Content-Sha256', artifact.sha256)
      .send(bytes)
  })
}
