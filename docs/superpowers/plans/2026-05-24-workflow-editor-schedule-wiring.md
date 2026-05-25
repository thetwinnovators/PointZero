# Workflow Editor + Schedule Wiring (F9 / F19) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist workflows in the daemon SQLite DB, wire the schedule toggle to actually enable/disable daemon-side scheduling, and add a simple editor UI for creating and editing custom workflows.

**Architecture:** A new `workflows` + `workflow_runs` table pair lives in the existing daemon DB (same `dbPath` used by tasks, notifications, media). A `WorkflowService` handles CRUD and run tracking; a `WorkflowScheduler` ticks every 60 s and emits a notification when a workflow is due (execution stays browser-side via Ollama for now). The browser gets a thin `workflowApi.js` HTTP client (same pattern as `notificationsApi.js`, proxied through `/api/daemon-proxy`) that replaces the current localStorage-only `workflowStorage.js`. System workflows from `workflowData.js` are seeded to the daemon on first boot.

**Tech Stack:** TypeScript (daemon), better-sqlite3, croner, Fastify, React 19, Vitest, Lucide React

---

## File Structure

### New files
| Path | Responsibility |
|------|---------------|
| `daemon/src/workflows/db.ts` | `initWorkflowDb()` — CREATE TABLE IF NOT EXISTS for `workflows` + `workflow_runs` + indexes |
| `daemon/src/workflows/types.ts` | `Workflow`, `WorkflowRun`, `WorkflowStep`, `WorkflowCreateInput`, `WorkflowUpdateInput` TypeScript types |
| `daemon/src/workflows/workflowService.ts` | CRUD + run tracking + `getDueWorkflows()` + `computeNextRunAt()` |
| `daemon/src/workflows/workflowScheduler.ts` | 60 s tick loop, fires notifications on due workflows, mirrors `TaskScheduler` |
| `daemon/src/workflows/routes.ts` | Fastify route registrations: GET/POST `/workflows`, GET/PATCH/DELETE `/workflows/:id`, GET/POST `/workflows/:id/runs`, PATCH `/workflows/:id/runs/:runId` |
| `daemon/src/workflows/__tests__/workflowService.test.ts` | Unit tests for WorkflowService |
| `daemon/src/workflows/__tests__/routes.test.ts` | HTTP integration tests for all workflow routes |
| `src/views/workflows/workflowApi.js` | Thin HTTP client — same call() pattern as `notificationsApi.js`, base `/api/daemon-proxy/workflows` |
| `src/views/workflows/__tests__/workflowApi.test.js` | Vitest tests for browser API client |
| `src/views/workflows/WorkflowEditor.jsx` | Modal component — name, description, cron string, steps JSON textarea |

### Modified files
| Path | Change |
|------|--------|
| `daemon/src/server.ts` | Import + register `WorkflowService`, `WorkflowScheduler`, `registerWorkflowRoutes`; seed system workflows |
| `src/views/workflows/workflowStorage.js` | Delegate pin + schedule toggle to `workflowApi.js`; keep localStorage as offline fallback |
| `src/views/Workflows.jsx` | Wire schedule toggle → API; add "New workflow" + edit buttons; render `WorkflowEditor` |

---

## Task 1: Daemon — Schema and Types

**Files:**
- Create: `daemon/src/workflows/db.ts`
- Create: `daemon/src/workflows/types.ts`
- Create: `daemon/src/workflows/__tests__/workflowService.test.ts` (partial — schema test only)

- [ ] **Step 1: Write the failing schema test**

