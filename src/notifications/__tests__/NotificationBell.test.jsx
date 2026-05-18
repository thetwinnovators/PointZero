// src/notifications/__tests__/NotificationBell.test.jsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import NotificationBell from '../NotificationBell.jsx'
import * as hook from '../useNotifications.js'

vi.mock('../useNotifications.js', () => ({
  useNotifications: vi.fn(() => ({
    unreadCount: 0, alerts: [], loading: false,
    markRead: vi.fn(), markAllRead: vi.fn(),
  })),
}))

vi.mock('../NotificationTray.jsx', () => ({
  default: ({ onClose }) => <div data-testid="tray"><button onClick={onClose}>close</button></div>,
}))

const render_ = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('NotificationBell', () => {
  it('renders bell button', () => {
    render_(<NotificationBell />)
    expect(screen.getByRole('button', { name: /notifications/i })).toBeInTheDocument()
  })

  it('does not show badge when unreadCount is 0', () => {
    render_(<NotificationBell />)
    expect(screen.queryByText(/\d+/)).toBeNull()
  })

  it('shows badge with unreadCount when > 0', () => {
    hook.useNotifications.mockReturnValue({
      unreadCount: 7, alerts: [], loading: false,
      markRead: vi.fn(), markAllRead: vi.fn(),
    })
    render_(<NotificationBell />)
    expect(screen.getByText('7')).toBeInTheDocument()
  })

  it('shows 99+ when unreadCount > 99', () => {
    hook.useNotifications.mockReturnValue({
      unreadCount: 120, alerts: [], loading: false,
      markRead: vi.fn(), markAllRead: vi.fn(),
    })
    render_(<NotificationBell />)
    expect(screen.getByText('99+')).toBeInTheDocument()
  })

  it('opens tray on click and closes it', () => {
    render_(<NotificationBell />)
    const btn = screen.getByRole('button', { name: /notifications/i })
    fireEvent.click(btn)
    expect(screen.getByTestId('tray')).toBeInTheDocument()
    fireEvent.click(screen.getByText('close'))
    expect(screen.queryByTestId('tray')).toBeNull()
  })
})
