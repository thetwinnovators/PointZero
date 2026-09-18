// SEO and link previews.
//
// The judgement this encodes is that the two are not equally valuable for every
// product. A product whose every route is behind a login has nothing for a
// crawler to index, and reporting search work as an opportunity there would
// send a team to optimise a channel they do not have. Link previews are the
// opposite: every product that grows by people sending each other links depends
// on them.

import { describe, it, expect } from 'vitest'
import { analyseSeo, type SourceFile } from '../analyse.js'

const f = (path: string, text: string): SourceFile => ({ path, text })
const find = (r: ReturnType<typeof analyseSeo>, id: string) => r.findings.find((x) => x.id === id)

const HTML = (head: string) =>
  f('index.html', `<!DOCTYPE html><html lang="en"><head>${head}</head><body></body></html>`)

const BARE = [HTML('<title>House of Style</title>')]

describe('link previews', () => {
  it('reports the absence of Open Graph tags as high', () => {
    const r = analyseSeo(BARE)
    expect(find(r, 'no-open-graph')?.severity).toBe('high')
    expect(find(r, 'no-open-graph')?.audience).toBe('link previews')
    expect(find(r, 'no-open-graph')?.detail).toMatch(/bare URL|raw address/)
  })

  it('names which of the four are missing when some exist', () => {
    const r = analyseSeo([HTML('<meta property="og:title" content="x" />')])
    const finding = find(r, 'open-graph')
    expect(finding?.title).toMatch(/missing og:description, og:image, og:url/)
    expect(finding?.severity).toBe('medium')
  })

  // A tag added by a CDN would not appear in the repository, and a team told to
  // add tags they already have would add them twice.
  it('says an edge-injected tag would be invisible here', () => {
    expect(find(analyseSeo(BARE), 'no-open-graph')?.because).toMatch(/CDN or a prerender/)
  })

  // Different problem from having none: every link previews identically.
  it('flags static tags on a client-rendered app, but only once tags exist', () => {
    expect(find(analyseSeo(BARE), 'static-previews')).toBeUndefined()
    const withTags = analyseSeo([HTML('<meta property="og:title" content="x" />')])
    expect(find(withTags, 'static-previews')?.detail).toMatch(/before any JavaScript runs/)
  })

  it('does not flag static previews when the app renders on the server', () => {
    const r = analyseSeo([
      HTML('<meta property="og:title" content="x" />'),
      f('src/entry.tsx', 'import { renderToString } from "react-dom/server"'),
    ])
    expect(find(r, 'static-previews')).toBeUndefined()
  })
})

describe('search, where there is nothing to search', () => {
  // The hinge. With no public route, search findings are context rather than
  // opportunities.
  it('says outright when nothing is indexable', () => {
    const r = analyseSeo(BARE, { publicRoutes: 0 })
    expect(find(r, 'nothing-to-index')?.severity).toBe('info')
    expect(find(r, 'nothing-to-index')?.detail).toMatch(/reaches the login screen and stops/)
  })

  it('downgrades robots.txt and drops the sitemap when nothing is public', () => {
    const r = analyseSeo(BARE, { publicRoutes: 0 })
    expect(find(r, 'no-robots')?.severity).toBe('low')
    expect(find(r, 'no-sitemap')).toBeUndefined()
    expect(find(r, 'no-canonical')).toBeUndefined()
  })

  it('raises them again when public routes exist', () => {
    const r = analyseSeo(BARE, { publicRoutes: 4 })
    expect(find(r, 'nothing-to-index')).toBeUndefined()
    expect(find(r, 'no-robots')?.severity).toBe('medium')
    expect(find(r, 'no-sitemap')).toBeDefined()
  })

  // Unknown is not zero. With no router read, the product is treated as
  // possibly public rather than definitely private.
  it('treats an unknown public-route count as possibly indexable', () => {
    const r = analyseSeo(BARE)
    expect(find(r, 'nothing-to-index')).toBeUndefined()
    expect(find(r, 'no-sitemap')).toBeDefined()
  })

  it('finds robots.txt wherever it is served from', () => {
    expect(find(analyseSeo([...BARE, f('public/robots.txt', 'User-agent: *')]), 'no-robots'))
      .toBeUndefined()
  })
})

describe('titles', () => {
  it('reports one title for every screen, and says why it matters beyond search', () => {
    const r = analyseSeo(BARE)
    expect(find(r, 'one-title')?.audience).toBe('both')
    expect(find(r, 'one-title')?.next).toMatch(/bookmarks and browser history/)
    expect(find(r, 'one-title')?.detail).toMatch(/"House of Style"/)
  })

  it.each([
    'document.title = name',
    'import { Helmet } from "react-helmet"',
    'useDocumentTitle("x")',
  ])('is satisfied by %s', (code) => {
    expect(find(analyseSeo([...BARE, f('src/a.tsx', code)]), 'one-title')).toBeUndefined()
  })
})

describe('images', () => {
  it('counts images with no alt attribute at all', () => {
    const r = analyseSeo([...BARE, f('src/a.tsx', '<img src="a" /><img src="b" alt="b" />')])
    expect(find(r, 'img-alt')?.title).toBe('1 of 2 images have no alt text')
  })

  // A decorative image correctly carries an empty alt, and that is present.
  it('counts an empty alt as present', () => {
    const r = analyseSeo([...BARE, f('src/a.tsx', '<img src="a" alt="" />')])
    expect(find(r, 'img-alt')).toBeUndefined()
  })

  it('rates it high when most images are missing one', () => {
    const r = analyseSeo([...BARE, f('src/a.tsx', '<img src="a" /><img src="b" /><img src="c" alt="c" />')])
    expect(find(r, 'img-alt')?.severity).toBe('high')
    expect(find(r, 'img-alt')?.next).toMatch(/Accessibility first, search second/)
  })
})

describe('the prompts', () => {
  it('tells the agent to confirm against the deployed page before adding tags', () => {
    expect(find(analyseSeo(BARE), 'no-open-graph')?.prompt)
      .toMatch(/Confirm that is still true of the deployed page/)
  })

  // Copy is somebody's decision, not an agent's.
  it('does not ask an agent to invent marketing copy', () => {
    expect(find(analyseSeo(BARE), 'no-open-graph')?.prompt).toMatch(/Do not invent copy/)
  })

  it('gives every prompt an acceptance test', () => {
    for (const x of analyseSeo(BARE, { publicRoutes: 0 }).findings) {
      if (x.prompt) expect(x.prompt).toMatch(/Acceptance:/)
    }
  })

  // Deferred work gets no prompt: generating a sitemap now would list a login
  // screen.
  it('offers no prompt for work that should wait', () => {
    const r = analyseSeo(BARE, { publicRoutes: 4 })
    expect(find(r, 'no-sitemap')?.prompt).toBeNull()
    expect(find(r, 'no-canonical')?.prompt).toBeNull()
  })
})

describe('what it got right', () => {
  it('reports the declared language rather than only faults', () => {
    expect(find(analyseSeo(BARE), 'lang')?.severity).toBe('info')
    expect(find(analyseSeo(BARE), 'lang')?.title).toMatch(/"en"/)
  })

  it('carries the facts it read, for a reader who wants to check', () => {
    const r = analyseSeo([HTML('<title>T</title><meta name="description" content="D" />')])
    expect(r.facts.title).toBe('T')
    expect(r.facts.description).toBe('D')
    expect(r.facts.lang).toBe('en')
    expect(r.facts.openGraph).toEqual([])
  })
})
