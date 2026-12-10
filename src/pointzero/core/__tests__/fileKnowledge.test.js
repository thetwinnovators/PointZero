// .0 reads a project's files and keeps notes on them in the project's
// context (user, 2026-12-07). Fake files and a fake model only.

import { describe, it, expect, vi, beforeEach } from 'vitest'

const api = vi.hoisted(() => ({
  passages: [],
  retrieveAttachments: vi.fn(),
  saveAttachmentNotes: vi.fn(async (_id, aid, notes) => ({ attachment: { id: aid, notes } })),
  listAttachments: vi.fn(async () => ({ attachments: [] })),
}))
vi.mock('../api.js', () => api)

import { readFileIntoProject, rememberFiles, fileKnowledgeFacts, fileKnowledgeList, fileNotes } from '../fileKnowledge.js'
import { sprintFacts } from '../copilot/context.js'
import { buildStageMessages } from '../prompts.js'

const FILE = { id: 'at_0000aaaa', name: 'Workshop notes.docx', permission: 'read', readable: true }
const replies = (...texts) => { let i = 0; return vi.fn(async function* () { yield texts[Math.min(i++, texts.length - 1)] }) }

beforeEach(() => {
  rememberFiles('p1', [])
  api.retrieveAttachments.mockImplementation(async (_id, _q, { start = 0, k = 8 }) => ({ passages: api.passages.filter((p) => p.n >= start).slice(0, k) }))
  api.saveAttachmentNotes.mockClear()
})

