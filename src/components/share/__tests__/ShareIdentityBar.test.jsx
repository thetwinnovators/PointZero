import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ShareIdentityBar from '../ShareIdentityBar.jsx'

vi.mock('../../../lib/sync/sharedSync.js', () => ({
  fetchPresence: vi.fn(async () => [{ instance: 'bro' }]),
}))

describe('ShareIdentityBar', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

  it('shows the current username and saves a new one', async () => {
    localStorage.setItem('flowagent.share.username', 'jeno')
    render(<ShareIdentityBar />)
    expect(screen.getByText('jeno')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Change username'))
    const input = await screen.findByPlaceholderText('Your username')
    fireEvent.change(input, { target: { value: 'newname' } })
    fireEvent.click(screen.getByLabelText('Save username'))
    await waitFor(() => expect(localStorage.getItem('flowagent.share.username')).toBe('newname'))
  })

  it('rejects a name already taken by a peer', async () => {
    localStorage.setItem('flowagent.share.username', 'jeno')
    render(<ShareIdentityBar />)
    fireEvent.click(screen.getByLabelText('Change username'))
    const input = await screen.findByPlaceholderText('Your username')
    fireEvent.change(input, { target: { value: 'bro' } })
    fireEvent.click(screen.getByLabelText('Save username'))
    await waitFor(() => expect(screen.getByText(/taken/i)).toBeInTheDocument())
    expect(localStorage.getItem('flowagent.share.username')).toBe('jeno')
  })
})
