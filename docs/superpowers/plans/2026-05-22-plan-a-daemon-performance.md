# Plan A: Daemon Performance — N+1 Fix, Cursor Pagination, SQLite Indexes

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate the N+1 query bug in `listTasks()`, add cursor-based pagination to task and run list endpoints, and add missing SQLite composite indexes — cutting cold-list latency from O(N queries) to O(1 query).

**Architecture:** Replace the per-row query loop in `TaskService.listTasks()` with a single LEFT JOIN query (the same pattern already used by `getInbox()`). Add a `cursor` parameter to both `listTasks` and `listRuns` that enables efficient `WHERE created_at < ?` keyset pagination. Add three composite indexes to `db.ts` that cover the most common sort and filter paths.

**Tech Stack:** better-sqlite3, TypeScript, Fastify, Vitest

---

## File Map

| Action | File | What changes |
|--------|------|--------------|
| Modify | `daemon/src/flowtask/db.ts` | Add 3 composite indexes |
| Modify | `daemon/src/flowtask/taskService.ts` (lines 142–160) | Replace N+1 loop with JOIN; add cursor pagination to `listTasks` and `listRuns` |
| Modify | `daemon/src/flowtask/routes.ts` (lines 13–16, 67–71) | Accept `cursor` param; return `nextCursor` + `hasMore` |
| Modify | `daemon/src/flowtask/__tests__/taskService.test.ts` | Add tests for N+1 fix and cursor pagination |

---

### Task 1: Add composite SQLite indexes

**Files:**
- Modify: `daemon/src/flowtask/db.ts`

- [ ] **Step 1: Write the failing test (verify index names appear in PRAGMA)**

```typescript
// Add to existing describe('initFlowTaskDb') block in
// daemon/src/flowtask/__tests__/taskService.test.ts

it('has composite indexes for tasks and runs', () => {
  const { db, cleanup } = makeDb()
  try {
    initFlowTaskDb(db)
    const idxNames = (db.prepare(
      `SELECT name FROM sqlite_master WHERE type='index'`
    ).all() as any[]).map((r) => r.name)
    expect(idxNames).toContain('idx_ft_created_at')
    expect(idxNames).toContain('idx_ftr_task_id_created_at')
    expect(idxNames).toContain('idx_ftr_status_created_at')
  } finally { cleanup() }
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/flowtask/__tests__/taskService.test.ts --reporter=verbose
```

Expected: FAIL — `idx_ft_created_at` not found.

- [ ] **Step 3: Add the three indexes to `db.ts`**

In `daemon/src/flowtask/db.ts`, append to the `INDEXES` array (after the existing 8 entries):

```typescript
const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_ft_enabled_next  ON flow_tasks(enabled, next_run_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ft_schedule_type ON flow_tasks(schedule_type)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_task_id      ON flow_task_runs(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_status       ON flow_task_runs(status)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_created_at   ON flow_task_runs(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ftci_task_id     ON flow_task_checklist_items(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ftci_run_id      ON flow_task_checklist_items(run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_fte_run_id       ON flow_task_events(run_id)`,
  // New composite indexes for list query performance
  `CREATE INDEX IF NOT EXISTS idx_ft_created_at           ON flow_tasks(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_task_id_created_at  ON flow_task_runs(task_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ftr_status_created_at   ON flow_task_runs(status, created_at DESC)`,
]
```

- [ ] **Step 4: Run the test to verify it passes**

```bash
cd daemon && npx vitest run src/flowtask/__tests__/taskService.test.ts --reporter=verbose
```

Expected: all `initFlowTaskDb` tests PASS.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/flowtask/db.ts daemon/src/flowtask/__tests__/taskService.test.ts
git commit -m "perf(daemon): add composite SQLite indexes for task and run list queries"
```

---

### Task 2: Fix N+1 query in `listTasks()`

**Files:**
- Modify: `daemon/src/flowtask/taskService.ts` (lines 142–160)

The current `listTasks()` runs 2 queries per task in a loop (latest run + run count). With 50 tasks that is 100 extra queries. The fix replaces it with a single LEFT JOIN query identical to the pattern in `getInbox()` (lines 320–352).

- [ ] **Step 1: Write the failing test (spy on database calls)**

