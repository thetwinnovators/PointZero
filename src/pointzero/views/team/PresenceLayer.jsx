// src/pointzero/views/team/PresenceLayer.jsx — the simulated teammates on the
// page (user, 2026-12-04). Each one's cursor comes in from the edge of the
// screen in their colour, with their name, and moves about the project: it
// points at things, highlights a few words, taps on cards and moves between
// phases. Their cursor shows only while they are on the phase you are on.
// Nothing on the page is changed: no clicks, no typing, no saving. Follow a
// teammate (their avatar) and the page goes where they go.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock } from 'lucide-react'
import { organicPath, organicDuration, strokes, driftTarget } from './organicMotion.js'
import { colourOf, nextAction, nextPhase, roleLabel } from '../../core/team.js'
import { PHASE_LABELS } from '../../core/sprintFlow.js'
import { recordTeam, clipText } from '../../core/teamActivity.js'
import { usePresence, getPresence, setPerson, stopFollowing, resetPresence } from './presence.js'
import { TOOL_FOR, claudeRole, toolsOff } from '../../core/claudeConnector.js'
import { propose, draftFor, waitingFor } from '../../core/claudeReview.js'
import { claudeAccess, protectClients } from '../../core/claudeProtect.js'
import { maskerFor } from '../../core/claudeView.js'
import { useProtectClients } from './claudeHooks.js'

const MAX_WAITING = 5
import ClaudeMark from '../../ui/ClaudeMark.jsx'

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
// The next animation frame, or a timer when the tab is hidden (browsers hold
// frames back there), so teammates keep moving while you look elsewhere.
function frame(fn) {
  let done = false
  const go = (t) => { if (!done) { done = true; fn(t ?? performance.now()) } }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go)
  setTimeout(() => go(performance.now()), 100)
}
// What Claude may record from the page (user, 2026-12-20). In an anonymized
// client project its notes, suggestions and quotes go through the masker, and
// it never takes a target inside a file panel ([data-pz-files]), so raw file
// text never reaches it. Open projects are unchanged. A blocked project gives
// nothing: Claude is disconnected there, so this only guards a stray call.
const OPEN_FILTER = { access: 'open', text: (s) => s, allows: () => true }
// Exported here so the rule can be tested without the animation (the task's interface).
// eslint-disable-next-line react-refresh/only-export-components
export function claudeRecordFilter(item, { protect = protectClients(), files = [], members = [] } = {}) {
  const access = claudeAccess(item, { protect })
  if (access === 'open') return OPEN_FILTER
  if (access === 'blocked') return { access, text: () => '', allows: () => false }
  const m = maskerFor(item, { files, members })
  return {
    access,
    text: (s) => (s == null ? '' : m.mask(String(s))),
    // Inside a file panel, or a card that holds one (its text would carry the file's).
    allows: (el) => !!el && !el.closest?.('[data-pz-files]') && !el.querySelector?.('[data-pz-files]'),
  }
}

const rand = () => Math.random()
const pick = (list) => list[Math.floor(rand() * list.length)]

function wait(ms, signal) {
  return new Promise((res) => {
    const t = setTimeout(res, ms)
    signal.addEventListener('abort', () => { clearTimeout(t); res() }, { once: true })
  })
}

/** An element's box in page coordinates. */
function pageRect(el) {
  const r = el.getBoundingClientRect()
  return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height }
}
const shownBox = (el) => { const r = el.getBoundingClientRect(); return r.width > 8 && r.height > 8 }
const onScreen = (el) => { const r = el.getBoundingClientRect(); return r.top > 120 && r.bottom < window.innerHeight - 60 }

// Most moves stay on screen, so you can watch; a teammate you follow roams the whole page.
function choose(list, roam) {
  if (!list.length) return null
  const near = list.filter(onScreen)
  return !roam && near.length && rand() < 0.8 ? pick(near) : pick(list)
}
// `allows`: The record filter's rule, so Claude skips file panels in a masked project.
const textTargets = (root, allows = OPEN_FILTER.allows) => [...root.querySelectorAll('p, li, h2, h3, h4, dd, td, blockquote')]
  .filter((el) => allows(el) && shownBox(el) && (el.textContent ?? '').trim().length > 24)
const cardTargets = (root, allows = OPEN_FILTER.allows) => [...root.querySelectorAll('.rounded-md.border, section, article')]
  .filter((el) => { if (!allows(el)) return false; const r = el.getBoundingClientRect(); return r.width > 140 && r.height > 48 && r.height < 900 })
