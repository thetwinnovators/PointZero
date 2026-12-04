// Help as a tab of the Copilot window (user, 2026-12-02): opened by the
// header's Help button, the controls on this page first, topics as lists you
// step into with Back, and no expanding cards.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../core/storage.js', async (orig) => ({ ...(await orig()), loadItems: vi.fn(async () => []), saveItem: vi.fn() }))
vi.mock('../../core/api.js', () => ({ auditCopilot: vi.fn(async () => ({})), retrieveAttachments: vi.fn(), setAttachmentPermission: vi.fn(), guideHealth: vi.fn(async () => ({ items: [] })) }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn() }))

import CopilotPanel from '../copilot/CopilotPanel.jsx'
import HelpBrowser from '../help/HelpBrowser.jsx'
import { toggleHelp, togglePanel, setPanelOpen } from '../../core/copilot/host.js'

beforeEach(() => { act(() => setPanelOpen(false)) })

describe('the Agent .0 window\'s Help tab', () => {
  it('Help opens the window on Help; Agent .0 (Ctrl+K) opens it on Agent .0; Help again closes it', async () => {
    render(<MemoryRouter initialEntries={['/']}><CopilotPanel /></MemoryRouter>)
    act(() => toggleHelp())
    const panel = await screen.findByRole('complementary', { name: 'Agent .0' })
    expect(within(panel).getByRole('tab', { name: 'Help' }).getAttribute('aria-selected')).toBe('true')
    expect(within(panel).getByLabelText('Search help')).toBeTruthy()
    act(() => togglePanel())
    expect(within(panel).getByRole('tab', { name: 'Ask Agent .0' }).getAttribute('aria-selected')).toBe('true')
    act(() => toggleHelp())
    expect(within(panel).getByRole('tab', { name: 'Help' }).getAttribute('aria-selected')).toBe('true')
    act(() => toggleHelp())                                                           // Help showing: closes
    expect(screen.queryByRole('tablist', { name: 'Agent .0 window' })).toBeNull()
  })
})

describe('HelpBrowser', () => {
  const at = (path) => render(<MemoryRouter initialEntries={[path]}><HelpBrowser /></MemoryRouter>)

  it('opens on Topics; On this page lists the controls, each with Show me, and not the parts every page shares', () => {
    at('/')
    expect(screen.getByRole('tab', { name: 'Topics' }).getAttribute('aria-selected')).toBe('true')   // the default (user, 2026-12-04)
    fireEvent.click(screen.getByRole('tab', { name: 'On this page' }))
    const here = screen.getByRole('tabpanel', { name: 'On this page' })   // its own tab (user, 2026-12-03)
    const ids = [...here.querySelectorAll('[data-pz-entity="help"]')].map((li) => li.dataset.pzEntityId)
    expect(ids).toContain('home.composer.statement')
    expect(ids.every((id) => !id.startsWith('shell.'))).toBe(true)
    expect(within(here).getAllByRole('button', { name: 'Show me' }).length).toBe(ids.length)
  })

  it('opens a topic as its own list, with Back; nothing expands in place', () => {
    const { container } = at('/')
    expect(container.querySelector('details')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Topics' }))
    fireEvent.click(screen.getByRole('button', { name: /Every page and control/ }))
    expect(screen.getByRole('heading', { name: 'Every page and control' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Projects/ }))
    expect(screen.getByRole('heading', { name: 'Projects' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Show me' }).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Every page and control' }))     // Back, named for where it goes
    expect(screen.getByRole('heading', { name: 'Every page and control' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Help' }))
    expect(screen.getByRole('tabpanel', { name: 'Topics' })).toBeTruthy()   // back to the tab you were on
    expect(container.querySelector('details')).toBeNull()
  })

  it('searches the guide, and offers Agent .0 when nothing matches', () => {
    at('/')
    fireEvent.change(screen.getByLabelText('Search help'), { target: { value: 'status filter' } })
    expect(screen.getByRole('region', { name: 'Search results' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search help'), { target: { value: 'zzqqxx' } })
    expect(screen.getByRole('button', { name: 'Ask Agent .0' })).toBeTruthy()
  })
})
