import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, CircleAlert, Info, EyeOff, Check, Copy, ChevronDown, ChevronRight, Bug,
  RefreshCw, CircleSlash, Power, Unplug,
} from 'lucide-react'
import { useErrorChecklist, type ErrorRow, type ChecklistState } from './useErrorChecklist.js'
import { announceConnectionsChanged } from '../lib/connectionsSync.js'

/**
 * The errors, as a list you work through.
 *
 * ── What this screen is for ──────────────────────────────────────────────────
 *
 * The PDF is for reading and sending. This is for working: one row per bug,
 * ticked off as it is dealt with, with the Claude Code prompt one click away.
 *
 * ── Three rules it keeps from the report ─────────────────────────────────────
 *
 * A row nobody can act on says so, in the place you would otherwise click to
 * start. Its stack is minified and there is no file to open — presenting it as
 * available work sends somebody to search a bundle by hand.
 *
 * A count with no denominator is shown as a count. "2,841 times" and "6.89% of
 * requests" are different claims and only one of them is supported.
 *
 * A finished row moves down rather than disappearing. "Done" is a fact worth
 * being able to check, and a vanishing row looks like a bug in the list.
 */

const RANK_STYLE: Record<string, { icon: typeof AlertTriangle; cls: string; label: string }> = {
  P0: { icon: AlertTriangle, cls: 'text-rose-300 border-rose-400/40', label: 'P0' },
  P1: { icon: CircleAlert, cls: 'text-amber-300 border-amber-400/40', label: 'P1' },
  P2: { icon: Info, cls: 'text-white/45 border-white/20', label: 'P2' },
}

const STATE_LABEL: Record<ChecklistState, string> = {
  open: 'Open',
  doing: 'In hand',
  done: 'Done',
  wont_fix: 'Won’t fix',
}

function impactText(r: ErrorRow): string {
  const parts: string[] = []
  if (r.failureRate !== null && r.requests !== null) {
    parts.push(`${(r.failureRate * 100).toFixed(2)}% of ${r.requests.toLocaleString('en-US')} requests`)
  } else if (r.count !== null) {
    // No denominator was supplied, so this is a count and is not called a rate.
    parts.push(`${r.count.toLocaleString('en-US')} time${r.count === 1 ? '' : 's'}`)
  } else {
    parts.push('not counted')
  }
  if (r.affectedSessions !== null) {
    parts.push(`${r.affectedSessions.toLocaleString('en-US')} sessions`)
  }
  return parts.join(' · ')
}

/** How long ago, coarsely. A timestamp makes a reader do arithmetic to answer
 *  the only question they had: is this current? */
function ago(iso: string | null): string {
  if (!iso) return 'never pulled'
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms) || ms < 0) return 'just now'
  const mins = Math.floor(ms / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone(true)
          setTimeout(() => setDone(false), 1600)
        } catch { /* clipboard refused; the prompt is on screen to select */ }
      }}
      className="inline-flex items-center gap-1.5 rounded border border-white/15 px-2 py-1
        text-[11px] text-white/60 transition-colors hover:border-white/30 hover:text-white"
    >
      {done ? <Check size={11} /> : <Copy size={11} />}
      {done ? 'Copied' : label}
    </button>
  )
}

