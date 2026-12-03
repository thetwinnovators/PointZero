// The header search, the pure part: projects by any text on them, pages and
// the app guide from the manifest, all matched locally.
import { describe, it, expect } from 'vitest'
import {
  queryWords, textOf, snippet, searchProjects, recentProjects, guideRecords, searchGuide, searchEverything, projectIdAt, projectTarget,
} from '../globalSearch.js'
import { isSearchShortcut, matchShortcut } from '../copilot/shortcuts.js'
import { manifest } from '../../manifest/index.js'

const items = [
  { id: 'a', title: 'Gym churn', problemStatement: 'Gym owners lose members after the first month.', updatedAt: '2026-11-01' },
  { id: 'b', title: 'Clinic waiting lists', problemStatement: 'Patients wait weeks to see a physiotherapist.', prdNotes: 'Must work offline in rural clinics.', updatedAt: '2026-12-01' },
  { id: 'c', title: 'Café loyalty', problemStatement: 'Small cafés cannot run a loyalty scheme.', followUpQuestions: ['Who pays?', { q: 'Which members return?' }], updatedAt: '2026-10-01' },
  { id: 'd', title: 'Client: Acme stores', projectMode: 'client_discovery', problemStatement: 'Acme wants fewer returns.', updatedAt: '2026-09-01' },
]

describe('query words', () => {
  it('lower-cases, drops accents and punctuation, and needs two characters', () => {
    expect(queryWords('  Café, LOYALTY! ')).toEqual(['cafe', 'loyalty'])
    expect(queryWords('a')).toEqual([])
    expect(queryWords('')).toEqual([])
  })
  it('reads text out of lists and objects', () => {
    expect(textOf(['x', { y: 'z', n: 2 }, null])).toBe('x z 2')
  })
})

describe('projects', () => {
  it('finds a project by its title, title hits first', () => {
    const r = searchProjects(items, 'gym')
    expect(r.map((x) => x.key)).toEqual(['project:a'])
    expect(r[0]).toMatchObject({ title: 'Gym churn', kind: 'project', field: 'title', to: '/sprints/a' })
    expect(r[0].detail).toMatch(/Gym owners lose members/)
  })
  it('finds a project by its problem statement and opens Define', () => {
    const r = searchProjects(items, 'physiotherapist')
    expect(r[0]).toMatchObject({ key: 'project:b', field: 'problemStatement', to: '/sprints/b?phase=define' })
    expect(r[0].detail).toMatch(/^Problem statement: .*physiotherapist/)
  })
  it('finds text in other fields and opens the phase that holds it', () => {
    expect(searchProjects(items, 'offline')[0]).toMatchObject({ key: 'project:b', field: 'prdNotes', to: '/sprints/b?phase=build' })
    expect(searchProjects(items, 'who pays')[0]).toMatchObject({ key: 'project:c', field: 'followUpQuestions' })
  })
  it('needs every word somewhere on the project', () => {
    expect(searchProjects(items, 'gym physiotherapist')).toEqual([])
    expect(searchProjects(items, 'gym month').map((x) => x.key)).toEqual(['project:a'])
  })
  it('matches without accents, and opens a client project as it is', () => {
    expect(searchProjects(items, 'cafe')[0].key).toBe('project:c')
    expect(searchProjects(items, 'returns')[0]).toMatchObject({ key: 'project:d', to: '/sprints/d' })
    expect(projectTarget({ id: 'x y' }, { phase: 'build' })).toBe('/sprints/x%20y?phase=build')
  })
  it('ranks a word-start match above one inside a word', () => {
    const r = searchProjects([{ id: 'p', title: 'Remembers', problemStatement: '' }, { id: 'q', title: 'Members club', problemStatement: '' }], 'mem')
    expect(r.map((x) => x.key)).toEqual(['project:q', 'project:p'])
  })
  it('offers the most recent projects before you type', () => {
    expect(recentProjects(items, 2).map((x) => x.key)).toEqual(['project:b', 'project:a'])
  })
  it('excerpts long text around the word found', () => {
    const long = `${'Lorem ipsum dolor sit amet. '.repeat(10)}The needle is here. ${'More words follow. '.repeat(10)}`
    const s = snippet(long, ['needle'], 60)
    expect(s.startsWith('…')).toBe(true)
    expect(s).toMatch(/needle/)
    expect(s.length).toBeLessThanOrEqual(62)
  })
})

