// src/lib/flowAI/__tests__/locate.test.js
//
// "Where is X" is answered by going there. The risk in that is navigating
// somebody away from what they were doing because a sentence happened to
// contain a feature's name, so most of these tests are about when NOT to move.

import { describe, it, expect } from 'vitest'
import { isLocationQuestion, locateFromQuery, locationReply, routeMapFromFeatures } from '../locate.js'
import { FEATURES } from '../flowAgentKnowledgeBase.js'
import { LANDMARKS } from '../landmarks.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('recognising a question about where something is', () => {
  it.each([
    'where is Token Flow',
    "where's Flow Reports",
    'where are the Venture Flow projects',
    'how do I find Flow Academy',
    'take me to Flow Trade',
    'show me the page for Agent Watch',
    'open Flow Code',
  ])('treats "%s" as a location question', (q) => {
    expect(isLocationQuestion(q)).toBe(true)
  })

  // A question about the thing deserves prose, not a page. Navigating away
  // while somebody is reading an answer is worse than answering slowly.
  it.each([
    'what is Token Flow',
    "what's Flow Reports",
    'what is Flow Academy and where does it live',
    'what are the Venture Flow stages',
  ])('leaves "%s" to be answered in words', (q) => {
    expect(isLocationQuestion(q)).toBe(false)
  })

  it('is not a location question with no question in it', () => {
    expect(isLocationQuestion('')).toBe(false)
    expect(isLocationQuestion('Token Flow')).toBe(false)
  })
})

describe('resolving one to a place', () => {
  it('finds the route and the rail entry it hangs under', () => {
    const got = locateFromQuery('where is Token Flow')
    expect(got.route).toBe('/token-flow')
    expect(got.railLabel).toBe('Token Flow')
    expect(got.feature.name).toBe('Token Flow')
  })

  it.each([
    ['where is Flow Reports', '/flow-reports'],
    ['take me to Venture Flow', '/venture-flow'],
    ['how do I find Flow Academy', '/education'],
    ['where is Agent Watch', '/agent-watch'],
  ])('%s → %s', (q, route) => {
    expect(locateFromQuery(q)?.route).toBe(route)
  })

  // The important negative. A location question naming nothing must not pick a
  // feature at random and move somebody's screen.
  it('stays put when the question names no feature', () => {
    expect(locateFromQuery('where did I put that pricing note')).toBeNull()
    expect(locateFromQuery('where are my keys')).toBeNull()
  })

  it('says where it is going in one line', () => {
    expect(locationReply(locateFromQuery('where is Flow Reports')))
      .toBe('Flow Reports is under Flow Reports in the left rail — opening it now.')
  })
})

describe('the route map the navigate action uses', () => {
  const map = routeMapFromFeatures()

  // The drift this replaces: four features had shipped and none could be opened
  // by asking, because the map was a second hand-kept copy of the same facts.
  it.each(['token flow', 'flow reports', 'agent watch', 'poschi reports'])(
    'knows how to open %s', (name) => {
      expect(map[name]).toBeTruthy()
    })

  it('covers every feature that has a route', () => {
    const missing = FEATURES
      .filter((f) => f.location?.route)
      .filter((f) => !map[f.name.toLowerCase()])
      .map((f) => f.name)
    expect(missing).toEqual([])
  })
})

// ── Landmarks: things inside a page ─────────────────────────────────────────
//
// "Where can I restart the daemon" has a real answer — a panel on the System
// page — and used to get a lecture about systemctl. "Show me your Flow Trade
// strategies" has one too, and used to land on the Flow Trade dashboard.

describe('finding something inside a page', () => {
  it.each([
    ['where can I restart the daemon', '/system', 'daemon-controls'],
    ['show me your Flow Trade strategies', '/flow-trade', 'flow-trade-strategies'],
    ['where is my trade journal', '/flow-trade', 'flow-trade-journal'],
    ['where is autopilot readiness', '/flow-trade', 'flow-trade-readiness'],
  ])('%s → %s', (query, route, key) => {
    const got = locateFromQuery(query)
    expect(got.kind).toBe('landmark')
    expect(got.route).toBe(route)
    expect(got.selector).toBe(`[data-fm-landmark="${key}"]`)
  })

  // The ordering that matters. A landmark phrase contains a feature name, so
  // checking features first would send somebody to the Flow Trade dashboard
  // when they asked for the strategies inside it.
  it('prefers the landmark over the feature whose name it contains', () => {
    expect(locateFromQuery('show me your Flow Trade strategies').kind).toBe('landmark')
    expect(locateFromQuery('take me to Flow Trade').kind).toBe('feature')
  })

  it('says what it found and what it is', () => {
    expect(locationReply(locateFromQuery('where can I restart the daemon')))
      .toMatch(/^Daemon controls — Start and stop the FlowAgent daemon/)
  })
})

describe('every landmark points at something that renders', () => {
  // A selector matching nothing fails silently — the glow simply never appears.
  // These attributes are placed by hand in the views, so this is the thing that
  // catches one being renamed or removed.
  const sources = [
    'src/views/SystemPanel.jsx',
    'src/flow-trade/v2/V2Shell.jsx',
    'src/views/TokenFlow.jsx',
    'src/views/Workflows.jsx',
    'src/views/VentureFlow.jsx',
    'src/views/GlobeView.jsx',
    'src/views/Memory.jsx',
    'src/components/ui/TabBar.jsx',
    'src/flow-reports/FlowReportProjectPage.tsx',
    'src/flow-reports/ReportView.tsx',
  ].map((f) => readFileSync(join(process.cwd(), f), 'utf8')).join('\n')

  // Tab bars build their attribute from a template — `flow-trade-${id}` and so
  // on — so a literal search will not find them. Both the template and the tab
  // id are checked instead, which still fails if either is renamed.
  const TEMPLATED = [
    { prefix: 'flow-trade', tpl: 'data-fm-landmark={`flow-trade-${id}`}' },
    { prefix: 'workflows', tpl: 'data-fm-landmark={`workflows-${t.id}`}' },
    { prefix: 'venture-flow', tpl: 'data-fm-landmark={`venture-flow-${t.id}`}' },
    { prefix: 'flow-globe', tpl: 'data-fm-landmark={`flow-globe-${id}`}' },
    // Memory hands a prefix to the shared TabBar, which builds the attribute.
    { prefix: 'knowledge-base', tpl: 'landmark="knowledge-base"' },
  ]

  it.each(LANDMARKS.map((l) => [l.key, l]))('%s has its anchor in the markup', (key, l) => {
    const literal = `data-fm-landmark="${key}"`
    const t = TEMPLATED.find((x) => key.startsWith(`${x.prefix}-`))
    const templated = Boolean(t)
      && sources.includes(t.tpl)
      && sources.includes(`'${key.slice(t.prefix.length + 1)}'`)
    expect(
      sources.includes(literal) || templated,
      `${key} has no data-fm-landmark anchor in the views, so its glow would never appear.`,
    ).toBe(true)
    expect(l.selector).toBe(`[data-fm-landmark="${key}"]`)
  })

  it('has no two landmarks claiming the same key', () => {
    const keys = LANDMARKS.map((l) => l.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
