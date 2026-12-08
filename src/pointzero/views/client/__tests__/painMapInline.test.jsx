// The pain point map on a path with no journey map: its empty state must still
// lead somewhere (user, 2026-12-08: "Users should never come to a deadend").
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ResearchPhase from '../ResearchPhase.jsx'

const stub = (item) => ({ item, latest: { current: item }, save: vi.fn() })
const item = {
  id: 'p1', name: 'Fake gym project', projectMode: 'client_discovery',
  pathPlan: { steps: [{ key: 'painMap' }] },
  personas: [{ id: 'pe1', text: 'Front desk lead at a fake gym' }],
}

describe('Pain points without the journey map on the path', () => {
  it('has no Journey maps tab, and adds the first stage right here', () => {
    render(<MemoryRouter><ResearchPhase s={stub(item)} /></MemoryRouter>)
    expect(screen.queryByRole('radio', { name: /Journey maps/ })).toBeNull()
    expect(screen.getByText('No stages yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Draft the journey' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add the first stage' }))
    expect(screen.getByRole('button', { name: 'Add the stage' })).toBeInTheDocument()
    expect(screen.queryByText('No stages yet')).toBeNull()
  })
  it('sends drafted stages to review, instead of offering another draft', () => {
    const drafted = { ...item, journeys: [{ id: 'st1', kind: 'stage', personaId: 'pe1', text: 'Finds the gym online', review: 'pending' }] }
    render(<MemoryRouter><ResearchPhase s={stub(drafted)} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('radio', { name: /Pain points/ }))
    expect(screen.getByText('Drafts to review')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Draft the journey' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Review the drafts' }))
    expect(screen.getByRole('radio', { name: /Journey maps/ })).toHaveAttribute('aria-checked', 'true')
  })
})
