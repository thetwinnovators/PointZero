// src/pointzero/views/settings/SettingsView.jsx — Settings: the model and web research.
//
// Model: Ollama's status, the installed models (thinking models flagged,
// FR-17), the context window (never above 4096), and a test that the model
// answers (FR-16). Web research: the search service's address, engines,
// freshness thresholds, a connection test, and the privacy notice
// (research update §3.7).

import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { toTop, focusQuietly } from '../../ui/arrival.js'
import { PointIcon } from '../../design/components/Logo.jsx'
import { Cpu, Globe, ShieldAlert, CheckCircle2, AlertTriangle, RefreshCw, Save, Lock, Image as ImageIcon, ShieldCheck, Wand2, Archive, Building2, Plug, Copy } from 'lucide-react'
import { TRUST_LEVELS } from '../../core/copilot/doit.js'
import { getTrustSetting, setTrustSetting } from '../../core/copilot/trustSetting.js'
import Button from '../../design/components/Button.jsx'
import { TechFrame } from '../../design/components/Frame.jsx'
import { TextField, SelectField } from '../../design/components/Field.jsx'
import { RadioCards } from '../../design/components/RadioGroup.jsx'
import { Section } from '../sprint/parts.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { SectionLook } from '../sprint/sectionLook.js'
import { OLLAMA_CONFIG, setOllamaModel, setOllamaNumCtx, setOllamaVisionModel, isVisionModel, MAX_NUM_CTX } from '../../lib/llm/ollamaConfig.js'
import { listModels, isThinkingModel, subscribeHealth, refreshHealth } from '../../lib/llm/health.js'
import { thinksUnlessTold } from '../../lib/llm/thinking.js'
import { getResearchSettings, saveResearchSettings, testResearch, getCoverSettings, saveCoverSettings } from '../../core/api.js'
import { resetCovers } from '../../core/coverStore.js'
import { shareModelChoice } from '../../core/modelSetting.js'
import { showToast } from '../../ui/toastStore.js'
import { copyText } from '../../ui/copyText.js'
import ImageGenerationSettings from './ImageGenerationSettings.jsx'
import CompanySettings from './CompanySettings.jsx'
import BackupSettings from './BackupSettings.jsx'
import OutsideServices from './OutsideServices.jsx'
import McpSettings from './McpSettings.jsx'

const CONTEXT_OPTIONS = [2048, 3072, 4096]
const RECOMMENDED = 'qwen2.5:7b'
const VISION_EXAMPLE = 'qwen2.5vl:3b'

function HealthLine({ health, checking }) {
  if (checking && !health) return <p className="text-body text-ink" role="status">Checking the model…</p>
  if (!health) return null
  const ok = health.state === 'ok'
  const Icon = ok ? CheckCircle2 : AlertTriangle
  return (
    <p className="flex items-start gap-2 text-body text-ink" role="status">
      <Icon size={16} strokeWidth={1.5} className={`mt-0.5 flex-shrink-0 ${ok ? 'text-build' : 'text-drop-accent'}`} aria-hidden="true" />
      <span>{ok ? `“${health.model}” is installed and answers.` : health.message}{checking ? ' Checking again…' : ''}</span>
    </p>
  )
}

/** A model's size and notes, the line under its name; null when there are none. */
function modelDetails(m) {
  const parts = [
    m.size ? <span key="size" className="tabular-nums">{(m.size / 1e9).toFixed(1)} GB</span> : null,
    m.name.startsWith(RECOMMENDED) ? <span key="rec">Recommended</span> : null,
    isThinkingModel(m.name) ? (
      <span key="think" className="inline-flex items-center gap-1">
        <AlertTriangle size={12} strokeWidth={1.5} className="text-park-accent" aria-hidden="true" />Thinking model: stages may come back empty
      </span>
    ) : null,
    // qwen3 and deepseek-r1: PointZero asks them not to think (user, 2026-12-04).
    thinksUnlessTold(m.name) ? <span key="off">Thinking turned off</span> : null,
  ].filter(Boolean)
  return parts.length ? <span className="flex flex-wrap items-center gap-x-2">{parts}</span> : null
}

