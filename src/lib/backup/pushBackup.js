// src/lib/backup/pushBackup.js
//
// The half of the backup only the browser can take.
//
// ── Why this is here and not in the daemon ───────────────────────────────────
//
// FlowAgent's most valuable state is not in a database. It is in localStorage
// under `flowagent.v1` — measured at 2.4 MB holding 488 documents, every topic
// and every Flow Academy course — and the daemon cannot read it. It is not a
// file; it belongs to an origin inside a browser profile.
//
// That also makes it the half most easily lost. It is scoped to a port, so
// serving a different build on 5273 shows the app an empty store, and a browser
// that clears site data clears it permanently. The databases in ~/.flowagent
// survive all of that; this does not.
//
// So the tab that holds it sends it, and the daemon writes both halves into one
// dated folder.
//
// ── Once a day, from whenever the app happens to be open ─────────────────────
//
// There is no schedule a browser can keep while it is closed, so this is not a
// schedule so much as a check on wake: if the newest complete snapshot is more
// than a day old, push one. That means the backup is as current as the last
// time the app was opened, which is the most an in-browser store can honestly
// promise — and the daemon's own timer keeps copying the databases regardless.

import { signal } from '../telemetry/signals.js'

const STORE_KEY = 'flowagent.v1'
const LAST_KEY = 'flowagent.backup.lastPushedAt'
const DUE_AFTER_MS = 24 * 60 * 60 * 1000

const base = () => '/api/daemon-proxy'

async function token() {
  const r = await fetch('/api/daemon/info')
  if (!r.ok) throw new Error('daemon unavailable')
  return (await r.json()).token ?? ''
}

/** When this browser last pushed. Kept beside the store it backs up, so wiping
 *  the store wipes the claim that it was backed up — which is correct: a fresh
 *  profile has nothing safe and should say so rather than inherit a date. */
export function lastPushedAt() {
  try { return localStorage.getItem(LAST_KEY) } catch { return null }
}

/**
 * Send the browser store to the daemon, which writes it beside the databases.
 *
 * Returns the daemon's result, or null when there was nothing to send. Never
 * throws: a failed backup is reported to the signal stream, because a backup
 * that fails quietly is worse than one that was never configured — it is the
 * same outcome while looking like the opposite.
 */
export async function pushBackup({ reason = 'manual' } = {}) {
  let state = null
  try { state = localStorage.getItem(STORE_KEY) } catch { /* handled below */ }

  if (!state) {
    signal({
      level: 'degraded', source: 'backup',
      title: 'Nothing to back up',
      detail: `The browser store (${STORE_KEY}) is empty or unreadable, so this snapshot would `
        + 'contain only the databases.',
    })
    return null
  }

  try {
    const res = await fetch(`${base()}/backup/snapshot`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ browserState: state }),
    })
    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try { detail = (await res.json())?.error ?? detail } catch { /* keep the status */ }
      signal({
        level: 'error', source: 'backup',
        title: 'Backup failed', detail: `${detail} · nothing was written`,
      })
      return null
    }
    const out = await res.json()
    try { localStorage.setItem(LAST_KEY, out.at) } catch { /* the daemon still has it */ }
    signal({
      level: 'info', source: 'backup',
      title: `Backed up ${out.databases} database(s) and the browser store`,
      detail: `${Math.round((out.browserBytes ?? 0) / 1024)} KB of documents, topics and courses `
        + `· ${out.path}${reason === 'due' ? ' · daily' : ''}`,
    })
    return out
  } catch (e) {
    signal({
      level: 'error', source: 'backup',
      title: 'Backup could not reach the daemon',
      detail: `${e?.message ?? e} · nothing was written`,
    })
    return null
  }
}

/** Push only if the last one is over a day old. Called on app start. */
export async function pushBackupIfDue() {
  const last = lastPushedAt()
  const age = last ? Date.now() - Date.parse(last) : Infinity
  if (Number.isFinite(age) && age < DUE_AFTER_MS) return null
  return pushBackup({ reason: 'due' })
}
