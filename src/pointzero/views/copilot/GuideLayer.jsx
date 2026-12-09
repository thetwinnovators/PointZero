// src/pointzero/views/copilot/GuideLayer.jsx — Show me, tours, the right-click
// menu, shortcuts and the shortcut sheet (Copilot update §3, §5).
//
// A layer above the page that never takes clicks except on its own controls.
// Show me finds a control by its anchor; if it is on another page it says so
// and goes there (SM-4); if it sits behind a tab or a closed pillar it opens
// that first; if it cannot be shown it says why (SM-7); if the guide and the
// page disagree it says so, describes the control in words, and logs the
// drift (AW-5). Focus moves to the target, the label is announced, Esc ends
// it (SM-8). The right-click menu appears on described controls, on
// selected text and on any text (to copy it, user 2026-12-04);
// Shift+right-click and text fields keep the browser's menu.

import { openFlag } from '../review/flagStore.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { X, ChevronLeft, ChevronRight, Keyboard } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { subscribeGuide, getGuide, showMe, startTour, tourStep, endGuide, openMenu, closeMenu, openSheet, closeSheet, setNotice, locate, locateNear, waitFor, reducedMotion } from './guideStore.js'
import { getCopilotHost, askCopilot, askCopilotAfter, postToCopilot, togglePanel } from '../../core/copilot/host.js'
import { whereIs, unavailableReason, unavailableFix, explainElement, menuGroups, PAGE_TARGETS, demoFor } from '../../core/copilot/guide.js'
import { matchShortcut, keyLabel, isMac } from '../../core/copilot/shortcuts.js'
import { Segmented } from '../../design/components/Misc.jsx'
import { copyText, textOf } from '../../ui/copyText.js'

/** What "Copy this text" takes: the paragraph, list item, heading or cell under the pointer. */
const COPY_BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, blockquote, pre, figcaption'

// The keys as Mac and Windows name them.
const KEY_NAMES = {
  mac: { Mod: '⌘ Cmd', Shift: '⇧ Shift', Alt: '⌥ Option' },
  win: { Mod: 'Ctrl', Shift: 'Shift', Alt: 'Alt' },
}

/** "Mod+Shift+E" drawn as keys; "G D" as G, then D. The plain words are read out. */
function KeyCaps({ keys, mac }) {
  const names = KEY_NAMES[mac ? 'mac' : 'win']
  const steps = keys.split(' ')
  return (
    <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      <span className="sr-only">{keyLabel(keys, mac)}</span>
      {steps.map((step, i) => (
        <span key={i} aria-hidden="true" className="flex items-center gap-1">
          {i > 0 && <span className="px-0.5 text-caption font-normal text-ink-soft">then</span>}
          {step.split('+').map((k, j) => (
            <span key={j} className="flex items-center gap-1">
              {j > 0 && <span className="text-caption font-normal text-ink-soft">+</span>}
              <kbd className="inline-flex h-7 min-w-7 items-center justify-center rounded-sm border border-b-2 border-ink-muted bg-page px-2 font-data text-caption font-semibold text-heading shadow-card">{names[k] ?? k}</kbd>
            </span>
          ))}
        </span>
      ))}
    </span>
  )
}
import { STAGE_KEYS } from '../../core/stageMeta.js'
import { manifest, lookup } from '../../manifest/index.js'
import { auditCopilot } from '../../core/api.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import HumanCursor from './HumanCursor.jsx'
import { studyBlocks } from '../../core/study.js'

// Show me walks you there (user, 2026-12-02): the cursor glides to the link
// that opens the right page, clicks it, then glides to the control, so you
// learn the way. Steady: each move takes at most this long.
const GUIDE_GLIDE = 900
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** The header link, or sprint tab, that opens a page the guide names. */
function wayTo(target) {
  if (target?.to?.phase) return locate('sprint.stepper.phase', target.to.phase)
  const NAV = { '/': 'shell.nav.new', '/ideas': 'shell.nav.ideas', '/settings': 'shell.settings' }
  return NAV[target?.to?.route] ? locate(NAV[target.to.route]) : null
}
const pointOf = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(28, r.width / 2)), y: Math.round(r.top + Math.min(18, r.height / 2)) } }

