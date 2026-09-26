# Flow Report Responses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A finding holds many responses instead of one `reason` string, each one saved, editable and deletable on its own, and persisting across rescans.

**Architecture:** A new `flow_report_responses` table keyed the same way resolutions are — `(project_id, category, finding_id)` where `finding_id` is the lowercased title — so responses survive a rescan on the same terms. `flow_report_resolutions` keeps the status and dates and stops holding text. `isClosedBy` gains a response count and closes a finding only when one exists, which preserves the existing rule that nothing is resolved without a stated reason.

**Tech Stack:** Fastify 5, better-sqlite3, vitest, React 19, Tailwind 4.

**Scope:** Phases 1 and 2 of the spec (`docs/superpowers/specs/2026-09-26-flow-report-response-import-design.md`). The document parser, the import preview and the `noted` status are a second plan that builds on this one.

---

## File Structure

| File | Responsibility | Change |
|---|---|---|
| `daemon/src/flow-reports/db.ts` | Schema and data migrations | Add the table, an index, and migration 2 |
| `daemon/src/flow-reports/types.ts` | Shared vocabulary | Add `FindingResponse`; `isClosedBy` takes a count |
| `daemon/src/flow-reports/store.ts` | Persistence | Response CRUD; `getRun` attaches responses |
| `daemon/src/flow-reports/report/summarize.ts` | Scoring | Pass the count to `isClosedBy` |
| `daemon/src/flow-reports/routes.ts` | HTTP | Three routes |
| `src/flow-reports/api.ts` | Client | Three calls and the type |
| `src/flow-reports/ResponseList.tsx` | The thread on a finding | New |
| `src/flow-reports/ReportView.tsx` | The finding block | Use `ResponseList` |

`ResponseList.tsx` is its own file rather than more of `ReportView.tsx`: `ReportView.tsx` is already ~700 lines, and a list with per-row edit and delete state is a self-contained unit with one job.

---

## Task 1: The responses table

**Files:**
- Modify: `daemon/src/flow-reports/db.ts` (the `TABLES` array, ending line ~122, and `INDEXES`)
- Test: `daemon/src/flow-reports/__tests__/store.test.ts`

- [ ] **Step 1: Write the failing test**

Add at the end of `daemon/src/flow-reports/__tests__/store.test.ts`:

```ts
describe('the responses table', () => {
  it('exists with the columns the store writes', () => {
    const cols = (store as unknown as { db: import('better-sqlite3').Database }).db
      .prepare('PRAGMA table_info(flow_report_responses)')
      .all() as Array<{ name: string }>
    expect(cols.map((c) => c.name).sort()).toEqual([
      'body', 'category', 'created_at', 'created_by', 'edited_at', 'edited_by',
      'finding_id', 'id', 'project_id', 'source', 'source_name',
    ])
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts -t "exists with the columns"`
Expected: FAIL — the array is empty, because `PRAGMA table_info` on a missing table returns no rows.

- [ ] **Step 3: Add the table**

In `daemon/src/flow-reports/db.ts`, append to the `TABLES` array, after the `flow_report_resolutions` entry:

```ts
  // One row per response, rather than text appended into the resolution.
  //
  // Every response has to be editable and deletable on its own, and text run
  // together in one column is none of those things — removing the third entry
  // would mean editing a field and hoping the separators still lined up.
  //
  // Keyed like a resolution, on the finding's lowercased title, so a response
  // written against one run is still attached after the next scan.
  //
  // `source` is recorded because a reader is entitled to know whether an
  // account was typed by the person in front of them or arrived in a file.
  `CREATE TABLE IF NOT EXISTS flow_report_responses (
    id           TEXT PRIMARY KEY,
    project_id   TEXT NOT NULL,
    category     TEXT NOT NULL,
    finding_id   TEXT NOT NULL,
    body         TEXT NOT NULL,
    source       TEXT NOT NULL,
    source_name  TEXT,
    created_at   INTEGER NOT NULL,
    created_by   TEXT,
    edited_at    INTEGER,
    edited_by    TEXT
  )`,
```

And append to `INDEXES`:

```ts
  `CREATE INDEX IF NOT EXISTS idx_frsp_finding ON flow_report_responses(project_id, category, finding_id)`,
```

- [ ] **Step 4: Run it and watch it pass**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts -t "exists with the columns"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add daemon/src/flow-reports/db.ts daemon/src/flow-reports/__tests__/store.test.ts
git commit -m "feat(flow-reports): a table for responses, one row each"
```

---

## Task 2: The `FindingResponse` type

**Files:**
- Modify: `daemon/src/flow-reports/types.ts` (after the `FindingResolution` interface, ending line ~73)

- [ ] **Step 1: Add the type**

There is no test for a type on its own; Task 3 tests the store that returns it.

```ts
/**
 * One account of what was done about a finding.
 *
 * A finding has many. They are ordered oldest first, because they read as a
 * history and the first thing said is the thing the rest answers.
 */
