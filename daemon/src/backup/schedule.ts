// daemon/src/backup/schedule.ts
//
// The daemon's own nightly copy of the databases.
//
// ── Why this exists when the browser already pushes ──────────────────────────
//
// The browser's schedule is the complete one — it is the only thing that can
// send localStorage, which is where the documents, topics and courses live. But
// it only runs when a tab is open, and a machine left alone for a week would
// have no snapshot at all under that scheme.
//
// So this is the floor: the databases get copied whether or not anybody opened
// the app. A snapshot it writes is marked `browserIncluded: false`, which is
// the honest description of half a backup and is what stops a restore being
// surprised later.
//
// ── Why an interval and not a cron ───────────────────────────────────────────
//
// There is a scheduler in this daemon and this deliberately does not use it. A
// backup that depends on the job system cannot back up a machine whose job
// system is the thing that broke. This is a bare timer with no dependencies for
// the same reason a smoke alarm has its own battery.

import { writeSnapshot, lastSnapshot } from './service.js'

/** How often the timer wakes. Not how often it writes — see below. */
const TICK_MS = 60 * 60 * 1000

/** The age at which a snapshot is due. A day, so an ordinary day's work is
 *  never more than a day from being recoverable. */
const DUE_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * Start the floor schedule. Returns a stop function.
 *
 * Checks age rather than counting from start-up, so a daemon restarted twice an
 * hour does not write a snapshot each time, and one that has been down for a
 * week writes immediately rather than waiting another day.
 */
export function startBackupSchedule(log: (msg: string) => void = () => {}): () => void {
  const run = () => {
    try {
      const last = lastSnapshot()
      const age = last?.at ? Date.now() - Date.parse(last.at) : Infinity
      if (Number.isFinite(age) && age < DUE_AFTER_MS) return

      const result = writeSnapshot(null)
      log(
        `backup: wrote ${result.databases} database(s) to ${result.path}`
        + (result.skipped.length ? ` · skipped ${result.skipped.length}` : '')
        + ' · browser store not included (no tab pushed one)',
      )
    } catch (e: any) {
      // Reported, never thrown. A backup that crashes the daemon it is
      // protecting has made things worse than having no backup.
      log(`backup: FAILED — ${String(e?.message ?? e)}`)
    }
  }

  // Once shortly after start-up rather than immediately: the daemon is opening
  // fourteen databases at that moment and copying them mid-open is the one time
  // a copy is least likely to be clean.
  const first = setTimeout(run, 60_000)
  const timer = setInterval(run, TICK_MS)
  // Neither keeps the process alive on its own account.
  first.unref?.()
  timer.unref?.()

  return () => { clearTimeout(first); clearInterval(timer) }
}
