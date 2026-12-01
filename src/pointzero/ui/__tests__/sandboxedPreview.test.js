// Generated HTML (Launch Kit prototype and landing page) is previewed in a
// sandboxed iframe with an opaque origin, never on PointZero's own origin,
// so its scripts cannot reach the API token, the sprints or browser storage.

import { describe, it, expect, vi } from 'vitest'
import { openSandboxedPreview } from '../sandboxedPreview.js'

function fakeWindow() {
  const doc = document.implementation.createHTMLDocument('')
  return { document: doc, opener: {} }
}

describe('openSandboxedPreview', () => {
  it('puts the HTML in a sandboxed iframe without same-origin access', () => {
    const win = fakeWindow()
    vi.spyOn(window, 'open').mockReturnValue(win)
    expect(openSandboxedPreview('<h1>Hi</h1><script>fetch("/api/info")</script>', 'Landing page')).toBe(true)
    expect(window.open).toHaveBeenCalledWith('', '_blank')
    const frame = win.document.querySelector('iframe')
    const sandbox = frame.getAttribute('sandbox').split(/\s+/)
    expect(sandbox).toContain('allow-scripts')
    expect(sandbox).not.toContain('allow-same-origin')
    expect(sandbox).not.toContain('allow-top-navigation')
    expect(frame.srcdoc).toContain('<h1>Hi</h1>')
    expect(win.document.title).toBe('Landing page')
    expect(win.opener).toBeNull()
  })

  it('gives the generated page an in-memory localStorage, which an opaque origin lacks', () => {
    const win = fakeWindow()
    vi.spyOn(window, 'open').mockReturnValue(win)
    openSandboxedPreview('<p>x</p>', 'Prototype')
    const srcdoc = win.document.querySelector('iframe').srcdoc
    expect(srcdoc.indexOf('localStorage')).toBeLessThan(srcdoc.indexOf('<p>x</p>'))
  })

  it('reports a blocked pop-up', () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    expect(openSandboxedPreview('<p>x</p>', 'x')).toBe(false)
  })
})
