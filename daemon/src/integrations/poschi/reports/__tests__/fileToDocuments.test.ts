// Filing a finished report where the user reads things.
//
// Two properties matter. The document has to hold READABLE content, because My
// Documents renders text and a row with only a download button is invisible to
// search, to quoting, and to anything that looks at document content. And the
// filename that comes back out of a URL has to be treated as hostile, because
// it is.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  fileReportToDocuments, resolveReportPath, reportsDir, downloadNameFor, storedPdfName,
  POSCHI_FOLDER_ID, POSCHI_FOLDER_NAME, type DocumentStore,
} from '../fileToDocuments.js'
import { renderReportMarkdown } from '../markdown.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport } from '../types.js'

const REPORT = (over: Partial<PoschiIntelligenceReport> = {}): PoschiIntelligenceReport => ({
  id: 'prep_w37', domainScope: POSCHI_SCOPE, version: 1,
  title: 'Poschi Intelligence Report',
  period: { start: '2026-09-06', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Activation fell to 42% from 61%.',
  observations: [{
    title: 'Activation is down', summary: 'Of providers registering, 42% reached a first booking.',
    confidence: 0.6, evidenceLevel: 'observation', metric: 'provider_activation_rate',
    currentValue: 0.42, comparisonValue: 0.61, trend: 'down', sampleSize: 318,
  }],
  recommendations: [{ action: 'Establish why activation fell', priority: 'high', requiresApproval: true }],
  limitations: ['Product data records what providers did, never what they would have done otherwise.'],
  possibleConfounders: ['Cohort maturity.'],
  dataQuality: ['Offline bookings are not counted.'],
  affectedGroups: ['Providers registering in the window'],
  evidenceSummary: ['1 product-data extract'],
  criticReview: {
    recommendation: 'research_more', confidence: 0.7,
    checks: [{ name: 'source diversity', passed: false, detail: 'All evidence comes from 1 domain.' }],
    causalConfidence: 'correlational', framing: 'association',
    nextBestTest: 'Change one thing for a randomly chosen group.',
  },
  sourceResourceKeys: ['provider_activation'],
  state: 'ready_for_owner_review',
  createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-13T00:00:00.000Z', updatedAt: '2026-09-13T00:00:00.000Z',
  ...over,
})

function fakeStore() {
  const folders: Array<{ id: string; name?: string }> = []
  const documents: Array<Record<string, any>> = []
  const store: DocumentStore = {
    listFolders: () => folders,
    upsertFolder: (f) => { folders.push(f); return f },
    upsertDocument: (d) => {
      const i = documents.findIndex((x) => x.id === d.id)
      if (i >= 0) documents[i] = d as any
      else documents.push(d as any)
      return d
    },
  }
  return { store, folders, documents }
}

describe('filing a report', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'poschi-file-')) })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  it('creates the POSCHI folder on the first report', async () => {
    const { store, folders } = fakeStore()
    const r = await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    expect(folders).toHaveLength(1)
    expect(folders[0]!.id).toBe(POSCHI_FOLDER_ID)
    expect(folders[0]!.name).toBe(POSCHI_FOLDER_NAME)
    expect(r.ok && r.filed.createdFolder).toBe(true)
  })

  it('reuses the folder on every report after the first', async () => {
    const { store, folders } = fakeStore()
    await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    const second = await fileReportToDocuments({ report: REPORT({ id: 'prep_w38' }), store, configDir: dir })
    expect(folders).toHaveLength(1)
    expect(second.ok && second.filed.createdFolder).toBe(false)
  })

  it('does not share the folder, since it holds a client\'s business data', async () => {
    const { store, folders } = fakeStore()
    await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    expect((folders[0] as any).shared).toBe(false)
  })

  // The property the whole shape turns on.
  it('files readable markdown, not just a link to bytes', async () => {
    const { store, documents } = fakeStore()
    await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    const doc = documents[0]!
    expect(doc.content.plainText).toContain('# Poschi Intelligence Report')
    expect(doc.content.plainText).toContain('Activation fell to 42%')
    expect(doc.content.normalizedMarkdown).toBe(doc.content.plainText)
    // Long enough to be the report rather than a stub.
    expect(doc.content.plainText.length).toBeGreaterThan(1000)
  })

  it('writes the PDF beside it and links to it', async () => {
    const { store, documents } = fakeStore()
    const r = await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(existsSync(r.filed.pdfPath)).toBe(true)
    expect(readFileSync(r.filed.pdfPath).subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(documents[0]!.url).toBe(`/poschi/reports/${r.filed.pdfFilename}`)
  })

  it('records the PDF hash on the document, so a download can be checked', async () => {
    const { store, documents } = fakeStore()
    const r = await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    expect(r.ok && documents[0]!.poschi.pdfSha256).toBe(r.ok ? r.filed.pdfSha256 : '')
    expect(documents[0]!.poschi.domainScope).toBe(POSCHI_SCOPE)
  })

  it('carries the Critic verdict into the tags, so the list shows it', async () => {
    const { store, documents } = fakeStore()
    await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    expect(documents[0]!.tags).toContain('poschi')
    expect(documents[0]!.tags).toContain('research_more')
  })

  it('overwrites the same version rather than accumulating', async () => {
    const { store, documents } = fakeStore()
    await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    expect(documents).toHaveLength(1)
  })

  // A later version is a different document. The earlier one was read, and
  // possibly sent, so deleting it would erase what somebody was shown.
  it('files a new version beside the old one', async () => {
    const { store, documents } = fakeStore()
    await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    await fileReportToDocuments({ report: REPORT({ version: 2 }), store, configDir: dir })
    expect(documents).toHaveLength(2)
    expect(documents.map((d) => d.id)).toEqual(['doc_poschi_prep_w37_v1', 'doc_poschi_prep_w37_v2'])
  })

  // Found by counting files against documents: three reports filed, two files
  // on disk. `exportFilename` derives from the period end and the version, so
  // two different reports covering periods that END on the same day produced
  // the same name and one silently overwrote the other — after which its
  // document linked to a DIFFERENT report's PDF. Nothing errored.
  it('does not let two reports with the same period end overwrite each other', async () => {
    const { store, documents } = fakeStore()
    const a = await fileReportToDocuments({ report: REPORT({ id: 'prep_rep_2026w39' }), store, configDir: dir })
    const b = await fileReportToDocuments({ report: REPORT({ id: 'prep_weekly_seed' }), store, configDir: dir })
    expect(a.ok && b.ok).toBe(true)
    if (!a.ok || !b.ok) return

    // Same delivered name — that is correct, and is exactly why the stored
    // name has to differ.
    expect(a.filed.deliveredFilename).toBe(b.filed.deliveredFilename)
    expect(a.filed.pdfFilename).not.toBe(b.filed.pdfFilename)
    expect(a.filed.pdfPath).not.toBe(b.filed.pdfPath)
    expect(existsSync(a.filed.pdfPath)).toBe(true)
    expect(existsSync(b.filed.pdfPath)).toBe(true)

    // The property that actually broke: each document points at its OWN bytes.
    for (const [filed, doc] of [[a.filed, documents[0]!], [b.filed, documents[1]!]] as const) {
      expect(doc.url).toBe(`/poschi/reports/${filed.pdfFilename}`)
      expect(createHash('sha256').update(readFileSync(filed.pdfPath)).digest('hex')).toBe(filed.pdfSha256)
    }
  })

  it('keeps the delivered name on the record, so a download is still named by period', async () => {
    const { store, documents } = fakeStore()
    const r = await fileReportToDocuments({ report: REPORT(), store, configDir: dir })
    expect(r.ok && r.filed.deliveredFilename).toBe('poschi-intelligence-report-2026-09-13-v1.pdf')
    expect(documents[0]!.poschi.pdfFilename).toBe('poschi-intelligence-report-2026-09-13-v1.pdf')
    expect(r.ok && downloadNameFor(r.filed.pdfFilename)).toBe('poschi-intelligence-report-2026-09-13-v1.pdf')
  })

  it('writes a stored name the serving route will accept', async () => {
    const { store } = fakeStore()
    const r = await fileReportToDocuments({ report: REPORT({ id: 'prep/rep 2026w39..' }), store, configDir: dir })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // A report id reaches a filesystem path here. It must not be able to carry
    // `..` into one, and a file that cannot be served is as broken as one
    // written in the wrong place.
    expect(r.filed.pdfFilename).not.toContain('..')
    expect(resolveReportPath(dir, r.filed.pdfFilename)).toBe(r.filed.pdfPath)
  })

  it('refuses a report scoped somewhere other than Poschi', async () => {
    const { store, documents } = fakeStore()
    const r = await fileReportToDocuments({
      report: REPORT({ domainScope: 'personal.memory' as any }), store, configDir: dir,
    })
    expect(r.ok).toBe(false)
    expect(documents).toHaveLength(0)
  })

  // The markdown is the easier format to paste elsewhere, which makes it the
  // likelier one to leak.
  it('refuses a report carrying personal data, and files nothing', async () => {
    const { store, documents, folders } = fakeStore()
    const r = await fileReportToDocuments({
      report: REPORT({ executiveSummary: 'Contact aisha@salon.example for detail.' }),
      store, configDir: dir,
    })
    expect(r.ok).toBe(false)
    expect(documents).toHaveLength(0)
    expect(folders).toHaveLength(0)
  })
})