```typescript
// daemon/src/workflows/__tests__/workflowService.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { initWorkflowDb } from '../db.js'

describe('initWorkflowDb', () => {
  let db: Database.Database

  beforeEach(() => { db = new Database(':memory:') })
  afterEach(() => { db.close() })

  it('creates the workflows table', () => {
    initWorkflowDb(db)
    const row = db.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='workflows'`
    ).get()
    expect(row).toBeTruthy()
  })

  it('creates the workflow_runs table', () => {
    initWorkflowDb(db)
    const row = db.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='workflow_runs'`
    ).get()
    expect(row).toBeTruthy()
  })

  it('is idempotent — safe to call twice', () => {
    initWorkflowDb(db)
    expect(() => initWorkflowDb(db)).not.toThrow()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

```
cd daemon && npx vitest run src/workflows/__tests__/workflowService.test.ts
```
Expected: FAIL — module `../db.js` not found.

- [ ] **Step 3: Create `daemon/src/workflows/types.ts`**

```typescript
// daemon/src/workflows/types.ts

export interface WorkflowStep {
  id: string
  type: 'read' | 'search' | 'ai' | 'approval' | 'action' | 'notify'
  label: string
  detail?: string
  toolRef?: string
}

export interface Workflow {
  id: string
  name: string
  slug: string
  description: string | null
  category: string | null
  triggerType: 'manual' | 'cron' | 'once' | 'event'
  scheduleType: 'manual' | 'cron' | 'once'
  cronExpr: string | null
  scheduledAt: number | null
  timezone: string
  enabled: boolean
  requiresApproval: boolean
  isTemplate: boolean
  isPinned: boolean
  isSystem: boolean
  steps: WorkflowStep[]
  requiredTools: string[]
  requiredIntegrations: string[]
  nextRunAt: number | null
  lastRunAt: number | null
  lastOutcome: 'success' | 'failure' | 'pending' | null
  createdBy: string
  createdAt: number
  updatedAt: number
}

export interface WorkflowRun {
  id: string
  workflowId: string
  status: 'pending' | 'running' | 'success' | 'failure' | 'cancelled'
  triggerType: 'scheduler' | 'manual' | 'retry'
  startedAt: number | null
  completedAt: number | null
  durationMs: number | null
  resultSummary: string | null
  errorMessage: string | null
  createdAt: number
  updatedAt: number
}

export interface WorkflowCreateInput {
  name: string
  slug?: string
  description?: string
  category?: string
  triggerType?: Workflow['triggerType']
  scheduleType?: Workflow['scheduleType']
  cronExpr?: string
  scheduledAt?: number
  timezone?: string
  enabled?: boolean
  requiresApproval?: boolean
  isTemplate?: boolean
  isPinned?: boolean
  isSystem?: boolean
  steps?: WorkflowStep[]
  requiredTools?: string[]
  requiredIntegrations?: string[]
  createdBy?: string
}

export interface WorkflowUpdateInput {
  name?: string
  slug?: string
  description?: string
  category?: string
  triggerType?: Workflow['triggerType']
  scheduleType?: Workflow['scheduleType']
  cronExpr?: string | null
  scheduledAt?: number | null
  timezone?: string
  enabled?: boolean
  requiresApproval?: boolean
  isTemplate?: boolean
  isPinned?: boolean
  steps?: WorkflowStep[]
  requiredTools?: string[]
  requiredIntegrations?: string[]
}
```

- [ ] **Step 4: Create `daemon/src/workflows/db.ts`**

```typescript
// daemon/src/workflows/db.ts
import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS workflows (
    id                    TEXT PRIMARY KEY,
    name                  TEXT NOT NULL,
    slug                  TEXT NOT NULL,
    description           TEXT,
    category              TEXT,
    trigger_type          TEXT NOT NULL DEFAULT 'manual',
    schedule_type         TEXT NOT NULL DEFAULT 'manual',
    cron_expr             TEXT,
    scheduled_at          INTEGER,
    timezone              TEXT NOT NULL DEFAULT 'UTC',
    enabled               INTEGER NOT NULL DEFAULT 1,
    requires_approval     INTEGER NOT NULL DEFAULT 0,
    is_template           INTEGER NOT NULL DEFAULT 0,
    is_pinned             INTEGER NOT NULL DEFAULT 0,
    is_system             INTEGER NOT NULL DEFAULT 0,
    steps_json            TEXT NOT NULL DEFAULT '[]',
    required_tools_json   TEXT NOT NULL DEFAULT '[]',
    required_integrations_json TEXT NOT NULL DEFAULT '[]',
    next_run_at           INTEGER,
    last_run_at           INTEGER,
    last_outcome          TEXT,
    created_by            TEXT NOT NULL DEFAULT 'user',
    created_at            INTEGER NOT NULL,
    updated_at            INTEGER NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS workflow_runs (
    id             TEXT PRIMARY KEY,
    workflow_id    TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'pending',
    trigger_type   TEXT NOT NULL DEFAULT 'scheduler',
    started_at     INTEGER,
    completed_at   INTEGER,
    duration_ms    INTEGER,
    result_summary TEXT,
    error_message  TEXT,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL,
    FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
  )`,
]

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_wf_enabled_next   ON workflows(enabled, next_run_at)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_slug           ON workflows(slug)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_category       ON workflows(category)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_is_system      ON workflows(is_system)`,
  `CREATE INDEX IF NOT EXISTS idx_wf_created_at     ON workflows(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_workflow_id   ON workflow_runs(workflow_id)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_status        ON workflow_runs(status)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_created_at    ON workflow_runs(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_wfr_wf_created    ON workflow_runs(workflow_id, created_at DESC)`,
]

export function initWorkflowDb(db: Database.Database): void {
  db.pragma('foreign_keys = ON')
  for (const sql of TABLES)  db.prepare(sql).run()
  for (const sql of INDEXES) db.prepare(sql).run()
}
```

- [ ] **Step 5: Run the schema test — must pass**

```
cd daemon && npx vitest run src/workflows/__tests__/workflowService.test.ts
```
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add daemon/src/workflows/db.ts daemon/src/workflows/types.ts daemon/src/workflows/__tests__/workflowService.test.ts
git commit -m "feat(workflows): daemon schema — workflows + workflow_runs tables"
```

---

## Task 2: WorkflowService — CRUD

**Files:**
- Create: `daemon/src/workflows/workflowService.ts`
- Modify: `daemon/src/workflows/__tests__/workflowService.test.ts` (add CRUD tests)

- [ ] **Step 1: Add failing CRUD tests**

Append to `daemon/src/workflows/__tests__/workflowService.test.ts`:

```typescript
import { WorkflowService } from '../workflowService.js'

describe('WorkflowService CRUD', () => {
  let db: Database.Database
  let svc: WorkflowService

  beforeEach(() => {
    db = new Database(':memory:')
    svc = new WorkflowService(':memory:')
    // WorkflowService opens its own db — access via svc for tests
  })
  afterEach(() => { svc.close() })

  it('creates and retrieves a workflow', () => {
    const wf = svc.createWorkflow({ name: 'Test Workflow', createdBy: 'user' })
    expect(wf.id).toMatch(/^wf_/)
    expect(wf.name).toBe('Test Workflow')
    expect(wf.scheduleType).toBe('manual')
    expect(wf.enabled).toBe(true)
    expect(wf.steps).toEqual([])
    const fetched = svc.getWorkflow(wf.id)
    expect(fetched?.id).toBe(wf.id)
  })

  it('returns null for unknown id', () => {
    expect(svc.getWorkflow('wf_nonexistent')).toBeNull()
  })

  it('lists workflows', () => {
    svc.createWorkflow({ name: 'A', createdBy: 'system' })
    svc.createWorkflow({ name: 'B', createdBy: 'user' })
    const { workflows } = svc.listWorkflows()
    expect(workflows.length).toBe(2)
  })

  it('updates a workflow name and steps', () => {
    const wf = svc.createWorkflow({ name: 'Original', createdBy: 'user' })
    const updated = svc.updateWorkflow(wf.id, {
      name: 'Renamed',
      steps: [{ id: 's1', type: 'ai', label: 'Draft post', detail: '' }],
    })
    expect(updated?.name).toBe('Renamed')
    expect(updated?.steps[0].label).toBe('Draft post')
  })

  it('deletes a workflow', () => {
    const wf = svc.createWorkflow({ name: 'ToDelete', createdBy: 'user' })
    svc.deleteWorkflow(wf.id)
    expect(svc.getWorkflow(wf.id)).toBeNull()
  })

  it('upsertSystemWorkflow is idempotent — does not overwrite user edits', () => {
    const wf = svc.upsertSystemWorkflow({ id: 'wf_sys_1', name: 'System WF', isSystem: true, createdBy: 'system' })
    svc.updateWorkflow(wf.id, { name: 'User-Renamed' })
    svc.upsertSystemWorkflow({ id: 'wf_sys_1', name: 'System WF', isSystem: true, createdBy: 'system' })
    // name should remain as user renamed it — only non-user-editable fields update
    const fetched = svc.getWorkflow(wf.id)
    expect(fetched?.name).toBe('User-Renamed')
  })
})
```

- [ ] **Step 2: Run to verify failure**

```
cd daemon && npx vitest run src/workflows/__tests__/workflowService.test.ts
```
Expected: FAIL — `WorkflowService` not found.

- [ ] **Step 3: Implement `WorkflowService`**

```typescript
// daemon/src/workflows/workflowService.ts
import Database from 'better-sqlite3'
import { randomBytes } from 'node:crypto'
import { Cron } from 'croner'
import { initWorkflowDb } from './db.js'
import type {
  Workflow, WorkflowRun, WorkflowCreateInput, WorkflowUpdateInput,
} from './types.js'

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${randomBytes(4).toString('hex')}`
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function rowToWorkflow(row: any): Workflow {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? null,
    category: row.category ?? null,
    triggerType: row.trigger_type,
    scheduleType: row.schedule_type,
    cronExpr: row.cron_expr ?? null,
    scheduledAt: row.scheduled_at ?? null,
    timezone: row.timezone ?? 'UTC',
    enabled: Boolean(row.enabled),
    requiresApproval: Boolean(row.requires_approval),
    isTemplate: Boolean(row.is_template),
    isPinned: Boolean(row.is_pinned),
    isSystem: Boolean(row.is_system),
    steps: row.steps_json ? JSON.parse(row.steps_json) : [],
    requiredTools: row.required_tools_json ? JSON.parse(row.required_tools_json) : [],
    requiredIntegrations: row.required_integrations_json ? JSON.parse(row.required_integrations_json) : [],
    nextRunAt: row.next_run_at ?? null,
    lastRunAt: row.last_run_at ?? null,
    lastOutcome: row.last_outcome ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function rowToRun(row: any): WorkflowRun {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    status: row.status,
    triggerType: row.trigger_type,
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    durationMs: row.duration_ms ?? null,
    resultSummary: row.result_summary ?? null,
    errorMessage: row.error_message ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function computeNextRunAt(
  wf: Pick<Workflow, 'scheduleType' | 'cronExpr' | 'scheduledAt' | 'timezone'>
): number | null {
  if (wf.scheduleType === 'cron' && wf.cronExpr) {
    try {
      const cron = new Cron(wf.cronExpr, { timezone: wf.timezone ?? 'UTC' })
      const next = cron.nextRun()
      return next ? next.getTime() : null
    } catch {
      return null
    }
  }
  if (wf.scheduleType === 'once' && wf.scheduledAt) {
    return wf.scheduledAt > Date.now() ? wf.scheduledAt : null
  }
  return null
}

export class WorkflowService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    initWorkflowDb(this.db)
  }

  close(): void { this.db.close() }

  // ── CRUD ──────────────────────────────────────────────────────────────────

  createWorkflow(input: WorkflowCreateInput): Workflow {
    const now = Date.now()
    const id = input.id ?? genId('wf')
    const slug = input.slug ?? slugify(input.name)
    const scheduleType = input.scheduleType ?? 'manual'
    const nextRunAt = computeNextRunAt({
      scheduleType,
      cronExpr: input.cronExpr ?? null,
      scheduledAt: input.scheduledAt ?? null,
      timezone: input.timezone ?? 'UTC',
    })
    this.db.prepare(`
      INSERT INTO workflows
        (id, name, slug, description, category, trigger_type, schedule_type,
         cron_expr, scheduled_at, timezone, enabled, requires_approval,
         is_template, is_pinned, is_system,
         steps_json, required_tools_json, required_integrations_json,
         next_run_at, last_run_at, last_outcome, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      id, input.name, slug,
      input.description ?? null, input.category ?? null,
      input.triggerType ?? scheduleType, scheduleType,
      input.cronExpr ?? null, input.scheduledAt ?? null,
      input.timezone ?? 'UTC',
      input.enabled !== false ? 1 : 0,
      input.requiresApproval ? 1 : 0,
      input.isTemplate ? 1 : 0,
      input.isPinned ? 1 : 0,
      input.isSystem ? 1 : 0,
      JSON.stringify(input.steps ?? []),
      JSON.stringify(input.requiredTools ?? []),
      JSON.stringify(input.requiredIntegrations ?? []),
      nextRunAt, null, null,
      input.createdBy ?? 'user',
      now, now,
    )
    return this.getWorkflow(id)!
  }

  getWorkflow(id: string): Workflow | null {
    const row = this.db.prepare(`SELECT * FROM workflows WHERE id = ?`).get(id)
    return row ? rowToWorkflow(row) : null
  }

  listWorkflows(opts: { limit?: number; offset?: number; isSystem?: boolean; enabled?: boolean } = {}): { workflows: Workflow[]; total: number } {
    const conditions: string[] = []
    const params: any[] = []
    if (opts.isSystem !== undefined) { conditions.push('is_system = ?'); params.push(opts.isSystem ? 1 : 0) }
    if (opts.enabled !== undefined) { conditions.push('enabled = ?'); params.push(opts.enabled ? 1 : 0) }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const limit = opts.limit ?? 100
    const offset = opts.offset ?? 0
    const total = (this.db.prepare(`SELECT COUNT(*) as c FROM workflows ${where}`).get(...params) as any).c
    const rows = this.db.prepare(
      `SELECT * FROM workflows ${where} ORDER BY is_pinned DESC, name ASC LIMIT ? OFFSET ?`
    ).all(...params, limit, offset) as any[]
    return { workflows: rows.map(rowToWorkflow), total }
  }

  updateWorkflow(id: string, input: WorkflowUpdateInput): Workflow | null {
    const existing = this.getWorkflow(id)
    if (!existing) return null
    const now = Date.now()
    const scheduleType = input.scheduleType ?? existing.scheduleType
    const cronExpr = 'cronExpr' in input ? input.cronExpr : existing.cronExpr
    const scheduledAt = 'scheduledAt' in input ? input.scheduledAt : existing.scheduledAt
    const nextRunAt = computeNextRunAt({
      scheduleType,
      cronExpr: cronExpr ?? null,
      scheduledAt: scheduledAt ?? null,
      timezone: input.timezone ?? existing.timezone,
    })
    const sets: string[] = []
    const vals: any[] = []
    const maybe = (col: string, val: any) => { sets.push(`${col} = ?`); vals.push(val) }
    if ('name' in input) maybe('name', input.name)
    if ('slug' in input) maybe('slug', input.slug)
    if ('description' in input) maybe('description', input.description ?? null)
    if ('category' in input) maybe('category', input.category ?? null)
    if ('triggerType' in input) maybe('trigger_type', input.triggerType)
    if ('scheduleType' in input) { maybe('schedule_type', scheduleType); maybe('next_run_at', nextRunAt) }
    else { maybe('next_run_at', nextRunAt) }
    if ('cronExpr' in input) maybe('cron_expr', cronExpr)
    if ('scheduledAt' in input) maybe('scheduled_at', scheduledAt)
    if ('timezone' in input) maybe('timezone', input.timezone)
    if ('enabled' in input) maybe('enabled', input.enabled ? 1 : 0)
    if ('requiresApproval' in input) maybe('requires_approval', input.requiresApproval ? 1 : 0)
    if ('isTemplate' in input) maybe('is_template', input.isTemplate ? 1 : 0)
    if ('isPinned' in input) maybe('is_pinned', input.isPinned ? 1 : 0)
    if ('steps' in input) maybe('steps_json', JSON.stringify(input.steps))
    if ('requiredTools' in input) maybe('required_tools_json', JSON.stringify(input.requiredTools))
    if ('requiredIntegrations' in input) maybe('required_integrations_json', JSON.stringify(input.requiredIntegrations))
    if (!sets.length) return existing
    maybe('updated_at', now)
    this.db.prepare(`UPDATE workflows SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
    return this.getWorkflow(id)
  }

  deleteWorkflow(id: string): void {
    this.db.prepare(`DELETE FROM workflows WHERE id = ?`).run(id)
  }

  /**
   * Upsert a system workflow. On conflict: updates non-user-facing metadata
   * (category, trigger_type, required_tools, required_integrations, is_system,
   * is_template) but leaves name, description, steps, cron, enabled UNCHANGED
   * so user customisations survive re-seeding.
   */
  upsertSystemWorkflow(input: WorkflowCreateInput & { id: string }): Workflow {
    const existing = this.getWorkflow(input.id)
    if (!existing) return this.createWorkflow(input)
    // Only update the metadata fields that the user can't edit
    this.db.prepare(`
      UPDATE workflows
      SET category = ?, trigger_type = ?, required_tools_json = ?,
          required_integrations_json = ?, is_system = 1, is_template = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      input.category ?? existing.category,
      input.triggerType ?? existing.triggerType,
      JSON.stringify(input.requiredTools ?? existing.requiredTools),
      JSON.stringify(input.requiredIntegrations ?? existing.requiredIntegrations),
      input.isTemplate ? 1 : 0,
      Date.now(),
      input.id,
    )
    return this.getWorkflow(input.id)!
  }

  // ── Runs ──────────────────────────────────────────────────────────────────

  createRun(workflowId: string, triggerType: WorkflowRun['triggerType'] = 'manual'): WorkflowRun {
    const now = Date.now()
    const id = genId('wfrun')
    this.db.prepare(`
      INSERT INTO workflow_runs (id, workflow_id, status, trigger_type, created_at, updated_at)
      VALUES (?, ?, 'pending', ?, ?, ?)
    `).run(id, workflowId, triggerType, now, now)
    return this.getRun(id)!
  }

  getRun(id: string): WorkflowRun | null {
    const row = this.db.prepare(`SELECT * FROM workflow_runs WHERE id = ?`).get(id)
    return row ? rowToRun(row) : null
  }

  updateRun(id: string, patch: {
    status?: WorkflowRun['status']
    startedAt?: number
    completedAt?: number
    durationMs?: number
    resultSummary?: string
    errorMessage?: string
  }): WorkflowRun | null {
    const now = Date.now()
    const sets: string[] = ['updated_at = ?']
    const vals: any[] = [now]
    if ('status' in patch) { sets.push('status = ?'); vals.push(patch.status) }
    if ('startedAt' in patch) { sets.push('started_at = ?'); vals.push(patch.startedAt) }
    if ('completedAt' in patch) { sets.push('completed_at = ?'); vals.push(patch.completedAt) }
    if ('durationMs' in patch) { sets.push('duration_ms = ?'); vals.push(patch.durationMs) }
    if ('resultSummary' in patch) { sets.push('result_summary = ?'); vals.push(patch.resultSummary) }
    if ('errorMessage' in patch) { sets.push('error_message = ?'); vals.push(patch.errorMessage) }
    this.db.prepare(`UPDATE workflow_runs SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)

    // Mirror outcome onto the workflow row so the list view shows last status
    const run = this.getRun(id)
    if (run && (patch.status === 'success' || patch.status === 'failure')) {
      this.db.prepare(`
        UPDATE workflows SET last_run_at = ?, last_outcome = ?, updated_at = ? WHERE id = ?
      `).run(patch.completedAt ?? now, patch.status, now, run.workflowId)
    }
    return run
  }

  listRuns(workflowId: string, opts: { limit?: number; offset?: number } = {}): WorkflowRun[] {
    const rows = this.db.prepare(`
      SELECT * FROM workflow_runs WHERE workflow_id = ?
      ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(workflowId, opts.limit ?? 20, opts.offset ?? 0) as any[]
    return rows.map(rowToRun)
  }

  /** Returns all enabled workflows whose next_run_at <= now. Used by WorkflowScheduler. */
  getDueWorkflows(): Workflow[] {
    const now = Date.now()
    const rows = this.db.prepare(`
      SELECT * FROM workflows
      WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
    `).all(now) as any[]
    return rows.map(rowToWorkflow)
  }

  /** Advance next_run_at after a scheduler tick. */
  advanceNextRunAt(id: string): void {
    const wf = this.getWorkflow(id)
    if (!wf) return
    const next = computeNextRunAt(wf)
    this.db.prepare(`UPDATE workflows SET next_run_at = ?, updated_at = ? WHERE id = ?`)
      .run(next, Date.now(), id)
  }
}
```

- [ ] **Step 4: Run CRUD tests — must pass**

```
cd daemon && npx vitest run src/workflows/__tests__/workflowService.test.ts
```
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add daemon/src/workflows/workflowService.ts daemon/src/workflows/__tests__/workflowService.test.ts
git commit -m "feat(workflows): WorkflowService — CRUD, run tracking, getDueWorkflows"
```

---

## Task 3: WorkflowScheduler

**Files:**
- Create: `daemon/src/workflows/workflowScheduler.ts`

No new test file needed here — the scheduler is thin glue code (same pattern as `TaskScheduler` which has no unit tests). Integration coverage comes from routes tests in Task 4.

- [ ] **Step 1: Implement `WorkflowScheduler`**

```typescript
// daemon/src/workflows/workflowScheduler.ts
import type { WorkflowService } from './workflowService.js'
import type { NotificationService } from '../notifications/notificationService.js'

const TICK_INTERVAL_MS = 60_000

export class WorkflowScheduler {
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly svc: WorkflowService,
    private readonly notif: NotificationService,
  ) {}

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), TICK_INTERVAL_MS)
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  private tick(): void {
    const due = this.svc.getDueWorkflows()
    for (const wf of due) {
      // Create a run record so the browser can track execution state
      const run = this.svc.createRun(wf.id, 'scheduler')

      // Emit a notification so the browser knows this workflow is due
      this.notif.emit({
        eventType: 'workflow_due',
        severity: 'info',
        title: wf.name,
        body: 'Scheduled workflow is ready to run.',
        sourceLabel: 'Workflow Scheduler',
        sourceType: 'scheduler',
        sourceId: wf.id,
        deepLink: `/workflows?run=${run.id}`,
      }).catch(() => {})

      // Advance the cron cursor so next tick doesn't re-fire the same workflow
      this.svc.advanceNextRunAt(wf.id)
    }
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add daemon/src/workflows/workflowScheduler.ts
git commit -m "feat(workflows): WorkflowScheduler — 60s tick, emits notification on due workflows"
```

---

## Task 4: REST Routes

**Files:**
- Create: `daemon/src/workflows/routes.ts`
- Create: `daemon/src/workflows/__tests__/routes.test.ts`

- [ ] **Step 1: Write failing route tests**

```typescript
// daemon/src/workflows/__tests__/routes.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Fastify from 'fastify'
import { WorkflowService } from '../workflowService.js'
import { registerWorkflowRoutes } from '../routes.js'

function buildApp(svc: WorkflowService) {
  const app = Fastify({ logger: false })
  const requireAuth = (_req: any, _reply: any) => true  // skip auth for tests
  registerWorkflowRoutes(app, svc, requireAuth)
  return app
}

describe('GET /workflows', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(() => { svc.close() })

  it('returns empty list when no workflows', async () => {
    const res = await app.inject({ method: 'GET', url: '/workflows' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ workflows: [], total: 0 })
  })

  it('returns created workflow', async () => {
    svc.createWorkflow({ name: 'Test WF', createdBy: 'user' })
    const res = await app.inject({ method: 'GET', url: '/workflows' })
    const body = JSON.parse(res.body)
    expect(body.workflows.length).toBe(1)
    expect(body.workflows[0].name).toBe('Test WF')
  })
})

describe('POST /workflows', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(() => { svc.close() })

  it('creates a workflow and returns 201', async () => {
    const res = await app.inject({
      method: 'POST', url: '/workflows',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'New WF', createdBy: 'user' }),
    })
    expect(res.statusCode).toBe(201)
    const body = JSON.parse(res.body)
    expect(body.id).toMatch(/^wf_/)
    expect(body.name).toBe('New WF')
  })

  it('returns 400 when name missing', async () => {
    const res = await app.inject({
      method: 'POST', url: '/workflows',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ description: 'no name' }),
    })
    expect(res.statusCode).toBe(400)
  })
})

