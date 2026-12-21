// Do it for me on a path (One Start, Curated Path update CP-15; §7 test 11):
// approving the path is a gate before anything is created, the analysis runs
// only what the path needs, and Copilot cannot change the path itself.
import { describe, it, expect } from 'vitest'
import { taskFor, fillFromRequest, assumeTheRest, buildPlan, newSession, reduce, defaultPreauth, unattendedPolicy } from '../copilot/doit.js'
import { pathForDoit, analysisLabel } from '../copilot/doitPath.js'
import { planAction } from '../copilot/actions.js'
import { manifest } from '../../manifest/index.js'

const task = taskFor(manifest)
const HEALTH = 'Start a PointZero research about creating a solution for a health monitoring app that also tracks gym progress.'
const known = assumeTheRest(task, { ...fillFromRequest(task, HEALTH), webResearch: { value: 'Yes', origin: 'user' } }, HEALTH)

describe('the path Do it for me proposes', () => {
  it('comes from the rules, not the model: an idea path ending in a verdict, with what it needs added', () => {
    const p = pathForDoit(known)
    expect(p.outputs).toEqual(['framing', 'painMap', 'concepts', 'scorecard', 'evidence', 'summary'])
    expect(p.steps.find((s) => s.key === 'feasibility')).toMatchObject({ autoAdded: true })
    expect(p).toMatchObject({ verdict: true, stages: ['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6'] })
    expect(p.text).toMatch(/^7 steps, about \d+ minutes.*ending in a verdict computed by PointZero\.$/)
  })

  it('adds the competitive scan when the goal is to compare competitors', () => {
    expect(pathForDoit({ ...known, goal: { value: 'Compare competitors' } }).outputs).toContain('competitive')
    expect(pathForDoit(known).outputs).not.toContain('competitive')
  })

  it('names the analysis by the stages it runs', () => {
    expect(analysisLabel({ stages: ['stage1', 'stage2'] })).toMatchObject({ label: 'Run the analysis (2 stages)', n: 2 })
    expect(analysisLabel({ stages: ['stage1'] }).does).toMatch(/^Runs the stage your path needs \(Problem framing\)/)
  })
})

