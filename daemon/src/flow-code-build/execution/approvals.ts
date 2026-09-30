/**
 * The pause where the build asks and waits.
 *
 * `request()` returns a promise that does not settle until somebody decides,
 * which is the whole mechanism: the tool call is suspended inside the agent
 * loop, so there is no window in which the action has been requested and also
 * already happened. Nothing polls, and nothing proceeds optimistically.
 *
 * Three things that look like details and are not:
 *
 *  · A prior "allow for project" grant resolves immediately and still writes a
 *    row, so the run log shows every privileged action, not only the ones that
 *    interrupted somebody.
 *  · `cancelAll` exists because a cancelled run must not leave a promise nobody
 *    will ever settle. A build waiting on a dialog the user has closed would
 *    hold its workspace and its dev servers open indefinitely.
 *  · Denial is an ordinary outcome, not an error condition. The caller gets
 *    `denied` and reports it; it does not retry, and it does not look for
 *    another route to the same action.
 */

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

export type ApprovalDecision = 'allowed_once' | 'allowed_project' | 'denied'
export type ApprovalStatus = 'pending' | ApprovalDecision | 'cancelled'

export interface ApprovalRequestInput {
  runId: string
  projectId: string
  /** Grant identity from commandTiers — `npm:install`, not `npm`. */
  key: string
  /** What will happen, in the user's words: `npm install vite@^8`. */
  action: string
  /** Why the agent says it needs this. Shown on the card verbatim. */
  reason: string
}

export interface ApprovalRecord extends ApprovalRequestInput {
  id: string
  status: ApprovalStatus
  createdAt: string
  decidedAt?: string
}

export interface ApprovalOutcome {
  allowed: boolean
  status: ApprovalStatus
  /** True when it resolved from a standing grant rather than a fresh decision. */
  fromGrant: boolean
  id: string
}

export interface ApprovalService {
  /** Suspends until decided. Resolves immediately if already granted. */
  request(input: ApprovalRequestInput): Promise<ApprovalOutcome>
  /** Settle a pending request. Returns false if the id is unknown or settled. */
  decide(id: string, decision: ApprovalDecision): boolean
  pending(runId?: string): ApprovalRecord[]
  isGranted(projectId: string, key: string): boolean
  /** Revoke a standing grant. */
  revoke(projectId: string, key: string): void
  /** Settle everything outstanding for a run — used on cancel and shutdown. */
  cancelAll(runId: string): number
}

export interface ApprovalServiceOptions {
  db: Database.Database
  /** Called when a request needs a human. The UI turns this into a card. */
  onRequested?: (record: ApprovalRecord) => void
  /** Called whenever a request settles, however it settled. */
  onSettled?: (record: ApprovalRecord) => void
}

const now = (): string => new Date().toISOString()

export function createApprovalService(opts: ApprovalServiceOptions): ApprovalService {
  const { db } = opts
  const waiters = new Map<string, (outcome: ApprovalOutcome) => void>()

  const insert = db.prepare(
    `INSERT INTO fcb_approvals (id, run_id, project_id, key, action, reason, status, created_at, decided_at)
     VALUES (@id, @runId, @projectId, @key, @action, @reason, @status, @createdAt, @decidedAt)`,
  )
  const settle = db.prepare(`UPDATE fcb_approvals SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'`)
  const byId = db.prepare(`SELECT * FROM fcb_approvals WHERE id = ?`)
  const pendingRows = db.prepare(`SELECT * FROM fcb_approvals WHERE status = 'pending' ORDER BY created_at`)
  const pendingForRun = db.prepare(`SELECT * FROM fcb_approvals WHERE status = 'pending' AND run_id = ? ORDER BY created_at`)
  const grantRow = db.prepare(`SELECT 1 FROM fcb_permissions WHERE project_id = ? AND key = ?`)
  const grant = db.prepare(`INSERT OR IGNORE INTO fcb_permissions (project_id, key, granted_at) VALUES (?,?,?)`)
  const ungrant = db.prepare(`DELETE FROM fcb_permissions WHERE project_id = ? AND key = ?`)

  const toRecord = (r: any): ApprovalRecord => ({
    id: r.id,
    runId: r.run_id,
    projectId: r.project_id,
    key: r.key,
    action: r.action,
    reason: r.reason,
    status: r.status,
    createdAt: r.created_at,
    decidedAt: r.decided_at ?? undefined,
  })

  const isGranted = (projectId: string, key: string): boolean => grantRow.get(projectId, key) !== undefined

  const finish = (id: string, status: ApprovalStatus, allowed: boolean, fromGrant: boolean): void => {
    const waiter = waiters.get(id)
    waiters.delete(id)
    const row = byId.get(id)
    if (row && opts.onSettled) opts.onSettled({ ...toRecord(row), status })
    waiter?.({ allowed, status, fromGrant, id })
  }

  return {
    isGranted,

    request(input) {
      const id = randomUUID()
      const createdAt = now()

      if (isGranted(input.projectId, input.key)) {
        // Recorded even though nobody was interrupted — the log is the only
        // place the full set of privileged actions can be reviewed later.
        insert.run({
          ...input, id, status: 'allowed_project', createdAt, decidedAt: createdAt,
        })
        return Promise.resolve({ allowed: true, status: 'allowed_project' as const, fromGrant: true, id })
      }

      insert.run({ ...input, id, status: 'pending', createdAt, decidedAt: null })
      const record: ApprovalRecord = { ...input, id, status: 'pending', createdAt }
      const settled = new Promise<ApprovalOutcome>((resolve) => { waiters.set(id, resolve) })
      opts.onRequested?.(record)
      return settled
    },

    decide(id, decision) {
      const changed = settle.run(decision, now(), id)
      if (changed.changes === 0) return false
      const row: any = byId.get(id)
      if (decision === 'allowed_project' && row) grant.run(row.project_id, row.key, now())
      finish(id, decision, decision !== 'denied', false)
      return true
    },

    pending(runId) {
      const rows = (runId ? pendingForRun.all(runId) : pendingRows.all()) as any[]
      return rows.map(toRecord)
    },

    revoke(projectId, key) {
      ungrant.run(projectId, key)
    },

    cancelAll(runId) {
      const rows = pendingForRun.all(runId) as any[]
      for (const row of rows) {
        settle.run('cancelled', now(), row.id)
        const waiter = waiters.get(row.id)
        waiters.delete(row.id)
        // Cancelled is not allowed. A build resuming later asks again rather
        // than inheriting a decision nobody made.
        waiter?.({ allowed: false, status: 'cancelled', fromGrant: false, id: row.id })
      }
      if (rows.length && opts.onSettled) {
        for (const row of rows) opts.onSettled({ ...toRecord(row), status: 'cancelled' })
      }
      return rows.length
    },
  }
}
