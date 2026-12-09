// The compact score gauge on the overview's Decision card (user, 2026-12-09:
// "compact this score graph"): one row, the arc beside the number. Fake data only.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ScoreGauge } from '../sprint/parts.jsx'

describe('compact score gauge', () => {
  it('puts the score, band and note beside a small arc, with no tick labels', () => {
    const { container } = render(<ScoreGauge score={69} compact note="Computed by PointZero" />)
    expect(container.firstChild.className).toContain('flex flex-wrap items-center')
    expect(screen.getByText('69').getAttribute('data-pz-role')).toBe('score')
    expect(container.textContent).toContain('Validate band, 1 below Build')
    expect(screen.getByText('Computed by PointZero')).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/^Score 69 of 100/)
    expect(container.querySelectorAll('span[aria-hidden="true"]').length).toBe(0)
  })

  it('keeps the full gauge, with tick labels, when not compact', () => {
    const { container } = render(<ScoreGauge score={72} />)
    expect(container.querySelectorAll('span[aria-hidden="true"]').length).toBe(5)
    expect(container.textContent).toContain('In the Build band')
  })
})
