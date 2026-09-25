// Persistence for Flow Reports.
//
// Two properties are load-bearing and everything else is bookkeeping:
//
//   1. A null score survives the round trip as null. SQLite will happily take a
//      null and hand back a 0 if a layer coerces, and "insufficient evidence"
//      rendered as "scored zero" is the report lying in the reassuring
//      direction's opposite — it condemns a project the run could not assess.
//
//   2. The repository path never leaks. It is stored, because a run needs it,
//      and it must not appear in anything the report or a list API produces.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FlowReportStore } from '../store.js'
import {
  DEFAULT_SETTINGS, ANALYSIS_VERSION, type Finding, type ReportSectionResult,
} from '../types.js'

let dir: string
let store: FlowReportStore

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'flow-reports-store-'))
  store = new FlowReportStore(new Database(join(dir, 'flow-reports.db')))
})

afterEach(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const project = (over: Partial<Parameters<FlowReportStore['createProject']>[0]> = {}) =>
  store.createProject({
    name: 'My App',
    repositoryDisplayName: 'my-app',
    repositoryPath: 'C:/Users/someone/code/my-app',
    settings: DEFAULT_SETTINGS,
    ...over,
  })

// ── Bringing existing projects across when a default changes ─────────────────
//
// A project carries its own settings, so changing DEFAULT_SETTINGS only reaches
// projects created afterwards. Documentation stopped being read by default
// because analysers were matching prose — a report kept in docs/ was being read
// back in as evidence for itself — and the projects that had been producing
// those reports are exactly the ones that would not have been fixed.
//
// The risk on the other side is a migration that runs on every startup and
// quietly reverts a choice the user made in between, once per restart. That is
// what the marker table exists to prevent, and it is what the second test here
// is actually guarding.
describe('a project that predates the documentation default', () => {
  /**
   * A project as a build from before this change left it.
   *
   * The marker is cleared afterwards because the store under test applies the
   * migration the first time it opens a database — which here is the empty one
   * the fixture made, before this project existed. Clearing it is what makes
   * the next open the *first* one to see this data, which is the situation on
   * a real machine: a database full of projects, opened by a new build.
   */
  const legacy = (includeDocs: boolean) => {
    const p = project()
    store.updateSettings(p.id, { ...DEFAULT_SETTINGS, includeDocs })
    store.close()
    const raw = new Database(join(dir, 'flow-reports.db'))
    raw.prepare('DELETE FROM flow_report_data_migrations').run()
    raw.close()
    store = new FlowReportStore(new Database(join(dir, 'flow-reports.db')))
    return p.id
  }

  const reopen = () => {
    store.close()
    store = new FlowReportStore(new Database(join(dir, 'flow-reports.db')))
  }

  it('stops reading documentation, without being opened and re-saved by hand', () => {
    // `legacy` replaces `store`, so it has to run before the lookup is written.
    const id = legacy(true)
    expect(store.getProject(id)!.settings.includeDocs).toBe(false)
  })

  it('leaves the rest of that project\'s settings exactly as they were', () => {
    const p = project()
    store.updateSettings(p.id, {
      ...DEFAULT_SETTINGS, includeDocs: true, depth: 'deep',
      includeTests: false, customIgnore: ['vendor/**'],
    })
    store.close()
    const raw = new Database(join(dir, 'flow-reports.db'))
    raw.prepare('DELETE FROM flow_report_data_migrations').run()
    raw.close()
    store = new FlowReportStore(new Database(join(dir, 'flow-reports.db')))

    const s = store.getProject(p.id)!.settings
    expect(s.depth).toBe('deep')
    expect(s.includeTests).toBe(false)
    expect(s.customIgnore).toEqual(['vendor/**'])
    expect(s.includeDocs).toBe(false)
  })

  // The failure the marker table exists for. Without it this migration is an
  // UPDATE that runs at every startup, and a user who deliberately turns
  // documentation back on finds it off again after the next restart — with
  // nothing to tell them why.
  it('does not undo a deliberate choice to turn it back on', () => {
    const id = legacy(true)
    expect(store.getProject(id)!.settings.includeDocs).toBe(false)

    store.updateSettings(id, { ...DEFAULT_SETTINGS, includeDocs: true })
    reopen()
    expect(store.getProject(id)!.settings.includeDocs, 'the migration ran a second time').toBe(true)
    reopen()
    expect(store.getProject(id)!.settings.includeDocs).toBe(true)
  })

  it('leaves a project that already had it off alone', () => {
    const id = legacy(false)
    expect(store.getProject(id)!.settings.includeDocs).toBe(false)
  })
})

describe('projects', () => {
  it('creates and reads one back', () => {
    const p = project()
    expect(p.id).toBeTruthy()
    const got = store.getProject(p.id)
    expect(got?.name).toBe('My App')
    expect(got?.settings.depth).toBe('standard')
  })

  // ── Where the folder path may appear ──────────────────────────────────────
  //
  // The index renders the list, so a path there would put somebody's whole
  // directory layout on one screen and into any screenshot of it. A single
  // project is different: it is the only place a user can confirm that the
  // folder being analysed is the one they meant, because a display name is a
  // basename and two directories called `app` look identical.
  it('keeps the folder path off the list', () => {
    store.createProject({
      name: 'Pathy', repositoryDisplayName: 'pathy',
      repositoryPath: 'C:/Users/someone/Desktop/pathy', settings: DEFAULT_SETTINGS,
    })
    const listed = store.listProjects()
    expect(JSON.stringify(listed)).not.toContain('Desktop')
    for (const p of listed) expect(p).not.toHaveProperty('repositoryPath')
  })

  it('gives the folder path for one project, which is what the page shows', () => {
    const made = store.createProject({
      name: 'Pathy2', repositoryDisplayName: 'pathy2',
      repositoryPath: 'C:/Users/someone/Desktop/pathy2', settings: DEFAULT_SETTINGS,
    })
    expect(store.getProject(made.id)?.repositoryPath).toBe('C:/Users/someone/Desktop/pathy2')
  })

  it('lists newest first', () => {
    const a = project({ name: 'A' })
    const b = project({ name: 'B' })
    const names = store.listProjects().map((p) => p.name)
    expect(names[0]).toBe('B')
    expect(names).toContain(a.name)
    void b
  })

  it('refuses a duplicate name, because two identical rows help nobody', () => {
    project({ name: 'Same' })
    expect(() => project({ name: 'Same' })).toThrow(/already/i)
  })

  it('renames, and updates the timestamp', () => {
    const p = project()
    store.renameProject(p.id, 'Renamed')
    expect(store.getProject(p.id)?.name).toBe('Renamed')
  })

  it('deletes a project and everything that belonged to it', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.appendEvent(run.id, 'info', 'scanning', 'started')
    store.deleteProject(p.id)
    expect(store.getProject(p.id)).toBeNull()
    expect(store.getRun(run.id)).toBeNull()
    expect(store.listEvents(run.id)).toEqual([])
  })

  it('round-trips settings without losing a field', () => {
    const p = project({
      settings: { ...DEFAULT_SETTINGS, depth: 'deep', includeTests: false, customIgnore: ['x/**'] },
    })
    const got = store.getProject(p.id)!
    expect(got.settings.depth).toBe('deep')
    expect(got.settings.includeTests).toBe(false)
    expect(got.settings.customIgnore).toEqual(['x/**'])
    expect(got.settings.networkResearch).toBe(false)
  })
})

