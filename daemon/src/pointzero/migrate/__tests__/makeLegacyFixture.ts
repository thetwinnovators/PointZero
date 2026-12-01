// daemon/src/pointzero/migrate/__tests__/makeLegacyFixture.ts
//
// pointzero-allow-retired-names
//   Migration test tooling: writes a database in the previous product's
//   format using that product's own service, so the fixture has its real
//   schema rather than a hand-written imitation.
//
// Regenerate (from daemon/):
//   npx tsx src/pointzero/migrate/__tests__/makeLegacyFixture.ts
//
// Rows are synthetic. Besides the sprint table the file carries an unrelated
// table, as the real one does, which the import must leave alone.

import Database from 'better-sqlite3'
import { rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VentureFlowService } from '../../../venture-flow/ventureFlowService.js'

export const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'legacy-jobs.db')

const kit = { generatedAt: '2026-11-02T10:00:00.000Z', documents: ['doc_1'], tasksCreated: 0, artifacts: { onePager: { markdown: '# One-pager\n\nCafé ☕ — 東京' } } }
const pillars = { Desirability: { score: 8, weight: 25 }, Feasibility: { score: 7, weight: 25, evidence: [{ claim: 'ten interviews', source: 'user_discovery' }] }, Viability: { score: 6, weight: 20 }, Defensibility: { score: 5, weight: 15 }, Responsibility: { score: 7, weight: 15 } }

export const ROWS = [
  {
    id: 'vf_complete', title: 'Allotment waiting lists', problemStatement: 'Waiting lists run for years.', status: 'complete',
    wedge: 'B2B_SAAS', ideaScore: 7, shortSummary: 'A tracker for plot allocation.', conceptTitle: 'PlotTracker', markdownOutput: null,
    assumptions: ['Councils will pay'], evidenceSummary: ['ten interviews'], toolsUsed: ['ollama'], runLogs: ['Analysis complete'], error: null,
    createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:30:00.000Z',
    stage1: { who: 'applicants' }, stage2: [{ id: 'p1', title: 'No visibility' }], stage3: [{ id: 's1', title: 'Queue page' }],
    stage4: [{ name: 'Tech', weightPct: 20 }], stage5: { pillars, compositeScore: 68 }, stage6: { conceptTitle: 'PlotTracker', wedge: 'B2B_SAAS' },
    stageErrors: { stage1: null, stage2: 'model-incomplete' }, stageRaw: { stage1: '{"who":"applicants"}' }, compositeScore: 68, schemaVersion: 2,
    deepResearchEnabled: true, source: null, aiConcept: 'concept notes', userTestingNotes: 'testing notes', prdNotes: 'prd notes', techSpecNotes: 'spec notes',
    followUpQuestions: '1. Who decides?', problemDiscovery: 'Answers in the user\'s voice.', verdict: 'VALIDATE',
    verdictRationale: 'Composite 68 is promising; weakest pillar is Defensibility at 5/10 — validate its assumptions first.',
    buildKit: kit, competitiveResearch: 'Research [1]', intentDiscovery: '## Intent\nCafé ☕ — 東京',
  },
  { id: 'vf_draft', title: 'A draft', problemStatement: 'Not run yet.', status: 'draft', createdAt: '2026-11-03T09:00:00.000Z' },
  { id: 'vf_scouted', title: 'Scouted idea', problemStatement: 'Proposed by the scout.', status: 'proposed', source: 'scout', createdAt: '2026-11-04T09:00:00.000Z' },
  { id: 'vf_old', title: 'An old item', problemStatement: 'From v1.', status: 'legacy', markdownOutput: '# Old report', ideaScore: 6, createdAt: '2026-10-01T09:00:00.000Z' },
]

export function makeLegacyFixture(path = FIXTURE): void {
  rmSync(path, { force: true }); rmSync(`${path}-wal`, { force: true }); rmSync(`${path}-shm`, { force: true })
  const svc = new VentureFlowService(path)
  for (const r of ROWS) svc.upsertItem(r as never)
  svc.close()
  const db = new Database(path)
  db.prepare(`CREATE TABLE notification_alerts (id INTEGER PRIMARY KEY, body TEXT)`).run()
  db.prepare(`INSERT INTO notification_alerts (body) VALUES ('another app''s row')`).run()
  db.pragma('journal_mode = DELETE')   // one self-contained file, no -wal beside it
  db.close()
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  makeLegacyFixture()
  console.log(`wrote ${FIXTURE}`)
}
