# FlowAgent — Venture Flow Stage Data Loss Fix

**Status:** ROOT CAUSE CONFIRMED — not a UI guard issue, not a parser issue. The daemon SQLite schema has no columns for stage data, so every `saveItem()` silently drops stage1–stage6, stageErrors, stageRaw, compositeScore, and schemaVersion. The next `loadItems()` returns the row without them, the UI sees `undefined`, and renders the "No X yet" empty state — even though the status column correctly persists as `complete`.

This is the single bug behind every screenshot: Overview shows fine because its data lives in real columns (`concept_title`, `short_summary`, `composite_score` — wait, **no, even `composite_score` is missing**, see §1.2). Pain Map, Solutions, Feasibility, Scorecard, and Report are empty because the stages they read **never reach disk**.

---

## 1. Root cause — daemon schema is missing 9 columns

### 1.1 Evidence

**File:** `daemon/src/venture-flow/db.ts` (full file, 26 lines):

```ts
db.prepare(`CREATE TABLE IF NOT EXISTS venture_flow_items (
  id                    TEXT PRIMARY KEY,
  title                 TEXT NOT NULL,
  problem_statement     TEXT NOT NULL,
  status                TEXT NOT NULL DEFAULT 'draft',
  wedge                 TEXT,
  idea_score            INTEGER,
  short_summary         TEXT,
  concept_title         TEXT,
  markdown_output       TEXT,
  assumptions_json      TEXT NOT NULL DEFAULT '[]',
  evidence_summary_json TEXT NOT NULL DEFAULT '[]',
  tools_used_json       TEXT NOT NULL DEFAULT '[]',
  run_logs_json         TEXT NOT NULL DEFAULT '[]',
  error_message         TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
)`).run()
```

**Missing columns** (compared to what `ventureFlowRunner.js` writes and `VentureFlowDetail.jsx` reads):

| Field the client writes | Daemon column? | Effect |
|---|---|---|
| `stage1` (Overview object) | ❌ missing | dropped on save |
| `stage2` (pain points array) | ❌ missing | dropped → "No pain points or solutions yet" |
| `stage3` (solutions array) | ❌ missing | dropped → blank solutions tab |
| `stage4` (feasibility factors array) | ❌ missing | dropped → "No feasibility factors loaded" |
| `stage5` (scorecard object) | ❌ missing | dropped → "No scorecard yet" |
| `stage6` (report object) | ❌ missing | dropped → "No report generated yet" |
| `stageErrors` (per-stage status map) | ❌ missing | dropped → `stageFailedFor()` returns null → empty state instead of failure card |
| `stageRaw` (per-stage debug tails) | ❌ missing | dropped → failure cards can never show raw preview |
| `compositeScore` (number) | ❌ missing (despite `idea_score` existing — different field, not aliased) | dropped — ring would show NaN/null but `ScoreRing` guard now hides it |
| `schemaVersion` | ❌ missing | every load returns v1-looking items → `migrateV1ToV2` re-stamps them (mostly harmless but masks the real issue) |
| `deepResearchEnabled` | ❌ missing | toggle resets on every reload |

**File:** `daemon/src/venture-flow/ventureFlowService.ts`, `upsertItem()` lines 71–108: the SQL `INSERT … VALUES` and the `ON CONFLICT DO UPDATE SET` clauses **also list only the 15 columns above**. There is no `excluded.stage1_json`, no `excluded.stage_errors_json`, nothing. The client sends the fields, the JSON body is parsed by the route, the service object literally ignores them.

**Why Overview tab shows content:** stage 1 mostly populates `conceptTitle` and `shortSummary` (via the s6/s1 extract paths in the runner) — those have real columns. Stage 1's structured payload (problem statement summary, etc.) actually doesn't render in Overview from `item.stage1`; Overview pulls from `item.title`, `item.problemStatement`, `item.conceptTitle`, `item.shortSummary`, `item.compositeScore` — three of which **are** in the schema. That's why Overview survives and every other tab dies.

**Why status shows "Complete":** `status` IS a real column, the final `saveItem` writes `status: 'complete'`, the daemon persists it. The badge reads `item.status`. So the card looks done even though the data behind it is gone.

### 1.2 Secondary bug found while investigating

