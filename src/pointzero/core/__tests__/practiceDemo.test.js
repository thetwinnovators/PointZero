// Show me in a practice project (user, 2026-12-03): a control that lives in
// a project opens the practice project of the right kind at its page; the
// practice client project is filled in across all five phases, with your
// entries and open hypotheses only.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../storage.js', async (orig) => ({
  ...(await orig()),
  loadItems: vi.fn(async () => store.items),
  saveItem: vi.fn(async (it) => { store.saved.push(it); return it }),
}))

import { practiceClient } from '../practiceClient.js'
import { practiceProjectId } from '../practiceOpen.js'
import { isPractice } from '../practice.js'
import { isClientProject } from '../clientDiscovery.js'
import { entries } from '../discovery.js'
import { register } from '../hypotheses.js'
import { demoFor } from '../copilot/guide.js'
import { manifest } from '../../manifest/index.js'

beforeEach(() => { store.items = []; store.saved = [] })

describe('the practice client project', () => {
  const p = practiceClient(new Date('2026-12-03T10:00:00Z'))
  it('is a client project marked as practice', () => {
    expect(isClientProject(p)).toBe(true)
    expect(isPractice(p)).toBe(true)
    expect(p.clientProfile.clientName).toBe('Northgate Gyms')
  })
  it('has something in every section, all written by you', () => {
    for (const s of ['canvas', 'operations', 'stakeholders', 'intents', 'valueProp', 'personas', 'journeys', 'heuristics', 'questions']) {
      expect(entries(p, s).length, s).toBeGreaterThan(0)
      expect(entries(p, s).every((e) => e.origin === 'you' && e.review === null), s).toBe(true)
    }
  })
  it('links the persona to a user intent and the journey to the persona', () => {
    const [persona] = entries(p, 'personas')
    expect(persona.intentIds).toHaveLength(1)
    expect(entries(p, 'journeys').filter((e) => e.kind === 'stage').every((st) => st.personaId === persona.id)).toBe(true)
    expect(entries(p, 'journeys').filter((e) => e.kind === 'cell').every((c) => c.stageId)).toBe(true)
  })
  it('keeps every hypothesis open: nothing is validated for you', () => {
    expect(register(p).length).toBe(3)
    expect(register(p).every((h) => !['validated', 'invalidated'].includes(h.status))).toBe(true)
  })
})

describe('demoFor', () => {
  it('finds the page of a control inside a project', () => {
    expect(demoFor(manifest, 'business.persona.empathy')).toEqual({ page: 'page.client.business', kind: 'client', phase: 'business' })
    expect(demoFor(manifest, 'decide.verdict')?.kind ?? 'idea').toBe('idea')
  })
  it('is null for a control outside projects', () => {
    expect(demoFor(manifest, 'shell.copilot')).toBeNull()
    expect(demoFor(manifest, 'no.such.control')).toBeNull()
  })
})

describe('practiceProjectId', () => {
  it('reuses your practice project of that kind', async () => {
    const idea = { id: 'p1', source: 'practice', projectMode: 'idea', updatedAt: '2026-12-01' }
    const client = { id: 'p2', source: 'practice', projectMode: 'client_discovery', updatedAt: '2026-12-01' }
    store.items = [idea, client, { id: 'real', projectMode: 'client_discovery' }]
    expect(await practiceProjectId('client')).toBe('p2')
    expect(await practiceProjectId('idea')).toBe('p1')
    expect(store.saved).toHaveLength(0)
  })
  it('makes one when you have none', async () => {
    const id = await practiceProjectId('client')
    expect(store.saved).toHaveLength(1)
    expect(store.saved[0].id).toBe(id)
    expect(isClientProject(store.saved[0])).toBe(true)
  })
})
