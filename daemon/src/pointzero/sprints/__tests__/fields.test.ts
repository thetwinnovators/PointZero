// Every sprint field survives a save and a load (PRD FR-15), and the field
// table, the database and the route allowlist cannot disagree.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from '../../sqlite.js'
import { FIELDS, FIELD_KEYS, SCHEMA_VERSION, columnSql } from '../fields.js'
import { SprintService } from '../service.js'

/** A distinct, non-default value for every field, by kind. */
function sample(): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of FIELDS) {
    switch (f.kind) {
      case 'text': out[f.key] = `${f.key} — Café ☕ 東京`; break
      case 'int':  out[f.key] = f.key === 'schemaVersion' ? SCHEMA_VERSION : 7; break
      case 'real': out[f.key] = 61.5; break
      case 'bool': out[f.key] = true; break
      case 'json': out[f.key] = { field: f.key, nested: [1, 'two', { three: null }] }; break
      case 'now':  out[f.key] = '2026-11-01T09:00:00.000Z'; break
    }
  }
  out['status'] = 'complete'
  return out
}

let tmp: string, svc: SprintService
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'pz-fields-')); svc = new SprintService(join(tmp, 'pz.db')) })
afterEach(() => { svc.close(); rmSync(tmp, { recursive: true, force: true }) })

describe('sprint fields', () => {
  it('every field round-trips through save and load', () => {
    const item = sample()
    const back = svc.upsertItem(item as never)
    for (const f of FIELDS) {
      if (f.key === 'updatedAt') continue  // set by the server on every write
      expect(back[f.key], f.key).toEqual(item[f.key])
    }
  })

  it('created_at keeps its first value; updated_at moves', () => {
    const item = sample()
    svc.upsertItem(item as never)
    const again = svc.upsertItem({ ...item, createdAt: '2030-01-01T00:00:00.000Z', title: 'changed' } as never)
    expect(again['createdAt']).toBe('2026-11-01T09:00:00.000Z')
    expect(again['title']).toBe('changed')
    expect(again['updatedAt']).not.toBe('2026-11-01T09:00:00.000Z')
  })

  it('missing optional fields read back as their empty values', () => {
    const back = svc.upsertItem({ id: 'x', title: 't', problemStatement: 'p' })
    expect(back).toMatchObject({ status: 'draft', assumptions: [], stageErrors: {}, stage1: null, buildKit: null, deepResearchEnabled: false, schemaVersion: SCHEMA_VERSION })
    // Schema 11: a project saved without a mode is an idea (every project before D1 is).
    expect(back).toMatchObject({ projectMode: 'idea', interviewAnswers: [], clientProfile: null, knownUnknown: {}, anonymize: null, hypotheses: [], hypothesisRuns: [], businessModel: [], operationsMap: [], stakeholders: [], intents: [], valueProposition: [], discoveryRuns: [], personas: [], journeys: [], uxFindings: [], researchPlan: [], uxSource: null })
  })

  it('the database has exactly one column per field', () => {
    const cols = (svc.db.prepare(`PRAGMA table_info(sprints)`).all() as Array<{ name: string }>).map((c) => c.name).sort()
    expect(cols).toEqual(FIELDS.map((f) => f.column).sort())
  })

  it('keys and columns are unique', () => {
    expect(new Set(FIELDS.map((f) => f.key)).size).toBe(FIELDS.length)
    expect(new Set(FIELDS.map((f) => f.column)).size).toBe(FIELDS.length)
    expect(FIELD_KEYS.size).toBe(FIELDS.length)
  })

  it('a schema 3 database upgrades to the current schema: research columns added, data kept, version raised', () => {
    svc.close()
    const path = join(tmp, 'v3.db')
    const old = new Database(path)
    const v3 = FIELDS.filter((f) => !f.column.startsWith('research_'))
    old.prepare(`CREATE TABLE sprints (${v3.map(columnSql).join(', ')})`).run()
    old.prepare(`INSERT INTO sprints (id, title, problem_statement, status, created_at, updated_at, schema_version)
      VALUES ('old', 'Old sprint', 'p', 'complete', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 3)`).run()
    old.close()
    svc = new SprintService(path)
    const it = svc.getItem('old')!
    expect(it).toMatchObject({ title: 'Old sprint', status: 'complete', schemaVersion: SCHEMA_VERSION, researchRuns: [], researchRaw: {}, researchSettings: null, disposition: null, pillarCoverage: null, verdictHistory: [], contextWarnings: {}, copilotHistory: [], copilotSessions: [], copilotAssumptions: [], projectContext: null, reviewItems: [], reviewSignoff: null, provenance: {} })
  })

  it('a schema 14 database upgrades to the current schema: the project type comes from the mode, the start fields are empty', () => {
    svc.close()
    const path = join(tmp, 'v14.db')
    const old = new Database(path)
    const v14 = FIELDS.filter((f) => !['project_type', 'intake_answers_json', 'desired_outputs_json', 'path_plan_json'].includes(f.column))
    old.prepare(`CREATE TABLE sprints (${v14.map(columnSql).join(', ')})`).run()
    const ins = old.prepare(`INSERT INTO sprints (id, title, problem_statement, status, project_mode, created_at, updated_at, schema_version)
      VALUES (?, 't', 'p', 'draft', ?, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', 14)`)
    ins.run('c', 'client_discovery')
    ins.run('i', 'idea')
    old.close()
    svc = new SprintService(path)
    expect(svc.getItem('c')).toMatchObject({ projectMode: 'client_discovery', projectType: 'client', intakeAnswers: {}, desiredOutputs: [], schemaVersion: SCHEMA_VERSION, pathPlan: null })
    expect(svc.getItem('i')).toMatchObject({ projectMode: 'idea', projectType: 'idea' })
  })

  it('an older database gains columns added to FIELDS since', () => {
    svc.db.prepare(`ALTER TABLE sprints DROP COLUMN intent_discovery`).run()
    svc.close()
    svc = new SprintService(join(tmp, 'pz.db'))
    const back = svc.upsertItem({ id: 'y', title: 't', problemStatement: 'p', intentDiscovery: '## kept' })
    expect(back['intentDiscovery']).toBe('## kept')
  })
})
