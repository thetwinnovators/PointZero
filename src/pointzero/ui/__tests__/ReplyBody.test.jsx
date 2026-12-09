// Agent .0 replies on screen (ui/chat/ReplyBody.jsx): markup a model writes
// stays inert text, only safe links render, the structure is real HTML
// (headings h3 to h5, lists, tables with headers, labelled code), [F1] tags
// become source buttons only for cited files, and a reply rendered at every
// point of its stream never shows half-written markup.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ReplyBody from '../chat/ReplyBody.jsx'
import replies from './fixtures/agentReplies.json'

const show = (text, props = {}) => render(<MemoryRouter><ReplyBody text={text} {...props} /></MemoryRouter>)

/** Nothing active: no script, frame, image, style or model-made SVG; no event attributes; only safe links and our own styles. */
function expectInert(container) {
  expect(container.querySelectorAll('script, iframe, frame, object, embed, img, style, link, meta, form, input, video, audio, math, base').length).toBe(0)
  for (const svg of container.querySelectorAll('svg')) expect(svg.getAttribute('aria-hidden')).toBe('true')   // our icons only
  for (const el of container.querySelectorAll('*')) {
    for (const a of el.attributes) {
      expect(a.name.startsWith('on'), `${el.tagName} ${a.name}`).toBe(false)
      // Only our own styles: list markers, and the library Table's fixed scroll height.
      if (a.name === 'style') expect(a.value).toMatch(/^(list-style-type: [a-z-]+|max-height: 32rem);$/)
      if (a.name === 'src' || a.name === 'srcdoc' || a.name === 'formaction' || a.name === 'xlink:href') throw new Error(`${el.tagName} has ${a.name}`)
    }
  }
  for (const a of container.querySelectorAll('[href]')) expect(a.getAttribute('href')).toMatch(/^(https?:\/\/|mailto:[^?]+$|\/(?![/\\]))/)
}

const PAYLOADS = {
  script: '<script>alert(1)</script>',
  'img onerror': '<img src=x onerror="alert(1)">',
  'event attribute': '<div onclick="alert(1)" onmouseover=alert(1)>hi</div>',
  'html link': '<a href="javascript:alert(1)">x</a>',
  'javascript link': '[click](javascript:alert(1))',
  'mixed case': '[click](JaVaScRiPt:alert(1))',
  'spaced': '[click](   javascript:alert(1))',
  'entity': '[click](javascript&#58;alert(1))',
  'data link': '[click](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
  'vbscript': '[click](vbscript:msgbox(1))',
  'protocol-relative': '[click](//evil.example/x)',
  'backslash path': '[click](/\\evil.example)',
  'file': '[click](file:///etc/passwd)',
  'autolink': '<javascript:alert(1)>',
  'remote image': '![tracker](https://evil.example/pixel.png)',
  svg: '<svg onload="alert(1)"><circle r="40"/></svg>',
  'svg in markdown': '![x](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+)',
  iframe: '<iframe src="https://evil.example"></iframe>',
  'html in fence': '```html\n<script>alert(1)</script>\n<iframe src=x></iframe>\n```',
  'html in inline code': '`<img src=x onerror=alert(1)>`',
  'html in table': '| a | b |\n|---|---|\n| <script>alert(1)</script> | <img src=x onerror=alert(1)> |',
  'html in heading': '### <img src=x onerror=alert(1)>',
  style: '<style>body{display:none}</style><div style="position:fixed;inset:0">x</div>',
  'very long line': 'a'.repeat(100_000),
  'deep nesting': `${'> '.repeat(500)}${'- '.repeat(500)}${'**'.repeat(200)}x`,
  'deep list': Array.from({ length: 200 }, (_, i) => `${' '.repeat(i * 2)}- level ${i}`).join('\n'),
  'nested links': '[[[[x](javascript:1)](javascript:2)](javascript:3)](https://example.com)',
  'link label markup': '[<img src=x onerror=alert(1)>](https://example.com)',
}

describe('security: a reply cannot run or load anything', () => {
  it.each(Object.entries(PAYLOADS))('%s renders as inert text', (_, p) => {
    const { container } = show(p)
    expectInert(container)
  })

  it('shows the markup as text', () => {
    show('<script>alert(1)</script> and ![chart](https://evil.example/a.png)')
    expect(screen.getByText(/<script>alert\(1\)<\/script> and \[chart\]/)).toBeTruthy()
  })

  it('keeps the label of an unsafe link as plain text, without the address', () => {
    const { container } = show('Go [here](javascript:alert(1)) now.')
    expect(container.textContent).toBe('Go here now.')
    expect(container.querySelector('a')).toBeNull()
  })

  it('opens web links in a new tab, mailto in place, PointZero paths through the router', () => {
    const { container } = show('[Web](https://example.com/a) [Mail](mailto:owner@example.com) [Help](/help)')
    const [web, mail, app] = container.querySelectorAll('a')
    expect(web.getAttribute('target')).toBe('_blank')
    expect(web.getAttribute('rel')).toBe('noopener noreferrer')
    expect(web.textContent).toMatch(/Web.*opens in a new tab/)
    expect(mail.getAttribute('href')).toBe('mailto:owner@example.com')
    expect(mail.getAttribute('target')).toBeNull()
    expect(app.getAttribute('href')).toBe('/help')
  })

  it('renders every collected reply inertly', () => {
    for (const r of replies) expectInert(show(r.text).container)
  })
})

