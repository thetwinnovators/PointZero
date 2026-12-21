// Do it for me's people step (user, 2026-12-21: ".0 did not generate the
// persona & empathy maps draft as well as the journey maps during the run
// unattended session"): personas when there are none, then a journey for each
// persona without one, drafts included. The model calls are mocked.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../sprint/draftSprintPersonas.js', () => ({ draftSprintPersonas: vi.fn() }))
vi.mock('../client/draftSection.js', () => ({ draftSection: vi.fn() }))

const { draftPeople } = await import('../sprint/draftPeople.js')
const { draftSprintPersonas } = await import('../sprint/draftSprintPersonas.js')
const { draftSection } = await import('../client/draftSection.js')

const persona = (id) => ({ id, text: `Persona ${id}`, status: 'pending' })
const hook = (item) => {
  const s = { latest: { current: item }, save: async (next) => { s.latest.current = next } }
  return s
}

beforeEach(() => { vi.mocked(draftSprintPersonas).mockReset(); vi.mocked(draftSection).mockReset() })

describe('draftPeople', () => {
  it('drafts the personas, then a journey for each, and counts both', async () => {
    const s = hook({ id: 'p1', problemStatement: 'p', personas: [] })
    vi.mocked(draftSprintPersonas).mockImplementation(async (h) => { h.latest.current = { ...h.latest.current, personas: [persona('a'), persona('b')] }; return { added: ['a', 'b'], problem: null } })
    vi.mocked(draftSection).mockImplementation(async (_h, section, { personaId }) => ({ added: [`${section}:${personaId}`], problem: null }))
    const r = await draftPeople(s, { journeys: true })
    expect(r).toMatchObject({ ok: true, personas: 2, journeys: 2, problems: [] })
    expect(vi.mocked(draftSection).mock.calls.map((c) => [c[1], c[2].personaId, c[2].withDrafts])).toEqual([['journeys', 'a', true], ['journeys', 'b', true]])
  })

  it('keeps the personas already there and maps only those without a journey', async () => {
    const s = hook({ id: 'p1', problemStatement: 'p', personas: [persona('a'), persona('b')], journeys: [{ id: 'j', kind: 'stage', personaId: 'a', text: 'Notices' }] })
    vi.mocked(draftSection).mockResolvedValue({ added: ['x'], problem: null })
    const r = await draftPeople(s, { journeys: true })
    expect(draftSprintPersonas).not.toHaveBeenCalled()
    expect(vi.mocked(draftSection).mock.calls.map((c) => c[2].personaId)).toEqual(['b'])
    expect(r).toMatchObject({ ok: true, personas: 0, journeys: 1 })
  })

  it('without the journey map on the path, drafts personas only', async () => {
    const s = hook({ id: 'p1', problemStatement: 'p' })
    vi.mocked(draftSprintPersonas).mockResolvedValue({ added: ['a'], problem: null })
    expect(await draftPeople(s, { journeys: false })).toMatchObject({ ok: true, personas: 1, journeys: 0 })
    expect(draftSection).not.toHaveBeenCalled()
  })

  it('says why when nothing was drafted', async () => {
    const s = hook({ id: 'p1', problemStatement: 'p' })
    vi.mocked(draftSprintPersonas).mockResolvedValue({ added: [], problem: 'The model sent back nothing.' })
    expect(await draftPeople(s, { journeys: true })).toMatchObject({ ok: false, problems: ['Personas: The model sent back nothing.'] })
  })
})