export interface FindingResponse {
  id: string
  body: string
  /** Typed by hand, or read out of a document somebody uploaded. Kept because
   *  the two are not the same kind of claim, and an edit never converts one
   *  into the other. */
  source: 'typed' | 'imported'
  /** The file it came from, when it was imported. Null when it was typed. */
  sourceName: string | null
  createdAt: string
  createdBy: string | null
  editedAt: string | null
  editedBy: string | null
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit -p daemon/tsconfig.json 2>&1 | grep flow-reports`
Expected: no output. (Other areas of the daemon have pre-existing errors; only `flow-reports` lines matter.)

- [ ] **Step 3: Commit**

```bash
git add daemon/src/flow-reports/types.ts
git commit -m "feat(flow-reports): the shape of a response"
```

---

## Task 3: Store CRUD for responses

**Files:**
- Modify: `daemon/src/flow-reports/store.ts` (add after `reopenFinding`, ending line ~371)
- Test: `daemon/src/flow-reports/__tests__/store.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `daemon/src/flow-reports/__tests__/store.test.ts`:

```ts
describe('responses on a finding', () => {
  const key = { projectId: '', category: 'security_qa', findingId: 'no robots.txt' }

  it('keeps every response rather than replacing the last', () => {
    const p = project()
    store.addResponse({ ...key, projectId: p.id, body: 'First pass.', source: 'typed' })
    store.addResponse({ ...key, projectId: p.id, body: 'Second look.', source: 'typed' })

    const got = store.responses(p.id).get('security_qa::no robots.txt')!
    expect(got.map((r) => r.body)).toEqual(['First pass.', 'Second look.'])
  })

  it('records where a response came from', () => {
    const p = project()
    store.addResponse({
      ...key, projectId: p.id, body: 'Added in 21a59a5.',
      source: 'imported', sourceName: 'response.md',
    })
    const got = store.responses(p.id).get('security_qa::no robots.txt')!
    expect(got[0]!.source).toBe('imported')
    expect(got[0]!.sourceName).toBe('response.md')
  })

  it('editing changes the body and dates it, and leaves the provenance alone', () => {
    const p = project()
    const made = store.addResponse({
      ...key, projectId: p.id, body: 'Draft.', source: 'imported', sourceName: 'response.md',
    })

    store.editResponse(made.id, 'Corrected.')

    const got = store.responses(p.id).get('security_qa::no robots.txt')!
    expect(got[0]!.body).toBe('Corrected.')
    expect(got[0]!.editedAt).not.toBeNull()
    expect(got[0]!.source).toBe('imported')
    expect(got[0]!.sourceName).toBe('response.md')
    expect(got[0]!.createdAt).toBe(made.createdAt)
  })

  it('deleting removes one and leaves its siblings', () => {
    const p = project()
    const first = store.addResponse({ ...key, projectId: p.id, body: 'One.', source: 'typed' })
    store.addResponse({ ...key, projectId: p.id, body: 'Two.', source: 'typed' })

    store.deleteResponse(first.id)

    const got = store.responses(p.id).get('security_qa::no robots.txt')!
    expect(got.map((r) => r.body)).toEqual(['Two.'])
  })

  it('reports whether anything was deleted, so a route can answer 404', () => {
    expect(store.deleteResponse('no-such-id')).toBe(false)
  })
})
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts -t "responses on a finding"`
Expected: FAIL — `store.addResponse is not a function`.

- [ ] **Step 3: Implement the four methods**

In `daemon/src/flow-reports/store.ts`, immediately after `reopenFinding`:

```ts
  /**
   * Every response on this project, grouped by `category::findingId`, oldest
   * first inside each group. One query rather than one per finding: a report
   * asks for all of them at once and a section has dozens.
   */
  responses(projectId: string): Map<string, FindingResponse[]> {
    const rows = this.db.prepare(`SELECT id, category, finding_id, body, source, source_name,
        created_at, created_by, edited_at, edited_by
      FROM flow_report_responses WHERE project_id = ? ORDER BY created_at ASC, rowid ASC`)
      .all(projectId) as Array<{
        id: string; category: string; finding_id: string; body: string
        source: string; source_name: string | null
        created_at: number; created_by: string | null
        edited_at: number | null; edited_by: string | null
      }>

    const out = new Map<string, FindingResponse[]>()
    for (const r of rows) {
      const key = `${r.category}::${r.finding_id}`
      const list = out.get(key) ?? []
      list.push({
        id: r.id,
        body: r.body,
        source: r.source === 'imported' ? 'imported' : 'typed',
        sourceName: r.source_name,
        createdAt: new Date(Number(r.created_at)).toISOString(),
        createdBy: r.created_by,
        editedAt: r.edited_at === null ? null : new Date(Number(r.edited_at)).toISOString(),
        editedBy: r.edited_by,
      })
      out.set(key, list)
    }
    return out
  }

  addResponse(input: {
    projectId: string
    category: string
    findingId: string
    body: string
    source: 'typed' | 'imported'
    sourceName?: string | null
    by?: string | null
  }): FindingResponse {
    const id = randomUUID()
    const now = Date.now()
    this.db.prepare(`INSERT INTO flow_report_responses
        (id, project_id, category, finding_id, body, source, source_name,
         created_at, created_by, edited_at, edited_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`)
      .run(id, input.projectId, input.category, input.findingId, input.body,
        input.source, input.sourceName ?? null, now, input.by ?? null)

    return {
      id,
      body: input.body,
      source: input.source,
      sourceName: input.sourceName ?? null,
      createdAt: new Date(now).toISOString(),
      createdBy: input.by ?? null,
      editedAt: null,
      editedBy: null,
    }
  }

  /** Revise the wording. `source` and `created_at` never move: an edited
   *  imported response is still an imported response, and saying otherwise
   *  would launder where it came from. */
  editResponse(id: string, body: string, by?: string | null): boolean {
    const res = this.db.prepare(
      'UPDATE flow_report_responses SET body = ?, edited_at = ?, edited_by = ? WHERE id = ?',
    ).run(body, Date.now(), by ?? null, id)
    return res.changes > 0
  }

  deleteResponse(id: string): boolean {
    return this.db.prepare('DELETE FROM flow_report_responses WHERE id = ?')
      .run(id).changes > 0
  }
```

Add `FindingResponse` to the type import from `./types.js` at the top of the file, and make sure `randomUUID` is imported:

```ts
import { randomUUID } from 'node:crypto'
```

(If `randomUUID` is already imported, leave the existing import alone.)

- [ ] **Step 4: Run them and watch them pass**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts -t "responses on a finding"`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/src/flow-reports/store.ts daemon/src/flow-reports/__tests__/store.test.ts
git commit -m "feat(flow-reports): add, edit and delete a response"
```

---

## Task 4: `isClosedBy` counts responses

**Files:**
- Modify: `daemon/src/flow-reports/types.ts:82-84`
- Modify: `daemon/src/flow-reports/report/summarize.ts:90,328,374,378`
- Modify: `daemon/src/flow-reports/store.ts:261`
- Test: `daemon/src/flow-reports/report/__tests__/summarize.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `daemon/src/flow-reports/report/__tests__/summarize.test.ts`:

```ts
describe('a resolution with nothing said for it', () => {
  it('does not close a finding when no response exists', () => {
    const f = finding('high', { status: 'resolved', resolution: because('resolved'), responses: [] })
    expect(sectionScore([f])).toBe(sectionScore([finding('high')]))
  })

  it('closes it once one response exists', () => {
    const f = finding('high', {
      status: 'resolved',
      resolution: because('resolved'),
      responses: [{
        id: 'r1', body: 'Fixed in 21a59a5.', source: 'typed', sourceName: null,
        createdAt: new Date().toISOString(), createdBy: null, editedAt: null, editedBy: null,
      }],
    })
    expect(sectionScore([f])).not.toBe(sectionScore([finding('high')]))
  })
})
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run daemon/src/flow-reports/report/__tests__/summarize.test.ts -t "nothing said for it"`
Expected: FAIL — `isClosedBy` still reads `reason`, so the first case closes the finding and both scores match.

- [ ] **Step 3: Change the signature**

In `daemon/src/flow-reports/types.ts`, replace the body of `isClosedBy`:

```ts
/**
 * Whether a resolution actually closes a finding.
 *
 * One place, because the score, the counts, the exports and the page all have
 * to agree about it. A resolution with no response is not a resolution — it is
 * an unfinished one — and the finding it names stays active. That rule used to
 * be "the reason is not blank"; it is now "at least one response exists", which
 * is the same rule counted rather than measured by string length.
 */
export function isClosedBy(
  r: FindingResolution | null | undefined,
  responseCount: number,
): boolean {
  return Boolean(r && responseCount > 0 && CLOSED_STATUSES.includes(r.status))
}
```

Add `responses` to the `Finding` interface in the same file, beside `resolution`:

```ts
  /** Every account of what was done about this finding, oldest first. Empty
   *  when nobody has said anything yet. */
  responses?: FindingResponse[]
```

- [ ] **Step 4: Update all four call sites**

`daemon/src/flow-reports/report/summarize.ts` — replace each of the four:

```ts
// line ~90
  const live = scorable.filter((f) => !isClosedBy(f.resolution, f.responses?.length ?? 0))

// line ~328
    const touched = s.findings.some((f) => isClosedBy(f.resolution, f.responses?.length ?? 0))

// line ~374
  const closed = all.filter((f) => isClosedBy(f.resolution, f.responses?.length ?? 0))

// line ~378
  const live = all.filter((f) => !isClosedBy(f.resolution, f.responses?.length ?? 0))
```

`daemon/src/flow-reports/store.ts` line ~261 is changed in Task 5, which is where the responses become available. Until then it will not typecheck; that is expected and Task 5 closes it.

- [ ] **Step 5: Run the test**

Run: `npx vitest run daemon/src/flow-reports/report/__tests__/summarize.test.ts`
Expected: PASS. If other tests in the file fail because they built findings without `responses`, add `responses: [{ id: 'r', body: 'x', source: 'typed', sourceName: null, createdAt: new Date().toISOString(), createdBy: null, editedAt: null, editedBy: null }]` to any that pass a `resolution` and expect it to close.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/flow-reports/types.ts daemon/src/flow-reports/report/summarize.ts daemon/src/flow-reports/report/__tests__/summarize.test.ts
git commit -m "fix(flow-reports): a resolution closes nothing until something is said for it"
```

---

## Task 5: `getRun` attaches responses

**Files:**
- Modify: `daemon/src/flow-reports/store.ts:245-265`
- Test: `daemon/src/flow-reports/__tests__/store.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `daemon/src/flow-reports/__tests__/store.test.ts`:

```ts
describe('a run reads its responses back', () => {
  it('attaches them to the finding they belong to', () => {
    const p = project()
    const run = store.createRun(p.id)
    store.saveSection(run.id, section({
      category: 'security_qa',
      findings: [{
        id: 'no robots.txt',
        category: 'security_qa',
        title: 'No robots.txt',
        severity: 'medium',
        confidence: 'medium',
        description: 'None found.',
        impact: 'Crawlers get no guidance.',
        evidence: [],
        recommendation: 'Add one.',
        status: 'open',
      }],
    }))
    store.addResponse({
      projectId: p.id, category: 'security_qa', findingId: 'no robots.txt',
      body: 'Added in 21a59a5.', source: 'typed',
    })

    const got = store.getRun(run.id)!
    const f = got.sections.find((s) => s.category === 'security_qa')!.findings[0]!
    expect(f.responses?.map((r) => r.body)).toEqual(['Added in 21a59a5.'])
  })

  // The whole point of keying on the title rather than the run.
  it('is still attached after a later run produces the same finding', () => {
    const p = project()
    const first = store.createRun(p.id)
    const one = section({
      category: 'security_qa',
      findings: [{
        id: 'no robots.txt',
        category: 'security_qa',
        title: 'No robots.txt',
        severity: 'medium',
        confidence: 'medium',
        description: 'None found.',
        impact: 'Crawlers get no guidance.',
        evidence: [],
        recommendation: 'Add one.',
        status: 'open',
      }],
    })
    store.saveSection(first.id, one)
    store.addResponse({
      projectId: p.id, category: 'security_qa', findingId: 'no robots.txt',
      body: 'Added in 21a59a5.', source: 'typed',
    })

    const second = store.createRun(p.id)
    store.saveSection(second.id, one)

    const f = store.getRun(second.id)!
      .sections.find((s) => s.category === 'security_qa')!.findings[0]!
    expect(f.responses?.map((r) => r.body)).toEqual(['Added in 21a59a5.'])
  })
})
```

`section()` and `project()` are the helpers already defined in this test file — `section()` in the `sections` describe block, `project()` near the top. `saveSection(runId, section)` is the real signature (`store.ts:414`). Move the `section` helper to module scope if it is not reachable from this describe block; do not define a second one.

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts -t "attaches them to the finding"`
Expected: FAIL — `f.responses` is undefined.

- [ ] **Step 3: Attach them in `getRun`**

In `daemon/src/flow-reports/store.ts`, in `getRun`, beside the existing `const decided = this.resolutions(row.project_id)`:

```ts
    const decided = this.resolutions(row.project_id)
    const said = this.responses(row.project_id)
```

and in the finding map, where `resolution` and `status` are set:

```ts
          const key = `${f.category}::${findingKey(f)}`
          const r = decided.get(key)
          const responses = said.get(key) ?? []
          return {
            ...f,
            responses,
            resolution: r
              ? { ...r, titleChanged: r.titleWhenResolved !== f.title }
              : undefined,
            status: isClosedBy(r, responses.length) ? r!.status : ('open' as const),
          }
```

Keep the surrounding code as it is; only the lines above change. The `adjusted` branch below it stays, but its condition becomes:

```ts
    const adjusted = decided.size === 0 && said.size === 0
      ? { sections, summary: stored }
      : rescoreAfterDecisions(sections, stored)
```

- [ ] **Step 4: Run the whole store suite**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts`
Expected: PASS, all tests.

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit -p daemon/tsconfig.json 2>&1 | grep flow-reports`
Expected: no output.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/flow-reports/store.ts daemon/src/flow-reports/__tests__/store.test.ts
git commit -m "feat(flow-reports): a finding carries its responses when it is read"
```

---

## Task 6: Migration — carry the existing reasons across

**Files:**
- Modify: `daemon/src/flow-reports/db.ts` (append to `DATA_MIGRATIONS`)
- Test: `daemon/src/flow-reports/__tests__/store.test.ts`

Read before writing: the resolutions table's own comment says rows carried from the run-scoped table are stored **with an empty reason on purpose**, so that they close nothing and come back for review. Those must not gain a response — inventing one would close findings nobody ever wrote about.

- [ ] **Step 1: Write the failing test**

Append to `daemon/src/flow-reports/__tests__/store.test.ts`. It writes a resolution the old way, straight into the table, then reopens the database so the migration runs:

```ts
describe('reasons written before responses existed', () => {
  it('becomes a response, keeping when it was resolved and by whom', () => {
    const p = project()
    const db = (store as unknown as { db: import('better-sqlite3').Database }).db
    db.prepare(`INSERT INTO flow_report_resolutions
        (project_id, category, finding_id, status, reason, title_when_resolved,
         resolved_at, resolved_by, last_edited_at, last_edited_by)
      VALUES (?, 'security_qa', 'no robots.txt', 'resolved', 'Added in 21a59a5.',
              'No robots.txt', 1700000000000, 'JenoU', NULL, NULL)`).run(p.id)
    db.prepare(`INSERT INTO flow_report_resolutions
        (project_id, category, finding_id, status, reason, title_when_resolved,
         resolved_at, resolved_by, last_edited_at, last_edited_by)
      VALUES (?, 'compliance', 'no privacy notice', 'resolved', '',
              'No privacy notice', 1700000000000, NULL, NULL, NULL)`).run(p.id)
    db.prepare('DELETE FROM flow_report_data_migrations').run()

    reopen()
    const said = store.responses(p.id)

    expect(said.get('security_qa::no robots.txt')?.[0]?.body).toBe('Added in 21a59a5.')
    expect(said.get('security_qa::no robots.txt')?.[0]?.createdBy).toBe('JenoU')
    expect(said.get('security_qa::no robots.txt')?.[0]?.source).toBe('typed')
  })

  it('leaves a deliberately blank reason alone, so it still closes nothing', () => {
    // Set up by the test above; asserted separately so a failure names which
    // half broke.
    const p = store.listProjects()[0]!
    expect(store.responses(p.id).get('compliance::no privacy notice')).toBeUndefined()
  })
})
```

`reopen()` is the helper already defined near the top of this test file — it closes the store and constructs a new `FlowReportStore` over the same file, which is what makes the migrations run again. Use it rather than reopening the database by hand.

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts -t "before responses existed"`
Expected: FAIL — no response rows exist.

- [ ] **Step 3: Write the migration**

Append to `DATA_MIGRATIONS` in `daemon/src/flow-reports/db.ts`:

```ts
  // 2. Reasons became responses.
  //
  // A finding can now hold many accounts of what was done about it, each one
  // editable and deletable on its own, which a single column of appended text
  // could never be. The reasons already written are real work — sixteen of them
  // on the machine this was built on — so they are carried across as the first
  // response on their finding, keeping when they were written and by whom.
  //
  // Rows with an empty reason are skipped deliberately. They came from the
  // run-scoped table that predates reasons entirely, and they are stored blank
  // so that they close nothing and come back for review. Giving them a response
  // would close findings that nobody has ever written a word about.
  //
  // `reason` is left in place rather than dropped. If this migration is wrong,
  // the original text is still there to read.
  (db) => {
    const rows = db.prepare(`SELECT project_id, category, finding_id, reason,
        resolved_at, resolved_by
      FROM flow_report_resolutions WHERE TRIM(reason) <> ''`).all() as Array<{
        project_id: string; category: string; finding_id: string; reason: string
        resolved_at: number; resolved_by: string | null
      }>

    const insert = db.prepare(`INSERT INTO flow_report_responses
        (id, project_id, category, finding_id, body, source, source_name,
         created_at, created_by, edited_at, edited_by)
      VALUES (?, ?, ?, ?, ?, 'typed', NULL, ?, ?, NULL, NULL)`)

    const tx = db.transaction(() => {
      for (const r of rows) {
        insert.run(randomUUID(), r.project_id, r.category, r.finding_id,
          r.reason, r.resolved_at, r.resolved_by)
      }
    })
    tx()
  },
```

Add `import { randomUUID } from 'node:crypto'` at the top of `db.ts` if it is not already there.

- [ ] **Step 4: Run it and watch it pass**

Run: `npx vitest run daemon/src/flow-reports/__tests__/store.test.ts -t "before responses existed"`
Expected: PASS, 2 tests.

- [ ] **Step 5: Run the whole daemon flow-reports suite**

Run: `npx vitest run daemon/src/flow-reports`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add daemon/src/flow-reports/db.ts daemon/src/flow-reports/__tests__/store.test.ts
git commit -m "feat(flow-reports): carry the written reasons across as responses"
```

---

## Task 7: Routes

**Files:**
- Modify: `daemon/src/flow-reports/routes.ts` (beside the existing `findings/status` route, ~line 375)

- [ ] **Step 1: Add the three routes**

```ts
  /**
   * Add a response to a finding, and optionally settle its status at the same
   * time. The two travel together because "here is what I did, and it is
   * resolved" is one action for the person doing it.
   *
   * The finding is checked against the run rather than taken on trust, so an id
   * matching nothing cannot be stored and then do nothing for ever.
   */
  app.post('/flow-reports/runs/:id/responses', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id as string
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'not found' })

