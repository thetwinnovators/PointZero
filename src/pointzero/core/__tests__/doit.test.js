// Do it for me, the pure part: clarify-first (unattended update tests 11,
// 12), the plan and its gates (Copilot update test 6), the state machine's
// stop, interrupt, error, resume and limit paths (tests 7, 8, 9, 11), the
// Provisional verdict (unattended update test 3), and the new registry
// actions (AW-3d).
import { describe, it, expect, vi } from 'vitest'
import {
  taskFor, fillFromRequest, nextQuestions, answer, assumeTheRest, sufficient, assumptionsFrom, buildPlan, newSession, reduce,
  summarize, storedSessions, overLimit, trustLevel, parseStatement, problemFromRequest, DOIT_RE, MAX_QUESTIONS, LIMITS, IN_CONTROL,
} from '../copilot/doit.js'
import { provisional, addAssumptions, reviewAssumption, reopenAssumption, verdictText } from '../assumptions.js'
import { planAction, applyAction, undoAction, NEVER } from '../copilot/actions.js'
import { computeVerdict } from '../shared.js'
import { manifest } from '../../manifest/index.js'

const task = taskFor(manifest)
const HEALTH = 'Start a PointZero research about creating a solution for a health monitoring app that also tracks gym progress.'

describe('clarify-first (CF-1 to CF-10)', () => {
  it('the task and its checklist come from the app guide', () => {
    expect(task?.id).toBe('task.new-sprint')
    expect(task.inputs.filter((i) => i.required).map((i) => i.id)).toEqual(['problem', 'targetUser', 'goal', 'geography', 'webResearch'])
  })

  it('the health and gym example asks exactly the four missing questions, with specific options (§4.3)', () => {
    const known = fillFromRequest(task, HEALTH)
    expect(known.problem.value).toMatch(/^A health monitoring app that also tracks gym progress/)
    const qs = nextQuestions(task, known, HEALTH)
    expect(qs.map((q) => q.id)).toEqual(['targetUser', 'goal', 'geography', 'webResearch'])
    expect(qs[0].options).toEqual(['Everyday fitness users', 'Gym members who lift', 'Patients managing a condition'])
    for (const q of qs) expect(q.why.length).toBeGreaterThan(20)                   // says why it matters
  })

  it('never asks about something already known: the request, the settings, the project', () => {
    const r = 'Start research for independent gym owners in the UK: decide whether to build. Search the web for recent sources.'
    const known = fillFromRequest(task, r)
    expect(known).toMatchObject({ targetUser: { value: 'independent gym owners' }, geography: { value: 'United Kingdom' }, goal: { value: 'Decide whether to build' }, webResearch: { value: 'Yes' } })
    expect(nextQuestions(task, known, r)).toEqual([])
    expect(fillFromRequest(task, 'start a project', { research: true }).webResearch).toEqual({ value: 'Yes', origin: 'settings' })
    const ctx = { targetUser: { value: 'Clinic managers', origin: 'user' } }
    expect(nextQuestions(task, fillFromRequest(task, HEALTH, { context: ctx }), HEALTH).map((q) => q.id)).not.toContain('targetUser')
  })

  it('a vague request asks about the problem, never assumes it, and asks at most 5 questions a round', () => {
    const known = fillFromRequest(task, 'start a project')
    const qs = nextQuestions(task, known, 'start a project')
    expect(qs.length).toBeLessThanOrEqual(MAX_QUESTIONS)
    expect(qs[0]).toMatchObject({ id: 'problem', mustAnswer: true })
    expect(answer(task, known, 'problem', { assume: true })).toBe(known)           // cannot be assumed
    expect(sufficient(task, assumeTheRest(task, known, ''))).toBe(false)          // still needs the problem
  })

  it('"Let .0 assume" and "Skip" become ledger entries; a real answer does not (CF-3, CF-4)', () => {
    let known = fillFromRequest(task, HEALTH)
    known = answer(task, known, 'targetUser', { value: 'Gym members who lift' })
    known = answer(task, known, 'goal', { assume: true })
    known = answer(task, known, 'geography', { skip: true })
    known = answer(task, known, 'webResearch', { value: '' })                    // empty: asked again
    expect(nextQuestions(task, known, HEALTH).map((q) => q.id)).toEqual(['webResearch'])
    const ledger = assumptionsFrom(task, known)
    expect(ledger.map((a) => [a.id, a.origin])).toEqual([['as_goal', 'assumed'], ['as_geography', 'skipped']])
    expect(ledger[0].text).toBe('Goal for the project: Decide whether to build (.0 assumed this)')
    expect(ledger.every((a) => a.reviewedAt === null)).toBe(true)
  })

  it('"just start" assumes the rest and says so (CF-8)', () => {
    const known = assumeTheRest(task, fillFromRequest(task, HEALTH), HEALTH)
    expect(sufficient(task, known)).toBe(true)
    expect(known.webResearch).toEqual({ value: 'No', origin: 'assumed' })           // the privacy-safe default
    expect(assumptionsFrom(task, known)).toHaveLength(4)
  })

  // Twenty vague requests (test 12): every question is from the checklist,
  // short, specific, explained, and never generic.
  const VAGUE = [
    'start a project', 'do research', 'run an analysis on my idea', 'start research on an app', 'kick off a study',
    'start a project about fitness', 'research a budgeting tool', 'start research for students', 'do a project on restaurant software',
    'begin research', 'start a research project please', 'run research on a marketplace', 'create a project for a tutoring app',
    'start research about payments', 'launch a study on wellness', 'set up a project', 'start research on something for parents',
    'research a b2b tool', 'start a project on retail', 'do research on habits',
  ]
  it.each(VAGUE)('vague request "%s" gets specific questions', (r) => {
    const qs = nextQuestions(task, fillFromRequest(task, r), r)
    expect(qs.length).toBeGreaterThan(0)
    for (const q of qs) {
      expect(task.inputs.some((i) => i.id === q.id)).toBe(true)
      expect(q.question).not.toMatch(/tell me more|anything else|more details/i)
      expect(q.question.length).toBeLessThan(90)
      expect(q.why).toBeTruthy()
    }
  })

  it('recognises a whole-task request and strips its lead-in', () => {
    expect(DOIT_RE.test(HEALTH)).toBe(true)
    expect(DOIT_RE.test('What does the verdict mean?')).toBe(false)
    expect(problemFromRequest('Start research on gym churn for owners')).toBe('Gym churn for owners')
  })
})

