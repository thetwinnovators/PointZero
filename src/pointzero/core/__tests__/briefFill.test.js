// Fill from the brief (user, 2026-12-04): facts the client's files state go
// into Frame as Known (from client), with the file as the source; your own
// entries stay; the problem in your words is offered, never replaced.
import { describe, it, expect } from 'vitest'
import { briefMessages, briefText, parseBrief, applyBrief, takeBriefProblem, MAX_BRIEF_CHARS } from '../briefFill.js'
import { basisOf } from '../clientDiscovery.js'

const FILES = [{ name: 'brief.pdf', text: 'Brightwater Home Care has 1,150 clients. See https://brightwater.example/about for more.' }]
const item = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', title: 'Home care',
  clientProfile: { problemYours: 'Care visits are missed.', size: 'Mine: 3 branches' },
  knownUnknown: { problemYours: { state: 'known-client' }, size: { state: 'assumed' }, industry: { state: 'assumed', by: 'model' } },
  anonymize: { enabled: false, alias: '' }, ...extra,
})

describe('Fill from the brief', () => {
  it('sends the files under their names, cut to fit, and asks for what they say only', () => {
    const m = briefMessages(FILES)
    expect(m[0].content).toMatch(/Use ONLY what the document says/)
    expect(m[1].content).toContain('=== FILE: brief.pdf ===')
    expect(m[1].content).not.toContain('problemYours:')
    expect(briefText([{ name: 'big.txt', text: 'x'.repeat(MAX_BRIEF_CHARS * 2) }]).length).toBeLessThan(MAX_BRIEF_CHARS + 200)
  })

  it('keeps only links written in the files and drops empty answers', () => {
    const raw = JSON.stringify({ fields: { industry: 'Home care', size: '1,150 clients', links: 'https://brightwater.example/about https://made-up.example', deadlines: 'Not stated', clientName: 'Brightwater Home Care' }, problem: 'Visits are missed and late.' })
    const r = parseBrief(raw, FILES)
    expect(r.error).toBeNull()
    expect(r.values).toEqual({ industry: 'Home care', size: '1,150 clients', links: 'https://brightwater.example/about', clientName: 'Brightwater Home Care' })
    expect(r.problem).toBe('Visits are missed and late.')
    expect(parseBrief('no json', FILES).error).toMatch(/expected shape/)
  })

  it('fills empty fields and model guesses as From the client, keeps what you typed, and offers the problem', () => {
    const { item: next, filled, offer } = applyBrief(item(), { values: { industry: 'Home care', size: '1,150 clients', clientName: 'Brightwater' }, problem: 'Visits are missed and late.' }, ['brief.pdf'], { at: '2026-12-04T10:00:00Z' })
    expect(filled.sort()).toEqual(['clientName', 'industry'])
    expect(next.clientProfile.size).toBe('Mine: 3 branches')
    expect(basisOf(next, 'industry')).toBe('known-client')
    expect(next.knownUnknown.industry.by).toBeUndefined()
    expect(next.knownUnknown.industry.source).toBe('From "brief.pdf" (read 2026-12-04)')
    expect(next.clientProfile.problemYours).toBe('Care visits are missed.')
    expect(offer).toBe('Visits are missed and late.')
  })

  it('writes the problem when yours is empty; Use it replaces it when you choose', () => {
    const empty = item({ clientProfile: {} })
    const { item: next, offer } = applyBrief(empty, { values: {}, problem: 'Visits are missed.' }, ['brief.pdf'])
    expect(offer).toBeNull()
    expect(next.clientProfile.problemYours).toBe('Visits are missed.')
    expect(next.problemStatement).toBe('Visits are missed.')
    const used = takeBriefProblem(item(), 'From the brief.', ['brief.pdf'])
    expect(used.clientProfile.problemYours).toBe('From the brief.')
    expect(used.problemStatement).toBe('From the brief.')
    expect(used.knownUnknown.problemYours.source).toMatch(/^From "brief.pdf"/)
  })
})
