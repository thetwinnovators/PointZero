// Do it for me in the running app, with a mocked model (Copilot update tests
// 6 to 11 and 17; unattended update tests 11 and 15, Watch mode):
// the health and gym example end to end, Esc, interrupts, a failing step,
// the walk-through, and strict trust for a first session.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../../core/storage.js', async (orig) => ({
  ...(await orig()),
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => {
    store.saved.push(structuredClone(it))
    store.items = store.items.some((x) => x.id === it.id) ? store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) : [...store.items, structuredClone(it)]
  }),
}))
const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const runSprint = vi.hoisted(() => vi.fn())
vi.mock('../../core/runner.js', () => ({ runSprint }))

// The framing (stage 1 on its own) runs before the questions (user, 2026-12-04); only full analysis runs ask first.
const fullRuns = () => runSprint.mock.calls.filter((c) => !(c[3]?.only?.length === 1 && c[3].only[0] === 'stage1'))
const model = vi.hoisted(() => ({ statement: null, gate: null, tailor: null }))
vi.mock('../../lib/llm/ollama.js', () => ({
  streamChat: vi.fn(async function* (messages) {
    const sys = messages[0]?.content ?? ''
    if (sys.includes('First decide CLEAR')) { yield model.tailor ?? 'ok'; return }
    if (sys.includes('TITLE:')) {
      if (model.gate) await model.gate
      yield model.statement ?? 'TITLE: Gym progress health tracker\nSTATEMENT: Gym members who lift track workouts in one app and health readings in another, so after every session they copy numbers by hand and still cannot see whether training is improving their health.'
    } else if (sys.includes('problem discovery specialist')) yield '1. What do you track today?\n2. What does it cost you?'
    else if (sys.includes('primary target user')) yield '1. Sets and weights in a notes app.\n2. Ten minutes a session.'
    else yield 'ok'
  }),
}))
vi.mock('../../lib/llm/health.js', () => ({ refreshHealth: vi.fn(async () => ({ state: 'ok', model: 'qwen2.5:7b' })), subscribeHealth: () => () => {}, getHealth: () => null }))
const audit = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('../../core/api.js', () => ({
  auditCopilot: audit, researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
}))
const pdf = vi.hoisted(() => vi.fn(async () => 'report.pdf'))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import CopilotPanel from '../copilot/CopilotPanel.jsx'
import ControlLayer from '../copilot/ControlLayer.jsx'
import { setPanelOpen } from '../../core/copilot/host.js'
import { _resetDoIt, setSpeed } from '../copilot/doitStore.js'
import { pathForDoit } from '../../core/copilot/doitPath.js'
import { buildPath, pathPlanOf } from '../../core/pathBuilder.js'

const veteran = { id: 'old', title: 'Old', problemStatement: 'p', copilotSessions: [1, 2, 3].map((n) => ({ id: `x${n}`, state: 'completed' })) }
const outputs = pathForDoit({}).outputs
const STATEMENT = 'Adults aged 25 to 45 who train three times a week log workouts in one app and sleep in another, so they cannot see whether recovery limits their progress.'
const fresh = () => ({
  id: 'p1', title: 'Training and recovery', problemStatement: STATEMENT, status: 'draft', createdAt: '2026-12-01T10:00:00.000Z',
  pathPlan: pathPlanOf(buildPath(outputs)), desiredOutputs: outputs.map((key) => ({ key })),
  projectContext: { targetUser: { value: 'Adults who train three times a week', origin: 'user', at: '2026-12-01T10:00:00.000Z' } },
})

function app(id = 'p1') {
  return render(
    <MemoryRouter initialEntries={[`/sprints/${id}?phase=define`]}>
      <Routes><Route path="/sprints/:id" element={<SprintWorkspace />} /></Routes>
      <CopilotPanel /><ControlLayer />
    </MemoryRouter>,
  )
}
const panel = () => screen.getByRole('complementary', { name: '.0' })
const inPanel = () => within(panel())
const T = { timeout: 8000 }
const item = () => store.items.find((x) => x.id === 'p1')

async function say(text) {
  await screen.findByRole('heading', { name: 'Training and recovery' }, T)
  act(() => { setPanelOpen(true) })
  const box = await inPanel().findByPlaceholderText('Ask, or type / for commands')
  fireEvent.change(box, { target: { value: text } })
  fireEvent.click(inPanel().getByRole('button', { name: 'Send' }))
}

beforeEach(() => {
  store.items = [structuredClone(veteran), fresh()]; store.saved = []
  audit.mockClear(); pdf.mockClear(); runSprint.mockReset()
  model.statement = null; model.gate = null; model.tailor = null
  runSprint.mockImplementation(async (it, _p, _s, opts) => {
    await new Promise((r) => setTimeout(r, 200))
    const only = opts?.only
    const made = { stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {}, stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 7 }])) } }
    store.items = store.items.map((x) => (x.id === it.id ? {
      ...x, status: 'complete', ...Object.fromEntries(Object.entries(made).filter(([k]) => !only || only.includes(k))),
      stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
    } : x))
  })
  act(() => { _resetDoIt(); setSpeed('instant'); setPanelOpen(false) })
})

