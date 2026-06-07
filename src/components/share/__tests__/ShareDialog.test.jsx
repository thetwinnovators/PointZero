import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ShareDialog from '../ShareDialog.jsx'
import { openShareDialog } from '../../../lib/share/shareDialogState.js'

vi.mock('../../../lib/sync/sharedSync.js', () => ({
  fetchPresence: vi.fn(async () => [{ instance: 'bro', last_seen: Date.now() }]),
  shareItem: vi.fn(async () => ({ ok: true })),
}))
import { shareItem } from '../../../lib/sync/sharedSync.js'

describe('ShareDialog', () => {
  beforeEach(() => vi.clearAllMocks())

  it('opens on event, lists Everyone + members, and shares to the picked one', async () => {
    render(<ShareDialog />)
    openShareDialog({ item: { id: 'doc_1', title: 'Doc One' }, slice: 'documents' })

    await waitFor(() => expect(screen.getByText('Everyone')).toBeInTheDocument())
    expect(screen.getByText('bro')).toBeInTheDocument()

    fireEvent.click(screen.getByText('bro'))
    fireEvent.click(screen.getByRole('button', { name: /^share$/i }))

    await waitFor(() => expect(shareItem).toHaveBeenCalledWith(
      { id: 'doc_1', title: 'Doc One' }, 'documents', 'bro',
    ))
  })
})
