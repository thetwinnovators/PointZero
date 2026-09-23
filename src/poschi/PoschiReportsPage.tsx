import { useCallback, useEffect, useState } from 'react'
import {
  FileText, Layers, Wrench, CreditCard, RefreshCw, Download, FileDown, AlertTriangle, Share2,
  Network, Route as RouteIcon, Compass, Scale, ShieldAlert, Megaphone,
  Copy, Check, ChevronDown, ChevronRight,
} from 'lucide-react'
import {
  SECTION_ACCENT, SEVERITY_CHIP, SEVERITY_LABEL, SEVERITY_ORDER,
} from '../flow-reports/api.js'
import HealthPanel, { type HealthPoint } from './HealthPanel.js'
import WriteUpBar from './WriteUpBar.js'

/**
 * Everything FlowAgent reads from POSCHI's source, in one place.
 *
 * ── Why they are one page rather than ten ────────────────────────────────────
 *
 * They are ten readings of one codebase, taken at one moment. Kept as separate
 * pages they drifted: the product review could be a week older than the quality
 * review and nothing on either would say so, and a reader comparing them would
 * be comparing two different versions of the product without knowing it.
 *
 * Here they share one analysis and one provenance line, so a number in one
 * reading and a number in another are about the same files by construction.
 *
 * ── Everything here is derived; the live feed is not here ────────────────────
 *
 * The error log used to sit among these as an eleventh reading, and it was the
 * odd one out: pulled from POSCHI's feed, true of the deployed product rather
 * than of a folder. That is the opposite provenance, and mixing it in meant one
 * page whose rows could not all be trusted the same way. It has its own route
 * at /poschi/errors and is unchanged.
 */

type TabId = 'product' | 'quality' | 'money' | 'seo' | 'market' | 'journeys'
  | 'venture' | 'compliance' | 'security' | 'marketing'

/** Tab id -> the report kind the daemon renders. They differ where a tab is
 *  named for what a reader calls it and the report for what it analyses. */
const PDF_KIND: Partial<Record<TabId, string>> = {
  money: 'monetization',
  market: 'marketplace',
}

