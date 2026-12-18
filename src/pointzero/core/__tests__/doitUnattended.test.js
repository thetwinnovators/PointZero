// Unattended Do it for me, the pure part (unattended update §2.3, UA-1 to
// UA-8; tests 1, 2 and 4): what runs on your pre-authorization, what becomes
// a provisional choice, what waits for you, and the limits.
import { describe, it, expect } from 'vitest'
import {
  taskFor, fillFromRequest, assumeTheRest, buildPlan, newSession, reduce, unattendedPolicy, defaultPreauth, overLimit, summarize,
  ALWAYS_QUEUED, PREAUTHORIZABLE, TERMINAL, storedSessions,
} from '../copilot/doit.js'
import { manifest } from '../../manifest/index.js'

const task = taskFor(manifest)
const HEALTH = 'Start a PointZero research about creating a solution for a health monitoring app that also tracks gym progress.'
const known = (web = 'Yes') => assumeTheRest(task, { ...fillFromRequest(task, HEALTH), webResearch: { value: web, origin: 'user' } }, HEALTH)
const plan = (web) => buildPlan(task, known(web), { trust: 'strict', model: 'qwen2.5:7b' })
const step = (p, id) => p.steps.find((s) => s.id === id)

function start(pre, web = 'Yes') {
  const p = plan(web)
  let s = newSession({ request: HEALTH, task, known: known(web) })
  s = reduce(s, { type: 'plan', plan: p, known: known(web) })
  return reduce(s, { type: 'start', mode: 'unattended', preauth: pre ?? defaultPreauth(p, known(web)) })
}
const run = (s, result = 'ok', extra = {}) => reduce(reduce(s, { type: 'step-start' }), { type: 'step-done', result, ...extra })

describe('the pre-authorization screen starts safe (UA-1)', () => {
  it('the analysis and provisional drafts are offered ticked; web research is not', () => {
    const pre = defaultPreauth(plan('Yes'), known('Yes'))
    expect(pre).toMatchObject({ model: 'qwen2.5:7b', allow: ['start-run'], provisional: ['problem-statement', 'discovery-answers'], research: false, researchOffered: true, maxMinutes: 60, maxSteps: 40, maxModelCalls: 30 })
    expect(defaultPreauth(plan('No'), known('No')).researchOffered).toBe(false)
  })
})

describe('what happens at each decision point (§2.3, UA-2, UA-6)', () => {
  const p = plan('Yes')
  const all = { allow: ['start-run'], provisional: ['problem-statement', 'discovery-answers'], research: true }
  it('soft gates use a provisional choice only if allowed; hard gates run only if pre-authorized', () => {
    expect(unattendedPolicy(step(p, 'open-composer'), all)).toBe('run')
    expect(unattendedPolicy(step(p, 'approve-statement'), all)).toBe('provisional')
    expect(unattendedPolicy(step(p, 'approve-statement'), { ...all, provisional: [] })).toBe('queue')
    expect(unattendedPolicy(step(p, 'run-analysis'), all)).toBe('preauth')
    expect(unattendedPolicy(step(p, 'run-analysis'), { ...all, allow: [] })).toBe('queue')
    expect(unattendedPolicy(step(p, 'research'), all)).toBe('preauth')
    expect(unattendedPolicy(step(p, 'research'), { ...all, research: false })).toBe('queue')
  })
  it('confirming sources and making the report always wait for you, whatever is pre-authorized or declared', () => {
    const everything = { allow: [...PREAUTHORIZABLE, 'confirm-evidence', 'generate-report'], provisional: ['confirm-evidence', 'generate-report'], research: true }
    expect(unattendedPolicy(step(p, 'confirm-sources'), everything)).toBe('queue')
    expect(unattendedPolicy(step(p, 'export-report'), everything)).toBe('queue')
    // Even a gate declared soft cannot be downgraded if it is one of these.
    for (const id of ALWAYS_QUEUED) expect(unattendedPolicy({ gate: { id, class: 'soft' } }, everything)).toBe('queue')
    expect(ALWAYS_QUEUED.has?.('check-evidence') ?? ALWAYS_QUEUED.includes('check-evidence')).toBe(true)   // only you can check evidence
  })
})