const typing = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
/**
 * What a control says and where it sits, read from the page, for Explain this
 * (user, 2026-12-07): its accessible name when it has a fuller one than its
 * text, and the headings of the sections around it, nearest first.
 */
function contextOf(el) {
  if (!el) return { content: '', where: '' }
  const text = ((typeof el.value === 'string' && el.value) || el.innerText || '').trim()
  const named = (el.getAttribute?.('aria-label') ?? '').trim()
  const content = named.length > text.length ? named : text
  const heads = []
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    if (!/^(SECTION|FIGURE|ASIDE|ARTICLE)$/.test(n.tagName)) continue
    const by = n.getAttribute('aria-labelledby')
    const h = (by && document.getElementById(by)?.textContent) || n.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > header h2, :scope > div > h2, :scope > div > h3')?.textContent || n.getAttribute('aria-label') || ''
    const t = h.replace(/\s*\(\d+\)\s*$/, '').replace(/\s+/g, ' ').trim()
    if (t && !heads.includes(t)) heads.push(t)
  }
  return { content, where: heads.slice(0, 3).join(', in ') }
}

const pageTitle = (id) => manifest.pages.find((p) => p.id === id)?.title ?? id

/**
 * What to offer when a control the guide describes is not on screen and no
 * known reason stops it: another page it appears on, Projects when it lives
 * inside a project and none is open, or else asking Agent .0.
 */
function driftFix(c, pathname, inSprint) {
  const pages = c.appearsOn ?? []
  const page = pages.find((p) => PAGE_TARGETS[p]?.route && PAGE_TARGETS[p].route !== pathname)
  if (page) return { label: `Open ${pageTitle(page)}`, route: PAGE_TARGETS[page].route }
  if (!inSprint && pages.some((p) => p.startsWith('page.sprint.') || p.startsWith('page.client.'))) return { label: 'Open Projects', route: '/ideas' }
  return { label: 'Ask Agent .0', ask: `Where do I find “${c.label}”?` }
}

function Spotlight({ rect, label, target, children }) {
  const cardRef = useRef(null)
  // Focus goes to the highlighted control; if it cannot take focus (a
  // panel, a score), to this card, so keyboard users land on Next (SM-8).
  useEffect(() => {
    if (target && document.activeElement !== target) cardRef.current?.focus({ preventScroll: true })
  }, [target])
  if (!rect) return null
  return (
    <>
      <div
        aria-hidden="true"
        className="pz-spotlight-pulse pointer-events-none fixed z-[60] rounded-sm shadow-spotlight outline outline-2 outline-offset-4 outline-copilot"
        style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
      />
      <div
        data-pz-guide
        ref={cardRef}
        tabIndex={-1}
        role="group"
        aria-label={label}
        className="fixed z-[61] flex max-w-sm flex-col gap-2 rounded-md border border-copilot bg-page p-3 shadow-pop"
        style={{ top: Math.min(rect.bottom + 12, window.innerHeight - 180), left: Math.max(8, Math.min(rect.left, window.innerWidth - 392)) }}
      >
        <span className="inline-flex self-start rounded-sm bg-copilot-tint px-2 text-caption text-copilot-dark">{label}</span>
        {children}
      </div>
    </>
  )
}

