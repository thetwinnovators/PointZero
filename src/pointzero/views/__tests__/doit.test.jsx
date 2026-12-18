// Do it for me in the running app, with a mocked model (Copilot update tests
// 6 to 11 and 17; unattended update tests 11 and 15, Watch mode):
// the health and gym example end to end, Esc, interrupts, a failing step,
// the walk-through, and strict trust for a first session.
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
const model = vi.hoisted(() => ({ statement: null, gate: null, tailor: null }))
const NO_CHANGE = vi.hoisted(() => '{"clear":false,"fit":[],"probe":[]}')   // the model fits nothing and adds no problem questions
vi.mock('../../lib/llm/ollama.js', () => ({
  streamChat: vi.fn(async function* (messages) {
    const sys = messages[0]?.content ?? ''
    if (sys.includes('First decide CLEAR')) { yield model.tailor ?? NO_CHANGE; return }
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
vi.mock('../sprint/downloads.js', () => ({ downloadSprintPdf: pdf, fileName: () => 'f', saveBlob: () => {} }))

import HomeView from '../home/HomeView.jsx'
import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import CopilotPanel from '../copilot/CopilotPanel.jsx'
import ControlLayer from '../copilot/ControlLayer.jsx'
import { setPanelOpen } from '../../core/copilot/host.js'
import { _resetDoIt, setSpeed, getDoIt } from '../copilot/doitStore.js'
import { bankProbes } from '../../core/copilot/tailorQuestions.js'
import { DISCOVERY_BANK } from '../../core/discoveryBank.js'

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
const banner = () => screen.queryByText('.0 is in control. Press Esc to stop.')
const T = { timeout: 8000 }

async function askDoIt(statement = HEALTH) {
  fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: statement } })
  fireEvent.click(screen.getByRole('button', { name: /Do it for me/ }))
  await screen.findByRole('complementary', { name: '.0' })
}
async function answerHealthQuestions({ web = 'No' } = {}) {
  await inPanel().findByText('Who is the primary user?')
  // One question at a time: each choice moves on to the next by itself.
  for (const o of ['Gym members who lift', 'Decide whether to build', 'English-speaking markets', web]) fireEvent.click(await inPanel().findByRole('button', { name: o }))
  fireEvent.click(await inPanel().findByRole('button', { name: 'Continue' }))
  await inPanel().findByText('Plan: start a research project')
  await waitFor(() => expect(inPanel().getByRole('button', { name: 'Start' }).disabled).toBe(false))
}

beforeEach(() => {
  store.items = [structuredClone(veteran)]; store.saved = []
  audit.mockClear(); pdf.mockClear(); runSprint.mockReset()
  model.statement = null; model.gate = null; model.tailor = null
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

describe('Do it for me: questions fitted to the request (user, 2026-12-02)', () => {
  it('asks the fitted questions, the problem question first', async () => {
    model.tailor = JSON.stringify({ clear: false,
      fit: [{ id: 'targetUser', question: 'Who tracks both lifting and health readings?', why: 'It decides whose routine we study.', options: ['Strength athletes', 'People with a heart condition', 'Personal trainers'] }],
      probe: [{ question: 'What do they do today to see whether training helps their health?', why: 'Shows the workaround.', options: ['Two apps and a spreadsheet', 'Nothing', 'Ask their doctor'] }] })
    app()
    await askDoIt()
    await inPanel().findByText('What do they do today to see whether training helps their health?')
    expect(inPanel().queryByRole('button', { name: 'Let .0 assume' })).toBeNull()
    fireEvent.click(inPanel().getByRole('button', { name: 'Two apps and a spreadsheet' }))
    await inPanel().findByText('Who tracks both lifting and health readings?')
    expect(inPanel().getByRole('button', { name: 'Strength athletes' })).toBeTruthy()
  })

  it('without a usable answer from the model, asks a question from the discovery bank, curated for the request (user, 2026-12-18)', async () => {
    model.tailor = 'not json'
    app()
    await askDoIt()
    // One problem question fits beside the four declared ones: a bank question, as written, answered in your words.
    expect(bankProbes(HEALTH, [{ id: 'targetUser' }, { id: 'goal' }, { id: 'geography' }, { id: 'webResearch' }])).toHaveLength(1)
    await waitFor(() => expect(DISCOVERY_BANK.some((q) => panel().textContent.includes(q.text))).toBe(true), T)
    expect(inPanel().getByLabelText('Your answer')).toBeTruthy()
    expect(inPanel().queryByRole('button', { name: 'Let .0 assume' })).toBeNull()
  })

  it('asks nothing when the request is clear, and lists what it read as assumptions', async () => {
    model.tailor = JSON.stringify({ clear: true, fit: [{ id: 'targetUser', question: 'Who has it?', options: ['Gym members who lift', 'Coaches'], answer: 'Gym members who lift' }], probe: [] })
    app()
    await askDoIt()
    await inPanel().findByText('Plan: start a research project')
    expect(inPanel().queryByText('A few questions before I plan this')).toBeNull()
    const plan = inPanel().getByRole('region', { name: 'Plan: start a research project' })
    expect(plan.textContent).toMatch(/did not ask any questions/)
    expect(plan.textContent).toContain("Primary user: Gym members who lift (.0 assumed this)")
  })
})

describe('Do it for me with a statement already written (user, 2026-12-02)', () => {
  it('keeps your statement: it is not asked for, drafted or put up for approval', async () => {
    const mine = 'Gym members who lift log sets in one app and blood pressure in another, so they cannot see whether training helps their health.'
    app()
    await askDoIt(mine)
    await inPanel().findByText('Who is the primary user?')
    expect(inPanel().queryByText(/What problem should the project look at/)).toBeNull()
    for (const o of ['Gym members who lift', 'Decide whether to build', 'English-speaking markets', 'No']) fireEvent.click(await inPanel().findByRole('button', { name: o }))
    fireEvent.click(await inPanel().findByRole('button', { name: 'Continue' }))
    const plan = await inPanel().findByRole('region', { name: 'Plan: start a research project' })
    expect(plan.textContent).toMatch(/Use your problem statement/)
    expect(plan.textContent).not.toMatch(/Approve the problem statement/)
    expect(screen.getByLabelText(/In your own words/).value).toBe(mine)
  })
})

describe('Do it for me: the health and gym example (test 17)', () => {
  it('asks only what it needs, plans, works through the gates you approve, and ends with a summary', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    const plan = inPanel().getByRole('region', { name: 'Plan: start a research project' })
    expect(plan.textContent).toMatch(/Run the analysis \(6 stages\)/)
    expect(plan.textContent).toMatch(/Approve the path/)                          // CP-15: the path is a gate
    expect(plan.textContent).toMatch(/Path.*Idea scorecard and verdict.*You approve it before the project is created/)
    expect(plan.textContent).not.toMatch(/Search the web/)                       // web research: No
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    expect(banner()).toBeTruthy()                                                // DF-2

    // Gate 1: the problem statement, typed into the composer, waits for you.
    await inPanel().findByText('Approve this problem statement?', {}, T)
    expect(screen.getByLabelText(/In your own words/).value).toMatch(/^Gym members who lift track workouts/)
    expect(store.saved.some((x) => x.id !== 'old')).toBe(false)                  // nothing created before approval
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    // Gate 2 (CP-15): the path. Still nothing created.
    await inPanel().findByText('Approve this path?', {}, T)
    expect(inPanel().getByText(/1\. Problem framing;.*Feasibility matrix \(needed by another output\)/)).toBeTruthy()
    expect(store.saved.some((x) => x.id !== 'old')).toBe(false)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    // The sprint is created and opened; questions and answers are written.
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    const id = store.items.find((x) => x.id !== 'old').id
    expect(screen.getByTestId('where').textContent).toBe(`/sprints/${id}?phase=research`)
    expect(store.items.find((x) => x.id === id).problemDiscovery).toMatch(/^> Drafted by .0 from your answers/)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    // Gate 4: the analysis.
    await inPanel().findByText('Start the analysis (6 stages)?', {}, T)
    expect(fullRuns()).toHaveLength(0)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    // The verdict is explained from code; then Gate 3: the report.
    await inPanel().findByText('Make the PDF report?', {}, { timeout: 15000 })
    expect(fullRuns()).toHaveLength(1)
    expect(inPanel().getByText(/The verdict is (VALIDATE|BUILD|PARK|DROP)\. PointZero's reason:/)).toBeTruthy()
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    await inPanel().findByText('Done', { selector: 'h3' }, T)
    expect(pdf).toHaveBeenCalledTimes(1)
    expect(banner()).toBeNull()                                                  // control released

    const item = store.items.find((x) => x.id === id)
    expect(item.pathPlan).toMatchObject({ version: 1, approvedBy: 'you', verdict: true })                       // the approved path is saved
    expect(item.pathPlan.steps.map((s) => s.key)).toEqual(['framing', 'painMap', 'concepts', 'feasibility', 'scorecard', 'evidence', 'summary'])
    expect(item.desiredOutputs.map((o) => o.key)).toEqual(['framing', 'painMap', 'concepts', 'scorecard', 'evidence', 'summary'])
    expect(item.projectContext.targetUser).toMatchObject({ value: 'Gym members who lift', origin: 'user' })      // CF-9
    expect(item.copilotAssumptions.map((a) => [a.id, a.origin, a.reviewedAt])).toEqual([['as_discovery', 'copilot-draft', null]])
    expect(item.copilotSessions.at(-1)).toMatchObject({ state: 'completed' })                                    // DF-11
    expect(item.copilotSessions.at(-1).steps.find((s) => s.id === 'run-analysis')).toMatchObject({ status: 'done', approvedBy: 'user' })
    expect(item.verdict ?? null).toBeNull()                                                                       // Copilot never wrote it
    expect(screen.getByText('Provisional')).toBeTruthy()                                                          // UA-4, in the header
    const actions = audit.mock.calls.map(([e]) => `${e.action} ${e.outcome}`)
    expect(actions).toEqual(expect.arrayContaining(['doit.approve-statement approved', 'doit.approve-path approved', 'createSprint applied', 'writeQuestions applied', 'draftDiscovery applied', 'retryStage applied', 'exportPdf applied', 'doit.export-report done']))   // the framing ran with the questions
  }, 40_000)
})

describe('Do it for me with web research (§4.5 steps 7 and 8)', () => {
  it('turns research on only after you approve; then waits for you to confirm sources, which it never does itself', async () => {
    const api = await import('../../core/api.js')
    api.startResearch.mockImplementation(async (id) => {
      store.items = store.items.map((x) => (x.id === id ? { ...x, researchRuns: [...(x.researchRuns ?? []), { id: 'r1', status: 'complete' }] } : x))
      return {}
    })
    app()
    await askDoIt()
    await answerHealthQuestions({ web: 'Yes' })
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    for (const gate of ['Approve this problem statement?', 'Approve this path?', 'Approve the drafted answers?', 'Start the analysis (6 stages)?']) {
      await inPanel().findByText(gate, {}, { timeout: 15000 })
      fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    }
    await inPanel().findByText('Search the web for this project?', {}, { timeout: 15000 })
    const id = store.items.find((x) => x.id !== 'old').id
    expect(store.items.find((x) => x.id === id).researchSettings?.enabled ?? false).toBe(false)     // still off until you approve
    expect(inPanel().getByText(/Your queries leave this computer/)).toBeTruthy()
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    await inPanel().findByRole('region', { name: 'Your turn: confirm the sources you trust' }, { timeout: 15000 })
    expect(store.items.find((x) => x.id === id).researchSettings.enabled).toBe(true)
    expect(api.startResearch).toHaveBeenCalledTimes(1)
    expect(audit.mock.calls.map(([e]) => e)).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'enableResearch', detail: 'approved by you at the web research decision point' })]))
    fireEvent.click(inPanel().getByRole('button', { name: 'Done' }))
    await inPanel().findByText('Make the PDF report?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Skip' }))
    await inPanel().findByText('Done', { selector: 'h3' }, T)
    expect(inPanel().getByText('Skipped (1)')).toBeTruthy()
  }, 60_000)
})