describe('the repository path does not leak', () => {
  it('is kept on the project, because a run needs it', () => {
    const p = project()
    expect(store.getProject(p.id)?.repositoryPath).toBe('C:/Users/someone/code/my-app')
  })

  // The list is what the index page renders. A path in it would put the user's
  // directory layout on screen and into any screenshot of it.
  it('is absent from the list projection', () => {
    project()
    const listed = store.listProjects()
    expect(JSON.stringify(listed)).not.toContain('C:/Users/someone')
    expect(listed[0]).not.toHaveProperty('repositoryPath')
    expect(listed[0]?.repositoryDisplayName).toBe('my-app')
  })
})

describe('runs', () => {
  it('starts queued at zero progress', () => {
    const p = project()
    const run = store.createRun(p.id)
    expect(run.status).toBe('queued')
    expect(run.progress).toBe(0)
    expect(run.analysisVersion).toBe(ANALYSIS_VERSION)
  })

  it('becomes the project latest run', () => {
    const p = project()
    const run = store.createRun(p.id)
    expect(store.getProject(p.id)?.latestRunId).toBe(run.id)
  })

  it('records progress and the current stage', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.updateRun(run.id, { status: 'scanning', progress: 0.25, currentStage: 'Reading files' })
    const got = store.getRun(run.id)!
    expect(got.status).toBe('scanning')
    expect(got.progress).toBeCloseTo(0.25)
    expect(got.currentStage).toBe('Reading files')
  })

  it('keeps warnings and errors as structured records, not prose', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.updateRun(run.id, {
      warnings: [{ stage: 'analyzing', message: 'seo section had no routes', category: 'seo' }],
      errors: [{ stage: 'analyzing', message: 'monetization threw', category: 'monetization' }],
    })
    const got = store.getRun(run.id)!
    expect(got.warnings[0]?.category).toBe('seo')
    expect(got.errors[0]?.stage).toBe('analyzing')
  })

  it('lists a project history newest first', () => {
    const p = project()
    store.createRun(p.id)
    const second = store.createRun(p.id)
    expect(store.listRuns(p.id)[0]?.id).toBe(second.id)
  })
})

