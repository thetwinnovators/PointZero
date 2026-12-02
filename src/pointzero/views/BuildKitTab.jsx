// src/pointzero/views/BuildKitTab.jsx
// Build Kit tab — unlocked by a BUILD or VALIDATE verdict. Generates four
// launch artifacts (landing page, launch checklist, experiment plan,
// one-pager). LLM artifacts stream through the same streamChat path as the
// Report tab and surface failures through the parent's generateError banner
// (via onError). Kit state persists in localStorage — see buildKit.js header
// for why it can't live on the venture item yet.
import { useState, useEffect, useRef } from 'react'
import {
  Rocket, Lock, Globe, ListChecks, FlaskConical, FileText, RefreshCw,
  Check, Clipboard, Download, ExternalLink, ChevronDown, ChevronRight, Sparkles,
  AppWindow,
} from 'lucide-react'
import Button from '../design/components/Button.jsx'
import { Card } from '../design/components/Misc.jsx'
import { streamChat } from '../lib/llm/ollama.js'
import { showToast } from '../ui/toastStore.js'
import { openSandboxedPreview } from '../ui/sandboxedPreview.js'
import {
  ideaName, slugify, isBuildKitUnlocked,
  loadKitState, saveKitState, hydrateKitState,
  deriveLaunchChecklist, checklistToText,
  buildOnePagerMarkdown, buildLandingPagePayload, buildExperimentPlanPayload,
  buildPrototypePayload, finalizePrototypeHtml,
  finalizeLandingHtml, saveKitDocument,
} from '../core/buildKit.js'

const WARMUP_HINT = 'Warming up the model — first words can take ~30s…'

function fmtWhen(iso) {
  if (!iso) return ''
  try { return new Date(iso).toLocaleString() } catch { return iso }
}

// ── Small shared UI bits ──────────────────────────────────────────────────────

function ArtifactCard({ icon: Icon, title, subtitle, children }) {
  return (
    <Card className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Icon size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />
        <h3 className="text-body font-semibold text-ink">{title}</h3>
      </div>
      <p className="mb-3 text-caption font-normal text-ink">{subtitle}</p>
      {children}
    </Card>
  )
}

function GenerateAction({ onClick, label, regenerate, disabled, entity }) {
  return (
    <Button
      pzId="build.kit.generate"
      data-pz-entity-id={entity}
      variant="secondary"
      size="sm"
      icon={Sparkles}
      onClick={onClick}
      disabled={disabled}
    >
      {regenerate ? `Regenerate ${label}` : `Generate ${label}`}
    </Button>
  )
}

function BusyRow({ label, hasOutput, onStop }) {
  return (
    <div className="flex items-center gap-2" role="status">
      <RefreshCw size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
      <span className="text-caption font-normal text-ink">{hasOutput ? label : WARMUP_HINT}</span>
      {onStop && (
        <Button pzId="build.kit.stop" variant="destructive" size="sm" onClick={onStop}>
          Stop
        </Button>
      )}
    </div>
  )
}

function SavedNote({ children }) {
  return (
    <div className="mt-2 flex items-start gap-1.5 text-caption font-normal text-ink">
      <Check size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-build" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </div>
  )
}

function CopyButton({ getText, label = 'Copy', entity }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(getText())
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      showToast({ severity: 'info', title: 'Clipboard blocked', body: 'Your browser blocked auto-copy — select the text manually.' })
    }
  }
  return (
    <Button
      pzId="build.kit.copy"
      data-pz-entity-id={entity}
      variant="secondary"
      size="sm"
      icon={copied ? Check : Clipboard}
      onClick={copy}
    >
      {copied ? 'Copied!' : label}
    </Button>
  )
}

