// The feasibility matrix as a 2×2 board (user's reference, 2026-12-02):
// placement by weight and score, quadrant names, notes kept apart, a note
// opening its details (and from there its row in the editable table), and the
// reading beside the board (user, 2026-12-05).
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn() }))

import { placeFactors, arrangeNotes, valuesAt, moveFactor, boardReading } from '../components/feasibilityLayout.js'
import FeasibilityTable from '../components/FeasibilityTable.jsx'

const f = (name, weightPct, modelScore, userScore = null) => ({ name, weightPct, modelScore, userScore, rationale: `Why ${name}` })

describe('placeFactors', () => {
  it('puts important, feasible factors top right and important, hard ones bottom right', () => {
    const out = placeFactors([f('Tech', 40, 9), f('Legal', 40, 2), f('Brand', 10, 8), f('Ops', 10, 2)])
    const q = Object.fromEntries(out.map((p) => [p.f.name, p.quadrant]))
    expect(q).toEqual({ Tech: 'strength', Legal: 'risk', Brand: 'easy', Ops: 'watch' })
  })

  it('uses your own score over the model score', () => {
    const [p] = placeFactors([f('Tech', 50, 2, 9), f('Other', 50, 5)])
    expect(p.score).toBe(9)
    expect(p.quadrant).toBe('strength')
  })

  it('puts each note exactly at its weight and score, even when notes overlap (user, 2026-12-02)', () => {
    const out = placeFactors([f('A', 50, 6), f('B', 50, 6)])
    expect(out[0].x).toBeCloseTo(out[1].x)
    expect(out[0].ny).toBeCloseTo((6 - 1) / 9)
    expect(out[1].ny).toBeCloseTo(out[0].ny)
    expect(out.map((p) => p.stack)).toEqual([0, 1])     // the second fans out so both show
  })
})

// Placement with a logic behind it (user, 2026-12-10): each note sits wholly in
// its dot's quadrant, never across a middle line, and no two notes overlap.
describe('arrangeNotes', () => {
  const opts = { w: 640, h: 640, noteW: 132, noteH: 76 }
  const quadOf = (x, y) => (x >= 320 ? (y < 320 ? 'strength' : 'risk') : (y < 320 ? 'easy' : 'watch'))
  // The Harlan & Cole board's shape: nine factors, most of them near the middle.
  const nine = [f('Ease of build', 15, 7), f('Cost to build', 10, 6), f('Cost to maintain', 10, 5), f('Integration', 10, 6),
    f('Compliance', 10, 7), f('GTM difficulty', 10, 5), f('Willingness to pay', 10, 8), f('Competitive pressure', 10, 7), f('Problem severity', 15, 9)]

  it('keeps every note inside its own quadrant, with no overlaps', () => {
    const notes = placeFactors(nine)
    const out = arrangeNotes(notes, opts)
    out.forEach((s, i) => {
      expect(s.fits).toBe(true)
      expect(quadOf(s.left, s.top)).toBe(notes[i].quadrant)
      expect(quadOf(s.left + 131, s.top + 75)).toBe(notes[i].quadrant)
      expect(quadOf(s.dotX, s.dotY)).toBe(notes[i].quadrant)
    })
    for (let a = 0; a < out.length; a++) for (let b = a + 1; b < out.length; b++) {
      const A = out[a], B = out[b]
      const apart = A.left + 132 <= B.left || B.left + 132 <= A.left || A.top + 76 <= B.top || B.top + 76 <= A.top
      expect(apart).toBe(true)
    }
  })

  it('puts a lone note centred on its dot when there is room', () => {
    const [s] = arrangeNotes(placeFactors([f('Tech', 80, 9), f('Other', 20, 2)]), opts)
    expect(s.dotX).toBeGreaterThan(320)
    expect(Math.abs(s.left + 66 - s.dotX)).toBeLessThan(1)
    expect(Math.abs(s.top + 38 - s.dotY)).toBeLessThan(1)
  })
})

