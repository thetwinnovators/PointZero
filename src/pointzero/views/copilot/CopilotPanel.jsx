// src/pointzero/views/copilot/CopilotPanel.jsx — PointZero Copilot (PRD §9).
//
// A right-hand panel beside the page (the page narrows to make room), opened
// from the header or with Ctrl/Cmd+K, on every page. Below 1024 px it
// becomes a drawer over the page (PRD §7.8). It acts only through the host the open page registered (host.js),
// through the action registry (actions.js), so its changes take the path a
// person's click takes and the guardrails hold. Every proposal, apply,
// discard, undo and refusal goes to the audit log. In a sprint, the
// conversation is kept on the sprint (copilotHistory, last 50 messages).

import AnswerFeedback from './AnswerFeedback.jsx'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { X, Send, Square, Info, OctagonX } from 'lucide-react'
import HelpBrowser from '../help/HelpBrowser.jsx'
import ProjectAudit from './ProjectAudit.jsx'
import CommentsTab from '../comments/CommentsTab.jsx'
import { threadsOf } from '../../core/comments.js'
import DictateButton from '../../ui/DictateButton.jsx'
import DoItPanel from './DoItPanel.jsx'
import { subscribeDoIt, startDoIt, startContinue, stopDoIt } from './doitStore.js'
import { IN_CONTROL } from '../../core/copilot/doit.js'
import Button from '../../design/components/Button.jsx'
import { TabList } from '../../design/components/Tabs.jsx'
import DraftCard from './DraftCard.jsx'
import ImageViewer from './ImageViewer.jsx'
import { subscribeCopilotHost, subscribePanel, setPanelOpen, setPanelTab, takePending, getCopilotHost } from '../../core/copilot/host.js'
import { showMe } from './guideStore.js'
import { Crosshair } from 'lucide-react'
import { LogoMark } from '../../design/components/Logo.jsx'
import { respond, SOURCES, COMMANDS, flagUnsourced } from '../../core/copilot/engine.js'
import ReplyBody from '../../ui/chat/ReplyBody.jsx'
import { AgentHeader, UserMessage, BasedOn, ReplyNotice, CopyReply } from './MessageParts.jsx'
import { plainError } from './messageText.js'
import { applyAction, undoAction, planAction } from '../../core/copilot/actions.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { auditCopilot, retrieveAttachments, setAttachmentPermission, generateImages } from '../../core/api.js'
import { loadImageSettings } from '../../core/imageGen.js'
import { safeExternalUrl } from '../../ui/safeUrl.js'
import { TextLink } from '../../design/components/TextLink.jsx'
import { manifest } from '../../manifest/index.js'
import { quickReplies } from '../../core/copilot/quickReplies.js'
import { activePageActions, runPageAction } from '../../design/components/pageAgent.js'

/** The open page's title and the line under it (PhaseHeader), so .0 knows which page it is on. */
function pageHeading() {
  const h = document.querySelector('h2.text-h1')
  const about = h?.nextElementSibling?.tagName === 'P' ? h.nextElementSibling.textContent : ''
  return { pageName: h?.textContent ?? '', pageAbout: String(about ?? '').trim() }
}


const ROUTES = { ideas: '/ideas', home: '/', settings: '/settings', help: '/help', review: '/review' }