describe('serving the PDF by filename', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'poschi-serve-'))
    mkdirSync(reportsDir(dir), { recursive: true })
    writeFileSync(join(reportsDir(dir), 'poschi-intelligence-report-2026-09-13-v1.pdf'), '%PDF-1.7 x')
  })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  it('resolves a real report', () => {
    expect(resolveReportPath(dir, 'poschi-intelligence-report-2026-09-13-v1.pdf')).toBeTruthy()
  })

  // The filename arrives from a URL, which makes it attacker-controlled text.
  it('refuses anything that tries to escape the directory', () => {
    for (const bad of [
      '../../../etc/passwd',
      '../../.flowagent/connections.json',
      '..%2F..%2Fconnections.json',
      'report/../../secret.pdf',
      '/etc/passwd',
      'C:\\Windows\\System32\\config\\SAM',
    ]) {
      expect(resolveReportPath(dir, bad), bad).toBeNull()
    }
  })

  it('refuses anything that is not a PDF', () => {
    expect(resolveReportPath(dir, 'connections.json')).toBeNull()
    expect(resolveReportPath(dir, 'report.pdf.exe')).toBeNull()
  })

  it('returns null for a file that does not exist', () => {
    expect(resolveReportPath(dir, 'never-written.pdf')).toBeNull()
  })

  it('accepts a stored name, which is longer than a delivered one', () => {
    const stored = storedPdfName('prep_rep_2026w39', 1, 'poschi-intelligence-report-2026-09-13-v1.pdf')
    writeFileSync(join(reportsDir(dir), stored), '%PDF-1.7 x')
    expect(resolveReportPath(dir, stored)).toBeTruthy()
  })

  // The download is named for the period, not for an internal report handle.
  it('recovers the delivered name from the stored one', () => {
    const stored = storedPdfName('prep_rep_2026w39', 1, 'poschi-intelligence-report-2026-09-13-v1.pdf')
    expect(downloadNameFor(stored)).toBe('poschi-intelligence-report-2026-09-13-v1.pdf')
  })

  // Files written before the stored/delivered split existed carry no
  // separator. They still download under a sensible name rather than none.
  it('falls back to the stored name when there is no separator', () => {
    expect(downloadNameFor('poschi-intelligence-report-2026-09-06-v1.pdf'))
      .toBe('poschi-intelligence-report-2026-09-06-v1.pdf')
  })

  // A report id may contain one underscore; the separator is two.
  it('splits on the separator, not on the first underscore', () => {
    expect(downloadNameFor(storedPdfName('prep_rep_2026w39', 2, 'a.pdf'))).toBe('a.pdf')
  })
})

