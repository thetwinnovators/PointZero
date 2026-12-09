// One Start, Curated Path update, phase P4: output status, stale outputs,
// changing the path mid-project, and the path of an older project
// (CP-13, CP-14; §7 tests 7 and 12).
import { describe, it, expect } from 'vitest'
import { buildPath, pathPlanOf } from '../pathBuilder.js'
import {
  contentOf, fingerprintOf, recordOutputs, withOutputStatus, keepAsIs, staleBecause,
  statusOf, outputRows, outputCounts, planOf, derivedSelection, selectionOf, changePath, homeOf,
} from '../outputState.js'

const AT = '2026-12-02T10:00:00.000Z'
const stage = (n, extra = {}) => ({ n, text: `stage ${n} output`, ...extra })
const planFor = (selection) => pathPlanOf(buildPath(selection), { at: AT })

/** An idea project whose path has run: framing, pains, concepts. */
function ran() {
  const it = {
    id: 'p4', title: 'Refills', projectMode: 'idea', projectType: 'idea', status: 'complete',
    pathPlan: planFor(['concepts']), desiredOutputs: ['concepts'],
    stage1: stage(1), stage2: stage(2), stage3: stage(3), followUpQuestions: 'Q1?',
  }
  return withOutputStatus(it, { at: AT })
}

describe('output status (CP-13)', () => {
  it('records what each output was made from, and only for outputs with content', () => {
    const it = ran()
    expect(Object.keys(it.outputStatus).sort()).toEqual(['concepts', 'framing', 'interviewGuide', 'painMap'])
    expect(it.outputStatus.concepts.inputs).toEqual({ framing: fingerprintOf(it, 'framing'), painMap: fingerprintOf(it, 'painMap') })
    expect(withOutputStatus(it)).toBe(it)                 // nothing changed, the same object
  })

  it('lists the path in order with a status for each', () => {
    const rows = outputRows(ran())
    expect(rows.map((r) => [r.key, r.status])).toEqual([['framing', 'done'], ['painMap', 'done'], ['concepts', 'done']])
    expect(outputCounts(ran())).toEqual({ total: 3, done: 3, stale: 0, notStarted: 0, review: 0 })
  })

  it('not started, in progress and needs review', () => {
    const it = ran()
    expect(statusOf({ ...it, stage3: null }, 'concepts').status).toBe('not-started')
    expect(statusOf({ ...it, status: 'running', stage3: null, runLogs: ['Stage 2: Pain point map complete'] }, 'concepts').status).toBe('in-progress')
    expect(statusOf(it, 'competitive', { generating: 'competitiveResearch' }).status).toBe('in-progress')
    const client = withOutputStatus({ projectMode: 'client_discovery', personas: [{ id: 'a', kind: 'personas', text: 'Shift worker', review: 'pending' }] })
    expect(statusOf(client, 'personas')).toMatchObject({ status: 'needs-review', note: '1 draft waits for your review.' })
  })

  it('an output PointZero has not built yet says so', () => {
    expect(statusOf(ran(), 'jobs')).toMatchObject({ status: 'not-started', note: expect.stringMatching(/Not built yet/) })
  })

  it('bookkeeping on an entry (accepting a draft) is not a change to its content', () => {
    const a = { personas: [{ id: 'a', kind: 'personas', text: 'Shift worker', review: 'pending', updatedAt: '1' }] }
    const b = { personas: [{ id: 'a', kind: 'personas', text: 'Shift worker', review: null, updatedAt: '2', history: [{ change: 'accepted' }] }] }
    expect(fingerprintOf(a, 'personas')).toBe(fingerprintOf(b, 'personas'))
  })
})

describe('stale outputs (CP-14; §7 test 7, second half)', () => {
  it('changing an input marks what was made from it stale, and what was made from that', () => {
    const it = withOutputStatus({ ...ran(), stage1: stage(1, { text: 'a different framing' }) }, { at: AT })
    expect(staleBecause(it, 'painMap')).toEqual({ key: 'painMap', by: 'framing', upstream: false })
    expect(statusOf(it, 'painMap')).toMatchObject({ status: 'stale', note: 'Problem statement and framing changed after this was made. Regenerate?' })
    expect(statusOf(it, 'concepts').status).toBe('stale')     // reads framing directly too
    expect(statusOf(it, 'framing').status).toBe('done')
    expect(outputCounts(it).stale).toBe(2)
  })

  it('a stale input makes its dependents stale too, and says so', () => {
    const it = withOutputStatus({ ...ran(), pathPlan: planFor(['feasibility']), stage4: stage(4) }, { at: AT })
    const changed = withOutputStatus({ ...it, stage2: stage(2, { text: 'new pains' }) }, { at: AT })
    expect(statusOf(changed, 'concepts').status).toBe('stale')
    expect(statusOf(changed, 'feasibility')).toMatchObject({ status: 'stale', note: 'Solution concepts is out of date, and this was made from it. Regenerate?' })
  })

  it('regenerating the output clears it; Keep as it is clears it without regenerating', () => {
    const changed = withOutputStatus({ ...ran(), stage1: stage(1, { text: 'new' }) }, { at: AT })
    const regenerated = withOutputStatus({ ...changed, stage2: stage(2, { text: 'remade' }) }, { at: AT })
    expect(statusOf(regenerated, 'painMap').status).toBe('done')
    const kept = withOutputStatus(keepAsIs(changed, 'painMap', { at: AT }))
    expect(statusOf(kept, 'painMap').status).toBe('done')
    expect(kept.stage2).toEqual(changed.stage2)
  })

  it('an item saved without its records (an older copy) does not lose a stale mark it still has', () => {
    const changed = withOutputStatus({ ...ran(), stage1: stage(1, { text: 'new' }) }, { at: AT })
    expect(recordOutputs(changed).painMap).toEqual(changed.outputStatus.painMap)
  })
})

