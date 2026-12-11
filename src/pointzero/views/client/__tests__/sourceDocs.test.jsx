// A card names the client document it was drafted from (user, 2026-12-08). Fake data only.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../../../core/api.js', () => ({
  attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: ['First passage.', 'Second passage about missed visits.'] })),
  attachmentFile: vi.fn(),
}))

import { parseSection, addSectionDrafts, sectionMessages } from '../../../core/discovery.js'
import SourceDocs from '../SourceDocs.jsx'

const files = [{ attachmentId: 'at_1', name: 'fake-interview.docx', n: 1, text: 'Patients miss visits.' }]

describe('source documents on cards', () => {
  it('asks for file numbers only when files are sent', () => {
    expect(sectionMessages('stakeholders', { facts: 'x', files })[0].content).toMatch(/"files"/)
    expect(sectionMessages('stakeholders', { facts: 'x' })[0].content).not.toMatch(/"files"/)
  })

  it('keeps the files a draft names, drops numbers that were not sent, and stores them on the basis', () => {
    const raw = JSON.stringify({ stakeholders: [
      { who: 'Front desk team', group: 'staff', files: [1, 7] },
      { who: 'Clinic owners', group: 'decider', files: [] },
    ] })
    const { drafts } = parseSection('stakeholders', raw, { files })
    expect(drafts[0].files).toEqual([{ id: 'at_1', name: 'fake-interview.docx', n: 1 }])
    expect(drafts[1].files).toEqual([])
    const { added } = addSectionDrafts({ id: 'p' }, 'stakeholders', drafts)
    expect(added[0].basis.files).toEqual([{ id: 'at_1', name: 'fake-interview.docx', n: 1 }])
    expect(added[0].files).toBeUndefined()
  })

  it('names the file and opens it at the passage', async () => {
    render(<SourceDocs item={{ id: 'p' }} files={[{ id: 'at_1', name: 'fake-interview.docx', n: 1 }]} pzId="discovery.entry.source" />)
    fireEvent.click(screen.getByRole('button', { name: /fake-interview\.docx/ }))
    expect(await screen.findByText('Second passage about missed visits.')).toBeTruthy()
  })

  it('shows nothing when the card came from no file', () => {
    const { container } = render(<SourceDocs item={{ id: 'p' }} files={[]} />)
    expect(container.textContent).toBe('')
  })
})