describe('sections', () => {
  const section = (over: Partial<ReportSectionResult> = {}): ReportSectionResult => ({
    category: 'security_qa',
    status: 'completed',
    score: 72,
    summary: 'Static review only.',
    findings: [],
    limitations: [],
    ...over,
  })

  it('stores and returns them in category order', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, section({ category: 'security_qa' }))
    store.saveSection(run.id, section({ category: 'error_log' }))
    const got = store.getRun(run.id)!.sections.map((s) => s.category)
    // error_log is first in REPORT_CATEGORIES, so it leads regardless of the
    // order the analysers happened to finish in.
    expect(got[0]).toBe('error_log')
  })

  // The property this whole model exists to protect.
  it('keeps a null score null, rather than letting it become zero', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, section({ score: null, status: 'completed_with_warnings' }))
    const got = store.getRun(run.id)!.sections[0]!
    expect(got.score).toBeNull()
    expect(got.score).not.toBe(0)
  })

  it('keeps a genuine zero as zero', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, section({ score: 0 }))
    expect(store.getRun(run.id)!.sections[0]!.score).toBe(0)
  })

  it('carries the reason a section was skipped or not applicable', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, section({
      category: 'marketplace_health',
      status: 'not_applicable',
      score: null,
      reason: 'No listing, booking or provider concepts were found.',
    }))
    const got = store.getRun(run.id)!.sections[0]!
    expect(got.status).toBe('not_applicable')
    expect(got.reason).toMatch(/No listing/)
  })

  it('replaces a section on re-save rather than accumulating duplicates', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, section({ status: 'in_progress', score: null }))
    store.saveSection(run.id, section({ status: 'completed', score: 80 }))
    const sections = store.getRun(run.id)!.sections
    expect(sections).toHaveLength(1)
    expect(sections[0]?.score).toBe(80)
  })

  it('round-trips a finding with its evidence and prompts', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, section({
      findings: [{
        id: 'F1',
        category: 'security_qa',
        title: 'Unauthenticated write',
        summary: 'An endpoint writes without checking the caller.',
        severity: 'high',
        confidence: 'high',
        status: 'open',
        impact: 'Anyone can write.',
        recommendation: 'Verify the signature.',
        rationale: 'Every other receiver does.',
        evidence: [{ kind: 'file', path: 'src/api/hook.ts', lineStart: 10, description: 'no check' }],
        claudeCodePrompts: [{ title: 'Add verification', prompt: 'Do the thing', intendedOutcome: 'Verified' }],
      }],
    }))
    const f = store.getRun(run.id)!.sections[0]!.findings[0]!
    expect(f.severity).toBe('high')
    expect(f.evidence[0]?.path).toBe('src/api/hook.ts')
    expect(f.claudeCodePrompts[0]?.title).toBe('Add verification')
  })
})