describe('stopping, pausing, errors (tests 7, 8, 11)', () => {
  it('Esc at a gate stops at once: no project created, glow and banner gone, a summary shown', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    await inPanel().findByText('Approve this problem statement?', {}, T)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await inPanel().findByText('Do it for me stopped', {}, T)
    expect(inPanel().getByText(/You pressed Esc/)).toBeTruthy()
    expect(banner()).toBeNull()
    expect(store.saved.filter((x) => x.id !== 'old')).toEqual([])
    expect(inPanel().getByText('Done (2)')).toBeTruthy()
    expect(inPanel().getByText('Not done (10)')).toBeTruthy()
  }, 20_000)

  it('using the page while .0 works pauses it, and the keystroke never reaches the page (DF-7, DF-8)', async () => {
    let release
    model.gate = new Promise((r) => { release = r })
    app()
    await askDoIt()
    await answerHealthQuestions()
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(getDoIt().session.steps[1].status).toBe('running'), T)     // drafting the statement
    const field = screen.getByLabelText(/In your own words/)
    const delivered = fireEvent.keyDown(field, { key: 'x' })
    expect(delivered).toBe(false)                                                           // prevented
    await inPanel().findByText('.0 paused')
    expect(inPanel().getByText(/Nothing you typed reached the page/)).toBeTruthy()
    await act(async () => { release() })
    await waitFor(() => expect(getDoIt().session.steps[1].status).toBe('done'), T)        // the step's write is kept
    expect(getDoIt().session.state).toBe('paused')
    fireEvent.click(inPanel().getByRole('button', { name: 'Resume' }))
    await inPanel().findByText('Approve this problem statement?', {}, T)
  }, 20_000)

  it('a step that fails pauses with the cause and the fix, and Retry carries on (DF-10)', async () => {
    model.statement = ''
    app()
    await askDoIt()
    await answerHealthQuestions()
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    await inPanel().findByText('A step did not work', {}, T)
    expect(inPanel().getByText('The model returned nothing.')).toBeTruthy()
    expect(inPanel().getByText(/What to do: Pick a non-thinking model/)).toBeTruthy()
    model.statement = null
    fireEvent.click(inPanel().getByRole('button', { name: 'Retry' }))
    await inPanel().findByText('Approve this problem statement?', {}, T)
  }, 20_000)
})

