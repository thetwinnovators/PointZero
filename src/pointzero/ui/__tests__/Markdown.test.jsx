// A loose numbered list (blank lines between items) is one list, numbered
// 1, 2, 3, not three lists each numbered 1 (user, 2026-12-07).
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import ChatMessage from '../Markdown.jsx'

const LOOSE = '## Rivals\n\n1. **Alpha** - does one thing.\n\n2. **Beta** - does another.\n\n3. **Gamma** - does a third.\n\n## Threats\n\n1. Cost.'

describe('Markdown lists', () => {
  it.each([false, true])('keeps a loose list as one list (document %s)', (document) => {
    const { container } = render(<ChatMessage content={LOOSE} document={document} />)
    const lists = container.querySelectorAll('ol')
    expect(lists).toHaveLength(2)
    expect(lists[0].querySelectorAll('li')).toHaveLength(3)
    expect(lists[1].querySelectorAll('li')).toHaveLength(1)
  })

  it('still reads a numbered bold-only line as a heading', () => {
    const { container } = render(<ChatMessage content={'1. Cost.\n\n2. **Next steps**\n\n- one'} />)
    expect(container.querySelectorAll('ol li')).toHaveLength(1)
    expect(container.querySelector('h3')?.textContent).toBe('Next steps')
  })
})
