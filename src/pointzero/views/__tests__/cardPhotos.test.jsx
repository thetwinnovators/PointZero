// Card photos from Unsplash (user, 2026-12-02): with a key, a card without a
// photo asks the server for one (sending only the fallback topic word from the
// browser), shows it with the photographer's credit, and Change photo asks for
// another. Without a key, the bundled cover stays and there is no button.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => ({ ...i }))),
  saveItem: vi.fn(async () => {}),
  deleteItem: vi.fn(async () => {}),
}))
const api = vi.hoisted(() => ({
  getCoverSettings: vi.fn(),
  listCovers: vi.fn(async () => ({ covers: {} })),
  chooseCover: vi.fn(),
  scoutIdeas: vi.fn(),
}))
vi.mock('../../core/api.js', () => api)
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))

import IdeasView from '../ideas/IdeasView.jsx'
import { resetCovers } from '../../core/coverStore.js'

const photo = (id) => ({ id, url: `https://images.unsplash.com/photo-${id}?w=800`, alt: '', author: `Author ${id}`, authorUrl: 'https://unsplash.com/@a?utm_source=pointzero', photoUrl: `https://unsplash.com/photos/${id}?utm_source=pointzero`, query: 'pharmacy counter', queryFrom: 'model' })
const view = () => render(<MemoryRouter initialEntries={['/ideas']}><IdeasView /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  try { localStorage.clear() } catch { /* none */ }
  resetCovers()
  store.items = [{ id: 'a', title: 'Pharmacy phone calls', problemStatement: 'Patients ring the pharmacy about prescriptions.', status: 'draft', updatedAt: '2026-12-01T00:00:00Z' }]
})

