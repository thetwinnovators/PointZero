// daemon/src/integrations/poschi/errors/checklist.ts
//
// Which of these errors somebody has dealt with.
//
// ── The state belongs to the fingerprint, not to the digest ──────────────────
//
// A digest is a week. A bug is not: it appears in this week's digest, and in
// next week's, and in the one after, until somebody fixes it. If the checklist
// lived on the digest, every import would present a bug you closed on Monday as
// fresh work on the following Monday — and the only way to keep a list accurate
// would be to tick the same rows again every week, which is how people stop
// ticking them at all.
//
// So state is keyed by fingerprint and outlives any one digest. A row you
// closed stays closed when the next digest arrives carrying the same failure,
// and the report says it is still occurring — which is a different and more
// useful fact than "new".
//
// ── And it does not live in the browser ──────────────────────────────────────
//
// Connection status did, and a cleared site cache made every working
// integration look broken. The same mistake here would quietly reopen work
// somebody had already done, which is worse: it costs the time twice.

import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'

export type ChecklistState = 'open' | 'doing' | 'done' | 'wont_fix'
export const CHECKLIST_STATES: readonly ChecklistState[] = ['open', 'doing', 'done', 'wont_fix']

export interface ChecklistEntry {
  state: ChecklistState
  /** What was done, in a sentence. Shown beside the row. */
  note: string
  /** Where the work is: a PR, a commit, a ticket. */
  ref: string
  /** Who moved it. A person or an agent name, never inferred. */
  by: string
  updatedAt: string
  /** When it was first marked as anything other than open, so a row can say
   *  how long it has been in hand. */
  startedAt: string | null
}

export type Checklist = Record<string, ChecklistEntry>

function pathOf(configDir: string): string {
  return join(configDir, 'poschi-error-checklist.json')
}

export function readChecklist(configDir: string): Checklist {
  const p = pathOf(configDir)
  if (!existsSync(p)) return {}
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Checklist : {}
  } catch {
    // A corrupt file must not take the list with it. An empty checklist shows
    // every row as open, which is visibly wrong and recoverable; a crash here
    // would take out the page that displays the errors.
    return {}
  }
}

/** Written whole, through a temporary file. A half-written checklist would
 *  lose work somebody had already recorded. */
function write(configDir: string, list: Checklist): void {
  const p = pathOf(configDir)
  mkdirSync(dirname(p), { recursive: true })
  const tmp = `${p}.tmp`
  writeFileSync(tmp, JSON.stringify(list, null, 2))
  renameSync(tmp, p)
}

export interface SetStateInput {
  configDir: string
  fingerprint: string
  state: ChecklistState
  note?: string
  ref?: string
  by?: string
  now?: Date
}

export function setChecklistState(input: SetStateInput): ChecklistEntry {
  const list = readChecklist(input.configDir)
  const now = (input.now ?? new Date()).toISOString()
  const prev = list[input.fingerprint]

  const entry: ChecklistEntry = {
    state: input.state,
    // An empty note does not erase one somebody wrote. Clearing is explicit —
    // send a single space — because losing the sentence that says WHAT was
    // done is the whole value of the row.
    note: input.note === undefined ? prev?.note ?? '' : input.note.trim(),
    ref: input.ref === undefined ? prev?.ref ?? '' : input.ref.trim(),
    by: input.by?.trim() || prev?.by || 'unknown',
    updatedAt: now,
    startedAt: input.state === 'open'
      ? null
      : prev?.startedAt ?? now,
  }

  list[input.fingerprint] = entry
  write(input.configDir, list)
  return entry
}

/** The entry for a fingerprint, or the open default. Never undefined: a row
 *  with no record is open, and saying so beats the caller inventing it. */
export function entryFor(list: Checklist, fingerprint: string): ChecklistEntry {
  return list[fingerprint] ?? {
    state: 'open', note: '', ref: '', by: '', updatedAt: '', startedAt: null,
  }
}

export interface ChecklistCounts {
  open: number
  doing: number
  done: number
  wont_fix: number
}

export function countStates(list: Checklist, fingerprints: string[]): ChecklistCounts {
  const counts: ChecklistCounts = { open: 0, doing: 0, done: 0, wont_fix: 0 }
  for (const f of fingerprints) counts[entryFor(list, f).state] += 1
  return counts
}
