// The composer (FR-3: Start disabled with a reason; proposed, editable title)
// and the Projects list (coverage beside the score, filters, delete with undo).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [], deleted: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => ({ ...i }))),
  saveItem: vi.fn(async (it) => { store.saved.push(it) }),
  deleteItem: vi.fn(async (id) => { store.deleted.push(id) }),
  createItem: (title, problemStatement) => ({ id: 'vf_new', title, problemStatement, status: 'draft', createdAt: 'x', updatedAt: 'x' }),
}))
vi.mock('../../core/api.js', () => ({ scoutIdeas: vi.fn(), attachmentInfo: vi.fn(async () => ({ remote: false })) }))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))

import HomeView from '../home/HomeView.jsx'
import { getCopilotHost } from '../../core/copilot/host.js'
import IdeasView from '../ideas/IdeasView.jsx'
import ToastContainer from '../../ui/ToastContainer.jsx'
import { _reset as resetToasts } from '../../ui/toastStore.js'

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const at = (path, el) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="*" element={<>{el}<Where /><ToastContainer /></>} /></Routes>
  </MemoryRouter>,
)

const pillars = (s) => Object.fromEntries(['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility'].map((n) => [n, { score: s }]))

beforeEach(() => { store.items = []; store.saved = []; store.deleted = []; resetToasts() })
afterEach(() => { vi.useRealTimers() })

