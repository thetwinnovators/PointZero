// Do it for me on an open project ("do it for me", "take over", "finish this
// project"): the plan holds only what is still to do on the project's saved
// path, worked out by code, with the same gates as a new project.
import { describe, it, expect, vi } from 'vitest'
import { CONTINUE_RE, CONTINUE_TASK, remainingWork, continuePlanOpts, continueContext, nothingLeftText } from '../copilot/doitContinue.js'
import { taskFor, buildPlan, fillFromRequest, nextQuestions, alwaysAsks, unattendedPolicy, defaultPreauth } from '../copilot/doit.js'
import { pathForDoit } from '../copilot/doitPath.js'
import { buildPath, pathPlanOf } from '../pathBuilder.js'
import { respond } from '../copilot/engine.js'
import { manifest } from '../../manifest/index.js'

const task = taskFor(manifest, CONTINUE_TASK)
const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const STATEMENT = 'Adults aged 25 to 45 who train three times a week log workouts in one app and sleep in another, so they cannot see whether recovery limits their progress.'

/** A project on the path Do it for me proposes for an idea (framing to summary, with the evidence panel). */
function project(patch = {}, outputs = pathForDoit({}).outputs) {
  return { id: 'p1', title: 'Training and recovery', problemStatement: STATEMENT, status: 'draft', pathPlan: pathPlanOf(buildPath(outputs)), desiredOutputs: outputs.map((key) => ({ key })), ...patch }
}
const analysed = (patch = {}) => project({
  followUpQuestions: '1. What do you track?', problemDiscovery: '1. Sets and sleep.', status: 'complete',
  stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {}, stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 7 }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null }, ...patch,
})
const plan = (item, known = { webResearch: { value: 'No', origin: 'user' } }) => buildPlan(task, known, { trust: 'gates', ...continuePlanOpts(task, remainingWork(item)) })
const ids = (p) => p.steps.map((s) => s.id)

describe('the trigger', () => {
  it('"do it for me", "take over", "finish this project" and similar ask .0 to take over', () => {
    for (const t of ['do it for me', 'Do it for me please', 'Can you take over?', 'take over from here', 'Finish this project', 'please finish the project for me', 'do the rest', 'carry on for me', 'just do it for me']) expect(CONTINUE_RE.test(t), t).toBe(true)
  })

  it('questions that only mention the words do not', () => {
    for (const t of ['Will the big gym chains take over the market?', 'What makes a good problem statement?', 'How do I finish a stage?', 'Why is the verdict Validate?']) expect(CONTINUE_RE.test(t), t).toBe(false)
  })
})

