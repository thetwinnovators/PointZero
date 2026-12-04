// The review queue (unattended update §2.5, §2.6; test 6): states,
// dependencies and staleness, flagged details, sign-off, export labels, and
// assumptions shown as provisional choices.
import { describe, it, expect } from 'vitest'
import {
  newReviewItem, addReviewItems, queue, pendingCount, decide, downstreamOf, impactText, staleStages, resolveRerun,
  flagDetail, canSignOff, signOff, signedOff, unreviewedLabel, pendingFor, GROUPS,
} from '../review.js'
import { provisional, verdictText } from '../assumptions.js'
import { computeVerdict } from '../shared.js'
import { buildMarkdownSummary } from '../sprintDocs.js'
import { buildOnePagerMarkdown } from '../buildKit.js'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const base = () => ({
  id: 's', problemStatement: 'Lifters cannot see progress.', problemDiscovery: 'Answers', stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {},
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8 }])) },
})
const item = (x, ...ri) => addReviewItems(x, ri)
const content = (target, extra = {}) => newReviewItem({ id: `rv_${target}`, group: 'content', target, title: target, ...extra })

describe('what depends on what (RV-5)', () => {
  it('the statement and the answers feed every stage; a stage feeds the later ones', () => {
    expect(downstreamOf('problemStatement')).toEqual(['followUpQuestions', 'problemDiscovery', 'stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6'])
    expect(downstreamOf('stage3')).toEqual(['stage4', 'stage5', 'stage6'])
    expect(downstreamOf('stage6')).toEqual([])
    expect(impactText('stage3')).toBe('Stages 4, 5 and 6 read this, so the score and the verdict may change.')
    expect(impactText('stage5')).toBe('Stage 6 reads this.')
    expect(impactText('stage6')).toBe('Nothing else reads this.')
  })
})

describe('deciding on an item (RV-3, §2.6)', () => {
  it('approve, edit, replace, reject and skip move the state and keep the history', () => {
    let x = item(base(), content('stage2', { text: 'old' }))
    expect(queue(x).map((r) => r.state)).toEqual(['pending'])
    x = decide(x, 'rv_stage2', 'skip').item
    expect(x.reviewItems[0].state).toBe('skipped')
    expect(pendingCount(x)).toBe(1)                                         // still open
    x = decide(x, 'rv_stage2', 'edit', { text: 'new' }).item
    expect(x.reviewItems[0]).toMatchObject({ state: 'edited', text: 'new' })
    expect(x.reviewItems[0].history.map((h) => [h.from, h.to])).toEqual([['pending', 'skipped'], ['skipped', 'edited']])
    expect(x.reviewItems[0].history.at(-1)).toMatchObject({ before: 'old', after: 'new', by: 'you' })
    expect(queue(x).map((r) => [r.target, r.state])).toEqual([['stage3', 'stale'], ['stage4', 'stale'], ['stage5', 'stale'], ['stage6', 'stale']])   // the edit made them stale
  })

  it('changing something makes what depends on it stale, re-run recommended; approving does not', () => {
    let x = item(base(), content('stage2'), content('stage4'), content('stage5'))
    x = decide(x, 'rv_stage4', 'approve').item
    x = decide(x, 'rv_stage5', 'approve').item
    const r = decide(x, 'rv_stage2', 'reject')
    expect(r.stale).toEqual(['stage3', 'stage4', 'stage5', 'stage6'])
    const states = Object.fromEntries(r.item.reviewItems.map((i) => [i.target, i.state]))
    expect(states).toMatchObject({ stage2: 'rejected', stage4: 'stale', stage5: 'stale' })
    expect(r.item.reviewItems.filter((i) => i.kind === 'stale').map((i) => i.target)).toEqual(['stage3', 'stage6'])   // new items for stages that had none
    expect(staleStages(r.item).sort()).toEqual(['stage3', 'stage4', 'stage5', 'stage6'])
    const rerun = resolveRerun(r.item, ['stage3', 'stage4', 'stage5', 'stage6'])
    expect(staleStages(rerun)).toEqual([])
    expect(decide(x, 'rv_stage2', 'approve').stale).toEqual([])
  })

  it('the score and the verdict are still computed by code from the project, whatever the queue says', () => {
    const x = item(base(), content('stage5'))
    expect(computeVerdict(x)).toEqual(computeVerdict(base()))
    expect(verdictText('BUILD', x)).toMatch(/provisional/)
  })
})

