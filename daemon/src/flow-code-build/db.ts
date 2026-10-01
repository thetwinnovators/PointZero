// daemon/src/flow-code-build/db.ts
//
// Schema for Flow Code › Build. M1 needs only the two tables the execution
// engine cannot work without: the record of what was asked and decided, and
// the grants that let a repeat of the same action through without asking again.
//
// Approvals are stored, not just held in memory, for one reason: a decision is
// the user's, and a run that is cancelled or a daemon that restarts must not
// quietly lose the fact that something was denied. The run record is also the
// only place anyone can later check what a build was allowed to do.

import type Database from 'better-sqlite3'

const TABLES = [
  `CREATE TABLE IF NOT EXISTS fcb_projects (
    id             TEXT PRIMARY KEY,
    slug           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    workspace_path TEXT NOT NULL,
    settings_json  TEXT NOT NULL DEFAULT '{}',
    created_at     TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS fcb_runs (
    id            TEXT PRIMARY KEY,
    project_id    TEXT NOT NULL,
    input_json    TEXT NOT NULL,
    status        TEXT NOT NULL,
    current_phase TEXT,
    error         TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  )`,

  // One row per phase per run, written when the run starts rather than as each
  // phase is reached — so a resumed run can see the whole shape of the work,
  // including what has not happened yet, without inferring it.
  `CREATE TABLE IF NOT EXISTS fcb_phase_nodes (
    id              TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL,
    phase           TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending',
    depends_on_json TEXT NOT NULL DEFAULT '[]',
    inputs_json     TEXT NOT NULL DEFAULT '[]',
    outputs_json    TEXT NOT NULL DEFAULT '[]',
    evidence_json   TEXT NOT NULL DEFAULT '[]',
    decisions_json  TEXT NOT NULL DEFAULT '[]',
    model           TEXT,
    started_at      TEXT,
    completed_at    TEXT,
    error           TEXT,
    UNIQUE (run_id, phase)
  )`,

  `CREATE TABLE IF NOT EXISTS fcb_artifacts (
    id         TEXT PRIMARY KEY,
    run_id     TEXT NOT NULL,
    phase      TEXT NOT NULL,
    kind       TEXT NOT NULL,
    path       TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,

  // Results are stored truncated: this is an audit trail of what the agent did,
  // not a cache of what it read back.
  `CREATE TABLE IF NOT EXISTS fcb_tool_calls (
    id          TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL,
    phase       TEXT NOT NULL,
    tool        TEXT NOT NULL,
    args_json   TEXT NOT NULL,
    result_json TEXT,
    error       TEXT,
    duration_ms INTEGER,
    approval_id TEXT,
    created_at  TEXT NOT NULL
  )`,

  // Directions proposed, chosen and rejected — so later runs on this project
  // are not offered the same three looks again (spec §4.8).
  `CREATE TABLE IF NOT EXISTS fcb_design_memory (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL,
    run_id          TEXT NOT NULL,
    direction_id    TEXT NOT NULL,
    name            TEXT NOT NULL,
    signature       TEXT NOT NULL,
    density         TEXT NOT NULL,
    palette         TEXT NOT NULL,
    type_family     TEXT NOT NULL,
    chosen          INTEGER NOT NULL DEFAULT 0,
    rejected_reason TEXT,
    created_at      TEXT NOT NULL
  )`,

  // One row per critique iteration, with its scores and screenshots, so the UI
  // can scrub through the history rather than only showing the last verdict.
  `CREATE TABLE IF NOT EXISTS fcb_critique_rounds (
    id           TEXT PRIMARY KEY,
    run_id       TEXT NOT NULL,
    iteration    INTEGER NOT NULL,
    scores_json  TEXT NOT NULL,
    issues_json  TEXT NOT NULL,
    shots_json   TEXT NOT NULL,
    total        INTEGER NOT NULL,
    verdict      TEXT NOT NULL,
    created_at   TEXT NOT NULL
  )`,

  // The conversation with the model about a workspace — the part of working in
  // an editor that is not a phase. Persisted so a restart does not lose what
  // was asked for half way through a change.
  `CREATE TABLE IF NOT EXISTS fcb_chat_messages (
    id          TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL,
    role        TEXT NOT NULL,
    content     TEXT NOT NULL,
    files_json  TEXT NOT NULL DEFAULT '[]',
    created_at  TEXT NOT NULL
  )`,

  // One row per request. `key` is the grant identity from commandTiers
  // (`npm:install`), deliberately narrower than the command name so that
  // allowing one npm subcommand does not allow the rest of npm.
  `CREATE TABLE IF NOT EXISTS fcb_approvals (
    id          TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL,
    project_id  TEXT NOT NULL,
    key         TEXT NOT NULL,
    action      TEXT NOT NULL,
    reason      TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TEXT NOT NULL,
    decided_at  TEXT
  )`,

  // A "Allow for project" grant. Scoped to the project rather than the run,
  // because the user is answering about the project's workspace, not about one
  // attempt at it.
  `CREATE TABLE IF NOT EXISTS fcb_permissions (
    project_id  TEXT NOT NULL,
    key         TEXT NOT NULL,
    granted_at  TEXT NOT NULL,
    PRIMARY KEY (project_id, key)
  )`,
]

const INDEXES = [
  /*
   * Every change to a file in a workspace, and how to undo it.
   *
   * The pre-hash points at a snapshot blob; the post-hash is what was written.
   * Both are recorded because that is what makes a mutation *checkable* rather
   * than merely logged: a rollback can confirm the file is still what this row
   * says it became before putting the old bytes back, and refuse when somebody
   * has edited it by hand in between.
   *
   * `pre_hash` is null for a creation — there was nothing to keep — and the
   * rollback for one is a delete.
   */
  `CREATE TABLE IF NOT EXISTS fcb_mutations (
    id            TEXT PRIMARY KEY,
    run_id        TEXT NOT NULL,
    phase         TEXT,
    tool_call_id  TEXT,
    operation     TEXT NOT NULL,
    rel_path      TEXT NOT NULL,
    pre_hash      TEXT,
    post_hash     TEXT,
    bytes_before  INTEGER,
    bytes_after   INTEGER,
    reason        TEXT,
    rolled_back   INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL
  )`,

  /*
   * Every command this system has run, and what it decided before running it.
   *
   * Separate from fcb_tool_calls on purpose. A tool call records that
   * `run_command` happened with some arguments; this records the thing that
   * actually ran — the argv as spawned, the directory it ran in, the tier that
   * let it through, the exit code, and the output as a person would read it.
   *
   * `signature` is what makes the no-progress rule possible across a restart:
   * the normalised error fingerprint, so "this same failure, a third time" is
   * a query rather than something held in a process that may have gone.
   *
   * `output` is already redacted when it arrives here. `output_hash` is over
   * the redacted text, so two identical outputs hash alike and nothing in the
   * column needs reading to compare them.
   */
  `CREATE TABLE IF NOT EXISTS fcb_commands (
    id            TEXT PRIMARY KEY,
    run_id        TEXT NOT NULL,
    phase         TEXT,
    task          TEXT,
    command       TEXT NOT NULL,
    argv_json     TEXT NOT NULL,
    cwd           TEXT NOT NULL,
    decision      TEXT NOT NULL,
    decision_key  TEXT,
    decision_why  TEXT,
    approval_id   TEXT,
    status        TEXT NOT NULL,
    exit_code     INTEGER,
    timed_out     INTEGER NOT NULL DEFAULT 0,
    duration_ms   INTEGER,
    output_hash   TEXT,
    output        TEXT,
    signature     TEXT,
    started_at    TEXT NOT NULL,
    finished_at   TEXT
  )`,

  /*
   * A phase stopped because trying again would not help.
   *
   * Written when the same failure fingerprint has been seen `maxRepeats`
   * times. It holds what a person needs in order to decide what to do: the
   * error, what was attempted, what was changed on the way, and whether the
   * workspace is in a state worth resuming from.
   */
  `CREATE TABLE IF NOT EXISTS fcb_blocks (
    id               TEXT PRIMARY KEY,
    run_id           TEXT NOT NULL,
    phase            TEXT,
    task             TEXT,
    signature        TEXT NOT NULL,
    root_error       TEXT NOT NULL,
    attempts         INTEGER NOT NULL,
    commands_json    TEXT NOT NULL,
    files_json       TEXT NOT NULL,
    hypothesis       TEXT,
    recommendation   TEXT NOT NULL,
    rollback_json    TEXT NOT NULL,
    cleared_at       TEXT,
    created_at       TEXT NOT NULL
  )`,

  /*
   * What has actually been verified about a run, and what proves it.
   *
   * ── Why evidence is a column and not a convention ───────────────────────
   *
   * A run used to reach Done because the phases ahead of it returned
   * `{status: 'done'}`, and a phase returned that because a model said it had
   * finished. Nothing in the chain had looked at the project. That is how
   * "The webpack-dev-server has been installed successfully" became a
   * completed phase while nothing was installed.
   *
   * So a check row carries `evidence_kind` and `evidence_id`, and the writer
   * refuses to record `passed` without them. The evidence is a row in
   * fcb_commands — the exit code of the thing that actually ran — or an
   * artifact on disk. Model text is not an evidence kind, which is the whole
   * point: there is no way to spell "it told me it worked".
   *
   * `not_run` is the default state of everything, and it is a real answer. A
   * check nobody performed is not a check that passed, and the Done gate
   * treats the two as far apart as they are.
   */
  `CREATE TABLE IF NOT EXISTS fcb_checks (
    id             TEXT PRIMARY KEY,
    run_id         TEXT NOT NULL,
    kind           TEXT NOT NULL,
    state          TEXT NOT NULL,
    evidence_kind  TEXT NOT NULL,
    evidence_id    TEXT,
    detail         TEXT,
    measured_json  TEXT,
    created_at     TEXT NOT NULL
  )`,

  /*
   * Implementation, as units that survive a restart.
   *
   * A phase that failed on its sixth layer used to begin again at the first,
   * because the only record of progress was a list in a local variable. The
   * work was still on disk, so the second attempt rebuilt what was already
   * there — and the model, reading a workspace that already had what it was
   * being asked to create, wrote it differently the second time.
   *
   * `checkpoint_mutation_id` is the last mutation before this task started, so
   * "undo this task" is a question with an answer.
   */
  `CREATE TABLE IF NOT EXISTS fcb_tasks (
    id                     TEXT PRIMARY KEY,
    run_id                 TEXT NOT NULL,
    phase                  TEXT NOT NULL,
    ordinal                INTEGER NOT NULL,
    task_key               TEXT NOT NULL,
    goal                   TEXT NOT NULL,
    expected_files_json    TEXT NOT NULL,
    actual_files_json      TEXT NOT NULL,
    checkpoint_mutation_id TEXT,
    validation_plan        TEXT,
    validation_state       TEXT NOT NULL,
    validation_detail      TEXT,
    status                 TEXT NOT NULL,
    retries                INTEGER NOT NULL DEFAULT 0,
    started_at             TEXT,
    finished_at            TEXT,
    created_at             TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS fcb_approvals_run_idx    ON fcb_approvals (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_approvals_status_idx ON fcb_approvals (status)`,
  `CREATE INDEX IF NOT EXISTS fcb_runs_project_idx     ON fcb_runs (project_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_runs_status_idx      ON fcb_runs (status)`,
  `CREATE INDEX IF NOT EXISTS fcb_nodes_run_idx        ON fcb_phase_nodes (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_artifacts_run_idx    ON fcb_artifacts (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_mutations_run_idx    ON fcb_mutations (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_mutations_path_idx   ON fcb_mutations (run_id, rel_path)`,
  `CREATE INDEX IF NOT EXISTS fcb_tool_calls_run_idx   ON fcb_tool_calls (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_design_mem_proj_idx  ON fcb_design_memory (project_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_critique_run_idx     ON fcb_critique_rounds (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_chat_run_idx         ON fcb_chat_messages (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_commands_run_idx     ON fcb_commands (run_id)`,
  // The no-progress query: this run, this fingerprint, how many times.
  `CREATE INDEX IF NOT EXISTS fcb_commands_sig_idx     ON fcb_commands (run_id, signature)`,
  `CREATE INDEX IF NOT EXISTS fcb_blocks_run_idx       ON fcb_blocks (run_id)`,
  `CREATE INDEX IF NOT EXISTS fcb_checks_run_idx       ON fcb_checks (run_id, kind)`,
  `CREATE INDEX IF NOT EXISTS fcb_tasks_run_idx        ON fcb_tasks (run_id, ordinal)`,
  // One row per task per run: a resume must find the existing task, not add
  // a second one beside it and start again.
  `CREATE UNIQUE INDEX IF NOT EXISTS fcb_tasks_key_idx ON fcb_tasks (run_id, phase, task_key)`,
]

export function migrateFlowCodeBuild(db: Database.Database): void {
  for (const sql of TABLES) db.exec(sql)
  for (const sql of INDEXES) db.exec(sql)

  /*
   * ── Artifacts recorded more than once ──────────────────────────────────
   *
   * A re-running phase wrote its artifact again and recorded it again, so the
   * workspace explorer listed gate0.json twice and blueprint.md twice. The
   * writer is now idempotent per (run_id, path); this clears what it left
   * behind, keeping the most recent row for each file.
   *
   * Safe to run every start: with no duplicates it deletes nothing.
   */
  db.exec(`
    DELETE FROM fcb_artifacts
     WHERE rowid NOT IN (
       SELECT MAX(rowid) FROM fcb_artifacts GROUP BY run_id, path
     )
  `)
}