describe('pages and the app guide', () => {
  it('turns the manifest into pages, controls, terms and rules', () => {
    const recs = guideRecords(manifest)
    expect(recs.some((r) => r.kind === 'page' && r.to === '/ideas')).toBe(true)
    expect(recs.some((r) => r.kind === 'control' && r.anchor === 'shell.copilot')).toBe(true)
    expect(recs.some((r) => r.kind === 'term' && r.to.startsWith('/help?q='))).toBe(true)
    // Pages inside a project only while one is open.
    expect(recs.some((r) => r.key === 'page:page.sprint.decide')).toBe(false)
    expect(guideRecords(manifest, { projectId: 'a' }).find((r) => r.key === 'page:page.sprint.decide').to).toBe('/sprints/a?phase=decide')
  })
  it('finds pages by name and guide entries by what they do', () => {
    const recs = guideRecords(manifest)
    const { pages, guide } = searchGuide(recs, 'settings')
    expect(pages[0]).toMatchObject({ kind: 'page', to: '/settings' })
    expect(searchGuide(recs, 'copilot').guide.some((r) => r.anchor === 'shell.copilot')).toBe(true)
    expect(guide.length).toBeLessThanOrEqual(6)
  })
  it('shows a control that appears under one name on several pages once', () => {
    const recs = [
      { key: 'control:x.a', group: 'guide', kind: 'control', title: 'Delete', detail: 'Deletes', body: 'Deletes', anchor: 'x.a' },
      { key: 'control:x.b', group: 'guide', kind: 'control', title: 'Delete', detail: 'Deletes', body: 'Deletes', anchor: 'x.b' },
    ]
    expect(searchGuide(recs, 'delete').guide).toHaveLength(1)
  })
})

describe('everything at once', () => {
  it('groups projects, pages and Help, and lists them flat for the arrow keys', () => {
    const { groups, flat } = searchEverything({ query: 'projects', items: [{ id: 'z', title: 'Projects for schools', problemStatement: '' }], manifest })
    expect(groups.map((g) => g.label)).toEqual(['Projects', 'Pages', 'Help'])
    expect(flat[0].key).toBe('project:z')
    expect(flat.length).toBe(groups.reduce((n, g) => n + g.results.length, 0))
  })
  it('shows recent projects with no query, and nothing when nothing matches', () => {
    expect(searchEverything({ query: '', items, manifest }).groups.map((g) => g.label)).toEqual(['Recent projects'])
    expect(searchEverything({ query: 'zzqqxx', items, manifest }).flat).toEqual([])
  })
  it('knows the project open at an address', () => {
    expect(projectIdAt('/sprints/vf_1')).toBe('vf_1')
    expect(projectIdAt('/sprints/vf_1/print/prd')).toBe('vf_1')
    expect(projectIdAt('/ideas')).toBeNull()
  })
})

describe('the search shortcut', () => {
  const key = (k, extra = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: { tagName: 'BODY' }, ...extra })
  it('is / outside a field, and Ctrl+/ or Cmd+/ anywhere', () => {
    expect(isSearchShortcut(key('/'))).toBe(true)
    expect(isSearchShortcut(key('/', { target: { tagName: 'INPUT' } }))).toBe(false)
    expect(isSearchShortcut(key('/', { ctrlKey: true, target: { tagName: 'TEXTAREA' } }))).toBe(true)
    expect(isSearchShortcut(key('/', { metaKey: true }))).toBe(true)
    expect(isSearchShortcut(key('?', { shiftKey: true }))).toBe(false)
  })
  it('does not take Copilot\'s Ctrl+K or the cheat sheet\'s ?', () => {
    expect(matchShortcut(key('/')).id).toBe('shortcut.search')
    expect(matchShortcut(key('k', { ctrlKey: true })).id).toBe('shortcut.copilot')
    expect(matchShortcut(key('?', { shiftKey: true })).id).toBe('shortcut.cheat-sheet')
  })
})
