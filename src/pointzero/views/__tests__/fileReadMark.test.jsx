// The mark beside an uploaded file's name (user, 2026-12-09: "Add an indicate
// that .0 read this document"). Fake data only.
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { ReadMark } from '../sprint/AttachmentsPanel.jsx'

const file = (over = {}) => ({ id: 'at_1', name: 'notes.docx', permission: 'read', readable: true, notes: null, lastReadAt: null, ...over })

describe('ReadMark', () => {
  it('says Read by .0 once .0 has read the whole file, with the date on hover', () => {
    const { container } = render(<ReadMark a={file({ notes: 'Planners rebuild the schedule by hand.', lastReadAt: '2026-12-09T10:00:00Z' })} />)
    const mark = container.querySelector('[data-pz-id="define.files.read-mark"]')
    expect(mark.textContent).toContain('Read by .0')
    expect(mark.getAttribute('title')).toMatch(/Read in full \(last 2026-12-09\)/)
  })

  it('says .0 is reading while it reads, and Not read yet before', () => {
    expect(render(<ReadMark a={file()} state={{ done: 0, total: 3 }} />).container.textContent).toContain('.0 is reading')
    expect(render(<ReadMark a={file()} />).container.textContent).toContain('Not read yet')
  })

  it('shows nothing for a stored-only file', () => {
    expect(render(<ReadMark a={file({ permission: 'stored_only', notes: 'x' })} />).container.innerHTML).toBe('')
  })
})
