// Telling a Poschi report from a business context file.
//
// One upload button, two documents, different destinations. Before this, the
// context file hit the report door and got back a list of seven missing report
// fields — accurate and useless, because it described what the document was
// not and never mentioned the door it wanted.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyUpload } from '../classify.js'
import { savePoschiContext, loadPoschiContext } from '../../decisions/context.js'
import { RAW_CONTEXT, CHANGE } from '../../decisions/__tests__/fixtures.js'

const REPORT = () => JSON.parse(JSON.stringify({
  schema_version: '1.0',
  report_type: 'weekly_poschi_intelligence_input',
  report_id: 'rep_2026w37',
  generated_at: '2026-09-14T00:00:00.000Z',
  period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
  privacy_level: 'aggregate_only',
  source_system: 'poschi',
  metrics: [],
}))

describe('classifying an upload', () => {
  it('recognises a Poschi report', () => {
    const c = classifyUpload(REPORT())
    expect(c.kind).toBe('report')
  })

  it('recognises a business context file', () => {
    const c = classifyUpload(RAW_CONTEXT())
    expect(c.kind).toBe('context')
    expect(c.matched).toContain('levers')
  })

  it('refuses anything that is not a JSON object', () => {
    for (const x of [null, [], 'text', 42]) {
      const c = classifyUpload(x)
      expect(c.kind, String(x)).toBeNull()
      if (c.kind) return
      expect(c.code).toBe('not_an_object')
    }
  })

  // Naming both destinations is the whole point — the old failure told the
  // reader what their file was not.
  it('names both shapes when it recognises neither', () => {
    const c = classifyUpload({ hello: 'world' })
    expect(c.kind).toBeNull()
    if (c.kind) return
    expect(c.code).toBe('unrecognised')
    expect(c.detail).toContain('report carries')
    expect(c.detail).toContain('context file carries')
  })

  // Picking the closer match would mean validating one document against the
  // other's schema, or writing a report over the business context.
  it('refuses a file carrying both shapes rather than choosing', () => {
    const c = classifyUpload({ ...REPORT(), levers: [], contextId: 'x' })
    expect(c.kind).toBeNull()
    if (c.kind) return
    expect(c.code).toBe('ambiguous')
    expect(c.detail).toContain('separate files')
  })

  // A broken report is still a report. Routing it elsewhere would swap one
  // unhelpful error for another.
  it('still calls a malformed report a report', () => {
    const broken = { report_type: 'weekly', metrics: 'not an array' }
    expect(classifyUpload(broken).kind).toBe('report')
  })
})

describe('saving an uploaded context file', () => {
  let dir: string
  let path: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'poschi-save-'))
    path = join(dir, 'poschi-context.json')
  })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* windows lock */ } })

  it('writes a valid file and reads back as loaded', () => {
    const r = savePoschiContext(RAW_CONTEXT(), path)
    expect(r.ok, r.ok ? '' : JSON.stringify(r)).toBe(true)
    expect(loadPoschiContext(path).state).toBe('loaded')
  })

  it('writes it in the shape the prompt produces, so it can seed the next run', () => {
    savePoschiContext(RAW_CONTEXT(), path)
    const onDisk = JSON.parse(readFileSync(path, 'utf8'))
    expect(onDisk.coverage.repoHistoryReviewedFrom).toBe('2026-03-14')
    expect(onDisk.schemaVersion).toBe('1.1')
  })

  // An upload is a less trusted source than the filesystem, not a more trusted
  // one, so it gets the same gate.
  it('refuses personal data exactly as a file on disk would', () => {
    const r = savePoschiContext(RAW_CONTEXT({
      constraints: [{ id: 'c', description: 'Ask aisha@salon.example first.', source: '', note: '' }],
    }), path)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.state).toBe('refused')
    // And nothing was written.
    expect(loadPoschiContext(path).state).toBe('absent')
  })

  it('refuses a schema version it does not read, and writes nothing', () => {
    const r = savePoschiContext(RAW_CONTEXT({ schemaVersion: '2.0' }), path)
    expect(r.ok).toBe(false)
    expect(loadPoschiContext(path).state).toBe('absent')
  })

  // A change from four months ago is what makes a current movement
  // interpretable. An upload must not be able to shorten the history.
  it('keeps changes the uploaded file does not mention', () => {
    savePoschiContext(RAW_CONTEXT({
      changes: [CHANGE({ changeId: 'old_one', date: '2026-05-01', what: 'An older change.' })],
    }), path)

    const r = savePoschiContext(RAW_CONTEXT({
      changes: [CHANGE({ changeId: 'new_one', date: '2026-09-02', what: 'A newer change.' })],
    }), path)

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.changesKept).toBe(1)
    expect(r.changesAdded).toBe(1)

    const loaded = loadPoschiContext(path)
    expect(loaded.state).toBe('loaded')
    if (loaded.state !== 'loaded') return
    expect(loaded.context.changes.map((c) => c.changeId).sort()).toEqual(['new_one', 'old_one'])
  })

  it('lets a re-uploaded change update itself, so corrections land', () => {
    savePoschiContext(RAW_CONTEXT({ changes: [CHANGE({ changeId: 'c1', outcome: null })] }), path)
    savePoschiContext(RAW_CONTEXT({
      changes: [CHANGE({ changeId: 'c1', outcome: 'Activation fell 19 points.' })],
    }), path)

    const loaded = loadPoschiContext(path)
    if (loaded.state !== 'loaded') throw new Error('not loaded')
    expect(loaded.context.changes).toHaveLength(1)
    expect(loaded.context.changes[0]!.outcome).toBe('Activation fell 19 points.')
  })

  it('surfaces the warnings rather than swallowing them', () => {
    const r = savePoschiContext(RAW_CONTEXT({
      changes: [CHANGE({ levers: ['ghost'] })],
    }), path)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.warnings.join(' ')).toContain('ghost')
  })

  it('does not lose the existing file when the upload is refused', () => {
    savePoschiContext(RAW_CONTEXT(), path)
    const before = readFileSync(path, 'utf8')
    savePoschiContext({ nonsense: true }, path)
    expect(readFileSync(path, 'utf8')).toBe(before)
  })
})