`upsertItem()` line 76: `VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)` has **16 placeholders**, but the column list above it (lines 71–75) names **15 columns**. Either an extra `?` was added without a column, or a column was removed without dropping the `?`. better-sqlite3 will throw `RangeError: Too few parameter values were provided` at runtime — except the `.run()` call passes 16 args (lines 92–107: id, title, problemStatement, status, wedge, ideaScore, shortSummary, conceptTitle, markdownOutput, assumptions, evidenceSummary, toolsUsed, runLogs, error, createdAt, now = 16). So it's actually a 16-col INSERT with one extra placeholder/value mismatch — count the column names again: id, title, problem_statement, status, wedge, idea_score, short_summary, concept_title, markdown_output, assumptions_json, evidence_summary_json, tools_used_json, run_logs_json, error_message, created_at, updated_at = **16**. OK, the counts match. False alarm. Leaving this note so you don't waste time re-counting — they're 16 and 16.

---

## 2. The fix — extend the daemon schema and round-trip the stage data

This is the only real fix. UI guards, retry buttons, "show failure card when status=complete but data missing" — all of those are bandaids over the same hole: **the data isn't on disk**.

### 2.1 Migration (additive — won't break existing rows)

**File:** `daemon/src/venture-flow/db.ts`

Replace the file with:

```ts
// daemon/src/venture-flow/db.ts
import type Database from 'better-sqlite3'

export function initVentureFlowDb(db: Database.Database): void {
  // Base table (existing rows preserved by IF NOT EXISTS)
  db.prepare(`CREATE TABLE IF NOT EXISTS venture_flow_items (
    id                    TEXT PRIMARY KEY,
    title                 TEXT NOT NULL,
    problem_statement     TEXT NOT NULL,
    status                TEXT NOT NULL DEFAULT 'draft',
    wedge                 TEXT,
    idea_score            INTEGER,
    short_summary         TEXT,
    concept_title         TEXT,
    markdown_output       TEXT,
    assumptions_json      TEXT NOT NULL DEFAULT '[]',
    evidence_summary_json TEXT NOT NULL DEFAULT '[]',
    tools_used_json       TEXT NOT NULL DEFAULT '[]',
    run_logs_json         TEXT NOT NULL DEFAULT '[]',
    error_message         TEXT,
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL
  )`).run()

  db.prepare(`CREATE INDEX IF NOT EXISTS idx_vfi_status     ON venture_flow_items(status)`).run()
  db.prepare(`CREATE INDEX IF NOT EXISTS idx_vfi_created_at ON venture_flow_items(created_at DESC)`).run()

  // ── Additive migrations: stage payloads ────────────────────────────────
  // SQLite ALTER TABLE ADD COLUMN is safe and idempotent-via-try/catch.
  // We wrap each in its own try because PRAGMA table_info() lookups
  // would be more code for the same effect.
  const addColumn = (sql: string) => {
    try { db.prepare(sql).run() } catch (e: any) {
      // SQLite throws "duplicate column name" if it already exists — ignore.
      if (!String(e?.message || '').includes('duplicate column name')) throw e
    }
  }

  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage1_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage2_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage3_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage4_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage5_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage6_json        TEXT`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage_errors_json  TEXT NOT NULL DEFAULT '{}'`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN stage_raw_json     TEXT NOT NULL DEFAULT '{}'`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN composite_score    REAL`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN schema_version     INTEGER NOT NULL DEFAULT 2`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN deep_research_enabled INTEGER NOT NULL DEFAULT 0`)
  addColumn(`ALTER TABLE venture_flow_items ADD COLUMN source             TEXT`)
}
```

Notes:
- `ALTER TABLE ADD COLUMN` is the safe SQLite pattern for additive migrations. Existing rows get NULL/default for the new columns and continue to work.
- Stages 1–6 use **nullable JSON TEXT**, not `NOT NULL`, because "stage didn't run yet" must be distinguishable from "stage ran and produced data".
- `stage_errors_json` and `stage_raw_json` default to `'{}'` (empty object) because the UI reads them as objects and would crash on `JSON.parse(null)`.
- `composite_score` is `REAL` (not INTEGER) — scores can be like `7.4`.
- `deep_research_enabled` uses 0/1 (SQLite has no BOOL).

### 2.2 Service — round-trip the new fields

**File:** `daemon/src/venture-flow/ventureFlowService.ts`

Update the `VentureFlowItem` interface (lines 5–22) to include the missing fields:

```ts
export interface VentureFlowItem {
  id: string
  title: string
  problemStatement: string
  status: 'draft' | 'running' | 'complete' | 'failed' | 'partial'
  wedge: string | null
  ideaScore: number | null
  shortSummary: string | null
  conceptTitle: string | null
  markdownOutput: string | null
  assumptions: string[]
  evidenceSummary: string[]
  toolsUsed: string[]
  runLogs: string[]
  error: string | null
  createdAt: string
  updatedAt: string

  // ── Stage data ──
  stage1: any | null
  stage2: any | null
  stage3: any | null
  stage4: any | null
  stage5: any | null
  stage6: any | null
  stageErrors: Record<string, string | null>
  stageRaw: Record<string, string>
  compositeScore: number | null
  schemaVersion: number
  deepResearchEnabled: boolean
  source: string | null
}
```