```typescript
// Add to the existing describe('TaskService') block in
// daemon/src/flowtask/__tests__/taskService.test.ts

it('listTasks issues exactly one SQL statement regardless of task count', () => {
  const { svc, cleanup } = makeService()
  try {
    // Create 5 tasks with runs
    for (let i = 0; i < 5; i++) {
      const t = svc.createTask({ title: `T${i}`, scheduleType: 'manual' })
      svc.executeRun(t.id, 'manual')
    }
    // Count prepare() calls during listTasks
    let prepCount = 0
    const origPrepare = svc['db'].prepare.bind(svc['db'])
    svc['db'].prepare = (...args: any[]) => {
      prepCount++
      return origPrepare(...args)
    }
    svc.listTasks({ limit: 10 })
    // One prepare call = one SQL statement compiled (better-sqlite3 caches statements
    // after first compile, so subsequent calls within same svc instance may be 0).
    // The important assertion: it must NOT scale with task count.
    // We ensure it is < 3 (one for the JOIN query, possibly one for a count).
    expect(prepCount).toBeLessThan(3)
  } finally { cleanup() }
})
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
cd daemon && npx vitest run src/flowtask/__tests__/taskService.test.ts -t "one SQL statement" --reporter=verbose
```

Expected: FAIL — `prepCount` will be 10 (2 per task × 5 tasks).

- [ ] **Step 3: Replace the N+1 loop in `listTasks()`**

Replace the entire `listTasks` method in `daemon/src/flowtask/taskService.ts` (lines 142–160):

```typescript
listTasks(opts: { limit?: number; offset?: number; enabled?: boolean } = {}): TaskWithLatestRun[] {
  const conditions: string[] = []
  const params: any[] = []
  if (opts.enabled !== undefined) {
    conditions.push('ft.enabled = ?')
    params.push(opts.enabled ? 1 : 0)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const rows = this.db.prepare(`
    SELECT ft.*,
           lrs.id            AS lr_id,
           lrs.status        AS lr_status,
           lrs.started_at    AS lr_started_at,
           lrs.completed_at  AS lr_completed_at,
           lrs.duration_ms   AS lr_duration_ms,
           lrs.result_summary AS lr_result_summary,
           lrs.error_message AS lr_error_message,
           lrs.trigger_type  AS lr_trigger_type,
           lrs.created_at    AS lr_created_at,
           lrs.updated_at    AS lr_updated_at,
           COALESCE(rc.run_count, 0) AS run_count
    FROM flow_tasks ft
    LEFT JOIN (
      SELECT task_id, MAX(created_at) AS max_ca
      FROM flow_task_runs GROUP BY task_id
    ) lrm ON ft.id = lrm.task_id
    LEFT JOIN flow_task_runs lrs
      ON ft.id = lrs.task_id AND lrs.created_at = lrm.max_ca
    LEFT JOIN (
      SELECT task_id, COUNT(*) AS run_count
      FROM flow_task_runs GROUP BY task_id
    ) rc ON ft.id = rc.task_id
    ${where}
    ORDER BY ft.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, opts.limit ?? 100, opts.offset ?? 0) as any[]

  return rows.map((row) => ({
    ...rowToTask(row),
    latestRun: row.lr_id ? {
      id:            row.lr_id,
      taskId:        row.id,
      status:        row.lr_status,
      startedAt:     row.lr_started_at   ?? null,
      completedAt:   row.lr_completed_at ?? null,
      durationMs:    row.lr_duration_ms  ?? null,
      resultSummary: row.lr_result_summary ?? null,
      errorMessage:  row.lr_error_message  ?? null,
      triggerType:   row.lr_trigger_type   ?? 'scheduler',
      createdAt:     row.lr_created_at,
      updatedAt:     row.lr_updated_at,
    } : null,
    runCount: row.run_count ?? 0,
  }))
}
```

- [ ] **Step 4: Run all TaskService tests to verify they pass**

```bash
cd daemon && npx vitest run src/flowtask/__tests__/taskService.test.ts --reporter=verbose
```

Expected: all tests PASS including the new N+1 test.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/flowtask/taskService.ts daemon/src/flowtask/__tests__/taskService.test.ts
git commit -m "perf(daemon): fix N+1 query in listTasks() — replace per-row queries with single JOIN"
```

---

### Task 3: Add cursor-based pagination to `listTasks` and `listRuns`

**Files:**
- Modify: `daemon/src/flowtask/taskService.ts`
- Modify: `daemon/src/flowtask/routes.ts`

Cursor pagination uses `WHERE ft.created_at < ?` to skip rows already seen, which stays fast as the table grows. Offset pagination (`OFFSET N`) gets slower the deeper you page because SQLite must scan and discard N rows.