describe(".0's notes on a file", () => {
  it('reads the whole file in parts, then merges the notes and keeps them for the project', async () => {
    api.passages = Array.from({ length: 10 }, (_, n) => ({ attachmentId: FILE.id, name: FILE.name, n, text: `Passage ${n}: members drop off in week ${n + 1}.` }))
    const chat = replies('- Part one notes', '- Part two notes', 'A workshop write-up.\n- Churn peaks in week 6.')
    const progress = []
    const saved = await readFileIntoProject('p1', FILE, { chat, onProgress: (p) => progress.push(p) })
    expect(api.retrieveAttachments.mock.calls.map((c) => c[2])).toEqual([{ k: 8, only: [FILE.id], start: 0 }, { k: 8, only: [FILE.id], start: 8 }])
    expect(chat).toHaveBeenCalledTimes(3)                                                  // 10 passages: 2 parts, then the merge
    expect(chat.mock.calls[0][0][1].content).toMatch(/<data>[\s\S]*Passage 0[\s\S]*Passage 5[\s\S]*<\/data>/)
    expect(chat.mock.calls[1][0][1].content).toMatch(/Passage 9/)
    expect(chat.mock.calls[2][0][1].content).toMatch(/Part 1:\n- Part one notes[\s\S]*Part 2:\n- Part two notes/)
    expect(progress.at(-1)).toEqual({ done: 2, total: 2 })
    expect(api.saveAttachmentNotes).toHaveBeenCalledWith('p1', FILE.id, 'A workshop write-up.\n- Churn peaks in week 6.')
    expect(saved.notes).toMatch(/Churn peaks/)
    expect(fileNotes('p1')).toEqual([{ id: FILE.id, name: FILE.name, notes: 'A workshop write-up.\n- Churn peaks in week 6.' }])
  })

  it('a file with no text is not read', async () => {
    api.passages = []
    await expect(readFileIntoProject('p1', FILE, { chat: replies('x') })).rejects.toThrow(/could not read any text/)
    expect(api.saveAttachmentNotes).not.toHaveBeenCalled()
  })

  it("keeps only notes on files .0 may read, and puts them in every answer's facts", () => {
    rememberFiles('p1', [
      { ...FILE, notes: '- Churn peaks in week 6.' },
      { id: 'at_0000bbbb', name: 'Prices.pdf', permission: 'stored_only', readable: true, notes: '- secret' },
      { id: 'at_0000cccc', name: 'Empty.txt', permission: 'read', readable: true, notes: null },
    ])
    expect(fileKnowledgeList('p1')).toEqual([{ file: FILE.name, notes: '- Churn peaks in week 6.' }])
    expect(fileKnowledgeFacts('p1')).toMatch(/WHAT THE PROJECT'S FILES SAY[\s\S]*File "Workshop notes.docx":\n- Churn peaks in week 6\./)
    expect(fileKnowledgeFacts('p1')).not.toContain('secret')
    expect(sprintFacts({ id: 'p1', title: 'Gym churn', problemStatement: 'Members leave early.' })).toContain('Churn peaks in week 6.')
    expect(fileKnowledgeFacts('other')).toBe('')
  })

  // Eleven files once made a 1,500-character block nearly 5,000 long (a floor of
  // 400 a file), so stage 5 filled the 4,096-token window and lost its instructions.
  it('keeps the notes within the room asked for, however many files there are', () => {
    rememberFiles('p1', Array.from({ length: 11 }, (_, i) => ({ ...FILE, id: `at_0000${i}`, name: `Made-up file ${i}.docx`, notes: `- Fact ${i}. ${'Detail. '.repeat(80)}` })))
    const block = fileKnowledgeFacts('p1', { chars: 1500 })
    expect(block.length).toBeLessThanOrEqual(1500 + 400)   // the heading and the file names on top
    for (let i = 0; i < 11; i++) expect(block).toContain(`Fact ${i}.`)
    rememberFiles('p1', [])
  })

  // With many files a file's first line is often a heading or a date; the
  // figures that move a decision must still get through the shared room.
  it('lets each file\'s figures through before its other lines when room is short', () => {
    rememberFiles('p1', Array.from({ length: 11 }, (_, i) => ({ ...FILE, id: `at_0001${i}`, name: `Made-up ${i}.pdf`,
      notes: `- Trial period: September 15 to October 24, 2026.\n- Attendees listed by role.\n- Made-up result ${i}: on-time rose from 80% to 8${i % 10}%.\n- Other remarks.` })))
    const block = fileKnowledgeFacts('p1', { chars: 1500 })
    expect(block.length).toBeLessThanOrEqual(1500)
    for (let i = 0; i < 11; i++) expect(block).toContain(`Made-up result ${i}: on-time rose from 80% to 8${i % 10}%.`)
    rememberFiles('p1', [])
  })

  // Two results with the same shape: the one about the measure the problem
  // names goes first, and a decision fact (payback, a trial, an approval)
  // beats a plain figure, so the strongest evidence reaches a short prompt.
  it('puts results on the problem\'s own measure and decision facts first', () => {
    rememberFiles('p1', [{ ...FILE, id: 'at_00020', name: 'Made-up trial.docx',
      notes: '- Reasons recorded rose from 50% to 90%.\n- Calls fell from 30 to 20 a week.\n- On-time-in-full for orders rose from 80% to 86%.' },
    { ...FILE, id: 'at_00021', name: 'Made-up case.pdf',
      notes: '- Freight cost $2 million.\n- Scrap cost $1 million.\n- Payback: option A in 8 months.' }])
    const focus = 'Made-up Co ships late. On-time-in-full delivery was 80% against a 95% target.'
    const block = fileKnowledgeFacts('p1', { chars: 400, focus })
    expect(block).toContain('On-time-in-full for orders rose from 80% to 86%.')
    expect(block).toContain('Payback: option A in 8 months.')
    expect(block.indexOf('On-time-in-full')).toBeLessThan(block.indexOf('Reasons recorded') === -1 ? Infinity : block.indexOf('Reasons recorded'))
    expect(fileKnowledgeFacts('p1', { chars: 400 })).toContain('Reasons recorded')   // without a focus, order as before
    rememberFiles('p1', [])
  })

  it('every analysis stage reads the notes, shorter in the later stages', () => {
    rememberFiles('p1', [{ ...FILE, notes: `- Churn peaks in week 6.\n${'- More detail. '.repeat(200)}` }])
    const item = { id: 'p1', title: 'Gym churn', problemStatement: 'Members leave early.' }
    const prior = { stage1: {}, stage2: [], stage3: [], stage4: [], stage5: { pillars: {} } }
    const user = (n) => buildStageMessages(n, item, prior).find((m) => m.role === 'user').content
    for (const n of [1, 2, 3, 4, 5, 6]) expect(user(n)).toMatch(/=== the project's files ===[\s\S]*Churn peaks in week 6\.[\s\S]*=== end the project's files ===/)
    expect(user(4).length).toBeLessThan(user(3).length + 200)                            // 1,500 characters of notes, not 2,500
    expect(user(1)).not.toContain('secret')
    rememberFiles('p1', [])
    expect(user(1)).not.toContain("the project's files")
  })
})
