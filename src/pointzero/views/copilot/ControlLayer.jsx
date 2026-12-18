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
// control. Moving the mouse does neither. At a decision point the page is
// yours: change anything Copilot wrote, then continue from the card. Esc
// stops it from any state; the controls in the Copilot panel (marked
// data-pz-control-ui) keep working.

import { useEffect, useState } from 'react'
import { PointIcon } from '../../design/components/Logo.jsx'
import { useNavigate } from 'react-router-dom'
import {  } from 'lucide-react'
import { subscribeDoIt, configureDoIt, stopDoIt, pauseDoIt, SPEEDS } from './doitStore.js'
import { IN_CONTROL } from '../../core/copilot/doit.js'
import { reducedMotion } from './guideStore.js'
import HumanCursor from './HumanCursor.jsx'

// Copilot's own controls, and the app saving a file (a step that makes the
// PDF clicks a temporary download link): neither is you using the page.
const allowed = (t) => !!t?.closest?.('[data-pz-control-ui]') || !!t?.closest?.('a[download]')

export default function ControlLayer() {
  const navigate = useNavigate()
  const [st, setSt] = useState(null)
  useEffect(() => subscribeDoIt(setSt), [])
  useEffect(() => { configureDoIt({ navigate }) }, [navigate])

  const s = st?.session
  // .0 typing a request before a run (typeRequest) holds control too: Esc stops it.
  const typing = !!st?.typing
  const inControl = (!!s && IN_CONTROL.has(s.state)) || typing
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
    const onKey = block('You pressed a key, so .0 paused. Nothing you typed reached the page.')
    const onPointer = block('You clicked the page, so .0 paused. The click did not reach the page.')
    // Moving the mouse is not using the page (user, 2026-12-02): you can
    // follow along, point at things or rest your hand without pausing Copilot.
    // Only a click or a key interrupts it.
    const events = [['keydown', onKey], ['keypress', onKey], ['beforeinput', onKey], ['mousedown', onPointer], ['pointerdown', onPointer], ['click', onPointer]]
    for (const [t, f] of events) window.addEventListener(t, f, true)
    return () => { for (const [t, f] of events) window.removeEventListener(t, f, true) }
  }, [running])

  if (!inControl) return null
  const c = st.cursor
  const glide = reducedMotion() ? 0 : (SPEEDS[st.speed] ?? SPEEDS.normal).glide
  const waiting = typing ? null : s.state === 'awaiting-gate' ? 'Your turn: change anything .0 wrote, here or in .0, then continue.' : s.state === 'paused' ? 'Paused. Choose what to do in .0.' : s.state === 'stopping' ? 'Stopping after this step…' : null

  return (
    <div data-pz-guide="" className="pointer-events-none fixed inset-0 z-[60]">
      <div aria-hidden="true" className="absolute inset-0 shadow-control" />
      <div role="status" className="absolute left-1/2 top-2 flex max-w-[calc(100vw-32px)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-sm border border-copilot bg-copilot-tint px-3 py-1.5 text-caption text-ink-soft shadow-pop">
        <PointIcon size={14} className="text-copilot" />
        <span>{typing ? '.0 is typing the request. Press Esc to stop.' : s.mode === 'dry' ? '.0 is showing you how; nothing will change. Press Esc to stop.'
          : s.setup ? '.0 is creating the project and opening its outcomes. Press Esc to stop.'
          : s.mode === 'unattended' ? '.0 is running unattended. Keep this window open and your computer awake. Press Esc to stop.'
            : '.0 is in control. Press Esc to stop.'}</span>
        {waiting && <span className="font-normal">{waiting}</span>}
      </div>
      {/* Fades out of the Copilot logo, then glides to each control on a steady arc. */}
      {c.visible && <HumanCursor target={{ x: c.x, y: c.y }} maxMs={glide} ripple={c.ripple} caption={c.caption} />}
      <p className="sr-only" aria-live="polite">{c.caption}</p>
    </div>
  )
}