const anyTargets = (root, allows = OPEN_FILTER.allows) => [...root.querySelectorAll('p, li, h2, h3, button, a, input, textarea, [data-pz-id]')]
  .filter((el) => allows(el) && shownBox(el))
const phaseTab = (p) => document.querySelector(`[data-pz-id="sprint.stepper.phase"][data-pz-entity-id="${p}"]`)
const middle = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

/** A run of three to eight words from the element's first long text, as a Range. */
function wordRange(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.data.trim().length > 20 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) })
  const node = walker.nextNode()
  if (!node) return null
  const words = [...node.data.matchAll(/\S+/g)]
  if (words.length < 3) return null
  const len = Math.min(words.length, 3 + Math.floor(rand() * 6))
  const start = Math.floor(rand() * (words.length - len + 1))
  const a = words[start]
  const b = words[start + len - 1]
  const range = document.createRange()
  range.setStart(node, a.index)
  range.setEnd(node, b.index + b[0].length)
  return range
}

function Teammate({ member, myPhase, ctx, projectId }) {
  const presence = usePresence()
  const cursor = useRef(null)
  const at = useRef(null)
  // Claude acts with what you allowed it, never more than the person's own permission.
  const role = useRef(member.claude ? claudeRole(member) : member.role)
  const viaClaude = useRef(!!member.claude)
  const seq = useRef(0)
  const [marks, setMarks] = useState([])
  const [tap, setTap] = useState(0)
  const c = colourOf(member)
  const me = presence.people[member.id]
  const shown = !!me?.here && me.phase === myPhase

  useEffect(() => { role.current = member.claude ? claudeRole(member) : member.role; viaClaude.current = !!member.claude }, [member, member.role, member.claude, member.claudeRole])

  useEffect(() => {
    const ctl = new AbortController()
    const { signal } = ctl
    const id = member.id
    const following = () => getPresence().following === id

    const place = (p) => {
      at.current = p
      if (cursor.current) cursor.current.style.transform = `translate(${p.x}px, ${p.y}px)`
    }
    // One stroke along an organic path (organicMotion.js).
    const stroke = (to, scale) => new Promise((res) => {
      const from = at.current ?? to
      const ms = reduced() ? 0 : organicDuration(Math.hypot(to.x - from.x, to.y - from.y), rand, scale)
      const path = organicPath(from, to, rand)
      let start = null
      const tick = (now) => {
        if (signal.aborted) { res(); return }
        if (start === null) start = now
        const t = ms ? Math.min(1, (now - start) / ms) : 1
        place(path(t))
        if (t < 1) frame(tick)
        else res()
      }
      frame(tick)
    })
    // A move as a person makes it: sometimes a stop on the way, often a small
    // overshoot and a slow correction. `direct`: one stroke (dragging, typing).
    const moveTo = async (to, { scale = 1, direct = false } = {}) => {
      const from = at.current ?? to
      // Claude moves in one steady stroke, without a person's wobble.
      if (viaClaude.current && !reduced()) { await stroke(to, scale * 0.8); return }
      if (direct || reduced()) { await stroke(to, scale); return }
      for (const s of strokes(from, to, rand)) {
        if (signal.aborted) return
        await stroke(s.to, s.scale * scale)
        if (s.pause) await wait(s.pause, signal)
      }
    }
    // Idle: never frozen. Small slow drifts, or a slide along a line as if reading.
    const idle = async (ms, reading = false) => {
      const until = performance.now() + ms
      if (reduced()) { await wait(ms, signal); return }
      while (!signal.aborted && performance.now() < until - 250) {
        await wait(180 + rand() * 520, signal)
        if (signal.aborted || performance.now() > until - 250 || !at.current) break
        await stroke(driftTarget(at.current, rand, reading && rand() < 0.5), 1.8 + rand())
      }
      const left = until - performance.now()
      if (left > 0) await wait(left, signal)
    }
    // Following: keep their cursor in view, below the sticky header.
    const keepInView = (pt) => {
      if (!following()) return
      const top = window.scrollY + 320
      const bottom = window.scrollY + window.innerHeight - 140
      if (pt.y < top || pt.y > bottom) window.scrollTo({ top: Math.max(0, pt.y - window.innerHeight / 2), behavior: reduced() ? 'auto' : 'smooth' })
    }
    // In from the left or right edge of the screen, or from a phase tab.
    const enter = (from) => {
      const left = rand() < 0.5
      place(from ?? { x: window.scrollX + (left ? -30 : window.innerWidth + 10), y: window.scrollY + window.innerHeight * (0.3 + rand() * 0.45) })
    }
    const mark = (m, ms) => {
      const key = ++seq.current
      setMarks((list) => [...list, { ...m, key }])
      return wait(ms, signal).then(() => setMarks((list) => list.filter((x) => x.key !== key)))
    }
    const click = () => setTap((n) => n + 1)
    // The record filter for this teammate: Claude's, or none for a person.
    const rec = () => (viaClaude.current ? ctx.current.filter ?? OPEN_FILTER : OPEN_FILTER)
    // Into the Project audit, as this teammate (user, 2026-12-04).
    // Through Claude, each note also names the MCP tool it stands for.
    // Claude's title and body go through the record filter; a blocked project records nothing.
    const note = (title, body = '', where = PHASE_LABELS[getPresence().people[id]?.phase] ?? '', action = null) => {
      const f = rec()
      if (f.access === 'blocked') return
      recordTeam(projectId, { actor: 'team', who: member.name, colour: member.colour, photo: member.photo, title: f.text(title), body: f.text(body), where,
        ...(viaClaude.current ? { via: 'claude', tool: TOOL_FOR[action] } : {}) })
    }
    // Claude never changes anything itself: it proposes, and a person reviews
    // it in the Review modal (core/claudeReview.js; user, 2026-12-04). It waits
    // once five of its proposals through this account are undecided.
    const suggest = (kind, raw, el) => {
      const f = rec()
      if (f.access === 'blocked' || (el && !f.allows(el))) return
      // Masked before the draft shortens it, so a cut never leaves part of a name.
      const target = f.text(raw)
      // A proposal has to say what it is about, or Show me cannot find it.
      if (!target) return
      if (waitingFor(projectId).filter((p) => p.memberId === member.id).length >= MAX_WAITING) return
      const d = draftFor(kind, target, rand)
      const phase = getPresence().people[id]?.phase ?? null
      const where = PHASE_LABELS[phase] ?? ''
      // For Show me in the Review modal: the card itself when it is an anchor; otherwise its heading finds it.
      const anchor = el?.getAttribute?.('data-pz-id') ?? null
      const entity = anchor ? el.getAttribute('data-pz-entity-id') : null
      propose(projectId, { kind, who: member.name, memberId: member.id, colour: member.colour, photo: member.photo, where, phase, anchor, entity, target, ...d })
      note(`Suggested ${kind === 'edit' ? 'an edit' : kind === 'comment' ? 'a comment' : 'an addition'}`, `${d.summary}. Waiting for your review.`, where, kind)
    }
    // The card's heading, without a question number in front ("04Ideal state:").
    // Claude's is masked before it is cut, so a cut never leaves part of a name.
    const heading = (el) => clipText(rec().text((el.querySelector('h2, h3, h4, legend, label, p')?.textContent || el.textContent || '').replace(/\s+/g, ' ').trim().replace(/^\d+\s*/, '')), 70)
    // Cards this teammate holds; always given back, even if they are removed mid-edit.
    const held = new Set()
    const lock = (el) => {
      held.add(el)
      el.inert = true
      el.setAttribute('data-pz-team-editing', member.name)
      el.setAttribute('aria-busy', 'true')
    }
    const unlock = (el) => {
      held.delete(el)
      el.inert = false
      el.removeAttribute('data-pz-team-editing')
      el.removeAttribute('aria-busy')
    }
    signal.addEventListener('abort', () => { for (const el of [...held]) unlock(el) }, { once: true })

    async function act() {
      const { region } = ctx.current
      const root = region ?? document.body
      // Now and then, another of the analysis results (user, 2026-12-05).
      const results = [...document.querySelectorAll('[data-pz-id="analyse.results.tab"]')].filter(rec().allows)
      if (results.length && rand() < 0.2) {
        const t = results[Math.floor(rand() * results.length)]
        const tid = t.getAttribute('data-pz-entity-id')
        const was = getPresence().people[id]?.tab ?? results[0].getAttribute('data-pz-entity-id')
        if (tid && tid !== was) {
          await moveTo(middle(pageRect(t)))
          click()
          await wait(300, signal)
          setPerson(id, { tab: tid })
          note(`Opened ${t.textContent.trim()}`, '', undefined, 'navigate')
          return
        }
      }
      const action = nextAction(rand, role.current)
      if (action === 'rest') { await idle(1200 + rand() * 2000); return }
      // Through Claude, a tool turned off in Settings is never called: it rests instead.
      if (viaClaude.current && toolsOff().includes(TOOL_FOR[action])) { await idle(1200 + rand() * 2000); return }

      if (action === 'navigate') {
        const np = nextPhase(rand, ctx.current.myPhase, ctx.current.open)
        const tab = np && phaseTab(np)
        if (!tab) return
        await moveTo(middle(pageRect(tab)))
        click()
        await wait(380, signal)
        setPerson(id, { phase: np })
        note(`Moved to ${PHASE_LABELS[np]}`, '', PHASE_LABELS[np], 'navigate')
        return
      }

      if (action === 'highlight') {
        const range = (() => { const el = choose(textTargets(root, rec().allows), following()); return el && wordRange(el) })()
        const rects = range ? [...range.getClientRects()].filter((r) => r.width > 1)
          .map((r) => ({ x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height })) : []
        if (!rects.length) return
        const first = rects[0]
        const last = rects[rects.length - 1]
        keepInView(first)
        await moveTo({ x: first.x, y: first.y + first.h * 0.6 })
        const shownFor = mark({ kind: 'highlight', rects }, 2600)
        note('Highlighted text', `“${clipText(rec().text(range.toString()), 120)}”`, undefined, 'highlight')
        await moveTo({ x: last.x + last.w, y: last.y + last.h * 0.6 }, { scale: 1.4, direct: true })
        await Promise.all([shownFor, idle(1500)])
        return
      }

      if (action === 'tap') {
        const el = choose(cardTargets(root, rec().allows), following())
        if (!el) return
        const r = pageRect(el)
        const pt = { x: r.x + r.w * (0.3 + rand() * 0.4), y: r.y + Math.min(r.h * 0.5, 48) }
        keepInView(pt)
        await moveTo(pt)
        click()
        note('Opened a card', heading(el), undefined, 'tap')
        // Through a Can comment or Can edit account, Claude sometimes leaves a comment, for review.
        if (viaClaude.current && role.current !== 'view' && !toolsOff().includes('add_comment') && rand() < 0.5) suggest('comment', heading(el), el)
        await Promise.all([mark({ kind: 'tap', rect: r }, 1700), idle(1500)])
        return
      }

      if (action === 'edit') {
        // Editing a card locks it for everyone else (user, 2026-12-04): it is
        // disabled (inert) for you until they finish. Never a card you are in.
        const free = cardTargets(root, rec().allows).filter((x) => !x.contains(document.activeElement) && !x.closest('[data-pz-team-editing]')
          && !x.querySelector('[data-pz-team-editing]') && !x.closest('[role="dialog"]') && x.getBoundingClientRect().height < 600)
        const el = choose(free, following())
        if (!el) return
        const r0 = pageRect(el)
        const pt = { x: r0.x + Math.min(r0.w, 360) * (0.3 + rand() * 0.4), y: r0.y + Math.min(r0.h * 0.5, 48) }
        keepInView(pt)
        await moveTo(pt)
        if (signal.aborted || el.contains(document.activeElement)) return
        click()
        lock(el)
        const what = heading(el)
        note(viaClaude.current ? 'Started drafting a change' : 'Started editing', `${what}. Locked for everyone else.`, undefined, 'edit')
        const key = ++seq.current
        const place = () => setMarks((list) => [...list.filter((x) => x.key !== key), { kind: 'edit', rect: pageRect(el), key }])
        place()
        // A few small moves inside the card, as someone typing and selecting.
        const until = performance.now() + 5000 + rand() * 4000
        while (!signal.aborted && performance.now() < until && el.isConnected) {
          const r = pageRect(el)
          await moveTo({ x: r.x + 24 + rand() * Math.max(1, Math.min(r.w, 420) - 48), y: r.y + 24 + rand() * Math.max(1, Math.min(r.h, 220) - 48) }, { scale: 1.2, direct: true })
          place()
          await wait(500 + rand() * 900, signal)
        }
        unlock(el)
        setMarks((list) => list.filter((x) => x.key !== key))
        if (viaClaude.current) suggest(rand() < 0.3 ? 'addition' : 'edit', what, el)
        else note('Finished editing', `${what}. No changes saved (simulation).`, undefined, 'edit')
        return
      }

      const el = choose(anyTargets(root, rec().allows), following())
      if (!el) return
      const r = pageRect(el)
      const pt = { x: r.x + Math.min(r.w, 400) * (0.2 + rand() * 0.6), y: r.y + Math.min(r.h, 40) * 0.5 }
      keepInView(pt)
      await moveTo(pt)
      if (/^(P|LI|H2|H3)$/.test(el.tagName) && rand() < 0.5) await idle(900 + rand() * 1400, true)
    }

    ;(async () => {
      // Invited people "open the project" a moment later.
      await wait(1200 + rand() * 2600, signal)
      if (signal.aborted) return
      enter()
      setPerson(id, { here: true, phase: ctx.current.myPhase })
      note('Opened the project', `Joined as ${roleLabel(role.current)}.`, PHASE_LABELS[ctx.current.myPhase] ?? '', 'join')
      while (!signal.aborted) {
        const mine = getPresence().people[id]
        if (!mine) return
        if (mine.phase !== ctx.current.myPhase) {
          // On another phase: out of sight for a while, then maybe back to yours.
          await wait(3000 + rand() * 4000, signal)
          if (signal.aborted) return
          if (rand() < 0.45) {
            const np = rand() < 0.6 ? ctx.current.myPhase : nextPhase(rand, mine.phase, ctx.current.open)
            if (np && np !== mine.phase) {
              if (np === ctx.current.myPhase) { const tab = phaseTab(np); enter(tab ? middle(pageRect(tab)) : null) }
              setPerson(id, { phase: np })
              note(`Moved to ${PHASE_LABELS[np]}`, '', PHASE_LABELS[np], 'navigate')
            }
          }
          continue
        }
        await act()
        await idle(400 + rand() * 1100)
      }
    })()
    return () => ctl.abort()
  }, [member.id, ctx]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!me?.here) return null
  return (
    <>
      {shown && marks.map((m) => (m.kind === 'highlight'
        ? m.rects.map((r, i) => (
          <span key={`${m.key}-${i}`} className="absolute rounded-xs"
            style={{ left: r.x, top: r.y, width: r.w, height: r.h, background: `color-mix(in srgb, ${c.css} 22%, transparent)`, boxShadow: `inset 0 -2px 0 ${c.css}` }} />
        ))
        : m.kind === 'edit' ? (
          <span key={m.key} title={`${member.claude ? `Claude via ${member.name} is drafting a change` : `${member.name} is editing this`}. It opens again when they finish.`}
            className={`pointer-events-auto absolute cursor-not-allowed rounded-md border-2 ${c.border}`}
            style={{ left: m.rect.x - 4, top: m.rect.y - 4, width: m.rect.w + 8, height: m.rect.h + 8, background: 'color-mix(in srgb, var(--color-page) 45%, transparent)' }}>
            <span className={`absolute -top-7 left-0 inline-flex items-center gap-1.5 whitespace-nowrap rounded-xs px-2 py-0.5 text-caption font-semibold text-page ${c.bg}`}>
              <Lock size={14} strokeWidth={2} aria-hidden="true" />{member.claude ? `Claude via ${member.name} is drafting a change for review` : `${member.name} is editing`}
            </span>
          </span>
        )
        : <span key={m.key} className={`absolute rounded-md border-2 ${c.border}`}
          style={{ left: m.rect.x - 4, top: m.rect.y - 4, width: m.rect.w + 8, height: m.rect.h + 8, background: `color-mix(in srgb, ${c.css} 6%, transparent)` }} />
      ))}
      <div ref={cursor} data-pz-team-cursor={member.id} className="absolute left-0 top-0 transition-opacity duration-300" style={{ opacity: shown ? 1 : 0 }}>
        <svg width="22" height="26" viewBox="0 0 22 26" className={`${c.fill} stroke-page drop-shadow-sm`} strokeWidth="2" strokeLinejoin="round">
          <path d="M2 2 L2 21 L7.5 16 L11 24 L14.5 22.5 L11 14.5 L18.5 14.5 Z" />
        </svg>
        {tap > 0 && <span key={tap} className={`pz-ripple absolute left-0.5 top-0.5 h-8 w-8 rounded-md border-2 ${c.border}`} />}
        <span className={`absolute left-5 top-5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-xs px-1.5 py-0.5 text-caption font-semibold text-page ${c.bg}`}>
          {member.photo && <img src={member.photo} alt="" className="h-5 w-5 rounded-pill object-cover" draggable="false" />}{member.name}
          {/* Claude came in through this account: their name, then the Claude mark. */}
          {member.claude && <span className="inline-flex h-5 w-5 items-center justify-center rounded-pill bg-page"><ClaudeMark size={14} /></span>}
        </span>
      </div>
    </>
  )
}

