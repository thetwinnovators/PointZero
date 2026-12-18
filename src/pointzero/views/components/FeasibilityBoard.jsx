// src/pointzero/views/components/FeasibilityBoard.jsx — the feasibility matrix
// as a 2×2 board of sticky notes (the user's reference, 2026-12-02).
//
// Across: how much a factor counts (its weight). The middle line is a fair
// share of the weight, so a note right of it counts for more than its share.
// Up: how feasible it is (its score, 1–10; the middle line is 5.5).
// Each factor is one note. Drag a note to where you think it belongs (user,
// 2026-12-02): up and down sets your score, left and right sets its weight
// (the other weights shift so they still add up to 100%). The arrow keys do the
// same on a focused note; a click or Enter opens the note: its reason, its
// numbers and what it adds to the total (user, 2026-12-05), with Edit in the
// table from there. The board is square, with its scales marked, and beside
// it a reading of what it shows, worked out from the same numbers.
// Each factor has a dot at its exact point; its note sits in the same quadrant,
// near the dot and clear of the others (user, 2026-12-10; see arrangeNotes).
// Position, colour and the quadrant name all say the same thing, so colour is
// never the only cue.

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Sparkles, X, Table2 } from 'lucide-react'
import { QUADRANTS, placeFactors, arrangeNotes, valuesAt, boardReading } from './feasibilityLayout.js'
import { Dialog } from '../../design/components/Dialog.jsx'
import Button from '../../design/components/Button.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'

const QUADRANT_ORDER = ['strength', 'risk', 'easy', 'watch']
const pct = (v) => `${Math.round(v)}%`