describe('structure', () => {
  it('uses h3 to h5 only, relative to the reply', () => {
    const { container } = show('# Title\n\ntext\n\n## Part\n\n#### Deeper\n\n###### Deepest')
    expect([...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => h.tagName)).toEqual(['H3', 'H4', 'H5', 'H5'])
  })

  it('makes real lists, two levels, with the start number kept', () => {
    show('3. Three\n   - a\n   - b\n4. Four')
    const [outer] = screen.getAllByRole('list')
    expect(outer.tagName).toBe('OL')
    expect(outer.getAttribute('start')).toBe('3')
    expect(within(outer).getAllByRole('listitem').length).toBe(4)
    expect(screen.getAllByRole('list')[1].tagName).toBe('UL')
  })

  it('puts a table in a labelled, focusable scroll region with column and row headers', () => {
    show('| Competitor | Price |\n| --- | --- |\n| Alpha | 29 |\n| Beta | 49 |')
    const region = screen.getByRole('region', { name: 'Table: Competitor, Price' })
    expect(region.getAttribute('tabindex')).toBe('0')
    expect(within(region).getAllByRole('columnheader').map((h) => h.getAttribute('scope'))).toEqual(['col', 'col'])
    expect(within(region).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Alpha', 'Beta'])
    expect(within(region).getByText('29').className).toMatch(/text-right/)
  })

  it('labels code, keeps its spacing, and offers Copy code', () => {
    show('```js\nif (x) {\n  y()\n}\n```')
    const pre = screen.getByLabelText('Code, js')
    expect(pre.tagName).toBe('PRE')
    expect(pre.getAttribute('tabindex')).toBe('0')
    expect(pre.textContent).toBe('if (x) {\n  y()\n}')
    expect(screen.getByRole('button', { name: 'Copy code, js, 3 lines' })).toBeTruthy()
  })

  it('turns cited tags into source buttons and leaves unknown tags as text', () => {
    const onCitation = vi.fn()
    const cite = { tag: 'F1', name: 'interview-notes.md', n: 0, attachmentId: 'att1' }
    const { container } = show('Owners notice late [F1]. Also [F9].', { citations: [cite], onCitation })
    const btn = screen.getByRole('button', { name: 'Source F1: interview-notes.md, passage 1' })
    fireEvent.click(btn)
    expect(onCitation).toHaveBeenCalledWith(cite)
    expect(container.textContent).toContain('[F9]')
  })

  it('shows emphasis upright and bold in the heading colour', () => {
    const { container } = show('**Key** and *soft*')
    expect(container.querySelector('strong').className).toMatch(/font-semibold text-heading/)
    expect(container.querySelector('em').className).toMatch(/not-italic/)
  })

  it('keeps the "Hypothesis" note and source wording as the engine wrote them', () => {
    const note = 'No source was given for this, so treat it as a hypothesis until you check it. Only you can mark it Validated.'
    show(`Members leave when payments bounce.\n\n${note}`)
    expect(screen.getByText(note)).toBeTruthy()
  })
})

describe('streaming: rendered at every point', () => {
  const pick = ['R14-v5-s7', 'R25-v5-s7', 'R26-v5-s7', 'R17-v5-s7', 'R28-v5-s11'].map((id) => replies.find((r) => r.id === id)).filter(Boolean)
  it.each(pick.map((r) => [r.id, r]))('%s never shows a fence, separator row, heading mark or bare marker', (_, r) => {
    const raw = r.raw ?? r.text
    const { container, rerender } = show('', { streaming: true })
    for (let k = 1; k <= raw.length; k++) {
      rerender(<MemoryRouter><ReplyBody text={raw.slice(0, k)} streaming /></MemoryRouter>)
      const outside = [...container.querySelectorAll('p, li, h3, h4, h5, th, td, dt, dd, blockquote')].map((e) => e.textContent).join('\n')
      expect(outside, `at ${k}`).not.toMatch(/```|^\s*\|?\s*:?-{3,}:?\s*\|/m)
      for (const h of container.querySelectorAll('h3, h4, h5')) expect(h.textContent, `at ${k}`).not.toMatch(/^#/)
      expect(outside, `at ${k}`).not.toMatch(/"action"\s*:/)
      expectInert(container)
    }
    expect(container.querySelectorAll('h1, h2').length).toBe(0)
  }, 60_000)   // one render per character: slow under a full parallel run
})
