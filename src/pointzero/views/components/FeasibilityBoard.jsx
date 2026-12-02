// src/pointzero/views/components/FeasibilityBoard.jsx — the feasibility matrix
// as a 2×2 board of sticky notes (the user's reference, 2026-12-02).
//
// Across: how much a factor counts (its weight). The middle line is a fair
// share of the weight, so a note right of it counts for more than its share.
// Up: how feasible it is (its score, 1–10; the middle line is 5.5).
// Each factor is one note; selecting it opens that row in the table, where the
// score is edited. Position, colour and the quadrant name all say the same
// thing, so colour is never the only cue.

import { useMemo } from 'react'
import { Sparkles } from 'lucide-react'
import { QUADRANTS, placeFactors } from './feasibilityLayout.js'

const NOTE_W = 148   // px, also used to keep notes inside the board
const NOTE_H = 76

export default function FeasibilityBoard({ factors, onOpen }) {
  const notes = useMemo(() => placeFactors(factors), [factors])
  return (
    <figure className="flex flex-col gap-2" aria-label="Feasibility matrix: importance against feasibility">
      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        {/* The feasibility axis, top to bottom. */}
        <div className="flex flex-col justify-between py-1 text-caption font-normal text-ink [writing-mode:vertical-rl] rotate-180" aria-hidden="true">
          <span>Least feasible</span>
          <span>Most feasible</span>
        </div>

        <div className="relative h-[480px] overflow-hidden rounded-xs border-2 border-ink bg-page">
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

          {notes.map(({ f, index, score, x, ny, quadrant }, i) => (
            <button
              key={f.name ?? index}
              type="button"
              data-pz-id="analyse.feasibility.note"
              data-pz-entity-id={f.name}
              onClick={() => onOpen?.(index)}
              title={f.rationale}
              aria-label={`${f.name}: score ${score} of 10, weight ${f.weightPct}%, ${QUADRANTS[quadrant].label}. Open in the table.`}
              className={`pz-note absolute flex flex-col gap-1 rounded-xs border p-2 text-left shadow-card transition-[box-shadow,transform] duration-200 ease-out-soft hover:z-10 hover:-translate-y-0.5 hover:shadow-raised ${QUADRANTS[quadrant].cls}`}
              style={{
                width: NOTE_W,
                minHeight: NOTE_H,
                // Kept inside the board: the note's own size is taken off the travel.
                left: `calc(${x} * (100% - ${NOTE_W + 24}px) + 12px)`,
                top: `calc(${1 - ny} * (100% - ${NOTE_H + 40}px) + 28px)`,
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
          ))}
        </div>

        {/* The importance axis, left to right. */}
        <div />
        <div className="flex justify-between pt-1.5 text-caption font-normal text-ink" aria-hidden="true">
          <span>Least important</span>
          <span>Most important</span>
        </div>
      </div>
      <figcaption className="text-caption font-normal text-ink">
        Each note is a factor: its score (how feasible, 1–10) and its weight (how much it counts). The middle lines are a score of 5.5 and a fair share of the weight. Select a note to edit it in the table.
      </figcaption>
    </figure>
  )
}