Update `rowToItem()` (lines 24–43) to deserialize the new columns:

```ts
function rowToItem(row: any): VentureFlowItem {
  const parseJson = (s: any, fallback: any) => {
    if (s == null) return fallback
    try { return JSON.parse(s) } catch { return fallback }
  }
  return {
    id:               row.id,
    title:            row.title,
    problemStatement: row.problem_statement,
    status:           row.status,
    wedge:            row.wedge ?? null,
    ideaScore:        row.idea_score ?? null,
    shortSummary:     row.short_summary ?? null,
    conceptTitle:     row.concept_title ?? null,
    markdownOutput:   row.markdown_output ?? null,
    assumptions:      parseJson(row.assumptions_json,      []),
    evidenceSummary:  parseJson(row.evidence_summary_json, []),
    toolsUsed:        parseJson(row.tools_used_json,       []),
    runLogs:          parseJson(row.run_logs_json,         []),
    error:            row.error_message ?? null,
    createdAt:        row.created_at,
    updatedAt:        row.updated_at,

    stage1:              parseJson(row.stage1_json, null),
    stage2:              parseJson(row.stage2_json, null),
    stage3:              parseJson(row.stage3_json, null),
    stage4:              parseJson(row.stage4_json, null),
    stage5:              parseJson(row.stage5_json, null),
    stage6:              parseJson(row.stage6_json, null),
    stageErrors:         parseJson(row.stage_errors_json, {}),
    stageRaw:            parseJson(row.stage_raw_json, {}),
    compositeScore:      row.composite_score ?? null,
    schemaVersion:       row.schema_version ?? 2,
    deepResearchEnabled: !!row.deep_research_enabled,
    source:              row.source ?? null,
  }
}
```

Replace `upsertItem()` (lines 69–110) with:

```ts
upsertItem(item: VentureFlowItem & Record<string, any>): VentureFlowItem {
  const now = new Date().toISOString()
  this.db.prepare(`INSERT INTO venture_flow_items (
    id, title, problem_statement, status, wedge, idea_score,
    short_summary, concept_title, markdown_output,
    assumptions_json, evidence_summary_json, tools_used_json, run_logs_json,
    error_message, created_at, updated_at,
    stage1_json, stage2_json, stage3_json, stage4_json, stage5_json, stage6_json,
    stage_errors_json, stage_raw_json,
    composite_score, schema_version, deep_research_enabled, source
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET
    title                 = excluded.title,
    problem_statement     = excluded.problem_statement,
    status                = excluded.status,
    wedge                 = excluded.wedge,
    idea_score            = excluded.idea_score,
    short_summary         = excluded.short_summary,
    concept_title         = excluded.concept_title,
    markdown_output       = excluded.markdown_output,
    assumptions_json      = excluded.assumptions_json,
    evidence_summary_json = excluded.evidence_summary_json,
    tools_used_json       = excluded.tools_used_json,
    run_logs_json         = excluded.run_logs_json,
    error_message         = excluded.error_message,
    updated_at            = excluded.updated_at,
    stage1_json           = excluded.stage1_json,
    stage2_json           = excluded.stage2_json,
    stage3_json           = excluded.stage3_json,
    stage4_json           = excluded.stage4_json,
    stage5_json           = excluded.stage5_json,
    stage6_json           = excluded.stage6_json,
    stage_errors_json     = excluded.stage_errors_json,
    stage_raw_json        = excluded.stage_raw_json,
    composite_score       = excluded.composite_score,
    schema_version        = excluded.schema_version,
    deep_research_enabled = excluded.deep_research_enabled,
    source                = excluded.source`).run(
    item.id,
    item.title,
    item.problemStatement,
    item.status,
    item.wedge ?? null,
    item.ideaScore ?? null,
    item.shortSummary ?? null,
    item.conceptTitle ?? null,
    item.markdownOutput ?? null,
    JSON.stringify(item.assumptions ?? []),
    JSON.stringify(item.evidenceSummary ?? []),
    JSON.stringify(item.toolsUsed ?? []),
    JSON.stringify(item.runLogs ?? []),
    item.error ?? null,
    item.createdAt ?? now,
    now,
    item.stage1 == null ? null : JSON.stringify(item.stage1),
    item.stage2 == null ? null : JSON.stringify(item.stage2),
    item.stage3 == null ? null : JSON.stringify(item.stage3),
    item.stage4 == null ? null : JSON.stringify(item.stage4),
    item.stage5 == null ? null : JSON.stringify(item.stage5),
    item.stage6 == null ? null : JSON.stringify(item.stage6),
    JSON.stringify(item.stageErrors ?? {}),
    JSON.stringify(item.stageRaw ?? {}),
    item.compositeScore ?? null,
    item.schemaVersion ?? 2,
    item.deepResearchEnabled ? 1 : 0,
    item.source ?? null,
  )
  return this.getItem(item.id)!
}
```

Critical: the column list has 28 names, the `VALUES` clause has 28 `?`, and `.run()` is called with 28 arguments. Count twice before shipping. The original file's bug pattern (silent column drop) is exactly the kind of mistake that resurfaces when extending this.

### 2.3 Route — accept the new fields in the request body

**File:** `daemon/src/venture-flow/routes.ts`

The route currently does something like `service.upsertItem(req.body)`. If it has an explicit allowlist of fields (some routes do this for safety), add the new fields. If it just passes the parsed JSON through, no change needed — but read the file and confirm. If you find a schema validator (e.g. zod) here, extend its shape with the new fields.

```bash
# Check it:
cat daemon/src/venture-flow/routes.ts
```

If the route uses a body schema, it needs to permit: `stage1`, `stage2`, `stage3`, `stage4`, `stage5`, `stage6`, `stageErrors`, `stageRaw`, `compositeScore`, `schemaVersion`, `deepResearchEnabled`, `source`.

---

## 3. After you rebuild the daemon — verify

```powershell
# In the daemon directory
cd C:\Users\JenoU\Desktop\FlowMap\daemon
npm run build     # or whatever transpiles the TS

# Kill any running daemon on 9099 first.
# Then restart it. The ALTER TABLE migrations run on next startup.

# Verify the schema:
# Open the daemon's SQLite file in a viewer (DB Browser for SQLite, or sqlite3 CLI):
# .schema venture_flow_items
# Should now list all 28 columns including stage1_json … source.
```

In the app:
1. Open the existing "Finny Budgeting tool" idea card. It will still show empty tabs because **the past data is already lost** — the daemon never wrote it. There's no recovery for that run.
2. Click **Rerun**. Wait for all 6 stages to finish.
3. Click through Pain Map, Solutions, Feasibility, Scorecard, Report. They should now show content for the stages that parsed successfully, and a `StageFailureCard` (with raw preview) for any that didn't.

If a tab still shows empty after a clean rerun, the failure mode is at the **parser** layer (stage's `extract()` returning `{ data: null, status: 'parse-failed' }`) — NOT the storage layer. Then we widen the prompt or relax the schema. We're not at that layer yet — fix storage first.

---

## 4. Then a small UI safety net (separate, do AFTER §2 ships)

These are no-ops once storage works, but they prevent the same class of bug from going invisible again.

### 4.1 Detail view — show failure card when status=complete but stage data is null

**File:** `src/views/VentureFlowDetail.jsx`, lines 352–358.

Current:
```jsx
function stageFailedFor(tabId) {
  const meta = TAB_STAGE[tabId]
  if (!meta) return null
  const status = stageErrors[meta.key]
  if (status == null) return null  // null = success, undefined = not run (legacy)
  return meta
}
```

Replace with:
```jsx
function stageFailedFor(tabId) {
  const meta = TAB_STAGE[tabId]
  if (!meta) return null

  const errStatus = stageErrors[meta.key]
  const stageVal  = item[meta.key]

  // Explicit failure recorded by the runner — definitely show the failure card.
  if (typeof errStatus === 'string' && errStatus.length) return meta

  // Item claims to be complete but the stage payload is missing.
  // This is the "storage dropped my data" or "rerun half-finished" case.
  // Show the failure card so the user sees something actionable instead
  // of "No X yet" — that empty-state should only ever appear for drafts.
  if (item.status === 'complete' && stageVal == null) {
    return { ...meta, missing: true }
  }

  return null
}
```

And in `StageFailureCard`, branch on `meta.missing` to render a clearer message: *"Stage N didn't produce output on the last run. Click Rerun to try again. If this keeps happening, the model may be too small for this prompt — try a 7B+ model in Settings → System."*

### 4.2 Runner — require minimum 4 of 6 stages to mark complete

**File:** `src/venture-flow/ventureFlowRunner.js`, line 147.

Current:
```js
const successCount = STAGES.filter(({ key }) => stageData[key] != null).length
if (successCount === 0) {
  throw new Error(
    'No output received from Flow AI. Make sure Ollama is running and a model is loaded (Settings → System).',
  )
}
```

Replace with:
```js
const successCount = STAGES.filter(({ key }) => stageData[key] != null).length

if (successCount === 0) {
  throw new Error(
    'No output received from Flow AI. Make sure Ollama is running and a model is loaded (Settings → System).',
  )
}

// Final status reflects completeness honestly.
// - 6/6 → complete
// - 1–5/6 → partial (user sees re-run prompt; failure cards show on missing tabs)
const finalStatus = successCount === STAGES.length ? 'complete' : 'partial'
```

Then in the final save (lines 178–200), use `status: finalStatus` instead of the hardcoded `'complete'`, and add to `runLogs`: `successCount === STAGES.length ? 'Analysis complete' : \`Partial run: \${successCount}/6 stages completed. Re-run to retry.\``

Note: the `STATUS_BADGE` map in `VentureFlowDetail.jsx` already needs a `partial` entry. If it doesn't have one, add: `partial: { label: 'Partial', bg: 'rgba(245,158,11,0.12)', color: 'var(--color-warning)', border: 'rgba(245,158,11,0.3)' }`.

### 4.3 Normalize stageErrors before save

In the runner, right before each `saveItem` call (the incremental one at line 131 and the final one at line 178), normalize:

```js
const normalizedStageErrors = Object.fromEntries(
  STAGES.map(({ key }) => [key, stageErrors[key] ?? (stageData[key] == null ? 'not-run' : null)])
)
```

Pass `stageErrors: normalizedStageErrors`. This makes the map exhaustive — every stage has an entry — so the UI can never see `undefined` and fall through to the empty-state branch.

---

## 5. Why this slipped through

The daemon ships as a separate compiled artifact. When stage data was added to the client schema (the v2 migration in `ventureFlowStorage.js:49–72`), nobody touched the daemon schema. The localStorage fallback path (`lsRead`/`lsPersist` in the same file) was being exercised in dev with the daemon offline — so stages persisted via the JSON blob in localStorage and tabs rendered. The moment the daemon came online, the client started routing through `api.upsertItem()`, the daemon swallowed the new fields, and the bug appeared but only for users hitting the daemon path.

This is anti-pattern **#37 — When the storage layer is split client/server, every field added to the client model must be added to the server schema in the same PR.** Add to the running list (now #1–37).

A related miss: the route layer should reject (or warn on) unknown fields in the request body. Right now it silently drops them. Even a `console.warn('[venture-flow] upsertItem: ignored unknown field "stage2"')` would have caught this in dev within a single rerun. Worth adding to the route handler:

```ts
const knownFields = new Set([
  'id','title','problemStatement','status','wedge','ideaScore',
  'shortSummary','conceptTitle','markdownOutput','assumptions',
  'evidenceSummary','toolsUsed','runLogs','error','createdAt','updatedAt',
  'stage1','stage2','stage3','stage4','stage5','stage6',
  'stageErrors','stageRaw','compositeScore','schemaVersion',
  'deepResearchEnabled','source',
])
for (const k of Object.keys(req.body)) {
  if (!knownFields.has(k)) console.warn(`[venture-flow] upsertItem: ignored unknown field "${k}"`)
}
```

---

## 6. Ship order

1. **`daemon/src/venture-flow/db.ts`** — add the ALTER TABLE migrations.
2. **`daemon/src/venture-flow/ventureFlowService.ts`** — extend interface, `rowToItem`, `upsertItem`.
3. **`daemon/src/venture-flow/routes.ts`** — confirm the body passes through (likely no change).
4. Rebuild daemon. Restart.
5. **`src/venture-flow/ventureFlowRunner.js`** — normalize `stageErrors` and use `partial` status when not all 6 succeed.
6. **`src/views/VentureFlowDetail.jsx`** — `stageFailedFor` widened guard, `STATUS_BADGE.partial` added.
7. Hard refresh the app.
8. Rerun the "Finny Budgeting tool" idea. Tabs should populate or show clear failure cards.

The old card itself won't recover — the data it lost is gone. If the user has any other ideas in the same state, they all need a rerun. There's no migration path because the daemon never had the data to back-fill from.

---

## 7. Open question — answer when convenient

Are stage 2–6 actually returning parsed JSON on the user's local Ollama (llama3.2:3b)? If 3B is too small to follow the multi-stage schemas reliably, even after this storage fix the user will see lots of `StageFailureCard` instances. We won't know until storage works. If parse failures are frequent post-fix, recommend bumping to a 7B model or switching to a JSON-mode-capable backend for stages 2, 4, and 5 (the most schema-strict ones).
