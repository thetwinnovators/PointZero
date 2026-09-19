import { useCallback, useEffect, useState } from 'react'
import {
  FileText, Bug, Layers, Wrench, CreditCard, RefreshCw, Download, FileDown, AlertTriangle, Share2,
  Network, Route as RouteIcon, Compass, Scale,
  Copy, Check,
} from 'lucide-react'
import ErrorChecklistPage from './ErrorChecklistPage.js'

/**
 * Everything FlowAgent knows about POSCHI, in one place.
 *
 * ── Why the four are tabs rather than four pages ─────────────────────────────
 *
 * They are four readings of one codebase, taken at one moment. Kept as separate
 * pages they drifted: the product review could be a week older than the quality
 * review and nothing on either would say so, and a reader comparing them would
 * be comparing two different versions of the product without knowing it.
 *
 * Here they share one analysis and one provenance line, so a number in one tab
 * and a number in another are about the same files by construction.
 *
 * ── The error log is the odd one out, deliberately ───────────────────────────
 *
 * The other three are derived from source on request. The error log is live —
 * pulled from POSCHI's feed, and true of the deployed product rather than of a
 * folder. That is the opposite provenance, so it keeps its own tab and its own
 * refresh rather than being folded into the analysis.
 */

type TabId = 'errors' | 'product' | 'quality' | 'money' | 'seo' | 'market' | 'journeys'
  | 'venture' | 'compliance'

/** Tab id -> the report kind the daemon renders. They differ where a tab is
 *  named for what a reader calls it and the report for what it analyses. */
const PDF_KIND: Partial<Record<TabId, string>> = {
  money: 'monetization',
  market: 'marketplace',
}

const TABS: Array<{ id: TabId; label: string; icon: typeof Bug }> = [
  { id: 'errors', label: 'Error log & reports', icon: Bug },
  { id: 'product', label: 'Product intel', icon: Layers },
  { id: 'quality', label: 'Engineering quality', icon: Wrench },
  { id: 'money', label: 'Monetization', icon: CreditCard },
  { id: 'seo', label: 'SEO & link previews', icon: Share2 },
  { id: 'market', label: 'Marketplace health', icon: Network },
  { id: 'journeys', label: 'Role journeys', icon: RouteIcon },
  { id: 'venture', label: 'Competitive gaps', icon: Compass },
  { id: 'compliance', label: 'Compliance', icon: Scale },
]

interface Finding {
  id: string
  title: string
  severity?: string
  confidence?: string
  status?: string
  area: string
  detail?: string
  need?: string
  evidence?: string
  because?: string
  statusBecause?: string
  next?: string
  validation?: string
  files: string[]
  isAbsence?: boolean
  prompt?: string | null
}

interface CapabilityGapView {
  id: string
  capability: string
  competitors: string[]
  intent: string
  why: string
  side: 'client' | 'provider' | 'both'
  evidence: string
  recommendation: string
  next: string
  prompt: string
}

interface VentureRun {
  ranAt: string
  gaps: CapabilityGapView[]
  present: Array<{ id: string; capability: string; files: string[] }>
  unknown: Array<{ id: string; capability: string }>
  considered: number
  researched: number
}

interface ScoreDimension {
  id: string
  label: string
  score: number | null
  basis: string
  facts: Array<{ k: string; v: string; good?: boolean }>
  missing?: string
}

interface TechnicalScore {
  dimensions: ScoreDimension[]
  composite: number | null
  covered: number
  total: number
  verdict: string
  provenance: { verified: boolean; detail: string }
}

interface CodeChanges {
  comparedTo: string | null
  added: string[]
  changed: string[]
  removed: string[]
  unchanged: number
  total: number
}