/** What the board shows, in figures and a few plain sentences. */
function Reading({ reading, onPick }) {
  const { weighted, fair, byQuadrant, strongest, riskiest, feasibleShare } = reading
  return (
    <aside aria-label="What the board shows" className="flex flex-col gap-5 rounded-xs border border-line p-5">
      <div className="flex flex-col gap-1">
        <h4 className="text-body font-semibold text-heading">What the board shows</h4>
        <p className="text-caption font-normal text-ink-soft">Worked out from the scores and weights on the board.</p>
      </div>
      <dl className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-0.5 rounded-xs bg-tray p-3">
          <dt className="text-caption font-normal text-ink-soft">Weighted feasibility</dt>
          <dd className="font-data text-h3 text-heading">{weighted.toFixed(1)}<span className="text-caption text-ink-soft">/10</span></dd>
        </div>
        <div className="flex flex-col gap-0.5 rounded-xs bg-tray p-3">
          <dt className="text-caption font-normal text-ink-soft">Weight on feasible factors</dt>
          <dd className="font-data text-h3 text-heading">{pct(feasibleShare)}</dd>
        </div>
      </dl>
      <table className="w-full text-caption">
        <caption className="sr-only">Factors and weight in each quadrant</caption>
        <thead>
          <tr className="text-left text-ink-soft">
            <th scope="col" className="pb-1 font-normal">Quadrant</th>
            <th scope="col" className="pb-1 text-right font-normal">Factors</th>
            <th scope="col" className="pb-1 text-right font-normal">Weight</th>
          </tr>
        </thead>
        <tbody>
          {QUADRANT_ORDER.map((q) => (
            <tr key={q} className="border-t border-line">
              <th scope="row" className="py-1.5 text-left font-normal text-ink">
                <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-xs border align-middle ${QUADRANTS[q].cls}`} aria-hidden="true" />{QUADRANTS[q].label}
              </th>
              <td className="py-1.5 text-right font-data text-ink">{byQuadrant[q].count}</td>
              <td className="py-1.5 text-right font-data text-ink">{pct(byQuadrant[q].weight)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col gap-2 text-caption font-normal text-ink">
        <li>
          {byQuadrant.risk.count
            ? <>Fix first holds {byQuadrant.risk.count} {byQuadrant.risk.count === 1 ? 'factor' : 'factors'} carrying {pct(byQuadrant.risk.weight)} of the weight. These count a lot and score {reading.mid} or lower.</>
            : <>Nothing sits in Fix first: no factor that counts a lot scores {reading.mid} or lower.</>}
        </li>
        {riskiest && (
          <li>Biggest drag on the total:{' '}
            <Button pzId="analyse.feasibility.reading-factor" variant="inline" data-pz-entity-id={riskiest.f.name} onClick={() => onPick(riskiest.index)}>{riskiest.f.name}</Button>
            {' '}({riskiest.score}/10 at {riskiest.f.weightPct}%).
          </li>
        )}
        {strongest && (
          <li>Strongest support:{' '}
            <Button pzId="analyse.feasibility.reading-factor" variant="inline" data-pz-entity-id={strongest.f.name} onClick={() => onPick(strongest.index)}>{strongest.f.name}</Button>
            {' '}({strongest.score}/10 at {strongest.f.weightPct}%).
          </li>
        )}
        <li className="text-ink-soft">The middle lines are a score of {reading.mid} and a fair share of the weight ({pct(fair)} each across {reading.n} factors).</li>
      </ul>
    </aside>
  )
}

/** One note, opened: why it scored what it did, and what it adds to the total. */
function NoteDetail({ note, fair, onClose, onEdit, onReevaluate = null }) {
  const { f, score, quadrant } = note
  const adds = (score * (f.weightPct ?? 0)) / 100
  return (
    <Dialog open onClose={onClose} pzId="analyse.feasibility.note-dialog" title={f.name}
      description={`${QUADRANTS[quadrant].label}: ${QUADRANTS[quadrant].hint.toLowerCase()}.`}
      close={<Button pzId="analyse.feasibility.note-close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={onClose} />}
      // Its actions in the footer, the main one last (user, 2026-12-10).
      footer={<>
        {/* No reason given: PointZero can score it again, with one (user, 2026-12-08: never a dead end). */}
        {!f.rationale && onReevaluate && (
          <Button pzId="analyse.feasibility.note-reevaluate" variant="agent" size="inner" icon={PointIcon} onClick={() => { onClose(); onReevaluate() }}>Reevaluate with PointZero</Button>
        )}
        <Button pzId="analyse.feasibility.note-edit" variant="primary" size="inner" icon={Table2} onClick={onEdit}>Edit in the table</Button>
      </>}>
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-3 gap-3">
          <div className="flex flex-col gap-0.5 rounded-xs bg-tray p-3">
            <dt className="text-caption font-normal text-ink-soft">Score{f.userScore != null ? ' (yours)' : ''}</dt>
            <dd className="font-data text-h3 text-heading">{score}<span className="text-caption text-ink-soft">/10</span></dd>
          </div>
          <div className="flex flex-col gap-0.5 rounded-xs bg-tray p-3">
            <dt className="text-caption font-normal text-ink-soft">Weight</dt>
            <dd className="font-data text-h3 text-heading">{f.weightPct ?? 0}%</dd>
            <dd className="text-caption font-normal text-ink-soft">Fair share {pct(fair)}</dd>
          </div>
          <div className="flex flex-col gap-0.5 rounded-xs bg-tray p-3">
            <dt className="text-caption font-normal text-ink-soft">Adds to the total</dt>
            <dd className="font-data text-h3 text-heading">{adds.toFixed(2)}</dd>
            <dd className="text-caption font-normal text-ink-soft">score × weight</dd>
          </div>
        </dl>
        {f.userScore != null && f.modelScore != null && f.userScore !== f.modelScore && (
          <p className="text-caption font-normal text-ink-soft">PointZero scored it {f.modelScore}/10; you moved it to {f.userScore}/10.</p>
        )}
        <div className="flex flex-col gap-1">
          <h4 className="flex items-center gap-1.5 text-body font-semibold text-heading">
            {f.aiReevaluated && <Sparkles size={14} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />}Why it scored this
          </h4>
          <p className="text-body text-ink">{f.rationale || 'No reason was given for this score.'}</p>
        </div>
      </div>
    </Dialog>
  )
}

const NOTE_W = 132   // px: two notes across a quadrant, so each sits in its own (user, 2026-12-10)
const NOTE_H = 76
const PAD_X = 12     // the gap kept at the left and right edges
const PAD_TOP = 28   // room for the quadrant names
const DRAG_FROM = 4  // px a pointer moves before a press becomes a drag

export default function FeasibilityBoard({ factors, onOpen, onMove, onReevaluate = null }) {
  const boardRef = useRef(null)
  const notes = useMemo(() => placeFactors(factors), [factors])
  const [drag, setDrag] = useState(null)   // { index, x0, y0, dx, dy, moved }
  const dropped = useRef(false)            // the click that ends a drag is not a click
  const [openIndex, setOpenIndex] = useState(null)
  const reading = useMemo(() => boardReading(notes), [notes])
  const opened = notes.find((n) => n.index === openIndex) ?? null
  // The board's size, to lay the notes out in px (it is square and follows its column).
  const [size, setSize] = useState(null)
  useLayoutEffect(() => {
    const el = boardRef.current
    if (!el) return undefined
    const read = () => { const r = el.getBoundingClientRect(); if (r.width > 0) setSize({ w: r.width, h: r.height }) }
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // A nominal size until measured (and in tests), so the layout always has numbers.
  const board = size ?? { w: 640, h: 640 }
  const spots = useMemo(() => arrangeNotes(notes, { w: board.w, h: board.h, noteW: NOTE_W, noteH: NOTE_H, edge: PAD_X, labelRoom: PAD_TOP }), [notes, board.w, board.h])

  // A drag moves the factor's exact point (its dot): where it lands sets the score and weight.
  function drop(note, d) {
    const spot = spots[notes.indexOf(note)]
    if (!spot || board.w <= 0 || board.h <= 0) return
    onMove?.(note.index, valuesAt(factors, (spot.dotX + d.dx) / board.w, 1 - (spot.dotY + d.dy) / board.h))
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
    <div className="grid items-start gap-6 pg-xl:grid-cols-[minmax(0,720px)_minmax(280px,1fr)]">
    <figure className="flex flex-col gap-2" aria-label="Priority matrix: importance against feasibility">
      <div className="grid grid-cols-[auto_auto_1fr] gap-x-2">
        {/* The feasibility axis, bottom to top (vertical text: a row runs down the page). */}
        <div className="flex flex-row justify-between py-1 text-caption font-normal text-ink-soft [writing-mode:vertical-rl] rotate-180" aria-hidden="true">
          <span>Least feasible</span>
          <span>Most feasible</span>
        </div>
        {/* Its scale: the score, 1 to 10. */}
        <div className="flex flex-col justify-between py-1 text-right font-data text-caption font-normal text-ink-soft" aria-hidden="true">
          <span>10</span><span>{reading.mid}</span><span>1</span>
        </div>

        <div ref={boardRef} className="pz-matrix relative aspect-square w-full touch-none overflow-hidden rounded-xs border-2 border-ink">
          {/* The cross that makes the four quadrants. */}
          <div aria-hidden="true" className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-ink" />
          <div aria-hidden="true" className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-ink" />
          {/* Quadrant names, in the outer corners. */}
          {[
            ['easy', 'left-3 top-2'], ['strength', 'right-3 top-2 text-right'],
            ['watch', 'bottom-2 left-3'], ['risk', 'bottom-2 right-3 text-right'],
          ].map(([q, pos]) => (
            <span key={q} className={`pointer-events-none absolute font-data text-caption font-normal uppercase tracking-[0.06em] text-ink-soft ${pos}`} title={QUADRANTS[q].hint}>
              {QUADRANTS[q].label}
            </span>
          ))}

          {/* Each factor's exact point, and a thin line to its note when the note had to
              sit away from it (user, 2026-12-10: placement with a logic behind it). */}
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            {notes.map((note, i) => {
              const sp = spots[i]
              if (!sp) return null
              const moving = drag?.index === note.index && drag.moved
              const dx = moving ? drag.dx : 0, dy = moving ? drag.dy : 0
              const cx = sp.dotX + dx, cy = sp.dotY + dy
              // The nearest point of the note's box to its dot.
              const nx = Math.max(sp.left + dx, Math.min(sp.left + dx + NOTE_W, cx))
              const ny2 = Math.max(sp.top + dy, Math.min(sp.top + dy + NOTE_H, cy))
              const far = Math.hypot(nx - cx, ny2 - cy) > 6
              return (
                <g key={note.f.name ?? note.index}>
                  {far && <line x1={cx} y1={cy} x2={nx} y2={ny2} className="stroke-ink-muted" strokeWidth={1} strokeDasharray="3 3" />}
                  <circle cx={cx} cy={cy} r={4} className="fill-ink stroke-page" strokeWidth={1.5} />
                </g>
              )
            })}
          </svg>

          {notes.map((note, i) => {
            const { f, index, score, quadrant } = note
            const sp = spots[i]
            const dragging = drag?.index === index && drag.moved
            return (
              <button
                key={f.name ?? index}
                type="button"
                data-pz-id="analyse.feasibility.note"
                data-pz-entity-id={f.name}
                title={f.rationale}
                aria-label={`${f.name}: score ${score} of 10, weight ${f.weightPct}%, ${QUADRANTS[quadrant].label}. ${onMove ? 'Arrow keys move it; ' : ''}Enter opens it.`}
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
                onClick={() => { if (dropped.current) { dropped.current = false; return } setOpenIndex(index) }}
                onKeyDown={(e) => onKey(e, note)}
                className={`pz-note absolute flex flex-col gap-1 rounded-xs border p-2 text-left ${onMove ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging ? 'z-20 shadow-raised' : 'shadow-card transition-[box-shadow,transform,left,top,translate] duration-200 ease-out-soft hover:z-10 focus-visible:z-10 hover:-translate-y-0.5 hover:shadow-raised'} ${QUADRANTS[quadrant].cls}`}
                style={{
                  width: NOTE_W,
                  minHeight: NOTE_H,
                  // Inside its dot's quadrant, as near the dot as the other notes allow (arrangeNotes).
                  left: sp.left,
                  top: sp.top,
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
                <span className="mt-auto flex items-center justify-between font-data text-caption font-normal text-ink-soft">
                  <span>{score}/10</span>
                  <span>{f.weightPct}%</span>
                </span>
              </button>
            )
          })}
        </div>

        {/* The importance axis, left to right, with its scale: the weight. */}
        <div />
        <div />
        <div className="flex flex-col gap-0.5 pt-1.5 text-caption font-normal text-ink-soft" aria-hidden="true">
          <div className="flex justify-between font-data"><span>0%</span><span>{pct(reading.fair)} (fair share)</span><span>{pct(2 * reading.fair)}+</span></div>
          <div className="flex justify-between"><span>Least important</span><span>Most important</span></div>
        </div>
      </div>
      <figcaption className="text-caption font-normal text-ink-soft">
        Each note is a factor: its score (how feasible, 1–10) and its weight (how much it counts). The middle lines are a score of 5.5 and a fair share of the weight.
        {onMove ? ' Drag a note to where you think it belongs: up or down sets your score, left or right its weight (the others adjust to keep 100%). Select a note to read why it scored what it did.' : ' Select a note to read why it scored what it did.'}
      </figcaption>
    </figure>
    <Reading reading={reading} onPick={setOpenIndex} />
    {opened && <NoteDetail note={opened} fair={reading.fair} onClose={() => setOpenIndex(null)} onEdit={() => { setOpenIndex(null); onOpen?.(opened.index) }} onReevaluate={onReevaluate} />}
    </div>
  )
}
