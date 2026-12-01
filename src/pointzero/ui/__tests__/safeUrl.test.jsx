// Links from search results and model text cannot run script (security
// review, 2026-12-01): only http(s) becomes an external link, only "/path"
// an in-app link; everything else renders as text.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { safeExternalUrl, isAppPath, hostOf } from '../safeUrl.js'
import ChatMessage from '../Markdown.jsx'
import { SourceChip } from '../../views/sprint/parts.jsx'

describe('safeExternalUrl', () => {
  it('allows http(s) only', () => {
    expect(safeExternalUrl('https://example.org/a b')).toBe('https://example.org/a%20b')
    expect(safeExternalUrl('http://example.org')).toBe('http://example.org/')
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '//evil.example', 'nonsense', '', null, 7]) {
      expect(safeExternalUrl(bad), String(bad)).toBeNull()
    }
    expect(hostOf('https://news.example.org/x')).toBe('news.example.org')
    expect(hostOf('javascript:alert(1)')).toBe('')
  })
  it('in-app paths start with exactly one slash', () => {
    expect(isAppPath('/ideas')).toBe(true)
    expect(isAppPath('//evil.example')).toBe(false)
    expect(isAppPath(String.raw`/\evil.example`)).toBe(false)
    expect(isAppPath('ideas')).toBe(false)
  })
})

describe('rendering', () => {
  const md = (content) => render(<MemoryRouter><ChatMessage content={content} /></MemoryRouter>)

  it('a markdown link to javascript: is text, not a link', () => {
    const { container } = md('See [the report](javascript:alert(document.cookie)) and [home](//evil.example).')
    expect(container.querySelectorAll('a')).toHaveLength(0)
    expect(screen.getByText(/the report/)).toBeTruthy()
  })

  it('http(s) and in-app markdown links still work', () => {
    const { container } = md('[docs](https://example.org/docs) and [ideas](/ideas)')
    const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(['https://example.org/docs', '/ideas'])
  })

  it('a source with a javascript: URL renders without a link and without crashing', () => {
    const { container } = render(<SourceChip evidence={{ id: 'e', url: 'javascript:alert(1)', publishedDate: '2026-01-01' }} now={new Date('2026-12-01')} />)
    expect(container.querySelector('a')).toBeNull()
    expect(screen.getByText(/not a web address/)).toBeTruthy()
    const ok = render(<SourceChip evidence={{ id: 'f', url: 'https://example.org/p', publishedDate: '2026-01-01' }} now={new Date('2026-12-01')} />)
    expect(ok.container.querySelector('a').getAttribute('href')).toBe('https://example.org/p')
  })
})