    const body = (req.body ?? {}) as {
      category?: string; findingId?: string; body?: string; status?: string
    }
    const section = run.sections.find((s) => s.category === body.category)
    const finding = section?.findings.find((f) => f.id === String(body.findingId ?? ''))
    if (!section || !finding) {
      return reply.code(404).send({ error: 'no finding in this run matches that id' })
    }

    const text = String(body.body ?? '').trim()
    if (!text) return reply.code(400).send({ error: 'A resolution reason is required.' })

    store.addResponse({
      projectId: run.projectId,
      category: section.category,
      findingId: finding.id,
      body: text,
      source: 'typed',
    })

    if (body.status && body.status !== 'open') {
      const status = String(body.status) as FindingStatus
      if (!(FINDING_STATUSES as readonly string[]).includes(status)) {
        return reply.code(400).send({ error: `status must be one of ${FINDING_STATUSES.join(', ')}` })
      }
      store.saveResolution({
        projectId: run.projectId,
        category: section.category,
        findingId: finding.id,
        status: status as Exclude<FindingStatus, 'open'>,
        reason: '',
        title: finding.title,
      })
    }

    return { run: enrich(store.getRun(id)!), running: manager.isRunning(id) }
  })

  app.patch('/flow-reports/responses/:responseId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const responseId = (req.params as any).responseId as string
    const runId = String((req.query as any).runId ?? '')
    const text = String(((req.body ?? {}) as { body?: string }).body ?? '').trim()
    if (!text) return reply.code(400).send({ error: 'A resolution reason is required.' })
    if (!store.editResponse(responseId, text)) {
      return reply.code(404).send({ error: 'no such response' })
    }
    const run = store.getRun(runId)
    return { run: run ? enrich(run) : null }
  })

  /**
   * Remove one response. If it was the last one on a closed finding, the
   * finding reopens — `isClosedBy` counts responses, so this follows without
   * anything here doing it deliberately. The recomputed run goes back so the
   * page shows the score that results.
   */
  app.delete('/flow-reports/responses/:responseId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const responseId = (req.params as any).responseId as string
    const runId = String((req.query as any).runId ?? '')
    if (!store.deleteResponse(responseId)) {
      return reply.code(404).send({ error: 'no such response' })
    }
    const run = store.getRun(runId)
    return { run: run ? enrich(run) : null }
  })
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit -p daemon/tsconfig.json 2>&1 | grep flow-reports`
Expected: no output.

- [ ] **Step 3: Restart the daemon and confirm the routes register**

```bash
powershell -Command "Stop-ScheduledTask -TaskName FlowAgentDaemon; Start-Sleep -Seconds 2; Start-ScheduledTask -TaskName FlowAgentDaemon"
```

Then:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X DELETE http://127.0.0.1:5999/flow-reports/responses/nope
```

