import { useCallback, useEffect, useState } from 'react'
import {
  FileText, Bug, Layers, Wrench, CreditCard, RefreshCw, Download, AlertTriangle,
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

type TabId = 'errors' | 'product' | 'quality' | 'money'

const TABS: Array<{ id: TabId; label: string; icon: typeof Bug }> = [
  { id: 'errors', label: 'Error log & reports', icon: Bug },
  { id: 'product', label: 'Product intel', icon: Layers },
  { id: 'quality', label: 'Engineering quality', icon: Wrench },
  { id: 'money', label: 'Monetization', icon: CreditCard },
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

const TONE: Record<string, string> = {
  high: 'border-rose-400/40 text-rose-300',
  medium: 'border-amber-400/40 text-amber-300',
  low: 'border-amber-400/30 text-amber-200/70',
  info: 'border-white/20 text-white/45',
  verified: 'border-teal-400/40 text-teal-300',
  indicated: 'border-amber-400/40 text-amber-300',
  hypothesis: 'border-white/20 text-white/45',
}

function Chip({ value }: { value?: string }) {
  if (!value) return null
  return (
    <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold
      uppercase tracking-wide ${TONE[value] ?? 'border-white/15 text-white/40'}`}>
      {value}
    </span>
  )
}

function FindingCard({ f }: { f: Finding }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="glass-panel rounded-lg p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Chip value={f.severity} />
        <Chip value={f.confidence ?? f.status} />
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
        {open ? 'Less' : 'Evidence and what to do'}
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
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await call('/os/poschi/analyses')
    if (!r || !r.ok) { setData(null); return }
    const body = await r.json()
    setData(body?.product ? body : null)
  }, [])

  useEffect(() => { void load() }, [load])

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

  function download(kind: string) {
    // Through the proxy, which carries the auth header the daemon needs.
    daemonInfo().then((info) => {
      if (!info) return
      window.open(`/api/daemon-proxy/os/poschi/analyses/${kind}/pdf?token=${info.token}`, '_blank')
    })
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
                onClick={run}
                disabled={running}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                  text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white
                  disabled:opacity-50"
              >
                <RefreshCw size={13} className={running ? 'animate-spin' : ''} />
                {running ? 'Reading the checkout…' : analysed ? 'Re-run' : 'Run the analysis'}
              </button>
              {analysed && (
                <button
                  onClick={() => download(tab === 'money' ? 'monetization' : tab)}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2
                    text-[12px] text-white/70 transition-colors hover:border-white/30 hover:text-white"
                >
                  <Download size={13} /> PDF
                </button>
              )}
            </div>
            {/* The provenance line, on every tab that has one. Four readings of
                one moment are only comparable if that moment is stated. */}
            {analysed && (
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
      {tab !== 'errors' && analysed && (data as Analyses).stale && (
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
          <ErrorChecklistPage />
        </div>
      )}

      {tab !== 'errors' && !analysed && <Empty what={TABS.find((t) => t.id === tab)!.label} />}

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