describe('the plan (DF-1) and its gates (§4.4)', () => {
  const known = assumeTheRest(task, { ...fillFromRequest(task, HEALTH), webResearch: { value: 'Yes', origin: 'user' } }, HEALTH)

  it('marks every decision point; only the person can pass one', () => {
    const p = buildPlan(task, known, { trust: 'gates', model: 'qwen2.5:7b' })
    const gates = Object.fromEntries(p.steps.filter((s) => s.gate).map((s) => [s.id, s.gate.class]))
    expect(gates).toEqual({ 'approve-statement': 'soft', 'approve-discovery': 'soft', 'run-analysis': 'hard', research: 'hard', 'confirm-sources': 'human', 'export-report': 'hard' })
    expect(p.steps.filter((s) => s.approval).map((s) => s.id)).toEqual(Object.keys(gates))
    expect(p).toMatchObject({ model: 'qwen2.5:7b', creates: ['A new project'] })
    expect(p.irreversible).toEqual(['Create the project', 'Run the analysis', 'Search the web for recent sources', 'Make the PDF report'])
    expect(p.estimateSeconds).toBeGreaterThan(300)
  })

  it('strict trust asks before every step; after three sessions only at decision points', () => {
    expect(trustLevel(0)).toBe('strict')
    expect(trustLevel(3)).toBe('gates')
    expect(buildPlan(task, known, { trust: 'strict' }).steps.every((s) => s.approval)).toBe(true)
  })

  it('web research steps exist only when allowed; removing an optional step removes what depends on it', () => {
    const noWeb = buildPlan(task, { ...known, webResearch: { value: 'No', origin: 'user' } }, {})
    expect(noWeb.steps.map((s) => s.id)).not.toContain('research')
    expect(noWeb.steps.map((s) => s.id)).not.toContain('confirm-sources')
    const p = buildPlan(task, known, { exclude: ['research'] })
    expect(p.steps.map((s) => s.id)).not.toContain('confirm-sources')
    expect(p.optional.find((o) => o.id === 'research').included).toBe(false)
  })

  it('the file and evidence steps are planned only for a request that comes with them; checking is a decision point', () => {
    const ids = (p) => p.steps.map((s) => s.id)
    const without = buildPlan(task, known, {})
    expect(ids(without)).not.toEqual(expect.arrayContaining(['upload-files']))
    expect(ids(without).filter((x) => /evidence/.test(x))).toEqual([])
    const withFiles = ids(buildPlan(task, known, { scenario: 'towers' }))
    // After the project is created and its outcomes shown (the checkpoint, user, 2026-12-18).
    expect(withFiles.indexOf('show-outcomes')).toBe(withFiles.indexOf('create-sprint') + 1)
    expect(withFiles.indexOf('upload-files')).toBe(withFiles.indexOf('show-outcomes') + 1)
    expect(buildPlan(task, known, { scenario: 'towers' }).steps.find((s) => s.id === 'show-outcomes').checkpoint).toBe(true)
    expect(withFiles.slice(withFiles.indexOf('run-analysis'))).toEqual(expect.arrayContaining(['add-evidence', 'check-evidence']))
    expect(withFiles.indexOf('check-evidence')).toBe(withFiles.indexOf('add-evidence') + 1)
    expect(buildPlan(task, known, { scenario: 'towers' }).steps.find((s) => s.id === 'check-evidence').gate.class).toBe('hard')
    // Leaving out the evidence leaves out its check.
    expect(ids(buildPlan(task, known, { scenario: 'towers', exclude: ['add-evidence'] }))).not.toContain('check-evidence')
  })

  it('no step writes the score, the verdict or its reason, or confirms evidence', () => {
    for (const s of task.steps) {
      expect(s.action ?? '').not.toMatch(/score|verdict|rationale|confirm|disposition|delete/i)
    }
    expect(task.steps.find((s) => s.id === 'confirm-sources')).toMatchObject({ gate: { class: 'human' } })
    expect(task.steps.find((s) => s.id === 'confirm-sources').action).toBeUndefined()
  })
})