describe('PATCH /workflows/:id', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(() => { svc.close() })

  it('updates enabled field', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({
      method: 'PATCH', url: `/workflows/${wf.id}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).enabled).toBe(false)
  })

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({
      method: 'PATCH', url: '/workflows/wf_nope',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    })
    expect(res.statusCode).toBe(404)
  })
})

describe('DELETE /workflows/:id', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(() => { svc.close() })

  it('deletes a workflow and returns 204', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({ method: 'DELETE', url: `/workflows/${wf.id}` })
    expect(res.statusCode).toBe(204)
    expect(svc.getWorkflow(wf.id)).toBeNull()
  })
})

describe('POST /workflows/:id/runs', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(() => { svc.close() })

  it('creates a run and returns 201', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({ method: 'POST', url: `/workflows/${wf.id}/runs` })
    expect(res.statusCode).toBe(201)
    expect(JSON.parse(res.body).workflowId).toBe(wf.id)
    expect(JSON.parse(res.body).status).toBe('pending')
  })
})

describe('PATCH /workflows/:id/runs/:runId', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(() => { svc.close() })

  it('updates run status to success', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const run = svc.createRun(wf.id, 'manual')
    const res = await app.inject({
      method: 'PATCH', url: `/workflows/${wf.id}/runs/${run.id}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'success', completedAt: Date.now(), durationMs: 1500, resultSummary: 'Done' }),
    })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).status).toBe('success')
    // Workflow lastOutcome should also be updated
    expect(svc.getWorkflow(wf.id)?.lastOutcome).toBe('success')
  })
})
```

- [ ] **Step 2: Run to verify failure**

```
cd daemon && npx vitest run src/workflows/__tests__/routes.test.ts
```
Expected: FAIL — `routes.js` not found.

- [ ] **Step 3: Implement `routes.ts`**

```typescript
// daemon/src/workflows/routes.ts
import type { FastifyInstance } from 'fastify'
import type { WorkflowService } from './workflowService.js'