interface Analyses {
  analysed?: false
  defaultRoot?: string
  score?: TechnicalScore
  changes?: CodeChanges
  root: string
  analysedAt: string
  newest: string | null
  filesScanned: number
  filesTotal: number
  stale: boolean
  product: { map: { sitemap: unknown[]; guardsFound: boolean; unresolved: number } }
  opportunities: Finding[]
  roadmap: { items: Array<{ phase: string; opportunity: Finding }> }
  quality: { findings: Finding[]; metrics: Record<string, unknown> }
  monetization: { findings: Finding[]; surfaceWithoutCollection: boolean }
  seo: { findings: Finding[]; facts: { openGraph: string[]; publicRoutes: number | null } }
  marketplace: {
    findings: Finding[]
    primitives: Array<{ id: string; side: string; name: string; inApi: boolean; hasRoute: boolean | null }>
  }
  compliance: { findings: Finding[]; caveat: string }
  journeys: {
    findings: Finding[]
    journeys: Array<{ role: string; steps: Array<{ stage: string; name: string; routes: string[]; missing: boolean }> }>
  }
}

async function daemonInfo(): Promise<{ port: number; token: string } | null> {
  try {
    const r = await fetch('/api/daemon/info')
    return r.ok ? await r.json() : null
  } catch { return null }
}

async function call(path: string, init: RequestInit = {}): Promise<Response | null> {
  const info = await daemonInfo()
  if (!info) return null
  try {
    return await fetch(`/api/daemon-proxy${path}`, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined ?? {}),
        Authorization: `Bearer ${info.token}`,
        'Content-Type': 'application/json',
      },
    })
  } catch { return null }
}

/**
 * Two scales, two palettes.
 *
 * Severity is how much it would matter; confidence is how sure we are. They are
 * different questions and the reports print them as two labels for exactly that
 * reason — so a reader can see a high-severity finding nobody is sure of.
 *
 * One table served both, and MEDIUM and INDICATED came out of it with the same
 * amber: side by side they read as one repeated badge rather than two answers,
 * which is the whole distinction collapsing at a glance. LOW and INDICATED were
 * a shade apart, which is not far enough.
 *
 * So the ladders are separate families — severity runs rose to fuchsia,
 * confidence runs teal to amber — and no value on one can wear the colour of a
 * value on the other. The words still carry the meaning; the colour only has to
 * avoid lying about which scale you are reading.
 */
const SEVERITY_TONE: Record<string, string> = {
  high: 'border-rose-400/40 text-rose-300',
  medium: 'border-fuchsia-400/40 text-fuchsia-300',
  low: 'border-fuchsia-400/25 text-fuchsia-200/60',
  info: 'border-white/20 text-white/45',
}

const CONFIDENCE_TONE: Record<string, string> = {
  verified: 'border-teal-400/40 text-teal-300',
  indicated: 'border-amber-400/40 text-amber-300',
  hypothesis: 'border-white/20 text-white/45',
}

