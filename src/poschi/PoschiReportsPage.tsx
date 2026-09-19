import { useCallback, useEffect, useState } from 'react'
import {
  FileText, Bug, Layers, Wrench, CreditCard, RefreshCw, Download, FileDown, AlertTriangle, Share2,
  Network, Route as RouteIcon, Compass,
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

type TabId = 'errors' | 'product' | 'quality' | 'money' | 'seo' | 'market' | 'journeys' | 'venture'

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
  { id: 'venture', label: 'Venture loop', icon: Compass },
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

/** A rung's name as a reader says it. The ladder's own ids are snake_case. */
const RUNG_LABEL: Record<string, string> = {
  single_observation: 'Single observation',
  recurring_signal: 'Recurring',
  validated_pain_point: 'Validated',
  high_confidence_problem: 'High confidence',
  confirmed_opportunity: 'Confirmed opportunity',
}

interface VentureCandidateView {
  clusterId: string
  label: string
  maturity: string
  signalCount: number
  distinctDays: number
  sourceFamilies: string[]
  confidence: { level: string; explanation: string }
  opportunityScore: number
  next: string | null
  missing: string[]
}

interface VentureRun {
  ranAt: string
  ingested: { accepted: number; dropped: number; bySource: Record<string, number> }
  familiesPresent: string[]
  familiesMissing: Array<{ family: string; from: string; why: string }>
  ceiling: { rung: string; because: string }
  candidates: VentureCandidateView[]
}

interface Analyses {
  analysed?: false
  defaultRoot?: string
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
            Four readings of one product. Three are derived from the codebase; the error log is live.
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
                {venture.ingested.accepted} signals · {venture.candidates.length} candidates ·{' '}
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

      {/* ── Tabs ─────────────────────────────────────────────────────────── */}
      <div className="mb-5 flex flex-wrap gap-1 border-b border-white/10">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[12px]
              font-medium uppercase tracking-wide transition-colors ${tab === t.id
                ? 'border-[color:var(--color-creator)] text-white'
                : 'border-transparent text-white/40 hover:text-white/70'}`}
          >
            <t.icon size={13} /> {t.label}
          </button>
        ))}
      </div>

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
          <p className="text-[13px] text-white/60">The venture loop has not been run.</p>
          <p className="mx-auto mt-1 max-w-xl text-[12px] leading-relaxed text-white/40">
            It clusters what FlowAgent knows about POSCHI and climbs a maturity ladder — a signal is
            not a problem until the same subject is seen again, over more days, from sources that are
            independent of each other. It runs when you press it, never on its own.
          </p>
        </div>
      )}

      {tab === 'venture' && venture && (
        <div className="space-y-2.5">
          {/* The ceiling before the candidates. A thin list reads as a quiet
              week unless the reason is stated first, and the reason is almost
              always that one kind of source is connected. */}
          <div className="glass-panel mb-1 rounded-lg p-4">
            <div className="mb-1.5 text-[11px] uppercase tracking-wide text-white/35">
              Ceiling — the highest rung anything can reach
            </div>
            <div className="text-sm font-medium text-white/90">
              {RUNG_LABEL[venture.ceiling.rung] ?? venture.ceiling.rung}
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-white/50">
              {venture.ceiling.because}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {venture.familiesPresent.map((f) => (
                <span key={f} className="rounded border border-teal-400/40 px-1.5 py-0.5
                  text-[10px] uppercase tracking-wide text-teal-300">{f}</span>
              ))}
              {venture.familiesMissing.map((f) => (
                <span key={f.family} title={f.why}
                  className="rounded border border-white/15 px-1.5 py-0.5 text-[10px] uppercase
                    tracking-wide text-white/35">{f.family} — nothing feeds it</span>
              ))}
            </div>
          </div>

          {venture.candidates.length === 0 && (
            <div className="glass-panel rounded-lg p-4">
              <p className="text-[12.5px] text-white/55">
                No candidate cleared the first rung. That is a statement about how much signal has
                been collected, not a finding that nothing is wrong.
              </p>
            </div>
          )}

          {venture.candidates.map((c) => (
            <div key={c.clusterId} className="glass-panel rounded-lg p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Chip value={c.confidence.level.replace(/_/g, ' ')} scale="confidence" />
                <span className="text-[10px] uppercase tracking-wide text-white/35">
                  {RUNG_LABEL[c.maturity] ?? c.maturity}
                </span>
                <span className="text-[10px] uppercase tracking-wide text-white/35">
                  score {c.opportunityScore}
                </span>
              </div>
              <div className="mt-1.5 text-sm font-medium text-white/90">{c.label}</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-white/55">
                {c.signalCount} signal{c.signalCount === 1 ? '' : 's'} over {c.distinctDays}{' '}
                day{c.distinctDays === 1 ? '' : 's'}, from{' '}
                {c.sourceFamilies.length || 'no'} independent source
                {c.sourceFamilies.length === 1 ? '' : 's'}.
              </p>
              {c.next && (
                <p className="mt-1 text-[12px] leading-relaxed text-white/40">
                  To reach {RUNG_LABEL[c.next] ?? c.next}: {c.missing.join('; ')}.
                </p>
              )}
            </div>
          ))}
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
  )
}