describe('the queue includes the assumptions Agent .0 made', () => {
  it('as provisional choices, and the Provisional verdict counts both', () => {
    const x = item({ ...base(), copilotAssumptions: [{ id: 'as_goal', text: 'Goal: Decide whether to build (Agent .0 assumed this)', origin: 'assumed', affects: 'analysis', reviewedAt: null }] },
      newReviewItem({ id: 'rv_d', group: 'decision', title: 'Search the web?' }))
    const q = queue(x)
    expect(q.map((r) => [r.id, r.group, r.source])).toEqual([['rv_d', 'decision', 'item'], ['as_goal', 'provisional', 'assumption']])
    expect(q[1].title).toBe('Goal: Decide whether to build')
    expect(provisional(x)).toMatchObject({ count: 2 })
    expect(provisional(x).reason).toMatch(/1 assumption Agent .0 made has not been reviewed .*, and 1 item waits in the review queue/)
    expect(GROUPS.map((g) => g.id)).toEqual(['decision', 'provisional', 'content', 'error'])
  })
})

describe('marking a detail as incorrect (RV-4)', () => {
  it('goes into the queue with the quote, the correction and what depends on it', () => {
    const { item: x, reviewItem } = flagDetail(base(), { target: 'stage3', quote: 'Lifters pay 40 dollars a month', correction: 'They pay 25' })
    expect(reviewItem).toMatchObject({ group: 'error', kind: 'flag', target: 'stage3', quote: 'Lifters pay 40 dollars a month', correction: 'They pay 25', risk: 'high' })
    expect(reviewItem.why).toBe(impactText('stage3'))
    expect(pendingFor(x, 'stage3')).toHaveLength(1)
  })
})

describe('sign-off (RV-7) and export labels (RV-8)', () => {
  it('sign-off only once nothing is pending; a later item withdraws it', () => {
    let x = item(base(), content('stage1'))
    expect(canSignOff(x)).toBe(false)
    expect(signOff(x)).toBe(x)
    expect(unreviewedLabel(x)).toBe('Contains unreviewed content (1 item to review)')
    x = decide(x, 'rv_stage1', 'approve', { at: '2026-12-01T10:00:00.000Z' }).item
    expect(canSignOff(x)).toBe(true)
    x = signOff(x, '2026-12-02T09:00:00.000Z')
    expect(signedOff(x)).toBe('Reviewed on 2026-12-02 by you')
    expect(unreviewedLabel(x)).toBeNull()
    const later = item(x, content('stage2'))
    expect(signedOff(later)).toBeNull()
    expect(canSignOff(base())).toBe(false)                                   // nothing was ever queued
  })
})

describe('exports say when they contain unreviewed content (RV-8)', () => {
  it('the Markdown summary and the one-pager carry the label and a provisional verdict until everything is reviewed', () => {
    const pending = item(base(), content('stage5'))
    expect(buildMarkdownSummary(pending)).toContain('> **Contains unreviewed content (1 item to review).** Review it in PointZero before relying on this report.')
    expect(buildMarkdownSummary(pending)).toMatch(/\*\*Verdict:\*\* \w+ \(provisional: rests on assumptions not yet reviewed\)/)
    expect(buildOnePagerMarkdown(pending)).toContain('> **Contains unreviewed content (1 item to review).**')
    const done = decide(pending, 'rv_stage5', 'approve').item
    expect(buildMarkdownSummary(done)).not.toContain('unreviewed')
    expect(buildOnePagerMarkdown(done)).not.toContain('unreviewed')
  })
})
