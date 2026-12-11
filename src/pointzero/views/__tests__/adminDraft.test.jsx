// /admin: the admin portal mockup, and what shows when its file is missing
// (user, 2026-12-09: "blank"). Fake data only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AdminDraftView from '../admin/AdminDraftView.jsx'
import { signIn } from '../../core/session.js'

const page = (body, ok = true) => Promise.resolve({ ok, text: () => Promise.resolve(body) })

describe('admin portal draft', () => {
  beforeEach(() => {
    signIn('okta', 'admin@example.com', 'admin')
  })
  afterEach(() => { vi.unstubAllGlobals(); signIn('okta') })

  it('shows the mockup in a frame when the file is there', async () => {
    vi.stubGlobal('fetch', vi.fn(() => page('<h1>Admin section: draft screens</h1>')))
    const { container } = render(<MemoryRouter><AdminDraftView /></MemoryRouter>)
    expect(await screen.findByTitle('Admin portal draft')).toBeTruthy()
    // Same origin so the built-in browser shows it; never scripts, popups or links out.
    expect(container.querySelector('[data-pz-id="admin.draft.frame"]').getAttribute('sandbox')).toBe('allow-same-origin')
  })

  it('says the draft did not load, with Try again, instead of a white frame', async () => {
    // A missing file is answered with the app's own page.
    const fetch = vi.fn(() => page('<!doctype html><div id="root"></div>', false))
    vi.stubGlobal('fetch', fetch)
    const { container } = render(<MemoryRouter><AdminDraftView /></MemoryRouter>)
    expect(await screen.findByText('The draft did not load')).toBeTruthy()
    expect(container.querySelector('iframe')).toBeNull()
    fetch.mockImplementation(() => page('<h1>Admin section: draft screens</h1>'))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTitle('Admin portal draft')).toBeTruthy()
  })
})
