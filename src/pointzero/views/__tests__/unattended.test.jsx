// Unattended Do it for me in the running app, with a mocked model (unattended
// update test 15 and §2.3): what you pre-authorize runs, provisional drafts are
// queued for review, the report waits for you, the run ends Waiting for you,
// and approving a decision in Review continues it, watched.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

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
const model = vi.hoisted(() => ({ statement: null, gate: null }))
vi.mock('../../lib/llm/ollama.js', () => ({
  streamChat: vi.fn(async function* (messages) {
    const sys = messages[0]?.content ?? ''
    if (sys.includes('TITLE:')) {
      if (model.gate) await model.gate
      yield model.statement ?? 'TITLE: Gym progress health tracker\nSTATEMENT: Gym members who lift track workouts in one app and health readings in another, so after every session they copy numbers by hand and still cannot see whether training is improving their health.'
    } else if (sys.includes('problem discovery specialist')) yield '1. What do you track today?\n2. What does it cost you?'
    else if (sys.includes('primary target user')) yield '1. Sets and weights in a notes app.\n2. Ten minutes a session.'
    else if (sys.includes('First decide CLEAR')) yield '{"clear":false,"fit":[],"probe":[]}'   // fits nothing, adds no problem questions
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
// Saving the PDF clicks a temporary download link, as views/sprint/downloads.js does: that is
// the app, not you, so it must neither pause Copilot nor be blocked.
const pdf = vi.hoisted(() => vi.fn(async () => { const a = document.createElement('a'); a.href = '#report'; a.download = 'report.pdf'; document.body.appendChild(a); a.click(); a.remove(); return 'report.pdf' }))
vi.mock('../sprint/downloads.js', () => ({ downloadSprintPdf: pdf, fileName: () => 'f', saveBlob: () => {} }))

import HomeView from '../home/HomeView.jsx'
import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import CopilotPanel from '../copilot/CopilotPanel.jsx'
import ControlLayer from '../copilot/ControlLayer.jsx'
import { setPanelOpen } from '../../core/copilot/host.js'
import { _resetDoIt, setSpeed } from '../copilot/doitStore.js'

const HEALTH = 'Start a PointZero research about creating a solution for a health monitoring app that also tracks gym progress.'
const veteran = { id: 'old', title: 'Old', problemStatement: 'p', copilotSessions: [1, 2, 3].map((n) => ({ id: `x${n}`, state: 'completed' })) }

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
function app() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<HomeView />} />
        <Route path="/sprints/:id" element={<SprintWorkspace />} />
      </Routes>
      <CopilotPanel /><ControlLayer /><Where />
    </MemoryRouter>,
  )
}
const panel = () => screen.getByRole('complementary', { name: '.0' })
const inPanel = () => within(panel())
const T = { timeout: 8000 }

async function askDoIt(statement = HEALTH) {
  fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: statement } })
  fireEvent.click(screen.getByRole('button', { name: /Let \.0 do it for me/ }))
  await screen.findByRole('complementary', { name: '.0' })
}
/** Skip .0's discovery-bank questions (one each for what, who, when, where, why or how), which come first. */
async function pastBank(until = 'Who is the primary user?') {
  await inPanel().findByText(/^Question \d+ of \d+$/, {}, T)
  for (let n = 0; n < 6 && !inPanel().queryByText(until); n++) {
    const at = inPanel().getByText(/^Question \d+ of \d+$/).textContent
    fireEvent.click(inPanel().getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(inPanel().getByText(/^Question \d+ of \d+$/).textContent).not.toBe(at), T)
  }
}
async function answerHealthQuestions({ web = 'No' } = {}) {
  await pastBank()
  await inPanel().findByText('Who is the primary user?')
  // One question at a time: each choice moves on to the next by itself.
  for (const o of ['Gym members who lift', 'Decide whether to build', 'English-speaking markets', web]) fireEvent.click(await inPanel().findByRole('button', { name: o }))
  // Create project & continue (user, 2026-12-18): the project is made, its outcomes shown, and .0 waits to resume.
  fireEvent.click(await inPanel().findByRole('button', { name: 'Create project & continue' }))
  await inPanel().findByText('Resume: what .0 does next', {}, T)
  await waitFor(() => expect(inPanel().getByRole('button', { name: 'Resume unattended' }).disabled).toBe(false))
}

