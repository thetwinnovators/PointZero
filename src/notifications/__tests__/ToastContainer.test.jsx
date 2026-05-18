import { vi, describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// vi.mock factories are hoisted to the top of the file by vitest.
// We use vi.hoisted() to declare the mocks so they are available in the factory.
const { mockSubscribeToasts, mockDismissToast } = vi.hoisted(() => {
  let mockToastsRef = []
  const mockSubscribeToasts = vi.fn((fn) => { fn(mockToastsRef); return () => {} })
  const mockDismissToast = vi.fn()
  return { mockSubscribeToasts, mockDismissToast }
})

vi.mock('../toastStore.js', () => ({
  subscribeToasts: mockSubscribeToasts,
  dismissToast: mockDismissToast,
}))

import ToastContainer from '../ToastContainer.jsx'

// We control what toasts are shown by resetting the mock implementation each test
beforeEach(() => {
  vi.clearAllMocks()
  // Default: empty toasts
  mockSubscribeToasts.mockImplementation((fn) => { fn([]); return () => {} })
})

describe('ToastContainer', () => {
  it('renders nothing when there are no toasts', () => {
    const { container } = render(<ToastContainer />)
    expect(container.firstChild).toBeNull()
  })

  it('renders a toast with title and body', () => {
    mockSubscribeToasts.mockImplementation((fn) => {
      fn([{ id: 't1', severity: 'success', title: 'Job done', body: 'Task completed OK' }])
      return () => {}
    })
    render(<ToastContainer />)
    expect(screen.getByText('Job done')).toBeTruthy()
    expect(screen.getByText('Task completed OK')).toBeTruthy()
  })

  it('renders multiple toasts', () => {
    mockSubscribeToasts.mockImplementation((fn) => {
      fn([
        { id: 't1', severity: 'info',    title: 'First',  body: null },
        { id: 't2', severity: 'warning', title: 'Second', body: null },
      ])
      return () => {}
    })
    render(<ToastContainer />)
    expect(screen.getByText('First')).toBeTruthy()
    expect(screen.getByText('Second')).toBeTruthy()
  })

  it('calls dismissToast when X button is clicked', async () => {
    mockSubscribeToasts.mockImplementation((fn) => {
      fn([{ id: 't1', severity: 'info', title: 'Hello', body: null }])
      return () => {}
    })
    render(<ToastContainer />)
    await userEvent.click(screen.getByRole('button'))
    expect(mockDismissToast).toHaveBeenCalledWith('t1')
  })
})
