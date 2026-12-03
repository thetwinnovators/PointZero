// The app manifest (Copilot update §2): merging, completeness, anchors, and
// that the manifest the app bundles is the complete one.
import { describe, it, expect } from 'vitest'
import { mergeManifest, checkAnchors, anchorsIn, indexManifest } from '../manifest.js'
import { manifest, lookup, errors as bundledErrors } from '../index.js'

const page = { id: 'page.x', title: 'X', route: '/x', purpose: 'p', phase: 'Home' }
const comp = { id: 'x.button', label: 'B', description: 'd', does: 'does', appearsOn: ['page.x'], help: 'h', explain: 'e' }

describe('mergeManifest', () => {
  it('merges files and reports nothing for complete entries', () => {
    const { manifest: m, errors } = mergeManifest({ 'a.pz.json': { pages: [page] }, 'b.pz.json': { components: [comp] } })
    expect(errors).toEqual([])
    expect(m.components[0]).toMatchObject({ id: 'x.button', source: 'b.pz.json' })
  })

  it('reports missing help and explain text, bad ids, duplicates, unknown pages and sections (AW-3a)', () => {
    const { errors } = mergeManifest({
      'a.pz.json': { pages: [page], components: [{ ...comp, help: '', explain: undefined }], widgets: [] },
      'b.pz.json': { components: [{ ...comp }, { ...comp, id: 'Bad Id' }, { ...comp, id: 'x.other', appearsOn: ['page.nope'] }] },
    })
    expect(errors.join('\n')).toMatch(/x\.button: missing help/)
    expect(errors.join('\n')).toMatch(/x\.button: missing explain/)
    expect(errors.join('\n')).toMatch(/unknown section "widgets"/)
    expect(errors.join('\n')).toMatch(/already used in a\.pz\.json/)
    expect(errors.join('\n')).toMatch(/id must look like/)
    expect(errors.join('\n')).toMatch(/unknown page page\.nope/)
  })

  it('requires tests, gates and a risk level on executable actions (AW-3d)', () => {
    const { errors } = mergeManifest({ 'a.pz.json': { actions: [{ id: 'act.run', name: 'Run' }] } })
    expect(errors.join('\n')).toMatch(/risk must be/)
    expect(errors.join('\n')).toMatch(/gates must be declared/)
    expect(errors.join('\n')).toMatch(/needs at least one test/)
  })
})

describe('anchors', () => {
  it('reads literal anchors from source', () => {
    expect(anchorsIn(`<a data-pz-id="a.b"/><Button pzId='c.d'/><x data-pz-id={dyn}/>`)).toEqual(['a.b', 'c.d'])
  })

  it('flags undescribed anchors and entries with no anchor (AW-3b, c); aliases count', () => {
    const { manifest: m } = mergeManifest({ 'a.pz.json': { pages: [page], components: [comp, { ...comp, id: 'x.renamed', aliases: ['x.old'] }] } })
    const errors = checkAnchors(m, new Map([['x.old', ['f.jsx']], ['x.stray', ['g.jsx']]]))
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatch(/"x\.stray".*no manifest entry/)
    expect(errors[1]).toMatch(/x\.button: no element/)
    expect(indexManifest(m)('x.old').id).toBe('x.renamed')
  })
})

describe('the bundled manifest', () => {
  it('is complete and carries the scoring glossary the term tooltips read', () => {
    expect(bundledErrors).toEqual([])
    expect(manifest.components.length).toBeGreaterThan(30)
    expect(lookup('concept.pillar-coverage').definition).toMatch(/five pillars/)
    expect(lookup('rule.build-needs-evidence').explanation).toMatch(/60%/)
    expect(lookup('home.composer.start').label).toBe('Start with step 1')
  })
})

describe('manifest versions and change logs (AW-4)', async () => {
  const { diffManifests, manifestVersion, snapshotManifest } = await import('../manifest.js')
  const base = { pages: [page], components: [comp, { ...comp, id: 'x.old' }], concepts: [], rules: [], actions: [] }
  it('the version changes only when content does; file paths do not count', () => {
    expect(manifestVersion(base)).toBe(manifestVersion({ ...base, components: base.components.map((c) => ({ ...c, source: 'elsewhere.pz.json' })) }))
    expect(manifestVersion(base)).not.toBe(manifestVersion({ ...base, components: [{ ...comp, help: 'new help' }, base.components[1]] }))
    expect(snapshotManifest(base).components[0]).not.toHaveProperty('source')
  })
  it('reports added, removed, changed and renamed entries', () => {
    const after = { ...base, components: [{ ...comp, help: 'new help' }, { ...comp, id: 'x.new-name', aliases: ['x.old'] }, { ...comp, id: 'x.added' }] }
    const d = diffManifests(base, after)
    expect(d.added.map((e) => e.id)).toEqual(['x.added'])
    expect(d.removed).toEqual([])
    expect(d.renamed).toEqual([{ from: 'x.old', to: 'x.new-name' }])
    expect(d.changed).toEqual([{ id: 'x.button', fields: ['help'] }])
    expect(diffManifests(after, base).removed.map((e) => e.id)).toContain('x.added')
  })
})
