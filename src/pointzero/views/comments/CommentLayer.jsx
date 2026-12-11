// src/pointzero/views/comments/CommentLayer.jsx — comments on the page (user,
// 2026-12-09: "build comments", from the approved concept).
//
// Comment mode (C, Ctrl+Alt+M, the PointZero menu or Add a comment in the
// Comments tab): whatever is under the pointer or focused gets a dashed
// outline and its name; select it to open the box beside it. Esc stops. A pin
// with the number of open threads sits on the corner of anything with
// comments; selecting it opens that thread in the Comments tab.
// Saving goes through the project's own save and changes `comments` only.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MessageSquarePlus, X, GripHorizontal } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea } from '../../design/components/Field.jsx'
import { KeyCaps } from '../../design/components/KeyCaps.jsx'
import { subscribeCopilotHost, getCopilotHost, setPanelOpen } from '../../core/copilot/host.js'
import { addComment, openCounts, TEXT_MAX } from '../../core/comments.js'
import { loadTeam } from '../../core/team.js'
import { MentionPicker } from './mentions.jsx'
import { commentable, describe, onScreen } from './commentTarget.js'
import { manifest } from '../../manifest/index.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { subscribeComments, getComments, stopCommentMode, openComposer, closeComposer, focusThread, commitComments } from './commentStore.js'

const useStore = (sub, get) => useSyncExternalStore((fn) => sub(() => fn()), get)
let hostSnap = null
const subHost = (fn) => subscribeCopilotHost((h) => { hostSnap = h; fn() })
const getHost = () => hostSnap

function Composer({ target, host }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const boxRef = useRef(null)
  const el = onScreen(target.anchor, target.entity)
  const r = el?.getBoundingClientRect()
  const W = 340
  const left = r ? (r.right + 16 + W < window.innerWidth ? r.right + 16 : Math.max(12, Math.min(r.left, window.innerWidth - W - 12))) : (window.innerWidth - W) / 2
  const top = r ? (r.right + 16 + W < window.innerWidth ? Math.max(12, r.top) : Math.min(r.bottom + 12, window.innerHeight - 320)) : 120
  useEffect(() => { boxRef.current?.querySelector('textarea')?.focus() }, [])
  // Draggable by its top line (user, 2026-12-09), or moved with the arrow keys there; kept on screen.
  const [pos, setPos] = useState(null)
  const drag = useRef(null)
  const place = (x, y) => setPos({
    left: Math.max(0, Math.min(x, window.innerWidth - W)),
    top: Math.max(0, Math.min(y, window.innerHeight - 64)),
  })
  const grab = (e) => {
    if (e.button !== 0) return
    const b = boxRef.current.getBoundingClientRect()
    drag.current = { ox: e.clientX - b.left, oy: e.clientY - b.top }
    e.currentTarget.setPointerCapture?.(e.pointerId)
    e.preventDefault()
  }
  const follow = (e) => { if (drag.current) place(e.clientX - drag.current.ox, e.clientY - drag.current.oy) }
  const drop = () => { drag.current = null }
  // Kept on screen as it grows (the hint and the @ picker add height): lifted by what runs past the bottom.
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return undefined
    const fit = () => {
      const b = box.getBoundingClientRect()
      const over = b.bottom - (window.innerHeight - 12)
      if (over > 0) setPos({ left: b.left, top: Math.max(12, b.top - over) })
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    return () => ro.disconnect()
  }, [])
  const nudge = (e) => {
    const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]
    if (!step) return
    e.preventDefault()
    const b = boxRef.current.getBoundingClientRect()
    place(b.left + step[0], b.top + step[1])
  }
  const team = loadTeam(host?.commentsItem?.()?.id)

  async function post() {
    setBusy(true)
    const done = await commitComments((it) => addComment(it, { ...target, text }))
    setBusy(false)
    if (done.error) { showToast({ severity: 'error', title: 'The comment was not posted', body: done.error }); return }
    closeComposer()
    showToast({ severity: 'success', title: 'Comment posted', body: `On ${target.label}. It never changes the project.`,
      actions: [{ label: 'Open Comments', onClick: (tid) => { dismissToast(tid); setPanelOpen(true, 'comments'); focusThread(done.thread.id) } }] })
  }

  return (
    <div ref={boxRef} data-pz-comment-ui="" data-pz-id="comments.composer" role="dialog" aria-label={`Comment on ${target.label}`}
      style={{ left: pos?.left ?? left, top: pos?.top ?? top, width: W }}
      className="fixed z-[96] flex max-h-[calc(100vh-24px)] flex-col gap-2.5 overflow-y-auto rounded-md border border-line bg-page p-4 shadow-raised"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeComposer() } }}>
      {/* The handle: drag it, or focus it and use the arrow keys. */}
      <div data-pz-id="comments.composer.move" tabIndex={0} aria-label="Move this comment box: drag, or use the arrow keys" title="Drag to move"
        onPointerDown={grab} onPointerMove={follow} onPointerUp={drop} onPointerCancel={drop} onKeyDown={nudge}
        className="-mx-2 -mt-2 flex cursor-grab touch-none select-none items-center gap-2 rounded-xs px-2 py-1 outline-none hover:bg-tray focus-visible:outline-2 focus-visible:outline-focus active:cursor-grabbing">
        <p className="min-w-0 flex-1 text-caption font-normal text-ink-soft">On <span className="font-semibold text-heading">{target.label}</span></p>
        <GripHorizontal size={16} strokeWidth={1.5} className="shrink-0 text-ink-soft" aria-hidden="true" />
      </div>
      {target.quote && <p className="line-clamp-2 rounded-xs bg-tray px-3 py-1.5 text-caption font-normal text-ink-soft">“{target.quote}”</p>}
      <TextArea pzId="comments.composer.text" label="Comment" rows={3} maxLength={TEXT_MAX} value={text}
        hint="Type @ to mention someone invited to this project. Comments never change the project."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) { e.preventDefault(); post() } }} />
      <MentionPicker pzId="comments.composer.mention" text={text} team={team} onPick={setText} />
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="comments.composer.post" variant="primary" size="sm" disabled={busy || !text.trim()} onClick={post}>Post comment</Button>
        <Button pzId="comments.composer.cancel" variant="tertiary" size="sm" onClick={closeComposer}>Cancel</Button>
      </div>
    </div>
  )
}

