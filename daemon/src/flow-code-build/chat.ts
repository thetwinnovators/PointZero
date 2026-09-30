/**
 * Iterating with the model, the way an editor lets you.
 *
 * The phase pipeline takes a concept to a working application. This is the
 * other half of the job: once it exists, you want to say "make the header
 * sticky" and have it happen, then look at it, then say the next thing. That is
 * not a phase — it has no exit criterion and no end — so it is a conversation
 * bound to a workspace rather than a node in the DAG.
 *
 * It reuses everything the phases use and weakens none of it: the same toolkit,
 * so every edit goes through the path jail; the same approval service, so an
 * install still stops and asks; the same limiter, so a loop that will not
 * converge is cut off; the same anti-slop linter afterwards, so a change cannot
 * quietly reintroduce a hardcoded colour.
 *
 * ── Why the history is stored ────────────────────────────────────────────
 *
 * An editor's chat remembers the conversation, and a daemon that restarts mid
 * refactor should not forget what you asked for. Messages are persisted per run
 * and replayed into the model's context, trimmed the same way the agent loop
 * trims its own — the tail, plus a note saying what was dropped.
 */

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { runAgentLoop } from './orchestrator/agentLoop.js'
import { lintSource, formatForCoder } from './design-engine/antiSlop.js'
import { collectSource } from './phases/implementation.js'
import type { Toolkit } from './execution/tools.js'
import type { Limiter } from './execution/limits.js'
import type { Workspace } from './execution/workspace.js'
import type { ModelProvider } from './models/provider.js'
import type { RunStore } from './orchestrator/store.js'
import type { EventBus } from './events.js'

export const CHAT_TABLE = `CREATE TABLE IF NOT EXISTS fcb_chat_messages (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL,
  role        TEXT NOT NULL,
  content     TEXT NOT NULL,
  files_json  TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL
)`

export interface ChatMessageRow {
  id: string
  runId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  /** Files the turn wrote, so the UI can show what changed. */
  files: string[]
  createdAt: string
}

/** Turns replayed into the model's context. Older ones are summarised away. */
const KEPT_TURNS = 12

const SYSTEM = `You are working inside an existing project, in a sandboxed workspace, by calling tools.

Nothing you describe happens; only what you call happens. If you say you changed
a file without calling edit_file or write_file, nothing changed.

Work the way an editor does: read before you write. Use read_file, list_files and
search_code to find what is actually there, make the smallest change that does
the job, then run the tests or the build if the project has them.

The project's design tokens are the system. Every colour is var(--color-…),
every size, space, radius and duration comes from the scale. A value the scale
does not have is a gap in the scale — add it to the token file rather than
inlining it. Arbitrary Tailwind values and inline styles are rejected
automatically, except setting a custom property from a runtime value.

Some commands stop and ask the user first. If one is denied, adapt rather than
looking for another route to the same thing.

When the change is made, say what you changed in one or two sentences and stop
calling tools.`

export interface ChatDeps {
  db: Database.Database
  store: RunStore
  events: EventBus
  toolkit: Toolkit
  limiter: Limiter
  provider: ModelProvider
  model: string
  workspaceFor: (projectId: string) => Workspace | null
}

export interface ChatService {
  history(runId: string): ChatMessageRow[]
  /** Runs the agent against the workspace. Resolves when the turn is finished. */
  send(runId: string, message: string): Promise<ChatMessageRow>
  clear(runId: string): void
}

const now = (): string => new Date().toISOString()

export function createChatService(deps: ChatDeps): ChatService {
  const { db, store, events } = deps

  const insert = db.prepare(
    `INSERT INTO fcb_chat_messages (id, run_id, role, content, files_json, created_at) VALUES (?,?,?,?,?,?)`,
  )
  const selectAll = db.prepare(`SELECT * FROM fcb_chat_messages WHERE run_id = ? ORDER BY created_at`)
  const deleteAll = db.prepare(`DELETE FROM fcb_chat_messages WHERE run_id = ?`)

  const toRow = (r: any): ChatMessageRow => ({
    id: r.id, runId: r.run_id, role: r.role, content: r.content,
    files: JSON.parse(r.files_json ?? '[]'), createdAt: r.created_at,
  })

  const record = (runId: string, role: ChatMessageRow['role'], content: string, files: string[] = []): ChatMessageRow => {
    const row: ChatMessageRow = { id: randomUUID(), runId, role, content, files, createdAt: now() }
    insert.run(row.id, runId, role, content, JSON.stringify(files), row.createdAt)
    return row
  }

  return {
    history: (runId) => (selectAll.all(runId) as any[]).map(toRow),

    clear(runId) { deleteAll.run(runId) },

    async send(runId, message) {
      const run = store.getRun(runId)
      if (!run) throw new Error(`no_such_run: ${runId}`)
      const workspace = deps.workspaceFor(run.projectId)
      if (!workspace) throw new Error('that run has no workspace')

      record(runId, 'user', message)
      events.emit({ type: 'log.line', runId, line: `» ${message}` })

      // Earlier turns as plain context. Only what was said, not the tool
      // traffic: replaying every file read would fill the window with things
      // the model can simply look at again.
      const prior = (selectAll.all(runId) as any[]).map(toRow).slice(-KEPT_TURNS - 1, -1)
      const transcript = prior.length
        ? `Earlier in this session:\n${prior.map((m) => `${m.role === 'user' ? 'You were asked' : 'You replied'}: ${m.content.slice(0, 400)}`).join('\n')}\n\n`
        : ''

      const result = await runAgentLoop({
        provider: deps.provider,
        model: deps.model,
        toolkit: deps.toolkit,
        limiter: deps.limiter,
        execCtx: { runId, projectId: run.projectId, phase: 'chat', workspace },
        system: SYSTEM,
        task: `${transcript}Now: ${message}`,
        maxTurns: 16,
        log: (line) => events.emit({ type: 'log.line', runId, line }),
        onToolCall: (call) => store.recordToolCall({
          runId, phase: 'implementation', tool: call.tool, args: call.args,
          error: call.error, durationMs: call.durationMs,
        }),
      })

      // The linter runs on what the turn actually produced, and its findings go
      // back as part of the reply rather than into a log nobody opens.
      let lintNote = ''
      if (result.filesTouched.length > 0) {
        const lint = lintSource(collectSource(workspace), {
          tokenFiles: ['tokens/tokens.css', 'tokens/tokens.json'],
          whitelist: run.input.lintWhitelist,
        })
        if (lint.errors.length > 0) {
          lintNote = `\n\nThe design linter rejected ${lint.errors.length} thing(s) in this change:\n${formatForCoder(lint)}`
          events.emit({ type: 'log.line', runId, line: `linter: ${lint.errors.length} error(s) in that change` })
        }
      }

      const reply = result.stop === 'complete' || result.filesTouched.length > 0
        ? `${result.finalText || 'Done.'}${lintNote}`
        : `I could not make that change — ${result.reason ?? result.stop}. Nothing was written.`

      const row = record(runId, 'assistant', reply, result.filesTouched)
      events.emit({ type: 'log.line', runId, line: `« ${reply.slice(0, 200)}` })
      return row
    },
  }
}
