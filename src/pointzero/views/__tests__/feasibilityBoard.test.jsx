// The feasibility matrix as a 2×2 board (user's reference, 2026-12-02):
// placement by weight and score, quadrant names, no stacked notes, and a note
// opening its row in the editable table.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn() }))

import { placeFactors } from '../components/feasibilityLayout.js'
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
    const out = placeFactors([f('A', 25, 6), f('B', 25, 6), f('C', 25, 6), f('D', 25, 6)])
    const ys = out.map((p) => p.ny)
    expect(new Set(ys.map((y) => y.toFixed(2))).size).toBe(4)
    for (const y of ys) { expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(1) }
  })
})

describe('FeasibilityTable board view', () => {
  const factors = [f('Technical complexity', 40, 8), f('Regulatory risk', 35, 3), f('Team', 25, 6)]

  it('shows the board first, one note per factor with its quadrant in the name', () => {
    render(<FeasibilityTable factors={factors} item={{ title: 'X' }} />)
    const notes = screen.getAllByRole('button', { name: /Open in the table/ })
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
