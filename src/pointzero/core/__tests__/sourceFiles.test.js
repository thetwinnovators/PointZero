// Every item names the file it was drafted from, and a file lists what came
// from it (user, 2026-12-10). Fake files and fake projects only.

import { describe, it, expect, vi } from 'vitest'

vi.mock('../api.js', () => ({ listAttachments: vi.fn(async () => ({ attachments: [] })), retrieveAttachments: vi.fn(), saveAttachmentNotes: vi.fn() }))

import { rememberFiles, fileKnowledgeFacts } from '../fileKnowledge.js'
import { noteRefs, pickFiles, withSourceFiles, connectedTo, connectedCount, filesOf } from '../sourceFiles.js'
import { buildStageMessages } from '../prompts.js'
import { parseDrafts } from '../hypotheses.js'

const A = { id: 'at_fake_a', name: 'fake-prd.docx', permission: 'read', readable: true, notes: 'Clinics lose 12% of visits to no-shows.' }
const B = { id: 'at_fake_b', name: 'fake-survey.csv', permission: 'read', readable: true, notes: 'Most patients book by phone.' }
const refs = [{ id: A.id, name: A.name, n: null }, { id: B.id, name: B.name, n: null }]

describe('file numbers in prompts', () => {
  it('numbers the notes only when asked, from the start given', () => {
    rememberFiles('p_num', [A, B])
    expect(fileKnowledgeFacts('p_num')).not.toMatch(/\[F1\]/)
    const facts = fileKnowledgeFacts('p_num', { numbered: true, start: 3 })
    expect(facts).toMatch(/\[F3\] File "fake-prd\.docx":/)
    expect(facts).toMatch(/\[F4\] File "fake-survey\.csv":/)
    expect(noteRefs('p_num').map((r) => r.name)).toEqual(['fake-prd.docx', 'fake-survey.csv'])
  })

  it('asks stages 1 to 3 for the file numbers they draw on', () => {
    rememberFiles('p_stage', [A])
    const item = { id: 'p_stage', title: 'Fake clinic', problemStatement: 'Clinics lose visits to no-shows.' }
    for (const n of [1, 2, 3]) {
      const [system, user] = buildStageMessages(n, item, { stage1: {}, stage2: [] })
      expect(system.content).toMatch(/"files": \["F1"\]/)
      expect(user.content).toMatch(/\[F1\] File "fake-prd\.docx":/)
    }
  })
})

describe('pickFiles', () => {
  it('reads F2, 2 and "2" as the second file, drops numbers not sent and repeats', () => {
    expect(pickFiles(['F2', 2, '2', '[F1]', 'F9', 0, 'x'], refs)).toEqual([
      { id: B.id, name: B.name, n: null }, { id: A.id, name: A.name, n: null },
    ])
    expect(pickFiles(undefined, refs)).toEqual([])
    expect(pickFiles(['F1'], [])).toEqual([])
  })

  it('takes a passage record (attachmentId) as well as a file record', () => {
    expect(pickFiles([1], [{ attachmentId: 'at_p', name: 'fake-notes.md', n: 4 }])).toEqual([{ id: 'at_p', name: 'fake-notes.md', n: 4 }])
  })
})

describe('withSourceFiles', () => {
  it('records files on the framing, each pain point and each concept, and drops empty ones', () => {
    expect(withSourceFiles('stage1', { what: 'x', files: ['F1'] }, refs).files).toEqual([refs[0]])
    expect(withSourceFiles('stage1', { what: 'x', files: ['F7'] }, refs)).toEqual({ what: 'x' })
    const pains = withSourceFiles('stage2', [{ id: 'pp_1', files: ['F2'] }, { id: 'pp_2', files: [] }, { id: 'pp_3' }], refs)
    expect(pains[0].files).toEqual([refs[1]])
    expect('files' in pains[1]).toBe(false)
    expect('files' in pains[2]).toBe(false)
    expect(withSourceFiles('stage3', [{ id: 'sc_1', files: [1, 2] }], refs)[0].files).toHaveLength(2)
  })

  it('leaves other stages and missing output alone', () => {
    const s4 = { files: ['F1'] }
    expect(withSourceFiles('stage4', s4, refs)).toBe(s4)
    expect(withSourceFiles('stage2', null, refs)).toBe(null)
  })

  it('with no files sent, records nothing', () => {
    expect(withSourceFiles('stage2', [{ id: 'pp_1', files: ['F1'] }], [])[0].files).toBeUndefined()
  })
})

