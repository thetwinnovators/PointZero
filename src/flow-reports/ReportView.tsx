// src/flow-reports/ReportView.tsx
//
// A finished run, on screen.
//
// ── All ten sections, always ─────────────────────────────────────────────────
//
// A section that found nothing, failed, or does not apply still gets a row and
// still says which of those three it is. Hiding the empty ones would make a
// failed analyser indistinguishable from a clean result, which is the single
// thing this feature exists to prevent.
//
// ── Severity and confidence are never the same colour ────────────────────────
//
// They answer different questions: how much it would matter, and how sure we
// are. Severity gets the colour ramp; confidence is set in words. A reader who
// sees two colour scales cannot tell which one means urgent.
//
// ── The prompt is a block you copy, not a paragraph you read ─────────────────
//
// It is the one part of a finding meant to leave the page, so it gets a copy
// button and monospace, and it is never wrapped in a disclosure that hides
// whether there is one.

import { useState } from 'react'
import {
  AlertCircle, Check, ChevronDown, ChevronRight, Copy, FileWarning, Terminal,
} from 'lucide-react'
import {
  CATEGORY_LABEL, SECTION_ACCENT, SEVERITY_CHIP, SEVERITY_COLOUR, SEVERITY_LABEL, SEVERITY_ORDER,
  STATUS_LABEL, findingKey, scoreBand, setFindingStatus,
  type Finding, type FindingStatus, type FlowReportRun, type ReportSection, type Severity,
} from './api.js'
import FlowRing from '../components/moneyFlow/v2/FlowRing.jsx'

export default function ReportView({ run, onRunChange }: {
  run: FlowReportRun
  /** Given only for a finished run. The daemon recomputes the scores and hands
   *  back the whole run, so the page replaces what it holds rather than
   *  patching a number in three places and eventually missing one. */
  onRunChange?: (run: FlowReportRun) => void
}) {
  const [open, setOpen] = useState<string | null>(
    // The worst-scoring section with findings, opened by default — the page
    // should answer "where is the problem" before anybody clicks.
    [...run.sections]
      .filter((s) => s.findings.length > 0)
      .sort((a, b) => (a.score ?? 101) - (b.score ?? 101))[0]?.category ?? null)

  const resolve = onRunChange
    ? async (f: Finding, next: FindingStatus) => {
      const res = await setFindingStatus(run.id, f.category, findingKey(f), next)
      onRunChange(res.run)
    }
    : undefined

  return (
    <div className="space-y-5">
      {run.summary && <Summary run={run} />}

      <div className="space-y-2">
        {run.sections.map((s) => (
          <SectionBlock
            key={s.category}
            section={s}
            expanded={open === s.category}
            onToggle={() => setOpen(open === s.category ? null : s.category)}
            onResolve={resolve}
          />
        ))}
      </div>
    </div>
  )
}

