// The whole point of this scheduler is that restarting the daemon does not
// reset the clock. These tests simulate restarts by building a second
// scheduler over the same state file — which is exactly what a restart is.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DurableScheduler } from '../schedule.js'

const HOUR = 3600_000
const DAY = 24 * HOUR

describe('DurableScheduler', () => {
  let dir: string
  let statePath: string
  let clock: number

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sched-'))
    statePath = join(dir, 'schedules.json')
    clock = Date.parse('2026-08-12T09:00:00.000Z')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const make = () => new DurableScheduler(statePath, { now: () => clock })

  it('runs a job that has never run', async () => {
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, run: async () => { runs++ } })
    await s.tick()
    expect(runs).toBe(1)
  })

  it('does not re-run a job before its interval is up', async () => {
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, run: async () => { runs++ } })
    await s.tick()
    clock += 6 * HOUR
    await s.tick()
    expect(runs).toBe(1)
  })

  it('runs again once the interval has elapsed', async () => {
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, run: async () => { runs++ } })
    await s.tick()
    clock += DAY + 1000
    await s.tick()
    expect(runs).toBe(2)
  })

  // The regression this file exists for. A weekly setInterval restarted on day
  // six waits another seven days; a persisted clock does not.
  it('keeps its clock across a restart', async () => {
    const a = make()
    let runs = 0
    a.register({ id: 'weekly', intervalMs: 7 * DAY, run: async () => { runs++ } })
    await a.tick()
    expect(runs).toBe(1)

    // Six days pass, then the daemon restarts.
    clock += 6 * DAY
    const b = make()
    b.register({ id: 'weekly', intervalMs: 7 * DAY, run: async () => { runs++ } })
    await b.tick()
    expect(runs).toBe(1)          // still not due — the restart changed nothing

    clock += 2 * DAY
    await b.tick()
    expect(runs).toBe(2)          // due on day eight, as it should be
  })

  it('runs a job that fell due while the daemon was down', async () => {
    const a = make()
    let runs = 0
    a.register({ id: 'weekly', intervalMs: 7 * DAY, run: async () => { runs++ } })
    await a.tick()

    clock += 30 * DAY             // daemon was off for a month
    const b = make()
    b.register({ id: 'weekly', intervalMs: 7 * DAY, run: async () => { runs++ } })
    await b.tick()
    expect(runs).toBe(2)
  })

  it('holds every job back until its boot delay has passed', async () => {
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, bootDelayMs: 90_000, run: async () => { runs++ } })
    s.start()
    await s.tick()
    expect(runs).toBe(0)
    clock += 91_000
    await s.tick()
    expect(runs).toBe(1)
    s.stop()
  })

  it('records a failure and backs off instead of retrying every tick', async () => {
    const s = make()
    let attempts = 0
    s.register({ id: 'bad', intervalMs: DAY, run: async () => { attempts++; throw new Error('nope') } })
    await s.tick()
    clock += HOUR
    await s.tick()
    expect(attempts).toBe(1)
    const st = s.status()[0]!
    expect(st.failures).toBe(1)
    expect(st.lastError).toMatch(/nope/)
    expect(st.lastOkAt).toBeNull()
  })

  // Found live: PowerShell's Out-File writes UTF-8 with a BOM, JSON.parse
  // rejected it, and every schedule silently reset to "never run".
  it('reads a state file written with a UTF-8 BOM', async () => {
    writeFileSync(statePath, '﻿' + JSON.stringify({
      j: { lastRunAt: new Date(clock).toISOString(), lastOkAt: null, lastError: null, runs: 1, failures: 0 },
    }), 'utf8')
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, run: async () => { runs++ } })
    await s.tick()
    expect(runs).toBe(0)          // the stored run was honoured, not discarded
  })

  it('treats an unreadable state file as nothing having run', async () => {
    writeFileSync(statePath, '{ this is not json', 'utf8')
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, run: async () => { runs++ } })
    await s.tick()
    expect(runs).toBe(1)
  })

  // A hand-edited file or a clock change must not wedge a job forever.
  it('recovers when the stored timestamp is in the future', async () => {
    writeFileSync(statePath, JSON.stringify({
      j: { lastRunAt: new Date(clock + 400 * DAY).toISOString(), lastOkAt: null, lastError: null, runs: 1, failures: 0 },
    }), 'utf8')
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, run: async () => { runs++ } })
    await s.tick()
    expect(runs).toBe(1)
  })

  it('reports when each job is next due', async () => {
    const s = make()
    s.register({ id: 'j', intervalMs: DAY, run: async () => {} })
    expect(s.status()[0]!.nextDueAt).toBeNull()
    await s.tick()
    expect(s.status()[0]!.nextDueAt).toBe(new Date(clock + DAY).toISOString())
  })

  it('counts a manual run against the schedule', async () => {
    const s = make()
    let runs = 0
    s.register({ id: 'j', intervalMs: DAY, run: async () => { runs++ } })
    await s.runNow('j')
    await s.tick()
    expect(runs).toBe(1)          // the manual run satisfied the interval
  })

  it('refuses duplicate job ids', () => {
    const s = make()
    s.register({ id: 'j', intervalMs: DAY, run: async () => {} })
    expect(() => s.register({ id: 'j', intervalMs: DAY, run: async () => {} })).toThrow(/duplicate/)
  })
})
