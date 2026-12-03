// Pillar and evidence coverage (FR-8, FR-12), and that the verdict and the
// list read the same numbers.
import { describe, it, expect } from 'vitest'
import { PILLAR_NAMES, pillarCoverage, evidenceCoverage, scoredPillars, coverageSummary } from '../coverage.js'
import { PILLAR_WEIGHTS, computeVerdict } from '../shared.js'
import { validateNewSprint, proposeTitle, STATEMENT_MIN, SHORT_HINT, isDetailed } from '../newSprint.js'
import { ideaRow, filterRows, sortRows, IN_PROGRESS } from '../ideaRows.js'

const NOW = new Date('2026-12-01T12:00:00Z')
const user = { source: 'user_discovery', claim: 'interviews' }
const llm = { source: 'llm', claim: 'model says so' }
const five = (score, evidence = null) => Object.fromEntries(PILLAR_NAMES.map((n) => [n, { score, ...(evidence ? { evidence } : {}) }]))

describe('coverage', () => {
  it('names the same five pillars as the weights', () => {
    expect(PILLAR_NAMES).toEqual(Object.keys(PILLAR_WEIGHTS))
  })

  it('pillar coverage counts the five defined pillars and lists the rest as unmapped', () => {
    expect(pillarCoverage(five(7))).toEqual({ scored: 5, total: 5, unmapped: [] })
    const odd = { Desirability: { score: 7 }, Feasibility: { score: 6 }, Virality: { score: 9 }, Viability: { score: 'n/a' } }
    expect(pillarCoverage(odd)).toEqual({ scored: 2, total: 5, unmapped: ['Virality'] })
    expect(pillarCoverage(undefined)).toEqual({ scored: 0, total: 5, unmapped: [] })
  })

  it('evidence coverage counts pillars with qualifying non-LLM evidence only', () => {
    const p = five(8)
    p.Desirability.evidence = [user]
    p.Feasibility.evidence = [llm]
    p.Viability.evidence = [user, llm]
    const ev = evidenceCoverage(scoredPillars(p), NOW)
    expect(ev).toMatchObject({ backed: 2, total: 5, none: false })
    expect(ev.fraction).toBeCloseTo(0.4)
    expect(evidenceCoverage(scoredPillars(five(8)), NOW)).toMatchObject({ backed: 0, none: true, fraction: 0 })
  })

  it('the verdict uses the same evidence coverage: 3 of 5 backed reaches BUILD, 2 of 5 does not', () => {
    const p = five(8)
    for (const n of PILLAR_NAMES.slice(0, 3)) p[n].evidence = [user]
    expect(coverageSummary({ stage5: { pillars: p } }, { now: NOW }).evidence.fraction).toBeCloseTo(0.6)
    expect(computeVerdict({ stage5: { pillars: p } }, { now: NOW }).verdict).toBe('BUILD')
    p.Viability.evidence = [llm]
    expect(computeVerdict({ stage5: { pillars: p } }, { now: NOW }).verdict).toBe('VALIDATE')
  })

  it('a pillar with no score (null or blank) is missing, not scored 0 (found in Phase 4b)', async () => {
    const { computeCompositeScore } = await import('../shared.js')
    const p = five(8)
    p.Responsibility.score = null
    p.Defensibility.score = '  '
    expect(computeCompositeScore(p)).toBe(80)                       // was 59 with null and blank read as 0
    expect(pillarCoverage(p)).toMatchObject({ scored: 3 })
    expect(computeVerdict({ stage5: { pillars: p } }, { now: NOW }).verdict).not.toBe('DROP')
    p.Viability.score = '7'
    expect(computeCompositeScore(p)).toBe(77)                       // numeric strings still count
  })

  it('coverageSummary is null without scored pillars', () => {
    expect(coverageSummary({})).toBeNull()
  })
})

describe('new project rules (FR-3)', () => {
  const long = 'Independent gym owners lose members in the first 90 days.'
  // Only an empty statement blocks; a short one gets a hint (usability test, 2026-12-03).
  it('needs a statement and a title, gives the reason, and lets a short statement through with a hint', () => {
    expect(validateNewSprint({ title: '', statement: '' })).toMatchObject({ ok: false, reason: 'Describe the problem to start.' })
    expect(validateNewSprint({ title: 'Gyms', statement: '   ' })).toMatchObject({ ok: false, reason: 'Describe the problem to start.' })
    expect(validateNewSprint({ title: 'Gyms', statement: 'Churn' })).toMatchObject({ ok: true, reason: null, hint: SHORT_HINT })
    expect(validateNewSprint({ title: 'Gyms', statement: 'Gym members quit after a month' })).toMatchObject({ ok: true, hint: SHORT_HINT })
    expect('Gym members quit after a month'.length).toBeLessThan(STATEMENT_MIN)
    expect(isDetailed(long)).toBe(true)
    expect(isDetailed('Gym members quit after a month')).toBe(false)
    expect(validateNewSprint({ title: '', statement: long }).reason).toBe('Add a title to start.')
    expect(validateNewSprint({ title: 'Go', statement: long }).errors.title).toMatch(/at least 3/)
    expect(validateNewSprint({ title: 'Gym churn', statement: long })).toEqual({ ok: true, errors: {}, reason: null })
  })

  it('proposes a short title from the first sentence', () => {
    expect(proposeTitle(long)).toBe('Independent gym owners lose members in the first…')
    expect(proposeTitle('The problem is that invoices get lost. More text.')).toBe('Invoices get lost')
    expect(proposeTitle('how might we help nurses swap shifts')).toBe('Help nurses swap shifts')
    expect(proposeTitle('   ')).toBe('')
  })
})