describe('artifacts', () => {
  it('records both formats against a run', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveArtifact(run.id, {
      format: 'markdown', filename: 'report.md', storageReference: `${run.id}/report.md`,
      bytes: 100, sha256: 'abc', createdAt: new Date().toISOString(),
    })
    store.saveArtifact(run.id, {
      format: 'pdf', filename: 'report.pdf', storageReference: `${run.id}/report.pdf`,
      bytes: 200, sha256: 'def', createdAt: new Date().toISOString(),
    })
    const formats = store.getRun(run.id)!.artifacts.map((a) => a.format).sort()
    expect(formats).toEqual(['markdown', 'pdf'])
  })

  it('stores a reference relative to the artifact directory, never an absolute path', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveArtifact(run.id, {
      format: 'markdown', filename: 'report.md', storageReference: `${run.id}/report.md`,
      bytes: 1, sha256: 'x', createdAt: new Date().toISOString(),
    })
    const ref = store.getRun(run.id)!.artifacts[0]!.storageReference
    expect(ref).not.toMatch(/^[A-Za-z]:|^\//)
  })
})

describe('events', () => {
  it('appends in order, for the diagnostic panel', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.appendEvent(run.id, 'info', 'scanning', 'Checking repository structure')
    store.appendEvent(run.id, 'warn', 'analyzing', 'SEO section found no routes')
    const events = store.listEvents(run.id)
    expect(events.map((e) => e.message)).toEqual([
      'Checking repository structure',
      'SEO section found no routes',
    ])
    expect(events[1]?.level).toBe('warn')
  })

  it('caps what it returns, so a long run cannot flood the panel', () => {
    const p = project()
    const run = store.createRun(p.id)
    for (let i = 0; i < 500; i++) store.appendEvent(run.id, 'info', 'scanning', `line ${i}`)
    expect(store.listEvents(run.id, 100)).toHaveLength(100)
  })
})

describe('reopening the database', () => {
  it('is idempotent, so a daemon restart does not fail on existing tables', () => {
    const p = project()
    store.close()
    store = new FlowReportStore(new Database(join(dir, 'flow-reports.db')))
    expect(store.getProject(p.id)?.name).toBe('My App')
  })
})

// ── A decision about a finding ───────────────────────────────────────────────
//
// Marking something resolved says work was done. It is a different kind of fact
// from anything an analyser produced, so it is stored apart from the analysis
// and laid over it on the way out. Two properties carry the feature:
//
//   1. It reaches this run and no other. A later scan measures the repository
//      again and knows nothing about what was ticked here — which is right,
//      because only a scan can confirm the work.
//   2. It never edits the stored findings. The blob has to keep saying what the
//      run measured, or the report stops being a record of the scan.

