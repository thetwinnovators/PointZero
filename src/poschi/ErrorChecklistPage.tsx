import { useMemo, useState } from 'react'
import {
  AlertTriangle, CircleAlert, Info, EyeOff, Check, Copy, ChevronDown, ChevronRight, Bug,
} from 'lucide-react'
import { useErrorChecklist, type ErrorRow, type ChecklistState } from './useErrorChecklist.js'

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
    parts.push(`${r.count.toLocaleString('en-US')} times`)
  } else {
    parts.push('not counted')
  }
  if (r.affectedSessions !== null) {
    parts.push(`${r.affectedSessions.toLocaleString('en-US')} sessions`)
  }
  return parts.join(' · ')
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
            {row.digestCount > 1 && (
              <span className="text-[10px] text-white/35">in {row.digestCount} digests</span>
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

export default function ErrorChecklistPage() {
  const { rows, counts, digests, loading, reachable, setState } = useErrorChecklist()
  const [showDone, setShowDone] = useState(false)

  const visible = useMemo(
    () => (showDone ? rows : rows.filter((r) => r.checklist.state !== 'done' && r.checklist.state !== 'wont_fix')),
    [rows, showDone],
  )

  const blocked = rows.filter((r) => !r.actionable).length

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
          <Bug size={20} className="text-[color:var(--color-creator)]" />
          Poschi errors
        </h1>
        <p className="mt-1 text-[13px] text-white/45">
          One row per bug, ordered by who can reach it rather than by how often it fires.
        </p>
      </div>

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
            Upload one on the Poschi upload, and every group in it appears here. An empty list means
            nothing has been sent — not that nothing is failing.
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
            {blocked > 0 && (
              <span className="text-amber-300/70">
                {blocked} can’t be acted on until sourcemaps are uploaded
              </span>
            )}
            <span className="text-white/30">from {digests} digest{digests === 1 ? '' : 's'}</span>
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
