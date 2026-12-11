import { describe, it, expect } from 'vitest'
import { STAGES, projectStages, otherStages, stageState, stageEntry, currentStage, stageOutputs, stageCounts, stageOfPhase, railParts } from '../stages.js'
import { inStage, stageMembers, inviteToStage, addToStage, removeFromStage, OWNER } from '../team.js'

const CLIENT_TABS = ['frame', 'define', 'business', 'research', 'validate', 'build']
const IDEA_TABS = ['frame', 'define', 'research', 'ideate', 'validate', 'decide', 'build']

describe('stages', () => {
  it('has six stages that hold every tab once', () => {
    expect(STAGES.map((s) => s.label)).toEqual(['Brief & files', 'Discovery', 'Ideation', 'Validation', 'Decision', 'Build & hand over'])
    const tabs = STAGES.flatMap((s) => s.phases)
    expect(new Set(tabs).size).toBe(tabs.length)
    expect(stageOfPhase('research').key).toBe('discovery')
    expect(stageOfPhase('business').key).toBe('brief')
  })

  it('shows only the stages a project has tabs in, numbered in order', () => {
    const client = projectStages(CLIENT_TABS)
    expect(client.map((s) => s.key)).toEqual(['brief', 'discovery', 'validation', 'build'])
    expect(client.map((s) => s.n)).toEqual([1, 2, 3, 4])
    // Each stage keeps the project's tab order.
    expect(client[1].phases).toEqual(['define', 'research'])
    expect(otherStages(CLIENT_TABS).map((s) => s.key)).toEqual(['ideation', 'decision'])
    expect(projectStages(IDEA_TABS)).toHaveLength(6)
    expect(otherStages(IDEA_TABS)).toEqual([])
  })

  it('works out a stage state from its tabs', () => {
    const [, discovery] = projectStages(CLIENT_TABS)
    expect(stageState(discovery, { define: { state: 'done' }, research: { state: 'done' } }).state).toBe('done')
    expect(stageState(discovery, { define: { state: 'locked', note: 'Waits' }, research: { state: 'locked', note: 'Waits' } })).toEqual({ state: 'locked', note: 'Waits' })
    expect(stageState(discovery, { define: { state: 'done' }, research: { state: 'open', note: '2 questions to answer' } })).toEqual({ state: 'open', note: '2 questions to answer' })
    expect(stageState(discovery, { define: { state: 'attention', note: 'A stage did not finish' }, research: { state: 'open' } }).state).toBe('attention')
  })

  it('opens a stage on the next step when it is there, else on its first open tab', () => {
    const [, discovery] = projectStages(CLIENT_TABS)
    const st = { define: { state: 'done' }, research: { state: 'open' } }
    expect(stageEntry(discovery, st, 'research')).toBe('research')
    expect(stageEntry(discovery, st, 'frame')).toBe('research')
    expect(stageEntry(discovery, { define: { state: 'done' }, research: { state: 'done' } })).toBe('define')
    expect(stageEntry(discovery, { define: { state: 'locked' }, research: { state: 'locked' } })).toBe(null)
  })

  it('makes the next step’s stage current, unless it is done', () => {
    const stages = projectStages(CLIENT_TABS)
    const st = { frame: { state: 'done' }, define: { state: 'open' }, research: { state: 'open' }, business: { state: 'done' }, validate: { state: 'open' }, build: { state: 'open' } }
    expect(currentStage(stages, st, 'research').key).toBe('discovery')
    expect(currentStage(stages, st, 'validate').key).toBe('validation')
    // The next step's stage is done: the first open one.
    expect(currentStage(stages, st, 'frame').key).toBe('discovery')
  })

  it('counts a stage’s outputs, and a draft is never done', () => {
    const [, discovery] = projectStages(CLIENT_TABS)
    const rows = [
      { key: 'interviewGuide', home: 'research', status: 'done' },
      { key: 'personas', home: 'research', status: 'needs-review' },
      { key: 'intents', home: 'research', status: 'not-started' },
      { key: 'register', home: 'validate', status: 'done' },
      { key: 'journey', home: 'define', status: 'done', skip: true },
      { key: 'competitive', home: null, status: 'not-started' },
    ]
    const mine = stageOutputs(discovery, rows)
    expect(mine.map((r) => r.key)).toEqual(['interviewGuide', 'personas', 'intents'])
    expect(stageCounts(mine)).toEqual({ total: 3, done: 1, review: 1, stale: 0 })
  })

  it('lists the same sub-tabs in the rail as the tab shows', () => {
    const client = { projectMode: 'client_discovery' }
    // Upload documents has its own sub-tab (user, 2026-12-09).
    expect(railParts(client, 'frame').map((p) => p.label)).toEqual(['Define', 'Upload documents'])
    expect(railParts(client, 'validate').map((p) => p.id)).toContain('register')
    expect(railParts({}, 'ideate').map((p) => p.label)).toEqual(['Solution concepts'])
    expect(railParts(client, 'business').map((p) => p.label)).toEqual(['Business canvas', 'Operations', 'Stakeholders'])
  })
})

describe('stage people', () => {
  const kel = { id: 'tm_kel_1', name: 'Kel A.', email: 'kel.a@example.com', role: 'view', colour: 1 }

  it('lists someone invited from Share on every stage, after the owner', () => {
    expect(inStage(kel, 'discovery')).toBe(true)
    expect(stageMembers([kel], 'build').map((m) => m.name)).toEqual([OWNER.name, 'Kel A.'])
  })

  it('invites someone new to one stage only', () => {
    const r = inviteToStage([], 'eussuf.a@example.com', 'comment', 'discovery')
    expect(r.error).toBe(null)
    expect(r.members[0]).toMatchObject({ name: 'Eussuf A.', role: 'comment', stages: ['discovery'] })
    expect(inStage(r.members[0], 'validation')).toBe(false)
  })

  it('adds someone already on the project to another stage, and says when they are on it', () => {
    const one = inviteToStage([], 'Kel A.', 'view', 'brief').members
    const two = inviteToStage(one, 'kel.a@example.com', 'view', 'discovery')
    expect(two.members).toHaveLength(1)
    expect(two.members[0].stages).toEqual(['brief', 'discovery'])
    expect(inviteToStage(two.members, 'Kel A.', 'view', 'brief').error).toBe('Kel A. is already on this stage.')
    expect(addToStage(two.members, two.members[0].id, 'build')[0].stages).toEqual(['brief', 'discovery', 'build'])
  })

  it('takes someone off one stage and keeps them on the project', () => {
    const all = ['brief', 'discovery', 'build']
    const out = removeFromStage([kel], kel.id, 'discovery', all)
    expect(out).toHaveLength(1)
    expect(out[0].stages).toEqual(['brief', 'build'])
  })
})