function Chip({ value, scale }: { value?: string; scale: 'severity' | 'confidence' }) {
  if (!value) return null
  const tone = scale === 'severity' ? SEVERITY_TONE : CONFIDENCE_TONE
  return (
    <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold
      uppercase tracking-wide ${tone[value] ?? 'border-white/15 text-white/40'}`}>
      {value}
    </span>
  )
}

/** Copy, with the copied state said rather than animated — a button that only
 *  flickers leaves somebody unsure whether it worked. */
function CopyPrompt({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone(true)
          setTimeout(() => setDone(false), 1800)
        } catch { /* clipboard refused; the prompt is on screen to select */ }
      }}
      className="inline-flex items-center gap-1.5 rounded border border-white/15 px-2 py-1
        text-[11px] text-white/60 transition-colors hover:border-white/30 hover:text-white"
    >
      {done ? <Check size={11} /> : <Copy size={11} />}
      {done ? 'Copied' : 'Copy prompt'}
    </button>
  )
}

/**
 * The technical score, and what moved since the last reading.
 *
 * The composite is printed small and the five dimensions large, which is the
 * opposite of the usual arrangement and deliberate: the number is the
 * convenience, the dimensions are the finding. A dimension with nothing to
 * score shows a dash and its reason, because a zero there would say the
 * product failed at something nobody has looked at.
 */
function ScoreCard({ score, changes }: { score: TechnicalScore; changes?: CodeChanges }) {
  const [open, setOpen] = useState(false)
  const tone = (n: number | null) => (n === null ? 'text-white/30'
    : n >= 70 ? 'text-teal-300' : n >= 40 ? 'text-amber-300' : 'text-rose-300')

  return (
    <div className="glass-panel mb-5 rounded-lg p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-2.5">
          <span className="text-[11px] uppercase tracking-wide text-white/35">Technical score</span>
          <span className={`text-2xl font-semibold tabular-nums ${tone(score.composite)}`}>
            {score.composite ?? '—'}
          </span>
          <span className="text-[11px] text-white/30">
            / 100 · {score.covered} of {score.total} readings
          </span>
        </div>
        {changes && (
          <span className="text-[11px] text-white/40">
            {changes.comparedTo === null
              ? 'first reading of this checkout'
              : changes.total === 0
                ? `no file changed since ${changes.comparedTo.slice(0, 10)}`
                : `${changes.total} file${changes.total === 1 ? '' : 's'} moved since `
                  + `${changes.comparedTo.slice(0, 10)}`}
          </span>
        )}
      </div>

      <div className="mt-3 grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
        {score.dimensions.map((d) => (
          <div key={d.id} className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-2.5"
            title={d.score === null ? d.missing : d.basis}>
            <div className="text-[10px] uppercase tracking-wide text-white/35">{d.label}</div>
            <div className={`mt-0.5 text-lg font-semibold tabular-nums ${tone(d.score)}`}>
              {d.score ?? '—'}
            </div>
            {d.score === null && (
              <div className="mt-0.5 text-[10px] leading-snug text-white/30">nothing to score</div>
            )}
          </div>
        ))}
      </div>

      <button
        onClick={() => setOpen((v) => !v)}
        className="mt-2.5 text-[11px] text-white/35 transition-colors hover:text-white/70"
      >
        {open ? 'Less' : 'What each number is, and what it does not cover'}
      </button>

      {open && (
        <div className="mt-2.5 space-y-2.5 border-t border-white/10 pt-2.5">
          <p className="text-[12px] leading-relaxed text-white/50">{score.verdict}</p>
          {!score.provenance.verified && (
            <p className="text-[11.5px] leading-relaxed text-amber-200/70">
              {score.provenance.detail}
            </p>
          )}
          {score.dimensions.map((d) => (
            <div key={d.id}>
              <div className="text-[11px] font-medium text-white/70">{d.label}</div>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-white/45">
                {d.score === null ? d.missing : d.basis}
              </p>
              {d.facts.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {d.facts.map((f) => (
                    <span key={f.k}
                      className={`rounded border px-1.5 py-0.5 text-[10px] ${f.good === undefined
                        ? 'border-white/15 text-white/40'
                        : f.good ? 'border-teal-400/40 text-teal-300' : 'border-rose-400/40 text-rose-300'}`}>
                      {f.k}: {f.v}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {changes && changes.total > 0 && (
            <p className="text-[11.5px] leading-relaxed text-white/45">
              Since {changes.comparedTo?.slice(0, 10)}: {changes.changed.length} changed,{' '}
              {changes.added.length} added, {changes.removed.length} removed, {changes.unchanged}{' '}
              untouched. Whether any of it fixed a finding is not something a hash can say.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * One competitive gap.
 *
 * The competitor names lead, because that is the question this report was
 * asked — who has it — and the evidence grade rides beside them, because the
 * answer was recalled rather than researched and a name without that
 * qualification reads as a sourced claim.
 */
function GapCard({ g }: { g: CapabilityGapView }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="glass-panel rounded-lg p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded border border-white/15 px-1.5 py-0.5 text-[10px] uppercase
          tracking-wide text-white/50">{g.competitors.join(' · ')}</span>
        <span className="rounded border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-semibold
          uppercase tracking-wide text-amber-300">{g.evidence}</span>
        <span className="text-[10px] uppercase tracking-wide text-white/35">
          wanted by {g.side === 'both' ? 'both sides' : g.side}
        </span>
      </div>
      <div className="mt-1.5 text-sm font-medium text-white/90">{g.capability}</div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-white/55">{g.why}</p>

      <button
        onClick={() => setOpen((v) => !v)}
        className="mt-2 text-[11px] text-white/35 transition-colors hover:text-white/70"
      >
        {open ? 'Less' : 'The intent, what to do, and the prompt'}
      </button>

      {open && (
        <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5 text-[12px] leading-relaxed">
          <p className="text-white/55"><span className="text-white/35">Intent. </span>{g.intent}</p>
          <p className="text-white/55">
            <span className="text-white/35">Recommendation. </span>{g.recommendation}
          </p>
          <p className="text-white/45"><span className="text-white/35">Next. </span>{g.next}</p>
          <div className="rounded-lg border border-white/[0.08] bg-black p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wide text-white/35">
                Claude Code prompt
              </span>
              <CopyPrompt text={g.prompt} />
            </div>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[10.5px]
              leading-relaxed text-white/70">{g.prompt}</pre>
          </div>
        </div>
      )}
    </div>
  )
}

function FindingCard({ f }: { f: Finding }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="glass-panel rounded-lg p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Chip value={f.severity} scale="severity" />
        <Chip value={f.confidence ?? f.status} scale="confidence" />
        <span className="text-[10px] uppercase tracking-wide text-white/35">{f.area}</span>
        {/* Marked so a reader can discount the absences as a group when the
            checkout turns out to be behind. */}
        {f.isAbsence && (
          <span className="text-[10px] uppercase tracking-wide text-amber-300/60">absence</span>
        )}
      </div>
      <div className="mt-1.5 text-sm font-medium text-white/90">{f.title}</div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-white/55">{f.detail ?? f.need}</p>

      <button
        onClick={() => setOpen((v) => !v)}
        className="mt-2 text-[11px] text-white/35 transition-colors hover:text-white/70"
      >
        {open ? 'Less' : f.prompt ? 'Evidence, what to do, and the prompt' : 'Evidence and what to do'}
      </button>

      {open && (
        <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5 text-[12px] leading-relaxed">
          {f.evidence && (
            <p className="text-white/55"><span className="text-white/35">Evidence. </span>{f.evidence}</p>
          )}
          {(f.because ?? f.statusBecause) && (
            <p className="text-white/45">
              <span className="text-white/35">Why this grade. </span>{f.because ?? f.statusBecause}
            </p>
          )}
          {(f.next ?? f.validation) && (
            <p className="text-white/55"><span className="text-white/35">Next. </span>{f.next ?? f.validation}</p>
          )}
          {f.files.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {f.files.map((p) => (
                <code key={p} className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10.5px] text-white/50">
                  {p}
                </code>
              ))}
            </div>
          )}

          {/* The prompt, where there is one. Findings whose next step is a
              decision or a credential rotation carry none, deliberately —
              handing over an implementation prompt for a question nobody has
              answered is how the wrong thing gets built quickly.

              Black, not the card's own tint: the prompt is the one thing on
              this card meant to be taken somewhere else rather than read in
              place, and a well darker than everything around it says so
              before the label does. */}
          {f.prompt && (
            <div className="rounded-lg border border-white/[0.08] bg-black p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wide text-white/35">
                  Claude Code prompt
                </span>
                <CopyPrompt text={f.prompt} />
              </div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[10.5px]
                leading-relaxed text-white/70">{f.prompt}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Empty({ what }: { what: string }) {
  return (
    <div className="glass-panel rounded-lg p-5">
      <p className="text-[13px] text-white/70">No analysis has been run.</p>
      <p className="mt-1 text-[12px] leading-relaxed text-white/45">
        {what} is derived from the POSCHI checkout on this machine. Run it above — until then this is
        empty because nobody has looked, which is not the same as a product with nothing in it.
      </p>
    </div>
  )
}

export default function PoschiReportsPage() {
  const [tab, setTab] = useState<TabId>('errors')
  const [data, setData] = useState<Analyses | null | undefined>(undefined)
  const [running, setRunning] = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The venture loop keeps its own state and its own run, because it reads an
  // accumulating signal store rather than the checkout. Sharing the analyses
  // state would make a venture report look as old as the last code analysis.
  const [venture, setVenture] = useState<VentureRun | null>(null)
  const [runningVenture, setRunningVenture] = useState(false)

  const load = useCallback(async () => {
    const r = await call('/os/poschi/analyses')
    if (!r || !r.ok) { setData(null); return }
    const body = await r.json()
    setData(body?.product ? body : null)
  }, [])

  const loadVenture = useCallback(async () => {
    const r = await call('/os/poschi/venture')
    if (!r || !r.ok) { setVenture(null); return }
    const body = await r.json()
    setVenture(body?.ranAt ? body : null)
  }, [])

  useEffect(() => { void load(); void loadVenture() }, [load, loadVenture])

  async function runVenture() {
    setRunningVenture(true)
    setError(null)
    try {
      const r = await call('/os/poschi/venture/run', { method: 'POST', body: '{}' })
      if (!r) { setError('The daemon is not answering, so the loop could not run.'); return }
      const body = await r.json().catch(() => ({}))
      if (!r.ok) { setError(String(body?.detail ?? body?.error ?? `Failed (${r.status}).`)); return }
      await loadVenture()
    } finally {
      setRunningVenture(false)
    }
  }

  async function run() {
    setRunning(true)
    setError(null)
    try {
      const r = await call('/os/poschi/analyses/run', { method: 'POST', body: '{}' })
      if (!r) { setError('The daemon is not answering, so nothing could be analysed.'); return }
      const body = await r.json().catch(() => ({}))
      if (!r.ok) { setError(String(body?.detail ?? body?.error ?? `Failed (${r.status}).`)); return }
      await load()
    } finally {
      setRunning(false)
    }
  }

  /**
   * Fetch a report and hand it to the browser as a file.
   *
   * The first version opened the URL in a new tab with the token as a query
   * parameter, which failed twice over: the route reads an Authorization
   * header and ignores the query, so every click 401'd — and a credential in a
   * URL ends up in history, in logs, and in anything that records where a tab
   * went. So it is fetched with the header like every other call, and the bytes
   * become an object URL that never leaves this page.
   *
   * One function for both formats. They differ only in the path and the
   * extension, and two copies would eventually differ in their error handling
   * instead — which is the part somebody actually reads when it goes wrong.
   */
  async function download(kind: string, format: 'pdf' | 'markdown') {
    const ext = format === 'pdf' ? 'pdf' : 'md'
    setDownloading(`${kind}:${format}`)
    setError(null)
    try {
      const r = await call(`/os/poschi/analyses/${kind}/${format}`)
      if (!r) { setError('The daemon is not answering, so the document could not be fetched.'); return }
      if (!r.ok) {
        const body = await r.json().catch(() => ({}))
        // The remedy travels with the detail where the daemon supplied one:
        // "the renderer could not start" alone leaves somebody looking in the
        // wrong place, and that particular failure looks like a missing
        // dependency when the dependency is installed. It cannot happen on the
        // Markdown path, which is why that path is worth offering separately.
        setError([body?.detail, body?.remedy]
          .filter(Boolean).join(' ')
          || String(body?.error ?? `The document could not be produced (${r.status}).`))
        return
      }

      const blob = await r.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `poschi-${kind}-${(data as Analyses).analysedAt.slice(0, 10)}.${ext}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      // Revoked on a delay: revoking immediately races the download in some
      // browsers and produces an empty file.
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (e) {
      setError(`The download failed: ${(e as Error)?.message ?? e}`)
    } finally {
      setDownloading(null)
    }
  }

  const analysed = data && !('analysed' in data && data.analysed === false)
  const Icon = TABS.find((t) => t.id === tab)!.icon

  return (
    <div className="p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            <FileText size={20} className="text-[color:var(--color-creator)]" />
            POSCHI Reports
          </h1>
          <p className="mt-1 text-[13px] text-white/45">
            Eight readings of one product. Six are derived from the codebase, the error log is live,
            and the venture loop reads signals rather than files.
          </p>
        </div>

        {tab !== 'errors' && (
          <div className="flex flex-col items-end gap-1.5">
            <div className="flex gap-2">
              <button
                onClick={tab === 'venture' ? runVenture : run}
                disabled={tab === 'venture' ? runningVenture : running}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                  text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white
                  disabled:opacity-50"
              >
                <RefreshCw
                  size={13}
                  className={(tab === 'venture' ? runningVenture : running) ? 'animate-spin' : ''}
                />
                {tab === 'venture'
                  ? runningVenture ? 'Reading the signals…' : venture ? 'Re-run the loop' : 'Run the loop'
                  : running ? 'Reading the checkout…' : analysed ? 'Re-run' : 'Run the analysis'}
              </button>
              {/* Two formats, two buttons. A single button with a dropdown
                  hides that Markdown is the one that still works when the PDF
                  renderer will not start — and that is exactly when somebody
                  needs to find it. */}
              {(tab === 'venture' ? !!venture : analysed) && ([
                { format: 'pdf' as const, label: 'PDF', busy: 'Rendering…', icon: Download },
                { format: 'markdown' as const, label: 'Markdown', busy: 'Writing…', icon: FileDown },
              ]).map(({ format, label, busy, icon: ButtonIcon }) => {
                const kind = PDF_KIND[tab] ?? tab
                const mine = downloading === `${kind}:${format}`
                return (
                  <button
                    key={format}
                    onClick={() => download(kind, format)}
                    disabled={downloading !== null}
                    title={format === 'markdown'
                      ? 'The same report as text — searchable, quotable, and the prompts can be '
                        + 'copied out of it'
                      : 'The same report as a document to send'}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                      text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white
                      disabled:opacity-50"
                  >
                    <ButtonIcon size={13} className={mine ? 'animate-pulse' : ''} />
                    {mine ? busy : label}
                  </button>
                )
              })}
            </div>
            {/* The provenance line, on every tab that has one. Four readings of
                one moment are only comparable if that moment is stated. The
                venture loop states a different moment, because it is one. */}
            {tab === 'venture' ? venture && (
              <span className="text-[11px] text-white/35">
                {venture.gaps.length} gaps · {venture.considered} considered ·{' '}
                {venture.ranAt.slice(0, 10)}
              </span>
            ) : analysed && (
              <span className="text-[11px] text-white/35">
                {(data as Analyses).root} · {(data as Analyses).filesScanned} of{' '}
                {(data as Analyses).filesTotal} files · {(data as Analyses).analysedAt.slice(0, 10)}
              </span>
            )}
          </div>
        )}
      </div>

      {/* ── The score, above the tabs ────────────────────────────────────────
          Five readings collapsed into one number, with the five kept beside it.
          The composite is the convenience; the dimensions are the artefact, and
          a dimension nobody has data for shows a dash rather than a zero. */}
      {analysed && (data as Analyses).score && (
        <ScoreCard score={(data as Analyses).score!} changes={(data as Analyses).changes} />
      )}

      {/* ── Tabs, down the left ───────────────────────────────────────────────
          Nine readings wrapped onto two rows as a strip and the second row read
          as a different kind of thing. Down the side they are one list, each
          label on one line, and the list has room to grow. */}
      <div className="flex items-start gap-5">
        <nav className="sticky top-4 w-52 shrink-0 space-y-0.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex w-full items-center gap-2.5 rounded-lg border-l-2 px-3 py-2
                text-left text-[12px] font-medium transition-colors ${tab === t.id
                  ? 'border-[color:var(--color-creator)] bg-white/[0.04] text-white'
                  : 'border-transparent text-white/40 hover:bg-white/[0.02] hover:text-white/70'}`}
            >
              <t.icon size={13} className="shrink-0" />
              <span className="min-w-0 truncate">{t.label}</span>
            </button>
          ))}
        </nav>

        {/* min-w-0 so a wide table inside a tab cannot push the nav off-screen. */}
        <div className="min-w-0 flex-1">

      {error && (
        <div className="mb-4 rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2.5">
          <p className="text-[12px] text-amber-200/85">The analysis could not run.</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-white/50">{error}</p>
        </div>
      )}

      {/* The checkout being behind is said once, above every derived tab,
          because it changes how every absence below should be read. */}
      {/* Not on the venture tab: that loop excludes the checkout entirely, so
          a caveat about the checkout's age would be describing something it
          did not read. */}
      {tab !== 'errors' && tab !== 'venture' && analysed && (data as Analyses).stale && (
        <div className="mb-4 rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[12px] text-amber-200/85">
            <AlertTriangle size={12} /> This checkout is behind the deployed product.
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-white/50">
            Something the live product demonstrably has is missing from these files, so a finding
            marked <span className="text-amber-300/70">absence</span> means “not in this copy” rather
            than “not in the product”.
          </p>
        </div>
      )}

      {tab === 'errors' && (
        // The live tab. Its own page, unchanged — it has a different
        // provenance from the other three and should not borrow theirs.
        <div className="-mx-6 -mt-1">
          <ErrorChecklistPage embedded />
        </div>
      )}

      {tab !== 'errors' && tab !== 'venture' && !analysed
        && <Empty what={TABS.find((t) => t.id === tab)!.label} />}

      {tab === 'venture' && !venture && (
        <div className="glass-panel rounded-lg p-6 text-center">
          <p className="text-[13px] text-white/60">The gap analysis has not been run.</p>
          <p className="mx-auto mt-1 max-w-2xl text-[12px] leading-relaxed text-white/40">
            It checks a catalogue of capabilities competitors offer against this product's source,
            and reports the ones it cannot find — with the competitors that have them, the user
            intent behind each, and a prompt. It excludes anything the other reports already cover.
          </p>
        </div>
      )}

      {tab === 'venture' && venture && (
        <div className="space-y-2.5">
          <div className="glass-panel mb-1 rounded-lg p-4">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-white/45">
              <span><span className="text-white/80">{venture.gaps.length}</span> gaps</span>
              <span><span className="text-white/80">{venture.present.length}</span> already present</span>
              <span><span className="text-white/80">{venture.considered}</span> considered</span>
              <span className="text-amber-300/70">
                {venture.researched} of {venture.considered} competitor claims researched
              </span>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-white/35">
              The services named are real and nothing was fetched from any of them. Each row is a
              starting point for research, and absence means "not in the files read".
            </p>
          </div>

          {venture.gaps.map((g) => <GapCard key={g.id} g={g} />)}
        </div>
      )}

      {tab === 'compliance' && analysed && (
        <div className="space-y-2.5">
          <div className="glass-panel mb-1 rounded-lg border-amber-400/25 p-4">
            <p className="flex items-center gap-1.5 text-[12px] text-amber-200/85">
              <AlertTriangle size={12} /> Not legal advice.
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-white/50">
              This finds the shapes in the code that attract a federal rule and says what the code
              would need to show. Whether POSCHI complies depends on how the business actually runs,
              and several findings turn on facts no repository holds.
            </p>
          </div>
          {(data as Analyses).compliance.findings.map((f) => <FindingCard key={f.id} f={f} />)}
        </div>
      )}
      {tab === 'product' && analysed && (
        <div className="space-y-2.5">
          <div className="glass-panel mb-1 rounded-lg p-4">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-white/45">
              <span><span className="text-white/80">{(data as Analyses).product.map.sitemap.length}</span> screens</span>
              <span><span className="text-white/80">{(data as Analyses).opportunities.length}</span> opportunities</span>
              <span>
                <span className="text-white/80">{(data as Analyses).product.map.unresolved}</span> screens
                with no established audience
              </span>
              {!(data as Analyses).product.map.guardsFound && (
                <span className="text-amber-300/70">no route-level access control</span>
              )}
            </div>
          </div>
          {(data as Analyses).opportunities.map((f) => <FindingCard key={f.id} f={f} />)}
        </div>
      )}

      {tab === 'quality' && analysed && (
        <div className="space-y-2.5">
          {(data as Analyses).quality.findings.map((f) => <FindingCard key={f.id} f={f} />)}
        </div>
      )}

      {tab === 'market' && analysed && (
        <div className="space-y-2.5">
          {/* The loop as a strip, before the findings. Which primitives exist is
              the ceiling on liquidity, and a reader should see the shape of it
              before reading about any one gap. */}
          <div className="glass-panel mb-1 rounded-lg p-4">
            <div className="mb-2 text-[11px] uppercase tracking-wide text-white/35">
              The loop — supply, demand, matching, transaction, repeat
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(data as Analyses).marketplace.primitives.map((p) => (
                <span
                  key={p.id}
                  title={`${p.name} · ${p.side}`}
                  className={`rounded border px-2 py-1 text-[11px] ${p.inApi
                    ? p.hasRoute === false
                      ? 'border-amber-400/40 text-amber-300'
                      : 'border-teal-400/30 text-teal-200/80'
                    : 'border-rose-400/30 text-rose-300/80'}`}
                >
                  {p.name}
                </span>
              ))}
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-white/35">
              Green is built and reachable. Amber is built with no screen reaching it. Red is not in
              the code. None of it says how much any of it is used — that is behaviour, and
              behaviour is not in a repository.
            </p>
          </div>
          {(data as Analyses).marketplace.findings.map((f) => <FindingCard key={f.id} f={f} />)}
        </div>
      )}

      {tab === 'journeys' && analysed && (
        <div className="space-y-2.5">
          {(data as Analyses).journeys.journeys.map((j) => (
            <div key={j.role} className="glass-panel rounded-lg p-4">
              <div className="mb-2.5 text-[13px] font-medium text-white/90">{j.role}</div>
              <div className="flex flex-wrap gap-1.5">
                {j.steps.map((s) => (
                  <span
                    key={s.stage}
                    title={s.routes.join(', ') || 'no route'}
                    className={`rounded border px-2 py-1 text-[11px] ${s.missing
                      ? 'border-rose-400/30 text-rose-300/80'
                      : 'border-teal-400/30 text-teal-200/80'}`}
                  >
                    {s.name}
                    {!s.missing && s.routes.length > 0 && (
                      <span className="ml-1 text-white/30">{s.routes.length}</span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          ))}
          {(data as Analyses).journeys.findings.map((f) => <FindingCard key={f.id} f={f} />)}
        </div>
      )}

      {tab === 'seo' && analysed && (
        <div className="space-y-2.5">
          {/* The framing, before the list. For this product the two audiences
              are not equally valuable, and a reader who meets the findings
              first will weigh them as though they were. */}
          <div className="glass-panel mb-1 rounded-lg p-4">
            <p className="text-[13px] leading-relaxed text-white/75">
              {(data as Analyses).seo.facts.publicRoutes === 0
                ? 'No route serves anonymous visitors, so search engines have nothing to index. Link '
                  + 'previews are the half that matters here — they are what a shared invitation looks '
                  + 'like when it arrives.'
                : 'Two audiences: what a crawler indexes, and what a link looks like when somebody '
                  + 'pastes it into a message.'}
            </p>
          </div>
          {(data as Analyses).seo.findings.map((f) => <FindingCard key={f.id} f={f} />)}
        </div>
      )}

      {tab === 'money' && analysed && (
        <div className="space-y-2.5">
          {(data as Analyses).monetization.surfaceWithoutCollection && (
            <div className="glass-panel mb-1 rounded-lg p-4">
              <p className="flex items-center gap-2 text-[13px] text-white/85">
                <Icon size={14} className="text-amber-300" />
                A monetization surface exists. Nothing in these files collects payment.
              </p>
            </div>
          )}
          {(data as Analyses).monetization.findings.map((f) => <FindingCard key={f.id} f={f} />)}
        </div>
      )}

        </div>
      </div>
    </div>
  )
}