describe('walk-through and trust', () => {
  it('Walk me through it changes nothing (DF-17)', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    fireEvent.click(inPanel().getByRole('button', { name: 'Walk me through it' }))
    expect(screen.getByText(/.0 is showing you how; nothing will change/)).toBeTruthy()
    await inPanel().findByText('Walk-through finished', {}, { timeout: 30000 })
    expect(store.saved).toEqual([])
    expect(screen.getByLabelText(/In your own words/).value).toBe(HEALTH)
    expect(fullRuns()).toHaveLength(0)
  }, 40_000)

  it('your edit at the decision card is saved as "AI, edited by you", not as the AI\'s (Phase 5e fix)', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    await inPanel().findByText('Approve this problem statement?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Edit' }))
    fireEvent.change(inPanel().getByLabelText('Problem statement'), { target: { value: 'Gym members who lift cannot see, in one place, whether their training is improving their blood pressure and resting heart rate.' } })
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Approve this path?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    const made = store.items.find((x) => x.id !== 'old')
    expect(made.problemStatement).toMatch(/^Gym members who lift cannot see, in one place/)
    expect(made.provenance.problemStatement.by).toBe('ai-edited')
    expect(made.provenance.title.by).toBe('ai')                                   // the title was not edited
    act(() => { getDoIt(); })
  }, 20_000)

  it('"Ask only for risky steps" lets the problem statement go ahead for review, still asks before the analysis, and offers a replay', async () => {
    localStorage.setItem('pz_copilot_trust', 'risky')
    try {
      app()
      await askDoIt()
      await answerHealthQuestions()
      expect(inPanel().getByText(/I ask only for risky steps/)).toBeTruthy()
      expect(inPanel().getAllByText(/Goes ahead as a provisional draft/)).toHaveLength(2)
      fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
      // Both soft approvals go ahead; the path (CP-15) and the analysis are hard gates and still ask.
      await inPanel().findByText('Approve this path?', {}, { timeout: 15000 })
      expect(inPanel().queryByText('Approve this problem statement?')).toBeNull()
      fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
      await inPanel().findByText('Start the analysis (6 stages)?', {}, { timeout: 15000 })
      const made = store.items.find((x) => x.id !== 'old')
      expect((made.reviewItems ?? []).some((r) => r.kind === 'provisional' && r.target === 'problemStatement')).toBe(true)
      // Skipping the analysis also skips what depends on it, so the run ends here.
      fireEvent.click(inPanel().getByRole('button', { name: 'Skip' }))
      await inPanel().findByRole('button', { name: 'Replay as a guided tour' }, { timeout: 15000 })
    } finally { localStorage.removeItem('pz_copilot_trust') }
  }, 30_000)

  it('in the first three sessions .0 asks before every step', async () => {
    store.items = []
    app()
    await askDoIt()
    await answerHealthQuestions()
    expect(inPanel().getByText(/I ask before every step in your first three runs/)).toBeTruthy()
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    await inPanel().findByText('Next: Open New project', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Continue' }))
    await inPanel().findByText('Next: Draft the title and problem statement', {}, T)
  }, 20_000)

  it('the problem is asked when the request does not say it, and "Just start" assumes the rest', async () => {
    app()
    fireEvent.click(screen.getByRole('button', { name: /Do it for me/ }))
    await inPanel().findByText(/What problem should the project look at/)
    expect(inPanel().getByText('Question 1 of 5')).toBeTruthy()                                 // one at a time
    expect(inPanel().queryByRole('button', { name: 'Let .0 assume' })).toBeNull()          // never for the problem
    expect(inPanel().getByRole('button', { name: 'Next' }).disabled).toBe(true)                // it must be answered
    fireEvent.change(inPanel().getByLabelText('Your answer'), { target: { value: 'Lifters cannot see whether training improves their health' } })
    fireEvent.click(inPanel().getByRole('button', { name: 'Next' }))
    expect(await inPanel().findByText('Question 2 of 5')).toBeTruthy()
    expect(inPanel().getByRole('button', { name: 'Let .0 assume' })).toBeTruthy()
    fireEvent.click(inPanel().getByRole('button', { name: 'Back' }))
    expect(await inPanel().findByText('Question 1 of 5')).toBeTruthy()
    expect(inPanel().getByLabelText('Your answer').value).toMatch(/^Lifters cannot see/)       // kept
    fireEvent.click(inPanel().getByRole('button', { name: 'Just start' }))
    const plan = await inPanel().findByRole('region', { name: 'Plan: start a research project' })
    expect(plan.textContent).toMatch(/Primary user: Individual consumers \(.0 assumed this\)/)
    expect(plan.textContent).toMatch(/Web research: No \(.0 assumed this\)/)
  }, 20_000)
})

