import { describe, it, expect } from 'vitest'
import { projectAudit, filterAudit, byDay } from '../projectAudit.js'

const item = {
  id: 's1', title: 'Gym app', createdAt: '2026-12-01T09:00:00.000Z',
  provenance: {
    stage1: { by: 'ai', model: 'llama3', at: '2026-12-01T09:05:00.000Z' },
    prdNotes: { by: 'ai-edited', at: '2026-12-02T10:00:00.000Z', editedAt: '2026-12-02T11:00:00.000Z' },
    title: { by: 'you', at: '2026-12-01T09:00:30.000Z' },
    problemStatement: { by: 'you' },
  },
  verdictHistory: [{ at: '2026-12-02T12:00:00.000Z', from: 'PARK', to: 'VALIDATE', note: 'Park → Validate: 2 of 5 pillars now have qualifying evidence.' }],
  disposition: { value: 'validated', reason: 'Worth a pilot', decidedAt: '2026-12-03T08:00:00.000Z' },
  stage5: { pillars: { Desirability: { evidence: [
    { id: 'e1', claim: 'Members churn early', domain: 'a.com', source: 'web', confirmedAt: '2026-12-02T11:30:00.000Z' },
    { id: 'e2', claim: 'Bad claim', domain: 'b.com', source: 'llm', rejectedAt: '2026-12-02T11:40:00.000Z' },
  ] } } },
  researchRuns: [{ id: 'r1', startedAt: '2026-12-02T11:10:00.000Z', finishedAt: '2026-12-02T11:12:00.000Z', status: 'complete', pillars: [{ pillar: 'Desirability', claims: 2 }] }],
  hypotheses: [{ statement: 'Lapsed members return with a nudge', history: [
    { at: '2026-12-01T10:00:00.000Z', by: 'PointZero', change: 'drafted' },
    { at: '2026-12-03T09:00:00.000Z', by: 'you', change: 'status', from: 'assumed', to: 'validated', note: '5 of 6 said yes' },
  ] }],
  reviewSignoff: { by: 'you', at: '2026-12-03T09:30:00.000Z' },
}
const log = [
  { id: 7, at: '2026-12-02T10:30:00.000Z', action: 'updateField', outcome: 'proposed', detail: null },
  { id: 8, at: '2026-12-02T10:31:00.000Z', action: 'updateField', outcome: 'applied', detail: null },
  { id: 10, at: '2026-12-02T10:32:00.000Z', action: 'doit.run-analysis', outcome: 'done', detail: null },
  { id: 11, at: '2026-12-02T10:33:00.000Z', action: 'help.drift', outcome: 'missing-anchor', detail: null },
  { id: 12, at: '2026-12-02T10:34:00.000Z', action: 'doit.createSprint', outcome: 'approved', detail: null },
  { id: 9, at: '2026-12-03T10:00:00.000Z', action: 'comment', outcome: 'commented', detail: 'Owners agreed in the call.', args: { where: 'decide' } },
]

describe('Project audit', () => {
  const events = projectAudit(item, log)
  it('lists what each actor did, newest first, leaving out events with no time', () => {
    expect(events[0]).toMatchObject({ kind: 'comment', actor: 'you', body: 'Owners agreed in the call.' })
    expect(events.map((e) => e.at)).toEqual([...events.map((e) => e.at)].sort().reverse())
    expect(events.find((e) => e.title === 'Wrote Problem statement')).toBeUndefined()
    expect(events.find((e) => e.title === 'Project created')).toMatchObject({ actor: 'you' })
  })
  it('says who wrote and edited content', () => {
    expect(events.find((e) => e.title.startsWith('Wrote') && e.actor === 'agent' && e.body === 'Model: llama3')).toBeTruthy()
    expect(events.find((e) => e.title === 'Edited Product requirements document')).toMatchObject({ actor: 'you', at: '2026-12-02T11:00:00.000Z' })
  })
  it('marks decisions and validations, with who made them', () => {
    const dv = filterAudit(events, 'decisions').map((e) => [e.actor, e.title])
    expect(dv).toEqual(expect.arrayContaining([
      ['system', 'Verdict changed'], ['you', 'Decided: Go ahead'], ['you', 'Confirmed a source'], ['you', 'Rejected a source'],
      ['you', 'Hypothesis marked Validated'], ['you', 'Signed off the review'], ['you', 'You applied: update field'],
    ]))
    expect(dv.some(([, t]) => t === 'Hypothesis drafted')).toBe(false)
  })
  it('separates Agent .0, you, PointZero and comments', () => {
    expect(filterAudit(events, 'agent').map((e) => e.title)).toEqual(expect.arrayContaining(['Searched the web', 'Agent .0 proposed: update field', 'Hypothesis drafted']))
    expect(filterAudit(events, 'system').map((e) => e.title)).toEqual(['Verdict changed'])
    expect(filterAudit(events, 'comments')).toHaveLength(1)
    expect(filterAudit(events, 'you').some((e) => e.kind === 'comment')).toBe(false)
  })
  it('names Agent .0 log entries in plain words and leaves out internal bookkeeping', () => {
    const titles = events.map((e) => e.title)
    expect(titles).toEqual(expect.arrayContaining(['Agent .0 finished: Do it for me, run analysis', 'You approved: Do it for me, create project']))
    expect(titles.some((t) => /drift|could not find/.test(t))).toBe(false)
  })
  it('groups by day', () => {
    const days = byDay(events)
    expect(days.reduce((n, d) => n + d.events.length, 0)).toBe(events.length)
    expect(days[0].day >= days.at(-1).day).toBe(true)
  })
  it('is empty without a project', () => {
    expect(projectAudit(null)).toEqual([])
  })
})