describe('moving a note (user, 2026-12-02)', () => {
  const four = [f('A', 40, 8), f('B', 30, 3), f('C', 20, 6), f('D', 10, 5)]

  it('reads a spot on the board as a score and a weight', () => {
    expect(valuesAt(four, 1, 1)).toEqual({ score: 10, weightPct: 50 })
    expect(valuesAt(four, 0, 0)).toEqual({ score: 1, weightPct: 1 })
    expect(valuesAt(four, 0.5, 0.5)).toEqual({ score: 6, weightPct: 25 })
  })

  it('sets your score and the weight, shifts the others to keep 100%, and keeps the model weight to go back to', () => {
    const out = moveFactor(four, 1, { score: 9, weightPct: 50 })
    expect(out[1]).toMatchObject({ userScore: 9, modelScore: 3, weightPct: 50, modelWeightPct: 30, placedByYou: true })
    expect(out.reduce((s, x) => s + x.weightPct, 0)).toBe(100)
    expect(out[0].weightPct).toBeGreaterThan(out[2].weightPct)              // the others keep their order
    expect(out.map((x) => x.modelWeightPct)).toEqual([40, 30, 20, 10])
  })

  it('arrow keys move a focused note and save the change', () => {
    const onChange = vi.fn()
    render(<FeasibilityTable factors={four} item={{ title: 'X' }} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole('button', { name: /^B: score 3 of 10/ }), { key: 'ArrowUp' })
    expect(onChange.mock.calls.at(-1)[0][1]).toMatchObject({ userScore: 4, weightPct: 30 })
    expect(screen.getByRole('button', { name: /^B: score 4 of 10/ })).toBeTruthy()
  })
})

describe('boardReading (user, 2026-12-05)', () => {
  it('sums the weight in each quadrant, the weighted score, and the factors that help and hurt most', () => {
    const r = boardReading(placeFactors([f('Tech', 40, 9), f('Legal', 40, 2), f('Brand', 10, 8), f('Ops', 10, 2)]))
    expect(r.weighted).toBeCloseTo((9 * 40 + 2 * 40 + 8 * 10 + 2 * 10) / 100)
    expect(r.byQuadrant.strength).toEqual({ count: 1, weight: 40 })
    expect(r.byQuadrant.risk).toEqual({ count: 1, weight: 40 })
    expect(r.feasibleShare).toBeCloseTo(50)
    expect(r.strongest.f.name).toBe('Tech')
    expect(r.riskiest.f.name).toBe('Legal')
  })
})

describe('FeasibilityTable board view', () => {
  const factors = [f('Technical complexity', 40, 8), f('Regulatory risk', 35, 3), f('Team', 25, 6)]
  // The editable table, not the quadrant summary beside the board.
  const editing = () => screen.queryByLabelText('Score for Regulatory risk, 1 to 10')

  it('shows the board first, one note per factor with its quadrant in the name, and what it shows beside it', () => {
    render(<FeasibilityTable factors={factors} item={{ title: 'X' }} />)
    const notes = screen.getAllByRole('button', { name: /Enter opens it\.$/ })
    expect(notes).toHaveLength(3)
    expect(screen.getByRole('button', { name: /^Regulatory risk: score 3 of 10, weight 35%, Fix first/ })).toBeTruthy()
    expect(screen.getByRole('complementary', { name: 'What the board shows' })).toBeTruthy()
    expect(editing()).toBeNull()
  })

  it('opens a note with its reason, and from there its row in the table with the score ready to edit', () => {
    render(<FeasibilityTable factors={factors} item={{ title: 'X' }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Regulatory risk:/ }))
    const dialog = screen.getByRole('dialog', { name: 'Regulatory risk' })
    expect(dialog.textContent).toContain('Why Regulatory risk')
    fireEvent.click(screen.getByRole('button', { name: 'Edit in the table' }))
    expect(document.activeElement).toBe(editing())
  })

  it('switches between Board and Table', () => {
    render(<FeasibilityTable factors={factors} item={{ title: 'X' }} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }))
    expect(editing()).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Board' }))
    expect(editing()).toBeNull()
  })
})