describe('the plan with a path (CP-15)', () => {
  const path = pathForDoit(known)
  const plan = buildPlan(task, known, { trust: 'gates', model: 'm', path })
  const ids = plan.steps.map((s) => s.id)

  it('"Approve the path" is a hard gate before the project is created, and lists the path', () => {
    expect(ids.indexOf('approve-path')).toBeLessThan(ids.indexOf('create-sprint'))
    const gate = plan.steps.find((s) => s.id === 'approve-path')
    expect(gate.gate).toEqual({ id: 'approve-path', class: 'hard' })
    expect(gate.approval).toBe(true)
    expect(gate.does).toMatch(/Problem framing, Pain points, .*Executive summary \(7 steps/)
    expect(plan.steps.find((s) => s.id === 'create-sprint').dependsOn).toContain('approve-path')
    expect(plan.path).toBe(path)
  })

  it('every trust level asks for it: it is never a provisional draft', () => {
    const risky = buildPlan(task, known, { trust: 'risky', model: 'm', path })
    expect(risky.steps.find((s) => s.id === 'approve-path')).toMatchObject({ approval: true, provisionalByTrust: false })
  })

  it('runs only the stages the path needs, and leaves out what has nothing to do', () => {
    expect(plan.steps.find((s) => s.id === 'run-analysis')).toMatchObject({ label: 'Run the analysis (6 stages)', modelCalls: 6 })
    const two = buildPlan(task, known, { trust: 'gates', path: { ...path, stages: ['stage1', 'stage2'], verdict: false } })
    expect(two.steps.find((s) => s.id === 'run-analysis')).toMatchObject({ label: 'Run the analysis (2 stages)', modelCalls: 2 })
    expect(two.steps.map((s) => s.id)).not.toContain('explain-scorecard')      // no verdict to explain
    const none = buildPlan(task, known, { trust: 'gates', path: { ...path, stages: [], verdict: false } })
    expect(none.steps.map((s) => s.id)).not.toEqual(expect.arrayContaining(['run-analysis']))
    expect(none.steps.map((s) => s.id)).not.toContain('research')               // it needs the analysis
  })

  it('without a path the plan has no path step (older callers)', () => {
    expect(buildPlan(task, known, { trust: 'gates' }).steps.map((s) => s.id)).not.toContain('approve-path')
  })

  it('skipping the path gate creates nothing: the project and everything after it are skipped', () => {
    let s = newSession({ request: HEALTH, task, known })
    s = reduce(s, { type: 'plan', plan, known })
    s = reduce(s, { type: 'start', mode: 'watch' })
    s = { ...s, cursor: s.steps.findIndex((x) => x.id === 'approve-path') }
    s = reduce(s, { type: 'gate' })
    expect(s.state).toBe('awaiting-gate')
    expect(reduce(s, { type: 'step-start' })).toBe(s)                          // nothing runs past the gate
    s = reduce(s, { type: 'skip' })
    expect(s.steps.find((x) => x.id === 'create-sprint').status).toBe('skipped')
    expect(s.steps.find((x) => x.id === 'run-analysis').status).toBe('skipped')
  })

  it('unattended: it runs only if you pre-authorized the path shown to you, otherwise it waits', () => {
    const pre = defaultPreauth(plan, known)
    expect(pre.allow).toEqual(['approve-path', 'start-run'])
    const step = plan.steps.find((s) => s.id === 'approve-path')
    expect(unattendedPolicy(step, pre)).toBe('preauth')
    expect(unattendedPolicy(step, { ...pre, allow: ['start-run'] })).toBe('queue')
  })
})

describe('.0 cannot change the path (§7 test 11)', () => {
  for (const field of ['pathPlan', 'desiredOutputs', 'outputStatus', 'projectType']) {
    it(`refuses to write ${field}`, () => {
      const r = planAction({ id: 'p1' }, { action: 'updateField', args: { field, value: '[]' } })
      expect(r.error).toBeTruthy()
    })
  }
  it('says where the path is changed', () => {
    expect(planAction({ id: 'p1' }, { action: 'updateField', args: { field: 'pathPlan', value: 'x' } }).error).toMatch(/only when you approve it.*Save the path/)
  })
})

// User, 2026-12-21: ".0 did not generate the persona & empathy maps draft as
// well as the journey maps during the run unattended session." The path had
// them; the plan had no step that makes them.
describe('personas, empathy maps and journey maps on the path', () => {
  const withPeople = pathForDoit(known, [...pathForDoit(known).outputs, 'personas', 'empathyMap', 'journey'])
  const ids = (p) => p.steps.map((s) => s.id)

  it('the plan drafts them when the path has any of them, before the analysis', () => {
    const plan = buildPlan(task, known, { trust: 'gates', model: 'm', path: withPeople })
    const step = plan.steps.find((s) => s.id === 'draft-people')
    expect(step).toMatchObject({ action: 'action.draft-people', gate: null, reversible: true })
    expect(step.dependsOn).toEqual(['create-sprint'])
    expect(ids(plan).indexOf('draft-people')).toBeLessThan(ids(plan).indexOf('run-analysis'))
    expect(plan.changes).toContain(step.label)
    for (const only of [['personas'], ['empathyMap'], ['journey']]) {
      const p = pathForDoit(known, [...pathForDoit(known).outputs, ...only])
      expect(ids(buildPlan(task, known, { trust: 'gates', model: 'm', path: p }))).toContain('draft-people')
    }
  })

  it('a path without them has no such step', () => {
    expect(ids(buildPlan(task, known, { trust: 'gates', model: 'm', path: pathForDoit(known) }))).not.toContain('draft-people')
  })

  it('an unattended run drafts them without waiting for anyone', () => {
    const plan = buildPlan(task, known, { trust: 'gates', model: 'm', path: withPeople })
    expect(unattendedPolicy(plan.steps.find((s) => s.id === 'draft-people'), defaultPreauth(plan, known))).toBe('run')
  })
})
