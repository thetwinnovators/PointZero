// Show me, Explain this, the menu and shortcuts — the pure part (Copilot
// update tests 4, 12, 13, 14).
import { describe, it, expect } from 'vitest'
import { whereIs, currentPage, unavailableReason, explainElement, menuGroups } from '../copilot/guide.js'
import { BINDINGS, matchShortcut, keyLabel } from '../copilot/shortcuts.js'
import { computeVerdict } from '../shared.js'
import { manifest, lookup } from '../../manifest/index.js'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = (extra = {}) => ({
  id: 's', title: 'T', problemStatement: 'p', status: 'complete', stage1: {}, stage2: [], stage3: [], stage4: null, stage6: {},
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8 }])) }, stageErrors: { stage4: 'empty-response' }, ...extra,
})

describe('where a control is (SM-4)', () => {
  it('knows the current page from the path and phase', () => {
    expect(currentPage({ pathname: '/ideas' })).toBe('page.ideas')
    expect(currentPage({ pathname: '/sprints/s', phase: 'decide' })).toBe('page.sprint.decide')
  })
  it('says how to reach a control on another page or phase', () => {
    expect(whereIs(manifest, 'decide.verdict', { pathname: '/sprints/s', phase: 'define' }).target).toMatchObject({ page: 'page.sprint.decide', to: { phase: 'decide' } })
    expect(whereIs(manifest, 'ideas.search', { pathname: '/sprints/s', phase: 'define' }).target.to).toEqual({ route: '/ideas' })
    expect(whereIs(manifest, 'decide.verdict', { pathname: '/sprints/s', phase: 'decide' }).onThisPage).toBe(true)
    expect(whereIs(manifest, 'decide.verdict', { pathname: '/ideas' })).toMatchObject({ target: null, needsSprint: true })
  })
})

describe('why a control cannot be shown (SM-7)', () => {
  it('names the cause and the fix', () => {
    expect(unavailableReason('decide.research.run', { item: sprint() })).toMatch(/Web research is off/)
    expect(unavailableReason('decide.verdict', { item: { id: 's' } })).toMatch(/needs the scorecard/)
    expect(unavailableReason('analyse.run.cancel', { item: sprint(), running: false })).toMatch(/only while the analysis is running/)
    expect(unavailableReason('decide.verdict', {})).toMatch(/no project is open/)
    expect(unavailableReason('ideas.search', {})).toBeNull()
  })
})

describe('Explain this (EX-1 to EX-6)', () => {
  it('the verdict is explained from code, quoting the rationale exactly (EX-2)', () => {
    const item = sprint()
    const r = explainElement(manifest, 'decide.verdict', { item })
    expect(r.source).toBe('code')
    expect(r.text).toContain(computeVerdict(item).rationale)
  })
  it('a pillar and a stage are explained from the project', () => {
    expect(explainElement(manifest, 'decide.pillar.toggle', { entityId: 'Viability', item: sprint() }).text).toMatch(/Viability scores 8\/10 and weighs 20/)
    expect(explainElement(manifest, 'analyse.run.retry-stage', { entityId: 'stage4', item: sprint() }).text).toMatch(/answered with nothing/)
  })
  it('a term comes from the glossary; any other control from its guide entry, with more when detailed (EX-4)', () => {
    expect(explainElement(manifest, 'help.term', { entityId: 'concept.verdict', lookup }).text).toMatch(/^Verdict:/)
    const brief = explainElement(manifest, 'ideas.search', {})
    const detailed = explainElement(manifest, 'ideas.search', { depth: 'detailed' })
    expect(brief).toMatchObject({ source: 'manifest', refs: ['ideas.search'], gap: false })
    expect(detailed.text.length).toBeGreaterThan(brief.text.length)
  })
  it('says what the one you pointed at says, and where it sits', () => {
    const content = 'Business intent: Cut missed appointments. Served by 2 intents. Untested: no hypothesis tests it yet.'
    const r = explainElement(manifest, 'users.map.node', { content, where: 'Business intents, in Intent map, in Intent discovery' })
    expect(r.text).toMatch(/^Intent on the map: One card on the intent map/)
    expect(r.text).toContain(`This one: ${content}`)
    expect(r.text).toContain('Where it sits: Business intents, in Intent map, in Intent discovery.')
    expect(r.text).toMatch(/serves a business intent/)
    // A control whose text is just its own name adds nothing.
    expect(explainElement(manifest, 'users.map.node', { content: 'Intent on the map' }).text).not.toContain('This one:')
  })
  it('an element the guide does not describe is reported as a gap (EX-6)', () => {
    expect(explainElement(manifest, 'nope.unknown', {})).toMatchObject({ gap: true, source: 'none' })
  })
})