function Summary({ run }: { run: FlowReportRun }) {
  const s = run.summary!
  const band = scoreBand(s.overallScore)
  const lists: Array<[string, string[]]> = [
    ['Priority actions', s.priorities],
    ['Quick wins', s.quickWins],
    ['Longer-term', s.longerTerm],
  ]

  return (
    <div className="rounded-xl border border-white/10 bg-[color:var(--color-bg-glass)] p-5">
      <div className="flex flex-wrap items-start gap-6">
        {/* The app's own ring, not a second one drawn here. Money Flow and
            Venture Flow both show a score this way, and a third dial that did
            the same job differently would be the odd one out rather than a
            distinct idea. A null score draws an empty track and says so — the
            ring is never shown at zero for "we could not tell". */}
        <div className="relative shrink-0" style={{ width: 140, height: 140 }}>
          <FlowRing
            value={s.overallScore ?? 0}
            size="lg"
            variant="full"
            color={band.ring}
            ariaLabel={s.overallScore === null
              ? 'Overall health: insufficient evidence'
              : `Overall health ${s.overallScore} of 100`}
          />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] uppercase tracking-wider text-white/35">
              Overall health
            </span>
            <span className="mt-1 text-4xl font-semibold leading-none text-white">
              {s.overallScore ?? '—'}
            </span>
            <span className="mt-1.5 text-[12px] font-medium" style={{ color: band.colour }}>
              {band.word}
            </span>
          </div>
        </div>

        <div className="min-w-[240px] flex-1">
          <p className="text-[13px] leading-relaxed text-white/75">{s.narrative}</p>
          <p className="mt-2 text-[11.5px] leading-relaxed text-white/35">
            <span className="text-white/50">How this score was calculated.</span>{' '}
            {s.scoreExplanation}
          </p>
          {/* A score somebody improved by ticking a box is not the same fact as
              a score a scan produced, so the measured figure stays on screen
              beside it. Without this the number would silently become a record
              of what was claimed rather than of what was found. */}
          {s.resolved && (
            <p className="mt-2 text-[11.5px] leading-relaxed"
              style={{ color: 'var(--color-success)' }}>
              <span className="font-medium">
                {s.resolved.count} finding{s.resolved.count === 1 ? '' : 's'} marked resolved
                {' '}by hand.
              </span>{' '}
              <span className="text-white/40">
                {s.resolved.scoreAsMeasured === null
                  ? 'The scan itself produced no overall score.'
                  : `This run measured ${s.resolved.scoreAsMeasured}. `}
                Marking something resolved records that work was done; it is not a measurement,
                and only a new scan can confirm it. It applies to this report alone.
              </span>
            </p>
          )}
        </div>

        <div className="flex shrink-0 gap-4">
          {SEVERITY_ORDER.map((sev) => {
            const n = s.severityCounts?.[sev] ?? 0
            return (
              <div key={sev} className="text-center">
                <div className="text-[20px] font-semibold leading-none"
                  style={{ color: n > 0 ? SEVERITY_COLOUR[sev] : 'rgba(255,255,255,.2)' }}>
                  {n}
                </div>
                <div className="mt-1.5 text-[9.5px] uppercase tracking-wider text-white/30">
                  {SEVERITY_LABEL[sev]}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="mt-5 grid gap-4 border-t border-white/8 pt-4 md:grid-cols-3">
        {lists.map(([label, items]) => (
          <div key={label}>
            <h4 className="text-[11px] uppercase tracking-wider text-white/35">{label}</h4>
            {items.length === 0
              ? <p className="mt-1.5 text-[12px] text-white/25">None recorded.</p>
              : (
                <ul className="mt-1.5 space-y-1">
                  {items.map((t, i) => (
                    <li key={i} className="text-[12px] leading-snug text-white/65">· {t}</li>
                  ))}
                </ul>
              )}
          </div>
        ))}
      </div>

      {s.couldNotVerify.length > 0 && (
        <details className="mt-4 border-t border-white/8 pt-3">
          <summary className="cursor-pointer text-[11.5px] text-white/40 hover:text-white/70">
            What could not be verified ({s.couldNotVerify.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {s.couldNotVerify.map((t, i) => (
              <li key={i} className="text-[11.5px] leading-snug text-white/45">· {t}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function SectionBlock({ section, expanded, onToggle, onResolve }: {
  section: ReportSection
  expanded: boolean
  onToggle: () => void
  onResolve?: (f: Finding, next: FindingStatus) => Promise<void>
}) {
  const accent = SECTION_ACCENT
  const band = scoreBand(section.score)
  const failed = section.status === 'failed'

  return (
    <div className="overflow-hidden rounded-xl border border-white/10
      bg-[color:var(--color-bg-glass)]">
      <button
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors
          hover:bg-white/4"
      >
        <span className="h-7 w-[3px] shrink-0 rounded-full" style={{ background: accent }} />
        {expanded
          ? <ChevronDown size={14} className="shrink-0 text-white/35" />
          : <ChevronRight size={14} className="shrink-0 text-white/35" />}

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium">
            {CATEGORY_LABEL[section.category] ?? section.category}
          </span>
          <span className="block truncate text-[11.5px] text-white/35">
            {STATUS_LABEL[section.status] ?? section.status}
            {section.findings.length > 0 && ` · ${section.findings.length} finding${
              section.findings.length === 1 ? '' : 's'}`}
          </span>
        </span>

        {/* Counts per severity, so the row says what kind of trouble it is
            rather than only how much. */}
        <span className="hidden shrink-0 gap-2 sm:flex">
          {SEVERITY_ORDER.map((sev) => {
            const n = section.findings.filter((f) => f.severity === sev).length
            if (n === 0) return null
            const chip = SEVERITY_CHIP[sev]
            return (
              <span key={sev}
                className="rounded px-2 py-0.5 text-[11px] font-medium"
                style={{
                  background: chip.bg,
                  color: chip.fg,
                  ...(chip.ring ? { boxShadow: `inset 0 0 0 1px ${chip.ring}` } : {}),
                }}>
                {n} {SEVERITY_LABEL[sev].toLowerCase()}
              </span>
            )
          })}
        </span>

        <span className="w-20 shrink-0 text-right">
          <span className="text-[15px] font-semibold" style={{ color: band.colour }}>
            {section.score ?? '—'}
          </span>
          {section.score !== null && <span className="text-[10.5px] text-white/25"> / 100</span>}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-white/8 px-4 py-4">
          {/* Why a section is empty or partial is the useful part of it being
              empty. Printed before anything else. */}
          {section.reason && (
            <p className="mb-3 border-l-2 pl-3 text-[12.5px] leading-relaxed text-white/55"
              style={{ borderColor: accent }}>
              {section.reason}
            </p>
          )}

          <p className="text-[12.5px] leading-relaxed text-white/65">
            {section.summary || 'No summary was produced for this section.'}
          </p>

          {section.findings.length === 0 && (
            <div className="mt-3 flex items-start gap-2 rounded-lg bg-white/4 px-3.5 py-3">
              {failed
                ? <AlertCircle size={14} className="mt-0.5 shrink-0 text-[color:var(--color-danger)]" />
                : <FileWarning size={14} className="mt-0.5 shrink-0 text-white/30" />}
              <p className="text-[12px] leading-relaxed text-white/50">
                {section.status === 'not_applicable'
                  ? 'This section does not apply to this repository.'
                  : failed
                    ? 'This section failed and produced no findings. Its absence here is not a '
                      + 'clean result.'
                    : 'No findings were produced. That is a statement about this analyser and '
                      + 'these files, not a guarantee that nothing is wrong.'}
              </p>
            </div>
          )}

          {section.findings.length > 0 && (
            <div className="mt-4 space-y-3">
              {section.findings.map((f, i) => (
                <FindingBlock
                  key={findingKey(f)}
                  finding={f}
                  index={i + 1}
                  accent={accent}
                  onResolve={onResolve}
                />
              ))}
            </div>
          )}

          {section.limitations.length > 0 && (
            <div className="mt-4 border-t border-white/8 pt-3">
              <h4 className="text-[10.5px] uppercase tracking-wider text-white/30">Limitations</h4>
              <ul className="mt-1.5 space-y-1">
                {section.limitations.map((t, i) => (
                  <li key={i} className="text-[11.5px] leading-snug text-white/40">· {t}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A step arrives as `**Open the file** and confirm…`, with exactly one bold
 * lead-in at the front.
 *
 * Split on that one pattern rather than run through a Markdown parser: the
 * shape is produced by one function in the daemon and is not user content, and
 * a parser here would be a third implementation of Markdown in this codebase.
 * Anything that does not match is rendered as it is, which is the honest
 * failure — the text is still readable, just not emphasised.
 */
function renderLeadIn(text: string) {
  const m = text.match(/^\*\*(.+?)\*\*\s*(.*)$/s)
  if (!m) return text
  return <><span className="text-white/90">{m[1]}</span> {m[2]}</>
}

/** One labelled part of a finding. Always rendered, even when its content is an
 *  absence — a heading that is missing is indistinguishable from a renderer
 *  that dropped it. */
function Part({ label, accent, children }: {
  label: string
  accent: string
  children: React.ReactNode
}) {
  return (
    <div className="mt-4 break-inside-avoid first:mt-0">
      {/* White and larger than the body, so the six parts are the structure a
          reader navigates by. They were set in the accent at 10px, which made
          them quieter than the prose underneath and put a third use on a colour
          that already carries severity and section identity.

          The rule beneath is a neutral for the same reason: magenta on six
          headings per finding, on top of magenta severities and a magenta
          section mark, turned the accent into the page's background noise. A
          divider is structure, not emphasis. */}
      <h5 className="border-b border-white/12 pb-1.5 text-[12.5px] font-semibold uppercase
        tracking-[0.1em] text-white/90">
        {label}
      </h5>
      <div className="mt-2 space-y-1.5 text-[12.5px] leading-relaxed text-white/70">
        {children}
      </div>
    </div>
  )
}

function FindingBlock({ finding: f, index, accent, onResolve }: {
  finding: Finding
  index: number
  accent: string
  /** Absent while a run is still going: there is nothing settled to resolve. */
  onResolve?: (f: Finding, next: FindingStatus) => Promise<void>
}) {
  const [copied, setCopied] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const done = f.status === 'resolved'
  const located = f.evidence.filter((e) => e.path)
  const unlocated = f.evidence.filter((e) => !e.path)
  const shared = new Set(located.map((e) => e.description.trim()))
  const collapse = shared.size === 1 && located.length > 1

  const copy = async (text: string, i: number) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(i)
      setTimeout(() => setCopied(null), 1800)
    } catch { /* clipboard denied; the text is selectable either way */ }
  }

  const toggle = async () => {
    if (!onResolve || saving) return
    setSaving(true)
    try { await onResolve(f, done ? 'open' : 'resolved') } finally { setSaving(false) }
  }

  return (
    <div
      className="rounded-lg border p-4 transition-colors"
      style={{
        // Dimmed rather than hidden or moved. A resolved finding is still part
        // of what the run found, and a report that removed it would be a report
        // that quietly disagrees with the one exported yesterday.
        //
        // The app's teal, through its own tokens, rather than a green mixed
        // here. Teal is what this product already means by "this is fine" —
        // it is the top score band and the `low` severity — and a second green
        // beside it would read as a different idea.
        borderColor: done ? 'var(--color-success-border)' : 'rgba(255,255,255,0.08)',
        background: done ? 'rgba(45,212,191,0.05)' : 'rgba(0,0,0,0.2)',
        opacity: done ? 0.72 : 1,
      }}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-[5px] h-2 w-2 shrink-0 rounded-sm"
          style={{ background: done ? 'var(--color-success)' : SEVERITY_COLOUR[f.severity] }} />
        <div className="min-w-0 flex-1">
          {/* The measured title, always. The model used to rewrite this too
              and made it worse every time — a sentence that says what is wrong
              became a label. */}
          <h4 className="text-[13px] font-medium leading-snug"
            style={{
              color: done ? 'rgba(255,255,255,0.55)' : SEVERITY_COLOUR[f.severity],
              textDecoration: done ? 'line-through' : undefined,
            }}>
            {index}. {f.title}
          </h4>
          {/* Severity has the colour; confidence has words. */}
          <p className="mt-0.5 text-[11.5px] text-white/40">
            {SEVERITY_LABEL[f.severity]} · Confidence: {f.confidence}
            {f.requiresManualValidation && ' · Requires manual validation'}
            {done && ' · Marked resolved — not counted in the score'}
          </p>
        </div>

        {/* ── Resolved ──
            It records that a person says the work was done. It is not a
            measurement and nothing here pretends otherwise: the score moves,
            the figure the scan produced stays beside it at the top, and only a
            fresh scan can confirm any of it. Reversible, because the most
            likely mistake is ticking the wrong one. */}
        {onResolve && (
          <button
            onClick={toggle}
            disabled={saving}
            title={done
              ? 'Put this back. It counts towards the score again.'
              : 'Record that this is dealt with. It stops counting towards the score '
                + 'for this report only — a later scan measures the code again.'}
            className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px]
              font-medium transition-colors disabled:opacity-40"
            style={{
              border: `1px solid ${done
                ? 'var(--color-success-border)' : 'rgba(255,255,255,0.14)'}`,
              background: done ? 'var(--color-success-bg)' : 'transparent',
              color: done ? 'var(--color-success)' : 'rgba(255,255,255,0.55)',
            }}
          >
            <Check size={12} />
            {saving ? 'Saving…' : done ? 'Resolved' : 'Resolve'}
          </button>
        )}
      </div>

      {/* ── Two columns, for the same reason the PDF has them ──────────────
          A finding runs to six labelled parts, and at full panel width each one
          is a single line of text under its own heading — the eye travels the
          width of the screen to read eight words. Two columns halve the measure
          and put "what was found" beside "why it matters" instead of a screen
          apart.

          One column below 768px, where two would be four words wide. The prompt
          is deliberately outside this container: it is a block of code meant to
          be copied whole, and a monospace block reflowed into half a column is
          unreadable and unusable. */}
      <div className="md:columns-2 md:gap-6">
      {/* The plain reading first. Somebody who is not going to fix this needs
          to know whether to care before being asked to parse a sentence about
          catch blocks; the technical statement follows unchanged, so the
          reader who wants the precise claim loses nothing. */}
      <Part label="What was found" accent={accent}>
        {f.tailored
          ? <>
            <p>{f.tailored.whatItMeans}</p>
            <p><span className="text-white/45">Measured as. </span>{f.title}</p>
          </>
          : f.plain && <p>{f.plain.what}</p>}
        {!f.tailored && f.genericReading && (
          <p className="border-l-2 border-white/15 pl-2.5 text-[11.5px] text-white/35">
            That paragraph is the general reading for this section rather than one written for
            this finding. The precise statement is the technical detail below.
          </p>
        )}
        <p>
          <span className="text-white/45">Technical detail. </span>{f.summary}
        </p>
        {f.impact && f.impact.trim() !== f.summary.trim() && <p>{f.impact}</p>}
      </Part>

      <Part label="Where it was found" accent={accent}>
        {located.length === 0 && unlocated.length === 0 && (
          <p className="text-white/40">
            No location. This finding is about something that was looked for and not found, so
            there is no file to point at.
          </p>
        )}
        {collapse && <p className="text-white/55">{[...shared][0]} Found in:</p>}
        {located.length > 0 && (
          <ul className="space-y-1">
            {located.map((e, i) => (
              <li key={i} className="break-all">
                <code className="rounded bg-white/6 px-1.5 py-0.5 text-[11.5px]"
                  style={{ color: accent }}>
                  {e.path}{e.lineStart ? `:${e.lineStart}${e.lineEnd ? `-${e.lineEnd}` : ''}` : ''}
                </code>
                {!collapse && <span className="text-white/55"> — {e.description}</span>}
              </li>
            ))}
          </ul>
        )}
        {unlocated.length > 0 && (
          <ul className="space-y-1 text-white/55">
            {unlocated.map((e, i) => <li key={i}>· {e.description}</li>)}
          </ul>
        )}
        <p className="text-[11px] text-white/30">All paths are relative to the repository root.</p>
      </Part>

      <Part label="Why it matters" accent={accent}>
        {f.tailored
          ? <p>{f.tailored.whyItMatters}</p>
          : <>
            {f.plain && <p>{f.plain.soWhat}</p>}
            {f.plain && (
              <p><span className="text-white/45">If nothing is done. </span>{f.plain.ifIgnored}</p>
            )}
          </>}
        <p><span className="text-white/45">Rationale. </span>{f.rationale}</p>
      </Part>

      <Part label="Recommendations" accent={accent}>
        <p>{f.recommendation}</p>
      </Part>

      <Part label="What to do" accent={accent}>
        {(() => { const steps = f.tailored?.whatToDo ?? f.steps; return steps && steps.length > 0
          ? (
            <ol className="space-y-1.5">
              {steps.map((t, i) => (
                <li key={i} className="flex gap-2">
                  <span className="shrink-0 tabular-nums text-white/30">{i + 1}.</span>
                  {/* The steps come as Markdown with a bold lead-in. Only the
                      lead-in is emphasised, so it is split rather than parsed
                      — a Markdown renderer here would be a third one. */}
                  <span>{renderLeadIn(t)}</span>
                </li>
              ))}
            </ol>
          )
          : <p className="text-white/40">No steps were derived for this finding.</p> })()}
        {f.limitations && f.limitations.length > 0 && (
          <div className="mt-2">
            <span className="text-white/45">Before acting, note</span>
            <ul className="mt-1 space-y-0.5 text-[11.5px] text-white/40">
              {f.limitations.map((t, i) => <li key={i}>· {t}</li>)}
            </ul>
          </div>
        )}
      </Part>
      </div>

      <Part label="Claude Code prompt" accent={accent}>
        {f.claudeCodePrompts.length === 0 && (
          <p className="text-white/40">
            No prompt was generated for this finding. It needs a decision or a look at something
            outside the repository before any change is the right one.
          </p>
        )}
        {f.claudeCodePrompts.map((p, i) => (
          <div key={i} className="rounded-lg border border-white/8 bg-black/40">
            <div className="flex items-center justify-between gap-3 border-b border-white/8
              px-3 py-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-white/55">
                <Terminal size={11} className="shrink-0" style={{ color: accent }} />
                <span className="truncate">{p.title}</span>
              </span>
              <button
                onClick={() => void copy(p.prompt, i)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border
                  border-white/12 px-2 py-1 text-[11px] text-white/55 transition-colors
                  hover:border-white/25 hover:text-white"
              >
                {copied === i ? <Check size={11} /> : <Copy size={11} />}
                {copied === i ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap px-3 py-2.5 font-mono
              text-[11px] leading-relaxed text-white/70">{p.prompt}</pre>
            <p className="border-t border-white/8 px-3 py-1.5 text-[11px] text-white/35">
              Intended outcome: {p.intendedOutcome}
            </p>
          </div>
        ))}
      </Part>
    </div>
  )
}