// ── The state machine ───────────────────────────────────────────────────────

function started(trust = 'gates') {
  const known = assumeTheRest(task, fillFromRequest(task, HEALTH), HEALTH)
  let s = newSession({ request: HEALTH, task, known })
  s = reduce(s, { type: 'plan', plan: buildPlan(task, known, { trust }), known })
  return reduce(s, { type: 'start', mode: 'watch' })
}
const runStep = (s, result = 'ok') => reduce(reduce(s, { type: 'step-start' }), { type: 'step-done', result })

describe('the session state machine (§8)', () => {
  it('runs steps, waits at a gate until approved, and records who approved', () => {
    let s = started()
    expect(s.state).toBe('running')
    s = runStep(runStep(s))                                       // open-composer, draft-statement
    expect(s.steps[s.cursor].id).toBe('approve-statement')
    s = reduce(s, { type: 'gate' })
    expect(s.state).toBe('awaiting-gate')
    expect(reduce(s, { type: 'step-start' })).toBe(s)              // nothing runs past a gate
    s = reduce(s, { type: 'approve', edits: { title: 'T' } })
    expect(s.steps[s.cursor]).toMatchObject({ approved: true, approvedBy: 'user', edits: { title: 'T' } })
    s = runStep(s)
    expect(s.steps.find((x) => x.id === 'approve-statement')).toMatchObject({ status: 'done', approvedBy: 'user' })
  })

  it('Stop ends the session from every state; a step that is writing finishes first (test 7)', () => {
    const fresh = newSession({ request: 'x', task })
    expect(reduce(fresh, { type: 'stop' }).state).toBe('stopped')                                     // clarifying
    const s0 = started()
    expect(reduce({ ...s0, state: 'awaiting-approval' }, { type: 'stop' }).state).toBe('stopped')    // plan
    expect(reduce(s0, { type: 'stop' }).state).toBe('stopped')                                       // between steps
    const gate = reduce(runStep(runStep(s0)), { type: 'gate' })
    expect(reduce(gate, { type: 'stop', by: 'esc' })).toMatchObject({ state: 'stopped' })            // at a gate
    const paused = reduce(s0, { type: 'interrupt' })
    expect(reduce(paused, { type: 'stop' }).state).toBe('stopped')                                  // paused
    const writing = reduce(s0, { type: 'step-start' })
    const stopping = reduce(writing, { type: 'stop', by: 'esc' })
    expect(stopping.state).toBe('stopping')                                                         // mid-write: waits
    const after = reduce(stopping, { type: 'step-done', result: 'saved' })
    expect(after).toMatchObject({ state: 'stopped', stopReason: 'stopped' })
    expect(after.steps[0]).toMatchObject({ status: 'done', result: 'saved' })                       // the write is kept
    expect(IN_CONTROL.has(after.state)).toBe(false)                                                 // glow and banner clear
    expect(summarize(after)).toMatchObject({ resumable: true })
  })

  it('using the page pauses .0; a step in progress still records its result; Resume or Take over (test 8)', () => {
    let s = reduce(started(), { type: 'step-start' })
    s = reduce(s, { type: 'interrupt', message: 'You clicked the page.' })
    expect(s).toMatchObject({ state: 'paused', pause: { reason: 'interrupt' } })
    s = reduce(s, { type: 'step-done', result: 'ok' })
    expect(s.state).toBe('paused')
    expect(s.steps[0].status).toBe('done')
    expect(reduce(s, { type: 'resume' }).state).toBe('running')
    expect(reduce(s, { type: 'take-over' })).toMatchObject({ state: 'stopped', stopReason: 'take-over' })
  })

  it('a failed step pauses with the cause; Retry runs it again, Skip skips it and what depends on it (DF-10)', () => {
    let s = runStep(runStep(started()))
    s = reduce(reduce(s, { type: 'gate' }), { type: 'approve' })
    s = runStep(s)                                                  // approve-statement
    s = reduce(s, { type: 'step-start' })                          // create-sprint
    const failed = reduce(s, { type: 'step-failed', message: 'The server is down.', fix: 'Start it.' })
    expect(failed).toMatchObject({ state: 'paused', pause: { reason: 'error', message: 'The server is down.', fix: 'Start it.' } })
    const retried = reduce(failed, { type: 'retry' })
    expect(retried.steps[retried.cursor]).toMatchObject({ id: 'create-sprint', status: 'pending', retry: 1 })
    const skipped = reduce(failed, { type: 'skip' })
    const byId = Object.fromEntries(skipped.steps.map((x) => [x.id, x.status]))
    expect(byId['create-sprint']).toBe('skipped')
    for (const id of ['write-questions', 'draft-discovery', 'approve-discovery', 'run-analysis', 'export-report']) expect(byId[id]).toBe('skipped')
    expect(skipped.cursor).toBe(skipped.steps.length)                       // nothing left to do
    expect(reduce(skipped, { type: 'complete' }).state).toBe('completed')   // the runner's next turn ends it
  })

  it('a stopped session resumes from the first step not done, and is stored as plain data (test 9)', () => {
    let s = runStep(runStep(started()))
    s = reduce(s, { type: 'gate' })
    s = reduce(s, { type: 'stop' })
    const stored = storedSessions([{ id: 'old' }], s)
    expect(stored.map((x) => x.id)).toEqual(['old', s.id])
    expect(JSON.parse(JSON.stringify(stored.at(-1))).steps).toHaveLength(s.steps.length)
    const r = reduce(stored.at(-1) && { ...s }, { type: 'resume-session' })
    expect(r).toMatchObject({ state: 'running' })
    expect(r.steps[r.cursor]).toMatchObject({ id: 'approve-statement', status: 'pending' })
  })

  it('stops to ask at the step and time limits (DF-16)', () => {
    const s = { ...started(), executed: LIMITS.maxSteps }
    expect(overLimit(s)).toMatch(/Continue\?/)
    const p = reduce(s, { type: 'limit', message: 'x' })
    expect(p.pause.reason).toBe('limit')
    const more = reduce(p, { type: 'extend' })
    expect(overLimit(more)).toBeNull()
    expect(overLimit({ ...started(), startedAt: new Date(Date.now() - LIMITS.maxMs - 1000).toISOString() })).toMatch(/an hour/)
  })
})