Expected: `401` — auth runs before the handler, which proves the route exists. A `404` means the daemon is still on old code.

Note: the task is configured `DisallowStartIfOnBatteries`, so it will not start while the machine is on battery. Stop the task before starting it; killing the node process alone leaves the launcher alive and `Start-ScheduledTask` is then ignored.

- [ ] **Step 4: Commit**

```bash
git add daemon/src/flow-reports/routes.ts
git commit -m "feat(flow-reports): routes to add, revise and remove a response"
```

---

## Task 8: The client calls

**Files:**
- Modify: `src/flow-reports/api.ts` (beside `setFindingStatus`, ~line 348)

- [ ] **Step 1: Add the type and the three calls**

```ts
export interface FindingResponse {
  id: string
  body: string
  source: 'typed' | 'imported'
  sourceName: string | null
  createdAt: string
  createdBy: string | null
  editedAt: string | null
  editedBy: string | null
}

/** Add an account of what was done, and optionally settle the status with it. */
export const addResponse = (
  runId: string, category: string, findingId: string, body: string, status?: FindingStatus,
) =>
  json<{ run: FlowReportRun; running: boolean }>(
    `/flow-reports/runs/${runId}/responses`,
    { method: 'POST', body: JSON.stringify({ category, findingId, body, status }) },
  )

export const editResponse = (responseId: string, runId: string, body: string) =>
  json<{ run: FlowReportRun | null }>(
    `/flow-reports/responses/${responseId}?runId=${encodeURIComponent(runId)}`,
    { method: 'PATCH', body: JSON.stringify({ body }) },
  )

/** Removing the last response on a closed finding reopens it, which is why the
 *  recomputed run comes back rather than an acknowledgement. */
export const deleteResponse = (responseId: string, runId: string) =>
  json<{ run: FlowReportRun | null }>(
    `/flow-reports/responses/${responseId}?runId=${encodeURIComponent(runId)}`,
    { method: 'DELETE' },
  )
```