function ModelSettings() {
  const [models, setModels] = useState(null)
  const [model, setModel] = useState(OLLAMA_CONFIG.model)
  const [ctx, setCtx] = useState(OLLAMA_CONFIG.numCtx)
  const [vision, setVision] = useState(OLLAMA_CONFIG.visionModel)
  const ctxHint = useId()
  const visionHint = useId()
  const [h, setH] = useState({ health: null, checking: false })
  const [listing, setListing] = useState(false)

  useEffect(() => subscribeHealth((health, checking) => setH({ health, checking })), [])
  useEffect(() => { listModels().then(setModels) }, [])

  // After starting Ollama or installing a model: list the models again and re-test.
  function checkAgain() {
    setListing(true)
    listModels().then(setModels).finally(() => setListing(false))
    refreshHealth()
  }
  // Only when the models were listed: the cases above already offer Check again.
  const noVision = models?.length > 0 && !models.some((m) => isVisionModel(m.name))
  const checkAgainButton = (
    <Button pzId="settings.model.recheck" variant="secondary" size="sm" icon={RefreshCw} loading={listing} disabled={listing} onClick={checkAgain}>Check again</Button>
  )

  function choose(name) {
    setModel(name)
    setOllamaModel(name, { explicit: true })
    shareModelChoice(name)   // research, cover photos and Idea Scout use it too (F-2)
    refreshHealth()
  }

  return (
    <Section id="settings-model" title="AI models" icon={Cpu} description="PointZero runs a local model through Ollama on this computer. Nothing is sent elsewhere for the analysis. The analysis, web research summaries, cover photo searches and .0's idea suggestions all use the model you choose here.">
      <HealthLine health={h.health} checking={h.checking} />
      <Button pzId="settings.model.test" variant="secondary" size="sm" icon={RefreshCw} loading={h.checking} onClick={() => refreshHealth()} className="self-start">Test the model</Button>

      {models === null ? (
        <EmptyState icon={Cpu} title="Ollama could not be reached" action={checkAgainButton}>
          The installed models cannot be listed. Start Ollama, then check again.
        </EmptyState>
      ) : models.length === 0 ? (
        <EmptyState icon={Cpu} title="No models are installed"
          action={(
            <div className="flex flex-wrap gap-2">
              <Button pzId="settings.model.copy-command" variant="secondary" size="sm" icon={Copy} onClick={() => copyText(`ollama pull ${RECOMMENDED}`, { title: 'Command copied' })}>Copy the command</Button>
              {checkAgainButton}
            </div>
          )}>
          In a terminal, run <code className="rounded-xs bg-subtle px-1">ollama pull {RECOMMENDED}</code>, then check again.
        </EmptyState>
      ) : (
        // One bordered row per model (library RadioCards, one column): the
        // box is the click target, the details its line underneath.
        <RadioCards pzId="settings.model.choice" legend="Installed models" columns={1}
          value={model} onChange={choose}
          options={models.map((m) => ({ value: m.name, label: m.name, description: modelDetails(m) }))} />
      )}

      <div className="flex flex-col gap-1.5">
        {/* The box is 160 px; its label may run past it on one line. */}
        <div className="w-40 [&_label]:whitespace-nowrap">
          <SelectField
            pzId="settings.model.context"
            label="Context window (tokens)"
            value={ctx}
            onChange={(e) => { const v = Number(e.target.value); setOllamaNumCtx(v); setCtx(OLLAMA_CONFIG.numCtx) }}
            aria-describedby={ctxHint}
            options={CONTEXT_OPTIONS.map((n) => ({ value: n, label: n }))}
          />
        </div>
        <p id={ctxHint} className="text-caption font-normal text-ink-soft">At most {MAX_NUM_CTX}. Larger windows do not fit this computer's GPU and make requests hang instead of fail. A smaller window is faster but leaves less room; PointZero warns when a prompt is close to the limit.</p>
      </div>

      {/* Screenshots in the heuristic review (D4): off until a vision model is chosen here. */}
      <div className="flex flex-col gap-1.5">
        <div className="w-72">
          <SelectField
            pzId="settings.model.vision"
            label="Model for screenshots"
            value={vision}
            onChange={(e) => { setOllamaVisionModel(e.target.value); setVision(OLLAMA_CONFIG.visionModel) }}
            aria-describedby={visionHint}
            options={[
              { value: '', label: 'None: screenshots off' },
              ...(models ?? []).filter((m) => isVisionModel(m.name) || m.name === vision).map((m) => ({ value: m.name, label: m.name })),
            ]}
          />
        </div>
        <p id={visionHint} className="text-caption font-normal text-ink-soft">Used only when you add screenshots to a heuristic review in an Understand a client project. The screenshots go to this model on this computer and are not stored. {noVision ? `No vision model is installed; for example: ollama pull ${VISION_EXAMPLE}` : ''}</p>
      </div>
      {noVision && (
        <div className="flex flex-wrap gap-2">
          <Button pzId="settings.model.copy-vision-command" variant="secondary" size="sm" icon={Copy} onClick={() => copyText(`ollama pull ${VISION_EXAMPLE}`, { title: 'Command copied' })}>Copy the command</Button>
          {checkAgainButton}
        </div>
      )}
    </Section>
  )
}