- [ ] **Step 1: Write the failing tests**

```typescript
// Add to describe('TaskService') block in
// daemon/src/flowtask/__tests__/taskService.test.ts

it('listTasks cursor pagination: second page starts after last item of first page', () => {
  const { svc, cleanup } = makeService()
  try {
    // Create 5 tasks (created in order, so created_at increases)
    for (let i = 0; i < 5; i++) {
      svc.createTask({ title: `Task ${i}`, scheduleType: 'manual' })
    }
    const page1 = svc.listTasksCursor({ limit: 3 })
    expect(page1.tasks).toHaveLength(3)
    expect(page1.hasMore).toBe(true)
    expect(page1.nextCursor).not.toBeNull()

    const page2 = svc.listTasksCursor({ limit: 3, cursor: page1.nextCursor! })
    expect(page2.tasks).toHaveLength(2)
    expect(page2.hasMore).toBe(false)
    expect(page2.nextCursor).toBeNull()

    // No overlap between pages
    const ids1 = page1.tasks.map((t) => t.id)
    const ids2 = page2.tasks.map((t) => t.id)
    expect(ids1.some((id) => ids2.includes(id))).toBe(false)
  } finally { cleanup() }
})

it('listRunsCursor: paginates runs for a task', () => {
  const { svc, cleanup } = makeService()
  try {
    const task = svc.createTask({ title: 'T', scheduleType: 'manual' })
    for (let i = 0; i < 5; i++) svc.executeRun(task.id, 'manual')

    const page1 = svc.listRunsCursor(task.id, { limit: 3 })
    expect(page1.runs).toHaveLength(3)
    expect(page1.hasMore).toBe(true)

    const page2 = svc.listRunsCursor(task.id, { limit: 3, cursor: page1.nextCursor! })
    expect(page2.runs).toHaveLength(2)
    expect(page2.hasMore).toBe(false)
  } finally { cleanup() }
})
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
cd daemon && npx vitest run src/flowtask/__tests__/taskService.test.ts -t "cursor" --reporter=verbose
```

Expected: FAIL — `svc.listTasksCursor is not a function`.

- [ ] **Step 3: Add `listTasksCursor` and `listRunsCursor` to `TaskService`**

Add these two methods to `TaskService` in `daemon/src/flowtask/taskService.ts`, right after the existing `listTasks` method (after line 160):

```typescript
listTasksCursor(opts: {
  limit?: number
  cursor?: string | null
  enabled?: boolean
} = {}): { tasks: TaskWithLatestRun[]; nextCursor: string | null; hasMore: boolean } {
  const limit = opts.limit ?? 25
  const conditions: string[] = []
  const params: any[] = []

  if (opts.enabled !== undefined) {
    conditions.push('ft.enabled = ?')
    params.push(opts.enabled ? 1 : 0)
  }
  if (opts.cursor) {
    // cursor is the created_at of the last row from the previous page
    conditions.push('ft.created_at < ?')
    params.push(Number(opts.cursor))
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  // Fetch limit + 1 to detect hasMore without a separate COUNT query
  const rows = this.db.prepare(`
    SELECT ft.*,
           lrs.id            AS lr_id,
           lrs.status        AS lr_status,
           lrs.started_at    AS lr_started_at,
           lrs.completed_at  AS lr_completed_at,
           lrs.duration_ms   AS lr_duration_ms,
           lrs.result_summary AS lr_result_summary,
           lrs.error_message AS lr_error_message,
           lrs.trigger_type  AS lr_trigger_type,
           lrs.created_at    AS lr_created_at,
           lrs.updated_at    AS lr_updated_at,
           COALESCE(rc.run_count, 0) AS run_count
    FROM flow_tasks ft
    LEFT JOIN (
      SELECT task_id, MAX(created_at) AS max_ca
      FROM flow_task_runs GROUP BY task_id
    ) lrm ON ft.id = lrm.task_id
    LEFT JOIN flow_task_runs lrs
      ON ft.id = lrs.task_id AND lrs.created_at = lrm.max_ca
    LEFT JOIN (
      SELECT task_id, COUNT(*) AS run_count
      FROM flow_task_runs GROUP BY task_id
    ) rc ON ft.id = rc.task_id
    ${where}
    ORDER BY ft.created_at DESC
    LIMIT ?
  `).all(...params, limit + 1) as any[]

  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  const tasks = pageRows.map((row) => ({
    ...rowToTask(row),
    latestRun: row.lr_id ? {
      id:            row.lr_id,
      taskId:        row.id,
      status:        row.lr_status,
      startedAt:     row.lr_started_at   ?? null,
      completedAt:   row.lr_completed_at ?? null,
      durationMs:    row.lr_duration_ms  ?? null,
      resultSummary: row.lr_result_summary ?? null,
      errorMessage:  row.lr_error_message  ?? null,
      triggerType:   row.lr_trigger_type   ?? 'scheduler',
      createdAt:     row.lr_created_at,
      updatedAt:     row.lr_updated_at,
    } : null,
    runCount: row.run_count ?? 0,
  }))

  const nextCursor = hasMore ? String(pageRows[pageRows.length - 1].created_at) : null
  return { tasks, nextCursor, hasMore }
}

listRunsCursor(taskId: string, opts: {
  limit?: number
  cursor?: string | null
} = {}): { runs: FlowTaskRun[]; nextCursor: string | null; hasMore: boolean } {
  const limit = opts.limit ?? 20
  const params: any[] = [taskId]
  let cursorClause = ''
  if (opts.cursor) {
    cursorClause = 'AND created_at < ?'
    params.push(Number(opts.cursor))
  }
  // Fetch limit + 1 to detect hasMore
  const rows = this.db.prepare(
    `SELECT * FROM flow_task_runs WHERE task_id = ? ${cursorClause} ORDER BY created_at DESC LIMIT ?`
  ).all(...params, limit + 1) as any[]

  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  const nextCursor = hasMore ? String(pageRows[pageRows.length - 1].created_at) : null
  return { runs: pageRows.map(rowToRun), nextCursor, hasMore }
}
```

