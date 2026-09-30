/**
 * Approvals pause and resume.
 *
 * The property under test is the suspension itself: between asking and being
 * answered, nothing happens. So the tests assert on a promise that has *not*
 * settled, which is awkward to write and is the only thing worth proving —
 * a service that resolved early and let the caller proceed would pass every
 * test that only checked the eventual value.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../../db.js'
import { createApprovalService, type ApprovalRecord } from '../approvals.js'

let db: Database.Database
let asked: ApprovalRecord[]

/** Resolves to a marker if the promise has not settled within a tick or two. */
async function settledYet<T>(p: Promise<T>): Promise<T | 'pending'> {
  return Promise.race([p, new Promise<'pending'>((r) => setTimeout(() => r('pending'), 25))])
}

beforeEach(() => {
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  asked = []
})

afterEach(() => db.close())

const service = () => createApprovalService({ db, onRequested: (r) => asked.push(r) })

const input = (over: Partial<Parameters<ReturnType<typeof service>['request']>[0]> = {}) => ({
  runId: 'run1', projectId: 'proj1', key: 'npm:install',
  action: 'npm install vite@^8', reason: 'the app needs a bundler', ...over,
})

describe('the pause', () => {
  it('does not settle until somebody decides', async () => {
    const svc = service()
    const p = svc.request(input())
    expect(await settledYet(p)).toBe('pending')
    expect(asked).toHaveLength(1)

    svc.decide(asked[0]!.id, 'allowed_once')
    await expect(p).resolves.toMatchObject({ allowed: true, status: 'allowed_once' })
  })

  it('carries the action and reason to whoever is asked', () => {
    const svc = service()
    void svc.request(input())
    expect(asked[0]).toMatchObject({
      action: 'npm install vite@^8',
      reason: 'the app needs a bundler',
      key: 'npm:install',
      status: 'pending',
    })
  })

  it('reports a denial as an ordinary outcome, not an error', async () => {
    const svc = service()
    const p = svc.request(input())
    svc.decide(asked[0]!.id, 'denied')
    await expect(p).resolves.toMatchObject({ allowed: false, status: 'denied' })
  })

  it('lists what is outstanding, per run', () => {
    const svc = service()
    void svc.request(input())
    void svc.request(input({ runId: 'run2', key: 'npm:ci' }))
    expect(svc.pending()).toHaveLength(2)
    expect(svc.pending('run1')).toHaveLength(1)
    expect(svc.pending('run1')[0]!.key).toBe('npm:install')
  })
})

describe('allow for project', () => {
  it('lets the next identical action through without asking', async () => {
    const svc = service()
    const first = svc.request(input())
    svc.decide(asked[0]!.id, 'allowed_project')
    await expect(first).resolves.toMatchObject({ allowed: true, fromGrant: false })

    asked.length = 0
    const second = await svc.request(input())
    expect(second).toMatchObject({ allowed: true, status: 'allowed_project', fromGrant: true })
    expect(asked, 'nobody should have been asked twice').toHaveLength(0)
  })

  it('still records the granted action, so the log is complete', async () => {
    const svc = service()
    const p = svc.request(input())
    svc.decide(asked[0]!.id, 'allowed_project')
    await p
    await svc.request(input())
    const rows = db.prepare(`SELECT status FROM fcb_approvals ORDER BY created_at`).all() as Array<{ status: string }>
    expect(rows).toHaveLength(2)
    expect(rows[1]!.status).toBe('allowed_project')
  })

  it('does not leak across projects or to a different action', async () => {
    const svc = service()
    const p = svc.request(input())
    svc.decide(asked[0]!.id, 'allowed_project')
    await p

    expect(svc.isGranted('proj1', 'npm:install')).toBe(true)
    expect(svc.isGranted('proj2', 'npm:install')).toBe(false)
    expect(svc.isGranted('proj1', 'npm:uninstall')).toBe(false)
  })

  it('can be revoked', async () => {
    const svc = service()
    const p = svc.request(input())
    svc.decide(asked[0]!.id, 'allowed_project')
    await p
    svc.revoke('proj1', 'npm:install')
    expect(svc.isGranted('proj1', 'npm:install')).toBe(false)
  })
})

describe('cancellation', () => {
  it('settles everything a cancelled run was waiting on', async () => {
    const svc = service()
    const a = svc.request(input())
    const b = svc.request(input({ key: 'npm:ci', action: 'npm ci' }))
    expect(await settledYet(a)).toBe('pending')

    expect(svc.cancelAll('run1')).toBe(2)
    await expect(a).resolves.toMatchObject({ allowed: false, status: 'cancelled' })
    await expect(b).resolves.toMatchObject({ allowed: false, status: 'cancelled' })
  })

  it('does not turn a cancellation into a standing permission', async () => {
    const svc = service()
    const p = svc.request(input())
    svc.cancelAll('run1')
    await p
    expect(svc.isGranted('proj1', 'npm:install')).toBe(false)
  })

  it('leaves another run alone', async () => {
    const svc = service()
    void svc.request(input())
    const other = svc.request(input({ runId: 'run2' }))
    svc.cancelAll('run1')
    expect(await settledYet(other)).toBe('pending')
  })

  it('refuses to decide something already settled', async () => {
    const svc = service()
    const p = svc.request(input())
    const id = asked[0]!.id
    expect(svc.decide(id, 'allowed_once')).toBe(true)
    await p
    expect(svc.decide(id, 'denied')).toBe(false)
    expect(svc.decide('no-such-id', 'denied')).toBe(false)
  })
})
