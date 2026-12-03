// The search in the top bar (user, 2026-12-03): finds projects by name,
// problem or client on this computer, keeps an anonymized client hidden, and
// offers the words to Help. Keyboard: arrows, Enter, Esc.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const ITEMS = [
  { id: 'a', title: 'Gym member churn', problemStatement: 'Gym owners lose members in the first 90 days.', status: 'complete', updatedAt: '2026-12-01T10:00:00Z' },
  { id: 'b', title: 'Pharmacy queues', problemStatement: 'Patients wait too long at the counter of the gym-side pharmacy.', status: 'draft', updatedAt: '2026-12-02T10:00:00Z' },
  { id: 'c', title: 'Scout idea about gyms', status: 'proposed' },
  { id: 'd', mode: 'client', projectType: 'client', title: 'Refill reminders', clientProfile: { clientName: 'Northwind', problem: 'Refills are missed.' }, anonymize: { enabled: true, alias: 'the client' }, status: 'draft' },
]
vi.mock('../../core/storage.js', () => ({ loadItems: vi.fn(async () => ITEMS) }))

import { searchProjects } from '../../core/globalSearch.js'
import GlobalSearch from '../GlobalSearch.jsx'

describe('searchProjects', () => {
  it('ranks a match in the name above one in the text, and leaves Scout proposals out', () => {
    const hits = searchProjects(ITEMS, 'gym')
    expect(hits.map((h) => h.id)).toEqual(['a', 'b'])
  })
  it('needs every word', () => {
    expect(searchProjects(ITEMS, 'gym 90 days').map((h) => h.id)).toEqual(['a'])
    expect(searchProjects(ITEMS, 'gym nothing-like-this')).toEqual([])
  })
  it('does not find an anonymized client project by the client name', () => {
    expect(searchProjects(ITEMS, 'northwind')).toEqual([])
    expect(searchProjects(ITEMS, 'refills').map((h) => h.id)).toEqual(['d'])
  })
  it('returns nothing for an empty query', () => {
    expect(searchProjects(ITEMS, '   ')).toEqual([])
  })
})

function Where() {
  const l = useLocation()
  return <p data-testid="where">{l.pathname + l.search}</p>
}

function setup() {
  render(
    <MemoryRouter initialEntries={['/']}>
      <GlobalSearch />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  )
  return screen.getByRole('combobox', { name: 'Search projects and help' })
}

describe('GlobalSearch', () => {
  it('lists matching projects and opens one with the keyboard', async () => {
    const box = setup()
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'gym' } })
    await screen.findByRole('option', { name: /Gym member churn/ })
    expect(screen.getByRole('option', { name: /Search Help for “gym”/ })).toBeTruthy()
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(screen.getByRole('option', { name: /Pharmacy queues/ }).getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/sprints/b')
    expect(box.value).toBe('')
  })

  it('sends the words to Help', async () => {
    const box = setup()
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'verdict' } })
    expect(await screen.findByText('No projects match.')).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: /Search Help/ }))
    expect(screen.getByTestId('where').textContent).toBe('/help?q=verdict')
  })

  it('closes the list on Esc', async () => {
    const box = setup()
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'gym' } })
    await screen.findByRole('listbox')
    fireEvent.keyDown(box, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(box.getAttribute('aria-expanded')).toBe('false')
  })
})