Add `responses?: FindingResponse[]` to the `Finding` interface in the same file.

- [ ] **Step 2: Build**

Run: `npm run build`
Expected: `✓ built in …`. (A "chunks larger than 500 kB" warning is pre-existing.)

- [ ] **Step 3: Commit**

```bash
git add src/flow-reports/api.ts
git commit -m "feat(flow-reports): client calls for responses"
```

---

## Task 9: The responses panel

**Files:**
- Create: `src/flow-reports/ResponseList.tsx`
- Modify: `src/flow-reports/ReportView.tsx:435-491` (`FindingBlock`)

- [ ] **Step 1: Write `ResponseList.tsx`**

```tsx
// src/flow-reports/ResponseList.tsx
//
// The accounts of what was done about one finding, oldest first.
//
// Each is editable and deletable on its own. Deleting the last one on a closed
// finding reopens it — the score is computed from whether anything has been
// said, so the confirmation says that will happen rather than letting the
// number move without warning.

import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import type { FindingResponse } from './api.js'

const WHEN: Intl.DateTimeFormatOptions =
  { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }

export default function ResponseList({ responses, closing, onEdit, onDelete }: {
  responses: FindingResponse[]
  /** True when removing the last response would reopen the finding. */
  closing: boolean
  onEdit: (id: string, body: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (responses.length === 0) return null

  const save = async (id: string) => {
    if (!draft.trim() || busy) return
    setBusy(true)
    try { await onEdit(id, draft.trim()); setEditingId(null) } finally { setBusy(false) }
  }

  const remove = async (id: string) => {
    setBusy(true)
    try { await onDelete(id); setConfirmId(null) } finally { setBusy(false) }
  }

  return (
    <ul className="mt-3 space-y-2">
      {responses.map((r) => (
        <li key={r.id} className="rounded-lg border border-white/10 bg-black/25 p-3">
          <div className="flex items-center gap-2 text-[10.5px] text-white/35">
            <span>{new Date(r.createdAt).toLocaleString(undefined, WHEN)}</span>
            {r.source === 'imported' && (
              <span title={r.sourceName ?? 'an uploaded document'}>
                · imported{r.sourceName ? ` from ${r.sourceName}` : ''}
              </span>
            )}
            {r.editedAt && (
              <span>· edited {new Date(r.editedAt).toLocaleString(undefined, WHEN)}</span>
            )}
            <span className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setDraft(r.body); setEditingId(r.id); setConfirmId(null) }}
                title="Revise this response"
                aria-label="Revise this response"
                className="rounded p-0.5 text-white/30 transition-colors hover:text-white/70"
              >
                <Pencil size={11} />
              </button>
              <button
                type="button"
                onClick={() => { setConfirmId(r.id); setEditingId(null) }}
                title="Remove this response"
                aria-label="Remove this response"
                className="rounded p-0.5 text-white/30 transition-colors
                  hover:text-[color:var(--color-danger)]"
              >
                <Trash2 size={11} />
              </button>
            </span>
          </div>

          {editingId === r.id ? (
            <>
              <textarea
                value={draft}
                rows={3}
                onChange={(e) => setDraft(e.target.value)}
                className="mt-2 w-full resize-y rounded-md border border-white/12 bg-black/40
                  px-2.5 py-2 text-[12px] leading-relaxed text-white/85 outline-none"
              />
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={!draft.trim() || busy}
                  onClick={() => void save(r.id)}
                  className="rounded-md px-3 py-1 text-[11.5px] font-medium transition-colors
                    disabled:cursor-not-allowed disabled:opacity-40"
                  style={{
                    border: '1px solid var(--color-success-border)',
                    background: 'var(--color-success-bg)',
                    color: 'var(--color-success)',
                  }}
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="text-[11.5px] text-white/45 transition-colors hover:text-white/80"
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <p className="mt-1.5 whitespace-pre-wrap text-[12px] leading-relaxed text-white/80">
              {r.body}
            </p>
          )}

          {confirmId === r.id && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px]">
              <span className="text-white/60">
                {closing && responses.length === 1
                  ? 'This is the only response. Removing it reopens the finding and '
                    + 'puts its score back.'
                  : 'Remove this response for good?'}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove(r.id)}
                className="font-medium disabled:opacity-40"
                style={{ color: 'var(--color-danger)' }}
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => setConfirmId(null)}
                className="text-white/40 transition-colors hover:text-white/70"
              >
                No
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
```

