import { describe, it, expect } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import AllSources from '../AllSources.jsx'

const item = {
  stage5: { pillars: { Desirability: { evidence: [
    { id: 'e1', claim: 'c', source: 'llm', url: 'https://a.com/x', title: 'A report', domain: 'a.com', publishedDate: '2026-01-02' },
    { id: 'e2', claim: 'c', source: 'llm', url: 'javascript:alert(1)', title: 'bad' },
  ] } } },
  researchRaw: { r1: { queries: [{ pillar: 'Desirability', query: 'q', response: { results: [{ url: 'https://c.net/z', title: 'C page' }] } }] } },
  researchRuns: [{ id: 'r1' }],
}

describe('All sources in Decide', () => {
  it('lists each cited address as a link that opens in a new tab, and the unused search results', () => {
    render(<AllSources item={item} />)
    const card = screen.getByRole('region', { name: 'All sources' })
    const link = within(card).getByRole('link', { name: /A report/ })
    expect(link).toHaveAttribute('href', 'https://a.com/x')
    expect(link).toHaveAttribute('target', '_blank')
    expect(within(card).getByText('https://a.com/x')).toBeInTheDocument()
    expect(within(card).queryByText('bad')).toBeNull()
    fireEvent.click(within(card).getByText('Found by the searches but not used (1)'))
    expect(within(card).getByRole('link', { name: /C page/ })).toHaveAttribute('href', 'https://c.net/z')
  })
  it('says how to start when there is no research', () => {
    render(<AllSources item={{}} />)
    expect(screen.getByText(/No web research has run on this project yet/)).toBeInTheDocument()
  })
})
