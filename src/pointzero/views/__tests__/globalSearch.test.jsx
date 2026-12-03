// The search in the header: a labelled combobox that finds projects, pages
// and Help from anywhere, with the keyboard or the mouse.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [] }))
vi.mock('../../core/storage.js', async (orig) => ({ ...(await orig()), loadItems: vi.fn(async () => store.items.map((i) => ({ ...i }))) }))
const guide = vi.hoisted(() => ({ showMe: vi.fn() }))
vi.mock('../copilot/guideStore.js', async (orig) => ({ ...(await orig()), showMe: guide.showMe }))

import GlobalSearch from '../search/GlobalSearch.jsx'
import { loadItems } from '../../core/storage.js'

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
function open(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <GlobalSearch />
      <textarea aria-label="Some field" />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  )
}
const box = () => screen.getByRole('combobox', { name: 'Search projects and help' })
const where = () => screen.getByTestId('where').textContent

beforeEach(() => {
  guide.showMe.mockClear()
  store.items = [
    { id: 'a', title: 'Gym churn', problemStatement: 'Gym owners lose members.', updatedAt: '2026-11-01' },
    { id: 'b', title: 'Clinic waiting lists', problemStatement: 'Patients wait weeks.', prdNotes: 'Must work offline.', updatedAt: '2026-12-01' },
  ]
})

describe('the header search', () => {
  it('is a labelled combobox with a visible placeholder, closed at first', () => {
    open()
    const input = box()
    expect(input.getAttribute('placeholder')).toBe('Search projects and help')
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(input.getAttribute('aria-autocomplete')).toBe('list')
    expect(input.dataset.pzId).toBe('shell.search')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('shows recent projects on focus, read from storage then', async () => {
    open()
    fireEvent.focus(box())
    expect(loadItems).toHaveBeenCalled()
    const list = await screen.findByRole('listbox', { name: 'Search results' })
    expect(within(list).getByRole('group', { name: 'Recent projects' })).toBeTruthy()
    const opts = within(list).getAllByRole('option')
    expect(opts[0].textContent).toMatch(/Clinic waiting lists/)          // most recent first
    expect(box().getAttribute('aria-expanded')).toBe('true')
    expect(box().getAttribute('aria-controls')).toBe(list.id)
  })

  it('finds a project by its text and opens it at the phase with the arrow keys and Enter', async () => {
    open()
    fireEvent.focus(box())
    await waitFor(() => expect(screen.getAllByRole('option').length).toBe(2))
    fireEvent.change(box(), { target: { value: 'offline' } })
    const list = screen.getByRole('listbox')
    const projects = within(list).getByRole('group', { name: 'Projects' })
    expect(within(projects).getAllByRole('option')[0].textContent).toMatch(/Clinic waiting lists.*PRD notes: Must work offline/)
    // The first result is active; aria-activedescendant points at it.
    const first = within(list).getAllByRole('option')[0]
    expect(first.getAttribute('aria-selected')).toBe('true')
    expect(box().getAttribute('aria-activedescendant')).toBe(first.id)
    expect(screen.getAllByRole('status')[0].textContent).toMatch(/result/)
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(where()).toBe('/sprints/b?phase=build')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box().value).toBe('')
  })

  it('moves through results with the arrow keys, wrapping at the ends', async () => {
    open()
    fireEvent.focus(box())
    fireEvent.change(box(), { target: { value: 'projects' } })
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1))
    const opts = screen.getAllByRole('option')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[1].id)
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    expect(box().getAttribute('aria-activedescendant')).toBe(opts[opts.length - 1].id)
  })

  it('finds pages and Help entries; a page opens, a control opens with Show me', async () => {
    open('/ideas')
    fireEvent.focus(box())
    fireEvent.change(box(), { target: { value: 'settings' } })
    const pages = screen.getByRole('group', { name: 'Pages' })
    fireEvent.click(within(pages).getAllByRole('option')[0])
    expect(where()).toBe('/settings')

    fireEvent.focus(box())
    fireEvent.change(box(), { target: { value: 'copilot' } })
    const help = screen.getByRole('group', { name: 'Help' })
    const control = within(help).getAllByRole('option').find((o) => o.dataset.pzEntityId === 'control:shell.copilot')
    expect(control).toBeTruthy()
    fireEvent.click(control)
    expect(guide.showMe).toHaveBeenCalledWith('shell.copilot')
  })

  it('offers Help when nothing matches', () => {
    open()
    fireEvent.focus(box())
    fireEvent.change(box(), { target: { value: 'zzqqxx' } })
    expect(screen.getByText('No projects, pages or help topics match.')).toBeTruthy()
    expect(screen.getAllByRole('status')[0].textContent).toBe('No matches')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(where()).toBe('/help?q=zzqqxx')
  })

  it('Esc closes the list, then clears the field', () => {
    open()
    fireEvent.focus(box())
    fireEvent.change(box(), { target: { value: 'gym' } })
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box().value).toBe('gym')
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(box().value).toBe('')
  })

  it('/ moves to the search, but not while typing in a field; Ctrl+/ works anywhere', () => {
    open()
    const field = screen.getByLabelText('Some field')
    field.focus()
    act(() => { fireEvent.keyDown(field, { key: '/' }) })
    expect(document.activeElement).toBe(field)
    act(() => { fireEvent.keyDown(field, { key: '/', ctrlKey: true }) })
    expect(document.activeElement).toBe(box())
    box().blur()
    act(() => { fireEvent.keyDown(document.body, { key: '/' }) })
    expect(document.activeElement).toBe(box())
  })

  it('never sends what you type anywhere', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'))
    open()
    fireEvent.focus(box())
    fireEvent.change(box(), { target: { value: 'secret plan' } })
    await waitFor(() => expect(screen.getByRole('listbox')).toBeTruthy())
    for (const call of fetchSpy.mock.calls) expect(JSON.stringify(call)).not.toMatch(/secret/)
    fetchSpy.mockRestore()
  })
})
