// Arrival (usability test, 2026-12-03): pages opened scrolled to the bottom
// and focus fell to the page body. Each step of the start now opens at the
// top with focus on the heading and says which step it is; a form that opens
// in place takes focus; focus on a control outside the changed content stays.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { useRef, useState } from 'react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => []),
  saveItem: vi.fn(async () => {}),
  createItem: (title, problemStatement) => ({ id: 'vf_new', title, problemStatement }),
}))
vi.mock('../../core/api.js', () => ({ scoutIdeas: vi.fn(), attachmentInfo: vi.fn(async () => ({ remote: false })) }))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))

import HomeView from '../home/HomeView.jsx'
import { useArrival, useFocusOnOpen } from '../../ui/arrival.js'

let scrolled
beforeEach(() => { scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {}) })
afterEach(() => { scrolled.mockRestore() })

const said = () => document.getElementById('pz-announcer')?.textContent

describe('arriving at the next step of the start', () => {
  it('a one-sentence idea goes on to the questions, which open at the top with focus on the heading', async () => {
    render(<MemoryRouter><HomeView /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: 'Gym members quit after a month' } })
    scrolled.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByRole('button', { name: /Continue to your path/ })).toBeTruthy()
    expect(scrolled).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(document.activeElement).toBe(h1)
    await waitFor(() => expect(said()).toBe('Step 2 of 3: a few quick questions'))

    // Back to the start: top again, focus on the heading again.
    scrolled.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(scrolled).toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }))
  })

  it('the first render is not an arrival: nothing scrolls or takes focus', () => {
    render(<MemoryRouter><HomeView /></MemoryRouter>)
    expect(scrolled).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(document.body)
  })
})

function Phases() {
  const [phase, setPhase] = useState('a')
  const region = useRef(null)
  useArrival(phase, { target: region, keepFocusOutside: region, message: () => `${phase} phase` })
  return (
    <>
      <nav><button type="button" onClick={() => setPhase('b')}>Tab B</button></nav>
      <div ref={region} role="region" aria-label="Phase">
        {phase === 'a' ? <button type="button" onClick={() => setPhase('b')}>Go on to B</button> : <p>Phase B</p>}
      </div>
    </>
  )
}

describe('arriving at another phase', () => {
  it('focus on a tab outside the phase stays; the page still goes to the top', () => {
    render(<Phases />)
    const tab = screen.getByRole('button', { name: 'Tab B' })
    tab.focus()
    fireEvent.click(tab)
    expect(scrolled).toHaveBeenCalled()
    expect(document.activeElement).toBe(tab)
  })

  it('focus inside the old phase moves to the new phase', () => {
    render(<Phases />)
    const inside = screen.getByRole('button', { name: 'Go on to B' })
    inside.focus()
    fireEvent.click(inside)
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Phase' }))
  })
})

function Opener() {
  const [open, setOpen] = useState(false)
  return open ? <Form onClose={() => setOpen(false)} /> : <button type="button" onClick={() => setOpen(true)}>Add what they said</button>
}
function Form({ onClose }) {
  const ref = useFocusOnOpen()
  return (
    <form ref={ref} aria-label="Add an entry">
      <select aria-label="Canvas block"><option>Revenue streams</option></select>
      <textarea aria-label="What you think" />
      <button type="button" onClick={onClose}>Cancel</button>
    </form>
  )
}

describe('a form that opens in place', () => {
  it('puts focus in its first text box, not on the page body', () => {
    render(<Opener />)
    fireEvent.click(screen.getByRole('button', { name: 'Add what they said' }))
    expect(document.activeElement).toBe(screen.getByLabelText('What you think'))
  })
})
