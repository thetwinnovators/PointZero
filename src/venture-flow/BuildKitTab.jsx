// src/venture-flow/BuildKitTab.jsx
// Build Kit tab — unlocked by a BUILD or VALIDATE verdict. Generates four
// launch artifacts (landing page, FlowTask checklist, experiment plan,
// one-pager). LLM artifacts stream through the same streamChat path as the
// Report tab and surface failures through the parent's generateError banner
// (via onError). Kit state persists in localStorage — see buildKit.js header
// for why it can't live on the venture item yet.
import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  Rocket, Lock, Globe, ListChecks, FlaskConical, FileText, RefreshCw,
  Check, Clipboard, Download, ExternalLink, ChevronDown, ChevronRight, Sparkles,
  AppWindow,
} from 'lucide-react'
import { streamChat } from '../lib/llm/ollama.js'
import { showToast } from '../notifications/toastStore.js'
import { POINTZERO } from './edition.js'
import {
  ideaName, slugify, isBuildKitUnlocked,
  loadKitState, saveKitState, hydrateKitState,
  deriveLaunchChecklist, createChecklistTasks, checklistToText,
  buildOnePagerMarkdown, buildLandingPagePayload, buildExperimentPlanPayload,
  buildPrototypePayload, finalizePrototypeHtml,
  finalizeLandingHtml, saveKitDocument,
} from './buildKit.js'

const WARMUP_HINT = 'Warming up the model — first words can take ~30s…'

function fmtWhen(iso) {
  if (!iso) return ''
  try { return new Date(iso).toLocaleString() } catch { return iso }
}

// ── Small shared UI bits ──────────────────────────────────────────────────────

function ArtifactCard({ icon: Icon, iconColor, title, subtitle, children }) {
  return (
    <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
      <div className="flex items-center gap-2 mb-1">
        <Icon size={12} className={iconColor} aria-hidden="true" />
        <span className="text-[10px] font-semibold uppercase tracking-wider text-white/25">{title}</span>
      </div>
      <p className="text-[11px] text-white/35 leading-relaxed mb-3">{subtitle}</p>
      {children}
    </div>
  )
}

function GenerateButton({ onClick, label, regenerate, disabled, gradient }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px] disabled:opacity-40 disabled:hover:translate-y-0"
      style={{ background: gradient, color: '#fff', border: '1px solid rgba(255,255,255,0.18)' }}
    >
      <Sparkles size={12} aria-hidden="true" />
      {regenerate ? `Regenerate ${label}` : `Generate ${label}`}
    </button>
  )
}

function BusyRow({ label, hasOutput, onStop }) {
  return (
    <div className="flex items-center gap-2">
      <RefreshCw size={11} className="animate-spin text-indigo-300/60" />
      <span className="text-[10px] text-white/35">{hasOutput ? label : WARMUP_HINT}</span>
      {onStop && (
        <button
          onClick={onStop}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold"
          style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
        >
          Stop
        </button>
      )}
    </div>
  )
}

function SavedNote({ children }) {
  return (
    <div className="flex items-start gap-1.5 text-[11px] mt-2" style={{ color: 'rgba(45,212,191,0.75)' }}>
      <Check size={11} className="flex-shrink-0 mt-0.5" />
      <span className="min-w-0">{children}</span>
    </div>
  )
}

function CopyButton({ getText, label = 'Copy' }) {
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
    <button
      onClick={copy}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
      style={{ color: copied ? 'var(--color-success)' : 'rgba(255,255,255,0.55)', border: `1px solid ${copied ? 'rgba(45,212,191,0.3)' : 'var(--color-border-subtle)'}` }}
    >
      {copied ? <Check size={11} /> : <Clipboard size={11} />}
      {copied ? 'Copied!' : label}
    </button>
  )
}

