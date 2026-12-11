// No dead ends (user, 2026-12-08): an empty, locked or "do X first" state
// offers the control that resolves it. Made-up data only.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import FrameFirst from '../FrameFirst.jsx'
import ClientRunBar from '../ClientRunBar.jsx'
import BusinessSummary from '../BusinessSummary.jsx'

function Where() {
  const { search } = useLocation()
  return <output data-testid="where">{search}</output>
}

describe('Define first', () => {
  it('says why and its Go to Define opens Define', () => {
    render(
      <MemoryRouter initialEntries={['/sprints/c1?phase=business&view=review']}>
        <FrameFirst pzId="business.to-frame" />
        <Where />
      </MemoryRouter>,
    )
    expect(screen.getByText('Describe the problem in Define to draft from it.')).toBeTruthy()
    const go = screen.getByRole('button', { name: 'Go to Define' })
    expect(go.getAttribute('data-pz-id')).toBe('business.to-frame')
    fireEvent.click(go)
    expect(screen.getByTestId('where').textContent).toBe('?phase=frame')
  })

  it('takes its own reason', () => {
    render(<MemoryRouter><FrameFirst pzId="validate.to-frame">Describe the problem in Define to draft hypotheses.</FrameFirst></MemoryRouter>)
    expect(screen.getByText('Describe the problem in Define to draft hypotheses.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Go to Define' })).toBeTruthy()
  })
})

describe('The drafting bar', () => {
  const run = (state) => ({ state, stop: vi.fn(), dismiss: vi.fn(), retry: vi.fn() })

  it('offers Retry this step once per failed step, and it drafts only that step', () => {
    const r = run({
      running: false, done: 3, total: 3, added: 2, needs: [],
      problems: [
        { text: 'Journey maps: the model did not answer.', retry: ['journeys'] },
        { text: 'Journey maps: the model did not answer.', retry: ['journeys'] },
        { text: 'Hypotheses: the model did not answer.', retry: ['hypotheses'] },
      ],
    })
    render(<ClientRunBar run={r} onReview={() => {}} goTo={() => {}} />)
    const retries = screen.getAllByRole('button', { name: 'Retry this step' })
    expect(retries).toHaveLength(2)
    fireEvent.click(retries[1])
    expect(r.retry).toHaveBeenCalledWith(['hypotheses'])
  })

  it('gives every step waiting on you a button', () => {
    const goTo = vi.fn()
    const r = run({ running: false, done: 0, total: 0, added: 0, problems: [], needs: [{ section: 'personas', label: 'Personas', need: 'Add user intents first.' }] })
    render(<ClientRunBar run={r} onReview={() => {}} goTo={goTo} />)
    fireEvent.click(screen.getByRole('button', { name: 'Go to Personas' }))
    expect(goTo).toHaveBeenCalledWith('research', 'draft-personas', 'personas')
  })
})

describe('What you have so far', () => {
  const sum = { cards: 0, steps: 0, stakeholders: 0, pending: 0, emptyBlocks: [{ key: 'segments', label: 'Customer segments' }], notHeard: [], bottlenecks: [], total: 0 }

  it('starts filling each empty item', () => {
    const onBlock = vi.fn()
    const addPeople = vi.fn()
    render(<BusinessSummary sum={sum} onBlock={onBlock} onAdd={(sec) => (sec === 'stakeholders' ? addPeople : null)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a card to Customer segments' }))
    expect(onBlock).toHaveBeenCalledWith('segments')
    fireEvent.click(screen.getByRole('button', { name: 'Add a stakeholder' }))
    expect(addPeople).toHaveBeenCalled()
    // No handler for operations (not on this project's path): no button that does nothing.
    expect(screen.queryByRole('button', { name: 'Add a step' })).toBeNull()
  })
})