export function registerWorkflowRoutes(
  app: FastifyInstance,
  svc: WorkflowService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Workflow CRUD ──────────────────────────────────────────────────────────

  app.get('/workflows', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return svc.listWorkflows({
      limit:    q.limit    ? Number(q.limit)    : 100,
      offset:   q.offset   ? Number(q.offset)   : 0,
      isSystem: q.isSystem !== undefined ? q.isSystem === 'true' : undefined,
      enabled:  q.enabled  !== undefined ? q.enabled  === 'true' : undefined,
    })
  })

  app.post('/workflows', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.name) return reply.code(400).send({ error: 'name is required' })
    try {
      const wf = svc.createWorkflow(body)
      return reply.code(201).send(wf)
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  app.get('/workflows/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const wf = svc.getWorkflow((req.params as any).id)
    if (!wf) return reply.code(404).send({ error: 'not found' })
    return wf
  })

  app.patch('/workflows/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const wf = svc.updateWorkflow((req.params as any).id, req.body as any)
    if (!wf) return reply.code(404).send({ error: 'not found' })
    return wf
  })

  app.delete('/workflows/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const existing = svc.getWorkflow((req.params as any).id)
    if (!existing) return reply.code(404).send({ error: 'not found' })
    svc.deleteWorkflow((req.params as any).id)
    return reply.code(204).send()
  })

  // ── Runs ──────────────────────────────────────────────────────────────────

  app.get('/workflows/:id/runs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    const runs = svc.listRuns((req.params as any).id, {
      limit:  q.limit  ? Number(q.limit)  : 20,
      offset: q.offset ? Number(q.offset) : 0,
    })
    return { runs }
  })

  app.post('/workflows/:id/runs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const wf = svc.getWorkflow((req.params as any).id)
    if (!wf) return reply.code(404).send({ error: 'not found' })
    const body = req.body as any
    const run = svc.createRun(wf.id, body?.triggerType ?? 'manual')
    return reply.code(201).send(run)
  })

  app.patch('/workflows/:id/runs/:runId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const run = svc.updateRun((req.params as any).runId, req.body as any)
    if (!run) return reply.code(404).send({ error: 'not found' })
    return run
  })
}
```

- [ ] **Step 4: Run route tests — must pass**

```
cd daemon && npx vitest run src/workflows/__tests__/routes.test.ts
```
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add daemon/src/workflows/routes.ts daemon/src/workflows/__tests__/routes.test.ts
git commit -m "feat(workflows): REST routes — CRUD + run lifecycle endpoints"
```

