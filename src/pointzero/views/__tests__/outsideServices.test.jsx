// Settings → Leaves this computer: each outside service with its state, what
// it sends, and a link to the card where it is changed.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'

const api = vi.hoisted(() => ({ getOutsideServices: vi.fn() }))
vi.mock('../../core/api.js', () => api)

import OutsideServices from '../settings/OutsideServices.jsx'

describe('Settings → Leaves this computer', () => {
  it('lists each service with On or Off, what it sends, and where to change it', async () => {
    api.getOutsideServices.mockResolvedValue({ services: [
      { id: 'research', name: 'Web research', on: true, state: 'On for 2 projects', sends: 'Your search queries.', settingsId: 'settings-research' },
      { id: 'tailnet', name: 'Your other devices', on: false, state: 'Off: only this computer can open PointZero', sends: 'Your projects, to your own paired devices.', settingsId: null },
    ] })
    render(<OutsideServices />)
    const list = await screen.findByRole('list', { name: 'Services that can leave this computer' })
    const [research, tailnet] = within(list).getAllByRole('listitem')
    expect(within(research).getByText('On')).toBeTruthy()
    expect(within(research).getByText('On for 2 projects')).toBeTruthy()
    expect(within(research).getByRole('link', { name: 'Change it in Settings' }).getAttribute('href')).toBe('#settings-research')
    expect(within(tailnet).getByText('Off')).toBeTruthy()
    expect(within(tailnet).queryByRole('link')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('1 of 2 on.')
  })
})