describe('the right-click menu (§5.1)', () => {
  it('has Agent .0 items, the control\'s own quick actions, and Go to', () => {
    const g = menuGroups({ manifest, anchorId: 'decide.pillar.toggle', entityId: 'Viability', item: sprint(), inSprint: true })
    expect(g.map((x) => x.group)).toEqual(['Agent .0', 'Quick actions', 'Comment', 'Go to'])
    expect(g[2].items[0]).toMatchObject({ id: 'add-comment', shortcut: 'C' })
    const quick = g[1].items
    expect(quick.map((i) => i.id)).toEqual(['draft-evidence', 'research-pillar'])
    expect(quick[1].disabledReason).toMatch(/Web research is off/)          // shown, with why
  })
  it('selected text gets its own group; phases need a project', () => {
    const g = menuGroups({ manifest, selection: 'some text', inSprint: false })
    expect(g.map((x) => x.group)).toEqual(['Selected text', 'Go to'])
    expect(g[1].items.find((i) => i.id === 'go-decide').disabledReason).toMatch(/Open a project/)
    expect(g[1].items.find((i) => i.id === 'go-ideas').disabledReason).toBeNull()
  })
})

describe('shortcuts (§5.2)', () => {
  const key = (k, o = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: { tagName: 'BODY' }, ...o })
  it('every binding is in the guide with the same keys (HK-6, HK-8), and the reverse', () => {
    expect(BINDINGS.map((b) => `${b.id} ${b.keys}`).sort()).toEqual(manifest.shortcuts.map((s) => `${s.id} ${s.keys}`).sort())
  })
  it('matches modifier shortcuts, ? and G-then-letter', () => {
    expect(matchShortcut(key('k', { ctrlKey: true })).id).toBe('shortcut.copilot')
    expect(matchShortcut(key('E', { metaKey: true, shiftKey: true })).id).toBe('shortcut.explain')
    expect(matchShortcut(key('S', { ctrlKey: true, shiftKey: true })).id).toBe('shortcut.show-me')
    expect(matchShortcut(key('F10', { shiftKey: true })).id).toBe('shortcut.menu')
    expect(matchShortcut(key('?', { shiftKey: true })).id).toBe('shortcut.cheat-sheet')
    const g = matchShortcut(key('g'))
    expect(g).toEqual({ id: null, pendingG: true })
    expect(matchShortcut(key('c'), { pendingG: true }).id).toBe('shortcut.go-decide')
    // C alone comments (user, 2026-12-09); Ctrl+C stays Copy; Ctrl+Alt+M comments while typing.
    expect(matchShortcut(key('c')).id).toBe('shortcut.comment')
    expect(matchShortcut(key('c', { ctrlKey: true })).id).toBeNull()
    expect(matchShortcut(key('m', { ctrlKey: true, altKey: true, target: { tagName: 'TEXTAREA' } })).id).toBe('shortcut.comment-typing')
  })
  it('single keys do nothing while typing in a field (test 13); modifiers still work', () => {
    const inField = { target: { tagName: 'TEXTAREA' } }
    expect(matchShortcut(key('?', inField)).id).toBeNull()
    expect(matchShortcut(key('g', inField))).toEqual({ id: null, pendingG: false })
    expect(matchShortcut(key('d', inField), { pendingG: true }).id).toBeNull()
    expect(matchShortcut(key('k', { ...inField, ctrlKey: true })).id).toBe('shortcut.copilot')
  })
  it('labels Ctrl or Cmd by platform (HK-7)', () => {
    expect(keyLabel('Mod+Shift+E', false)).toBe('Ctrl+Shift+E')
    expect(keyLabel('Mod+Shift+E', true)).toBe('Cmd+Shift+E')
    expect(keyLabel('G D', false)).toBe('G then D')
  })
})

describe('tours (SM-3)', () => {
  it('every step points at a described control, and the guide is complete', async () => {
    const { errors } = await import('../../manifest/index.js')
    expect(errors).toEqual([])
    for (const t of manifest.tours) for (const s of t.steps) expect(manifest.components.some((c) => c.id === s.anchor), s.anchor).toBe(true)
  })
})
