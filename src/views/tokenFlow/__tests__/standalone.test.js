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
  it('loads nothing from anywhere', () => {
    expect(html).not.toMatch(/<script[^>]+\bsrc=/i)
    expect(html).not.toMatch(/<link[^>]+stylesheet/i)
  })

  // ── The promise, narrowed on purpose ──
  //
  // This asserted there was no `fetch` at all, which was a simpler claim and is
  // no longer true: the rewrite button calls Ollama. What has to stay true is
  // that loopback is the only place this file can reach. Every URL in it is
  // checked rather than only the one in the fetch, because the risk is a later
  // edit adding a font or a ping, not this call changing.
  it('can reach loopback and nowhere else', () => {
    const urls = (html.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [])
      // The SVG namespace is an identifier, not an address — nothing fetches it.
      .filter((u) => u !== 'http://www.w3.org/2000/svg')
    for (const u of urls) {
      expect(u, `${u} is not on this machine`)
        .toMatch(/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/)
    }
    expect(urls.some((u) => u.includes('11434')), 'the Ollama address is present').toBe(true)
    expect(html).not.toMatch(/XMLHttpRequest|navigator\.sendBeacon|new WebSocket|EventSource/)
  })

  // A field for the host would turn "nothing leaves this machine" into a lie
  // the first time somebody filled it in.
  it('has no way to be pointed at another host', () => {
    expect(html).toContain("var OLLAMA = 'http://127.0.0.1:11434'")
    expect(html).not.toMatch(/id="ollama-url"|id="host"/)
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

// ── The setup guide ──────────────────────────────────────────────────────────
//
// A page opened by double-clicking sends `Origin: null`, and Ollama answers it
// with 403 — verified against a running instance, not assumed. So the failure a
// reader actually hits is not "no model", it is "you opened the file wrong",
// and a guide that does not say so sends them hunting through Ollama's docs for
// a problem that is not there.
//
// The `*` warning is the other load-bearing line: it is the fix most people
// find first, and it opens their Ollama to every website they visit.

describe('the guide for connecting a model', () => {
  it('names the model to pull, and the command', () => {
    expect(html).toContain('qwen2.5:7b-instruct')
    expect(html).toContain('ollama pull qwen2.5:7b-instruct')
  })

  it('leads with serving the file, which is the route that needs no reconfiguring', () => {
    expect(html).toContain('python -m http.server 8000')
    expect(html).toContain('http://localhost:8000/token-flow.html')
    expect(html).toMatch(/allows <span class="mono">localhost<\/span> out of the box/)
  })

  it('says why double-clicking the file fails, in the words the browser uses', () => {
    expect(html).toContain('Origin: null')
    expect(html).toContain('403 Forbidden')
  })

  it('offers the origin override, and says what it costs', () => {
    expect(html).toContain('OLLAMA_ORIGINS="null" ollama serve')
    expect(html).toMatch(/lets <i>any<\/i> website you\s+visit reach your Ollama/)
  })

  // Nobody reads a panel they have not been shown. It opens itself on the first
  // failed call, and there is a link for the reader who wants it sooner.
  it('is reachable before it is needed and opens itself when it is', () => {
    expect(html).toContain('id="setup-open"')
    expect(html).toContain('How do I connect a model?')
    expect(html).toMatch(/\.catch\(function \(\) \{[\s\S]{0,200}showSetup\(\)/)
  })

  it('starts hidden, so it is not a wall of setup above the tool', () => {
    expect(html).toContain('<div class="panel setup" id="setup" hidden>')
  })
})

// ── The rewrite, and the check on it ─────────────────────────────────────────

describe('the model rewrite in the download', () => {
  it('asks one question, and asks it not to answer the prompt', () => {
    expect(html).toContain('Do not answer the prompt')
    expect(html).toContain('"prompt": "<the rewritten prompt>"')
    expect(html).toContain('temperature: 0')
  })

  // The same guard the app has. Without it the download offers a rewrite it has
  // not checked, which is worse than not offering one.
  it('carries the literal check, not just the rewrite', () => {
    expect(html).toContain('function literalsIn(')
    expect(html).toContain('function missingFrom(')
    expect(html).toMatch(/not in the rewrite/)
    expect(html).toMatch(/came back longer than what you pasted/)
  })

  it('says a rewrite can change the meaning, where the button is', () => {
    expect(html).toMatch(/the only one that can change your meaning/)
  })
})

// The guide has to be true about the file it ships inside. It told readers to
// "put its name in the box on the button above", and there is no box — the
// model name is a constant, deliberately, so nothing can repoint it.
describe('the guide describes this file, not a plan for one', () => {
  it('does not send the reader looking for controls that are not there', () => {
    expect(html).not.toMatch(/box on the button above/)
    expect(html).toMatch(/there is no\s+box here to point it at another/)
  })

  it('names the model it actually asks for', () => {
    expect(html).toContain("var MODEL_NAME = 'qwen2.5:7b-instruct'")
  })
})