describe('Projects list rows', () => {
  const scored = { id: 'a', title: 'A', status: 'complete', updatedAt: '2026-11-30T00:00:00Z', stage5: { pillars: five(8) } }
  const draft = { id: 'b', title: 'Bee', status: 'draft', updatedAt: '2026-12-01T00:00:00Z' }
  const scout = { id: 'c', title: 'Cee', status: 'failed', source: 'idea_scout', updatedAt: '2026-11-01T00:00:00Z' }

  it('computes the score in code and shows its coverage', () => {
    const r = ideaRow({ ...scored, compositeScore: 12 }, NOW)
    expect(r.score).toBe(80)                       // from the pillars, not the stored number
    expect(r.coverage.pillars.scored).toBe(5)
    expect(r.verdict.verdict).toBe('VALIDATE')      // 80 but no evidence: capped
    expect(r.verdict.rationale).toBeTruthy()        // every verdict has a rationale
    expect(ideaRow(draft, NOW)).toMatchObject({ score: null, verdict: null, coverage: null, source: 'user' })
    expect(ideaRow(scout, NOW).source).toBe('scout')
  })

  it('filters by search, status (including "in progress"), verdict and source', () => {
    const rows = [scored, draft, scout].map((i) => ideaRow(i, NOW))
    expect(filterRows(rows, { query: 'ee' }).map((r) => r.id)).toEqual(['b', 'c'])
    expect(filterRows(rows, { status: 'in-progress' }).map((r) => r.id)).toEqual(['b', 'c'])
    expect(IN_PROGRESS).toContain('failed')
    expect(filterRows(rows, { verdict: 'VALIDATE' }).map((r) => r.id)).toEqual(['a'])
    expect(filterRows(rows, { verdict: 'none' }).map((r) => r.id)).toEqual(['b', 'c'])
    expect(filterRows(rows, { source: 'scout' }).map((r) => r.id)).toEqual(['c'])
    const decided = [{ ...scored, disposition: { value: 'parked' } }, { ...draft, status: 'dropped' }, scout].map((i) => ideaRow(i, NOW))
    expect(filterRows(decided, { decision: 'parked' }).map((r) => r.id)).toEqual(['a'])
    expect(filterRows(decided, { decision: 'dropped' }).map((r) => r.id)).toEqual(['b'])   // older sprints: status
    expect(filterRows(decided, { decision: 'none' }).map((r) => r.id)).toEqual(['c'])
  })

  it('sorts by updated (default), score and title', () => {
    const rows = [scored, draft, scout].map((i) => ideaRow(i, NOW))
    expect(sortRows(rows).map((r) => r.id)).toEqual(['b', 'a', 'c'])
    expect(sortRows(rows, 'score', 'desc')[0].id).toBe('a')
    expect(sortRows(rows, 'title', 'asc').map((r) => r.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('PRD prompt evidence (FR-22)', async () => {
  const { buildGeneratePRDPayload } = await import('../sprintChatBridge.js')
  it('carries pillar coverage, the evidence count and the qualifying items; never calls suggestions validated', () => {
    const p = five(8)
    p.Desirability.evidence = [{ id: 'u', source: 'user_discovery', kind: 'interview', claim: '9 of 12 owners track lapses by hand', date: '2026-11-20' }]
    p.Viability.evidence = [{ id: 'd', source: 'llm', claim: 'draft only', url: 'https://x.org' }]
    const { message, systemOverride } = buildGeneratePRDPayload({ title: 'T', problemStatement: 'p', stage5: { pillars: p }, stage6: { next30Days: ['a'] } })
    expect(message).toMatch(/5\/5 pillars scored/)
    expect(message).toMatch(/1 of 5 pillars have evidence that is not the model's own/)
    expect(message).toMatch(/Desirability: 9 of 12 owners track lapses by hand \(your interview, 2026-11-20\)/)
    expect(message).not.toMatch(/draft only/)
    expect(message).not.toMatch(/Validated next steps/)
    expect(message).toMatch(/Evidence and confidence/)
    expect(systemOverride).toMatch(/Never claim evidence/)
  })
})