describe('changing the path mid-project (CP-14; §7 test 7, first half)', () => {
  it('adding an output adds only its new steps and keeps completed work', () => {
    const before = ran()
    const r = changePath(before, ['concepts', 'scorecard'], { at: AT })
    expect(r.added).toEqual(['feasibility', 'scorecard'])
    expect(r.newSteps).toEqual(['feasibility', 'scorecard'])
    expect(r.removed).toEqual([])
    for (const k of ['stage1', 'stage2', 'stage3', 'followUpQuestions']) expect(r.item[k]).toEqual(before[k])
    expect(r.item.outputStatus).toEqual(before.outputStatus)
    const rows = outputRows(r.item)
    expect(rows.map((x) => [x.key, x.status])).toEqual([['framing', 'done'], ['painMap', 'done'], ['concepts', 'done'], ['feasibility', 'not-started'], ['scorecard', 'not-started']])
    expect(r.item.pathPlan.version).toBe(2)
    expect(r.item.pathPlan.history.at(-1)).toMatchObject({ version: 2, by: 'you', change: 'added Feasibility matrix, Idea scorecard and verdict' })
    expect(r.item.pathPlan.stages).toEqual(['stage1', 'stage2', 'stage3', 'stage4', 'stage5'])
  })

  it('removing an output keeps its content; adding it back finds it done', () => {
    const removed = changePath(ran(), ['painMap'], { at: AT })
    expect(removed.removed).toEqual(['concepts'])
    expect(removed.item.stage3).toEqual(ran().stage3)
    const back = changePath(removed.item, ['concepts'], { at: AT })
    expect(back.kept).toEqual(['concepts'])
    expect(back.newSteps).toEqual([])
    expect(statusOf(back.item, 'concepts').status).toBe('done')
  })
})

describe('older projects (§7 test 12)', () => {
  it('an idea project from before paths opens with a derived path and type, and no data lost', () => {
    const old = { id: 'o1', title: 'Old idea', projectMode: 'idea', status: 'complete', createdAt: AT,
      stage1: stage(1), stage2: stage(2), stage3: stage(3), stage4: stage(4), stage5: { pillars: { a: { score: 6 } } }, stage6: stage(6), prdNotes: 'A PRD' }
    const copy = structuredClone(old)
    const plan = planOf(old)
    expect(plan.derived).toBe(true)
    expect(plan.steps.map((s) => s.key)).toEqual(expect.arrayContaining(['framing', 'painMap', 'concepts', 'feasibility', 'scorecard', 'evidence', 'summary', 'prd']))
    expect(plan.stages).toEqual(['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6'])
    expect(outputRows(old).find((r) => r.key === 'prd').status).toBe('done')
    expect(old).toEqual(copy)                                // reading it changes nothing
  })

  it('a client project from before paths gets the client-meeting preset plus what it holds', () => {
    const old = { id: 'o2', title: 'Old client', projectMode: 'client_discovery', personas: [{ id: 'p', kind: 'personas', text: 'Store manager' }] }
    expect(derivedSelection(old)).toEqual(['tracker', 'businessModel', 'stakeholders', 'register', 'interviewGuide', 'dataRequest', 'personas', 'empathyMap'])   // the empathy map is drawn from the personas
    expect(planOf(old).steps.find((s) => s.key === 'personas')).toBeTruthy()
    expect(selectionOf(old)).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'personas' })]))
  })

  it('the first change to a derived path saves it as version 1', () => {
    const old = { id: 'o3', title: 'Old', projectMode: 'idea', stage1: stage(1) }
    const r = changePath(old, ['framing', 'competitive'], { at: AT })
    expect(r.item.pathPlan.version).toBe(1)
    expect(r.item.stage1).toEqual(old.stage1)
  })
})

describe('where an output is shown', () => {
  it('in an idea project, stages, the scorecard and documents have a phase; most client sections do not yet; personas and the interview are in Research', () => {
    const idea = { projectMode: 'idea' }
    expect(homeOf(idea, 'painMap')).toBe('define')
    expect(homeOf(idea, 'concepts')).toBe('ideate')
    expect(homeOf(idea, 'competitive')).toBe('research')
    expect(homeOf(idea, 'scorecard')).toBe('decide')
    expect(homeOf(idea, 'prd')).toBe('build')
    expect(homeOf(idea, 'stakeholders')).toBeNull()
    expect(homeOf(idea, 'personas')).toBe('research')
    expect(homeOf(idea, 'interviewGuide')).toBe('research')
  })

  it('in a client project, sections have their phase, the framing is in Define and the analysis in its own phases', () => {
    const client = { projectMode: 'client_discovery' }
    expect(homeOf(client, 'tracker')).toBe('frame')
    expect(homeOf(client, 'journey')).toBe('define')
    expect(homeOf(client, 'intents')).toBe('research')
    expect(homeOf(client, 'researchPlan')).toBe('validate')
    expect(homeOf(client, 'register')).toBe('validate')
    expect(homeOf(client, 'framing')).toBe('define')
    expect(homeOf(client, 'painMap')).toBe('define')
  })

  it('the content an output is made of', () => {
    expect(contentOf({ stage5: { pillars: { a: { score: 1, evidence: [{ id: 'e' }] } } } }, 'scorecard').pillars.a.evidence).toBeUndefined()
    expect(contentOf({ stage5: { pillars: { a: { score: 1, evidence: [{ id: 'e' }] } } } }, 'evidence')).toEqual([{ pillar: 'a', id: 'e' }])
  })
})
