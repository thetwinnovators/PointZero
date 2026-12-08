// Research sources tab (user, 2026-12-08): the pages the search found, and,
// when search is down or has not run, places to look and searches to run
// yourself. Fake data only.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const api = vi.hoisted(() => ({ health: { ok: true } }))
vi.mock('../../../core/api.js', () => ({
  researchHealth: vi.fn(async () => ({ health: api.health })),
  testResearch: vi.fn(async () => ({ health: api.health })),
}))

import ResearchSources from '../ResearchSources.jsx'
import { _reset } from '../../../ui/toastStore.js'

const base = {
  id: 'p', projectMode: 'client_discovery',
  clientProfile: { clientName: 'Fakefit Leisure', industry: 'Gyms and fitness', geography: 'England', problemYours: 'Members cancel early.' },
  hypotheses: [{ id: 'h1', statement: 'We believe that members cancel in the first 60 days because no routine fits their week.', status: 'assumed', risk: 'high' }],
}
const show = (item) => render(<MemoryRouter><ResearchSources item={item} /></MemoryRouter>)

beforeEach(() => { _reset(); api.health = { ok: true } })

describe('Research sources', () => {
  it('with search down: says so, offers Try again and set up, and lists places and searches', async () => {
    api.health = { ok: false, message: 'The search service did not answer.' }
    show(base)
    expect(await screen.findByText('Web search is not working')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy()
    expect(screen.getByText('Set up web search')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Office for National Statistics/ }).getAttribute('href')).toMatch(/^https:\/\/www\.ons\.gov\.uk/)
    expect(screen.getAllByRole('button', { name: /Copy search/ }).length).toBeGreaterThanOrEqual(2)
    expect(document.body.textContent).not.toMatch(/Fakefit/i)
  })

  it('before any search: offers the place to run one', async () => {
    show(base)
    expect(await screen.findByText('No web search has run for this project yet')).toBeTruthy()
    expect(screen.getByText('Research the client')).toBeTruthy()
  })

  it('after a search: lists what it returned, with the rest folded', async () => {
    show({ ...base, clientResearch: { ranAt: '2026-12-08', queries: [{ query: 'q', count: 1 }], results: [{ id: 'r1', url: 'https://example.org/report', title: 'A fake report', domain: 'example.org' }] } })
    expect(await screen.findByText('Everything else the searches returned (1)')).toBeTruthy()
    expect(screen.getByRole('link', { name: /A fake report/ }).getAttribute('href')).toBe('https://example.org/report')
    await waitFor(() => expect(screen.getByText('Where to look yourself, and searches to run')).toBeTruthy())
    expect(screen.queryByText('Web search is not working')).toBeNull()
  })

  it('a failed client search shows the banner even with the service up', async () => {
    show({ ...base, clientResearch: { ranAt: '2026-12-08', queries: [{ query: 'q', error: 'No engines answered.' }], results: [] } })
    expect(await screen.findByText('The last web search failed')).toBeTruthy()
    expect(screen.getByText(/No engines answered/)).toBeTruthy()
  })
})
