import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../researchClient.js', () => ({ researchClient: vi.fn(async () => ({ suggestions: 0, results: 0, problem: 'x', stopped: false })) }))
import ClientResearch from '../ClientResearch.jsx'

const stub = (item) => ({ item, latest: { current: item }, save: vi.fn() })
const named = { id: 'c', projectMode: 'client_discovery', clientProfile: { clientName: 'Northgate Gyms' }, anonymize: { enabled: false } }

describe('Research the client card', () => {
  it('offers the search for a named client with Anonymize off, with the privacy note', () => {
    render(<ClientResearch s={stub(named)} />)
    expect(screen.getByRole('button', { name: 'Search the web' })).toBeEnabled()
    expect(screen.getByText(/client's name, to the search engines/)).toBeInTheDocument()
    expect(screen.getByLabelText('Search 1')).toHaveValue('"Northgate Gyms"')
  })
  it('explains why not when the client is anonymized, and offers no search', () => {
    render(<ClientResearch s={stub({ ...named, anonymize: { enabled: true } })} />)
    expect(screen.getByText(/Anonymize is on/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Search the web' })).toBeNull()
    // No dead end: the way to the setting is a button.
    expect(screen.getByRole('button', { name: 'Go to the Anonymize setting' })).toBeInTheDocument()
  })
  it('explains why not when there is no name', () => {
    render(<ClientResearch s={stub({ ...named, clientProfile: {} })} />)
    expect(screen.getByText(/Add the client's name in About the client first/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Search the web' })).toBeNull()
    expect(screen.getByRole('button', { name: "Add the client's name" })).toBeInTheDocument()
  })
  it('lists suggestions with their pages; Use is off for a field the client told you', () => {
    const item = {
      ...named,
      knownUnknown: { industry: { state: 'known-client' } },
      clientProfile: { clientName: 'Northgate Gyms', industry: 'Gyms' },
      clientResearch: {
        ranAt: '2026-12-04T10:00:00Z', queries: [{ query: 'q', count: 1, error: null }], problem: null,
        results: [{ id: 'R1', url: 'https://northgate.example/about', title: 'About Northgate', domain: 'northgate.example' }],
        suggestions: [
          { id: 'cr1', field: 'size', value: 'Five gyms.', sources: ['R1'], status: 'new' },
          { id: 'cr2', field: 'industry', value: 'Fitness', sources: ['R1'], status: 'new' },
        ],
      },
    }
    const s = stub(item)
    render(<ClientResearch s={s} />)
    expect(screen.getAllByRole('link', { name: /About Northgate/ })[0]).toHaveAttribute('href', 'https://northgate.example/about')
    const [useSize, useIndustry] = screen.getAllByRole('button', { name: 'Use' })
    expect(useIndustry).toBeDisabled()
    fireEvent.click(useSize)
    expect(s.save).toHaveBeenCalledWith(expect.objectContaining({ clientProfile: expect.objectContaining({ size: 'Five gyms.' }) }))
  })
})