function ResearchSettings() {
  const [s, setS] = useState(null)
  const [form, setForm] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(false)

  const load = () => getResearchSettings()
    .then((r) => { setError(null); setS(r); setForm({ searxngUrl: r.searxngUrl ?? '', engines: (r.engines ?? []).join(', '), freshMonths: String(r.freshMonths ?? 24), agingMonths: String(r.agingMonths ?? 60) }) })
    .catch((e) => setError(`${e?.message ?? e}. Is the PointZero server running?`))
  useEffect(() => { load() }, [])
  const retry = () => { setLoading(true); load().finally(() => setLoading(false)) }

  async function save() {
    setSaving(true); setError(null)
    try {
      const next = await saveResearchSettings({
        searxngUrl: form.searxngUrl.trim(),
        engines: form.engines.split(',').map((x) => x.trim()).filter(Boolean),
        freshMonths: Number(form.freshMonths), agingMonths: Number(form.agingMonths),
      })
      setS(next)
      showToast({ severity: 'success', title: 'Research settings saved', durationMs: 3000 })
    } catch (e) { setError(`${e?.message ?? e}`) } finally { setSaving(false) }
  }

  async function test() {
    setTesting(true)
    try { setReport((await testResearch()).health ?? null) } catch (e) { setReport({ ok: false, message: `${e?.message ?? e}` }) } finally { setTesting(false) }
  }

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  return (
    <Section id="settings-research" title="Web research" icon={Globe} description="Used only by projects where you turn web research on. Searches go through a SearXNG service you run, never from the browser.">
      <p className="flex items-start gap-2 rounded-md border border-line bg-subtle px-3 py-2 text-caption font-normal text-ink-soft">
        <ShieldAlert size={16} strokeWidth={1.5} className="mt-px flex-shrink-0 text-primary" aria-hidden="true" />
        <span><span className="font-medium">Privacy: </span>Web research sends your search queries to the search engines your SearXNG instance uses. Your project content is not sent unless it appears in a query.</span>
      </p>
      {error && <p role="alert" className="rounded-md border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">{error}</p>}
      {error && !form && (
        <Button pzId="settings.research.retry" variant="secondary" size="sm" icon={RefreshCw} loading={loading} disabled={loading} onClick={retry} className="self-start">Try again</Button>
      )}
      {form && (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save() }}>
          <TextField pzId="settings.research.url" label="Search service address" value={form.searxngUrl} onChange={set('searxngUrl')} hint="Your SearXNG instance, for example http://127.0.0.1:8888. JSON output must be enabled in its settings." />
          <TextField pzId="settings.research.engines" label="Engines (comma-separated; empty for the service's defaults)" value={form.engines} onChange={set('engines')} hint="Engines that answer on your instance, for example: bing, yandex, semantic scholar, arxiv." />
          <div className="grid gap-3 pg-sm:grid-cols-2">
            <TextField pzId="settings.research.fresh" label="Fresh for (months)" type="number" min="1" max="240" value={form.freshMonths} onChange={set('freshMonths')} />
            <TextField pzId="settings.research.aging" label="Aging until (months)" type="number" min="2" max="480" value={form.agingMonths} onChange={set('agingMonths')} hint="Older sources are stale and count only with a written reason." />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button pzId="settings.research.save" type="submit" variant="secondary" size="sm" icon={Save} loading={saving}>Save</Button>
            <Button pzId="settings.research.test" variant="tertiary" size="sm" icon={RefreshCw} loading={testing} onClick={test}>Test connection</Button>
          </div>
        </form>
      )}
      {report && (
        <div className="flex flex-col gap-1 rounded-md border border-line p-3 text-body text-ink" role="status">
          <p className="flex items-center gap-2">
            {report.ok ? <CheckCircle2 size={16} strokeWidth={1.5} className="text-build" aria-hidden="true" /> : <AlertTriangle size={16} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />}
            {report.ok ? `Working: ${report.resultCount} results for a test search.` : 'Not working.'}
          </p>
          {report.message && <p className="text-caption font-normal">{report.message}</p>}
          {report.reachable === false && <p className="text-caption font-normal">The service did not answer at {s?.searxngUrl}.</p>}
          {report.jsonEnabled === false && <p className="text-caption font-normal">JSON output is off: add json to search.formats in its settings.yml.</p>}
          {report.rateLimited && <p className="text-caption font-normal">The service is rate-limiting PointZero: allow-list this computer or turn its limiter off.</p>}
          {report.failedEngines?.length > 0 && !report.message && <p className="text-caption font-normal">Engines that failed: {report.failedEngines.map((f) => `${f.engine} (${f.reason})`).join(', ')}.</p>}
          {report.lastSuccessAt && <p className="text-caption font-normal">Last successful search: {new Date(report.lastSuccessAt).toLocaleString()}.</p>}
        </div>
      )}
    </Section>
  )
}