const TABS: Array<{ id: TabId; label: string; icon: typeof Layers }> = [
  { id: 'product', label: 'Product intel', icon: Layers },
  { id: 'quality', label: 'Engineering quality', icon: Wrench },
  { id: 'money', label: 'Monetization', icon: CreditCard },
  { id: 'seo', label: 'SEO & link previews', icon: Share2 },
  { id: 'market', label: 'Marketplace health', icon: Network },
  { id: 'journeys', label: 'Role journeys', icon: RouteIcon },
  { id: 'venture', label: 'Competitive gaps', icon: Compass },
  { id: 'compliance', label: 'Compliance', icon: Scale },
  { id: 'security', label: 'Security QA', icon: ShieldAlert },
  { id: 'marketing', label: 'Marketing opportunity scan', icon: Megaphone },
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


interface SecurityFindingView {
  id: string
  title: string
  category: string
  severity: string
  confidence: string
  cwe: string | null
  asvs: string | null
  components: string[]
  preconditions: string
  impact: string
  evidence: string[]
  whyItMatters: string
  remediation: string
  verification: string
  mitigating: string | null
  prompt: string | null
  resolution: string | null
  needsApproval: boolean
}

interface SecurityReportView {
  ranAt: string
  findings: SecurityFindingView[]
  positives: Array<{ title: string; evidence: string }>
  counts: Record<string, number>
  scanned: number
  extraRead: string[]
  limitations: string[]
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

/** What moved since the last reading of this checkout, in a few words. A first
 *  run says so rather than reporting zero, which would claim the code is stable
 *  when nobody has looked twice. */
function changeLine(c: CodeChanges): string {
  if (c.comparedTo === null) return 'first reading'
  if (c.total === 0) return `no file changed since ${c.comparedTo.slice(0, 10)}`
  return `${c.total} file${c.total === 1 ? '' : 's'} moved since ${c.comparedTo.slice(0, 10)}`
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
  security: SecurityReportView
  journeys: {
    findings: Finding[]
    journeys: Array<{ role: string; steps: Array<{ stage: string; name: string; routes: string[]; missing: boolean }> }>
  }
  marketing?: MarketingView
  /** Present from the run that introduced it; an older stored analysis has
   *  neither, and the panel is simply not drawn. */
  health?: HealthPoint
  history?: HealthPoint[]
  writeUp?: WriteUpView | null
  /** True when a write-up exists but was made from an older analysis. Shown as
   *  out of date rather than printed beside numbers it did not describe. */
  writeUpStale?: boolean
}

/** What the model wrote, keyed by finding id. The measured claim is still the
 *  heading; this sits under it. */
interface WriteUpView {
  forAnalysisAt: string
  status: 'running' | 'completed' | 'failed' | 'no_model'
  tailored: Record<string, { whatItMeans: string; whyItMatters: string; whatToDo: string[] }>
  withdrawn: Record<string, string>
  sections: Array<{ key: string; label: string; findings: number; written: number; withdrawn: number; ms: number }>
  error?: string
}

/** The Marketing opportunity scan, as the daemon returns it. Optional on the
 *  type because a stored analysis written before this section existed has no
 *  marketing key, and an older file must not blank the page. */
interface MarketingView {
  capabilities: Array<{
    id: string
    label: string
    status: 'present' | 'partial' | 'missing' | 'unverified'
    found: Array<{ label: string; files: string[]; count: number }>
    absent: string[]
    unverifiedBecause?: string
  }>
  opportunities: Array<{
    id: string
    title: string
    priority: 'P0' | 'P1' | 'P2' | 'P3'
    classification: string
    observed: string
    evidence: string[]
    serves: string
    hypothesis: string
    cheapestNextAction: string
    successMetric: string
    guardrailMetric: string
    prompt?: string
    resolution?: { mustLearn: string; ownerRole: string; questions: string[]; safeNextStep: string }
  }>
  measurementGaps: string[]
  notRecommended: Array<{ idea: string; because: string }>
  limitations: string[]
}

/** Priority reads as a severity in the row header, so one ramp covers the page
 *  rather than a reader holding two rankings in their head. */
const PRIORITY_SEVERITY: Record<string, string> = {
  P0: 'high', P1: 'medium', P2: 'low', P3: 'info',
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
const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const

const SEVERITY_TONE: Record<string, string> = {
  // Critical exists only on the security pass. It has to outrank high at a
  // glance or the two read as one band.
  critical: 'border-rose-300/70 bg-rose-500/15 text-rose-200',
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


/**
 * One security finding.
 *
 * Severity and confidence lead as two separate badges, because "high severity,
 * low confidence" is a different instruction from "high severity, confirmed",
 * and one blended score hides which of the two you are reading.
 *
 * The mitigating fact sits on the card rather than behind the disclosure. A
 * reader who discovers later that the alarming finding needed an unguessable
 * value stops believing the rest of the register, so it is never the reward for
 * expanding a section.
 */
function SecurityCard({ f }: { f: SecurityFindingView }) {
  const [open, setOpen] = useState(false)
  const detail = f.prompt ?? f.resolution
  return (
    <div className="glass-panel rounded-lg p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Chip value={f.severity} scale="severity" />
        <Chip value={f.confidence} scale="confidence" />
        <span className="font-mono text-[10px] uppercase tracking-wide text-white/35">{f.id}</span>
        <span className="text-[10px] uppercase tracking-wide text-white/35">{f.category}</span>
        {f.cwe && (
          <span className="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-white/45">
            {f.cwe}
          </span>
        )}
        {f.needsApproval && (
          <span className="text-[10px] uppercase tracking-wide text-amber-300/70">
            approval required
          </span>
        )}
      </div>
      <div className="mt-1.5 text-sm font-medium text-white/90">{f.title}</div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-white/55">{f.impact}</p>

      {f.mitigating && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-teal-200/70">
          <span className="text-white/35">What argues it down. </span>{f.mitigating}
        </p>
      )}

      <button
        onClick={() => setOpen((v) => !v)}
        className="mt-2 text-[11px] text-white/35 transition-colors hover:text-white/70"
      >
        {open ? 'Less' : 'Evidence, remediation and the prompt'}
      </button>

      {open && (
        <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5 text-[12px] leading-relaxed">
          <div>
            <span className="text-white/35">Evidence.</span>
            <ul className="mt-1 space-y-1">
              {f.evidence.map((e, i) => (
                <li key={i} className="text-white/55">{e}</li>
              ))}
            </ul>
          </div>
          <p className="text-white/55">
            <span className="text-white/35">Preconditions. </span>{f.preconditions}
          </p>
          <p className="text-white/55">
            <span className="text-white/35">Why it matters. </span>{f.whyItMatters}
          </p>
          <p className="text-white/55">
            <span className="text-white/35">Remediation. </span>{f.remediation}
          </p>
          <p className="text-white/45">
            <span className="text-white/35">Verification. </span>{f.verification}
          </p>
          {detail && (
            <div className="rounded-lg border border-white/[0.08] bg-black p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wide text-white/35">
                  {f.prompt ? 'Claude Code prompt' : 'Resolution instructions, not a coding task'}
                </span>
                <CopyPrompt text={detail} />
              </div>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[10.5px]
                leading-relaxed text-white/70">{detail}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function FindingCard({ f, wrote, withdrawnBecause }: {
  f: Finding
  wrote?: { whatItMeans: string; whyItMatters: string; whatToDo: string[] }
  withdrawnBecause?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`glass-panel rounded-lg p-4 ${withdrawnBecause ? 'opacity-60' : ''}`}>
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

      {/* Withdrawn findings stay on the page with the reason. Removing one
          silently would leave a reader unable to tell a section that found
          nothing from a section whose findings were struck. */}
      {withdrawnBecause && (
        <p className="mt-2 rounded border border-amber-400/25 bg-amber-400/5 px-2.5 py-1.5
          text-[11.5px] leading-relaxed text-amber-200/75">
          <span className="font-medium">Withdrawn on review.</span> {withdrawnBecause}
        </p>
      )}

      {/* The model's reading, under the measured claim and never over it, so
          the two can be read against each other. */}
      {wrote && !withdrawnBecause && (
        <div className="mt-2.5 border-l-2 pl-3" style={{ borderColor: 'var(--color-accent)' }}>
          <div className="text-[10px] uppercase tracking-wide text-white/30">
            What this means here
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-white/70">{wrote.whatItMeans}</p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-white/45">{wrote.whyItMatters}</p>
          {wrote.whatToDo.length > 0 && (
            <ul className="mt-1.5 space-y-1">
              {wrote.whatToDo.map((d, i) => (
                <li key={i} className="text-[12px] leading-relaxed text-white/50">· {d}</li>
              ))}
            </ul>
          )}
        </div>
      )}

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

/**
 * The Marketing opportunity scan.
 *
 * The capability map comes first and the opportunities second, because an
 * opportunity only means something against the capability it was read from.
 * A row marked "not checkable" is kept visually distinct from "absent": the
 * first says nobody looked, and every recommendation built on a missing
 * capability would be wrong in the same direction if it were really unknown.
 */
function MarketingSection({ m }: { m: MarketingView }) {
  const TONE: Record<string, string> = {
    present: 'border-teal-400/30 text-teal-200/80',
    partial: 'border-amber-400/40 text-amber-300',
    missing: 'border-rose-400/30 text-rose-300/80',
    unverified: 'border-white/20 text-white/40',
  }
  const WORD: Record<string, string> = {
    present: 'present', partial: 'partly present', missing: 'absent', unverified: 'not checkable',
  }
  const present = m.capabilities.filter((c) => c.status === 'present').length

  return (
    <div className="space-y-2.5">
      <div className="glass-panel mb-1 rounded-lg p-4">
        <div className="mb-2 text-[11px] uppercase tracking-wide text-white/35">
          Capability map — {present} of {m.capabilities.length} present
        </div>
        <div className="flex flex-wrap gap-1.5">
          {m.capabilities.map((c) => (
            <span
              key={c.id}
              title={c.found.length > 0
                ? c.found.map((f) => `${f.label} (${f.count})`).join(' · ')
                : c.unverifiedBecause ?? `Not found: ${c.absent.join('; ')}`}
              className={`rounded border px-2 py-1 text-[11px] ${TONE[c.status]}`}
            >
              {c.label}
              <span className="ml-1 text-white/30">{WORD[c.status]}</span>
            </span>
          ))}
        </div>
        <p className="mt-2.5 text-[11px] leading-relaxed text-white/35">
          Each capability was read from code shapes — a call, an identifier, an import, a URL — and
          never from an English word in a comment, so a plan written down somewhere is not counted
          as a shipped feature. Nothing here says any of it works: that is behaviour, and behaviour
          is not in a repository.
        </p>
      </div>

      {m.opportunities.map((o) => (
        <div key={o.id} className="glass-panel rounded-lg p-4">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <Chip value={PRIORITY_SEVERITY[o.priority]} scale="severity" />
            <span className="text-[10px] font-semibold uppercase tracking-wide text-white/35">
              {o.priority} · {o.classification.replace(/_/g, ' ')}
            </span>
            <span className="font-mono text-[10.5px] text-white/25">{o.id}</span>
          </div>
          <div className="text-[13px] font-medium text-white/90">{o.title}</div>
          <p className="mt-1 text-[12px] leading-relaxed text-white/55">{o.observed}</p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-white/45">
            <span className="text-white/60">Hypothesis.</span> {o.hypothesis}
          </p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-white/45">
            <span className="text-white/60">Cheapest next action.</span> {o.cheapestNextAction}
          </p>
          {o.evidence.length > 0 && (
            <p className="mt-1.5 font-mono text-[10.5px] leading-relaxed text-white/30">
              {o.evidence.join(' · ')}
            </p>
          )}
          {o.resolution && (
            <div className="mt-2.5 rounded border border-white/10 p-2.5">
              <div className="text-[10px] uppercase tracking-wide text-white/35">
                What has to be learned first
              </div>
              <p className="mt-1 text-[12px] leading-relaxed text-white/55">
                {o.resolution.mustLearn}
              </p>
              <ul className="mt-1.5 space-y-1">
                {o.resolution.questions.map((q, i) => (
                  <li key={i} className="text-[11.5px] leading-relaxed text-white/40">· {q}</li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-white/40">
                <span className="text-white/55">Owner.</span> {o.resolution.ownerRole}{' '}
                <span className="text-white/55">Safe next step.</span> {o.resolution.safeNextStep}
              </p>
            </div>
          )}
          {o.prompt && <CopyPrompt text={o.prompt} />}
        </div>
      ))}

      {m.notRecommended.length > 0 && (
        <div className="glass-panel rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wide text-white/35">
            Deliberately not recommended
          </div>
          <ul className="mt-2 space-y-1.5">
            {m.notRecommended.map((n, i) => (
              <li key={i} className="text-[12px] leading-relaxed text-white/45">
                <span className="text-white/75">{n.idea}.</span> {n.because}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="glass-panel rounded-lg border-white/10 p-4">
        <div className="text-[11px] uppercase tracking-wide text-white/35">
          What this cannot establish
        </div>
        <ul className="mt-2 space-y-1.5">
          {[...m.limitations, ...m.measurementGaps].map((l, i) => (
            <li key={i} className="text-[12px] leading-relaxed text-white/45">{l}</li>
          ))}
        </ul>
      </div>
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
  const [tab, setTab] = useState<TabId>('product')
  const [data, setData] = useState<Analyses | null | undefined>(undefined)
  const [running, setRunning] = useState(false)
  const [writingUp, setWritingUp] = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The venture loop keeps its own state and its own run, because it reads an
  // accumulating signal store rather than the checkout. Sharing the analyses
  // state would make a venture report look as old as the last code analysis.
  const [venture, setVenture] = useState<VentureRun | null>(null)
  const [runningVenture, setRunningVenture] = useState(false)

  // ── The folder is a setting, not a default nobody can see ──
  //
  // It was read from one hard-coded path, which is right until it is not: the
  // day a clone exists, repointing the analysis has to be possible without a
  // rebuild. Seeded from whatever the daemon last read, so the field always
  // shows where the findings on screen actually came from rather than a guess.
  const [root, setRoot] = useState('')
  const [editingRoot, setEditingRoot] = useState(false)

  // The write-up is minutes of model time and runs behind the request, so
  // this starts it and then polls. Progress is written to disk after every
  // section, which is why a refresh mid-run picks up where it is rather than
  // losing it.
  const startWriteUp = useCallback(async () => {
    setWritingUp(true)
    setError(null)
    try {
      const r = await call('/os/poschi/analyses/writeup', { method: 'POST', body: '{}' })
      if (!r || (!r.ok && r.status !== 202)) {
        setError('The write-up could not be started.')
        setWritingUp(false)
        return
      }
      // Poll until it stops running, refreshing the page data as it goes so
      // each section's prose appears as it lands.
      for (let i = 0; i < 200; i++) {
        await new Promise((res) => setTimeout(res, 4000))
        const g = await call('/os/poschi/analyses/writeup')
        if (!g || !g.ok) break
        const body = await g.json()
        await load()
        if (!body?.running) break
      }
    } finally {
      setWritingUp(false)
      await load()
    }
  }, [])

  const load = useCallback(async () => {
    const r = await call('/os/poschi/analyses')
    if (!r || !r.ok) { setData(null); return }
    const body = await r.json()
    setData(body?.product ? body : null)
    setRoot(String(body?.root ?? body?.defaultRoot ?? ''))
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
      const r = await call('/os/poschi/analyses/run', {
        method: 'POST',
        // The folder is sent explicitly rather than left to the daemon's
        // default, so what was read is what the page says was read.
        body: JSON.stringify({ root: root.trim() || undefined }),
      })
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
  // Bound rather than reached through `data` at every use: `security` is also a
  // DOM global, so an unbound reference typechecks and renders nothing.
  const security = analysed ? (data as Analyses).security : null
  const Icon = TABS.find((t) => t.id === tab)!.icon

  const writeUp = analysed ? (data as Analyses).writeUp ?? null : null
  /** What the model wrote for one finding, if it got that far. */
  const wrote = (id: string) => writeUp?.tailored?.[id]
  /** Why a finding was withdrawn, if it was. */
  const struck = (id: string) => writeUp?.withdrawn?.[id]

  /**
   * Findings per severity for one reading, for its row in the accordion.
   *
   * A row with no counts is not necessarily empty — the error log is live and
   * counts its own items, and a reading nobody has run has nothing to count.
   * Those say so in `sectionStatus` instead of showing a misleading zero.
   */
  const severityCounts = (id: TabId): Record<string, number> => {
    const a = analysed ? (data as Analyses) : null
    const list: Array<{ severity?: string }> =
      id === 'product' ? a?.opportunities ?? []
      : id === 'quality' ? a?.quality.findings ?? []
      : id === 'money' ? a?.monetization.findings ?? []
      : id === 'seo' ? a?.seo.findings ?? []
      : id === 'market' ? a?.marketplace.findings ?? []
      : id === 'journeys' ? a?.journeys.findings ?? []
      : id === 'compliance' ? a?.compliance.findings ?? []
      : id === 'security' ? a?.security.findings ?? []
      : id === 'venture' ? (venture?.gaps ?? []).map(() => ({ severity: 'medium' }))
      : id === 'marketing'
        ? (a?.marketing?.opportunities ?? []).map((o) => ({ severity: PRIORITY_SEVERITY[o.priority] }))
      : []

    const out: Record<string, number> = {}
    for (const f of list) {
      const sev = f.severity ?? 'info'
      out[sev] = (out[sev] ?? 0) + 1
    }
    return out
  }

  /** The line under a row's title. Says which of "not run", "nothing found"
   *  and "live" applies, because a silent row reads as a clean one. */
  const sectionStatus = (id: TabId): string => {
    if (id === 'venture') return venture ? 'Completed' : 'Not run'
    if (!analysed) return 'Not run'
    if (id === 'marketing' && !(data as Analyses).marketing) return 'Not in this analysis — re-run'
    return 'Completed'
  }

  // The content for whichever reading is open. Declared here rather than inline
  // so the accordion can render it beneath the row that asked for it; nothing
  // inside it changed when the layout did.
  const body = (
    <>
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
      {tab !== 'venture' && analysed && (data as Analyses).stale && (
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

      {tab !== 'venture' && !analysed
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

      {tab === 'security' && analysed && security && (
        <div className="space-y-2.5">
          <div className="glass-panel mb-1 rounded-lg border-white/15 p-4">
            <p className="flex items-center gap-1.5 text-[12px] text-white/70">
              <ShieldAlert size={12} /> Static review only. Internal and confidential.
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-white/50">
              Derived from the files on every run: no request was made to any host, no exploit was
              attempted and no credential was tested. A candidate secret is reported by location and
              a truncated hash, never by value. What a static read cannot establish is at the bottom
              of this tab.
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/45">
              {SEVERITIES.map((s) => (
                <span key={s}>
                  <span className="text-white/80">{security.counts[s] ?? 0}</span> {s}
                </span>
              ))}
              <span className="text-white/30">{security.scanned} files read</span>
            </p>
          </div>

          {security.findings.map((f) => <SecurityCard key={f.id} f={f} />)}

          {security.positives.length > 0 && (
            <div className="glass-panel rounded-lg p-4">
              <div className="text-[11px] uppercase tracking-wide text-teal-300/70">
                Controls that are present
              </div>
              <ul className="mt-2 space-y-1.5">
                {security.positives.map((p, i) => (
                  <li key={i} className="text-[12px] leading-relaxed text-white/55">
                    <span className="text-white/80">{p.title}.</span> {p.evidence}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* On the page, not only in the export. A reader who never downloads
              the PDF still has to see what this cannot tell them. */}
          <div className="glass-panel rounded-lg border-white/10 p-4">
            <div className="text-[11px] uppercase tracking-wide text-white/35">
              What this cannot establish
            </div>
            <ul className="mt-2 space-y-1.5">
              {security.limitations.map((l, i) => (
                <li key={i} className="text-[12px] leading-relaxed text-white/45">{l}</li>
              ))}
            </ul>
          </div>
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
          {(data as Analyses).compliance.findings.map((f) => <FindingCard key={f.id} f={f} wrote={wrote(f.id)} withdrawnBecause={struck(f.id)} />)}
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
          {(data as Analyses).opportunities.map((f) => <FindingCard key={f.id} f={f} wrote={wrote(f.id)} withdrawnBecause={struck(f.id)} />)}
        </div>
      )}

      {tab === 'quality' && analysed && (
        <div className="space-y-2.5">
          {(data as Analyses).quality.findings.map((f) => <FindingCard key={f.id} f={f} wrote={wrote(f.id)} withdrawnBecause={struck(f.id)} />)}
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
          {(data as Analyses).marketplace.findings.map((f) => <FindingCard key={f.id} f={f} wrote={wrote(f.id)} withdrawnBecause={struck(f.id)} />)}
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
          {(data as Analyses).journeys.findings.map((f) => <FindingCard key={f.id} f={f} wrote={wrote(f.id)} withdrawnBecause={struck(f.id)} />)}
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
          {(data as Analyses).seo.findings.map((f) => <FindingCard key={f.id} f={f} wrote={wrote(f.id)} withdrawnBecause={struck(f.id)} />)}
        </div>
      )}

      {tab === 'marketing' && analysed && !(data as Analyses).marketing && (
        <div className="glass-panel rounded-lg p-6 text-center">
          <p className="text-[13px] text-white/60">
            This analysis predates the Marketing opportunity scan.
          </p>
          <p className="mx-auto mt-1 max-w-2xl text-[12px] leading-relaxed text-white/40">
            Re-run the analysis and it will appear. Nothing is wrong with the stored result — it
            simply has no marketing key, and showing an empty section would read as "nothing found".
          </p>
        </div>
      )}

      {tab === 'marketing' && analysed && (data as Analyses).marketing && (
        <MarketingSection m={(data as Analyses).marketing!} />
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
          {(data as Analyses).monetization.findings.map((f) => <FindingCard key={f.id} f={f} wrote={wrote(f.id)} withdrawnBecause={struck(f.id)} />)}
        </div>
      )}

    </>
  )

  return (
    <div className="p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            <FileText size={20} className="text-[color:var(--color-creator)]" />
            POSCHI Reports
          </h1>
          <p className="mt-1 text-[13px] text-white/45">
            Ten readings of one product. Nine are derived from the codebase and the venture loop
            reads signals rather than files. The live error feed has its own page.
          </p>
        </div>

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
              <span className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1
                text-[11px] text-white/35">
                {editingRoot ? (
                  <input
                    autoFocus
                    value={root}
                    onChange={(e) => setRoot(e.target.value)}
                    onBlur={() => setEditingRoot(false)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setEditingRoot(false) }}
                    spellCheck={false}
                    className="w-[22rem] max-w-full rounded border border-white/20 bg-white/[0.04]
                      px-2 py-1 font-mono text-[11px] text-white/75 outline-none
                      focus:border-white/40"
                  />
                ) : (
                  <button
                    onClick={() => setEditingRoot(true)}
                    title="The folder these readings come from. Click to point it somewhere else."
                    className="font-mono text-white/45 underline decoration-white/15
                      underline-offset-2 transition-colors hover:text-white/75"
                  >
                    {root || (data as Analyses).root}
                  </button>
                )}
                <span>
                  · {(data as Analyses).filesScanned} of {(data as Analyses).filesTotal} files ·{' '}
                  {(data as Analyses).analysedAt.slice(0, 10)}
                  {(data as Analyses).changes && <> · {changeLine((data as Analyses).changes!)}</>}
                </span>
              </span>
            )}
        </div>
      </div>

      {analysed && (data as Analyses).health && (
        <HealthPanel
          health={(data as Analyses).health!}
          history={(data as Analyses).history ?? []}
        />
      )}

      {analysed && (
        <WriteUpBar
          writeUp={writeUp}
          stale={Boolean((data as Analyses).writeUpStale)}
          busy={writingUp}
          onStart={startWriteUp}
        />
      )}

      {/* ── One row per reading, expanded in place ────────────────────────────
          The same shape Flow Reports uses. A left rail showed one reading at a
          time and gave no indication of what the other nine held, so a section
          with four high findings looked exactly like an empty one until it was
          clicked. Here every row carries its own counts. */}
      <div className="space-y-2">
        {TABS.map((t) => {
          const counts = severityCounts(t.id)
          const total = Object.values(counts).reduce((n, v) => n + v, 0)
          const openHere = tab === t.id
          return (
            <div
              key={t.id}
              className="overflow-hidden rounded-xl border border-white/10
                bg-[color:var(--color-bg-glass)]"
            >
              <button
                onClick={() => setTab(t.id)}
                aria-expanded={openHere}
                className="flex w-full items-center gap-3 px-4 py-3 text-left
                  transition-colors hover:bg-white/[0.04]"
              >
                <span
                  className="h-7 w-[3px] shrink-0 rounded-full"
                  style={{ background: SECTION_ACCENT }}
                />
                {openHere
                  ? <ChevronDown size={14} className="shrink-0 text-white/35" />
                  : <ChevronRight size={14} className="shrink-0 text-white/35" />}
                <t.icon size={13} className="shrink-0 text-white/45" />

                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{t.label}</span>
                  <span className="block truncate text-[11.5px] text-white/35">
                    {sectionStatus(t.id)}
                    {total > 0 && ` · ${total} finding${total === 1 ? '' : 's'}`}
                  </span>
                </span>

                {/* Counts per severity, so a row says what kind of trouble it
                    is rather than only how much. */}
                <span className="hidden shrink-0 gap-2 sm:flex">
                  {SEVERITY_ORDER.map((sev) => {
                    const n = counts[sev] ?? 0
                    if (n === 0) return null
                    const chip = SEVERITY_CHIP[sev]
                    return (
                      <span
                        key={sev}
                        className="rounded px-2 py-0.5 text-[11px] font-medium"
                        style={{
                          background: chip.bg,
                          color: chip.fg,
                          ...(chip.ring ? { boxShadow: `inset 0 0 0 1px ${chip.ring}` } : {}),
                        }}
                      >
                        {n} {SEVERITY_LABEL[sev].toLowerCase()}
                      </span>
                    )
                  })}
                </span>
              </button>

              {/* min-w-0 so a wide table inside a reading cannot widen the row. */}
              {openHere && (
                <div className="min-w-0 border-t border-white/[0.08] p-4">{body}</div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}