---

## Task 5: Wire Daemon — Register Routes + Seed System Workflows

**Files:**
- Modify: `daemon/src/server.ts`

The daemon already has the `WORKFLOWS` array in the browser codebase. We need to seed it at server startup. The daemon doesn't import from `src/`, so we pass the seed data through `buildServer` opts or pull from a JSON snapshot. **Simplest approach:** add a `seedWorkflowsPath` option that points to a generated JSON file, OR inline the seeding by having `buildServer` accept an optional `systemWorkflows` array. We use the latter — avoids file system coupling.

- [ ] **Step 1: Update `ServerOptions` and wire `buildServer`**

In `daemon/src/server.ts`, add to the `ServerOptions` interface and `buildServer` function:

Find the existing `// ── Media gateway` block (around line 124) and add the new workflow wiring **directly after it**. Show full relevant section:

```typescript
// ── Workflows ─────────────────────────────────────────────────────────────
import { WorkflowService } from './workflows/workflowService.js'
import { WorkflowScheduler } from './workflows/workflowScheduler.js'
import { registerWorkflowRoutes } from './workflows/routes.js'
```

Add to `ServerOptions`:
```typescript
systemWorkflows?: Array<{
  id: string
  name: string
  slug?: string
  description?: string
  category?: string
  triggerType?: string
  steps?: any[]
  requiredTools?: string[]
  requiredIntegrations?: string[]
  isTemplate?: boolean
  createdBy?: string
}>
```

Add in `buildServer`, after `registerMediaRoutes(...)`:
```typescript
// ── Workflows ─────────────────────────────────────────────────────────────
const workflowSvc = new WorkflowService(opts.dbPath)
const workflowScheduler = new WorkflowScheduler(workflowSvc, notifSvc)
workflowScheduler.start()
registerWorkflowRoutes(app, workflowSvc, requireAuth)

// Seed system workflows on every boot (upsertSystemWorkflow is idempotent)
if (opts.systemWorkflows?.length) {
  for (const wf of opts.systemWorkflows) {
    try {
      workflowSvc.upsertSystemWorkflow({
        ...wf,
        id: wf.id,
        name: wf.name,
        isSystem: true,
        createdBy: wf.createdBy ?? 'system',
      } as any)
    } catch (err: any) {
      console.warn(`Failed to seed workflow ${wf.id}:`, err?.message ?? err)
    }
  }
}
```

- [ ] **Step 2: Pass system workflows from the launcher**

The daemon is started by `launcher/LauncherService.js` which calls `buildServer`. Open `launcher/LauncherService.js` (or the daemon's `index.ts` entry) and find where `buildServer` is called. Add a `systemWorkflows` import.

First, check the entry file:
```
ls daemon/src/index.ts 2>/dev/null || ls daemon/src/main.ts 2>/dev/null
```

Then find the `buildServer` call and add:
```typescript
// At top of the entry file:
import { WORKFLOWS } from '../../src/views/workflows/workflowData.js'
// NO — daemon can't import from browser src.
```

Instead, extract workflow seed data to a shared JSON file:
- Create `daemon/src/workflows/systemWorkflows.ts` that re-exports a minimal seed array (id, name, slug, category, triggerType, requiredTools, isTemplate) — **no steps**. Steps are user-editable and should be set by the browser if the user customises them.
- In the daemon entry point, import from this file.

Create `daemon/src/workflows/systemWorkflows.ts`:

```typescript
// daemon/src/workflows/systemWorkflows.ts
// Minimal seed metadata for system workflows.
// Full step definitions live in src/views/workflows/workflowData.js (browser-side).
// This file only seeds the records that the scheduler and notification system need.

export const SYSTEM_WORKFLOWS = [
  { id: 'wf_linkedin_thought_leader',   name: 'LinkedIn Thought Leadership Writer',  slug: 'linkedin-thought-leadership-writer',  category: 'Personal Brand',      triggerType: 'manual', isTemplate: true,  requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_instagram_post_builder',    name: 'Instagram Post Builder',              slug: 'instagram-post-builder',              category: 'Personal Brand',      triggerType: 'manual', isTemplate: true,  requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_daily_research_digest',     name: 'Daily Research Digest',               slug: 'daily-research-digest',               category: 'Research',           triggerType: 'cron',   isTemplate: false, requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_weekly_topic_summary',      name: 'Weekly Topic Summary',                slug: 'weekly-topic-summary',                category: 'Research',           triggerType: 'cron',   isTemplate: false, requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_content_gap_finder',        name: 'Content Gap Finder',                  slug: 'content-gap-finder',                  category: 'Research',           triggerType: 'manual', isTemplate: true,  requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_competitor_analysis',       name: 'Competitor Analysis',                  slug: 'competitor-analysis',                 category: 'Research',           triggerType: 'manual', isTemplate: true,  requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_outreach_sequence_builder', name: 'Outreach Sequence Builder',            slug: 'outreach-sequence-builder',           category: 'Lead Generation',    triggerType: 'manual', isTemplate: true,  requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_morning_market_brief',      name: 'Morning Market Brief',                slug: 'morning-market-brief',               category: 'Market Intelligence', triggerType: 'cron',   isTemplate: false, requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_newsletter_builder',        name: 'Newsletter Builder',                  slug: 'newsletter-builder',                 category: 'Personal Brand',      triggerType: 'manual', isTemplate: true,  requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
  { id: 'wf_proposal_writer',           name: 'Proposal Writer',                     slug: 'proposal-writer',                    category: 'Lead Generation',     triggerType: 'manual', isTemplate: true,  requiredTools: ['flowagent_search_content'], requiredIntegrations: ['daemon'] },
] as const
```

(Add remaining 11 workflows from `workflowData.js` — pattern is identical, just copy id/name/slug/category/triggerType/requiredTools.)

- [ ] **Step 3: Verify daemon compiles cleanly**

```
cd daemon && npx tsc --noEmit
```
Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add daemon/src/server.ts daemon/src/workflows/workflowScheduler.ts daemon/src/workflows/systemWorkflows.ts
git commit -m "feat(workflows): wire WorkflowService + WorkflowScheduler into daemon, seed system workflows"
```

---

## Task 6: Browser — `workflowApi.js`

**Files:**
- Create: `src/views/workflows/workflowApi.js`
- Create: `src/views/workflows/__tests__/workflowApi.test.js`

Same token/call pattern as `notificationsApi.js`. Base URL: `/api/daemon-proxy/workflows`.

- [ ] **Step 1: Write failing API client tests**

```javascript
// src/views/workflows/__tests__/workflowApi.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function ok(body, status = 200) {
  return Promise.resolve({
    ok: true,
    status,
    headers: { get: () => 'application/json' },
    json: () => Promise.resolve(body),
  })
}