export default function GuideLayer() {
  const navigate = useNavigate()
  const location = useLocation()
  const pathRef = useRef(location.pathname)
  useEffect(() => { pathRef.current = location.pathname }, [location.pathname])
  const [g, setG] = useState(getGuide())
  const [mac, setMac] = useState(() => isMac())   // the shortcuts sheet's Mac / Windows switch
  const [rect, setRect] = useState(null)
  const [found, setFound] = useState(null)   // { key, el }: the element found for a spot
  const [guide, setGuide] = useState(null)   // the guiding cursor: { x, y, caption, ripple }
  const [fix, setFix] = useState(null)       // { key, label, route | showMe | ask }: the way on from a notice
  const hovered = useRef(null)
  const pendingG = useRef(false)
  const menuRef = useRef(null)
  const sheetRef = useRef(null)

  useEffect(() => subscribeGuide(setG), [])
  // Show me from outside React: the guide audit (scripts/pointzero/audit-show-me.mjs)
  // and any page that only knows a control's id dispatch this event.
  useEffect(() => {
    const on = (e) => { if (e.detail?.anchor) showMe(e.detail.anchor, { entity: e.detail.entity ?? null }) }
    window.addEventListener('pointzero:show-me', on)
    return () => window.removeEventListener('pointzero:show-me', on)
  }, [])

  const ctx = useCallback(() => {
    const h = getCopilotHost()
    return { pathname: pathRef.current, phase: h?.kind === 'sprint' ? h.phase : null, item: h?.latest?.() ?? null, running: !!h?.env?.running }
  }, [])

  const goTo = useCallback((to) => {
    const h = getCopilotHost()
    if (PAGE_TARGETS[`page.${to}`]?.route) { navigate(PAGE_TARGETS[`page.${to}`].route); return true }
    const phase = to === 'report' ? 'build' : to
    if (!['frame', 'define', 'research', 'analyse', 'decide', 'build'].includes(phase)) return false
    if (h?.kind !== 'sprint') { showToast({ severity: 'info', title: 'Open a project first', body: 'Define, Problem definition, Research, Analyse, Decide and Build belong to a project.', actions: [{ label: 'Open Projects', onClick: (id) => { dismissToast(id); navigate('/ideas') } }] }); return false }
    h.navigate(phase)
    if (to === 'report') setTimeout(() => document.getElementById('build-exports')?.scrollIntoView({ block: 'start' }), 200)
    return true
  }, [navigate])

  // The way on from a notice or an unavailable menu item: open a page, show the control that fixes it, or ask Agent .0.
  const runFix = useCallback((f) => {
    endGuide(); closeMenu(); setFix(null)
    if (f.route) navigate(f.route)
    else if (f.showMe) showMe(f.showMe)
    else if (f.ask) askCopilot(f.ask)
  }, [navigate])

  // ── The current spot: Show me, or a tour step ──
  const tour = g.tour ? (g.tour.def ?? manifest.tours.find((t) => t.id === g.tour.id)) : null
  const step = tour ? tour.steps[g.tour.step] : null
  const spot = step ? { anchor: step.anchor, entity: step.entity ?? null, route: step.route ?? null, label: `${g.tour.step + 1} of ${tour.steps.length}: ${manifest.components.find((c) => c.id === step.anchor)?.label ?? ''}` } : g.spot

  const spotKey = spot ? `${spot.anchor}|${spot.entity}|${g.spot?.at}|${g.tour?.id}|${g.tour?.step}` : null
  const target = found && found.key === spotKey ? found.el : null

  useEffect(() => {
    let cancelled = false
    if (!spot) return undefined
    ;(async () => {
      const guided = typeof window.matchMedia === 'function' && !reducedMotion()
      // Glide the cursor to an element, optionally showing a click there.
      const glide = async (el, caption, click = false) => {
        if (!guided || !el || cancelled) return
        setGuide((g) => ({ ...pointOf(el), caption, ripple: g?.ripple ?? 0 }))
        await sleep(GUIDE_GLIDE + 80)
        if (click && !cancelled) { setGuide((g) => ({ ...g, ripple: (g?.ripple ?? 0) + 1 })); await sleep(380) }
      }
      const c = manifest.components.find((x) => x.id === spot.anchor || (x.aliases ?? []).includes(spot.anchor))
      // Open what hides the control (manifest reveal: one click, or several in
      // order, such as opening the outputs list and then a dialog), then find it.
      const reveal = async (entity) => {
        for (const r of [].concat(c?.reveal ?? [])) {
          if (cancelled || locate(spot.anchor, entity)) break
          const opener = await waitFor(() => locate(r.click, r.entity ?? null), 2000)
          opener?.click()
          await sleep(120)
        }
        return waitFor(() => locate(spot.anchor, entity), 2000)
      }
      // A replay step names its page (a sprint's phase, or home): open it first.
      if (spot.route) {
        const [path, query = ''] = spot.route.split('?')
        const phase = new URLSearchParams(query).get('phase')
        const here = getCopilotHost()
        const onIt = pathRef.current === path && (!phase || (here?.kind === 'sprint' && here.phase === phase))
        if (!onIt) {
          if (pathRef.current === path && phase && here?.kind === 'sprint') here.navigate(phase)
          else navigate(spot.route)
          await waitFor(() => locate(spot.anchor, spot.entity), 4000)
        }
      }
      let el = locate(spot.anchor, spot.entity)
      let sample = false   // shown in a sample or the practice project
      if (!el) {
        const where = whereIs(manifest, spot.anchor, ctx())
        if (where.target) {
          setNotice(`Taking you to ${pageTitle(where.target.page)}.`)
          // Show the way: to the link that opens that page, and a click on it.
          await glide(wayTo(where.target), `Go to ${pageTitle(where.target.page)}`, true)
          if (cancelled) return
          if (where.target.to.route) navigate(where.target.to.route)
          else getCopilotHost()?.navigate?.(where.target.to.phase)
          el = await waitFor(() => locate(spot.anchor, spot.entity), 3000)
        }
      }
      if (!el && c?.reveal) el = await reveal(spot.entity)
      // A control that only appears at a later step (the start's questions or
      // path) names a sample that opens there (manifest demoRoute).
      if (!el && c?.demoRoute && !cancelled && `${window.location.pathname}${window.location.search}` !== c.demoRoute) {
        setNotice(`Opening a sample to show you “${c.label}”.`)
        sample = true
        navigate(c.demoRoute)
        el = await waitFor(() => locate(spot.anchor, null), 5000)
        if (!el && c.reveal && !cancelled) el = await reveal(null)
      }
      // Still not here and it lives inside a project: show it in the practice
      // project, on its page, so you see it in context (user, 2026-12-03).
      const demo = !el && !spot.route ? demoFor(manifest, spot.anchor) : null
      let why = !el ? unavailableReason(spot.anchor, ctx()) : null
      if (demo && !cancelled) {
        try {
          const { practiceProjectId } = await import('../../core/practiceOpen.js')
          const pid = await practiceProjectId(demo.kind)
          const here = getCopilotHost()
          const onIt = pathRef.current === `/sprints/${pid}` && here?.phase === demo.phase
          if (!cancelled && !onIt) {
            setNotice(`Opening the practice project at ${pageTitle(demo.page)} to show you “${c?.label ?? 'it'}” with sample data.`)
            sample = true
            navigate(`/sprints/${pid}?phase=${demo.phase}`)
            el = await waitFor(() => locate(spot.anchor, null), 5000)
            if (!el && c?.reveal && !cancelled) el = await reveal(null)
            if (!el) why = unavailableReason(spot.anchor, ctx())
          }
        } catch (e) { console.warn('[PointZero] practice project:', e) }
      }
      // A control that exists only for a moment (Stop while Copilot works,
      // Undo after a change) or only with your own data (saved templates):
      // show where it appears, and say when (manifest instead).
      if (!el && c?.instead && !cancelled) {
        const spotOf = manifest.components.find((x) => x.id === c.instead.anchor)
        let near = locate(c.instead.anchor, null)
        if (!near && spotOf?.demoRoute && `${window.location.pathname}${window.location.search}` !== spotOf.demoRoute) {
          navigate(spotOf.demoRoute)
          near = await waitFor(() => locate(c.instead.anchor, null), 5000)
        }
        for (const r of [].concat(spotOf?.reveal ?? [])) {
          if (near || cancelled) break
          ;(await waitFor(() => locate(r.click, r.entity ?? null), 2000))?.click()
          await sleep(120)
          near = await waitFor(() => locate(c.instead.anchor, null), 1500)
        }
        if (near && !cancelled) {
          near.scrollIntoView?.({ block: 'center', behavior: 'auto' })
          await glide(near, `${c.label} appears here`)
          if (cancelled) return
          setFound({ key: spotKey, el: near, note: `“${c.label}” appears here ${c.instead.when}` })
          setNotice(`Showing where “${c.label}” appears: ${c.instead.when}`)
          return
        }
      }
      if (cancelled) return
      // Still not on screen (it needs an open form, an error, a draft in
      // progress, or your own data): never leave you without the visual
      // context. Point at the part of this page where it appears.
      if (!el && c) {
        const near = locateNear(c.id)
        if (near) {
          near.scrollIntoView?.({ block: 'center', behavior: 'auto' })
          await glide(near, `${c.label} appears here`)
          if (cancelled) return
          setFound({ key: spotKey, el: near, note: [`“${c.label}” is not on screen right now; it appears in this part of the page.`, why, c.does].filter(Boolean).join(' ') })
          setNotice(`Showing where “${c.label}” appears. ${why ?? c.does}`)
          return
        }
      }
      if (!el) {
        // Every notice carries the control that resolves it (never a dead end).
        if (why) {
          setNotice(`${c?.label ?? 'That'} cannot be shown right now. ${why}`)
          const f = unavailableFix(spot.anchor, ctx())
          setFix(f ? { key: spotKey, ...f } : null)
        } else if (c) {
          setNotice(`“${c.label}” should be on ${c.appearsOn.map(pageTitle).join(' or ')}, but it is not on screen. ${c.does}`)
          setFix({ key: spotKey, ...driftFix(c, pathRef.current, getCopilotHost()?.kind === 'sprint') })
          auditCopilot({ action: 'help.drift', outcome: 'failed', args: { anchor: spot.anchor, entity: spot.entity }, detail: `not found on ${pathRef.current}` })
          console.warn('[PointZero] help drift:', spot.anchor)
        } else {
          setNotice('That is not something the app guide describes.')
          setFix({ key: spotKey, label: 'Ask Agent .0', ask: `What does “${spot.label ?? spot.anchor}” do?` })
          auditCopilot({ action: 'help.gap', outcome: 'failed', args: { anchor: spot.anchor } })
        }
        return
      }
      el.scrollIntoView?.({ block: 'center', behavior: 'auto' })
      await glide(el, `Here: ${spot.label ?? c?.label ?? 'this'}`)
      if (cancelled) return
      setFound({ key: spotKey, el, note: sample ? 'Shown with sample data, so you can see it in context. Your own projects are not changed.' : null })
      setNotice(`Showing ${spot.label ?? c?.label ?? 'it'}.`)
      if (typeof el.focus === 'function') el.focus({ preventScroll: true })
    })()
    return () => { cancelled = true }
  }, [spot?.anchor, spot?.entity, spot?.route, g.spot?.at, g.tour?.step, g.tour?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the target as the page scrolls or resizes.
  useEffect(() => {
    if (!target) return undefined
    let raf = 0
    const tick = () => {
      const r = target.getBoundingClientRect()
      setRect((prev) => (prev && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height ? prev : { top: r.top, left: r.left, width: r.width, height: r.height, bottom: r.bottom }))
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [target])

  // ── Menu actions ──
  const runMenu = useCallback((id, m) => {
    closeMenu()
    const c = m.anchor ? manifest.components.find((x) => x.id === m.anchor) : null
    const item = getCopilotHost()?.latest?.() ?? null
    const toursFor = manifest.tours.filter((t) => t.steps.some((s) => s.anchor === m.anchor))
    if (id === 'explain') {
      const r = explainElement(manifest, m.anchor, { entityId: m.entity, item, lookup, content: m.context?.content, where: m.context?.where })
      if (r.gap) auditCopilot({ action: 'help.gap', outcome: 'failed', args: { anchor: m.anchor } })
      const lead = { role: 'copilot', text: r.text, source: r.source, refs: r.refs, showme: m.anchor && !r.gap ? [{ anchor: m.anchor, entity: m.entity }] : [] }
      // The guide says what it is; Agent .0 then explains the context behind
      // this one from the project (user, 2026-12-07). Only for an item with
      // content of its own, inside a project; computed answers stand alone.
      const said = String(m.context?.content ?? '').replace(/s+/g, ' ').trim()
      const own = said && said.toLowerCase() !== String(c?.label ?? '').toLowerCase()
      if (own && item && r.source !== 'code') askCopilotAfter(lead, `/about ${c?.label ?? 'Item'}: ${said.slice(0, 1200)}${m.context?.where ? ` (in ${m.context.where})` : ''}`)
      else postToCopilot(lead)
    } else if (id === 'show-how') {
      if (toursFor.length) startTour(toursFor[0].id, toursFor[0].steps.findIndex((s) => s.anchor === m.anchor))
      else showMe(m.anchor, { entity: m.entity })
    } else if (id === 'ask') askCopilot(`Tell me about “${c?.label ?? m.anchor}”.`)
    else if (id === 'retry-stage') askCopilot(`/retry ${STAGE_KEYS.indexOf(m.entity) + 1}`)
    else if (id === 'draft-evidence') askCopilot(`/evidence ${m.entity}`)
    else if (id === 'research-pillar') askCopilot(`/research ${m.entity}`)
    else if (id === 'copy-text') navigator.clipboard?.writeText(m.text ?? '').then(() => showToast({ severity: 'success', title: 'Copied', durationMs: 2000 }), () => showToast({ severity: 'info', title: 'The browser blocked copying' }))
    else if (id === 'copy-plain') copyText(m.selection)
    else if (id === 'copy-block') copyText(m.copy?.text)
    else if (id === 'copy-card') copyText(m.copy?.card)
    else if (id === 'explain-selection') askCopilot(`/passage ${m.selection}`)
    else if (id === 'flag-selection') openFlag({ target: m.flagTarget, quote: m.selection.trim() })
    else if (id === 'copy-selection') {
      const where = getCopilotHost()?.latest?.()?.title ? `the project “${getCopilotHost().latest().title}”` : document.title
      navigator.clipboard?.writeText(`“${m.selection.trim()}”\n(from ${where}, PointZero)`).then(() => showToast({ severity: 'success', title: 'Copied with source', durationMs: 2000 }), () => {})
    } else if (id === 'open-help') navigate(c ? `/help?q=${encodeURIComponent(c.label)}` : '/help')
    else if (id.startsWith('go-')) goTo(id.slice(3))
    if (m.returnFocus && id !== 'explain' && id !== 'show-how') m.returnFocus.focus?.()
  }, [goTo, navigate])

  // ── Global listeners: hover, right-click, shortcuts ──
  useEffect(() => {
    const onOver = (e) => { const el = e.target?.closest?.('[data-pz-id]'); if (el && !el.closest('[data-pz-guide]')) hovered.current = el }
    const menuFor = (el, x, y, selection, flagTarget = null, copy = null) => {
      const item = getCopilotHost()?.latest?.() ?? null
      const anchor = el?.dataset.pzId ?? null
      const entity = el?.dataset.pzEntityId ?? null
      const groups = menuGroups({ manifest, anchorId: anchor, entityId: entity, selection, item, inSprint: getCopilotHost()?.kind === 'sprint', toursFor: manifest.tours.filter((t) => t.steps.some((s) => s.anchor === anchor)), flagTarget, copy: copy && { text: !!copy.text, card: !!copy.card } })
      openMenu({ x, y, anchor, entity, selection, flagTarget, groups, text: el?.value ?? el?.innerText ?? '', context: contextOf(el), copy, returnFocus: document.activeElement })
    }
    const onContext = (e) => {
      if (e.shiftKey) return                                  // Shift+right-click: the browser's own menu
      if (typing(e.target)) return                            // text fields keep the browser's menu
      if (e.target?.closest?.('[data-pz-guide]')) return
      const el = e.target?.closest?.('[data-pz-id]')
      const selection = window.getSelection?.()?.toString() ?? ''
      // Any text on the page can be copied (user, 2026-12-04): the block under
      // the pointer, and the card (or section) it sits in.
      const blockEl = e.target?.closest?.(COPY_BLOCK)
      const cardEl = e.target?.closest?.('[data-pz-copy]') ?? e.target?.closest?.('section')
      const copy = { text: blockEl ? textOf(blockEl) : '', card: cardEl ? textOf(cardEl) : '' }
      if (!el && !selection.trim() && !copy.text && !copy.card) return
      e.preventDefault()
      const node = window.getSelection?.()?.anchorNode
      const flagTarget = selection.trim() ? ((node?.nodeType === 1 ? node : node?.parentElement)?.closest?.('[data-pz-review-target]')?.dataset.pzReviewTarget ?? null) : null
      menuFor(el, e.clientX, e.clientY, selection, flagTarget, copy)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        const s = getGuide()
        if (s.menu) { closeMenu(); s.menu.returnFocus?.focus?.(); return }
        if (s.sheet) { closeSheet(); return }
        if (s.spot || s.tour) { endGuide(); return }
      }
      const { id, pendingG: next } = matchShortcut(e, { pendingG: pendingG.current })
      pendingG.current = next
      if (next) setTimeout(() => { pendingG.current = false }, 1500)
      if (!id || studyBlocks(id)) return
      e.preventDefault()
      const focusEl = document.activeElement?.closest?.('[data-pz-id]')
      const el = focusEl && focusEl !== document.body ? focusEl : hovered.current
      if (id === 'shortcut.copilot') togglePanel()
      else if (id === 'shortcut.cheat-sheet') openSheet()
      else if (id === 'shortcut.explain') {
        const selection = window.getSelection?.()?.toString() ?? ''
        if (selection.trim()) askCopilot(`/passage ${selection}`)
        else if (el) runMenu('explain', { anchor: el.dataset.pzId, entity: el.dataset.pzEntityId ?? null, context: contextOf(el) })
        else showToast({ severity: 'info', title: 'Point at something first', body: 'Hover over or focus a control, then press the shortcut again.' })
      } else if (id === 'shortcut.show-me') { if (el) showMe(el.dataset.pzId, { entity: el.dataset.pzEntityId ?? null }) }
      else if (id === 'shortcut.menu') {
        const r = (el ?? document.activeElement)?.getBoundingClientRect?.()
        if (el && r) menuFor(el, r.left + 8, r.bottom + 4, window.getSelection?.()?.toString() ?? '')
      } else if (id.startsWith('shortcut.go-')) goTo(id.slice('shortcut.go-'.length))
    }
    document.addEventListener('mouseover', onOver)
    document.addEventListener('contextmenu', onContext)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mouseover', onOver)
      document.removeEventListener('contextmenu', onContext)
      window.removeEventListener('keydown', onKey)
    }
  }, [goTo, runMenu])

  // Focus the first menu item when the menu opens; the sheet when it opens.
  useEffect(() => { if (g.menu) setTimeout(() => menuRef.current?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')?.focus(), 0) }, [g.menu])
  useEffect(() => { if (g.sheet) setTimeout(() => sheetRef.current?.focus(), 0) }, [g.sheet])

  const onMenuKey = (e) => {
    const items = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? [])]
    const i = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
    if (e.key === 'Home') { e.preventDefault(); items[0]?.focus() }
    if (e.key === 'End') { e.preventDefault(); items.at(-1)?.focus() }
  }

  return (
    <div data-pz-guide>
      <p className="sr-only" role="status" aria-live="polite">{g.notice ?? ''}</p>

      {/* The guiding cursor: it appears out of the Copilot logo the first time, then glides steadily. */}
      {spot && guide && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[62]">
          <HumanCursor target={{ x: guide.x, y: guide.y }} maxMs={GUIDE_GLIDE} ripple={guide.ripple} caption={target ? '' : guide.caption} label="Guide" />
        </div>
      )}

      {g.notice && !target && spot && (
        <div className="fixed bottom-4 left-1/2 z-[61] flex max-w-md -translate-x-1/2 items-start gap-2 rounded-md border border-copilot bg-page px-4 py-3 shadow-pop">
          <div className="flex flex-col items-start gap-2">
            <p className="text-body text-ink">{g.notice}</p>
            {fix && fix.key === spotKey && (
              <Button pzId="guide.notice.fix" data-pz-entity-id={fix.route ?? fix.showMe ?? 'ask'} variant="secondary" size="sm" onClick={() => runFix(fix)}>{fix.label}</Button>
            )}
          </div>
          <Button pzId="guide.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={endGuide} />
        </div>
      )}

      {spot && target && rect && (
        <Spotlight rect={rect} target={target} label={spot.label ?? manifest.components.find((c) => c.id === spot.anchor)?.label ?? 'Here'}>
          {step && <p className="text-body text-ink">{step.text}</p>}
          {!step && found?.note && <p className="text-body text-ink">{found.note}</p>}
          <div className="flex items-center gap-2">
            {tour && <Button pzId="guide.tour.back" variant="tertiary" size="sm" icon={ChevronLeft} disabled={g.tour.step === 0} onClick={() => tourStep(g.tour.step - 1)}>Back</Button>}
            {tour && g.tour.step < tour.steps.length - 1 && <Button pzId="guide.tour.next" variant="secondary" size="sm" iconRight={ChevronRight} onClick={() => tourStep(g.tour.step + 1)}>Next</Button>}
            <Button pzId="guide.tour.exit" variant="tertiary" size="sm" icon={X} onClick={endGuide}>{tour && g.tour.step === tour.steps.length - 1 ? 'Finish' : 'Exit'}</Button>
            <span className="ml-auto text-caption font-normal text-ink-soft">Esc to exit</span>
          </div>
        </Spotlight>
      )}

      {g.menu && (
        <>
          <div className="fixed inset-0 z-[70]" data-pz-id="guide.menu.backdrop" onMouseDown={() => closeMenu()} aria-hidden="true" />
          <div
            ref={menuRef}
            role="menu"
            aria-label="PointZero menu"
            data-pz-id="guide.menu"
            onKeyDown={onMenuKey}
            className="fixed z-[71] w-72 rounded-md border border-line bg-page py-1 shadow-pop"
            style={{ top: Math.min(g.menu.y, window.innerHeight - 380), left: Math.min(g.menu.x, window.innerWidth - 300) }}
          >
            {g.menu.groups.map((grp) => (
              <div key={grp.group} role="group" aria-label={grp.group} className="border-b border-line py-1 last:border-0">
                <p className="px-3 py-1 text-caption text-ink-soft">{grp.group}</p>
                {grp.items.map((it, i) => {
                  // The reason is shown, not hidden in a tooltip; once for a run of items that share it.
                  const showWhy = it.disabledReason && grp.items[i + 1]?.disabledReason !== it.disabledReason
                  return (
                    <div key={it.id}>
                      <button
                        type="button"
                        role="menuitem"
                        data-pz-id="guide.menu.item"
                        data-pz-entity-id={it.id}
                        aria-disabled={it.disabledReason ? 'true' : undefined}
                        title={it.disabledReason ?? (it.shortcut ? keyLabel(it.shortcut) : undefined)}
                        onClick={() => { if (!it.disabledReason) runMenu(it.id, g.menu) }}
                        className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-body text-ink focus:bg-primary-tint focus:outline-none ${it.disabledReason ? 'cursor-not-allowed text-ink-muted' : 'hover:bg-subtle'}`}
                      >
                        <span className="flex-1">{it.label}</span>
                        {it.disabledReason ? <span className="text-caption font-normal">unavailable</span> : it.shortcut ? <kbd className="text-caption font-normal">{keyLabel(it.shortcut)}</kbd> : null}
                      </button>
                      {showWhy && <p className="px-3 pb-1 text-caption font-normal text-ink-soft">{it.disabledReason}</p>}
                      {it.fix && (
                        <button type="button" role="menuitem" data-pz-id="guide.menu.fix" data-pz-entity-id={it.id} onClick={() => runFix(it.fix)}
                          className="flex w-full items-center px-3 py-1.5 text-left text-body font-semibold text-primary hover:bg-subtle focus:bg-primary-tint focus:outline-none">
                          {it.fix.label}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </>
      )}

      {g.sheet && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-4" data-pz-id="guide.sheet.backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeSheet() }}>
          {/* Wider, with the keys drawn as keys and a Mac / Windows switch (user, 2026-12-03). */}
          <div ref={sheetRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="sheet-title" className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-md border border-line bg-page p-6 shadow-pop">
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <Keyboard size={20} strokeWidth={1.5} className="text-primary" aria-hidden="true" />
              <h2 id="sheet-title" className="text-h3 text-heading">Keyboard shortcuts</h2>
              <div className="ml-auto flex items-center gap-2">
                <Segmented pzId="guide.sheet.platform" label="Keyboard" value={mac ? 'mac' : 'win'} onChange={(v) => setMac(v === 'mac')}
                  options={[{ value: 'mac', label: 'Mac' }, { value: 'win', label: 'Windows' }]} />
                <Button pzId="guide.sheet.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={closeSheet} />
              </div>
            </div>
            {[['General', manifest.shortcuts.filter((s) => !/^G /.test(s.keys))], ['Go to', manifest.shortcuts.filter((s) => /^G /.test(s.keys))]].map(([group, list]) => list.length > 0 && (
              <section key={group} aria-label={group} className="mb-5 last:mb-0">
                <h3 className="mb-2 text-body font-semibold text-heading">{group}</h3>
                <ul className="grid gap-x-8 md:grid-cols-2">
                  {list.map((s) => (
                    <li key={s.id} className="flex items-start gap-4 border-b border-line py-2.5">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-body text-ink">{s.label}</span>
                        <span className="text-caption font-normal text-ink-soft">{s.does}</span>
                      </span>
                      <KeyCaps keys={s.keys} mac={mac} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <p className="mt-4 text-caption font-normal text-ink-soft">Single-key shortcuts do nothing while you are typing in a field. Shift+right-click opens the browser's own menu.</p>
          </div>
        </div>
      )}
    </div>
  )
}