function PreviewBlock({ text, maxH = 240 }) {
  if (!text) return null
  return (
    <pre
      className="text-[11px] text-white/45 font-mono bg-white/[0.03] border border-white/[0.06] rounded-lg p-3 overflow-auto whitespace-pre-wrap mt-3"
      style={{ maxHeight: maxH }}
    >
      {text}
    </pre>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

// PointZero keeps kit artifacts with the sprint (item.buildKit); FlowAgent also
// files them as documents in its Knowledge store.
const KIT_HOME = POINTZERO ? 'this sprint' : 'Knowledge → Build Kit'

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
  const [taskFailure, setTaskFailure] = useState(null)  // { created, total, error } when FlowTask was unreachable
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
  // Mirrors VentureFlowDetail.generateInto: 503-busy throws are surfaced, and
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
  function previewHtml(html) {
    if (!html) return
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const win = window.open(url, '_blank')
    if (!win) showToast({ severity: 'info', title: 'Pop-up blocked', body: 'Allow pop-ups for this site, then try again.' })
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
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
    const html = artifacts.landingPage?.html
    if (!html) return
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const win = window.open(url, '_blank')
    if (!win) showToast({ severity: 'info', title: 'Pop-up blocked', body: 'Allow pop-ups for this site, then try again.' })
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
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

  // ── 2. Launch checklist → FlowTask (deterministic) ─────────────────────────
  async function createTasks() {
    setBusy('tasks')
    setTaskFailure(null)
    try {
      const res = await createChecklistTasks(item)
      if (res.error) {
        setTaskFailure(res)
        // Not the Ollama banner — this is a FlowTask/daemon problem, explained inline.
        return false
      }
      recordArtifact('checklist', { taskIds: res.taskIds, tasksCreated: res.created, total: res.total }, { tasksCreated: res.created })
      showToast(`${res.created} launch tasks created in FlowTask`, 'success')
      return true
    } finally {
      setBusy(null)
    }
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
      // Skip task creation when tasks already exist — a re-run would duplicate
      // them in FlowTask. The dedicated button below still allows an explicit re-create.
      const existing = loadKitState(item.id)?.artifacts?.checklist?.taskIds?.length ?? 0
      if (existing === 0 && !POINTZERO) await createTasks()
      await generateExperiments()
      assembleOnePager()
    } finally {
      setFullRun(false)
    }
  }

  // ── Locked state ───────────────────────────────────────────────────────────
  if (!unlocked) {
    return (
      <div className="rounded-xl p-8 text-center" style={{ background: 'rgba(148,163,184,0.05)', border: '1px solid rgba(148,163,184,0.15)' }}>
        <Lock size={22} className="mx-auto mb-3 text-white/20" aria-hidden="true" />
        <div className="text-[13px] font-semibold text-white/70 mb-1.5">Build Kit locked</div>
        <p className="text-[12px] text-white/40 leading-relaxed max-w-md mx-auto">
          Earn a <span className="font-semibold" style={{ color: 'var(--color-success)' }}>BUILD</span> or{' '}
          <span className="font-semibold" style={{ color: '#a5b4fc' }}>VALIDATE</span> verdict to unlock.
          {verdictInfo?.verdict
            ? <> Current verdict: <span className="font-semibold text-white/60">{verdictInfo.verdict}</span>{verdictInfo.rationale ? ` — ${verdictInfo.rationale}` : ''}</>
            : ' Run the Innovation Sprint to get a verdict first.'}
        </p>
        <p className="text-[11px] text-white/25 leading-relaxed max-w-md mx-auto mt-3">
          The kit turns a validated idea into a working product prototype, a landing page,
          {POINTZERO ? 'a launch checklist' : 'a FlowTask launch checklist'}, an experiment plan, and a shareable one-pager.
        </p>
      </div>
    )
  }

  const anyBusy = busy != null || fullRun
  const checklist = deriveLaunchChecklist(item)
  const prototype = artifacts.prototype
  const landing = artifacts.landingPage
  const tasksDone = artifacts.checklist
  const experiments = artifacts.experimentPlan
  const onePager = artifacts.onePager

  return (
    <div className="space-y-5">

      {/* ── Header: full-kit runner + kit status ── */}
      <div className="glass-panel p-5 flex items-center gap-3 flex-wrap" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
        <Rocket size={14} className="text-teal-400/70 flex-shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-[220px]">
          <div className="text-[13px] font-semibold text-white/80">Launch kit for {idea}</div>
          <div className="text-[11px] text-white/35 mt-0.5">
            {kit?.generatedAt
              ? <>Last generated {fmtWhen(kit.generatedAt)} · {kit.documents?.length ?? 0} document{(kit.documents?.length ?? 0) === 1 ? '' : 's'}{!POINTZERO && <> · {kit.tasksCreated ?? 0} FlowTask task{(kit.tasksCreated ?? 0) === 1 ? '' : 's'}</>}</>
              : 'Nothing generated yet — run the full kit or generate artifacts one by one.'}
          </div>
        </div>
        {fullRun ? (
          <BusyRow label="Generating full kit…" hasOutput onStop={() => abortRef.current?.abort()} />
        ) : (
          <button
            onClick={generateFullKit}
            disabled={anyBusy}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px] disabled:opacity-40 disabled:hover:translate-y-0"
            style={{ background: 'linear-gradient(135deg, rgba(13,148,136,0.9) 0%, rgba(99,102,241,0.9) 100%)', color: '#fff', border: '1px solid rgba(255,255,255,0.18)' }}
          >
            <Rocket size={12} aria-hidden="true" />
            {kit?.generatedAt ? 'Regenerate full kit' : 'Generate full kit'}
          </button>
        )}
      </div>

      {/* ── 0. Product prototype — the design solution ── */}
      <ArtifactCard
        icon={AppWindow}
        iconColor="text-violet-400/60"
        title="Product prototype — the design solution"
        subtitle="A working, clickable prototype of the product itself: one screen per mapped pain, realistic mock data, and live interactions (create, update, search) that persist in your browser. This is what you put in front of users to validate the solution — the landing page below is just how you invite them."
      >
        <div className="flex items-center gap-2 flex-wrap">
          {busy === 'prototype' ? (
            <BusyRow label={`Building prototype… ${liveText.length.toLocaleString()} chars`} hasOutput={!!liveText} onStop={() => abortRef.current?.abort()} />
          ) : (
            <GenerateButton
              onClick={generatePrototype}
              label="product prototype"
              regenerate={!!prototype}
              disabled={anyBusy}
              gradient="linear-gradient(135deg, rgba(139,92,246,0.9) 0%, rgba(99,102,241,0.9) 100%)"
            />
          )}
          {prototype?.html && busy !== 'prototype' && (
            <>
              <button
                onClick={() => previewHtml(prototype.html)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: 'rgba(255,255,255,0.55)', border: '1px solid var(--color-border-subtle)' }}
              >
                <ExternalLink size={11} /> Open prototype
              </button>
              <button
                onClick={() => downloadHtml(prototype.html, `${slugify(idea)}-product-prototype.html`)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: 'rgba(255,255,255,0.55)', border: '1px solid var(--color-border-subtle)' }}
              >
                <Download size={11} /> Download
              </button>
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
        iconColor="text-teal-400/60"
        title="Landing page"
        subtitle="A single self-contained HTML file: hero pitch, three pain→solution blocks from the pain map, a waitlist form (localStorage capture + email fallback — real hosting is your next step), and a footer."
      >
        <div className="flex items-center gap-2 flex-wrap">
          {busy === 'landing' ? (
            <BusyRow label={`Writing HTML… ${liveText.length.toLocaleString()} chars`} hasOutput={!!liveText} onStop={() => abortRef.current?.abort()} />
          ) : (
            <GenerateButton
              onClick={generateLanding}
              label="landing page"
              regenerate={!!landing}
              disabled={anyBusy}
              gradient="linear-gradient(135deg, rgba(20,184,166,0.9) 0%, rgba(6,182,212,0.9) 100%)"
            />
          )}
          {landing?.html && busy !== 'landing' && (
            <>
              <button
                onClick={previewLanding}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: 'rgba(255,255,255,0.55)', border: '1px solid var(--color-border-subtle)' }}
              >
                <ExternalLink size={11} /> Preview
              </button>
              <button
                onClick={downloadLanding}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
                style={{ color: 'rgba(255,255,255,0.55)', border: '1px solid var(--color-border-subtle)' }}
              >
                <Download size={11} /> Download
              </button>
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

      {/* ── 2. Launch checklist → FlowTask ── */}
      <ArtifactCard
        icon={ListChecks}
        iconColor="text-indigo-400/60"
        title={POINTZERO ? 'Launch checklist' : 'Launch checklist → FlowTask'}
        subtitle={POINTZERO
          ? `${checklist.length} launch steps derived from the sprint's 30-day plan plus standard launch moves. Copy them into whatever you track work in. No AI involved.`
          : `${checklist.length} launch steps derived from the sprint's 30-day plan plus standard launch moves — created as manual FlowTask tasks prefixed with the idea name. No AI involved.`}
      >
        <div className="flex items-center gap-2 flex-wrap">
          {POINTZERO ? null : busy === 'tasks' ? (
            <BusyRow label="Creating tasks in FlowTask…" hasOutput />
          ) : (
            <button
              onClick={createTasks}
              disabled={anyBusy}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px] disabled:opacity-40 disabled:hover:translate-y-0"
              style={{ background: 'linear-gradient(135deg, rgba(99,102,241,0.85) 0%, rgba(168,85,247,0.85) 100%)', color: '#fff', border: '1px solid rgba(255,255,255,0.18)' }}
            >
              <ListChecks size={12} aria-hidden="true" />
              {tasksDone ? 'Create tasks again' : `Create ${checklist.length} tasks in FlowTask`}
            </button>
          )}
          <button
            onClick={() => setChecklistOpen((v) => !v)}
            className="flex items-center gap-1 text-[11px] text-white/35 hover:text-white/60 transition-colors"
          >
            {checklistOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            {checklistOpen ? 'Hide steps' : 'Show steps'}
          </button>
          <CopyButton getText={() => checklistToText(item, checklist)} label="Copy checklist" />
        </div>

        {!POINTZERO && taskFailure && (
          <div className="rounded-lg p-3 mt-3" style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)' }}>
            <div className="text-[11px] font-semibold text-amber-400/80 mb-1">
              Tasks were not created — FlowTask is unreachable
            </div>
            <div className="text-[11px] text-white/45 leading-relaxed">
              {taskFailure.created > 0
                ? `${taskFailure.created} of ${taskFailure.total} tasks were created before the failure`
                : 'No tasks were created'}
              {' '}({taskFailure.error}). Check that the FlowMap daemon is running, then try again — or copy the checklist above and work from it directly.
            </div>
          </div>
        )}

        {checklistOpen && (
          <ol className="mt-3 space-y-2">
            {checklist.map((s, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[12px]">
                <span className="text-[10px] font-bold text-indigo-300/60 tabular-nums flex-shrink-0 mt-0.5 w-4">{i + 1}</span>
                <div className="min-w-0">
                  <span className="text-white/70">{s.title}</span>
                  <div className="text-[11px] text-white/35 leading-relaxed mt-0.5">{s.description}</div>
                </div>
              </li>
            ))}
          </ol>
        )}

        {!POINTZERO && tasksDone && !taskFailure && (
          <SavedNote>
            {tasksDone.tasksCreated} task{tasksDone.tasksCreated === 1 ? '' : 's'} created in FlowTask ({fmtWhen(tasksDone.generatedAt)}).{' '}
            <Link to="/flowtask" className="underline hover:text-teal-300 transition-colors">Open FlowTask</Link>
          </SavedNote>
        )}
      </ArtifactCard>

      {/* ── 3. Experiment plan ── */}
      <ArtifactCard
        icon={FlaskConical}
        iconColor="text-violet-400/60"
        title="Experiment plan"
        subtitle="The three cheapest tests that could kill (or validate) this idea — built from the sprint's assumptions and the scorecard's most uncertain area, each with a success metric and a kill criterion."
      >
        <div className="flex items-center gap-2 flex-wrap">
          {busy === 'experiments' ? (
            <BusyRow label="Designing experiments…" hasOutput={!!liveText} onStop={() => abortRef.current?.abort()} />
          ) : (
            <GenerateButton
              onClick={generateExperiments}
              label="experiment plan"
              regenerate={!!experiments}
              disabled={anyBusy}
              gradient="linear-gradient(135deg, rgba(139,92,246,0.9) 0%, rgba(168,85,247,0.9) 100%)"
            />
          )}
          {experiments?.markdown && busy !== 'experiments' && (
            <CopyButton getText={() => experiments.markdown} label="Copy plan" />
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
        iconColor="text-amber-400/60"
        title="One-pager"
        subtitle="A shareable markdown summary assembled directly from the sprint: pitch, verdict and rationale, evidence, riskiest assumptions, and next steps. No AI involved — it says exactly what the sprint found."
      >
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={assembleOnePager}
            disabled={anyBusy}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold shadow-md transition-transform hover:-translate-y-[1px] disabled:opacity-40 disabled:hover:translate-y-0"
            style={{ background: 'linear-gradient(135deg, rgba(245,158,11,0.75) 0%, rgba(217,119,6,0.75) 100%)', color: '#fff', border: '1px solid rgba(255,255,255,0.18)' }}
          >
            <FileText size={12} aria-hidden="true" />
            {onePager ? 'Reassemble one-pager' : 'Assemble one-pager'}
          </button>
          {onePager?.markdown && (
            <CopyButton getText={() => onePager.markdown} label="Copy one-pager" />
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
      <p className="text-[10px] text-white/20 leading-relaxed">
        The kit (what was generated, when, and the generated content) is saved with this sprint on the daemon,
        and cached in this browser.
        {!POINTZERO && ' The generated documents are also filed in the Knowledge store and sync like any other document.'}
      </p>
    </div>
  )
}