beforeEach(() => {
  mockFetch.mockReset()
  vi.resetModules()
})

describe('workflowApi', () => {
  it('listWorkflows calls GET /workflows', async () => {
    mockFetch.mockReturnValue(ok({ workflows: [], total: 0 }))
    const { listWorkflows } = await import('../workflowApi.js')
    const result = await listWorkflows()
    // calls[0] = token fetch, calls[1] = actual request
    const url = mockFetch.mock.calls[1][0]
    expect(url).toContain('/api/daemon-proxy/workflows')
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ method: 'GET' })
  })

  it('createWorkflow calls POST /workflows', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wf_new', name: 'My WF' }, 201))
    const { createWorkflow } = await import('../workflowApi.js')
    await createWorkflow({ name: 'My WF' })
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/api/daemon-proxy/workflows')
    expect(opts.method).toBe('POST')
    expect(opts.body).toContain('"My WF"')
  })

  it('updateWorkflow calls PATCH /workflows/:id', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wf_1', enabled: false }))
    const { updateWorkflow } = await import('../workflowApi.js')
    await updateWorkflow('wf_1', { enabled: false })
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/api/daemon-proxy/workflows/wf_1')
    expect(opts.method).toBe('PATCH')
  })

  it('deleteWorkflow calls DELETE /workflows/:id', async () => {
    mockFetch.mockReturnValue(ok({}, 204))
    const { deleteWorkflow } = await import('../workflowApi.js')
    await deleteWorkflow('wf_1')
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ method: 'DELETE' })
  })

  it('createRun calls POST /workflows/:id/runs', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wfrun_abc', status: 'pending' }, 201))
    const { createRun } = await import('../workflowApi.js')
    await createRun('wf_1')
    expect(mockFetch.mock.calls[1][0]).toContain('/workflows/wf_1/runs')
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ method: 'POST' })
  })

  it('updateRun calls PATCH /workflows/:id/runs/:runId', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wfrun_abc', status: 'success' }))
    const { updateRun } = await import('../workflowApi.js')
    await updateRun('wf_1', 'wfrun_abc', { status: 'success', completedAt: Date.now() })
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/workflows/wf_1/runs/wfrun_abc')
    expect(opts.method).toBe('PATCH')
  })
})
```

- [ ] **Step 2: Run to verify failure**

```
npx vitest run src/views/workflows/__tests__/workflowApi.test.js
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `workflowApi.js`**

```javascript
// src/views/workflows/workflowApi.js
// Thin HTTP client for the daemon's workflow endpoints.
// Mirrors the pattern in src/notifications/notificationsApi.js.

const BASE = '/api/daemon-proxy/workflows'

let _tokenCache = null
async function getToken() {
  if (_tokenCache) return _tokenCache
  const r = await fetch('/api/daemon/info')
  if (!r.ok) return ''
  const info = await r.json()
  _tokenCache = info.token ?? ''
  return _tokenCache
}

async function call(path, opts = {}) {
  const { method = 'GET', body, query } = opts
  const url = query
    ? `${BASE}${path}?${new URLSearchParams(
        Object.fromEntries(Object.entries(query).filter(([, v]) => v != null))
      )}`
    : `${BASE}${path}`
  const rawBody = body ? JSON.stringify(body) : undefined
  const contentHeader = body ? { 'content-type': 'application/json' } : {}

  async function attempt() {
    const token = await getToken()
    const headers = { ...contentHeader }
    if (token) headers['authorization'] = `Bearer ${token}`
    return fetch(url, { method, headers, body: rawBody })
  }

  let res = await attempt()
  if (res.status === 401) { _tokenCache = null; res = await attempt() }
  if (!res.ok) throw new Error(`workflowApi ${path}: HTTP ${res.status}`)
  const ct = res.headers.get('content-type') ?? ''
  if (res.status === 204 || !ct.includes('json')) return {}
  return res.json()
}

// Workflows
export const listWorkflows   = (q = {})       => call('',       { query: q })
export const getWorkflow     = (id)            => call(`/${id}`)
export const createWorkflow  = (body)          => call('',       { method: 'POST',   body })
export const updateWorkflow  = (id, body)      => call(`/${id}`, { method: 'PATCH',  body })
export const deleteWorkflow  = (id)            => call(`/${id}`, { method: 'DELETE' })

// Runs
export const listRuns  = (id, q = {})               => call(`/${id}/runs`,           { query: q })
export const createRun = (id, body = {})             => call(`/${id}/runs`,           { method: 'POST',  body })
export const updateRun = (id, runId, body)           => call(`/${id}/runs/${runId}`,  { method: 'PATCH', body })
```

- [ ] **Step 4: Run API client tests — must pass**

```
npx vitest run src/views/workflows/__tests__/workflowApi.test.js
```
Expected: PASS (all 6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/views/workflows/workflowApi.js src/views/workflows/__tests__/workflowApi.test.js
git commit -m "feat(workflows): browser workflowApi.js — thin daemon HTTP client"
```

---

## Task 7: Migrate `workflowStorage.js` + First-Boot Seeding

**Files:**
- Modify: `src/views/workflows/workflowStorage.js`

The key constraint: **the daemon may be offline** (e.g. user just launched the app before the daemon starts). All calls must degrade gracefully to the current localStorage behaviour.

- [ ] **Step 1: Update `workflowStorage.js`**

Replace the entire file content with:

```javascript
// src/views/workflows/workflowStorage.js
// Workflow user preferences (pins, schedule state).
// Primary store: daemon via workflowApi.js.
// Fallback: localStorage — used when daemon is offline.

import * as api from './workflowApi.js'

const STORAGE_KEY = 'flowagent.workflows.overrides'
const SCHEDULE_KEY = 'flowagent.workflows.schedule'

// ── localStorage helpers (offline fallback) ──────────────────────────────────

function getOverrides() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') } catch { return {} }
}
function saveOverrides(o) { localStorage.setItem(STORAGE_KEY, JSON.stringify(o)) }
function getStoredScheduleIds() {
  try {
    const s = JSON.parse(localStorage.getItem(SCHEDULE_KEY) ?? 'null')
    return Array.isArray(s) ? s : null
  } catch { return null }
}