describe('the unattended run (UA-3, UA-7, UA-8)', () => {
  it('a queued decision holds the steps that need it; the rest carries on; the run ends Waiting for you', () => {
    let s = start({ ...defaultPreauth(plan('Yes'), known('Yes')), research: false })
    expect(s).toMatchObject({ state: 'running', mode: 'unattended', preAuthorization: { research: false } })
    s = run(reduce(s, { type: 'preauth' }))                                   // open-composer
    s = run(reduce(s, { type: 'preauth' }))                                   // draft-statement
    s = reduce(s, { type: 'provisional' })                                    // approve-statement
    expect(s.steps[s.cursor]).toMatchObject({ approved: true, approvedBy: 'provisional', provisional: true })
    s = run(s)
    for (let i = 0; i < 2; i++) s = run(reduce(s, { type: 'preauth' }))       // create, show the outcomes
    // The checkpoint (user, 2026-12-18): .0 hands the page back and waits; nothing stays pre-authorized.
    expect(s).toMatchObject({ state: 'awaiting-approval', mode: 'watch', preAuthorization: null })
    s = reduce(s, { type: 'start', mode: 'unattended', preauth: { ...defaultPreauth(plan('Yes'), known('Yes')), research: false } })
    expect(s.steps[s.cursor].id).toBe('write-questions')
    for (let i = 0; i < 2; i++) s = run(reduce(s, { type: 'preauth' }))       // questions, answers
    s = run(reduce(s, { type: 'provisional' }))                               // approve-discovery
    s = run(reduce(s, { type: 'preauth' }))                                   // intent-discovery
    s = run(reduce(s, { type: 'preauth' }), 'ok')                             // run-analysis (pre-authorized)
    expect(s.steps.find((x) => x.id === 'run-analysis')).toMatchObject({ status: 'done', approvedBy: 'pre-authorized' })
    s = run(reduce(s, { type: 'preauth' }))                                   // explain-scorecard
    s = reduce(s, { type: 'queue' })                                          // research: not pre-authorized
    const by = Object.fromEntries(s.steps.map((x) => [x.id, x.status]))
    expect(by).toMatchObject({ research: 'queued', 'confirm-sources': 'blocked', 'export-report': 'pending' })
    expect(s.steps[s.cursor].id).toBe('export-report')                         // carries on with what does not need it
    s = reduce(s, { type: 'queue' })                                          // the report always waits
    s = reduce(s, { type: 'complete' })
    expect(s.state).toBe('waiting')
    expect(TERMINAL.has('waiting')).toBe(true)
    expect(summarize(s).queued.map((x) => x.id)).toEqual(['research', 'export-report'])
    expect(storedSessions([], s)[0]).toMatchObject({ mode: 'unattended', state: 'waiting', preAuthorization: { research: false } })
  })

  it('a failed step is recorded and what depends on it waits; the run does not stop (UA-7)', () => {
    let s = start()
    s = run(reduce(s, { type: 'preauth' }))
    s = reduce(reduce(reduce(s, { type: 'preauth' }), { type: 'step-start' }), { type: 'step-failed', message: 'The model returned nothing.' })
    expect(s.state).toBe('running')
    const by = Object.fromEntries(s.steps.map((x) => [x.id, x.status]))
    expect(by['draft-statement']).toBe('failed')
    expect(by['approve-statement']).toBe('blocked')
    expect(by['export-report']).toBe('blocked')                               // depends on the run, which depends on the sprint
  })

  it('stops in Waiting for you at its step, model-call or time limit, saved (UA-8)', () => {
    const pre = { ...defaultPreauth(plan('No'), known('No')), maxSteps: 40, maxModelCalls: 7, maxMinutes: 60 }
    let s = start(pre, 'No')
    expect(overLimit(s)).toBeNull()
    s = { ...s, modelCalls: 7 }
    expect(overLimit(s)).toBe('The run reached its limit of 7 model calls.')
    const w = reduce(s, { type: 'limit', message: overLimit(s) })
    expect(w).toMatchObject({ state: 'waiting', stopReason: 'limit', limitMessage: 'The run reached its limit of 7 model calls.' })
    expect(overLimit({ ...start(pre, 'No'), executed: 40 })).toMatch(/40 steps/)
    expect(overLimit({ ...start(pre, 'No'), startedAt: new Date(Date.now() - 61 * 60_000).toISOString() })).toMatch(/60 minutes/)
  })

  it('model calls are counted per step: the analysis counts six', () => {
    let s = start()
    s = reduce(reduce(s, { type: 'preauth' }), { type: 'step-start' })
    expect(s.modelCalls).toBe(0)
    expect(step(plan('Yes'), 'run-analysis').modelCalls).toBe(6)
    expect(step(plan('Yes'), 'draft-statement').modelCalls).toBe(1)
  })

  it('pre-authorization events do nothing in a watched run', () => {
    const p = plan('No')
    let s = reduce(reduce(newSession({ request: HEALTH, task, known: known('No') }), { type: 'plan', plan: p, known: known('No') }), { type: 'start', mode: 'watch' })
    expect(reduce(s, { type: 'preauth' })).toBe(s)
    expect(reduce(s, { type: 'queue' })).toBe(s)
    s = { ...s, executed: 40 }
    expect(reduce(s, { type: 'limit', message: 'x' }).state).toBe('paused')     // watched: ask to continue
  })
})

