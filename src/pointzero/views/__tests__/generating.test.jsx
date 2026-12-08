// While the AI generates (user, 2026-12-02): the progress block scrolls to
// where the content arrives, keeps following it as it streams, stops
// following once the person scrolls away, and shows a progress animation.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Generating } from '../../design/components/Generating.jsx'

let scrolls
beforeEach(() => {
  scrolls = 0
  Element.prototype.scrollIntoView = vi.fn(() => { scrolls++ })
  // Off screen, so following is needed.
  Element.prototype.getBoundingClientRect = vi.fn(() => ({ top: 2000, bottom: 2100, left: 0, right: 100, width: 100, height: 100 }))
})

describe('Generating', () => {
  it('scrolls into view when it appears and shows a progress bar, the step and Stop', () => {
    render(<Generating label="Drafting hypotheses from Define…" action={<button type="button">Stop</button>} />)
    expect(scrolls).toBe(1)
    const box = screen.getByRole('status')
    expect(box.textContent).toMatch(/Drafting hypotheses from Define…/)
    expect(box.textContent).toMatch(/Elapsed/)
    expect(box.querySelector('.pz-progress-bar')).toBeTruthy()
    expect(box.querySelectorAll('.pz-skeleton')).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy()
  })

  it('follows streamed content, until the person scrolls away', () => {
    const { rerender } = render(<Generating label="Writing…" follow="a" lines={0} />)
    rerender(<Generating label="Writing…" follow="ab" lines={0} />)
    expect(scrolls).toBe(2)
    fireEvent.wheel(window)
    rerender(<Generating label="Writing…" follow="abc" lines={0} />)
    expect(scrolls).toBe(2)
  })

  it('leaves the page alone when it is already on screen', () => {
    Element.prototype.getBoundingClientRect = vi.fn(() => ({ top: 300, bottom: 400, left: 0, right: 100, width: 100, height: 100 }))
    render(<Generating label="Writing…" />)
    expect(scrolls).toBe(0)
  })
})
