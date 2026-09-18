// src/mcp/components/GithubConnectionDetails.jsx
//
// What this connection actually is, on the screen you open to find out.
//
// ── Why the detail belongs here rather than on the card ──────────────────────
//
// The card has room for a dot and four words. That was enough to hide, for most
// of a session, that a token authenticating perfectly could reach nothing — the
// card said Connected and the reason it was useless lived in a daemon response
// nobody was showing. The count went onto the card afterwards; the sentence
// explaining it goes here, where somebody has already decided they want to know.
//
// ── Disconnecting discards the only copy ─────────────────────────────────────
//
// GitHub prints a token once and stores a hash. Removing it here is not a
// setting that can be switched back — it is the last copy of a secret, and
// getting it again means generating a new one. So the button asks first, and
// the confirmation says that rather than the usual "are you sure".

import { useCallback, useEffect, useState } from 'react'
// `Github` was dropped from lucide; `Plug` is the connection, which is what
// this block is about anyway.
import { Plug, Unplug, RefreshCw, AlertTriangle, Check } from 'lucide-react'
import { announceConnectionsChanged } from '../../lib/connectionsSync.js'
import { fetchConnectionStatuses } from '../services/connectionStatusApi.js'

const STATE_LABEL = {
  connected: { text: 'Working', cls: 'text-teal-300' },
  disconnected: { text: 'Refused', cls: 'text-rose-300' },
  unconfigured: { text: 'Not set up', cls: 'text-white/45' },
  unknown: { text: 'Could not check', cls: 'text-amber-300' },
}

function ago(iso) {
  if (!iso) return 'never'
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms) || ms < 0) return 'just now'
  const mins = Math.floor(ms / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.floor(mins / 60)
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`
}

export function GithubConnectionDetails({ onDisconnected }) {
  const [status, setStatus] = useState(undefined)
  const [stored, setStored] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(async (fresh) => {
    const [rows, conn] = await Promise.all([
      fetchConnectionStatuses({ fresh: fresh === true }).catch(() => null),
      fetch('/api/connections').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    ])
    setStatus(rows === null ? null : (rows.find((r) => r.type === 'github') ?? null))
    setStored(conn?.github ?? null)
  }, [])

  useEffect(() => { void load(false) }, [load])

  async function disconnect() {
    setBusy(true)
    setError(null)
    try {
      // Every stored key is blanked, not just the token. The credential store
      // merges what it is sent, so leaving `repos` and `allowWrite` behind
      // would keep a github entry with no token in it — which reads as a
      // half-configured connection rather than an absent one.
      const r = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ github: { token: '', repos: '', allowWrite: '' } }),
      })
      if (!r.ok) {
        setError(`The credential store refused the change (${r.status}).`)
        return
      }
      announceConnectionsChanged()
      await load(true)
      setConfirming(false)
      onDisconnected?.()
    } catch (e) {
      setError(`The change failed: ${e?.message ?? e}`)
    } finally {
      setBusy(false)
    }
  }

  if (status === undefined) {
    return <p className="text-[12px] text-white/35">Checking…</p>
  }

  // The daemon holds the credential, so it is the only thing that can answer.
  // Its silence is reported as silence rather than as a verdict.
  if (status === null) {
    return (
      <div className="rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2.5">
        <p className="text-[12px] text-amber-200/85">The daemon is not answering.</p>
        <p className="mt-1 text-[11px] leading-relaxed text-white/45">
          It holds the token, so nothing here can say whether the connection works. Whatever this
          card showed before still stands — it has not been disproved.
        </p>
      </div>
    )
  }

  const label = STATE_LABEL[status.state] ?? STATE_LABEL.unknown
  const recorded = Array.isArray(stored?.repos) ? stored.repos : []

  return (
    <div className="mb-6 rounded-lg border border-white/[0.08] bg-white/[0.02] px-4 py-3.5">
      <div className="mb-3 flex items-center gap-2">
        <Plug size={13} className="flex-shrink-0 text-white/50" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
          Connection details
        </span>
        <button
          onClick={() => load(true)}
          className="ml-auto inline-flex items-center gap-1 text-[11px] text-white/35
            transition-colors hover:text-white/70"
        >
          <RefreshCw size={10} /> Re-check
        </button>
      </div>

      <dl className="space-y-2 text-[12px]">
        <div className="flex gap-3">
          <dt className="w-32 flex-shrink-0 text-white/35">State</dt>
          <dd className={label.cls}>{label.text}</dd>
        </div>
        {status.reachable !== undefined && (
          <div className="flex gap-3">
            <dt className="w-32 flex-shrink-0 text-white/35">Repositories</dt>
            <dd className={status.reachable === 0 ? 'text-amber-300/85' : 'text-white/75'}>
              {status.reachable === null
                ? 'could not be listed'
                : `${status.reachable} reachable`}
            </dd>
          </div>
        )}
        <div className="flex gap-3">
          <dt className="w-32 flex-shrink-0 text-white/35">Recorded for</dt>
          <dd className="text-white/75">
            {recorded.length
              ? <code className="font-mono text-[11px]">{recorded.join(', ')}</code>
              : <span className="text-white/35">nothing recorded</span>}
          </dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-32 flex-shrink-0 text-white/35">Write access</dt>
          <dd className="text-white/75">
            {stored?.allowWrite === true
              ? 'allowed by this credential'
              : 'off — nothing here writes to a repository'}
          </dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-32 flex-shrink-0 text-white/35">Checked</dt>
          <dd className="text-white/55">{ago(status.checkedAt)}</dd>
        </div>
      </dl>

      {/* The daemon's own sentence, which usually says what to do next. */}
      <p className="mt-3 border-t border-white/[0.06] pt-2.5 text-[11px] leading-relaxed text-white/45">
        {status.detail}
      </p>

      {error && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-200/85">
          <AlertTriangle size={11} className="mt-0.5 flex-shrink-0" /> {error}
        </p>
      )}

      <div className="mt-3 flex items-center justify-end">
        {confirming ? (
          <div className="flex-1 rounded border border-rose-400/25 bg-rose-400/5 px-2.5 py-2">
            <p className="text-[11px] leading-relaxed text-rose-200/85">
              Remove this token? GitHub showed it once and keeps only a hash, so this is the last
              copy — getting it back means generating a new one.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                onClick={disconnect}
                disabled={busy}
                className="rounded border border-rose-400/40 bg-rose-400/10 px-2.5 py-1
                  text-[11px] font-semibold text-rose-200 transition-colors
                  hover:bg-rose-400/20 disabled:opacity-50"
              >
                {busy ? 'Removing…' : 'Remove it'}
              </button>
              <button
                onClick={() => setConfirming(false)}
                className="rounded border border-white/15 px-2.5 py-1 text-[11px] text-white/60
                  transition-colors hover:border-white/30 hover:text-white"
              >
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            className="inline-flex items-center gap-1.5 rounded border border-white/15 px-2.5 py-1.5
              text-[11px] text-white/55 transition-colors hover:border-rose-400/40 hover:text-rose-200"
          >
            <Unplug size={11} /> Disconnect
          </button>
        )}
      </div>

      {status.state === 'unconfigured' && !confirming && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-white/35">
          <Check size={11} className="mt-0.5 flex-shrink-0" /> No credential is stored, so there is
          nothing to disconnect.
        </p>
      )}
    </div>
  )
}
