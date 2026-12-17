// A browser save cannot erase what the server wrote (research runs, evidence
// drafts), a stage-5 re-run cannot erase evidence, and the schema 4 → 5
// upgrade moves dispositions out of the status.

import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from '../../sqlite.js'
import { mergeServerOwned, mergeEvidence } from '../merge.js'
import { SprintService } from '../service.js'
import { FIELDS, columnSql, SCHEMA_VERSION } from '../fields.js'

const draft = (id: string, extra = {}) => ({ id, claim: `claim ${id}`, source: 'llm', confirmedAt: null, ...extra })

describe('mergeEvidence', () => {
  it('keeps stored items the save does not have; the save wins for items it has', () => {
    const stored = [draft('a'), draft('b')]
    const incoming = [draft('a', { source: 'web', confirmedAt: '2026-12-01T00:00:00Z' }), draft('c')]
    const out = mergeEvidence(incoming, stored)
    expect(out.map((e) => e['id'])).toEqual(['a', 'c', 'b'])
    expect(out[0]!['source']).toBe('web')
  })
})

describe('mergeServerOwned', () => {
  const stored = {
    id: 's1',
    researchRuns: [{ id: 'rr_1', status: 'complete' }],
    researchRaw: { rr_1: { q: 'raw' } },
    stage5: { pillars: { Desirability: { score: 8, evidence: [draft('a'), draft('b')] }, Viability: { score: 6, evidence: [draft('v')] } } },
  }

  it('a save from an older copy keeps the run records and the new drafts', () => {
    const older = { id: 's1', researchRuns: [], researchRaw: {}, stage5: { pillars: { Desirability: { score: 8, evidence: [draft('a')] }, Viability: { score: 6 } } } }
    const out = mergeServerOwned(older, stored)
    expect(out['researchRuns']).toEqual(stored.researchRuns)
    expect(out['researchRaw']).toEqual(stored.researchRaw)
    expect(out['stage5'].pillars.Desirability.evidence.map((e: any) => e.id)).toEqual(['a', 'b'])
    expect(out['stage5'].pillars.Viability.evidence.map((e: any) => e.id)).toEqual(['v'])
    expect(out['stage5'].pillars.Desirability.score).toBe(8)
  })

  it('a stage-5 re-run keeps evidence, including on a pillar the new run no longer names', () => {
    const rerun = { id: 's1', stage5: { pillars: { Desirability: { score: 5 } }, drivers: ['x'] } }
    const out = mergeServerOwned(rerun, stored)
    expect(out['stage5'].pillars.Desirability).toMatchObject({ score: 5 })
    expect(out['stage5'].pillars.Desirability.evidence).toHaveLength(2)
    expect(out['stage5'].pillars.Viability).toEqual({ evidence: [draft('v')] })   // kept, unscored
    expect(out['stage5'].drivers).toEqual(['x'])
  })

  it('confirming in the browser reaches the database; rejecting marks rather than removes', () => {
    const save = { id: 's1', stage5: { pillars: {
      Desirability: { score: 8, evidence: [draft('a', { source: 'web', confirmedAt: 'now' }), draft('b', { rejectedAt: 'now' })] },
      Viability: { score: 6, evidence: [draft('v')] },
    } } }
    const ev = mergeServerOwned(save, stored)['stage5'].pillars.Desirability.evidence
    expect(ev.find((e: any) => e.id === 'a')).toMatchObject({ source: 'web', confirmedAt: 'now' })
    expect(ev.find((e: any) => e.id === 'b')).toMatchObject({ rejectedAt: 'now' })
  })

  it('changes nothing for a new sprint or one without evidence', () => {
    const item = { id: 'n', title: 't', stage5: { pillars: { Desirability: { score: 7 } } } }
    expect(mergeServerOwned(item, null)).toBe(item)
    expect(mergeServerOwned(item, { id: 'n', stage5: { pillars: { Desirability: { score: 7 } } } })['stage5']).toEqual(item.stage5)
  })
})

describe('schema 4 → 5', () => {
  let tmp: string
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  it('moves validated / parked / dropped from the status into the disposition', () => {
    tmp = mkdtempSync(join(tmpdir(), 'pz-s5-'))
    const file = join(tmp, 'pz.db')
    const v4 = FIELDS.filter((f) => !['disposition', 'pillarCoverage', 'verdictHistory', 'contextWarnings', 'copilotHistory', 'copilotSessions', 'copilotAssumptions', 'projectContext', 'reviewItems', 'reviewSignoff', 'provenance'].includes(f.key))
    const db = new Database(file)
    db.prepare(`CREATE TABLE sprints (${v4.map(columnSql).join(', ')})`).run()
    const ins = db.prepare(`INSERT INTO sprints (id, title, problem_statement, status, stage5_json, schema_version, created_at, updated_at) VALUES (?, 't', 'p', ?, ?, 4, '2026-01-01', '2026-02-02')`)
    ins.run('a', 'validated', '{"pillars":{}}')
    ins.run('b', 'dropped', null)
    ins.run('c', 'complete', '{"pillars":{}}')
    db.close()

    const svc = new SprintService(file)
    try {
      expect(svc.getItem('a')).toMatchObject({ status: 'complete', disposition: { value: 'validated', decidedAt: '2026-02-02' } })
      expect(svc.getItem('b')).toMatchObject({ status: 'partial', disposition: { value: 'dropped' } })
      expect(svc.getItem('c')).toMatchObject({ status: 'complete', disposition: null })
      expect(svc.getItem('a')!['schemaVersion']).toBe(SCHEMA_VERSION)
    } finally { svc.close() }
  })
})
