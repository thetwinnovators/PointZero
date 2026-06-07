import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SharedInboxTab from '../SharedInboxTab.jsx'

const accept = vi.fn(); const dismiss = vi.fn()
let inbox = {}
vi.mock('../../../store/useStore.js', () => ({
  useStoreSelector: (sel) => sel({ inboxShares: inbox }),
  useStoreActions: () => ({ acceptInboxShare: accept, dismissInboxShare: dismiss }),
}))
vi.mock('../../../lib/sync/sharedSync.js', () => ({ fetchPresence: vi.fn(async () => []) }))

describe('SharedInboxTab', () => {
  beforeEach(() => { accept.mockClear(); dismiss.mockClear(); localStorage.clear() })

  it('always shows the identity bar and an empty state when nothing is pending', () => {
    inbox = { x: { status: 'accepted' } }
    render(<SharedInboxTab />)
    expect(screen.getByText(/sharing as/i)).toBeInTheDocument()
    expect(screen.getByText(/nothing shared with you/i)).toBeInTheDocument()
  })

  it('lists pending shares and wires Accept/Dismiss', () => {
    inbox = { 'doc_1__all': { id: 'doc_1__all', status: 'pending', sender: 'bro', table: 'documents', data: { title: 'Hello' }, receivedAt: Date.now() } }
    render(<SharedInboxTab />)
    expect(screen.getByText('Hello')).toBeInTheDocument()
    expect(screen.getByText(/from bro/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /accept/i }))
    expect(accept).toHaveBeenCalledWith('doc_1__all')
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))
    expect(dismiss).toHaveBeenCalledWith('doc_1__all')
  })
})