function Row({ row, onSet }: {
  row: ErrorRow
  onSet: (f: string, s: ChecklistState, extra?: { note?: string; ref?: string }) => void
}) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState(row.checklist.note)
  const [ref, setRef] = useState(row.checklist.ref)
  const rank = RANK_STYLE[row.rank] ?? RANK_STYLE.P2
  const RankIcon = rank.icon
  const done = row.checklist.state === 'done' || row.checklist.state === 'wont_fix'
    || !!row.closedOnFeed

  return (
    <div className={`glass-panel rounded-lg p-4 transition-opacity ${done ? 'opacity-55' : ''}`}>
      <div className="flex items-start gap-3">
        <button
          onClick={() => onSet(row.fingerprint, row.checklist.state === 'done' ? 'open' : 'done')}
          title={row.checklist.state === 'done' ? 'Reopen' : 'Mark done'}
          aria-label={row.checklist.state === 'done' ? 'Reopen' : 'Mark done'}
          className={`mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border
            transition-colors ${row.checklist.state === 'done'
              ? 'border-teal-400/60 bg-teal-400/20 text-teal-300'
              : 'border-white/25 hover:border-white/50'}`}
        >
          {row.checklist.state === 'done' ? <Check size={11} /> : null}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5
              text-[10px] font-semibold tracking-wide ${rank.cls}`}>
              <RankIcon size={10} /> {rank.label}
            </span>
            <span className="text-sm font-medium text-white/90">{row.name}</span>
            <span className="font-mono text-[11px] text-white/40">{row.route}</span>
            {!row.actionable && (
              // Said where somebody would otherwise click to start.
              <span className="inline-flex items-center gap-1 text-[10px] text-amber-300/80">
                <EyeOff size={10} /> can’t act yet
              </span>
            )}
            {row.digestCount > 1 && !row.closedOnFeed && (
              <span className="text-[10px] text-white/35">in {row.digestCount} digests</span>
            )}
            {/* Said plainly, because the alternative was the row disappearing.
                "Closed" is what the feed's silence supports — it stopped
                returning the issue. It is not "fixed", which POSCHI never
                told us. */}
            {row.closedOnFeed && (
              <span className="inline-flex items-center gap-1 rounded border border-white/15
                px-1.5 py-0.5 text-[10px] text-white/45">
                <CircleSlash size={10} /> closed on the feed
              </span>
            )}
          </div>

          <p className={`mt-1 text-[13px] leading-snug ${done ? 'line-through text-white/35' : 'text-white/65'}`}>
            {row.message}
          </p>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/40">
            <span>{impactText(row)}</span>
            <span>reaches {row.role}</span>
            {row.checklist.state !== 'open' && (
              <span className="text-white/55">
                {STATE_LABEL[row.checklist.state]}
                {row.checklist.by && row.checklist.by !== 'unknown' ? ` · ${row.checklist.by}` : ''}
              </span>
            )}
          </div>

          {row.checklist.note && !open && (
            <p className="mt-1.5 text-[11px] italic text-white/45">{row.checklist.note}</p>
          )}

          <button
            onClick={() => setOpen((v) => !v)}
            className="mt-2 inline-flex items-center gap-1 text-[11px] text-white/40 transition-colors hover:text-white"
          >
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {open ? 'Hide detail' : 'Detail and prompt'}
          </button>

          {open && (
            <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
              {row.closedOnFeed && (
                <div className="rounded border border-white/10 bg-white/[0.02] px-2.5 py-2">
                  <p className="text-[12px] leading-relaxed text-white/55">
                    POSCHI’s feed stopped returning this on{' '}
                    {new Date(row.closedOnFeed).toLocaleDateString('en-US', {
                      month: 'short', day: 'numeric',
                    })}.
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/35">
                    That is the date it left the open set, not a date Poschi gave. The feed says
                    nothing about why — a fix, a deploy that removed the code, and an issue aged out
                    of the window all look identical from here.
                  </p>
                </div>
              )}

              <div>
                <div className="text-[10px] uppercase tracking-wide text-white/35">What this supports saying</div>
                <p className="mt-1 text-[12px] leading-relaxed text-white/60">{row.reading}</p>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wide text-white/35">Why {row.rank}</div>
                <p className="mt-1 text-[12px] leading-relaxed text-white/50">{row.because}</p>
              </div>

              {row.actionable ? (
                row.frames.length > 0 && (
                  <div>
                    <div className="text-[10px] uppercase tracking-wide text-white/35">Stack</div>
                    <pre className="mt-1 overflow-x-auto rounded bg-black/25 p-2 font-mono text-[10px] text-white/55">
{row.frames.map((f) => `${f.symbol ? `${f.symbol} — ` : ''}${f.file}${f.line ? `:${f.line}` : ''}`).join('\n')}
                    </pre>
                  </div>
                )
              ) : (
                <div className="rounded border border-amber-400/25 bg-amber-400/5 p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-amber-300/80">
                    <EyeOff size={11} /> Cannot be acted on
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-white/60">{row.blockedBy}</p>
                </div>
              )}

              {row.prompt && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] uppercase tracking-wide text-white/35">
                      Claude Code prompt — {row.prompt.readiness}
                    </div>
                    <CopyButton text={row.prompt.prompt} label="Copy prompt" />
                  </div>
                  <pre className="mt-1 max-h-56 overflow-auto rounded bg-black/25 p-2.5 font-mono text-[10px]
                    leading-relaxed whitespace-pre-wrap text-white/55">{row.prompt.prompt}</pre>
                </div>
              )}

              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-[180px] flex-1">
                  <span className="text-[10px] uppercase tracking-wide text-white/35">What was done</span>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Guarded the null client before render"
                    className="mt-1 w-full rounded border border-white/15 bg-black/20 px-2 py-1.5
                      text-[12px] text-white/80 outline-none focus:border-white/35"
                  />
                </label>
                <label className="min-w-[150px] flex-1">
                  <span className="text-[10px] uppercase tracking-wide text-white/35">PR or commit</span>
                  <input
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    placeholder="https://github.com/…/pull/42"
                    className="mt-1 w-full rounded border border-white/15 bg-black/20 px-2 py-1.5
                      text-[12px] text-white/80 outline-none focus:border-white/35"
                  />
                </label>
                <div className="flex gap-1.5">
                  {(['doing', 'done', 'wont_fix', 'open'] as ChecklistState[]).map((st) => (
                    <button
                      key={st}
                      onClick={() => onSet(row.fingerprint, st, { note, ref })}
                      className={`rounded border px-2 py-1.5 text-[11px] transition-colors ${
                        row.checklist.state === st
                          ? 'border-white/40 text-white'
                          : 'border-white/15 text-white/50 hover:border-white/30 hover:text-white/80'}`}
                    >
                      {STATE_LABEL[st]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The kill switch.
 *
 * ── What "stopped" has to mean ───────────────────────────────────────────────
 *
 * Turning off the 30-minute timer and leaving the Pull button working is not a
 * kill switch, it is a preference. Stopped here means the daemon runs no
 * schedule, the key may not claim or resolve anything in Poschi's database, and
 * the manual pull is disabled with it — one position, no exceptions to explain.
 *
 * ── Two levels, because they are not the same decision ───────────────────────
 *
 * Stopping is reversible in a click: the key stays where it is and Resume puts
 * it back to work. Disconnecting blanks the key, and the key is printed once by
 * the mint script — Poschi keeps only its sha256 — so it cannot be read back
 * and the only way out is to paste a new one. A control that cannot be undone
 * sits behind a confirm and says so in the words of what is lost.
 *
 * ── What neither of them does ────────────────────────────────────────────────
 *
 * Neither revokes the credential. Poschi holds the hash and the value stays
 * valid there until somebody revokes it on their side, so the copy says so
 * rather than letting "Disconnected" be read as "the key is now useless".
 * Nothing already pulled is deleted either: the worklist below is a local
 * record of work and stopping the feed is not a reason to lose it.
 */
function FeedKillSwitch({ onStopped }: { onStopped: (stopped: boolean) => void }) {
  const [state, setState] = useState<'loading' | 'absent' | 'live' | 'stopped'>('loading')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/connections')
      const d = r.ok ? await r.json() : {}
      const e = d?.poschi_agent_feed
      // No key is a different fact from a key that has been switched off, and
      // the two must not render alike: one is "set this up", the other is
      // "somebody turned this off on purpose".
      const next = !e?.key ? 'absent' : e.scheduledPull === false ? 'stopped' : 'live'
      setState(next)
      onStopped(next !== 'live')
    } catch {
      setError('The credential store could not be read, so the feed’s state is unknown.')
      setState('absent')
      onStopped(true)
    }
  }, [onStopped])

  useEffect(() => { void load() }, [load])

  async function write(patch: Record<string, unknown>, failed: string) {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ poschi_agent_feed: patch }),
      })
      if (!r.ok) { setError(`${failed} (${r.status}).`); return }
      announceConnectionsChanged()
      setConfirming(false)
      await load()
    } catch (e) {
      setError(`${failed}: ${(e as Error)?.message ?? e}`)
    } finally {
      setBusy(false)
    }
  }

  // Write access goes off with the schedule and does NOT come back on with it.
  // It was a separate decision when it was granted and it stays one.
  const stop = () => write({ scheduledPull: false, allowWrite: false }, 'The feed could not be stopped')
  const resume = () => write({ scheduledPull: true }, 'The feed could not be resumed')

  // Guarded on the confirm flag as well as on which button is rendered.
  //
  // This destroyed a live key once, during the change that added it: the
  // intention was to open the confirm and the key went anyway. Whether that was
  // a stray click or a re-render, the lesson is the same — "the dangerous
  // button is not on screen yet" is not a safety property, because buttons come
  // and go with state. The only irreversible action in this component now
  // refuses unless the flag it depends on is set at the moment it runs.
  function disconnect() {
    if (!confirming) { setError('Nothing was cleared — the confirmation had not been given.'); return }
    return write(
      { key: '', agent: '', url: '', allowWrite: false, scheduledPull: false },
      'The key could not be cleared',
    )
  }

  if (state === 'loading') return null

  if (state === 'absent') {
    return (
      <p className="text-[11px] text-white/30">
        No feed key is stored, so nothing is being pulled.
      </p>
    )
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        {state === 'live' ? (
          <button
            onClick={stop}
            disabled={busy}
            title="Stops the schedule, the manual pull and any claim or resolve. Reversible."
            className="inline-flex items-center gap-2 rounded-lg border border-rose-400/35
              bg-rose-500/10 px-3 py-2 text-[12px] font-medium text-rose-200 transition-colors
              hover:bg-rose-500/20 disabled:opacity-50"
          >
            <Power size={13} />
            {busy ? 'Stopping…' : 'Stop the feed'}
          </button>
        ) : (
          <>
            <button
              onClick={resume}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg border border-teal-400/35
                bg-teal-500/10 px-3 py-2 text-[12px] font-medium text-teal-200 transition-colors
                hover:bg-teal-500/20 disabled:opacity-50"
            >
              <Power size={13} />
              {busy ? 'Resuming…' : 'Resume the feed'}
            </button>
            {confirming ? (
              <button
                onClick={disconnect}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-400/50
                  bg-rose-500/20 px-3 py-2 text-[12px] font-semibold text-rose-200
                  transition-colors hover:bg-rose-500/30 disabled:opacity-50"
              >
                <Unplug size={13} />
                {busy ? 'Clearing…' : 'Yes, clear the key'}
              </button>
            ) : (
              <button
                onClick={() => setConfirming(true)}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                  text-[12px] text-white/55 transition-colors hover:border-white/30 hover:text-white
                  disabled:opacity-50"
              >
                <Unplug size={13} />
                Disconnect
              </button>
            )}
          </>
        )}
      </div>

      {error && <p className="max-w-xs text-right text-[11px] text-rose-300/80">{error}</p>}

      {confirming && !error && (
        <p className="max-w-xs text-right text-[11px] leading-relaxed text-amber-200/70">
          The key is printed once when it is minted and Poschi stores only its hash, so clearing it
          here cannot be undone — you would have to paste a new one.
        </p>
      )}

      {!confirming && !error && (
        <p className="max-w-xs text-right text-[11px] leading-relaxed text-white/30">
          {state === 'live'
            ? 'Stops the schedule, the manual pull and any claim or resolve.'
            : 'Stopped. Nothing below is deleted, and the key is still valid on Poschi’s side '
              + 'until it is revoked there.'}
        </p>
      )}
    </div>
  )
}

/**
 * @param embedded - true when this renders inside the POSCHI Reports tabs,
 *   which already carry the page heading. A second title under the first reads
 *   as a second page rather than as the same one.
 */
export default function ErrorChecklistPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { rows, counts, uploads, closed, feed, loading, reachable, setState, pull, pulling, pullError } =
    useErrorChecklist()
  const [showDone, setShowDone] = useState(false)
  const [pulled, setPulled] = useState<string | null>(null)
  // Starts true so the pull cannot fire in the moment before the switch has
  // read its own state. Defaulting the other way makes the first render of a
  // stopped feed a live one.
  const [stopped, setStopped] = useState(true)

  async function refresh() {
    const r = await pull()
    // Said in the words of what happened. "Refreshed" tells somebody nothing
    // about whether the list in front of them changed.
    setPulled(r.ok
      ? (r.groups === 0
        ? 'Read the feed. Nothing is open on it right now.'
        : `Read the feed. It has ${r.groups} open right now${r.p0 ? `, ${r.p0} at P0` : ''}`
          + `${r.closed ? `, and ${r.closed} it has stopped reporting` : ''} — `
          + 'the counts below cover every source, so they can be higher.')
      : null)
    setTimeout(() => setPulled(null), 6000)
  }

  const visible = useMemo(
    () => (showDone
      ? rows
      : rows.filter((r) => !r.closedOnFeed
        && r.checklist.state !== 'done' && r.checklist.state !== 'wont_fix')),
    [rows, showDone],
  )

  const blocked = rows.filter((r) => !r.actionable && !r.closedOnFeed).length

  return (
    <div className="p-6">
      <div className={`flex flex-wrap items-start justify-between gap-4 ${embedded ? 'mb-4' : 'mb-6'}`}>
        <div className={embedded ? 'hidden' : undefined}>
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            <Bug size={20} className="text-[color:var(--color-creator)]" />
            POSCHI.app error log
          </h1>
          <p className="mt-1 text-[13px] text-white/45">
            The same errors POSCHI reports, ordered by who can reach them rather than by how often
            they fire.
          </p>
        </div>

        <div className="flex flex-wrap items-start justify-end gap-x-3 gap-y-2">
          <div className="flex flex-col items-end gap-1.5">
            <button
              onClick={refresh}
              disabled={pulling || stopped}
              title={stopped ? 'The feed is stopped. Resume it to pull.' : undefined}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white
                disabled:opacity-50"
            >
              <RefreshCw size={13} className={pulling ? 'animate-spin' : ''} />
              {pulling ? 'Pulling…' : 'Pull the feed'}
            </button>

            {/* Freshness beside the button. Without it, pressing it is the only
                way to find out whether it needed pressing. A stopped feed says
                when it last ran rather than how long ago — "42 min ago" on a
                switched-off feed reads as a feed that is still running. */}
            <span className="text-[11px] text-white/35">
              {!feed.configured
                ? 'Feed not connected'
                : stopped
                  ? `Stopped · last read ${ago(feed.pulledAt)}`
                  : `Feed ${ago(feed.pulledAt)}${feed.pulledBy === 'schedule' ? ' · on schedule' : ''}`}
            </span>
          </div>

          <FeedKillSwitch onStopped={setStopped} />
        </div>
      </div>

      {pulled && (
        <div className="mb-4 rounded-lg border border-teal-400/25 bg-teal-400/5 px-3 py-2
          text-[12px] text-teal-200/80">
          {pulled}
        </div>
      )}

      {/* The two failures are different problems and are not collapsed into
          "refresh failed", which would send somebody to check the wrong one. */}
      {pullError && (
        <div className="mb-4 rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2">
          <p className="text-[12px] text-amber-200/85">The feed could not be pulled.</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-white/50">{pullError}</p>
        </div>
      )}

      {loading && <p className="text-[13px] text-white/40">Loading…</p>}

      {/* A daemon that is down is not an empty list, and the page says which. */}
      {!loading && reachable === false && (
        <div className="glass-panel rounded-lg p-4">
          <p className="text-[13px] text-white/70">The daemon is not answering.</p>
          <p className="mt-1 text-[12px] text-white/45">
            This list lives in the daemon, so nothing can be shown until it is running. It is not empty —
            it is unread.
          </p>
        </div>
      )}

      {!loading && reachable && rows.length === 0 && (
        <div className="glass-panel rounded-lg p-4">
          <p className="text-[13px] text-white/70">No error digests have been imported.</p>
          <p className="mt-1 text-[12px] text-white/45">
            {feed.configured
              ? 'Pull the feed above, or upload a digest. An empty list means nothing has been read yet — not that nothing is failing.'
              : 'Connect the POSCHI error feed on Connections, then pull. An empty list means nothing has been read yet — not that nothing is failing.'}
          </p>
        </div>
      )}

      {!loading && reachable && rows.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-white/45">
            <span><span className="text-white/80">{counts.open}</span> open</span>
            <span><span className="text-white/80">{counts.doing}</span> in hand</span>
            <span><span className="text-white/80">{counts.done}</span> done</span>
            {counts.wont_fix > 0 && <span><span className="text-white/80">{counts.wont_fix}</span> won’t fix</span>}
            {closed > 0 && (
              <span><span className="text-white/80">{closed}</span> closed on the feed</span>
            )}
            {blocked > 0 && (
              <span className="text-amber-300/70">
                {blocked} can’t be acted on until sourcemaps are uploaded
              </span>
            )}
            {/* Where the rows came from, named rather than totalled. A pull and
                an uploaded digest carry different things — the feed has no
                denominators and infers reach — so "3 sources" would hide the
                difference that decides how far these rankings can be trusted. */}
            <span className="text-white/30">
              {[
                feed.pulledAt ? 'the live feed' : null,
                uploads > 0 ? `${uploads} uploaded digest${uploads === 1 ? '' : 's'}` : null,
              ].filter(Boolean).join(' and ') || 'no source recorded'}
            </span>
            <button
              onClick={() => setShowDone((v) => !v)}
              className="ml-auto rounded border border-white/15 px-2 py-1 text-[11px] text-white/50
                transition-colors hover:border-white/30 hover:text-white"
            >
              {showDone ? 'Hide finished' : 'Show finished'}
            </button>
          </div>

          <div className="space-y-2.5">
            {visible.map((row) => (
              <Row key={row.fingerprint} row={row} onSet={setState} />
            ))}
          </div>

          {visible.length === 0 && (
            <div className="glass-panel rounded-lg p-4">
              <p className="text-[13px] text-white/70">Everything here has been dealt with.</p>
              <p className="mt-1 text-[12px] text-white/45">
                That is true of what was reported, which is not the same as the product being free of
                errors — only of errors that reached a digest.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
