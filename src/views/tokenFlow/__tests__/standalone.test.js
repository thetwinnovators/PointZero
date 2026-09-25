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
  // that loopback is the only place this file *requests* anything from. Every
  // URL in it is checked rather than only the one in the fetch, because the
  // risk is a later edit adding a font or a ping, not this call changing.
  //
  // One exception, listed by hand: the setup guide links to Ollama's download
  // page. A link is not a request — the page fetches nothing from it, and it
  // only goes anywhere if the reader clicks it. Allowing the host outright
  // would let a later edit put a tracking pixel on the same domain, so the
  // exact URL is named and the next one has to be argued for here.
  const CLICKABLE = ['https://ollama.com/download']

  it('can reach loopback and nowhere else', () => {
    const urls = (html.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [])
      // The SVG namespace is an identifier, not an address — nothing fetches it.
      .filter((u) => u !== 'http://www.w3.org/2000/svg')
    for (const u of urls) {
      if (CLICKABLE.includes(u)) continue
      expect(u, `${u} is not on this machine`)
        .toMatch(/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/)
    }
    expect(urls.some((u) => u.includes('11434')), 'the Ollama address is present').toBe(true)
    expect(html).not.toMatch(/XMLHttpRequest|navigator\.sendBeacon|new WebSocket|EventSource/)
  })

  // The distinction the exception above rests on. If this ever fails, the file
  // has started talking to something that is not on this machine.
  it('the one address off this machine is a link, never a request', () => {
    expect(html).toContain('href="https://ollama.com/download"')
    expect(html).toContain('rel="noopener noreferrer"')
    for (const u of CLICKABLE) {
      expect(html, `${u} appears in a fetch`).not.toMatch(
        new RegExp(`fetch\\(\\s*['"\`]?${u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
      expect(html, `${u} appears in a src=`).not.toContain(`src="${u}"`)
    }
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

// The brand used to sit in a header above the title. It came off: the app has
// no lockup above its page titles either — the left rail carries the mark — so
// a header here was the download wearing something the page it copies does not.
// The footer is where the brand lives now, which is also where the app's is.
describe('the branding travels with it', () => {
  it('carries the FlowAgent mark and name, in the footer', () => {
    expect(html).toContain('FlowAgent')
    // The bolt, as the same path the reports are stamped with.
    expect(html).toContain('M25.946 44.938c-.664.845-2.021.375-2.021-.698')
    expect(html).toContain('#863bff')
    expect(html).toContain('&copy; 2026 The Twinnovators')
    expect(html).toContain('Think deeper. Move faster. Stay ahead.')
  })

  it('opens on the title, with no lockup above it', () => {
    expect(html).not.toMatch(/class="brand/)
    // The title is the first thing in the body, and the mark is below the fold.
    expect(html.indexOf('<h1>')).toBeLessThan(html.indexOf('<div class="foot-bar">'))
    expect(html).toMatch(/<div class="wrap">\s*<h1>/)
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
    expect(html).toMatch(/\.catch\(function \(\) \{[\s\S]{0,300}showSetup\(6\)/)
  })

  it('starts hidden, so it is not a wall of setup above the tool', () => {
    expect(html).toContain('<div class="modal" id="setup" hidden>')
  })

  // ── Six steps, one at a time ──
  //
  // All of it on one screen buried the step that actually catches people —
  // serving the file — in the middle of a wall. Split, the reader meets one
  // thing at a time and the walkthrough can open itself on the relevant one.
  it('is six panes with a way forward, back and straight to one', () => {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      expect(html, `pane ${n} is missing`).toContain(`data-pane="${n}"`)
      expect(html, `step ${n} is missing from the indicator`).toContain(`data-go="${n}"`)
    }
    expect(html).not.toContain('data-pane="7"')
    expect(html).toContain('id="setup-next"')
    expect(html).toContain('id="setup-back"')
    expect(html).toContain('var SETUP_STEPS = 6')
    expect(html).toContain('Step 1 of 6')
  })

  it('shows one pane at a time', () => {
    expect(html).toContain('<div class="pane" data-pane="1">')
    for (const n of [2, 3, 4, 5, 6]) {
      expect(html).toContain(`<div class="pane" data-pane="${n}" hidden>`)
    }
  })

  // ── Doing and checking are separate steps ──
  //
  // The failures are quiet: Ollama installs without obviously starting, a pull
  // ends without saying so. An instruction followed by a step that proves it is
  // the difference between "it did not work" and knowing which half failed.
  it('follows each instruction with a step that proves it', () => {
    expect(html).toContain('Check the install worked')
    expect(html).toContain('Check the model is there')
    expect(html).toContain('ollama --version')
    expect(html).toContain('ollama list')
    // And says what to do when the proof fails, rather than only what success
    // looks like.
    expect(html).toMatch(/If it says the command is not found/)
    expect(html).toMatch(/If the list is empty or the name is missing/)
  })

  // The head holds the steps and the foot holds the buttons, so neither can be
  // scrolled away from on a long step.
  it('keeps the steps and the buttons fixed while the step scrolls', () => {
    expect(html).toContain('<div class="sheet-head">')
    expect(html).toContain('<div class="sheet-body">')
    expect(html).toMatch(/\.sheet-body \{ flex: 1; min-height: 0; overflow-y: auto/)
    expect(html).toMatch(/\.sheet-head \{ flex-shrink: 0/)
    expect(html).toMatch(/\.sheet-nav \{ flex-shrink: 0/)
    // The sheet itself must not scroll, or the fixed parts travel with it.
    expect(html).toMatch(/\.sheet \{[\s\S]{0,600}overflow: hidden/)
  })

  // Retyping "qwen2.5:7b-instruct" by eye is how a walkthrough produces a typo
  // it then blames the reader for.
  it('lets every command be copied rather than retyped', () => {
    const blocks = (html.match(/<div class="cmd">/g) ?? []).length
    const buttons = (html.match(/<button class="copy"/g) ?? []).length
    expect(blocks).toBeGreaterThanOrEqual(6)
    expect(buttons, 'every command block has a copy button').toBe(blocks)
    expect(html).toContain('navigator.clipboard.writeText')
    // The block whose first line is a placeholder copies only the real command.
    expect(html).toContain('data-copy="python -m http.server 8000"')
    expect(html).toContain("pre.getAttribute('data-copy') || pre.textContent")
  })

  // A page opened by double-clicking is not a secure context, so the modern
  // clipboard call is *rejected* there — and that reader is precisely the one
  // this guide exists for. A swallowed rejection left the button silent and the
  // clipboard empty, which is the worst of the three outcomes.
  it('falls back when the clipboard call is refused, rather than failing quietly', () => {
    expect(html).toMatch(/writeText\(text\)\.then\(said, legacy\)/)
    expect(html).toContain("document.execCommand('copy')")
    expect(html).not.toMatch(/writeText\(text\)\.then\(said, function \(\) \{\}\)/)
  })

  // A progress indicator that does not show progress is decoration. Steps
  // behind the reader read as done, which is also what fills the rail.
  it('marks the steps behind as done, not merely not-current', () => {
    expect(html).toMatch(/i < setupStep \? ' done'/)
    expect(html).toContain('.prog .pstep.done .dot')
    expect(html).toContain("aria-current")
  })

  it('closes the way a modal is expected to', () => {
    expect(html).toMatch(/e\.key === 'Escape'/)
    expect(html).toMatch(/e\.target === \$\('setup'\)/)
  })
})

// ── Made to be read ──────────────────────────────────────────────────────────
//
// The tool is dark and stays dark. The walkthrough is the one place somebody
// reads several paragraphs and copies commands out of a box, and that is worth
// a light sheet and a larger body size on its own terms.

describe('the walkthrough is legible', () => {
  it('gives the sheet its own light palette, without touching the page', () => {
    expect(html).toMatch(/\.sheet \{[\s\S]{0,400}background: #fff/)
    expect(html).toMatch(/--s-text: #/)
    // The page around it is untouched.
    expect(html).toMatch(/--bg:/)
  })

  it('sets body copy to 14px', () => {
    expect(html).toMatch(/\.sheet \{[\s\S]{0,500}font-size: 14px/)
  })

  it('hands over the download rather than naming a site to go and find', () => {
    expect(html).toMatch(/<a class="cta" href="https:\/\/ollama\.com\/download"/)
    expect(html).toContain('Download Ollama')
    expect(html).toContain('target="_blank"')
  })
})

// The pictures are drawn in the file, like everything else in it. A remote SVG
// would be the first thing this page ever loaded from the network.
describe('the diagrams', () => {
  it('draws one for every step, inline', () => {
    expect((html.match(/<figure class="dg">/g) ?? []).length).toBe(6)
    expect(html).not.toMatch(/<img[^>]+src=/i)
    expect(html).not.toMatch(/<use[^>]+href="http/i)
  })

  // Each carries a description, because a diagram nobody can see is not an
  // explanation — and this one is load-bearing.
  it('says in words what each one shows', () => {
    const described = (html.match(/aria-label="[^"]*\./g) ?? []).length
    expect(described, 'every figure describes itself').toBeGreaterThanOrEqual(6)
  })

  // The two checking steps show the terminal they are about to be looked at in,
  // so the reply can be recognised rather than parsed.
  it('shows the reply each check should produce', () => {
    expect((html.match(/<div class="term"/g) ?? []).length).toBe(2)
    expect(html).toContain('ollama version is 0.x.x')
    expect(html).toMatch(/class="l hit">qwen2\.5:7b-instruct/)
  })

  // The picture that earns its place: the same file, refused from disk and
  // allowed over localhost, side by side.
  it('draws the refusal that catches everybody', () => {
    expect(html).toMatch(/file:\/\/\/…\/token-flow\.html/)
    expect(html).toContain('http://localhost:8000')
    expect(html).toMatch(/403 Forbidden/)
  })
})

// ── What the machine can and cannot be asked ─────────────────────────────────
//
// A page gets one narrow window onto the hardware — a WebGL renderer string —
// and browsers are entitled to withhold it. Everything beyond that (video
// memory, which drive holds the models, what Ollama actually chose) is not
// readable from here, and the guide's value depends on it not pretending
// otherwise. These tests pin the honesty, not the wording.

describe('the hardware check', () => {
  it('reads the renderer the browser offers, and nothing it does not', () => {
    expect(html).toContain('WEBGL_debug_renderer_info')
    expect(html).toContain('UNMASKED_RENDERER_WEBGL')
  })

  it('recognises the cards that change the answer', () => {
    expect(html).toMatch(/nvidia\|geforce\|rtx\|gtx/)
    expect(html).toMatch(/radeon/)
    expect(html).toMatch(/intel\|iris\|uhd/)
    expect(html).toContain('apple')
  })

  // The failure mode worth guarding: a blank read turning into a verdict.
  it('says it was told nothing rather than inventing a verdict', () => {
    expect(html).toContain('The browser did not report a graphics card.')
    expect(html).toMatch(/says nothing about the hardware/)
  })

  // It defers to the one thing that actually knows.
  it('sends the reader to Ollama for the answer it cannot have', () => {
    expect(html).toContain('ollama ps')
    expect(html).toMatch(/PROCESSOR/)
  })

  // ── The drive ──
  //
  // No browser exposes which disk Ollama's models sit on, so the guide must not
  // read as though it looked. What it can say — and what people are actually
  // hitting — is paging once VRAM runs out.
  it('warns about the drive without claiming to have checked one', () => {
    expect(html).toContain('OLLAMA_MODELS')
    expect(html).toMatch(/page file on the system drive/)
    expect(html).toMatch(/decides how long the first rewrite waits, not how fast the rest are/)
  })
})

describe('the connection check', () => {
  it('asks the same host the rewrite button asks', () => {
    expect(html).toContain("fetch(OLLAMA + '/api/tags')")
    expect(html).toContain('id="probe"')
  })

  // Three outcomes that need different actions, told apart rather than merged
  // into "it did not work".
  it('tells the three failures apart', () => {
    expect(html).toMatch(/res\.status === 403/)
    expect(html).toContain('is not installed.')
    expect(html).toMatch(/Nothing answered on/)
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

  // The same guard the app grew, for the same reason: past the context window
  // Ollama drops the instruction rather than refusing the call, and what comes
  // back is field extraction rather than a rewrite. The download has no way to
  // read the window, so it assumes Ollama's 4096 default.
  it('refuses a paste too long for the window instead of sending it', () => {
    expect(html).toContain('var REWRITE_MAX_CHARS')
    expect(html).toMatch(/raw\.length > REWRITE_MAX_CHARS/)
    expect(html).toMatch(/Too long for the local model/)
    expect(html).toMatch(/Run one of the four modes/)
  })

  // ── The ceiling is shown, not only enforced ──
  //
  // It used to announce itself as a refusal after the button was pressed, which
  // is the one moment the reader can do nothing with it. It sits beside the
  // count it constrains now, and the button stops offering a call that cannot
  // work rather than accepting the press and apologising.
  it('shows the limit beside the token count', () => {
    expect(html).toContain('id="aiLimit"')
    expect(html).toMatch(/REWRITE_MAX_CHARS\.toLocaleString\(\) \+ ' chars'/)
    expect(html).toContain('.stat .sub.over')
  })

  // A mark as well as a colour. Amber alone says "this is different" and leaves
  // the reader to work out whether that is a warning — and says nothing at all
  // to somebody who cannot separate it from the grey.
  it('marks the over-limit count with a warning sign, not only a colour', () => {
    expect(html).toContain('m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3')
    expect(html).toMatch(/if \(over\) \{[\s\S]{0,200}createElementNS/)
  })

  // On the button too, and before it is pressed. The ceiling is part of what
  // the button offers, not a correction issued afterwards.
  it('states the limit on the button while it is still usable', () => {
    expect(html).toMatch(/Takes up to '\s*\+\s*REWRITE_MAX_CHARS\.toLocaleString\(\) \+ ' characters/)
    expect(html).toContain("$('ai-s').textContent")
  })

  // Red, not teal. Teal is this file's "this is fine", and a control that
  // cannot run is not fine — keeping the recommending colour on it reads as a
  // button somebody should keep pressing.
  it('turns the rewrite button red past the limit', () => {
    expect(html).toContain('.ai.over')
    expect(html).toMatch(/\$\('ai'\)\.className = over \? 'ai over' : 'ai'/)
    expect(html).toMatch(/\.ai\.over \{[\s\S]{0,140}rgba\(248,113,113/)
  })

  it('disables the rewrite button past the limit, rather than failing on press', () => {
    expect(html).toMatch(/\$\('ai'\)\.disabled = over/)
    expect(html).toContain('Too long for Flow AI')
    // Re-enabled through render(), which re-reads the ceiling — setting it
    // directly after a rewrite would switch on a button the length just
    // switched off.
    expect(html).not.toMatch(/btn\.disabled = false;\s*\$\('ai-t'\)/)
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