describe('"do it for me" in an open project takes over the rest of it', () => {
  it('shows a plan of only what is still to do, and works through it with its gates', async () => {
    app()
    await say('do it for me')
    // Code answers, never the model's own plan; the one thing it does not know is asked.
    await inPanel().findByText(/I can take over the rest of this project while you watch/, {}, T)
    expect(inPanel().queryByText(/Improve the Problem Statement/)).toBeNull()
    await inPanel().findByText('May I search the web for recent sources?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'No' }))
    fireEvent.click(await inPanel().findByRole('button', { name: 'Continue' }))

    const plan = await inPanel().findByRole('region', { name: 'Plan: finish this project' }, T)
    expect(plan.querySelectorAll('ol > li')).toHaveLength(7)
    expect(plan.textContent).toMatch(/1\. Write the discovery questions.*2\. Draft answers to the questions.*3\. Approve the drafted answers.*4\. Run Intent-driven discovery.*5\. Run the analysis \(6 stages\).*6\. Explain the score and the verdict.*7\. Make the PDF report/)
    expect(plan.textContent).not.toMatch(/Create the project|Approve the path|Draft the title|Approve the problem statement/)
    expect(plan.textContent).toMatch(/on your saved path\. .0 follows it and does not change it/)
    expect(inPanel().getByRole('radio', { name: /Run unattended/ }).checked).toBe(true)   // the default (user, 2026-12-18)
    fireEvent.click(inPanel().getByRole('radio', { name: /Watch me/ }))
    await waitFor(() => expect(inPanel().getByRole('button', { name: 'Start' }).disabled).toBe(false))
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))

    // Questions and answers are written on this project; the answers wait for you.
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    expect(item().followUpQuestions).toMatch(/What do you track today/)
    expect(item().problemDiscovery).toMatch(/Sets and weights/)
    expect(fullRuns()).toHaveLength(0)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    await inPanel().findByText('Start the analysis (6 stages)?', {}, T)
    expect(item().intentDiscovery).toMatch(/^# Intent-Driven Discovery/)             // run before the analysis, which reads it
    expect(fullRuns()).toHaveLength(0)                                      // the model run always asks
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    await inPanel().findByText('Make the PDF report?', {}, { timeout: 15000 })
    expect(fullRuns()).toHaveLength(1)
    expect(inPanel().getByText(/The verdict is (VALIDATE|BUILD|PARK|DROP)\. PointZero's reason:/)).toBeTruthy()
    fireEvent.click(inPanel().getByRole('button', { name: 'Skip' }))
    await inPanel().findByText('Done', { selector: 'h3' }, T)

    const p = item()
    expect({ ...p.pathPlan, approvedAt: null, history: null }).toEqual({ ...fresh().pathPlan, approvedAt: null, history: null })   // the path is not changed
    expect(p.pathPlan.history).toHaveLength(1)
    expect(p.verdict ?? null).toBeNull()                                          // Copilot never writes the verdict
    expect(p.copilotSessions.at(-1)).toMatchObject({ task: 'task.continue-project', state: 'completed', sprintId: 'p1' })
    expect(p.copilotAssumptions.map((a) => a.id)).toEqual(expect.arrayContaining(['as_discovery']))
    const actions = audit.mock.calls.map(([e]) => `${e.action} ${e.outcome}`)
    expect(actions).toEqual(expect.arrayContaining(['doit.start requested', 'writeQuestions applied', 'draftDiscovery applied', 'doit.approve-discovery approved', 'runIntentDiscovery applied', 'retryStage applied', 'doit.export-report skipped']))   // the framing ran with the questions, so only the stages still to do run
    expect(actions).not.toContain('createSprint applied')
  }, 40_000)

  it('part-way through: only the stages still to do run, and nothing done is asked about again', async () => {
    store.items = [structuredClone(veteran), {
      ...fresh(), followUpQuestions: '1. What do you track?', problemDiscovery: '1. Sets and sleep.', status: 'partial',
      stage1: { who: 'Adults who train' }, stage2: [{ pain: 'No view of recovery' }], stage3: [{ name: 'One log' }],
      stageErrors: { stage1: null, stage2: null, stage3: null, stage4: 'parse-failed', stage5: 'not-run', stage6: 'not-run' },
      researchSettings: { enabled: false }, projectContext: { webResearch: { value: 'No', origin: 'user' } },
    }]
    app()
    await say('Can you take over?')
    const plan = await inPanel().findByRole('region', { name: 'Plan: finish this project' }, T)
    expect(inPanel().queryByText('May I search the web for recent sources?')).toBeNull()   // already known
    expect(plan.textContent).toMatch(/1\. Run Intent-driven discovery.*2\. Run the 3 stages still to do.*3\. Explain the score and the verdict.*4\. Make the PDF report/)
    expect(plan.textContent).not.toMatch(/discovery questions|Draft answers|Approve the drafted answers/)
    expect(inPanel().getByRole('radio', { name: /Run unattended/ }).checked).toBe(true)   // the default (user, 2026-12-18)
    fireEvent.click(inPanel().getByRole('radio', { name: /Watch me/ }))
    await waitFor(() => expect(inPanel().getByRole('button', { name: 'Start' }).disabled).toBe(false))
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    await inPanel().findByText('Start the analysis (3 stages)?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Make the PDF report?', {}, { timeout: 15000 })
    expect(fullRuns()).toHaveLength(1)
    expect(fullRuns()[0][3]).toEqual({ only: ['stage4', 'stage5', 'stage6'] })
    expect(item().stage1).toEqual({ who: 'Adults who train' })                    // kept
  }, 40_000)

  it('a project with nothing left says so and starts nothing', async () => {
    store.items = [structuredClone(veteran), { ...fresh(), followUpQuestions: '1. What do you track?', pathPlan: pathPlanOf(buildPath(['interviewGuide'])), desiredOutputs: [{ key: 'interviewGuide' }] }]
    app()
    await say('finish this project')
    await inPanel().findByText(/Nothing is left on this project's path that I can do/, {}, T)
    expect(inPanel().queryByRole('region', { name: 'Plan: finish this project' })).toBeNull()
  }, 20_000)
})