- [ ] **Step 2: Use it in `FindingBlock`**

In `src/flow-reports/ReportView.tsx`, import it:

```tsx
import ResponseList from './ResponseList.js'
```

Replace the derived `needsReason` line (~455):

```tsx
  const responses = f.responses ?? []
  // A resolution with nothing said for it is an unfinished one. It keeps its
  // place and asks for the account that was never given.
  const needsReason = Boolean(r) && responses.length === 0
```

And render the list where the single stored reason is shown today, passing the handlers through from the props added in Step 3:

```tsx
      <ResponseList
        responses={responses}
        closing={done}
        onEdit={async (id, body) => { await onEditResponse?.(id, body) }}
        onDelete={async (id) => { await onDeleteResponse?.(id) }}
      />
```

- [ ] **Step 3: Thread the two handlers**

Add to `FindingBlock`'s props:

```tsx
  onEditResponse?: (responseId: string, body: string) => Promise<void>
  onDeleteResponse?: (responseId: string) => Promise<void>
```

Add the same two to `SectionBlock`'s props and pass them down to each `FindingBlock`, then to `ReportView`'s props, and build them in `ReportView` beside the existing `resolve`:

```tsx
  const editOne = onRunChange
    ? async (responseId: string, body: string) => {
      const res = await editResponse(responseId, run.id, body)
      if (res.run) onRunChange(res.run)
    }
    : undefined

  const deleteOne = onRunChange
    ? async (responseId: string) => {
      const res = await deleteResponse(responseId, run.id)
      if (res.run) onRunChange(res.run)
    }
    : undefined
```