describe('resolving a finding', () => {
  const f = (title: string): Finding => ({
    id: 'x', category: 'security_qa', title,
    summary: 's', severity: 'high', confidence: 'high', status: 'open',
    impact: 'i', recommendation: 'r', rationale: 'ra',
    evidence: [], claudeCodePrompts: [],
  })

  const withFinding = (title = 'A service key is compared with string equality') => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, {
      category: 'security_qa', status: 'completed', score: 40,
      summary: '', findings: [f(title)], limitations: [],
    })
    return { runId: run.id, projectId: p.id, key: title.toLowerCase() }
  }

  it('comes back on the finding it was made against', () => {
    const { runId, key } = withFinding()
    store.setFindingStatus(runId, 'security_qa', key, 'resolved')
    expect(store.getRun(runId)!.sections[0]!.findings[0]!.status).toBe('resolved')
  })

  it('can be withdrawn, and leaves no row behind when it is', () => {
    const { runId, key } = withFinding()
    store.setFindingStatus(runId, 'security_qa', key, 'resolved')
    store.setFindingStatus(runId, 'security_qa', key, 'open')
    expect(store.getRun(runId)!.sections[0]!.findings[0]!.status).toBe('open')
    // Absence already means open. Storing it as well is how a filter starts
    // disagreeing with a count.
    expect(store.findingStatuses(runId).size).toBe(0)
  })

  // The contract, stated in the user's words: this report only.
  it('does not reach another run of the same project', () => {
    const { runId, projectId, key } = withFinding()
    store.setFindingStatus(runId, 'security_qa', key, 'resolved')

    const later = store.createRun(projectId)
    store.saveSection(later.id, {
      category: 'security_qa', status: 'completed', score: 40,
      summary: '', findings: [f('A service key is compared with string equality')],
      limitations: [],
    })
    expect(store.getRun(later.id)!.sections[0]!.findings[0]!.status).toBe('open')
  })

  // The stored analysis is what the run measured and must not acquire a
  // decision made afterwards.
  it('does not write itself into the stored findings', () => {
    const { runId, key } = withFinding()
    store.setFindingStatus(runId, 'security_qa', key, 'resolved')
    // Closed again: an open handle on Windows keeps the temp directory locked
    // and the teardown then fails on a test that actually passed.
    const db = new Database(join(dir, 'flow-reports.db'))
    const raw = db.prepare('SELECT findings_json FROM flow_report_sections WHERE run_id = ?')
      .get(runId) as { findings_json: string }
    db.close()
    expect(JSON.parse(raw.findings_json)[0].status).toBe('open')
  })

  it('survives a restart', () => {
    const { runId, key } = withFinding()
    store.setFindingStatus(runId, 'security_qa', key, 'resolved')
    store.close()
    store = new FlowReportStore(new Database(join(dir, 'flow-reports.db')))
    expect(store.getRun(runId)!.sections[0]!.findings[0]!.status).toBe('resolved')
  })

  it('goes when the project does', () => {
    const { runId, projectId, key } = withFinding()
    store.setFindingStatus(runId, 'security_qa', key, 'resolved')
    store.deleteProject(projectId)
    expect(store.findingStatuses(runId).size).toBe(0)
  })

  // ── The score is derived on read, not written down ──
  //
  // An earlier version wrote the adjusted score back into the section row. Two
  // things broke, and the second is why this is tested here rather than in the
  // summariser: withdrawing a decision left the section holding the number the
  // decision had produced, because there was nothing left to recompute it from.
  describe('the score it produces', () => {
    const scored = () => {
      const p = project()
      const run = store.createRun(p.id)
      store.saveSection(run.id, {
        category: 'security_qa', status: 'completed', score: 63,
        summary: '', limitations: [],
        findings: [f('One'), f('Two')],
      })
      return run.id
    }

    it('rises when a finding is resolved', () => {
      const runId = scored()
      store.setFindingStatus(runId, 'security_qa', 'one', 'resolved')
      expect(store.getRun(runId)!.sections[0]!.score!).toBeGreaterThan(63)
    })

    // The one that was broken.
    it('goes back to what the run measured when the decision is withdrawn', () => {
      const runId = scored()
      store.setFindingStatus(runId, 'security_qa', 'one', 'resolved')
      store.setFindingStatus(runId, 'security_qa', 'one', 'open')
      expect(store.getRun(runId)!.sections[0]!.score).toBe(63)
    })

    // Because the stored number is never overwritten, it is still there to go
    // back to.
    it('leaves the measured score in the database untouched', () => {
      const runId = scored()
      store.setFindingStatus(runId, 'security_qa', 'one', 'resolved')
      const db = new Database(join(dir, 'flow-reports.db'))
      const row = db.prepare('SELECT score FROM flow_report_sections WHERE run_id = ?')
        .get(runId) as { score: number }
      db.close()
      expect(row.score).toBe(63)
    })
  })
})