function PreviewBlock({ text, maxH = 240 }) {
  if (!text) return null
  return (
    <pre
      className="mt-3 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-subtle p-3 font-mono text-caption font-normal text-ink"
      style={{ maxHeight: maxH }}
    >
      {text}
    </pre>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

// Kit artifacts are kept with the sprint (item.buildKit).
const KIT_HOME = 'this project'

export default function BuildKitTab({ item, verdictInfo, onError, onKitChange }) {
  const unlocked = isBuildKitUnlocked(verdictInfo?.verdict)
  const idea = ideaName(item)

  // Kit state, re-derived when the rendered item changes (adjust-during-render
  // pattern — https://react.dev/learn/you-might-not-need-an-effect).
  // hydrateKitState seeds the local cache from the saved `item.buildKit` when
  // this browser has no copy, so the helpers below merge into the saved kit.
  const [kit, setKit] = useState(() => hydrateKitState(item))
  const [kitItemId, setKitItemId] = useState(item?.id)
  if (item?.id !== kitItemId) {
    setKitItemId(item?.id)
    setKit(hydrateKitState(item))
  }

  // Per-artifact phase: 'landing' | 'tasks' | 'experiments' | 'onepager' | null
  const [busy, setBusy] = useState(null)
  const [fullRun, setFullRun] = useState(false)
  const [liveText, setLiveText] = useState('')          // streamed chars for the busy artifact
  const [checklistOpen, setChecklistOpen] = useState(false)
  const abortRef = useRef(null)

  useEffect(() => () => { abortRef.current?.abort() }, [])

  if (!item) return null

  const artifacts = kit?.artifacts ?? {}

  // ── kit-state helpers ──────────────────────────────────────────────────────
  function recordArtifact(key, value, extraTop = {}) {
    const prev = loadKitState(item.id)
    const docs = new Set(prev?.documents ?? [])
    if (value?.docId) docs.add(value.docId)
    const next = saveKitState(item.id, {
      documents: Array.from(docs),
      artifacts: { [key]: { ...value, generatedAt: new Date().toISOString() } },
      ...extraTop,
    })
    setKit(next)
    onKitChange?.(next)   // persist on the item → daemon build_kit_json
    return next
  }

  // ── LLM streaming shared runner ────────────────────────────────────────────
  // Mirrors useSprint's generate(): 503-busy throws are surfaced, and
  // an empty stream without a user abort is itself the failure signal.
  async function streamArtifact(field, payload, opts = {}) {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setLiveText('')
    const messages = [
      { role: 'system', content: payload.systemOverride },
      { role: 'user', content: payload.message },
    ]
    let accumulated = ''
    try {
      for await (const chunk of streamChat(messages, { signal: ctrl.signal, ...opts })) {
        if (ctrl.signal.aborted) break
        accumulated += chunk
        setLiveText(accumulated)
      }
    } catch (err) {
      if (!ctrl.signal.aborted) onError?.(field, String(err?.message ?? err))
      return null
    }
    if (ctrl.signal.aborted) return null
    if (!accumulated) {
      onError?.(field, 'No response from the local AI — Ollama looks offline or the model failed to load')
      return null
    }
    return accumulated
  }

  // ── HTML artifact preview/download (shared by prototype + landing) ─────────
  // Generated HTML is previewed in a sandbox with an opaque origin, never on
  // PointZero's own origin (see ui/sandboxedPreview.js).
  function previewHtml(html, title = 'Preview') {
    if (!html) return
    if (!openSandboxedPreview(html, title)) showToast({ severity: 'info', title: 'Pop-up blocked', body: 'Allow pop-ups for this site, then try again.' })
  }

  function downloadHtml(html, fileName) {
    if (!html) return
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  // ── 0. Product prototype — the design solution itself ──────────────────────
  async function generatePrototype() {
    setBusy('prototype')
    try {
      const raw = await streamArtifact('buildKitPrototype', buildPrototypePayload(item), { temperature: 0.5 })
      if (raw == null) return false
      const html = finalizePrototypeHtml(raw, item)
      if (!html) {
        onError?.('buildKitPrototype', 'The model output was not a usable interactive prototype (no document or no working script) — rerun, or try a larger model in Settings → System')
        return false
      }
      const doc = saveKitDocument({
        title: `${idea} — Product Prototype`,
        content: html,
        tags: ['product-prototype'],
        fileName: `${slugify(idea)}-product-prototype.html`,
      })
      recordArtifact('prototype', { docId: doc.id, docTitle: doc.title, html })
      showToast(`Product prototype generated and saved to ${KIT_HOME}`, 'success')
      return true
    } finally {
      setBusy(null)
      setLiveText('')
    }
  }

  // ── 1. Landing page ────────────────────────────────────────────────────────
  async function generateLanding() {
    setBusy('landing')
    try {
      const raw = await streamArtifact('buildKitLandingPage', buildLandingPagePayload(item), { temperature: 0.4 })
      if (raw == null) return false
      const html = finalizeLandingHtml(raw, item)
      if (!html) {
        onError?.('buildKitLandingPage', 'The model output was not a usable HTML document — rerun, or try a larger model in Settings → System')
        return false
      }
      const doc = saveKitDocument({
        title: `${idea} — Landing Page`,
        content: html,
        tags: ['landing-page'],
        fileName: `${slugify(idea)}-landing-page.html`,
      })
      recordArtifact('landingPage', { docId: doc.id, docTitle: doc.title, html })
      showToast(`Landing page generated and saved to ${KIT_HOME}`, 'success')
      return true
    } finally {
      setBusy(null)
      setLiveText('')
    }
  }

  function previewLanding() {
    previewHtml(artifacts.landingPage?.html, `${idea} — landing page`)
  }

  function downloadLanding() {
    const html = artifacts.landingPage?.html
    if (!html) return
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${slugify(idea)}-landing-page.html`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  // ── 3. Experiment plan ─────────────────────────────────────────────────────
  async function generateExperiments() {
    setBusy('experiments')
    try {
      const md = await streamArtifact('buildKitExperimentPlan', buildExperimentPlanPayload(item))
      if (md == null) return false
      const doc = saveKitDocument({ title: `${idea} — Experiment Plan`, content: md, tags: ['experiment-plan'] })
      recordArtifact('experimentPlan', { docId: doc.id, docTitle: doc.title, markdown: md })
      showToast(`Experiment plan saved to ${KIT_HOME}`, 'success')
      return true
    } finally {
      setBusy(null)
      setLiveText('')
    }
  }

  // ── 4. One-pager (deterministic) ───────────────────────────────────────────
  function assembleOnePager() {
    setBusy('onepager')
    try {
      const md = buildOnePagerMarkdown(item, verdictInfo)
      const doc = saveKitDocument({ title: `${idea} — One-Pager`, content: md, tags: ['one-pager'] })
      recordArtifact('onePager', { docId: doc.id, docTitle: doc.title, markdown: md })
      showToast(`One-pager saved to ${KIT_HOME}`, 'success')
      return true
    } finally {
      setBusy(null)
    }
  }

  // ── Full kit (sequential) ──────────────────────────────────────────────────
  async function generateFullKit() {
    if (busy || fullRun) return
    setFullRun(true)
    try {
      // Product first, marketing second — the kit's centre of gravity is the
      // design solution, not the mailing list.
      await generatePrototype()
      await generateLanding()
      await generateExperiments()
      assembleOnePager()
    } finally {
      setFullRun(false)
    }
  }

  // ── Locked state ───────────────────────────────────────────────────────────
  if (!unlocked) {
    return (
      <div className="rounded-md border border-line bg-subtle p-8 text-center">
        <Lock size={24} strokeWidth={1.5} className="mx-auto mb-3" aria-hidden="true" />
        <h3 className="mb-1.5 text-body font-semibold text-ink">Build Kit locked</h3>
        <p className="mx-auto max-w-md text-body font-normal text-ink">
          Earn a <span className="font-semibold">BUILD</span> or{' '}
          <span className="font-semibold">VALIDATE</span> verdict to unlock.
          {verdictInfo?.verdict
            ? <> Current verdict: <span className="font-semibold">{verdictInfo.verdict}</span>{verdictInfo.rationale ? ` — ${verdictInfo.rationale}` : ''}</>
            : ' Run the Innovation Project to get a verdict first.'}
        </p>
        <p className="mx-auto mt-3 max-w-md text-caption font-normal text-ink">
          The kit turns a validated idea into a working product prototype, a landing page,
          a launch checklist, an experiment plan, and a shareable one-pager.
        </p>
      </div>
    )
  }

  const anyBusy = busy != null || fullRun
  const checklist = deriveLaunchChecklist(item)
  const prototype = artifacts.prototype
  const landing = artifacts.landingPage
  const experiments = artifacts.experimentPlan
  const onePager = artifacts.onePager

  return (
    <div className="space-y-5">

      {/* ── Header: full-kit runner + kit status ── */}
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <Rocket size={16} strokeWidth={1.5} className="flex-shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-[220px] flex-1">
          <h3 className="text-body font-semibold text-ink">Launch kit for {idea}</h3>
          <div className="mt-0.5 text-caption font-normal text-ink">
            {kit?.generatedAt
              ? <>Last generated {fmtWhen(kit.generatedAt)} · {kit.documents?.length ?? 0} document{(kit.documents?.length ?? 0) === 1 ? '' : 's'}</>
              : 'Nothing generated yet — run the full kit or generate artifacts one by one.'}
          </div>
        </div>
        {fullRun ? (
          <BusyRow label="Generating full kit…" hasOutput onStop={() => abortRef.current?.abort()} />
        ) : (
          <Button pzId="build.kit.generate-all" variant="primary" icon={Rocket} onClick={generateFullKit} disabled={anyBusy}>
            {kit?.generatedAt ? 'Regenerate full kit' : 'Generate full kit'}
          </Button>
        )}
      </Card>

      {/* ── 0. Product prototype — the design solution ── */}
      <ArtifactCard
        icon={AppWindow}
        title="Product prototype — the design solution"
        subtitle="A working, clickable prototype of the product itself: one screen per mapped pain, realistic mock data, and live interactions (create, update, search) that persist in your browser. This is what you put in front of users to validate the solution — the landing page below is just how you invite them."
      >
        <div className="flex flex-wrap items-center gap-2">
          {busy === 'prototype' ? (
            <BusyRow label={`Building prototype… ${liveText.length.toLocaleString()} chars`} hasOutput={!!liveText} onStop={() => abortRef.current?.abort()} />
          ) : (
            <GenerateAction pzId="build.kit.generate" onClick={generatePrototype} label="product prototype" regenerate={!!prototype} disabled={anyBusy} entity="prototype" />
          )}
          {prototype?.html && busy !== 'prototype' && (
            <>
              <Button pzId="build.kit.preview" data-pz-entity-id="prototype" variant="secondary" size="sm" icon={ExternalLink} onClick={() => previewHtml(prototype.html, `${idea} — prototype`)}>
                Open prototype
              </Button>
              <Button pzId="build.kit.download" data-pz-entity-id="prototype" variant="secondary" size="sm" icon={Download} onClick={() => downloadHtml(prototype.html, `${slugify(idea)}-product-prototype.html`)}>
                Download
              </Button>
            </>
          )}
        </div>
        {busy === 'prototype' && liveText && (
          <PreviewBlock text={liveText.slice(-1200)} maxH={140} />
        )}
        {prototype && busy !== 'prototype' && (
          <SavedNote>
            Saved to {KIT_HOME} as "{prototype.docTitle ?? `${idea} — Product Prototype`}" ({fmtWhen(prototype.generatedAt)}).
            Everything runs on mock data in the file — open it, click through the screens, and put it in front of a real user.
          </SavedNote>
        )}
      </ArtifactCard>

      {/* ── 1. Landing page ── */}
      <ArtifactCard
        icon={Globe}
        title="Landing page"
        subtitle="A single self-contained HTML file: hero pitch, three pain→solution blocks from the pain map, a waitlist form (localStorage capture + email fallback — real hosting is your next step), and a footer."
      >
        <div className="flex flex-wrap items-center gap-2">
          {busy === 'landing' ? (
            <BusyRow label={`Writing HTML… ${liveText.length.toLocaleString()} chars`} hasOutput={!!liveText} onStop={() => abortRef.current?.abort()} />
          ) : (
            <GenerateAction pzId="build.kit.generate" onClick={generateLanding} label="landing page" regenerate={!!landing} disabled={anyBusy} entity="landing" />
          )}
          {landing?.html && busy !== 'landing' && (
            <>
              <Button pzId="build.kit.preview" data-pz-entity-id="landing" variant="secondary" size="sm" icon={ExternalLink} onClick={previewLanding}>
                Preview
              </Button>
              <Button pzId="build.kit.download" data-pz-entity-id="landing" variant="secondary" size="sm" icon={Download} onClick={downloadLanding}>
                Download
              </Button>
            </>
          )}
        </div>
        {busy === 'landing' && liveText && (
          <PreviewBlock text={liveText.slice(-1200)} maxH={140} />
        )}
        {landing && busy !== 'landing' && (
          <SavedNote>
            Saved to {KIT_HOME} as "{landing.docTitle ?? `${idea} — Landing Page`}" ({fmtWhen(landing.generatedAt)}).
            The waitlist form stores signups in the visitor's browser only — deploy it and wire a real form backend to launch.
          </SavedNote>
        )}
      </ArtifactCard>

      {/* ── 2. Launch checklist ── */}
      <ArtifactCard
        icon={ListChecks}
        title="Launch checklist"
        subtitle={`${checklist.length} launch steps derived from the project's 30-day plan plus standard launch moves. Copy them into whatever you track work in. No AI involved.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            pzId="build.kit.toggle-checklist"
            variant="tertiary"
            size="sm"
            icon={checklistOpen ? ChevronDown : ChevronRight}
            aria-expanded={checklistOpen}
            onClick={() => setChecklistOpen((v) => !v)}
          >
            {checklistOpen ? 'Hide steps' : 'Show steps'}
          </Button>
          <CopyButton getText={() => checklistToText(item, checklist)} label="Copy checklist" entity="checklist" />
        </div>

        {checklistOpen && (
          <ol className="mt-3 space-y-2">
            {checklist.map((s, i) => (
              <li key={i} className="flex items-start gap-2.5 text-body">
                <span className="mt-0.5 w-5 flex-shrink-0 text-caption font-semibold tabular-nums text-ink">{i + 1}</span>
                <div className="min-w-0">
                  <span className="font-medium text-ink">{s.title}</span>
                  <div className="mt-0.5 text-caption font-normal text-ink">{s.description}</div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </ArtifactCard>

      {/* ── 3. Experiment plan ── */}
      <ArtifactCard
        icon={FlaskConical}
        title="Experiment plan"
        subtitle="The three cheapest tests that could kill (or validate) this idea — built from the project's assumptions and the scorecard's most uncertain area, each with a success metric and a kill criterion."
      >
        <div className="flex flex-wrap items-center gap-2">
          {busy === 'experiments' ? (
            <BusyRow label="Designing experiments…" hasOutput={!!liveText} onStop={() => abortRef.current?.abort()} />
          ) : (
            <GenerateAction pzId="build.kit.generate" onClick={generateExperiments} label="experiment plan" regenerate={!!experiments} disabled={anyBusy} entity="experiments" />
          )}
          {experiments?.markdown && busy !== 'experiments' && (
            <CopyButton getText={() => experiments.markdown} label="Copy plan" entity="experiments" />
          )}
        </div>
        {busy === 'experiments' && liveText && <PreviewBlock text={liveText} maxH={220} />}
        {experiments && busy !== 'experiments' && (
          <>
            <SavedNote>
              Saved to {KIT_HOME} as "{experiments.docTitle ?? `${idea} — Experiment Plan`}" ({fmtWhen(experiments.generatedAt)}).
            </SavedNote>
            {experiments.markdown && <PreviewBlock text={experiments.markdown} maxH={220} />}
          </>
        )}
      </ArtifactCard>

      {/* ── 4. One-pager ── */}
      <ArtifactCard
        icon={FileText}
        title="One-pager"
        subtitle="A shareable markdown summary assembled directly from the project: pitch, verdict and rationale, evidence, riskiest assumptions, and next steps. No AI involved — it says exactly what the project found."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button pzId="build.kit.assemble-onepager" variant="secondary" size="sm" icon={FileText} onClick={assembleOnePager} disabled={anyBusy}>
            {onePager ? 'Reassemble one-pager' : 'Assemble one-pager'}
          </Button>
          {onePager?.markdown && (
            <CopyButton getText={() => onePager.markdown} label="Copy one-pager" entity="onepager" />
          )}
        </div>
        {onePager && (
          <>
            <SavedNote>
              Saved to {KIT_HOME} as "{onePager.docTitle ?? `${idea} — One-Pager`}" ({fmtWhen(onePager.generatedAt)}).
            </SavedNote>
            {onePager.markdown && <PreviewBlock text={onePager.markdown} maxH={220} />}
          </>
        )}
      </ArtifactCard>

      {/* Honest persistence note */}
      <p className="text-caption font-normal text-ink">
        The kit (what was generated, when, and the generated content) is saved with this project on the daemon,
        and cached in this browser.
      </p>
    </div>
  )
}
