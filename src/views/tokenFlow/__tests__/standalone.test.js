// Token Flow, as one file somebody carries away.
//
// ── What these tests are actually guarding ───────────────────────────────────
//
// The compression modes exist twice: as React in `TokenFlow.jsx`, and as plain
// DOM text inside `standalone.js`. That duplication is deliberate — shipping
// React to run four regexes would be most of the file — but it means a mode
// added to one and forgotten in the other produces a download that silently
// does less than the page it came from. So the two are compared here.
//
// The rest is about the promise the file makes. It says it needs no network and
// stores nothing; a stylesheet link or a `localStorage` call added later would
// make that a lie, and a lie about privacy is the worst kind this tool could
// tell.

import { describe, it, expect } from 'vitest'
import { buildStandaloneHtml } from '../standalone.js'
import {
  MODELS, MODES, RATES_CHECKED, CHARS_PER_TOKEN, CACHE_READ_RATIO,
} from '../../TokenFlow.jsx'

const html = buildStandaloneHtml({
  models: MODELS,
  ratesChecked: RATES_CHECKED,
  charsPerToken: CHARS_PER_TOKEN,
  cacheReadRatio: CACHE_READ_RATIO,
  generatedAt: '2026-09-24',
})

describe('it is one file, and it opens', () => {
  it('is a complete document', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html.trimEnd().endsWith('</html>')).toBe(true)
  })

  // The point of the download is a machine that will never run FlowAgent — and
  // often one that is offline. A CDN reference would work on the desk it was
  // tested at and fail on a plane.
  it('fetches nothing from anywhere', () => {
    expect(html).not.toMatch(/<script[^>]+\bsrc=/i)
    expect(html).not.toMatch(/<link[^>]+stylesheet/i)
    expect(html).not.toMatch(/https?:\/\//)
    expect(html).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon/)
  })

  it('writes nothing to the device', () => {
    expect(html).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/)
  })

  // Building nodes rather than parsing strings. Nothing here is user-supplied
  // today, and this keeps it that way if something later is.
  it('never assigns innerHTML', () => {
    expect(html).not.toMatch(/\binnerHTML\b/)
  })
})

describe('it says what the app says', () => {
  it('carries every compression mode, by name and by description', () => {
    for (const m of MODES) {
      expect(html, `mode "${m.label}" is missing from the standalone`).toContain(m.label)
      expect(html, `description for "${m.label}" is missing`).toContain(m.sub)
      expect(html, `hint for "${m.label}" is missing`).toContain(m.hint)
    }
  })

  it('carries every model and its price', () => {
    for (const m of MODELS) {
      expect(html, `model "${m.label}" is missing`).toContain(m.label)
      expect(html).toContain(`"${m.id}"`)
      expect(html).toContain(String(m.input))
    }
  })

  it('uses the same estimate and cache ratio, not its own', () => {
    expect(html).toContain(`CHARS_PER_TOKEN = ${CHARS_PER_TOKEN}`)
    expect(html).toContain(`CACHE_RATIO = ${CACHE_READ_RATIO}`)
  })

  // A file that sits on a tablet for a year has to be able to say how old its
  // prices are. Both dates are printed: when the rates were checked, and when
  // this copy was taken.
  it('prints when the prices were checked and when it was downloaded', () => {
    expect(html).toContain(RATES_CHECKED)
    expect(html).toContain('2026-09-24')
  })

  it('repeats the estimate caveat rather than dropping it on the way out', () => {
    expect(html).toMatch(/estimate/i)
    expect(html).toMatch(/not close enough to bill anyone/)
  })
})

describe('the branding travels with it', () => {
  it('carries the FlowAgent mark and name', () => {
    expect(html).toContain('FlowAgent')
    expect(html).toContain('Personal Intelligence')
    // The bolt, as the same path the reports are stamped with.
    expect(html).toContain('M25.946 44.938c-.664.845-2.021.375-2.021-.698')
    expect(html).toContain('#863bff')
  })
})

describe('it works on a tablet', () => {
  it('declares a viewport and a single-column fallback', () => {
    expect(html).toMatch(/<meta name="viewport"[^>]+width=device-width/)
    expect(html).toMatch(/@media \(max-width: 900px\)/)
  })

  // Hover does not exist on a touch screen, so nothing may be hidden behind it
  // and every control has to be big enough to hit.
  it('gives controls a touch-sized target', () => {
    expect(html).toMatch(/min-height:\s*32px/)
  })
})