describe('the Provisional verdict (UA-4, unattended update test 3)', () => {
  const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
  const item = { id: 's', stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 9 }])) } }

  it('unreviewed assumptions make the verdict provisional, with the reason; review makes it final', () => {
    expect(provisional(item)).toBeNull()
    const withA = addAssumptions(item, [
      { id: 'as_goal', text: 'Goal: Decide whether to build (.0 assumed this)', origin: 'assumed', affects: 'analysis', reviewedAt: null },
      { id: 'as_discovery', text: 'Discovery answers: drafted by .0 (.0 drafted this)', origin: 'copilot-draft', affects: 'analysis', reviewedAt: null },
    ])
    expect(provisional(withA)).toMatchObject({ count: 2 })
    expect(provisional(withA).reason).toMatch(/2 assumptions .0 made have not been reviewed \(Goal: Decide whether to build; Discovery answers: drafted by .0\)/)
    expect(verdictText('BUILD', withA)).toMatch(/^BUILD \(provisional/)
    let r = reviewAssumption(withA, 'as_goal', { text: 'Goal: find a niche' })
    expect(r.copilotAssumptions[0]).toMatchObject({ text: 'Goal: find a niche', reviewedBy: 'you' })
    r = reviewAssumption(r, 'as_discovery')
    expect(provisional(r)).toBeNull()
    expect(verdictText('BUILD', r)).toBe('BUILD')
    expect(provisional(reopenAssumption(r, 'as_goal'))).toMatchObject({ count: 1 })
  })

  it('the verdict itself is unchanged: code computes it the same way, assumptions or not', () => {
    const withA = addAssumptions(item, [{ id: 'a', text: 't', origin: 'assumed', affects: 'analysis', reviewedAt: null }])
    expect(computeVerdict(withA)).toEqual(computeVerdict(item))
  })
})

