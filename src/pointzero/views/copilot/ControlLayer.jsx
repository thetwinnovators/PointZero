// src/pointzero/views/copilot/ControlLayer.jsx — what you see while Copilot
// is in control (Do it for me, Copilot update DF-2 to DF-8).
//
// A 3 px Copilot border around the window, a banner ("Copilot is in control.
// Press Esc to stop.") so the state is not shown by colour alone, the
// Copilot cursor with its label and a caption under it, a click ripple, and
// a live region that reads each step out. It sits above the page and never
// takes clicks (pointer-events: none).
//
// While Copilot is running a step, your keys and clicks do not reach the page
// (DF-8): they pause Copilot instead (DF-7), so it never fights you for
// control. Esc stops it from any state; the controls in the Copilot panel
// (marked data-pz-control-ui) keep working.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import { subscribeDoIt, configureDoIt, stopDoIt, pauseDoIt, SPEEDS } from './doitStore.js'
import { IN_CONTROL } from '../../core/copilot/doit.js'
import { reducedMotion } from './guideStore.js'

// Copilot's own controls, and the app saving a file (a step that makes the
// PDF clicks a temporary download link): neither is you using the page.
const allowed = (t) => !!t?.closest?.('[data-pz-control-ui]') || !!t?.closest?.('a[download]')

export default function ControlLayer() {
  const navigate = useNavigate()
  const [st, setSt] = useState(null)
  useEffect(() => subscribeDoIt(setSt), [])
  useEffect(() => { configureDoIt({ navigate }) }, [navigate])

  const s = st?.session
  const inControl = !!s && IN_CONTROL.has(s.state)
  const running = s?.state === 'running'

  // Esc stops Copilot from any state it holds control in (DF-6).
  useEffect(() => {
    if (!inControl) return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault(); e.stopPropagation()
      stopDoIt('esc')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [inControl])

  // Input safety and interrupts while a step runs (DF-7, DF-8).
  useEffect(() => {
    if (!running) return undefined
    const block = (why) => (e) => {
      if (e.key === 'Escape' || allowed(e.target)) return
      e.preventDefault(); e.stopPropagation()
      pauseDoIt(why)
    }
    const onKey = block('You pressed a key, so Copilot paused. Nothing you typed reached the page.')
    const onPointer = block('You clicked the page, so Copilot paused. The click did not reach the page.')
    let moved = 0
    let since = 0
    const onMove = (e) => {
      const now = Date.now()
      if (now - since > 600) { moved = 0; since = now }
      moved += Math.abs(e.movementX ?? 0) + Math.abs(e.movementY ?? 0)
      if (moved > 240) { moved = 0; pauseDoIt('You moved the mouse, so Copilot paused.') }
    }
    const events = [['keydown', onKey], ['keypress', onKey], ['beforeinput', onKey], ['mousedown', onPointer], ['pointerdown', onPointer], ['click', onPointer], ['mousemove', onMove]]
    for (const [t, f] of events) window.addEventListener(t, f, true)
    return () => { for (const [t, f] of events) window.removeEventListener(t, f, true) }
  }, [running])

  if (!inControl) return null
  const c = st.cursor
  const glide = reducedMotion() ? 0 : (SPEEDS[st.speed] ?? SPEEDS.normal).glide
  const waiting = s.state === 'awaiting-gate' ? 'Waiting for your approval in Copilot.' : s.state === 'paused' ? 'Paused. Choose what to do in Copilot.' : s.state === 'stopping' ? 'Stopping after this step…' : null

  return (
    <div data-pz-guide="" className="pointer-events-none fixed inset-0 z-[60]">
      <div aria-hidden="true" className="absolute inset-0 shadow-control" />
      <div role="status" className="absolute left-1/2 top-2 flex max-w-[calc(100vw-32px)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-sm border border-copilot bg-copilot-tint px-3 py-1.5 text-caption text-ink shadow-pop">
        <Sparkles size={14} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />
        <span>{s.mode === 'dry' ? 'Copilot is showing you how; nothing will change. Press Esc to stop.'
          : s.mode === 'unattended' ? 'Copilot is running unattended. Keep this window open and your computer awake. Press Esc to stop.'
            : 'Copilot is in control. Press Esc to stop.'}</span>
        {waiting && <span className="font-normal">{waiting}</span>}
      </div>
      {c.visible && (
        <div
          className="absolute left-0 top-0"
          style={{ transform: `translate(${c.x}px, ${c.y}px)`, transition: `transform ${glide}ms cubic-bezier(0.4, 0, 0.2, 1)` }}
          data-testid="copilot-cursor"
        >
          <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden="true" className="fill-copilot stroke-page" strokeWidth="2" strokeLinejoin="round">
            <path d="M2 2 L2 21 L7.5 16 L11 24 L14.5 22.5 L11 14.5 L18.5 14.5 Z" />
          </svg>
          {c.ripple > 0 && <span key={c.ripple} aria-hidden="true" className="pz-ripple absolute left-0.5 top-0.5 h-8 w-8 rounded-md border-2 border-copilot" />}
          <span className="absolute left-5 top-5 whitespace-nowrap rounded-xs bg-copilot px-1.5 py-0.5 text-caption text-page">Copilot</span>
          {c.caption && <span className="absolute left-5 top-11 w-max max-w-[280px] rounded-xs border border-line bg-page px-2 py-1 text-caption font-normal text-ink shadow-pop">{c.caption}</span>}
        </div>
      )}
      <p className="sr-only" aria-live="polite">{c.caption}</p>
    </div>
  )
}