const NO_FILES = []

/** The teammates' cursors over the project, and the frame and bar while you follow one. */
export default function PresenceLayer({ members, myPhase, openPhases, goTo, regionRef, projectId, item = null, files = NO_FILES }) {
  const presence = usePresence()
  const inner = useRef(null)
  const protect = useProtectClients()
  // What Claude may record here; teammates who are not Claude ignore it.
  const filter = useMemo(() => claudeRecordFilter(item, { protect, files, members }), [item, protect, files, members])
  const ctx = useRef({ myPhase, open: openPhases, region: null, filter })
  useEffect(() => { ctx.current = { myPhase, open: openPhases, region: regionRef?.current ?? null, filter } })

  // The layer is fixed to the screen; its inside moves with the page, so
  // cursors and highlights sit on the content and never widen the page.
  useEffect(() => {
    const set = () => { if (inner.current) inner.current.style.transform = `translate(${-window.scrollX}px, ${-window.scrollY}px)` }
    set()
    window.addEventListener('scroll', set, { passive: true })
    window.addEventListener('resize', set)
    return () => { window.removeEventListener('scroll', set); window.removeEventListener('resize', set) }
  }, [])

  useEffect(() => () => resetPresence(), [])

  // Following: go to the phase they are on, whenever they move.
  const followed = members.find((m) => m.id === presence.following) ?? null
  const theirPhase = followed ? presence.people[followed.id]?.phase : null
  useEffect(() => {
    if (theirPhase && theirPhase !== ctx.current.myPhase) goTo(theirPhase)
  }, [presence.following, theirPhase]) // eslint-disable-line react-hooks/exhaustive-deps

  // Your own scrolling, clicking or typing ends following, as in shared editors.
  useEffect(() => {
    if (!presence.following) return undefined
    const ours = (e) => e.target?.closest?.('[data-pz-id="team.avatar"], [data-pz-id="team.follow.bar"], [data-pz-id="team.member.follow"]')
    const stop = (e) => { if (!ours(e)) stopFollowing() }
    const key = (e) => { if (e.key === 'Escape' || (!ours(e) && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key))) stopFollowing() }
    window.addEventListener('wheel', stop, { passive: true })
    window.addEventListener('touchmove', stop, { passive: true })
    window.addEventListener('pointerdown', stop, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('wheel', stop)
      window.removeEventListener('touchmove', stop)
      window.removeEventListener('pointerdown', stop, true)
      window.removeEventListener('keydown', key)
    }
  }, [presence.following])

  if (typeof document === 'undefined' || !members.length) return null
  const fc = followed && colourOf(followed)
  return createPortal(
    <>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
        <div ref={inner} className="absolute left-0 top-0">
          {members.map((m) => <Teammate key={m.id} member={m} myPhase={myPhase} ctx={ctx} projectId={projectId} />)}
        </div>
        {followed && <div className={`absolute inset-0 border-[3px] ${fc.border}`} />}
      </div>
      {followed && (
        <div data-pz-id="team.follow.bar" role="status" className={`fixed bottom-24 left-1/2 z-[61] flex -translate-x-1/2 items-center gap-4 rounded-md px-4 py-2 text-caption font-semibold text-page shadow-raised ${fc.bg}`}>
          <span>Following {followed.claude ? `Claude via ${followed.name}` : followed.name} · {roleLabel(followed.claude ? claudeRole(followed) : followed.role)} · on {PHASE_LABELS[theirPhase] ?? 'the project'}</span>
          <button type="button" data-pz-id="team.follow.stop" onClick={stopFollowing}
            className="rounded-xs border border-page px-2 py-0.5 text-caption font-semibold text-page hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-page">
            Stop following
          </button>
        </div>
      )}
    </>,
    document.body,
  )
}
