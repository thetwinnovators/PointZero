// The file viewer's "As written" view (user, 2026-12-09: "make this wider and
// main the original format"). A Word file's HTML is rebuilt from a short list
// of tags, so nothing from the file runs or links out. Fake data only.
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import DocLayout from '../DocLayout.jsx'
import { csvRows } from '../csvRows.js'

describe('DocLayout', () => {
  it('keeps headings, lists and tables', () => {
    const html = '<h1>Workflow</h1><p>Prepared by <strong>Ops</strong></p><ul><li>One</li></ul>'
      + '<table><tr><td><p>Step</p></td><td colspan="2"><p>Owner</p></td></tr><tr><td>Export</td><td>Planner</td><td>ERP</td></tr></table>'
    const { container } = render(<DocLayout layout={{ kind: 'html', html }} />)
    expect(container.querySelector('h1').textContent).toBe('Workflow')
    expect(container.querySelector('strong').textContent).toBe('Ops')
    expect(container.querySelectorAll('li')).toHaveLength(1)
    expect(container.querySelectorAll('table tr')).toHaveLength(2)
    expect(container.querySelector('td[colspan="2"]').textContent).toBe('Owner')
  })

  it('drops scripts, styles, handlers and links; keeps only data: pictures', () => {
    const html = '<p onclick="steal()">Hi <a href="javascript:steal()">there</a></p><script>steal()</script><style>p{}</style>'
      + '<iframe src="https://example.com"></iframe><img src="https://example.com/x.png"><img src="data:image/png;base64,AAAA" alt="chart" onerror="steal()">'
      + '<p style="color:red" class="x" id="y">Plain</p>'
    const { container } = render(<DocLayout layout={{ kind: 'html', html }} />)
    expect(container.querySelector('script, style, iframe, a')).toBeNull()
    expect(container.innerHTML).not.toMatch(/onclick|onerror|javascript:|style=|example\.com|id="y"/)
    expect(container.textContent).toContain('Hi there')
    const imgs = container.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    expect(imgs[0].getAttribute('alt')).toBe('chart')
  })

  it('shows a CSV as a table and text as it is', () => {
    const { container, rerender } = render(<DocLayout layout={{ kind: 'text', ext: 'csv', text: 'Metric,Value\n"On-time, all plants",81.4%\n' }} />)
    expect([...container.querySelectorAll('th')].map((t) => t.textContent)).toEqual(['Metric', 'Value'])
    expect(container.querySelector('td').textContent).toBe('On-time, all plants')
    rerender(<DocLayout layout={{ kind: 'text', ext: 'txt', text: 'Line one\n\nLine two' }} />)
    expect(container.textContent).toBe('Line one\n\nLine two')
  })
})

describe('csvRows', () => {
  it('reads quotes, doubled quotes, new lines in quotes and CRLF', () => {
    expect(csvRows('a,b\r\n"x ""y""","1\n2"\r\n')).toEqual([['a', 'b'], ['x "y"', '1\n2']])
  })
  it('stops at the limit', () => {
    expect(csvRows('1\n2\n3\n4', 2)).toHaveLength(2)
  })
})