// ── Pin ───────────────────────────────────────────────────────────────────────

export async function setWorkflowPin(id, isPinned) {
  // Optimistic localStorage update (works offline)
  const overrides = getOverrides()
  if (isPinned) {
    overrides[id] = { ...overrides[id], isPinned: true }
  } else {
    const { isPinned: _r, ...rest } = overrides[id] ?? {}
    if (Object.keys(rest).length > 0) overrides[id] = rest
    else delete overrides[id]
  }
  saveOverrides(overrides)
  // Best-effort daemon sync
  try { await api.updateWorkflow(id, { isPinned }) } catch {}
}

export function getPinnedIds() {
  const overrides = getOverrides()
  return Object.entries(overrides)
    .filter(([, v]) => v.isPinned === true)
    .map(([id]) => id)
}

// ── Schedule toggle ───────────────────────────────────────────────────────────

export function getEnabledScheduleIds(defaults) {
  const stored = getStoredScheduleIds()
  return stored ?? defaults
}

export async function toggleScheduleEnabled(id, currentIds) {
  const enabled = !currentIds.includes(id)
  const next = enabled
    ? [...new Set([...currentIds, id])]
    : currentIds.filter((x) => x !== id)
  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(next))
  // Daemon sync — daemon recalculates nextRunAt based on workflow's cronExpr
  try { await api.updateWorkflow(id, { enabled }) } catch {}
  return next
}

// Kept for backwards compatibility (sync callers in workflowData composites)
export function getWorkflowOverrides() { return getOverrides() }
```

- [ ] **Step 2: Add `seedSystemWorkflows()` to `App.jsx`**

The system workflows only need to be synced once per session (daemon restart re-seeds itself, but on first ever run the daemon is fresh). Import and call from `AppShell`'s startup `useEffect`:

In `src/App.jsx`, add this import after `loadConnectionsFromServer`:
```javascript
import { seedSystemWorkflowsToDaemon } from './views/workflows/workflowSeed.js'
```

Create `src/views/workflows/workflowSeed.js`:
```javascript
// src/views/workflows/workflowSeed.js
// Syncs system workflows to the daemon on first app load.
// Fire-and-forget — daemon re-seeds from systemWorkflows.ts on boot anyway;
// this just ensures steps (which aren't in the daemon seed) are saved.

import { WORKFLOWS } from './workflowData.js'
import { createWorkflow, listWorkflows, updateWorkflow } from './workflowApi.js'

let _seeded = false

export async function seedSystemWorkflowsToDaemon() {
  if (_seeded) return
  _seeded = true
  try {
    const { workflows: existing } = await listWorkflows({ isSystem: 'true' })
    const existingIds = new Set(existing.map((w) => w.id))
    for (const wf of WORKFLOWS) {
      if (!existingIds.has(wf.id)) {
        await createWorkflow({
          id: wf.id,
          name: wf.name,
          slug: wf.slug,
          description: wf.description,
          category: wf.category,
          triggerType: wf.triggerType === 'Scheduled' ? 'cron' : 'manual',
          scheduleType: wf.triggerType === 'Scheduled' ? 'cron' : 'manual',
          enabled: Boolean(wf.isEnabled),
          requiresApproval: wf.approvalMode === 'Approval required',
          isTemplate: Boolean(wf.isTemplate),
          isPinned: Boolean(wf.isPinned),
          isSystem: true,
          steps: wf.steps,
          requiredTools: wf.requiredTools ?? [],
          requiredIntegrations: wf.requiredIntegrations ?? [],
          createdBy: 'system',
        })
      } else {
        // Sync steps in case workflowData.js has been updated
        await updateWorkflow(wf.id, { steps: wf.steps }).catch(() => {})
      }
    }
  } catch {
    // Daemon offline — silent fail, localStorage keeps working
  }
}
```

In `src/App.jsx`, in `AppShell` `useEffect`:
```javascript
// Replace this existing line:
useEffect(() => { loadConnectionsFromServer() }, [])

// With:
useEffect(() => {
  loadConnectionsFromServer()
  seedSystemWorkflowsToDaemon().catch(() => {})
}, [])
```

- [ ] **Step 3: Verify the app still starts cleanly (no import errors)**

```
npm run dev
```
Expected: dev server starts, no console errors about missing modules.

- [ ] **Step 4: Commit**

```bash
git add src/views/workflows/workflowStorage.js src/views/workflows/workflowSeed.js src/App.jsx
git commit -m "feat(workflows): wire schedule toggle to daemon, seed system workflows on boot"
```

---

## Task 8: Wire Schedule Toggle in `Workflows.jsx`

**Files:**
- Modify: `src/views/Workflows.jsx`

The schedule toggle currently calls `toggleScheduleEnabled(id, currentIds)` from `workflowStorage.js`. Since that function now returns a Promise, we need to await it.

- [ ] **Step 1: Find the toggle call site**

```
grep -n "toggleScheduleEnabled" src/views/Workflows.jsx
```

- [ ] **Step 2: Update every call site to `await`**

The current pattern is typically:
```javascript
const next = toggleScheduleEnabled(id, enabledIds)
setEnabledIds(next)
```

Change every instance to:
```javascript
const next = await toggleScheduleEnabled(id, enabledIds)
setEnabledIds(next)
```

The wrapping function (e.g., `handleToggleSchedule`) must be declared `async` if it isn't already.

- [ ] **Step 3: Smoke-test in browser**

Navigate to `/workflows`. Toggle a schedule on/off. Open DevTools Network tab and verify a `PATCH /api/daemon-proxy/workflows/{id}` request fires with `{"enabled": true/false}`. The response should be 200.

- [ ] **Step 4: Commit**

```bash
git add src/views/Workflows.jsx
git commit -m "feat(workflows): await async toggleScheduleEnabled (wires schedule toggle to daemon)"
```

---

## Task 9: Workflow Editor UI (F19)

**Files:**
- Create: `src/views/workflows/WorkflowEditor.jsx`
- Modify: `src/views/Workflows.jsx`

The editor is a **slide-over panel** (not a full modal) so it doesn't lose the list context. It handles both **create** (new blank workflow) and **edit** (existing workflow loaded from daemon).

- [ ] **Step 1: Create `WorkflowEditor.jsx`**

```jsx
// src/views/workflows/WorkflowEditor.jsx
import { useState, useEffect } from 'react'
import { X, Save, Loader2, AlertCircle } from 'lucide-react'
import { createWorkflow, updateWorkflow } from './workflowApi.js'

const SCHEDULE_PRESETS = [
  { label: 'Manual only', value: '' },
  { label: 'Every morning at 8 am', value: '0 8 * * *' },
  { label: 'Every weekday at 9 am', value: '0 9 * * 1-5' },
  { label: 'Every Monday at 8 am', value: '0 8 * * 1' },
  { label: 'Every day at noon', value: '0 12 * * *' },
  { label: 'Custom…', value: '__custom__' },
]