/** Controls an answer mentions, as Show me buttons (SM-1): explicit targets, then referenced controls. */
function showMeTargets(m) {
  const explicit = (m.showme ?? []).map((t) => ({ ...t, label: manifest.components.find((c) => c.id === t.anchor)?.label ?? t.anchor }))
  const fromRefs = (m.refs ?? []).filter((id) => !explicit.some((t) => t.anchor === id))
    .map((id) => manifest.components.find((c) => c.id === id)).filter(Boolean)
    .map((c) => ({ anchor: c.id, entity: null, label: c.label }))
  // One button per label: two controls can share a name ("Where it came from").
  const seen = new Set()
  return [...explicit, ...fromRefs].filter((t) => !seen.has(t.label) && seen.add(t.label)).slice(0, 4)
}
let seq = 0
const newId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`

/** How long the panel takes to slide out (base.css, pz-drawer-out / pz-dock-out). */
const EXIT_MS = 360
const animates = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function CopilotPanel() {
  const routerNavigate = useNavigate()
  const { pathname } = useLocation()
  const [host, setHost] = useState(null)
  const [open, setOpen] = useState(false)
  const [localMessages, setLocalMessages] = useState([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [streaming, setStreaming] = useState('')
  // What has streamed so far, kept for Stop (the partial answer stays; user, 2026-12-09).
  const partialRef = useRef('')
  // One polite announcement at a time, outside the message list (never per token).
  const [announce, setAnnounce] = useState('')
  const abortRef = useRef(null)
  const listRef = useRef(null)
  const asideRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => subscribeCopilotHost(setHost), [])
  // The panel stays in the page while it slides out, then leaves. Without
  // motion (reduced motion, or no layout engine) it leaves at once.
  const [shown, setShown] = useState(false)
  const exitTimer = useRef(null)
  const [tab, setTab] = useState('copilot')
  useEffect(() => {
    const off = subscribePanel((p) => {
      clearTimeout(exitTimer.current)
      setOpen(p.open)
      setTab(p.tab ?? 'copilot')
      if (p.open) setShown(true)
      else if (!animates()) setShown(false)
      else exitTimer.current = setTimeout(() => setShown(false), EXIT_MS)
    })
    return () => { clearTimeout(exitTimer.current); off?.() }
  }, [])
  const [inControl, setInControl] = useState(false)
  useEffect(() => subscribeDoIt((d) => setInControl(!!d.session && IN_CONTROL.has(d.session.state))), [])

  // Ctrl/Cmd+K is handled with the other shortcuts in GuideLayer.jsx.

  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 0) }, [open])

  // Image generation (generate_image): whether it is set up and where prompts go.
  // Read again each time the panel opens, so a change in Settings applies.
  const [imagesEnv, setImagesEnv] = useState(undefined)
  useEffect(() => { if (open) loadImageSettings().then(setImagesEnv) }, [open])
  const genRef = useRef(null)
  // The card being generated now; a card saved as running without it (a reload mid-run) shows as not yet generated.
  const [runningKey, setRunningKey] = useState(null)
  // The image viewer: the set it shows, which one, and the card it came from.
  const [viewer, setViewer] = useState(null)

  const sprintId = host?.kind === 'sprint' ? host.latest()?.id : null
  const messages = useMemo(() => (host?.kind === 'sprint' ? (host.latest()?.copilotHistory ?? []) : localMessages), [host, localMessages, host?.item]) // eslint-disable-line react-hooks/exhaustive-deps

  // Saving and sending read the host from host.js, not from this render: a
  // message can arrive (Improve with Copilot) before the panel has re-rendered
  // with the page that just registered, and must still act on that page.
  const store = useCallback(async (next) => {
    const trimmed = next.slice(-50)
    const live = getCopilotHost()
    if (live?.kind === 'sprint') await live.saveHistory(trimmed)
    else setLocalMessages(trimmed)
  }, [])

  const adapter = useMemo(() => host ?? {
    item: null, latest: () => null, env: {},
    navigate: (to) => ROUTES[to] && routerNavigate(ROUTES[to]),
  }, [host, routerNavigate])

  const navigateAnywhere = useCallback((to, args) => {
    if (ROUTES[to]) { routerNavigate(ROUTES[to]); return }
    adapter.navigate?.(to, args)
  }, [adapter, routerNavigate])

  const audit = useCallback((action, outcome, args, detail) => { auditCopilot({ sprintId, action, outcome, args, detail }) }, [sprintId])

  // opts: { quiet } re-asks without repeating the question (after "Allow me
  // to read …?"); { allowOnce: [fileId] } or { noFiles } answer that question.
  const send = useCallback(async (text, opts = {}) => {
    const t = String(text ?? '').trim()
    const live = getCopilotHost()
    const ad = live ?? adapter
    const liveId = live?.kind === 'sprint' ? live.latest()?.id ?? null : null
    // `opts.lead`: a ready answer shown first, while the model writes (Explain this).
    const lead = opts.lead ? [{ id: newId(), at: new Date().toISOString(), ...opts.lead }] : []
    const base = [...(live?.kind === 'sprint' ? (live.latest()?.copilotHistory ?? []) : messages), ...lead]
    if (!t || busy) { if (lead.length) await store(base); return }
    if (!opts.quiet) setInput('')
    const log = (action, outcome, args, detail) => auditCopilot({ sprintId: liveId, action, outcome, args, detail })
    let list = opts.quiet ? [...base] : [...base, { id: newId(), role: 'user', text: t, at: new Date().toISOString() }]
    await store(list)
    setBusy(true); setStreaming(''); partialRef.current = ''; setAnnounce('.0 is writing')
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      const out = await respond({
        text: t, item: ad.latest?.() ?? null, phase: live?.phase, manifest, page: window.location.pathname,
        env: {
          ...(ad.env ?? {}), images: imagesEnv, composer: live?.kind === 'composer' ? live.composer() : undefined,
          // What the page's .0 button can do, and the page's title, so a typed request can run it.
          pageActions: activePageActions(), ...pageHeading(),
          files: liveId ? { retrieve: (q, o) => retrieveAttachments(liveId, q, o) } : undefined,
        },
        chat: (m, o) => streamChat(m, { ...o, signal: ctrl.signal }), numCtx: OLLAMA_CONFIG.numCtx,
        history: list.slice(-6), onToken: (s) => { partialRef.current = s; setStreaming(s) }, signal: ctrl.signal,
        allowOnce: opts.allowOnce, noFiles: opts.noFiles,
      })
      // Run the page's own action, as a click on its .0 button would (pageIntent.js).
      if (out.runPageAction && !runPageAction(out.runPageAction.id, routerNavigate)) {
        out.text = `“${out.runPageAction.label}” is no longer on this page, so nothing ran.`
      }
      if (out.runPageAction) log('pageAction', 'applied', { label: out.runPageAction.label })
      const msg = {
        id: newId(), role: 'copilot', text: out.text, source: out.source, refs: out.refs, at: new Date().toISOString(),
        drafts: out.proposals.map((plan) => ({ plan, status: 'proposed' })), refusals: out.refusals,
        ...(out.askFiles ? { askFiles: out.askFiles, question: out.question } : {}),
        ...(out.citations?.length ? { citations: out.citations } : {}),
        ...(out.showme?.length ? { showme: out.showme } : {}),
        ...(out.links?.length ? { links: out.links } : {}),
        ...(out.choices?.length ? { choices: out.choices } : {}),
      }
      if (out.doit?.continue) startContinue({ request: out.doit.request })
      else if (out.doit) startDoIt({ request: out.doit.request, research: live?.kind === 'composer' ? live.composer().research : undefined })
      for (const p of out.proposals) log(p.action, 'proposed', p.args)
      for (const r of out.refusals) log(r.action || 'unknown', 'refused', null, r.reason)
      list = [...list, msg]
      setAnnounce('.0 replied')
    } catch (e) {
      const at = new Date().toISOString()
      if (ctrl.signal.aborted) {
        // Stop keeps what had arrived, without the action block, and still flags an unsourced "validated".
        const partial = partialRef.current.replace(/```action[\s\S]*$/i, '').trim()
        list = [...list, { id: newId(), role: 'copilot', text: partial ? flagUnsourced(partial) : '', source: partial ? 'model' : 'none', stopped: true, question: t, at }]
        setAnnounce('Stopped')
      } else {
        // A plain reason, never the raw error text.
        list = [...list, { id: newId(), role: 'copilot', text: '', error: plainError(e), source: 'none', question: t, at }]
        setAnnounce('.0 could not answer')
      }
    } finally {
      setBusy(false); setStreaming(''); abortRef.current = null
      await store(list)
    }
  }, [busy, messages, store, adapter, imagesEnv])

  /** "Allow me to read …?" (AT-4): once, always for this file, or no. */
  const answerFiles = useCallback(async (m, choice) => {
    const ids = (m.askFiles ?? []).map((f) => f.id)
    const current = host?.kind === 'sprint' ? (host.latest()?.copilotHistory ?? []) : localMessages
    await store(current.map((x) => (x.id === m.id ? { ...x, filesAnswered: choice } : x)))
    if (choice === 'always') {
      for (const id of ids) await setAttachmentPermission(sprintId, id, 'read').catch(() => null)
      send(m.question, { quiet: true })
    } else if (choice === 'once') send(m.question, { quiet: true, allowOnce: ids })
    else send(m.question, { quiet: true, noFiles: true })
  }, [host, localMessages, store, send, sprintId])

  // Inline assist buttons (askCopilot) hand the panel a message to send.
  // Inline buttons and Explain this hand the panel a question (to send) or a
  // ready answer (to add as it is).
  useEffect(() => subscribePanel(() => {
    const p = takePending()
    if (!p) return
    if (p.message) {
      const current = host?.kind === 'sprint' ? (host.latest()?.copilotHistory ?? []) : localMessages
      store([...current, { id: newId(), at: new Date().toISOString(), ...p.message }])
    } else send(p.text, p.opts ?? {})
  }), [send, store, host, localMessages])

  useEffect(() => { listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight }) }, [messages.length, streaming])

  async function updateDraft(msgId, i, patch) {
    const current = host?.kind === 'sprint' ? (host.latest()?.copilotHistory ?? []) : localMessages
    await store(current.map((m) => (m.id === msgId ? { ...m, drafts: m.drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)) } : m)))
  }

  /**
   * Generate is its own approval. While images are made the card shows a
   * Cancel button; a failure or a cancel leaves the card open to edit the
   * prompt and try again. The images go to the chat only.
   */
  async function generate(msgId, i, plan) {
    const ctrl = new AbortController()
    genRef.current = ctrl
    setRunningKey(`${msgId}-${i}`)
    await updateDraft(msgId, i, { status: 'running', message: null, plan })
    const target = { ...adapter, env: { ...(adapter.env ?? {}), images: imagesEnv }, generateImages: (body) => generateImages(body, ctrl.signal) }
    let r
    try { r = await applyAction(target, plan) } catch (e) {
      r = ctrl.signal.aborted
        ? { ok: false, cancelled: true, message: 'Cancelled. Images that were not made do not count against today’s limit.' }
        : { ok: false, message: String(e?.message ?? e) }
    } finally { genRef.current = null; setRunningKey(null) }
    audit(plan.action, r.ok ? 'applied' : r.cancelled ? 'cancelled' : 'failed', plan.args, r.message)
    await updateDraft(msgId, i, r.ok
      ? { status: 'applied', message: r.message, images: r.images, plan }
      : { status: 'proposed', message: r.message, plan })
  }

  /** A saved image's new metadata goes back to the card, so it shows as saved. */
  async function imageSaved(meta) {
    setViewer((v) => (v ? { ...v, images: v.images.map((x) => (x.id === meta.id ? meta : x)) } : v))
    const current = host?.kind === 'sprint' ? (host.latest()?.copilotHistory ?? []) : localMessages
    await store(current.map((m) => ({ ...m, drafts: m.drafts?.map((d) => (d.images?.some((x) => x.id === meta.id) ? { ...d, images: d.images.map((x) => (x.id === meta.id ? meta : x)) } : d)) })))
  }

  /**
   * Regenerate and Edit prompt: a new Generate card with the same request,
   * which again needs Generate (Edit prompt opens it ready to edit).
   */
  async function imageAgain(plan, image, editing) {
    setViewer(null)
    const r = planAction(adapter.latest?.() ?? null, { action: 'generateImage', args: { ...plan.args, prompt: image.prompt } }, { ...(adapter.env ?? {}), images: imagesEnv })
    if (!r.ok) return
    audit(r.plan.action, 'proposed', r.plan.args)
    const current = host?.kind === 'sprint' ? (host.latest()?.copilotHistory ?? []) : localMessages
    await store([...current, {
      id: newId(), role: 'copilot', at: new Date().toISOString(), source: 'none', refusals: [],
      text: editing ? 'Edit the prompt, then Generate.' : 'The same prompt again. Generate makes a new set.',
      drafts: [{ plan: r.plan, status: 'proposed', ...(editing ? { editing: true } : {}) }],
    }])
  }

  async function apply(msgId, i, plan) {
    if (plan.action === 'generateImage') return generate(msgId, i, plan)
    const target = plan.action === 'navigate' ? { ...adapter, navigate: navigateAnywhere } : adapter
    const r = await applyAction(target, plan).catch((e) => ({ ok: false, message: String(e?.message ?? e) }))
    audit(plan.action, r.ok ? 'applied' : 'failed', plan.args, r.message)
    await updateDraft(msgId, i, { status: r.ok ? 'applied' : 'failed', message: r.message, undo: r.undo ?? null, plan })
  }

  async function discard(msgId, i, plan) {
    audit(plan.action, 'discarded', plan.args)
    await updateDraft(msgId, i, { status: 'discarded' })
  }

  async function undo(msgId, i, d) {
    const r = await undoAction(adapter, d.undo)
    audit(d.plan.action, r.ok ? 'undone' : 'failed', d.undo?.args, r.message)
    await updateDraft(msgId, i, { status: r.ok ? 'undone' : d.status, message: r.message })
  }

  // Beside the page, the window fills exactly the space below where it
  // starts (under the header, and under the What's new banner until you scroll
  // past it), so the message box stays on screen as the window's footer.
  useEffect(() => {
    if (!open && !shown) return undefined
    const el = asideRef.current
    if (!el) return undefined
    let raf = 0
    const fit = () => {
      raf = 0
      if (window.innerWidth < 1024) { el.style.height = ''; return }
      const top = Math.max(0, el.getBoundingClientRect().top)
      el.style.height = `${Math.round(window.innerHeight - top)}px`
    }
    const later = () => { if (!raf) raf = requestAnimationFrame(fit) }
    fit()
    window.addEventListener('scroll', later, { passive: true })
    window.addEventListener('resize', later)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later)
    ro?.observe(document.body)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', later); window.removeEventListener('resize', later); ro?.disconnect() }
  }, [open, shown])

  // Stable, so finished replies keep their rendering while a new one streams.
  const openCitation = useCallback((c) => routerNavigate(`/sprints/${sprintId}?phase=frame&part=files&file=${c.attachmentId}&p=${c.n}`), [routerNavigate, sprintId])

  if (!open && !shown) return null
  // From the last answer, the project and what you already asked (user, 2026-12-06).
  const inProject = host?.kind === 'sprint' || host?.kind === 'client'
  const openComments = inProject ? threadsOf(host.commentsItem?.()).filter((t) => t.status === 'open').length : 0
  const quick = quickReplies({ kind: host?.kind ?? null, phase: host?.phase ?? null, item: host?.kind === 'sprint' ? host.latest?.() : null, messages, running: busy,
    path: pathname, statement: host?.kind === 'composer' ? host.composer?.()?.problemStatement ?? '' : '' })

  return (
    <aside
      ref={asideRef}
      aria-label=".0"
      data-pz-id="copilot.panel"
      data-state={open ? 'open' : 'closed'}
      inert={!open || undefined}
      className="pz-panel fixed bottom-0 right-0 top-0 z-40 flex w-full max-w-[420px] flex-col overflow-hidden border-l border-line bg-page shadow-raised lg:sticky lg:bottom-auto lg:right-auto lg:z-10 lg:h-screen lg:w-[400px] lg:max-w-none lg:flex-shrink-0 lg:flex-row lg:justify-end"
      onKeyDown={(e) => { if (e.key === 'Escape' && !busy && !inControl) setPanelOpen(false) }}
    >
      {/* Fixed width beside the page, so the content slides rather than squeezes while the panel grows. */}
      <div className="pz-panel-body flex min-h-0 w-full flex-1 flex-col lg:w-[400px] lg:flex-none">
      {/* Tabs (user, 2026-12-02): Ask .0 and Help, always there, in grey; the
          project's own, Audit and Comments, tinted and set apart (user, 2026-12-09). */}
      <header className="flex items-end gap-1 border-b border-line px-3 pt-3">
        {/* The row's own rule sits on the header's (-mb-px), so there is one line. */}
        <TabList pzId="copilot.tab" label=".0 window" look="folder" className="-mb-px border-b-0"
          value={tab} onChange={setPanelTab}
          idFor={(id) => `panel-tab-${id}`} panelFor={(id) => `panel-${id}`}
          tabs={[
            // "Ask" and then the .0 mark (user, 2026-12-09: "Update to Ask .0"); the full name on hover.
            { id: 'copilot', label: 'Ask .0', title: 'Interactive Research Agent', content: <><span>Ask</span><LogoMark size={16} className="ml-1" /></> },
            { id: 'help', label: 'Help' },
            // Only inside a project (user, 2026-12-06); short names so all four fit the panel.
            ...(inProject ? [
              { id: 'audit', label: 'Project activities', content: 'Activities', tone: 'project', note: 'this project' },
              { id: 'comments', label: 'Comments', tone: 'project', note: 'this project', count: openComments || null },
            ] : []),
          ]} />
        <Button pzId="copilot.close" variant="tertiary" size="icon" icon={X} aria-label="Close .0" onClick={() => setPanelOpen(false)} className="mb-1 ml-auto shrink-0" disabled={inControl} title={inControl ? 'End Do it for me first.' : undefined} />
      </header>
      {tab === 'help' ? (
        <div role="tabpanel" id="panel-help" aria-labelledby="panel-tab-help" className="flex-1 overflow-y-auto px-4 py-3">
          <HelpBrowser />
        </div>
      ) : tab === 'audit' && inProject ? (
        <div role="tabpanel" id="panel-audit" aria-labelledby="panel-tab-audit" className="flex-1 overflow-y-auto px-4 py-3">
          <ProjectAudit host={host} />
        </div>
      ) : tab === 'comments' && inProject ? (
        <div role="tabpanel" id="panel-comments" aria-labelledby="panel-tab-comments" className="flex-1 overflow-y-auto px-4 py-3">
          <CommentsTab host={host} />
        </div>
      ) : (
      <div role="tabpanel" id="panel-copilot" aria-labelledby="panel-tab-copilot" className="flex min-h-0 flex-1 flex-col">
      {(host?.kind === 'sprint' || host?.kind === 'client' || host?.kind === 'composer') && (
        <p className="border-b border-line px-4 py-1.5 text-caption font-normal text-ink-soft">Working on {host.kind !== 'composer' ? `“${host.latest()?.title}”` : 'the new project'}</p>
      )}
      {inControl && (
        <div data-pz-control-ui="" className="flex justify-center border-b border-line px-4 py-2">
          <Button pzId="doit.end" variant="secondary" size="sm" icon={OctagonX} onClick={() => stopDoIt('button')} className="[&>svg]:text-drop-accent">End Do it for me</Button>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-subtle/60 px-4 py-3">
        {messages.length === 0 && (
          <div className="flex flex-col gap-2 text-body text-ink">
            <p>Ask how to do something, why the verdict is what it is, or have .0 draft text for you to review. It never sets the score or the verdict, and nothing changes until you apply it.</p>
            <p className="text-caption font-normal">Commands: {COMMANDS.map((c) => c.cmd).join(' ')}</p>
          </div>
        )}
        {messages.map((m, idx) => {
          // Labels on the first message of a run from the same side only (user, 2026-12-09).
          const prev = messages[idx - 1]
          const first = !prev || (prev.role === 'user') !== (m.role === 'user')
          if (m.role === 'user') return <UserMessage key={m.id} m={m} first={first} />
          const question = m.question ?? messages.slice(0, idx).reverse().find((x) => x.role === 'user')?.text
          return (
          <div key={m.id} className={`flex flex-col gap-2 ${first ? 'mt-3 first:mt-0' : ''}`}>
            {first && <AgentHeader at={m.at} text={m.text} />}
            {m.text && <ReplyBody text={m.text} citations={m.citations} onCitation={openCitation} />}
            {(m.links ?? []).length > 0 && (
              <ol className="flex flex-col gap-2" aria-label="Research sources">
                {m.links.map((l, i) => {
                  const href = safeExternalUrl(l.url)
                  return (
                    <li key={`${i}-${l.url}`} className="flex flex-col gap-0.5">
                      {href
                        ? <TextLink pzId="copilot.source-link" href={href} data-pz-entity-id={href} className="text-body">{l.title}</TextLink>
                        : <span className="text-body text-ink">{l.title}</span>}
                      {l.url && <span className="break-all text-caption font-normal text-ink-soft">{l.url}</span>}
                      {l.meta && <span className="text-caption font-normal text-ink-soft">{l.meta}</span>}
                    </li>
                  )
                })}
              </ol>
            )}
            <BasedOn citations={m.citations} onOpen={openCitation} />
            <ReplyNotice m={{ ...m, question }} busy={busy} onRetry={() => send(question, { quiet: true })} onSettings={() => navigateAnywhere('settings')} />
            {((m.source && SOURCES[m.source]) || (!first && m.text)) && (
              <div className="flex items-center gap-2">
                {m.source && SOURCES[m.source] && <p className="flex items-center gap-1 text-caption font-normal text-ink-soft"><Info size={12} strokeWidth={1.5} aria-hidden="true" />{SOURCES[m.source]}</p>}
                {!first && m.text && <span className="ml-auto"><CopyReply text={m.text} /></span>}
              </div>
            )}
            {m.text && !m.askFiles && !m.stopped && ['manifest', 'code', 'model', 'files'].includes(m.source) && <AnswerFeedback message={m} sprintId={sprintId} />}
            {showMeTargets(m).length > 0 && (
              <div className="flex flex-wrap gap-1">
                {showMeTargets(m).map((t) => (
                  <button key={`${t.anchor}|${t.entity ?? ''}`} type="button" data-pz-id="copilot.show-me" data-pz-entity-id={t.anchor}
                    onClick={() => showMe(t.anchor, { entity: t.entity })}
                    className="inline-flex h-7 items-center gap-1 rounded-sm border border-copilot/30 px-2 text-caption text-ink-soft hover:bg-copilot-tint">
                    <Crosshair size={12} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />Show me: {t.label}
                  </button>
                ))}
              </div>
            )}
            {(m.drafts ?? []).map((d, i) => (
              <DraftCard
                key={`${m.id}-${i}`} plan={d.plan} status={d.status === 'running' && runningKey !== `${m.id}-${i}` ? 'proposed' : d.status} message={d.message}
                onApply={(plan) => apply(m.id, i, plan)} onDiscard={() => discard(m.id, i, d.plan)}
                onUndo={d.undo ? () => undo(m.id, i, d) : null}
                onCancel={d.status === 'running' ? () => genRef.current?.abort() : null}
                images={d.images} initialEditing={!!d.editing}
                onOpenImage={d.images?.length ? (index) => setViewer({ images: d.images, index, plan: d.plan }) : null}
              />
            ))}
            {(m.refusals ?? []).map((r, i) => <p key={i} className="rounded-md border border-line bg-subtle px-3 py-2 text-caption font-normal text-ink-soft">Not done: {r.reason}</p>)}
            {m.askFiles && !m.filesAnswered && (
              <div className="flex flex-wrap gap-1">
                <Button pzId="copilot.files.allow-once" variant="secondary" size="sm" disabled={busy} onClick={() => answerFiles(m, 'once')}>Allow once</Button>
                <Button pzId="copilot.files.allow-always" variant="tertiary" size="sm" disabled={busy} onClick={() => answerFiles(m, 'always')}>Allow always for {m.askFiles.length === 1 ? 'this file' : 'these files'}</Button>
                <Button pzId="copilot.files.decline" variant="tertiary" size="sm" disabled={busy} onClick={() => answerFiles(m, 'no')}>No</Button>
              </div>
            )}
            {m.filesAnswered && <p className="text-caption font-normal text-ink-soft">{m.filesAnswered === 'no' ? 'You said no; answered without the file.' : m.filesAnswered === 'once' ? 'Allowed once.' : 'Allowed always for this file.'}</p>}
          </div>
          )
        })}
        {busy && (
          // The list follows the answer as it streams; the bar shows it is still coming (user, 2026-12-02).
          // Finished blocks render; the one arriving shows as typed until its markup is complete.
          <div className={`flex flex-col gap-2 ${messages.at(-1)?.role !== 'copilot' ? 'mt-3 first:mt-0' : ''}`} aria-busy="true">
            {messages.at(-1)?.role !== 'copilot' && <AgentHeader writing />}
            {streaming ? <ReplyBody text={streaming} streaming /> : <p className="text-body text-ink-soft">Thinking…</p>}
            <div className="h-1 overflow-hidden rounded-xs bg-line" aria-hidden="true"><div className="pz-progress-bar h-full rounded-xs bg-copilot" /></div>
          </div>
        )}
        {/* Do it for me sits in the conversation, after what came before (user, 2026-12-02). */}
        <DoItPanel />
      </div>

      <div className="flex flex-col gap-3 border-t border-line bg-page px-4 py-4">
        <div className="flex flex-wrap gap-2">
          {/* Whole questions for this page (user, 2026-12-06); a chip may send the command it stands for. */}
          {quick.map((q) => (
            <button key={q.send} type="button" data-pz-id="copilot.quick" data-pz-entity-id={q.send} disabled={busy} onClick={() => send(q.send)}
              title={q.send !== q.label ? `Sends ${q.send}` : undefined}
              className="min-h-8 rounded-pill border border-copilot bg-page px-3 py-1 text-left text-caption text-ink transition-colors duration-150 hover:bg-copilot-tint disabled:opacity-60">{q.label}</button>
          ))}
        </div>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(input) }}>
          <label htmlFor="copilot-input" className="sr-only">Message .0</label>
          {/* The box holds the message and, bottom right, Dictate (user, 2026-12-05, mockup). */}
          <div className="flex min-w-0 flex-1 flex-col rounded-xs border border-line-field bg-page focus-within:border-primary focus-within:ring-2 focus-within:ring-focus">
          <textarea
            id="copilot-input" ref={inputRef} data-pz-id="copilot.input" rows={2} value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
            placeholder="Ask, or type / for commands"
            className="min-h-9 w-full resize-none bg-transparent px-3 pt-2 text-body text-ink outline-none"
          />
          <div className="flex justify-end px-2 pb-1">
            <DictateButton pzId="copilot.dictate" name="Dictate a message to .0" disabled={busy}
              onText={(t) => { setInput((v) => (v.trim() ? `${v.trimEnd()} ${t}` : t)); inputRef.current?.focus() }} />
          </div>
          </div>
          {busy
            ? <Button pzId="copilot.stop" variant="destructive" size="icon" icon={Square} aria-label="Stop" onClick={() => abortRef.current?.abort()} className="h-12! w-12! rounded-xs!" />
            : <Button pzId="copilot.send" type="submit" variant="primary" size="icon" icon={Send} aria-label="Send" disabled={!input.trim()} className="h-12! w-12! rounded-xs! border-transparent! bg-bar! text-page! hover:bg-bar/85!" />}
        </form>
      </div>
      </div>
      )}
      </div>
      {viewer && (
        <ImageViewer images={viewer.images} index={viewer.index} onClose={() => setViewer(null)} onSaved={imageSaved}
          onRegenerate={(img) => imageAgain(viewer.plan, img, false)} onEditPrompt={(img) => imageAgain(viewer.plan, img, true)} />
      )}
    </aside>
  )
}