describe('the markdown rendering', () => {
  it('keeps every section, including the empty ones', () => {
    const r = renderReportMarkdown(REPORT({ criticReview: undefined, dataQuality: undefined }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // The honesty property has to hold in both formats or it holds in neither.
    expect(r.markdown).toContain('## Flow Critic review')
    expect(r.markdown).toContain('No review is recorded')
    expect(r.markdown).toContain('## Data quality')
    expect(r.markdown).toContain('not evidence that the data is complete')
  })

  it('states the causal ceiling and the caveat', () => {
    const r = renderReportMarkdown(REPORT())
    expect(r.ok && r.markdown).toContain('correlational')
    expect(r.ok && r.markdown).toContain('every explanation that fits the same')
  })

  it('includes the handoff section', () => {
    const r = renderReportMarkdown(REPORT())
    expect(r.ok && r.markdown).toContain('## Claude Code implementation handoff')
    expect(r.ok && r.markdown).toContain('Not Ready for Implementation')
  })

  it('refuses personal data like the PDF does', () => {
    const r = renderReportMarkdown(REPORT({ limitations: ['Call +44 7700 900123 for detail.'] }))
    expect(r.ok).toBe(false)
  })

  it('is deterministic, so the hash means something', () => {
    const a = renderReportMarkdown(REPORT())
    const b = renderReportMarkdown(REPORT())
    expect(a.ok && b.ok && a.sha256).toBe(b.ok ? b.sha256 : 'different')
  })
})

describe('the decision section in both formats', () => {
  const DECISION = () => ({
    metric: 'provider_activation',
    headline: 'provider activation: 61% to 42% (previous_30_days n=294, last_30_days n=318)',
    explanations: [
      { kind: 'composition', liveness: 'live', isDefault: true, reason: 'The comparison is between two different groups, not the same one measured twice.' },
      { kind: 'noise', liveness: 'ruled_out', isDefault: false, reason: 'The movement is about 4.8x the variation ordinarily seen at this sample size.' },
    ],
    bestDiagnostic: {
      kind: 'diagnostic', branch: 'composition', settles: ['composition'],
      text: 'Recompute for the earlier cohort restricted to the channels present in both windows.',
      executor: 'claude_code', effort: 'hours', reversible: null,
      leverId: null, repoPaths: [], featureFlag: null, priorAttempt: null,
    },
    actionsByBranch: [], causalUpgrade: null, leverGapNote: null,
  })

  it('renders the section in the markdown', () => {
    const r = renderReportMarkdown(REPORT({ decisions: [DECISION()] as any }))
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    if (!r.ok) return
    expect(r.markdown).toContain('## What to consider next')
    expect(r.markdown).toContain('previous_30_days')
    expect(r.markdown).toContain('Cheapest thing that separates')
  })

  it('states the absence of a decision section rather than dropping it', () => {
    const r = renderReportMarkdown(REPORT({ decisions: undefined }))
    expect(r.ok && r.markdown).toContain('## What to consider next')
    expect(r.ok && r.markdown).toContain('No decisions were derived')
  })

  // The note is written at draft time and carried on the record. If the
  // renderer dropped it, "no business context is configured" would never reach
  // a reader and the section would just look thin.
  it('carries the context note off the record onto the page', () => {
    const r = renderReportMarkdown(REPORT({
      decisions: [DECISION()] as any,
      decisionContextNote: ['No business context is configured, so only diagnostic actions could be derived.'],
    }))
    expect(r.ok && r.markdown).toContain('No business context is configured')
  })

  it('refuses personal data that arrived through the decision section', () => {
    const r = renderReportMarkdown(REPORT({
      decisions: [{
        ...DECISION(),
        explanations: [{ kind: 'mechanism', liveness: 'live', isDefault: false, reason: 'Ask aisha@salon.example.' }],
      }] as any,
    }))
    expect(r.ok).toBe(false)
  })

  it('refuses personal data that arrived through the owner constraints', () => {
    const r = renderReportMarkdown(REPORT({
      decisions: [DECISION()] as any,
      decisionConstraints: ['Clear it with aisha@salon.example first.'],
    }))
    expect(r.ok).toBe(false)
  })
})