describe('client hypotheses name note files', () => {
  it('keeps "F3" when the notes were numbered after two passages', () => {
    const files = [{ attachmentId: 'at_p1', name: 'fake-a.docx', n: 1 }, { attachmentId: 'at_p2', name: 'fake-b.docx', n: 2 }, ...noteRefs('p_num')]
    const raw = JSON.stringify({ hypotheses: [{ statement: 'We believe that clinics lose visits because reminders are late.', type: 'user', files: ['F3'] }] })
    const { drafts } = parseDrafts(raw, { files, existing: [] })
    expect(drafts[0].files).toEqual([{ id: A.id, name: A.name, n: null }])
  })
})

describe('connectedTo', () => {
  const item = {
    id: 'p_cx',
    stage1: { what: 'Clinics lose visits', files: [refs[0]] },
    stage2: [{ id: 'pp_1', title: 'No-shows cost money', files: [refs[0]] }, { id: 'pp_2', title: 'Phone queues', files: [refs[1]] }],
    stage3: [{ id: 'sc_1', title: 'Reminder bot', files: [refs[0]] }],
    stakeholders: [
      { id: 'st_1', who: 'Front desk team', basis: { files: [{ id: A.id, name: A.name, n: 2 }] }, review: 'pending' },
      { id: 'st_2', who: 'Owners', basis: { files: [{ id: A.id, name: A.name, n: 1 }] }, review: 'rejected' },
    ],
    hypotheses: [{ id: 'h_1', statement: 'We believe that no-shows fall with reminders.', basis: { files: [refs[0]] } }],
    stage5: { pillars: { Desirability: { evidence: [{ id: 'ev_1', claim: '12% of visits lost', sourceFile: 'FAKE-PRD.docx' }, { id: 'ev_2', claim: 'Gone', sourceFile: 'fake-prd.docx', rejectedAt: '2026-12-01' }] } } },
  }

  it('groups what came from the file in stage order, and skips rejected drafts', () => {
    const groups = connectedTo(item, { id: A.id, name: A.name })
    expect(groups.map((g) => g.key)).toEqual(['stage1', 'stakeholders', 'stage2', 'stage3', 'hypotheses', 'evidence'])
    expect(groups.find((g) => g.key === 'stage2').items.map((x) => x.id)).toEqual(['pp_1'])
    expect(groups.find((g) => g.key === 'stakeholders').items).toEqual([expect.objectContaining({ id: 'st_1', pending: true, anchor: 'discovery.entry', phase: 'business', part: 'stakeholders' })])
    expect(groups.find((g) => g.key === 'evidence').items).toEqual([expect.objectContaining({ id: 'ev_1', anchor: 'decide.evidence.row' })])
    expect(connectedCount(item, { id: A.id, name: A.name })).toBe(6)
  })

  it('lists nothing for a file nothing came from', () => {
    expect(connectedTo(item, { id: 'at_none', name: 'fake-other.pdf' })).toEqual([])
    expect(connectedTo(null, { id: A.id })).toEqual([])
  })

  it('reads files from an item or its basis', () => {
    expect(filesOf({ files: [refs[0]] })).toEqual([refs[0]])
    expect(filesOf({ basis: { files: [refs[1]] } })).toEqual([refs[1]])
    expect(filesOf({})).toEqual([])
  })
})