describe('the plan has only what is still to do (worked out by code)', () => {
  it('the task comes from the app guide and asks at most about web research', () => {
    expect(task?.id).toBe(CONTINUE_TASK)
    expect(task.inputs.map((i) => i.id)).toEqual(['webResearch'])
    expect(task.steps.map((s) => s.id)).not.toContain('create-sprint')
    expect(task.steps.map((s) => s.id)).not.toContain('approve-path')            // the path is never changed or re-chosen
  })

  it('a project with only its statement: questions, drafted answers, the analysis on its path, the verdict explained, the report', () => {
    const p = plan(project())
    expect(ids(p)).toEqual(['write-questions', 'draft-discovery', 'approve-discovery', 'intent-discovery', 'run-analysis', 'explain-scorecard', 'export-report'])
    expect(p.steps.find((s) => s.id === 'run-analysis').label).toBe('Run the analysis (6 stages)')
    expect(p.creates).toEqual([])
    expect(p.path).toMatchObject({ saved: true, verdict: true })
    expect(p.path.text).toMatch(/does not change it/)
  })

  it('the stages come from the saved path: a shorter path runs fewer stages', () => {
    const item = project({}, ['framing', 'painMap'])
    const work = remainingWork(item)
    expect(work.toRun).toEqual(['stage1', 'stage2'])
    expect(work.verdict).toBe(false)
    const p = plan(item)
    expect(ids(p)).toEqual(['write-questions', 'draft-discovery', 'approve-discovery', 'intent-discovery', 'run-analysis', 'export-report'])  // no verdict, so nothing to explain
    expect(p.steps.find((s) => s.id === 'run-analysis').label).toBe('Run the analysis (2 stages)')
  })

  it('questions already written are not written again; answers already given are not drafted again', () => {
    expect(ids(plan(project({ followUpQuestions: '1. What do you track?' })))[0]).toBe('draft-discovery')
    const p = plan(project({ followUpQuestions: '1. What do you track?', problemDiscovery: '1. Sets.', intentDiscovery: '# Intent-Driven Discovery' }))
    expect(ids(p)[0]).toBe('run-analysis')
    expect(p.steps[0].gate).toMatchObject({ id: 'start-run', class: 'hard' })       // the model run still always asks
  })

  it('part-way through the analysis: only the stages with no usable output run, the rest are kept', () => {
    const item = analysed({ status: 'partial', stage4: null, stage5: null, stage6: null, stageErrors: { stage1: null, stage2: null, stage3: null, stage4: 'parse-failed', stage5: 'not-run', stage6: 'not-run' } })
    const work = remainingWork(item)
    expect(work).toMatchObject({ toRun: ['stage4', 'stage5', 'stage6'], partial: true })
    const run = plan(item).steps.find((s) => s.id === 'run-analysis')
    expect(run.label).toBe('Run the 3 stages still to do')
    expect(run.does).toMatch(/Feasibility matrix, Idea scorecard and verdict, Executive summary.*stages already done are kept/)
    expect(ids(plan(item))).toEqual(['intent-discovery', 'run-analysis', 'explain-scorecard', 'export-report'])
  })

  // User, 2026-12-03: Copilot also runs Intent-driven discovery in Do it for me.
  it('Intent-driven discovery runs before the stages that read it, once, and can be left out', () => {
    const p = plan(project({ followUpQuestions: '1. What do you track?', problemDiscovery: '1. Sets.' }))
    expect(ids(p).slice(0, 2)).toEqual(['intent-discovery', 'run-analysis'])
    const step = p.steps[0]
    expect(step).toMatchObject({ label: 'Run Intent-driven discovery', action: 'action.run-intent-discovery', model: true, optional: true, reversible: true, modelCalls: 10 })
    expect(p.optional.map((o) => o.id)).toContain('intent-discovery')
    expect(p.changes).toContain('Run Intent-driven discovery')
    expect(ids(plan(project({ followUpQuestions: '1. Q', problemDiscovery: '1. A', intentDiscovery: '# Intent-Driven Discovery: x' })))).not.toContain('intent-discovery')
    expect(ids(plan(analysed()))).not.toContain('intent-discovery')            // nothing left to read it
    const without = buildPlan(task, { webResearch: { value: 'No', origin: 'user' } }, { trust: 'gates', ...continuePlanOpts(task, remainingWork(project())), exclude: ['intent-discovery'] })
    expect(ids(without)).toContain('run-analysis')                               // leaving it out drops nothing else
  })

  it('an analysed project: the verdict is explained, web research offered when you allow it, the report made', () => {
    expect(ids(plan(analysed()))).toEqual(['explain-scorecard', 'export-report'])
    const yes = plan(analysed(), { webResearch: { value: 'Yes', origin: 'user' } })
    expect(ids(yes)).toEqual(['explain-scorecard', 'research', 'confirm-sources', 'export-report'])
    expect(yes.steps.find((s) => s.id === 'confirm-sources').gate).toMatchObject({ id: 'confirm-evidence', class: 'human' })
  })

  it('asks about web research only when the path has the evidence panel and it is not known', () => {
    expect(remainingWork(analysed()).research).toBe(true)
    expect(nextQuestions(task, fillFromRequest(task, 'do it for me'), 'do it for me').map((q) => q.id)).toEqual(['webResearch'])
    expect(fillFromRequest(task, 'do it for me', { research: true }).webResearch).toEqual({ value: 'Yes', origin: 'settings' })
    expect(fillFromRequest(task, 'do it for me', { context: { webResearch: { value: 'No', origin: 'user' } } }).webResearch).toMatchObject({ value: 'No' })
    expect(remainingWork(project({}, ['framing', 'painMap'])).research).toBe(false)
  })

  it('what .0 cannot make, what is out of date and what waits for review are left for you, by name', () => {
    const item = project({}, ['framing', 'competitive'])
    const work = remainingWork(item)
    expect(work.notes.join(' ')).toMatch(/Competitors & market: .0 does not make this one yet/)
    expect(plan(item).notes).toEqual(work.notes)
    const stale = analysed({ stage1: { who: 'Adults who train' }, stage2: [{ pain: 'No view of recovery' }], outputStatus: { painMap: { hash: 'x', inputs: { framing: 'old' } } } })
    expect(remainingWork(stale).notes.join(' ')).toMatch(/Pain points: out of date\. .0 does not remake it on its own/)
  })

  it('personas, empathy maps and journey maps on the path are drafted, not left for you', () => {
    const people = [...pathForDoit({}).outputs, 'personas', 'empathyMap', 'journey']
    const on = (patch, outputs) => ({ ...analysed(patch), pathPlan: pathPlanOf(buildPath(outputs)), desiredOutputs: outputs.map((key) => ({ key })) })
    const fresh = remainingWork(on({}, people))
    expect(fresh.todo).toContain('draft-people')
    expect(fresh.notes.join(' ')).not.toMatch(/Personas|Empathy map|Journey map/)
    expect(ids(plan(on({}, people)))).toContain('draft-people')
    // Personas there but no journey for them yet: the step still runs, for the journeys.
    const persona = { id: 'pe1', text: 'Lifters who track sleep', status: 'pending' }
    expect(remainingWork(on({ personas: [persona] }, people)).todo).toContain('draft-people')
    // Personas and their journeys there: nothing to draft.
    const done = on({ personas: [persona], journeys: [{ id: 'j1', kind: 'stage', personaId: 'pe1', text: 'Notices' }] }, people)
    expect(remainingWork(done).todo).not.toContain('draft-people')
    // Not on the path: not drafted.
    expect(remainingWork(analysed()).todo).not.toContain('draft-people')
  })

  it('nothing left: says so instead of making an empty plan', () => {
    const item = project({ followUpQuestions: '1. What do you track?' }, ['interviewGuide'])
    const work = remainingWork(item)
    expect(work.todo).toEqual([])
    expect(nothingLeftText(work)).toMatch(/^Nothing is left on this project's path that I can do\./)
  })

  it('a running analysis, a client project or no project: no plan, and why', () => {
    expect(remainingWork(analysed({ status: 'running' }))).toMatchObject({ ok: false, reason: expect.stringMatching(/analysis is running/) })
    expect(remainingWork(project(), { running: true }).ok).toBe(false)
    expect(remainingWork({ ...project(), projectMode: 'client_discovery' })).toMatchObject({ ok: false, reason: expect.stringMatching(/idea projects/) })
    expect(remainingWork(null).ok).toBe(false)
  })
})

describe('the same gates as a new project', () => {
  it('every decision point still asks; the report and confirming evidence never go ahead unattended', () => {
    const p = plan(analysed({ stage5: null, stageErrors: { stage5: 'not-run' }, status: 'partial' }), { webResearch: { value: 'Yes', origin: 'user' } })
    for (const s of p.steps.filter((x) => x.gate)) expect(s.approval).toBe(true)
    expect(p.steps.filter((s) => alwaysAsks(s.gate)).map((s) => s.id)).toEqual(['run-analysis', 'research', 'confirm-sources', 'export-report'])
    const pre = defaultPreauth(p, { webResearch: { value: 'Yes' } })
    expect(unattendedPolicy(p.steps.find((s) => s.id === 'export-report'), pre)).toBe('queue')
    expect(unattendedPolicy(p.steps.find((s) => s.id === 'confirm-sources'), { ...pre, research: true })).toBe('queue')
    expect(unattendedPolicy(p.steps.find((s) => s.id === 'run-analysis'), pre)).toBe('preauth')
  })

  it('no step sets the score, the verdict, the evidence or the path', () => {
    const actions = task.steps.map((s) => s.action).filter(Boolean)
    expect(actions).toEqual(['action.write-questions', 'action.draft-discovery', 'action.run-intent-discovery', 'action.draft-people', 'action.run-analysis', 'action.start-research', 'action.export-pdf'])
  })

  it('drafting the answers uses what you told .0 when the project was made', () => {
    const ctx = continueContext({ projectContext: { targetUser: { value: 'Adults who train', origin: 'user' } } }, { webResearch: { value: 'No', origin: 'user' } })
    expect(ctx).toEqual({ targetUser: { value: 'Adults who train', origin: 'user' } })
  })
})

describe('.0 answers "do it for me" in a project from code, never with a plan of its own', () => {
  it('offers to take over, and the model is not asked', async () => {
    const chat = vi.fn()
    const r = await respond({ text: 'do it for me', item: project(), chat, manifest })
    expect(chat).not.toHaveBeenCalled()
    expect(r.doit).toEqual({ request: 'do it for me', continue: true })
    expect(r.text).toMatch(/only what is still to do on your path/)
    const slash = await respond({ text: '/do', item: project(), chat, manifest })
    expect(slash.doit).toMatchObject({ continue: true })
  })

  it('says why when it cannot, and does not start', async () => {
    const chat = vi.fn()
    const r = await respond({ text: 'take over', item: analysed({ status: 'running' }), chat, manifest })
    expect(r.doit).toBeUndefined()
    expect(r.text).toMatch(/analysis is running/)
    expect(chat).not.toHaveBeenCalled()
  })

  it('without a project open, "do it for me" is not a take-over', async () => {
    const chat = vi.fn(async function* () { yield 'ok' })
    const r = await respond({ text: 'do it for me', item: null, chat, manifest })
    expect(r.doit?.continue).toBeUndefined()
  })
})