/** Card photos from Unsplash (user, 2026-12-02): the Access Key, kept by the server. */
function CoverSettings() {
  const [configured, setConfigured] = useState(null)
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const load = () => getCoverSettings().then((r) => { setError(null); setConfigured(!!r.configured) })
    .catch((e) => setError(`${e?.message ?? e}. Is the PointZero server running?`))
  useEffect(() => { load() }, [])
  const retry = () => { setLoading(true); load().finally(() => setLoading(false)) }
  async function save(value) {
    setSaving(true); setError(null)
    try {
      const r = await saveCoverSettings(value)
      setConfigured(!!r.configured); setKey(''); resetCovers()
      showToast({ severity: 'success', title: r.configured ? 'Unsplash key saved' : 'Unsplash key removed', body: r.configured ? 'Project cards will find photos for their topics.' : 'Cards use the photos that come with PointZero.', durationMs: 3500 })
    } catch (e) { setError(`${e?.message ?? e}`) } finally { setSaving(false) }
  }
  return (
    <Section id="settings-covers" title="Card photos" icon={ImageIcon} description="Project cards can show a photo from Unsplash that fits the project's topic. Without a key they use the photos that come with PointZero.">
      <p className="flex items-start gap-2 rounded-md border border-line bg-subtle px-3 py-2 text-caption font-normal text-ink-soft">
        <ShieldAlert size={16} strokeWidth={1.5} className="mt-px flex-shrink-0 text-primary" aria-hidden="true" />
        <span><span className="font-medium">Privacy: </span>The local model turns each project's topic into a search of two to four generic words, such as &ldquo;pharmacy counter&rdquo;, and only that search is sent to Unsplash. A search that contains a word of the client&apos;s name is not sent, and anonymized clients send only a generic topic word. Photos load from Unsplash&apos;s servers.</span>
      </p>
      {configured != null && (
        <p className="flex items-center gap-1.5 text-body text-ink">
          {configured ? <CheckCircle2 size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" /> : <AlertTriangle size={16} strokeWidth={1.5} className="text-ink" aria-hidden="true" />}
          {configured ? 'An Unsplash Access Key is saved on this computer.' : 'No Unsplash Access Key yet.'}
        </p>
      )}
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save(key.trim()) }} noValidate>
        <TextField pzId="settings.covers.key" label="Unsplash Access Key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)}
          hint="Create a free app at unsplash.com/developers and copy its Access Key. It is kept by the PointZero server and never shown again." />
        <div className="flex flex-wrap items-center gap-2">
          <Button pzId="settings.covers.save" type="submit" variant="secondary" size="sm" icon={Save} loading={saving} disabled={!key.trim() || saving}>Save key</Button>
          {configured && <Button pzId="settings.covers.remove" variant="tertiary" size="sm" onClick={() => save('')} disabled={saving}>Remove key</Button>}
        </div>
      </form>
      {error && <p role="alert" className="flex items-start gap-1.5 text-caption text-ink-soft"><AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-drop-accent" aria-hidden="true" />{error}</p>}
      {error && configured == null && (
        <Button pzId="settings.covers.retry" variant="secondary" size="sm" icon={RefreshCw} loading={loading} disabled={loading} onClick={retry} className="self-start">Try again</Button>
      )}
    </Section>
  )
}

/** How often Do it for me asks before acting (Copilot update §6.2). */
function CopilotSettings() {
  const [trust, setTrust] = useState(getTrustSetting)
  const choose = (v) => {
    setTrust(setTrustSetting(v))
    showToast({ severity: 'success', title: '.0 will use this from its next plan', body: TRUST_LEVELS.find((t) => t.id === v)?.label, durationMs: 3000 })
  }
  return (
    <Section id="settings-copilot" title=".0 preferences" icon={PointIcon} description="How often Do it for me stops to ask you before it acts. It applies to the next pla .0 makes.">
      <RadioCards pzId="settings.copilot.trust" legend="Ask before acting" columns={1}
        value={trust} onChange={choose}
        options={TRUST_LEVELS.map((t) => ({
          value: t.id,
          label: <>{t.label}{t.id === 'auto' && <span className="font-normal"> (default)</span>}</>,
          description: t.hint,
        }))} />
      <p className="flex items-start gap-2 text-caption font-normal text-ink-soft">
        <Lock size={14} strokeWidth={1.5} className="mt-px flex-shrink-0" aria-hidden="true" />
        Whatever you choose, .0 always asks before running the model, searching the web and making the report, and only you can confirm evidence or record your decision.
      </p>
    </Section>
  )
}