Import `editResponse` and `deleteResponse` from `./api.js`, and change the existing `save` in `FindingBlock` to call `addResponse` rather than `setFindingStatus`:

```tsx
  const save = async () => {
    setTouched(true)
    if (!onAddResponse || saving || !reason.trim()) return
    setSaving(true)
    try {
      await onAddResponse(f, reason.trim(), 'resolved')
      setEditing(false)
      setReason('')
    } finally { setSaving(false) }
  }
```

with `onAddResponse` threaded the same way, built in `ReportView` as:

```tsx
  const addOne = onRunChange
    ? async (f: Finding, body: string, status: FindingStatus) => {
      const res = await addResponse(run.id, f.category, f.id, body, status)
      onRunChange(res.run)
    }
    : undefined
```

- [ ] **Step 4: Build**

Run: `npm run build`
Expected: `✓ built in …`

- [ ] **Step 5: Verify in the browser**

The daemon must be running (Task 7, Step 3). Open a report with at least one resolved finding and check, without reloading between steps:

1. the existing reason appears as a response with its original date
2. adding a second response leaves the first in place
3. editing one changes its text and adds an "edited" date
4. deleting one of two leaves the other and the score does not move
5. deleting the last one on a resolved finding reopens it and the score returns

- [ ] **Step 6: Commit**

```bash
git add src/flow-reports/ResponseList.tsx src/flow-reports/ReportView.tsx
git commit -m "feat(flow-reports): a finding holds a thread of responses"
```

---

## Task 10: Push

- [ ] **Step 1: Run everything**

```bash
npx vitest run daemon/src/flow-reports src/flow-reports
npm run build
```

Expected: all tests pass, build clean.

- [ ] **Step 2: Push both branches**

```bash
git push origin v2-production
git push origin HEAD:master
```

---

## What this plan does not build

The document parser, the import preview, the `noted` status and a `STATUS_LABEL` for `accepted_risk` are phases 3 and 4 of the spec and are a second plan. After this one, responses are saved, editable, deletable and persist across rescans — the thing asked for — with no upload yet.
