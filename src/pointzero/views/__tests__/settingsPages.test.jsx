// Settings: each section is its own page (user, 2026-12-11), at its old
// address (/settings#settings-model), so links from elsewhere still land on it.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// The pages talk to the server: stand-ins here, so only the switching is tested.
const { pending, stub } = vi.hoisted(() => ({
  pending: () => new Promise(() => {}),
  stub: (title, id) => ({ default: () => <section id={id}><h2 id={`${id}-h`}>{title}</h2></section> }),
}))
vi.mock('../../core/api.js', () => ({ getResearchSettings: pending, saveResearchSettings: pending, testResearch: pending, getCoverSettings: pending, saveCoverSettings: pending }))
vi.mock('../settings/OutsideServices.jsx', () => stub('Leaves this computer', 'settings-outside'))
vi.mock('../settings/CompanySettings.jsx', () => stub('Your company', 'settings-company'))
vi.mock('../settings/BackupSettings.jsx', () => stub('Backups', 'settings-backups'))
vi.mock('../settings/McpSettings.jsx', () => stub('MCP connector', 'settings-mcp'))
vi.mock('../settings/ImageGenerationSettings.jsx', () => stub('Image generation', 'settings-images'))

import SettingsView from '../settings/SettingsView.jsx'

const open = (entry) => render(<MemoryRouter initialEntries={[entry]}><SettingsView /></MemoryRouter>)
const heading = (name) => screen.queryByRole('heading', { level: 2, name })

describe('Settings pages', () => {
  it('opens on the first page, with one section shown', () => {
    window.scrollTo = vi.fn()
    open('/settings')
    expect(heading('Leaves this computer')).toBeTruthy()
    expect(heading('Backups')).toBeNull()
    expect(screen.getByRole('link', { name: 'Leaves this computer' }).getAttribute('aria-current')).toBe('page')
  })

  it('an address with a section opens that page', () => {
    window.scrollTo = vi.fn()
    open('/settings#settings-company')
    expect(heading('Your company')).toBeTruthy()
    expect(heading('Leaves this computer')).toBeNull()
  })

  it('the list moves between pages and focuses the new heading', async () => {
    window.scrollTo = vi.fn()
    open('/settings')
    fireEvent.click(screen.getByRole('link', { name: 'Backups' }))
    expect(heading('Backups')).toBeTruthy()
    expect(heading('Leaves this computer')).toBeNull()
    expect(screen.getByRole('link', { name: 'Backups' }).getAttribute('aria-current')).toBe('page')
    await waitFor(() => expect(document.activeElement).toBe(heading('Backups')))
  })
})