/** The Settings pages, in order, for the list at the left. */
const SETTINGS_NAV = [
  { id: 'settings-outside', label: 'Leaves this computer', icon: ShieldCheck, Page: OutsideServices },
  { id: 'settings-model', label: 'AI models', icon: Cpu, Page: ModelSettings },
  { id: 'settings-research', label: 'Web research', icon: Globe, Page: ResearchSettings },
  { id: 'settings-covers', label: 'Card photos', icon: ImageIcon, Page: CoverSettings },
  { id: 'settings-images', label: 'Image generation', icon: Wand2, Page: ImageGenerationSettings },
  { id: 'settings-copilot', label: '.0 preferences', icon: PointIcon, Page: CopilotSettings },
  { id: 'settings-mcp', label: 'MCP connector', icon: Plug, Page: McpSettings },
  { id: 'settings-company', label: 'Your company', icon: Building2, Page: CompanySettings },
  { id: 'settings-backups', label: 'Backups', icon: Archive, Page: BackupSettings },
]

/** The page the address names (/settings#settings-model), or the first one. */
const pageFrom = (hash) => SETTINGS_NAV.find((s) => `#${s.id}` === hash) ?? SETTINGS_NAV[0]

/**
 * Each section is its own page (user, 2026-12-11: "make each section have
 * it's own page"). The address keeps the section's id as before
 * (/settings#settings-model), so every "Open Settings" link elsewhere still
 * lands on the right page. The list at the left (user, 2026-12-04) moves
 * between them; below 1024 px it is a row above the page.
 */
function SettingsNav({ current }) {
  // In the row on a narrow screen, keep the current page in view.
  const list = useRef(null)
  useEffect(() => {
    const ul = list.current, on = ul?.querySelector('[aria-current="page"]')
    if (!ul || !on || ul.scrollWidth <= ul.clientWidth) return
    const li = on.parentElement
    ul.scrollLeft = Math.max(0, li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2)
  }, [current])
  return (
    <nav aria-label="Settings pages" className="w-full shrink-0 self-start pg-lg:sticky pg-lg:top-24 pg-lg:w-60">
      <p className="px-3 pb-2 text-caption text-ink-soft">Settings pages</p>
      {/* The current page is filled, not a left rule (design rule). */}
      <ul ref={list} className="relative flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin] pg-lg:flex-col pg-lg:overflow-visible pg-lg:pb-0">
        {SETTINGS_NAV.map(({ id, label, icon: Icon }) => {
          const on = id === current
          return (
            <li key={id} className="shrink-0">
              <Link to={{ hash: id }} data-pz-id="settings.nav.link" data-pz-entity-id={id} aria-current={on ? 'page' : undefined}
                className={`flex items-center gap-2 whitespace-nowrap rounded-sm px-3 py-2 text-body transition-[background-color,color] duration-150 ease-out-soft ${on ? 'bg-title font-semibold text-page' : 'text-ink hover:bg-canvas hover:text-heading'}`}>
                <Icon size={16} strokeWidth={1.5} className={on ? 'text-page' : 'text-ink-soft'} aria-hidden="true" />
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export default function SettingsView() {
  const { hash } = useLocation()
  const page = pageFrom(hash)
  const first = useRef(true)
  // Moving to another Settings page starts at its top, with focus on its heading.
  useEffect(() => {
    if (first.current) { first.current = false; if (!hash) return undefined }
    toTop()
    const t = setTimeout(() => focusQuietly(document.getElementById(`${page.id}-h`)), 0)
    return () => clearTimeout(t)
  }, [page.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const { Page } = page
  return (
    <TechFrame wide grid>
      <div className="mx-auto flex max-w-[1200px] flex-col items-start gap-6 px-6 py-8 pg-lg:flex-row pg-lg:gap-10">
        <SettingsNav current={page.id} />
        <SectionLook.Provider value="panel">
        <div className="flex w-full min-w-0 max-w-[880px] flex-1 flex-col gap-4">
          <h1 className="text-h1 text-heading">Settings</h1>
          <Page key={page.id} />
        </div>
        </SectionLook.Provider>
      </div>
    </TechFrame>
  )
}