describe('card photos', () => {
  it('finds a photo for the topic, credits it, and Change photo picks another', async () => {
    api.getCoverSettings.mockResolvedValue({ configured: true })
    api.chooseCover.mockResolvedValueOnce({ cover: photo('p1') }).mockResolvedValueOnce({ cover: photo('p2') })
    view()
    const card = (await screen.findByRole('link', { name: 'Pharmacy phone calls' })).closest('article')
    await waitFor(() => expect(card.querySelector('img').getAttribute('src')).toContain('photo-p1'))
    expect(api.chooseCover).toHaveBeenCalledWith('a', 'healthcare', false)
    expect(within(card).getByRole('link', { name: 'Author p1' }).getAttribute('href')).toContain('utm_source=pointzero')
    expect(within(card).getByRole('link', { name: 'Unsplash' })).toBeTruthy()

    fireEvent.click(within(card).getByRole('button', { name: /Change the photo/ }))
    await waitFor(() => expect(card.querySelector('img').getAttribute('src')).toContain('photo-p2'))
    expect(api.chooseCover).toHaveBeenLastCalledWith('a', 'healthcare', true)
  })

  it('without a key keeps the bundled cover and offers no button', async () => {
    api.getCoverSettings.mockResolvedValue({ configured: false })
    view()
    const card = (await screen.findByRole('link', { name: 'Pharmacy phone calls' })).closest('article')
    await waitFor(() => expect(api.getCoverSettings).toHaveBeenCalled())
    expect(card.querySelector('img').getAttribute('data-pz-cover')).toBe('health')
    expect(within(card).queryByRole('button', { name: /Change the photo/ })).toBeNull()
    expect(api.chooseCover).not.toHaveBeenCalled()
  })

  it('never shows the same photo on two cards: the second pharmacy card gets another photo', async () => {
    api.getCoverSettings.mockResolvedValue({ configured: false })
    store.items = [
      ...store.items,
      { id: 'b', title: 'Pharmacy queues', problemStatement: 'Patients wait at the pharmacy counter.', status: 'draft', updatedAt: '2026-12-01T00:00:00Z' },
    ]
    view()
    await screen.findByRole('link', { name: 'Pharmacy queues' })
    await waitFor(() => expect(api.getCoverSettings).toHaveBeenCalled())
    const covers = [...document.querySelectorAll('article [data-pz-cover]')].map((el) => el.getAttribute('data-pz-cover'))
    expect(covers).toHaveLength(2)
    expect(new Set(covers).size).toBe(2)
    expect(covers).toContain('health')
  })

  it('a card keeps its banner when other cards come and go (user, 2026-12-06)', async () => {
    api.getCoverSettings.mockResolvedValue({ configured: false })
    const first = view()
    const card = (await screen.findByRole('link', { name: 'Pharmacy phone calls' })).closest('article')
    await waitFor(() => expect(card.querySelector('img').getAttribute('data-pz-cover')).toBe('health'))
    first.unmount()
    // Another pharmacy card arrives; the first one still has the health photo.
    store.items = [{ id: '0', title: 'Pharmacy queues', problemStatement: 'Patients wait at the pharmacy counter.', status: 'draft', updatedAt: '2026-12-02T00:00:00Z' }, ...store.items]
    view()
    const again = (await screen.findByRole('link', { name: 'Pharmacy phone calls' })).closest('article')
    await waitFor(() => expect(api.getCoverSettings).toHaveBeenCalled())
    expect(again.querySelector('img').getAttribute('data-pz-cover')).toBe('health')
  })

  it('a card keeps its Unsplash photo even when the server no longer has it, and never asks again', async () => {
    api.getCoverSettings.mockResolvedValue({ configured: true })
    api.chooseCover.mockResolvedValueOnce({ cover: photo('p1') })
    const first = view()
    const card = (await screen.findByRole('link', { name: 'Pharmacy phone calls' })).closest('article')
    await waitFor(() => expect(card.querySelector('img').getAttribute('src')).toContain('photo-p1'))
    first.unmount()
    resetCovers()                                   // e.g. the server started on fresh data
    api.chooseCover.mockResolvedValue({ cover: photo('p9') })
    view()
    const again = (await screen.findByRole('link', { name: 'Pharmacy phone calls' })).closest('article')
    await waitFor(() => expect(again.querySelector('img').getAttribute('src')).toContain('photo-p1'))
    expect(api.chooseCover).toHaveBeenCalledTimes(1)
  })

  it('a card left with no photo is never given one that does not fit its title (user, 2026-12-02)', async () => {
    api.getCoverSettings.mockResolvedValue({ configured: false })
    store.items = ['b', 'c'].reduce((all, id) => [...all, { id, title: `Pharmacy ${id}`, problemStatement: 'Patients ring the pharmacy about prescriptions.', status: 'draft', updatedAt: '2026-12-01T00:00:00Z' }], store.items)
    view()
    await screen.findByRole('link', { name: 'Pharmacy c' })
    await waitFor(() => expect(api.getCoverSettings).toHaveBeenCalled())
    const empty = document.querySelector('article [data-pz-cover="none"]').closest('article')
    expect(within(empty).queryByRole('button', { name: /Change the photo/ })).toBeNull()
    const withPhoto = document.querySelector('article img[data-pz-cover]').closest('article')
    expect(within(withPhoto).queryByRole('button', { name: /Add a photo/ })).toBeNull()
    // The health photo, the only one that fits, is on the other pharmacy card: nothing unrelated is offered.
    // Instead (user, 2026-12-03): make a cover from the title, or upload one.
    expect(within(empty).queryByRole('button', { name: /Add a photo/ })).toBeNull()
    expect(within(empty).getByRole('button', { name: /Upload an image/ })).toBeTruthy()
    fireEvent.click(within(empty).getByRole('button', { name: /Make a cover/ }))
    await waitFor(() => expect(empty.querySelector('img[data-pz-cover="own:pattern"]')).toBeTruthy())
    expect(within(empty).getByRole('button', { name: /Remove the cover/ })).toBeTruthy()
    const covers = [...document.querySelectorAll('article img[data-pz-cover]:not([data-pz-cover^="own:"])')].map((el) => el.getAttribute('data-pz-cover'))
    expect(new Set(covers).size).toBe(covers.length)
    expect(api.chooseCover).not.toHaveBeenCalled()
  })
})
