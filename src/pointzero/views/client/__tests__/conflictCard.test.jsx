// The conflict card (mockup approved 2026-12-08): both sides word for word,
// nothing chosen for you, and a reason required where the mockup asks for one.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ConflictCard from '../ConflictCard.jsx'
import { addConflict, openConflicts } from '../../../core/conflicts.js'
import { questionsOf } from '../../../core/questions.js'
import { addHypothesis, setStatus, register } from '../../../core/hypotheses.js'
import HypothesisCard from '../HypothesisCard.jsx'

const item = () => addConflict({ id: 'c1', projectMode: 'client_discovery', clientProfile: {}, knownUnknown: {}, hypotheses: [] }, {
  kind: 'fact', key: 'size', about: 'Size', found: 'code',
  sides: [
    { label: 'brief.pdf', file: 'brief.pdf', value: '14 stores', quote: 'Northwind runs 14 stores with about 220 staff.' },
    { label: 'review.docx', file: 'review.docx', value: '22 stores', quote: 'The chain now has 22 stores across the region.' },
  ],
}).item

const show = (it, save) => render(<MemoryRouter><ConflictCard item={it} conflict={openConflicts(it)[0]} save={save} /></MemoryRouter>)

describe('ConflictCard', () => {
  it('shows both sides word for word and what it changes', () => {
    show(item(), vi.fn())
    expect(screen.getByText('“Northwind runs 14 stores with about 220 staff.”')).toBeTruthy()
    expect(screen.getByText('“The chain now has 22 stores across the region.”')).toBeTruthy()
    expect(screen.getByText(/left out of the analysis, the scorecard and the proposal/)).toBeTruthy()
    expect(screen.getByText(/Found by PointZero: the figures differ by 36%/)).toBeTruthy()
  })

  it('using a side saves that value and closes the conflict', async () => {
    const save = vi.fn(async () => {})
    show(item(), save)
    fireEvent.click(screen.getByRole('button', { name: 'Use “review.docx”' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    const saved = save.mock.calls[0][0]
    expect(saved.clientProfile.size).toBe('22 stores')
    expect(openConflicts(saved)).toHaveLength(0)
  })

  it('both are right needs a note before it saves', () => {
    const save = vi.fn()
    show(item(), save)
    fireEvent.click(screen.getByRole('button', { name: 'Both are right: different scope' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/how the two differ/)
  })

  it('ask the client adds a linked question and keeps it open', async () => {
    const save = vi.fn(async () => {})
    show(item(), save)
    fireEvent.click(screen.getByRole('button', { name: 'Ask the client' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    const saved = save.mock.calls[0][0]
    expect(questionsOf(saved)[0].supportsIds).toEqual([{ kind: 'fact', key: 'size' }])
    expect(openConflicts(saved)).toHaveLength(1)
  })
})

describe('a disputed hypothesis card', () => {
  it('is marked Disputed, shows Low confidence with the reason, and is high priority again', () => {
    const base = addHypothesis({ id: 'c2', projectMode: 'client_discovery', clientProfile: {}, knownUnknown: {}, hypotheses: [] },
      { statement: 'We believe that most refill calls ask whether the prescription is ready.', type: 'user' }, { at: '2026-12-01T10:00:00Z' })
    const validated = setStatus(base.item, base.hypothesis.id, 'validated', { by: 'you', at: '2026-12-01T10:00:00Z', note: '7 of 9 interviewees' })
    const it2 = addConflict(validated, { kind: 'hypothesis', key: base.hypothesis.id, about: 'H-01', found: 'agent', sides: [
      { label: 'Why it is Validated', value: '7 of 9 interviewees' },
      { label: 'review.docx', file: 'review.docx', value: 'Mostly stock questions', quote: 'Most refill calls are about whether an item is in stock.' },
    ] }).item
    const h = register(it2)[0]
    render(<MemoryRouter><HypothesisCard item={it2} h={h} refLabel="H-01" saveItem={vi.fn()} onEdit={vi.fn()} onStatus={vi.fn()} onRisk={vi.fn()} /></MemoryRouter>)
    expect(screen.getByText('Disputed')).toBeTruthy()
    expect(screen.getByText(/Disputed: a client document says otherwise, so it counts as Low until you settle the conflict \(High without it\)\./)).toBeTruthy()
    const confidence = screen.getByText('Confidence (computed by PointZero)').nextElementSibling
    expect(confidence.textContent).toMatch(/^Low: Disputed/)
    expect(screen.getAllByText(/^Priority/).map((el) => el.textContent)).toContain('Priority High')
  })
})