describe('Create project & continue (user, 2026-12-18)', () => {
  const setup = () => {
    const p = plan('No')
    const s = reduce(newSession({ request: HEALTH, task, known: known('No') }), { type: 'plan', plan: p, known: known('No') })
    return reduce(s, { type: 'start', mode: 'unattended', setup: true, preauth: { ...defaultPreauth(p, known('No')), allow: ['approve-path'], provisional: ['problem-statement'] } })
  }

  it('creates the project, shows the outcomes, then waits for you at the checkpoint with nothing pre-authorized', () => {
    let s = setup()
    expect(s).toMatchObject({ state: 'running', setup: true })
    s = run(reduce(s, { type: 'preauth' }))                                   // open-composer
    s = run(reduce(s, { type: 'preauth' }))                                   // draft-statement
    s = run(reduce(s, { type: 'provisional' }))                               // approve-statement: provisional, for Review
    s = run(reduce(s, { type: 'preauth' }), 'Created.', { sprintId: 'vf_1' }) // create-sprint (no path given here, so no path step)
    expect(s.steps[s.cursor].id).toBe('show-outcomes')
    s = run(s)
    expect(s).toMatchObject({ state: 'awaiting-approval', mode: 'watch', setup: false, preAuthorization: null, sprintId: 'vf_1' })
    expect(s.steps[s.cursor].id).toBe('write-questions')
    expect(s.log.at(-1)).toMatchObject({ event: 'checkpoint', step: 'show-outcomes' })
    // Resuming, watched: the first decision point asks you again.
    s = reduce(s, { type: 'start', mode: 'watch' })
    expect(s).toMatchObject({ state: 'running', mode: 'watch', preAuthorization: null })
  })

  it('a step that fails while creating the project pauses, instead of carrying on as an unattended run does', () => {
    let s = run(reduce(setup(), { type: 'preauth' }))                         // open-composer
    s = reduce(reduce(reduce(s, { type: 'preauth' }), { type: 'step-start' }), { type: 'step-failed', message: 'The model returned nothing.' })
    expect(s).toMatchObject({ state: 'paused', pause: { reason: 'error' } })
    expect(s.steps.find((x) => x.id === 'create-sprint').status).toBe('pending')
  })

  it('a walk-through passes the checkpoint: nothing waits, nothing is changed', () => {
    const p = plan('No')
    let s = reduce(reduce(newSession({ request: HEALTH, task, known: known('No') }), { type: 'plan', plan: p, known: known('No') }), { type: 'start', mode: 'dry' })
    while (s.state === 'running') s = run(s)
    expect(s.state).toBe('completed')
  })
})

describe('the score is explained after your evidence check (2026-12-18)', () => {
  const p = buildPlan(task, known('No'), { scenario: 'towers' })
  it('waits for the check: queued, the explanation is held too', () => {
    expect(p.steps.find((x) => x.id === 'explain-scorecard').waitsFor).toEqual(['check-evidence'])
    expect(buildPlan(task, known('No'), {}).steps.find((x) => x.id === 'explain-scorecard').waitsFor).toBeUndefined()   // no evidence, nothing to wait for
    let s = reduce(reduce(newSession({ request: HEALTH, task, known: known('No') }), { type: 'plan', plan: p, known: known('No') }), { type: 'start', mode: 'unattended', preauth: defaultPreauth(p, known('No')) })
    s = { ...s, cursor: s.steps.findIndex((x) => x.id === 'check-evidence') }
    s = reduce(s, { type: 'queue' })
    expect(s.steps.find((x) => x.id === 'explain-scorecard').status).toBe('blocked')
  })
  it('only waits: skipping the check does not skip the explanation', () => {
    let s = reduce(reduce(newSession({ request: HEALTH, task, known: known('No') }), { type: 'plan', plan: p, known: known('No') }), { type: 'start', mode: 'watch' })
    s = { ...s, cursor: s.steps.findIndex((x) => x.id === 'check-evidence') }
    s = reduce(s, { type: 'gate' })
    expect(s.state).toBe('awaiting-gate')
    s = reduce(s, { type: 'skip' })
    expect(s.steps.find((x) => x.id === 'check-evidence').status).toBe('skipped')
    expect(s.steps.find((x) => x.id === 'explain-scorecard').status).toBe('pending')
  })
})
