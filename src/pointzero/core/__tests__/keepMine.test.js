// Regenerating the solution concepts replaces only .0's: anything a person
// added or edited is kept (user, 2026-12-10). The model is mocked; fake data only.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { markMine, keptItems, mergeKept } from '../keepMine.js'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn() }))
vi.mock('../storage.js', () => ({ saveItem: vi.fn(async () => {}), loadItem: vi.fn(async () => null) }))
vi.mock('../api.js', () => ({ listAttachments: vi.fn(async () => ({ attachments: [] })) }))

const here = dirname(fileURLToPath(import.meta.url))
const raw3 = readFileSync(join(here, 'fixtures', 'stage-raw', 'stage3.txt'), 'utf8')
const { streamChat } = await import('../../lib/llm/ollama.js')
const { saveItem } = await import('../storage.js')
const { runSprint } = await import('../runner.js')

describe('marking and merging', () => {
  it('marks an added item yours and an edited .0 item as edited', () => {
    expect(markMine({ id: 'sc_u1' }).by).toBe('you')
    expect(markMine({ id: 'sc_1', title: 'x' }, { id: 'sc_1' }).by).toBe('ai-edited')
    expect(markMine({ id: 'sc_u1', by: 'you' }, { id: 'sc_u1', by: 'you' }).by).toBe('you')
  })

  it('keeps marked items, or every item when an edited stage has no marks', () => {
    const list = [{ id: 'sc_1' }, { id: 'sc_2', by: 'ai-edited' }, { id: 'sc_u1', by: 'you' }]
    expect(keptItems(list, true).map((x) => x.id)).toEqual(['sc_2', 'sc_u1'])
    expect(keptItems([{ id: 'sc_1' }, { id: 'sc_2' }], true)).toHaveLength(2)
    expect(keptItems([{ id: 'sc_1' }], false)).toEqual([])
  })

  it('puts yours first, drops fresh repeats of your titles and renumbers clashing ids', () => {
    const kept = [{ id: 'sc_1', title: 'Reminder Bot', by: 'ai-edited' }]
    const out = mergeKept('stage3', kept, [{ id: 'sc_1', title: 'Shift Board' }, { id: 'sc_2', title: 'reminder bot' }, { id: 'sc_3', title: 'Waitlist', by: 'you' }])
    expect(out.map((x) => x.title)).toEqual(['Reminder Bot', 'Shift Board', 'Waitlist'])
    expect(new Set(out.map((x) => x.id)).size).toBe(3)
    expect(out[2].by).toBeUndefined()
  })
})

describe('regenerating the concepts', () => {
  const pains = [{ id: 'pp_1', title: 'Fake pain', severity: 'critical', category: 'time' }]
  const mine = { id: 'sc_u1', title: 'My own concept', pitch: 'Written by a person.', by: 'you' }
  const edited = { id: 'sc_1', title: 'Edited concept', pitch: 'Changed by a person.', by: 'ai-edited' }
  const theirs = { id: 'sc_2', title: 'Old .0 concept', pitch: 'Drafted by .0.' }
  const item = {
    id: 'vf_keep', title: 'Fake clinic', problemStatement: 'Clinics lose visits to no-shows.', status: 'complete',
    stage1: { what: 'x' }, stage2: pains, stage3: [edited, theirs, mine],
    provenance: { stage3: { by: 'ai-edited' } },
  }

  beforeEach(() => {
    streamChat.mockReset(); saveItem.mockClear()
    streamChat.mockImplementation(async function* () { yield raw3 })
  })

  it('without keepMine, an edited stage is still refused', async () => {
    await expect(runSprint(item, null, undefined, { only: ['stage3'] })).rejects.toThrow(/kept it as it is/)
    expect(streamChat).not.toHaveBeenCalled()
  })

  it('with keepMine, replaces only .0 concepts and keeps the stage marked yours', async () => {
    await runSprint(item, null, undefined, { only: ['stage3'], keepMine: true })
    const final = saveItem.mock.calls.at(-1)[0]
    const titles = final.stage3.map((x) => x.title)
    expect(titles.slice(0, 2)).toEqual(['Edited concept', 'My own concept'])
    expect(final.stage3[0]).toEqual(edited)
    expect(final.stage3[1]).toEqual(mine)
    expect(titles).not.toContain('Old .0 concept')
    expect(final.stage3.length).toBeGreaterThan(2)
    expect(final.provenance.stage3.by).toBe('ai-edited')
    // Nothing else was rewritten.
    expect(final.stage2).toEqual(pains)
  })

  it('a stage edited before marks existed keeps every concept and only adds', async () => {
    const legacy = { ...item, stage3: [{ id: 'sc_1', title: 'Legacy one' }, { id: 'sc_2', title: 'Legacy two' }] }
    await runSprint(legacy, null, undefined, { only: ['stage3'], keepMine: true })
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.stage3.slice(0, 2).map((x) => x.title)).toEqual(['Legacy one', 'Legacy two'])
  })

  it('an all-.0 stage is replaced and marked as AI', async () => {
    const ai = { ...item, stage3: [theirs], provenance: { stage3: { by: 'ai' } } }
    await runSprint(ai, null, undefined, { only: ['stage3'], keepMine: true })
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.stage3.map((x) => x.title)).not.toContain('Old .0 concept')
    expect(final.provenance.stage3.by).not.toBe('ai-edited')
  })
})