describe('the Do it for me actions in the registry', () => {
  it('create-sprint validates the title and statement, then creates the project through the composer', async () => {
    expect(planAction(null, { action: 'createSprint', args: { title: 'Gym', problemStatement: '' } }).error).toMatch(/Describe the problem/)
    expect(planAction({ id: 'open' }, { action: 'createSprint', args: { title: 'Gym churn', problemStatement: 'x'.repeat(60) } }).error).toMatch(/A project is open/)
    const ok = planAction(null, { action: 'createSprint', args: { title: 'Gym churn', problemStatement: 'Gym owners lose members in the first ninety days and cannot see it coming.' } })
    expect(ok.ok).toBe(true)
    const host = { latest: () => null, env: {}, createSprint: vi.fn(async () => 'vf_new') }
    const r = await applyAction(host, ok.plan)
    expect(r).toMatchObject({ ok: true, sprintId: 'vf_new' })
    expect(host.createSprint).toHaveBeenCalledWith({ title: 'Gym churn', problemStatement: 'Gym owners lose members in the first ninety days and cannot see it coming.', outputs: null })
  })

  it('write-questions and draft-discovery run through the page and undo to the previous text', async () => {
    let item = { id: 's', problemStatement: 'p', followUpQuestions: '', problemDiscovery: 'old answers' }
    const host = {
      latest: () => item, env: {},
      generateQuestions: vi.fn(async () => { item = { ...item, followUpQuestions: 'Q1' }; return { ok: true } }),
      generateDiscovery: vi.fn(async () => { item = { ...item, problemDiscovery: 'new answers' }; return { ok: true } }),
      updateField: vi.fn(async (f, v) => { item = { ...item, [f]: v } }),
    }
    const q = await applyAction(host, planAction(item, { action: 'writeQuestions' }).plan)
    expect(q).toMatchObject({ ok: true, undo: { action: 'restoreEmpty', args: { field: 'followUpQuestions' } } })
    const d = await applyAction(host, planAction(item, { action: 'draftDiscovery', args: { context: 'target user: lifters' } }).plan)
    expect(host.generateDiscovery).toHaveBeenCalledWith('target user: lifters')
    await undoAction(host, d.undo)
    expect(item.problemDiscovery).toBe('old answers')
    expect(planAction({ id: 's', problemStatement: 'p' }, { action: 'draftDiscovery' }).error).toMatch(/questions first/)
    const failing = { ...host, generateQuestions: async () => ({ ok: false, message: 'The model sent back nothing.' }) }
    expect(await applyAction(failing, planAction(item, { action: 'writeQuestions' }).plan)).toMatchObject({ ok: false, message: 'The model sent back nothing.' })
  })

  it('intent-discovery runs through the page, keeps finished exercises when stopped, and undoes to the previous text', async () => {
    let item = { id: 's', problemStatement: 'p', intentDiscovery: '' }
    const host = {
      latest: () => item, env: {},
      generateIntentDiscovery: vi.fn(async () => { item = { ...item, intentDiscovery: '# Intent-Driven Discovery: s\n\n## Ladder' }; return { ok: true, steps: 10, of: 10 } }),
      updateField: vi.fn(async (f, v) => { item = { ...item, [f]: v } }),
    }
    const r = await applyAction(host, planAction(item, { action: 'runIntentDiscovery' }).plan)
    expect(r).toMatchObject({ ok: true, steps: 10, of: 10, undo: { action: 'restoreEmpty', args: { field: 'intentDiscovery' } } })
    await undoAction(host, r.undo)
    expect(item.intentDiscovery).toBe('')
    // Stopped part-way: a failed step (Retry or Skip), the finished exercises kept on the page, still undoable.
    const stopped = { ...host, generateIntentDiscovery: async () => { item = { ...item, intentDiscovery: '# Intent-Driven Discovery: s\n\n## Ladder' }; return { ok: false, stopped: true, steps: 3, of: 10, message: 'Discovery was stopped.' } } }
    const s = await applyAction(stopped, planAction(item, { action: 'runIntentDiscovery' }).plan)
    expect(s).toMatchObject({ ok: false, message: 'Discovery was stopped.', steps: 3, undo: { action: 'restoreEmpty' } })
    expect(item.intentDiscovery).toMatch(/Ladder/)
    expect(planAction({ id: 's', problemStatement: '' }, { action: 'runIntentDiscovery' }).error).toMatch(/problem statement first/)
    expect(planAction(item, { action: 'runIntentDiscovery' }, { generating: 'followUpQuestions' }).error).toMatch(/already being written/)
  })

  it('draft-people drafts personas and journey maps through the page, and undoes as one .0 change', async () => {
    const item = { id: 's', problemStatement: 'p' }
    const host = {
      latest: () => item, env: {},
      draftPeople: vi.fn(async () => ({ ok: true, personas: 3, journeys: 3, problems: [], entryId: 'au_1' })),
      undoAgentChange: vi.fn(async () => ({ ok: true })),
    }
    const r = await applyAction(host, planAction(item, { action: 'draftPeople', args: { journeys: true } }).plan)
    expect(host.draftPeople).toHaveBeenCalledWith({ journeys: true })
    expect(r).toMatchObject({ ok: true, personas: 3, journeys: 3, undo: { action: 'undoAgentChange', args: { entryId: 'au_1' } } })
    expect(r.message).toBe('3 personas, each with an empathy map, and 3 journey maps drafted. They wait for you in Review.')
    await undoAction(host, r.undo)
    expect(host.undoAgentChange).toHaveBeenCalledWith('au_1')
    // Nothing drafted: a failed step that says why (Retry or Skip), nothing to undo.
    const empty = { ...host, draftPeople: async () => ({ ok: false, personas: 0, journeys: 0, problems: ['Personas: The model sent back nothing.'], entryId: null }) }
    expect(await applyAction(empty, planAction(item, { action: 'draftPeople', args: {} }).plan)).toMatchObject({ ok: false, message: 'Personas: The model sent back nothing.', undo: null })
    expect(planAction({ id: 's', problemStatement: '' }, { action: 'draftPeople', args: {} }).error).toMatch(/problem statement first/)
    expect(planAction(item, { action: 'draftPeople', args: {} }, { generating: 'followUpQuestions' }).error).toMatch(/already being written/)
  })

  it('turning web research on stays refused when .0 proposes it (only the gate click does it)', () => {
    expect(planAction({ id: 's' }, { action: 'enableResearch', args: {} })).toEqual({ ok: false, error: NEVER.enableResearch })
  })
})

describe('prompts', () => {
  it('reads the title and statement the model wrote', () => {
    expect(parseStatement('TITLE: Gym progress tracker\nSTATEMENT: Lifters cannot see progress.')).toEqual({ title: 'Gym progress tracker', statement: 'Lifters cannot see progress.' })
    expect(parseStatement('Lifters cannot see progress.')).toEqual({ title: '', statement: 'Lifters cannot see progress.' })
  })
})
