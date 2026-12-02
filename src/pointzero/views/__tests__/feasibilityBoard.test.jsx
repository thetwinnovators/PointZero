// The feasibility matrix as a 2×2 board (user's reference, 2026-12-02):
// placement by weight and score, quadrant names, no stacked notes, and a note
// opening its row in the editable table.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn() }))

import { placeFactors, valuesAt, moveFactor } from '../components/feasibilityLayout.js'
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

  it('nudges notes that would cover each other apart, and keeps them on the board', () => {
    const out = placeFactors([f('A', 25, 6), f('B', 25, 6), f('C', 25, 6), f('D', 25, 6), f('E', 25, 6), f('F', 25, 6)])
    for (const p of out) for (const q of out) {
      if (p !== q) expect(Math.abs(p.x - q.x) >= 0.26 || Math.abs(p.ny - q.ny) >= 0.22, `${p.f.name} covers ${q.f.name}`).toBe(true)
    }
    for (const p of out) { expect(p.ny).toBeGreaterThanOrEqual(0); expect(p.ny).toBeLessThanOrEqual(1); expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1) }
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

  it('a note you placed keeps its spot; the others step aside', () => {
    const placed = placeFactors([f('A', 25, 6), { ...f('B', 25, 6), placedByYou: true }])
    expect(placed[1].ny).toBeCloseTo((6 - 1) / 9)
    expect(placed[0].ny).not.toBeCloseTo(placed[1].ny)
  })

  it('arrow keys move a focused note and save the change', () => {
    const onChange = vi.fn()
    render(<FeasibilityTable factors={four} item={{ title: 'X' }} onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole('button', { name: /^B: score 3 of 10/ }), { key: 'ArrowUp' })
    expect(onChange.mock.calls.at(-1)[0][1]).toMatchObject({ userScore: 4, weightPct: 30 })
    expect(screen.getByRole('button', { name: /^B: score 4 of 10/ })).toBeTruthy()
  })
})

describe('FeasibilityTable board view', () => {
  const factors = [f('Technical complexity', 40, 8), f('Regulatory risk', 35, 3), f('Team', 25, 6)]

  it('shows the board first, one note per factor with its quadrant in the name', () => {
    render(<FeasibilityTable factors={factors} item={{ title: 'X' }} />)
    const notes = screen.getAllByRole('button', { name: /opens it in the table/ })
    expect(notes).toHaveLength(3)
    expect(screen.getByRole('button', { name: /^Regulatory risk: score 3 of 10, weight 35%, Fix first/ })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('opens a note in the table with its score ready to edit', () => {
    render(<FeasibilityTable factors={factors} item={{ title: 'X' }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Regulatory risk:/ }))
    expect(screen.getByRole('table')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText('Score for Regulatory risk, 1 to 10'))
  })

  it('switches between Board and Table', () => {
    render(<FeasibilityTable factors={factors} item={{ title: 'X' }} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }))
    expect(screen.getByRole('table')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Board' }))
    expect(screen.queryByRole('table')).toBeNull()
  })
})
