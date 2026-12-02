// src/pointzero/views/components/FeasibilityBoard.jsx — the feasibility matrix
// as a 2×2 board of sticky notes (the user's reference, 2026-12-02).
//
// Across: how much a factor counts (its weight). The middle line is a fair
// share of the weight, so a note right of it counts for more than its share.
// Up: how feasible it is (its score, 1–10; the middle line is 5.5).
// Each factor is one note. Drag a note to where you think it belongs (user,
// 2026-12-02): up and down sets your score, left and right sets its weight
// (the other weights shift so they still add up to 100%). The arrow keys do the
// same on a focused note; a click or Enter opens its row in the table.
// Position, colour and the quadrant name all say the same thing, so colour is
// never the only cue.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { QUADRANTS, placeFactors, valuesAt } from './feasibilityLayout.js'

const NOTE_W = 148   // px, also used to keep notes inside the board
const NOTE_H = 76
const PAD_X = 12     // the gap kept at the left and right edges
const PAD_TOP = 28   // room for the quadrant names
const PAD_BOTTOM = 12
const DRAG_FROM = 4  // px a pointer moves before a press becomes a drag

export default function FeasibilityBoard({ factors, onOpen, onMove }) {
  const boardRef = useRef(null)
  // The board's size, so notes are spaced for the room there really is.
  const [size, setSize] = useState(null)
  useEffect(() => {
    const el = boardRef.current
    if (!el) return
    const measure = () => { const r = el.getBoundingClientRect(); if (r.width) setSize({ w: r.width, h: r.height }) }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const notes = useMemo(() => {
    const tw = size && size.w - NOTE_W - 2 * PAD_X, th = size && size.h - NOTE_H - PAD_TOP - PAD_BOTTOM
    return placeFactors(factors, tw > 0 && th > 0 ? { gapX: (NOTE_W + 6) / tw, gapY: (NOTE_H + 6) / th } : {})
  }, [factors, size])
  const [drag, setDrag] = useState(null)   // { index, x0, y0, dx, dy, moved }
  const dropped = useRef(false)            // the click that ends a drag is not a click

  /** The board's travel for a note's top-left corner, in px. */
  const travel = () => {
    const r = boardRef.current?.getBoundingClientRect()
    return r ? { w: r.width - NOTE_W - 2 * PAD_X, h: r.height - NOTE_H - PAD_TOP - PAD_BOTTOM } : null
  }

  function drop(note, d) {
    const t = travel()
    if (!t || t.w <= 0 || t.h <= 0) return
    const x = (note.x * t.w + d.dx) / t.w
    const ny = 1 - ((1 - note.ny) * t.h + d.dy) / t.h
    onMove?.(note.index, valuesAt(factors, x, ny))
  }

  function onKey(e, note) {
    const score = note.score
    const step = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]
    if (!step || !onMove) return
    e.preventDefault()
    onMove(note.index, {
      score: Math.max(1, Math.min(10, score + step[1])),
      weightPct: Math.max(1, Math.min(100 - (factors.length - 1), (note.f.weightPct ?? 0) + step[0])),
    })
  }

  return (
    <figure className="flex flex-col gap-2" aria-label="Feasibility matrix: importance against feasibility">
      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        {/* The feasibility axis, bottom to top (vertical text: a row runs down the page). */}
        <div className="flex flex-row justify-between py-1 text-caption font-normal text-ink [writing-mode:vertical-rl] rotate-180" aria-hidden="true">
          <span>Least feasible</span>
          <span>Most feasible</span>
        </div>

        <div ref={boardRef} className="pz-matrix relative h-[480px] touch-none overflow-hidden rounded-xs border-2 border-ink">
          {/* The cross that makes the four quadrants. */}
          <div aria-hidden="true" className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-ink" />
          <div aria-hidden="true" className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-ink" />
          {/* Quadrant names, in the outer corners. */}
          {[
            ['easy', 'left-3 top-2'], ['strength', 'right-3 top-2 text-right'],
            ['watch', 'bottom-2 left-3'], ['risk', 'bottom-2 right-3 text-right'],
          ].map(([q, pos]) => (
            <span key={q} className={`pointer-events-none absolute font-mono text-caption font-normal uppercase tracking-[0.06em] text-ink ${pos}`} title={QUADRANTS[q].hint}>
              {QUADRANTS[q].label}
            </span>
          ))}

          {notes.map((note, i) => {
            const { f, index, score, x, ny, quadrant } = note
            const dragging = drag?.index === index && drag.moved
            return (
              <button
                key={f.name ?? index}
                type="button"
                data-pz-id="analyse.feasibility.note"
                data-pz-entity-id={f.name}
                title={f.rationale}
                aria-label={`${f.name}: score ${score} of 10, weight ${f.weightPct}%, ${QUADRANTS[quadrant].label}. ${onMove ? 'Arrow keys move it; ' : ''}Enter opens it in the table.`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  e.currentTarget.setPointerCapture?.(e.pointerId)
                  setDrag({ index, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false })
                }}
                onPointerMove={(e) => {
                  if (drag?.index !== index) return
                  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0
                  setDrag({ ...drag, dx, dy, moved: drag.moved || (!!onMove && Math.hypot(dx, dy) > DRAG_FROM) })
                }}
                onPointerUp={() => {
                  if (drag?.index !== index) return
                  if (drag.moved) { drop(note, drag); dropped.current = true }
                  setDrag(null)
                }}
                onPointerCancel={() => setDrag(null)}
                // A press that did not move is a click (also Enter and Space).
                onClick={() => { if (dropped.current) { dropped.current = false; return } onOpen?.(index) }}
                onKeyDown={(e) => onKey(e, note)}
                className={`pz-note absolute flex flex-col gap-1 rounded-xs border p-2 text-left ${onMove ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging ? 'z-20 shadow-raised' : 'shadow-card transition-[box-shadow,transform,left,top] duration-200 ease-out-soft hover:z-10 hover:-translate-y-0.5 hover:shadow-raised'} ${QUADRANTS[quadrant].cls}`}
                style={{
                  width: NOTE_W,
                  minHeight: NOTE_H,
                  // Kept inside the board: the note's own size is taken off the travel.
                  left: `calc(${x} * (100% - ${NOTE_W + 2 * PAD_X}px) + ${PAD_X}px)`,
                  top: `calc(${1 - ny} * (100% - ${NOTE_H + PAD_TOP + PAD_BOTTOM}px) + ${PAD_TOP}px)`,
                  // translate and rotate, not transform: the entry animation holds transform.
                  translate: dragging ? `${drag.dx}px ${drag.dy}px` : undefined,
                  rotate: dragging ? '-1deg' : undefined,
                  animationDelay: `${i * 40}ms`,
                }}
              >
                <span className="line-clamp-2 text-caption font-medium text-ink">
                  {f.aiReevaluated && <Sparkles size={12} strokeWidth={1.5} className="mr-1 inline text-copilot" aria-hidden="true" />}
                  {f.name}
                </span>
                <span className="mt-auto flex items-center justify-between font-mono text-caption font-normal text-ink">
                  <span>{score}/10</span>
                  <span>{f.weightPct}%</span>
                </span>
              </button>
            )
          })}
        </div>

        {/* The importance axis, left to right. */}
        <div />
        <div className="flex justify-between pt-1.5 text-caption font-normal text-ink" aria-hidden="true">
          <span>Least important</span>
          <span>Most important</span>
        </div>
      </div>
      <figcaption className="text-caption font-normal text-ink">
        Each note is a factor: its score (how feasible, 1–10) and its weight (how much it counts). The middle lines are a score of 5.5 and a fair share of the weight.
        {onMove ? ' Drag a note to where you think it belongs: up or down sets your score, left or right its weight (the others adjust to keep 100%). Select a note to open it in the table.' : ' Select a note to edit it in the table.'}
      </figcaption>
    </figure>
  )
}