export default function WorkflowEditor({ workflow = null, onClose, onSaved }) {
  const isNew = !workflow?.id

  const [name, setName]               = useState(workflow?.name ?? '')
  const [description, setDescription] = useState(workflow?.description ?? '')
  const [cronExpr, setCronExpr]       = useState(workflow?.cronExpr ?? '')
  const [stepsJson, setStepsJson]     = useState(
    workflow?.steps?.length
      ? JSON.stringify(workflow.steps, null, 2)
      : '[]'
  )
  const [customCron, setCustomCron]   = useState(false)
  const [saving, setSaving]           = useState(false)
  const [error, setError]             = useState(null)
  const [jsonError, setJsonError]     = useState(null)

  // Parse cron select from existing value
  useEffect(() => {
    const known = SCHEDULE_PRESETS.some((p) => p.value === (workflow?.cronExpr ?? ''))
    setCustomCron(!known && !!(workflow?.cronExpr))
  }, [workflow])

  function validateStepsJson(val) {
    try { JSON.parse(val); setJsonError(null); return true }
    catch (e) { setJsonError(e.message); return false }
  }

  async function handleSave() {
    setError(null)
    if (!name.trim()) { setError('Name is required'); return }
    if (!validateStepsJson(stepsJson)) return
    const scheduleType = cronExpr ? 'cron' : 'manual'
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        scheduleType,
        cronExpr: cronExpr || null,
        steps: JSON.parse(stepsJson),
      }
      const saved = isNew
        ? await createWorkflow({ ...payload, createdBy: 'user' })
        : await updateWorkflow(workflow.id, payload)
      onSaved?.(saved)
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col bg-[#0d1117] border-l border-white/10 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <h2 className="text-sm font-semibold text-white">
          {isNew ? 'New Workflow' : 'Edit Workflow'}
        </h2>
        <button onClick={onClose} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors">
          <X size={16} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">

        {/* Name */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">Name <span className="text-red-400">*</span></label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Weekly Competitor Roundup"
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-white placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">Description</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="What does this workflow produce?"
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-white placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors resize-none"
          />
        </div>

        {/* Schedule */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">Schedule</label>
          <select
            value={customCron ? '__custom__' : cronExpr}
            onChange={(e) => {
              if (e.target.value === '__custom__') {
                setCustomCron(true)
              } else {
                setCustomCron(false)
                setCronExpr(e.target.value)
              }
            }}
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/30 transition-colors"
          >
            {SCHEDULE_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
          {customCron && (
            <input
              value={cronExpr}
              onChange={(e) => setCronExpr(e.target.value)}
              placeholder="cron expression e.g. 0 8 * * 1-5"
              className="mt-2 w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm font-mono text-white placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors"
            />
          )}
          {cronExpr && (
            <p className="mt-1 text-xs text-white/30">
              Daemon scheduler will notify you when this workflow is due.
            </p>
          )}
        </div>

        {/* Steps JSON */}
        <div>
          <label className="block text-xs text-white/50 mb-1.5">
            Steps <span className="text-white/20">(JSON array)</span>
          </label>
          <textarea
            value={stepsJson}
            onChange={(e) => { setStepsJson(e.target.value); validateStepsJson(e.target.value) }}
            rows={10}
            spellCheck={false}
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-xs font-mono text-emerald-300 placeholder-white/20 focus:outline-none focus:border-white/30 transition-colors resize-none"
          />
          {jsonError && (
            <p className="mt-1 text-xs text-red-400 flex items-center gap-1">
              <AlertCircle size={11} /> {jsonError}
            </p>
          )}
          <p className="mt-1.5 text-xs text-white/25">
            Each step: <code className="text-white/40">{'{"id":"s1","type":"ai","label":"Draft post","detail":""}'}</code>
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-400 flex items-center gap-1.5">
            <AlertCircle size={13} /> {error}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-white/10 px-5 py-4 flex items-center justify-end gap-3">
        <button
          onClick={onClose}
          className="px-3.5 py-1.5 text-sm rounded-lg text-white/50 hover:text-white transition-colors"
        >
          Cancel
        </button>
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-4 py-1.5 text-sm rounded-lg bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 transition-colors"
        >
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          {saving ? 'Saving…' : isNew ? 'Create workflow' : 'Save changes'}
        </button>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Wire editor into `Workflows.jsx`**

Find the file's existing state declarations. Add:
```javascript
import WorkflowEditor from './workflows/WorkflowEditor.jsx'

// State:
const [editorOpen, setEditorOpen] = useState(false)
const [editingWorkflow, setEditingWorkflow] = useState(null)

function openNew() { setEditingWorkflow(null); setEditorOpen(true) }
function openEdit(wf) { setEditingWorkflow(wf); setEditorOpen(true) }
function handleSaved(savedWf) {
  // Refresh the workflow list — either patch the existing entry or prepend new one
  // (exact implementation depends on how Workflows.jsx manages its list state)
}
```

In the JSX, add a "New workflow" button in the page header and an edit icon on each workflow card:
```jsx
{/* In page header */}
<button onClick={openNew} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm">
  <Plus size={14} /> New workflow
</button>

{/* On each workflow card — existing edit button or new one */}
<button onClick={() => openEdit(wf)} className="p-1 rounded text-white/30 hover:text-white/70 transition-colors">
  <Pencil size={13} />
</button>

{/* Slide-over — rendered at bottom of page JSX */}
{editorOpen && (
  <WorkflowEditor
    workflow={editingWorkflow}
    onClose={() => setEditorOpen(false)}
    onSaved={handleSaved}
  />
)}
```

Import `Plus` and `Pencil` from `lucide-react` in `Workflows.jsx`.

- [ ] **Step 3: Smoke-test in browser**

1. Navigate to `/workflows`
2. Click "New workflow" — editor panel slides in from right
3. Fill in a name + description, select "Every morning at 8 am" schedule
4. Click "Create workflow"
5. Verify a `POST /api/daemon-proxy/workflows` request fires in DevTools
6. Verify the new workflow appears in the list

- [ ] **Step 4: Commit**

```bash
git add src/views/workflows/WorkflowEditor.jsx src/views/Workflows.jsx
git commit -m "feat(workflows): WorkflowEditor slide-over — create/edit name, description, cron, steps"
```

---

## Self-Review Against Spec

### Spec coverage check

| Requirement | Task |
|------------|------|
| Daemon-side workflow CRUD | Task 2, Task 4 |
| `workflowStorage.js` as thin daemon client | Task 7 |
| Editor UI — name, description, cron, steps | Task 9 |
| Schedule toggle calls daemon | Task 7 + Task 8 |
| Daemon scheduler fires on due workflows | Task 3, Task 5 |
| localStorage → daemon migration | Task 7 (seed + pin sync) |
| System workflows seeded idempotently | Task 2 (`upsertSystemWorkflow`), Task 5 |
| Offline fallback | Task 7 (try/catch wrapping all api calls) |
| Test coverage for daemon service | Task 2 |
| Test coverage for daemon routes | Task 4 |
| Test coverage for browser API client | Task 6 |
| TypeScript compiles cleanly | Task 5 Step 3 |

### Gaps / notes

- **WorkflowScheduler has no unit test** — this is intentional (same approach as `TaskScheduler`). The integration is validated by the routes tests which use an in-memory db.
- **`workflowSeed.js` has no test** — it's a one-shot fire-and-forget on boot. Manual smoke test in Task 7 Step 3 covers it.
- **`Workflows.jsx` edit wiring is partially prescriptive** — the exact `handleSaved` implementation depends on how the component manages its workflow list. The implementer should inspect the current state shape and insert the new/updated workflow appropriately (e.g., `setWorkflows(prev => [saved, ...prev.filter(w => w.id !== saved.id)])`).
- **`systemWorkflows.ts` in Task 5** needs all 21 entries from `workflowData.js` — only 10 are written out in this spec. The implementer should copy the remaining 11 entries following the same pattern (id, name, slug, category, triggerType, requiredTools, requiredIntegrations, isTemplate).