beforeEach(() => {
  store.items = [structuredClone(veteran)]; store.saved = []
  audit.mockClear(); pdf.mockClear(); runSprint.mockReset()
  model.statement = null; model.gate = null
  runSprint.mockImplementation(async (item, _p, _s, opts) => {
    await new Promise((r) => setTimeout(r, 250))
    const only = opts?.only
    const made = { stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {}, stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 7 }])) } }
    store.items = store.items.map((x) => (x.id === item.id ? {
      ...x, ...(only ? {} : { status: 'complete' }), ...Object.fromEntries(Object.entries(made).filter(([k]) => !only || only.includes(k))),
      stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
    } : x))
  })
  act(() => { _resetDoIt(); setSpeed('instant'); setPanelOpen(false) })
})

describe('an unattended run (unattended update test 15, Unattended mode)', () => {
  it('runs what you pre-authorized, queues the rest, ends Waiting for you; approving the decision in Review carries on, watched', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    // Run unattended is the default at the resume point (user, 2026-12-18).
    expect(inPanel().getByRole('radio', { name: /Run unattended/ }).checked).toBe(true)
    expect(inPanel().getByText(/Keep this window open and your computer awake/)).toBeTruthy()
    expect(inPanel().getByRole('checkbox', { name: /Run the analysis \(6 stages\) with qwen2.5:7b/ }).checked).toBe(true)
    expect(inPanel().queryByRole('checkbox', { name: /Use this path/ })).toBeNull()   // the project and its path exist already
    expect(inPanel().getByText(/Always waits for you: confirming sources, and making the report/)).toBeTruthy()
    fireEvent.click(inPanel().getByRole('button', { name: 'Resume unattended' }))
    expect(screen.getByText(/.0 is running unattended\. Keep this window open/)).toBeTruthy()

    // No decision cards: it runs to the end on its own.
    await inPanel().findByText('Waiting for you', { selector: 'h3' }, { timeout: 20000 })
    expect(inPanel().queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(inPanel().getByText(/Decisions waiting for you: Make the PDF report/)).toBeTruthy()
    expect(fullRuns()).toHaveLength(1)
    expect(pdf).not.toHaveBeenCalled()                                          // the report always waits

    const sprint = store.items.find((x) => x.id !== 'old')
    // The sprint has Copilot's draft, not the request (with no pause between steps,
    // the next step must still see what the previous one wrote).
    expect(sprint.title).toBe('Gym progress health tracker')
    expect(sprint.problemStatement).toMatch(/^Gym members who lift track workouts in one app/)
    const items = Object.fromEntries((sprint.reviewItems ?? []).map((r) => [r.kind === 'stage' ? r.target : r.kind, r.group]))
    expect(items).toMatchObject({ provisional: 'provisional', decision: 'decision', stage1: 'content', stage5: 'content', stage6: 'content' })
    expect(sprint.copilotSessions.at(-1)).toMatchObject({ mode: 'unattended', state: 'waiting', preAuthorization: { allow: ['start-run'], research: false } })
    expect(sprint.copilotSessions.at(-1).steps.find((s) => s.id === 'approve-statement')).toMatchObject({ approvedBy: 'provisional' })
    expect(sprint.copilotAssumptions.map((a) => a.id)).toEqual(['as_discovery'])
    const acts = audit.mock.calls.map(([e]) => `${e.action} ${e.outcome}`)
    expect(acts).toEqual(expect.arrayContaining(['doit.approve-statement provisional', 'doit.approve-path approved', 'doit.run-analysis approved', 'doit.export-report queued']))

    // Review: the decision is there; approving it continues the run, watched.
    fireEvent.click(inPanel().getByRole('link', { name: 'Open Review' }))
    await screen.findByRole('navigation', { name: 'Items to review' }, T)
    fireEvent.click(screen.getByRole('button', { name: 'Make the PDF report?' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Approve and continue' }))
    await waitFor(() => expect(pdf).toHaveBeenCalledTimes(1), { timeout: 15000 })
    await inPanel().findByText('Done', { selector: 'h3' }, T)
    expect(store.items.find((x) => x.id === sprint.id).reviewItems.find((r) => r.kind === 'decision').state).toBe('approved')
  }, 60_000)

  it('with the analysis not allowed, it queues it and what needs it; Continue, watched asks you as usual', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    fireEvent.click(inPanel().getByRole('checkbox', { name: /Run the analysis \(6 stages\)/ }))
    fireEvent.click(inPanel().getByRole('button', { name: 'Resume unattended' }))
    await inPanel().findByText('Waiting for you', { selector: 'h3' }, { timeout: 20000 })
    expect(fullRuns()).toHaveLength(0)
    const sprint = store.items.find((x) => x.id !== 'old')
    expect(sprint.copilotSessions.at(-1).steps.find((x) => x.id === 'run-analysis').status).toBe('queued')
    fireEvent.click(inPanel().getByRole('button', { name: 'Continue, watched' }))
    await inPanel().findByText('Start the analysis (6 stages)?', {}, T)               // asks you as usual now
  }, 40_000)
})