export default function CommentLayer() {
  const c = useStore(subscribeComments, getComments)
  const host = useStore(subHost, getHost)
  const inProject = host?.kind === 'sprint' || host?.kind === 'client'
  const [hover, setHover] = useState(null)
  const [, setTick] = useState(0)

  // Leaving the project ends comment mode.
  useEffect(() => { if (!inProject && (c.mode || c.composer)) stopCommentMode() }, [inProject, c.mode, c.composer])

  // Comment mode: outline what is under the pointer or focused; select it to comment.
  useEffect(() => {
    if (!c.mode) return undefined
    const pick = (node) => { const el = commentable(node); setHover(el ? { el, info: describe(el, getCopilotHost()) } : null) }
    const onMove = (e) => pick(e.target)
    const onFocus = (e) => pick(e.target)
    const choose = (node) => { const el = commentable(node); if (el) openComposer(describe(el, getCopilotHost())) }
    const onClick = (e) => {
      if (e.target?.closest?.('[data-pz-comment-ui]')) return
      e.preventDefault(); e.stopPropagation()
      choose(e.target)
    }
    const onDown = (e) => { if (!e.target?.closest?.('[data-pz-comment-ui]')) e.preventDefault() }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopCommentMode() }
      else if (e.key === 'Enter' && !e.target?.closest?.('[data-pz-comment-ui]')) { e.preventDefault(); e.stopPropagation(); choose(document.activeElement) }
    }
    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      setHover(null)
    }
  }, [c.mode])

  // Pins follow the page as it scrolls and changes.
  useEffect(() => {
    if (!inProject) return undefined
    let raf = 0
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setTick((n) => n + 1)) }
    window.addEventListener('scroll', on, true)
    window.addEventListener('resize', on)
    const iv = setInterval(on, 1000)
    return () => { window.removeEventListener('scroll', on, true); window.removeEventListener('resize', on); clearInterval(iv); cancelAnimationFrame(raf) }
  }, [inProject])

  if (!inProject) return null
  const item = host.commentsItem?.() ?? null
  const pins = [...openCounts(item)].map(([key, n]) => {
    const [anchor, entity] = key.split('|')
    const el = onScreen(anchor, entity || null)
    if (!el) return null
    const r = el.getBoundingClientRect()
    const name = manifest.components.find((x) => x.id === anchor)?.label ?? anchor
    return { key, n, name, inDialog: !!el.closest('[role="dialog"]'), left: Math.min(r.right - 14, window.innerWidth - 32), top: Math.max(r.top - 14, 4) }
  }).filter(Boolean)
  const box = hover?.el?.getBoundingClientRect()

  return (
    <div data-pz-comment-ui="">
      {pins.map((p) => (
        <Button key={p.key} pzId="comments.pin" variant="pin" data-pz-entity-id={p.key}
          aria-label={`${p.n} open ${p.n === 1 ? 'comment' : 'comments'} on ${p.name}`} title={`${p.n} open on ${p.name}`}
          style={{ left: p.left, top: p.top }}
          className={`fixed ${p.inDialog ? 'z-[91]' : 'z-30'}`}
          onClick={() => {
            const t = (item?.comments ?? []).filter((x) => x.status === 'open' && `${x.anchor}|${x.entity ?? ''}` === p.key).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]
            setPanelOpen(true, 'comments')
            if (t) focusThread(t.id)
          }}>{p.n}</Button>
      ))}

      {c.mode && (
        <>
          <div role="status" data-pz-id="comments.mode" className="fixed left-1/2 top-3 z-[95] flex -translate-x-1/2 items-center gap-3 rounded-md bg-heading px-4 py-2 text-body text-page shadow-raised">
            <MessageSquarePlus size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>Commenting. Select a section, a fact or a field to comment on it.</span>
            <KeyCaps keys="Esc" />
            <Button pzId="comments.mode.stop" variant="secondary" size="sm" icon={X} onClick={stopCommentMode}>Stop</Button>
          </div>
          {box && (
            <div aria-hidden="true" style={{ left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8 }}
              className="pointer-events-none fixed z-[94] rounded-xs outline-2 outline-dashed outline-action">
              <span className="absolute -top-3.5 left-3 max-w-[90%] truncate rounded-pill bg-action px-2 text-caption font-semibold text-page">{hover.info.label}</span>
            </div>
          )}
        </>
      )}

      {c.composer && <Composer key={`${c.composer.anchor}|${c.composer.entity ?? ''}`} target={c.composer} host={host} />}
    </div>
  )
}
