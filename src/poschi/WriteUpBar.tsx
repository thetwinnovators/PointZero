// src/poschi/WriteUpBar.tsx
//
// Starting the write-up, and watching it.
//
// ── Why the state is said in words and not shown as a spinner ────────────────
//
// A write-up is minutes of model time over seven readings. A spinner for that
// long says only "something is happening", and the one question somebody
// actually has — is it working, and how far has it got — goes unanswered. So
// this names the reading being written and counts the prose as it lands.
//
// ── "No prose" is a state, not a silence ─────────────────────────────────────
//
// A finished run that produced nothing means the model was unreachable or
// refused every finding. That is reported as its own outcome. Without it the
// page would look exactly as it does before anybody presses the button, and
// the difference between "not started" and "tried and got nothing" is the
// whole question.

import { Sparkles, RefreshCw, AlertTriangle } from 'lucide-react'

export interface WriteUpView {
  forAnalysisAt: string
  status: 'running' | 'completed' | 'failed' | 'no_model'
  tailored: Record<string, { whatItMeans: string; whyItMatters: string; whatToDo: string[] }>
  withdrawn: Record<string, string>
  sections: Array<{ key: string; label: string; findings: number; written: number; withdrawn: number; ms: number }>
  error?: string
}

/** Seven readings go through the model; Security QA and the venture loop do
 *  not. Kept here so the progress line can say "3 of 7" rather than counting
 *  up from nothing to an unknown total. */
const TOTAL_SECTIONS = 7

export default function WriteUpBar({ writeUp, stale, busy, onStart }: {
  writeUp: WriteUpView | null
  stale: boolean
  busy: boolean
  onStart: () => void
}) {
  const done = writeUp?.sections.length ?? 0
  const written = writeUp ? Object.keys(writeUp.tailored).length : 0
  const withdrawn = writeUp ? Object.keys(writeUp.withdrawn).length : 0
  const running = busy || writeUp?.status === 'running'
  const current = writeUp?.sections[done - 1]

  return (
    <div className="glass-panel mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl p-3.5">
      <Sparkles size={14} className="shrink-0 text-[color:var(--color-accent)]" />

      <div className="min-w-[14rem] flex-1">
        {running ? (
          <>
            <div className="text-[12.5px] text-white/75">
              Writing up {done} of {TOTAL_SECTIONS} readings
              {current && <span className="text-white/40"> · last: {current.label}</span>}
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{
                  width: `${Math.round((done / TOTAL_SECTIONS) * 100)}%`,
                  background: 'var(--color-accent)',
                }}
              />
            </div>
          </>
        ) : writeUp && writeUp.status === 'no_model' ? (
          <div className="text-[12.5px] text-amber-200/80">
            <AlertTriangle size={12} className="mr-1 inline" />
            The write-up ran and produced nothing. The model was unreachable, or it
            returned nothing that could be checked against the code.
          </div>
        ) : writeUp && writeUp.status === 'failed' ? (
          <div className="text-[12.5px] text-rose-300/80">
            <AlertTriangle size={12} className="mr-1 inline" />
            The write-up failed. {writeUp.error}
          </div>
        ) : writeUp ? (
          <div className="text-[12.5px] text-white/60">
            <span className="text-white/85">{written}</span> finding{written === 1 ? '' : 's'} written
            up by the model
            {withdrawn > 0 && (
              <> · <span className="text-amber-300/70">{withdrawn} withdrawn on review</span></>
            )}
            <span className="text-white/35">
              {' '}· the measurements above are unchanged either way
            </span>
          </div>
        ) : (
          <div className="text-[12.5px] text-white/50">
            The readings are measured. Nothing has been written up yet — the model
            has not read them.
          </div>
        )}

        {stale && !running && (
          <div className="mt-1 text-[11px] text-amber-300/60">
            A write-up exists but it describes an earlier analysis, so it is not shown.
          </div>
        )}
      </div>

      <button
        onClick={onStart}
        disabled={running}
        className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/15 px-3 py-2
          text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white
          disabled:opacity-50"
      >
        <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
        {running ? 'Writing…' : writeUp ? 'Write up again' : 'Write up with the model'}
      </button>
    </div>
  )
}