describe('working together (user, 2026-12-02)', () => {
  it('moving the mouse never pauses .0; at a later gate you edit what it wrote, and it continues from your version', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    fireEvent.click(inPanel().getByRole('button', { name: 'Start' }))
    for (let i = 0; i < 20; i++) fireEvent.mouseMove(document.body, { movementX: 80, movementY: 80 })
    await inPanel().findByText('Approve this problem statement?', {}, T)
    expect(getDoIt().session.pause ?? null).toBeNull()
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Approve this path?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Start the analysis (6 stages)?', {}, T)
    // The analysis gate lists what Copilot wrote earlier, editable.
    expect(inPanel().getByText('What .0 has written so far')).toBeTruthy()
    fireEvent.click(inPanel().getByRole('button', { name: 'Edit' }))
    const mine = '1. How often do you check your blood pressure?\n2. What would make you trust a reading?'
    fireEvent.change(inPanel().getByLabelText('Follow-up questions'), { target: { value: mine } })
    fireEvent.click(inPanel().getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(getDoIt().session.steps.find((x) => x.id === 'run-analysis').status).toBe('skipped'), T)
    const made = store.items.find((x) => x.id !== 'old')
    expect(made.followUpQuestions).toBe(mine)                                     // saved before Copilot moved on
    expect(made.provenance.followUpQuestions.by).toBe('ai-edited')
    expect(fullRuns()).toHaveLength(0)
    expect(audit.mock.calls.map(([e]) => `${e.action} ${e.outcome}`)).toContain('doit.run-analysis edited')
    // Let the run end, so it does not carry on into the next test.
    await inPanel().findByRole('button', { name: 'Replay as a guided tour' }, { timeout: 15000 })
  }, 30_000)
})