- [ ] **Step 4: Add cursor routes to `routes.ts`**

Update the two existing routes in `daemon/src/flowtask/routes.ts` to support both offset and cursor pagination. The route logic stays the same; it just delegates differently based on which param is present:

Replace the `GET /flowtask/tasks` handler (lines 13–17):

```typescript
app.get('/flowtask/tasks', async (req, reply) => {
  if (!requireAuth(req, reply)) return
  const q = req.query as any
  if (q.cursor !== undefined) {
    // Cursor-based pagination (preferred for incremental loading)
    return svc.listTasksCursor({
      limit:   q.limit   ? Number(q.limit) : 25,
      cursor:  q.cursor  || null,
      enabled: q.enabled !== undefined ? q.enabled === 'true' : undefined,
    })
  }
  // Offset pagination (kept for backwards compatibility)
  return { tasks: svc.listTasks({
    limit:   q.limit  ? Number(q.limit)  : 50,
    offset:  q.offset ? Number(q.offset) : 0,
    enabled: q.enabled !== undefined ? q.enabled === 'true' : undefined,
  }) }
})
```

Replace the `GET /flowtask/tasks/:id/runs` handler (lines 67–71):

```typescript
app.get('/flowtask/tasks/:id/runs', async (req, reply) => {
  if (!requireAuth(req, reply)) return
  const q = req.query as any
  const taskId = (req.params as any).id
  if (q.cursor !== undefined) {
    return svc.listRunsCursor(taskId, {
      limit:  q.limit  ? Number(q.limit)  : 20,
      cursor: q.cursor || null,
    })
  }
  return { runs: svc.listRuns(taskId, {
    limit:  q.limit  ? Number(q.limit)  : 20,
    offset: q.offset ? Number(q.offset) : 0,
  }) }
})
```

- [ ] **Step 5: Run all tests to verify they pass**

```bash
cd daemon && npx vitest run src/flowtask/__tests__/taskService.test.ts --reporter=verbose
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/flowtask/taskService.ts daemon/src/flowtask/routes.ts daemon/src/flowtask/__tests__/taskService.test.ts
git commit -m "perf(daemon): add cursor-based pagination to listTasks and listRuns endpoints"
```

---

### Self-Review Checklist

- [x] Spec coverage: N+1 fix ✓, cursor pagination ✓, SQLite indexes ✓
- [x] No placeholders: all code blocks contain complete implementations
- [x] Type consistency: `FlowTaskRun` and `TaskWithLatestRun` used correctly; `rowToRun` and `rowToTask` are existing helpers
- [x] Backwards compatibility: offset pagination kept; cursor only activated when `cursor` param present
- [x] `listRunsCursor` return shape consistent with test expectations