describe('HomeView', () => {
  it('keeps Start disabled with the reason until the statement and title are valid', async () => {
    at('/', <HomeView />)
    const start = screen.getByRole('button', { name: 'Start new project' })
    expect(start.disabled).toBe(true)
    expect(screen.getByText('Describe the problem to start.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/Problem statement/), { target: { value: 'Too short.' } })
    expect(screen.getByText(/at least 40 characters/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/Problem statement/), { target: { value: 'Independent gym owners lose members in the first 90 days.' } })
    expect(screen.getByLabelText(/^Title/).value).toBe('Independent gym owners lose members in the first…')
    expect(start.disabled).toBe(false)

    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Gym churn' } })
    fireEvent.change(screen.getByLabelText(/Problem statement/), { target: { value: 'Independent gym owners lose members in the first 90 days, silently.' } })
    expect(screen.getByLabelText(/^Title/).value).toBe('Gym churn')   // an edited title is never overwritten

    fireEvent.click(screen.getByLabelText(/Research thoroughly/))
    fireEvent.click(start)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/sprints/vf_new?run=questions'))
    expect(store.saved[0]).toMatchObject({ title: 'Gym churn', deepResearchEnabled: true, researchSettings: { enabled: true } })
  })

  it('client form: Improve with Copilot works on the client problem, and Save as draft keeps it for later', async () => {
    at('/', <HomeView />)
    fireEvent.click(screen.getByLabelText(/Understand a client/))
    const improve = screen.getByRole('button', { name: 'Improve with Copilot' })
    const draft = screen.getByRole('button', { name: 'Save as draft' })
    expect(improve.disabled).toBe(true)
    expect(draft.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText(/The problem, in your words/), { target: { value: 'Patients ring the pharmacy' } })
    expect(improve.disabled).toBe(false)
    expect(getCopilotHost().composer().problemStatement).toBe('Patients ring the pharmacy')
    act(() => getCopilotHost().updateField('problemStatement', 'Patients ring the pharmacy repeatedly.', { by: 'copilot' }))
    expect(screen.getByLabelText(/The problem, in your words/).value).toBe('Patients ring the pharmacy repeatedly.')

    fireEvent.click(draft)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/ideas'))
    expect(store.saved[0]).toMatchObject({ problemStatement: 'Patients ring the pharmacy repeatedly.' })
  })

  it('one link to your projects, with how many are in progress', async () => {
    store.items = [{ id: '1', status: 'draft' }, { id: '2', status: 'failed' }, { id: '3', status: 'complete' }]
    at('/', <HomeView />)
    const link = (await screen.findByText(/Your projects/)).closest('a')
    expect(link.textContent).toBe('Your projects (2 in progress)')
    expect(link.getAttribute('href')).toBe('/ideas')
    expect([...document.querySelectorAll('a[href^="/ideas"]')]).toHaveLength(1)        // no second link to the same place
  })
})

describe('IdeasView', () => {
  beforeEach(() => {
    store.items = [
      { id: 'a', title: 'Alpha', status: 'complete', updatedAt: '2026-11-30T00:00:00Z', stage5: { pillars: pillars(8) } },
      { id: 'b', title: 'Beta', status: 'draft', updatedAt: '2026-12-01T00:00:00Z' },
      { id: 'p', title: 'Scouted', status: 'proposed', source: 'idea_scout', problemStatement: 'x' },
    ]
  })

  it('shows score with pillar and evidence coverage, and keeps proposals out of the list', async () => {
    at('/ideas', <IdeasView />)
    const card = (await screen.findByRole('link', { name: 'Alpha' })).closest('article')
    expect(within(card).getByText('80')).toBeTruthy()
    expect(within(card).getByLabelText('5 of 5 pillars scored')).toBeTruthy()
    expect(within(card).getByRole('meter', { name: 'Evidence coverage' }).getAttribute('aria-valuetext')).toBe('0 of 5 pillars backed')
    expect(within(card).getByText('Validate')).toBeTruthy()     // capped: no evidence
    expect(screen.getByText(/Suggested by Scout \(1\)/)).toBeTruthy()
    expect(screen.getAllByRole('article').filter((a) => a.dataset.pzEntity === 'sprint')).toHaveLength(2)
  })

  it('lists ideas and client projects under their own headings, and a client table without scores', async () => {
    store.items.push({ id: 'c', title: 'Clinic intake', status: 'draft', projectMode: 'client_discovery', updatedAt: '2026-12-01T00:00:00Z' })
    at('/ideas', <IdeasView />)
    const ideas = (await screen.findByRole('heading', { name: /Evaluate an idea/ })).closest('section')
    const clients = screen.getByRole('heading', { name: /Understand a client/ }).closest('section')
    expect(within(ideas).getByRole('link', { name: 'Alpha' })).toBeTruthy()
    expect(within(ideas).queryByRole('link', { name: 'Clinic intake' })).toBeNull()
    expect(within(clients).getByRole('link', { name: 'Clinic intake' })).toBeTruthy()
    expect(within(clients).getByText("Learn about a client's business and users, then form hypotheses to validate with them.")).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }))
    const clientTable = within(screen.getByRole('heading', { name: /Understand a client/ }).closest('section')).getByRole('table')
    expect(within(clientTable).getByText('What you know')).toBeTruthy()
    expect(within(clientTable).queryByText('Score')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Cards' }))   // the view is remembered; leave it as found
  })

  it('explains a scoring term from the manifest on keyboard focus, and Escape closes it', async () => {
    at('/ideas', <IdeasView />)
    const help = (await screen.findAllByRole('button', { name: 'What is Pillar coverage?' }))[0]
    fireEvent.focus(help)
    const tip = screen.getByRole('tooltip')
    expect(tip.textContent).toMatch(/How many of the five pillars have a score/)
    expect(help.getAttribute('aria-describedby')).toBe(tip.id)
    fireEvent.keyDown(help, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('applies the status filter from the address', async () => {
    at('/ideas?status=in-progress', <IdeasView />)
    expect(await screen.findByText('Beta')).toBeTruthy()
    expect(screen.queryByText('Alpha')).toBeNull()
  })

  it('hides a deleted project at once, and Undo keeps it', async () => {
    at('/ideas', <IdeasView />)
    await screen.findByText('Alpha')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }))
    expect(screen.queryByRole('link', { name: 'Alpha' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(11_000) })
    expect(store.deleted).toEqual([])
  })

  it('deletes for good after 10 seconds without Undo', async () => {
    at('/ideas', <IdeasView />)
    await screen.findByText('Beta')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Beta' }))
    await act(async () => { vi.advanceTimersByTime(10_000) })
    expect(store.deleted).toEqual(['b'])
  })
})
