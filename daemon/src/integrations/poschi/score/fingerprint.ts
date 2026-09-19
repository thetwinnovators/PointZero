// daemon/src/integrations/poschi/score/fingerprint.ts
//
// What changed between two readings of the checkout.
//
// ── Why a hash per file and not a file count ─────────────────────────────────
//
// A count answers "is it bigger", which is the least interesting question. The
// one worth answering is "did the thing I reported on last week move", and that
// needs identity per file: a checkout where one file was rewritten and another
// deleted has the same count as one where nothing happened at all.
//
// ── And why it says nothing about what the change means ──────────────────────
//
// A changed file is a fact. Whether it fixed anything is not, and this module
// deliberately stops at the fact. The temptation with a diff is to narrate it —
// "3 files changed, quality improving" — and a report that does that is
// inventing a causal story out of a timestamp.

import { createHash } from 'node:crypto'

export interface SourceFile {
  path: string
  text: string
}

/** Path -> a short content hash. Short because this is stored on every run and
 *  a collision costs a missed change rather than a wrong claim. */
export type Fingerprint = Record<string, string>

export function fingerprintOf(files: readonly SourceFile[]): Fingerprint {
  const out: Fingerprint = {}
  for (const f of files) {
    out[f.path] = createHash('sha1').update(f.text, 'utf8').digest('hex').slice(0, 12)
  }
  return out
}

export interface CodeChanges {
  /** Null on the first run: nothing to compare against is not "no changes",
   *  and rendering it as zero would say the codebase is stable when in fact
   *  nobody has looked twice. */
  comparedTo: string | null
  added: string[]
  changed: string[]
  removed: string[]
  unchanged: number
  /** added + changed + removed. The number a reader asks for first. */
  total: number
}

export function diffFingerprints(
  previous: Fingerprint | null,
  next: Fingerprint,
  previousAt: string | null,
): CodeChanges {
  if (!previous) {
    return { comparedTo: null, added: [], changed: [], removed: [], unchanged: 0, total: 0 }
  }

  const added: string[] = []
  const changed: string[] = []
  const removed: string[] = []
  let unchanged = 0

  for (const [path, hash] of Object.entries(next)) {
    const before = previous[path]
    if (before === undefined) added.push(path)
    else if (before !== hash) changed.push(path)
    else unchanged += 1
  }
  for (const path of Object.keys(previous)) {
    if (next[path] === undefined) removed.push(path)
  }

  added.sort()
  changed.sort()
  removed.sort()

  return {
    comparedTo: previousAt,
    added,
    changed,
    removed,
    unchanged,
    total: added.length + changed.length + removed.length,
  }
}

/** One sentence, so the page and the report say the same thing. */
export function changeSummary(c: CodeChanges): string {
  if (c.comparedTo === null) {
    return 'First reading of this checkout — there is nothing to compare it against yet, which is '
      + 'not the same as nothing having changed.'
  }
  if (c.total === 0) {
    return `No file changed since the reading on ${c.comparedTo.slice(0, 10)}. Every finding below `
      + 'describes exactly the same files as last time.'
  }
  const parts = [
    c.changed.length ? `${c.changed.length} changed` : null,
    c.added.length ? `${c.added.length} added` : null,
    c.removed.length ? `${c.removed.length} removed` : null,
  ].filter(Boolean)
  return `${c.total} file${c.total === 1 ? '' : 's'} moved since ${c.comparedTo.slice(0, 10)} `
    + `(${parts.join(', ')}). Whether any of it fixed a finding below is not something a hash can `
    + 'say — the scores are recomputed from the new files either way.'
}
