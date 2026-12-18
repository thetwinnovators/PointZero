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
const files = vi.hoisted(() => ({ list: [] }))
vi.mock('../../core/api.js', () => ({
  auditCopilot: audit, researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: files.list })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })),
  uploadAttachment: vi.fn(async (sprintId, { name, permission }) => { files.list.push({ id: `at_${files.list.length + 1}xxxxxxxx`, sprintId, name, ext: 'md', size: 20, status: 'ready', permission, readable: true, notes: permission === 'read' ? 'Notes.' : null, passages: 1 }); return { attachment: files.list.at(-1) } }), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
}))
const pdf = vi.hoisted(() => vi.fn(async () => 'report.pdf'))
vi.mock('../sprint/downloads.js', () => ({ downloadSprintPdf: pdf, fileName: () => 'f', saveBlob: () => {} }))

import HomeView from '../home/HomeView.jsx'
import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import CopilotPanel from '../copilot/CopilotPanel.jsx'
import ControlLayer from '../copilot/ControlLayer.jsx'
import { setPanelOpen } from '../../core/copilot/host.js'
import { _resetDoIt, setSpeed, getDoIt, typeRequest, fillAnswers } from '../copilot/doitStore.js'
import { bankProbes } from '../../core/copilot/tailorQuestions.js'
import { DISCOVERY_BANK } from '../../core/discoveryBank.js'
import { registerScenarios } from '../../core/copilot/scenarios.js'
import { computeCompositeScore } from '../../core/shared.js'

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
  // The last question creates the project and opens its overview (user, 2026-12-18); .0 then waits to resume.
  fireEvent.click(await inPanel().findByRole('button', { name: 'Create project & continue' }))
  await inPanel().findByText('Resume: what .0 does next', {}, T)
  await waitFor(() => expect(inPanel().getByRole('button', { name: 'Resume unattended' }).disabled).toBe(false))
}
/** At the resume point: Watch me (Run unattended is the default), then resume. */
function resumeWatched() {
  fireEvent.click(inPanel().getByRole('radio', { name: /Watch me/ }))
  fireEvent.click(inPanel().getByRole('button', { name: 'Resume, watched' }))
}
const CLEAR = JSON.stringify({ clear: true, fit: [{ id: 'targetUser', question: 'Who has it?', options: ['Gym members who lift', 'Coaches'], answer: 'Gym members who lift' }], probe: [] })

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
  files.list = []; registerScenarios([])
  act(() => { _resetDoIt(); setSpeed('instant'); setPanelOpen(false) })
})

describe('Do it for me: questions fitted to the request (user, 2026-12-02)', () => {
  it('asks the fitted questions, the problem question first', async () => {
    model.tailor = JSON.stringify({ clear: false,
      fit: [{ id: 'targetUser', question: 'Who tracks both lifting and health readings?', why: 'It decides whose routine we study.', options: ['Strength athletes', 'People with a heart condition', 'Personal trainers'] }],
      probe: [{ question: 'What do they do today to see whether training helps their health?', why: 'Shows the workaround.', options: ['Two apps and a spreadsheet', 'Nothing', 'Ask their doctor'] },
        ...['Who else feels it when lifters cannot see their health trend?', 'When do lifters most want to know whether training helps?', 'Where do the health readings get stuck today?', 'Why has no app joined the two yet?']
          .map((question) => ({ question, why: 'w', options: ['One', 'Two'] }))] })
    app()
    await askDoIt()
    await inPanel().findByText('What do they do today to see whether training helps their health?')
    expect(inPanel().queryByRole('button', { name: 'Let .0 assume' })).toBeNull()
    fireEvent.click(inPanel().getByRole('button', { name: 'Two apps and a spreadsheet' }))
    await inPanel().findByText('Who else feels it when lifters cannot see their health trend?', {}, T)
    await pastBank('Who tracks both lifting and health readings?')
    await inPanel().findByText('Who tracks both lifting and health readings?', {}, T)
    expect(inPanel().getByRole('button', { name: 'Strength athletes' })).toBeTruthy()
  }, 20_000)

  it('without a usable answer from the model, asks one discovery-bank question each for what, who, when, where, why or how (user, 2026-12-18)', async () => {
    model.tailor = 'not json'
    app()
    await askDoIt()
    // Five problem questions from the bank, as written, answered in your words; then the four declared ones.
    const bank = bankProbes(HEALTH, [{ id: 'targetUser' }, { id: 'goal' }, { id: 'geography' }, { id: 'webResearch' }])
    expect(bank.map((q) => q.group)).toEqual(['what', 'who', 'when', 'where', 'why-how'])
    await inPanel().findByText(/^Question 1 of 9$/, {}, T)
    // The first is the bank's best "what" question for this request, as written.
    expect(DISCOVERY_BANK.some((q) => q.section === 'what' && panel().textContent.includes(q.text))).toBe(true)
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
    await pastBank()
    await inPanel().findByText('Who is the primary user?')
    expect(inPanel().queryByText(/What problem should the project look at/)).toBeNull()
    for (const o of ['Gym members who lift', 'Decide whether to build', 'English-speaking markets', 'No']) fireEvent.click(await inPanel().findByRole('button', { name: o }))
    fireEvent.click(await inPanel().findByRole('button', { name: 'Create project & continue' }))
    await inPanel().findByRole('region', { name: 'Resume: what .0 does next' }, T)
    const s = getDoIt().session
    expect(s.steps.find((x) => x.id === 'draft-statement')).toMatchObject({ label: 'Use your problem statement', status: 'done' })
    expect(s.steps.some((x) => x.id === 'approve-statement')).toBe(false)
    const made = store.items.find((x) => x.id !== 'old')
    expect(made.problemStatement).toBe(mine)
    expect((made.reviewItems ?? []).some((r) => r.target === 'problemStatement')).toBe(false)   // yours: nothing to review
  }, 20_000)
})

describe('Do it for me: the health and gym example (test 17)', () => {
  it('asks only what it needs, creates the project, shows the outcomes, works through the gates you approve, and ends with a summary', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    // Create project & continue (user, 2026-12-18): the project exists, its overview is open, and so are the outcomes.
    const id = store.items.find((x) => x.id !== 'old').id
    expect(screen.getByTestId('where').textContent).toBe(`/sprints/${id}`)
    expect(document.querySelector('[data-pz-id="outputs.panel"]')).toBeTruthy()             // the outcomes are open
    const first = store.items.find((x) => x.id === id)
    expect(first.problemStatement).toMatch(/^Gym members who lift track workouts/)
    // .0's own draft of the statement is used provisionally, and waits for you in Review.
    expect((first.reviewItems ?? []).some((r) => r.kind === 'provisional' && r.target === 'problemStatement')).toBe(true)
    const plan = inPanel().getByRole('region', { name: 'Resume: what .0 does next' })
    expect(plan.textContent).toMatch(/Run the analysis \(6 stages\)/)
    expect(within(plan).getAllByRole('listitem').map((li) => li.textContent).join(' | ')).not.toMatch(/Approve the path|Create the project/)   // done already
    expect(plan.textContent).not.toMatch(/Search the web/)                              // web research: No
    expect(inPanel().getByRole('radio', { name: /Run unattended/ }).checked).toBe(true)  // the default
    resumeWatched()
    expect(banner()).toBeTruthy()                                                        // DF-2
    await waitFor(() => expect(document.querySelector('[data-pz-id="outputs.panel"]')).toBeNull())   // closed on resume

    // Questions and answers are written, on the project.
    await inPanel().findByText('Approve the drafted answers?', {}, T)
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
    expect(actions).toEqual(expect.arrayContaining(['doit.approve-statement provisional', 'doit.approve-path approved', 'doit.control checkpoint', 'createSprint applied', 'writeQuestions applied', 'draftDiscovery applied', 'retryStage applied', 'exportPdf applied', 'doit.export-report done']))   // the framing ran with the questions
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
    resumeWatched()
    for (const gate of ['Approve the drafted answers?', 'Start the analysis (6 stages)?']) {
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
  it('Esc at a gate stops at once: glow and banner gone, a summary shown', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    resumeWatched()
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await inPanel().findByText('Do it for me stopped', {}, T)
    expect(inPanel().getByText(/You pressed Esc/)).toBeTruthy()
    expect(banner()).toBeNull()
    expect(fullRuns()).toHaveLength(0)
    expect(inPanel().getByText('Done (8)')).toBeTruthy()
    expect(inPanel().getByText('Not done (5)')).toBeTruthy()
  }, 20_000)

  it('using the page while .0 works pauses it, and the keystroke never reaches the page (DF-7, DF-8)', async () => {
    let release
    model.gate = new Promise((r) => { release = r })
    app()
    await askDoIt()
    // Creating the project: .0 drafts the statement first.
    await pastBank()
    for (const o of ['Gym members who lift', 'Decide whether to build', 'English-speaking markets', 'No']) fireEvent.click(await inPanel().findByRole('button', { name: o }))
    fireEvent.click(await inPanel().findByRole('button', { name: 'Create project & continue' }))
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
    await inPanel().findByText('Resume: what .0 does next', {}, T)
  }, 20_000)

  it('a step that fails pauses with the cause and the fix, and Retry carries on (DF-10)', async () => {
    model.statement = ''
    app()
    await askDoIt()
    await pastBank()
    for (const o of ['Gym members who lift', 'Decide whether to build', 'English-speaking markets', 'No']) fireEvent.click(await inPanel().findByRole('button', { name: o }))
    fireEvent.click(await inPanel().findByRole('button', { name: 'Create project & continue' }))
    // Creating the project pauses on a failure; it does not carry on as an unattended run would.
    await inPanel().findByText('A step did not work', {}, T)
    expect(store.saved.filter((x) => x.id !== 'old')).toEqual([])
    expect(inPanel().getByText('The model returned nothing.')).toBeTruthy()
    expect(inPanel().getByText(/What to do: Pick a non-thinking model/)).toBeTruthy()
    model.statement = null
    fireEvent.click(inPanel().getByRole('button', { name: 'Retry' }))
    await inPanel().findByText('Resume: what .0 does next', {}, T)
  }, 20_000)
})

describe('walk-through and trust', () => {
  it('Walk me through it changes nothing (DF-17)', async () => {
    model.tailor = CLEAR
    app()
    await askDoIt()
    await inPanel().findByText('Plan: start a research project', {}, T)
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
    resumeWatched()
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Edit' }))
    const mine = '1. I log sets in a notes app and blood pressure in another.\n2. About ten minutes a session.'
    fireEvent.change(inPanel().getByLabelText('Answers'), { target: { value: mine } })
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Start the analysis (6 stages)?', {}, T)
    const made = store.items.find((x) => x.id !== 'old')
    expect(made.problemDiscovery).toContain('I log sets in a notes app')
    expect(made.provenance.problemDiscovery.by).toBe('ai-edited')
    expect(made.provenance.followUpQuestions.by).toBe('ai')                        // the questions were not edited
  }, 20_000)

  it('"Ask only for risky steps" lets the problem statement go ahead for review, still asks before the analysis, and offers a replay', async () => {
    localStorage.setItem('pz_copilot_trust', 'risky')
    try {
      app()
      await askDoIt()
      await answerHealthQuestions()
      expect(inPanel().getByText(/I ask only for risky steps/)).toBeTruthy()
      expect(inPanel().getAllByText(/Goes ahead as a provisional draft/)).toHaveLength(1)   // the drafted answers
      resumeWatched()
      // The soft approval goes ahead; the analysis is a hard gate and still asks.
      await inPanel().findByText('Start the analysis (6 stages)?', {}, { timeout: 15000 })
      expect(inPanel().queryByText('Approve the drafted answers?')).toBeNull()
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
    resumeWatched()
    await inPanel().findByText('Next: Write the discovery questions', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Continue' }))
    await inPanel().findByText('Next: Draft answers to the questions', {}, T)
  }, 20_000)

  it('the problem is asked when the request does not say it, and "Just start" assumes the rest', async () => {
    app()
    fireEvent.click(screen.getByRole('button', { name: /Let \.0 do it for me/ }))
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
    const plan = await inPanel().findByRole('region', { name: 'Resume: what .0 does next' }, T)
    expect(plan.textContent).toMatch(/Primary user: Individual consumers \(.0 assumed this\)/)
    expect(plan.textContent).toMatch(/Web research: No \(.0 assumed this\)/)
  }, 20_000)
})

describe('working together (user, 2026-12-02)', () => {
  it('moving the mouse never pauses .0; at a later gate you edit what it wrote, and it continues from your version', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    resumeWatched()
    for (let i = 0; i < 20; i++) fireEvent.mouseMove(document.body, { movementX: 80, movementY: 80 })
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    expect(getDoIt().session.pause ?? null).toBeNull()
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

describe('Let .0 do it for me: outcomes first, and .0 types the request (user, 2026-12-18)', () => {
  it('asks whether to add or remove an outcome before the project is created, and the plan follows', async () => {
    model.tailor = CLEAR
    app()
    await askDoIt()
    await inPanel().findByText('Plan: start a research project', {}, T)
    const outcomes = inPanel().getByRole('region', { name: 'Outcomes' })
    expect(outcomes.textContent).toMatch(/Would you like to add or remove an outcome\?/)
    const ticked = () => within(inPanel().getByRole('region', { name: 'Outcomes' })).getAllByRole('checkbox').map((c) => c.closest('div').textContent)
    expect(ticked().join(' | ')).toMatch(/Problem framing.*Idea scorecard and verdict.*Executive summary/)
    // Removing one also removes what needs it, and says so.
    fireEvent.click(within(outcomes).getByRole('checkbox', { name: /Idea scorecard and verdict/ }))
    await waitFor(() => expect(getDoIt().session.plan.path.outputs).toEqual(['framing', 'painMap', 'concepts']))
    expect(inPanel().getByText(/Removing Idea scorecard and verdict also removes Evidence panel and Executive summary/)).toBeTruthy()
    // Adding one from the rest.
    fireEvent.change(inPanel().getByLabelText('Add an outcome'), { target: { value: 'stakeholders' } })
    fireEvent.click(inPanel().getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(getDoIt().session.plan.path.outputs).toContain('stakeholders'))
    expect(within(inPanel().getByRole('region', { name: 'Outcomes' })).getByRole('checkbox', { name: /Stakeholder map/ })).toBeTruthy()
    expect(audit.mock.calls.map(([e]) => `${e.action} ${e.outcome}`)).toEqual(expect.arrayContaining(['doit.outcomes removed', 'doit.outcomes added']))
  })

  it('types the request into New project on screen, then starts and asks its questions', async () => {
    app()
    await act(async () => { await typeRequest({ title: 'Lifting and health', statement: HEALTH }) })
    expect(screen.getByLabelText(/In your own words/).value).toBe(HEALTH)
    await screen.findByRole('complementary', { name: '.0' })
    await pastBank()
    await inPanel().findByText('Who is the primary user?', {}, T)
    expect(getDoIt().typing).toBe(false)
  }, 30_000)

  it('Esc while .0 types stops it before any run starts', async () => {
    app()
    let typing
    act(() => { setSpeed('normal'); typing = typeRequest({ title: 'Lifting and health', statement: HEALTH }) })
    await screen.findByText('.0 is typing the request. Press Esc to stop.', {}, T)
    fireEvent.keyDown(window, { key: 'Escape' })
    await act(async () => { await typing })
    expect(getDoIt().typing).toBe(false)
    expect(getDoIt().session).toBeNull()
    expect(screen.queryByText('.0 is typing the request. Press Esc to stop.')).toBeNull()
  }, 30_000)
})

describe('a request that comes with files and evidence (user, 2026-12-18)', () => {
  const file = (name) => ({ name, text: 'Fictional sample.' })
  const SCENARIO = {
    key: 'gym', industry: 'Test', title: 'Gym', statement: HEALTH,
    files: [file('members.md'), file('interviews.md')],
    evidence: [
      { kind: 'trial', date: '2026-11-20', file: file('pilot.md'), claims: NAMES.map((pillar) => ({ pillar, claim: `Pilot supports ${pillar}.` })) },
      { kind: 'commitment', date: '2026-12-01', file: file('commitment.md'), claims: NAMES.map((pillar) => ({ pillar, claim: `Commitment supports ${pillar}.` })) },
    ],
  }

  it('uploads the files after creating the project, adds the evidence unchecked after the analysis, and only your check lifts the score', async () => {
    registerScenarios([SCENARIO])
    app()
    await askDoIt()
    await answerHealthQuestions()
    const plan = inPanel().getByRole('region', { name: 'Resume: what .0 does next' })
    expect(plan.textContent).toMatch(/Read the client's files.*Add the validation evidence.*Your turn: check the evidence/)
    expect(files.list).toEqual([])                                                 // nothing uploaded before you resume
    resumeWatched()
    await inPanel().findByText('Approve the drafted answers?', {}, T)
    // The client's files were uploaded, to be read, before the questions were written.
    expect(files.list.map((a) => [a.name, a.permission])).toEqual([['members.md', 'read'], ['interviews.md', 'read']])
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))
    await inPanel().findByText('Start the analysis (6 stages)?', {}, T)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    await inPanel().findByText('Check the validation evidence?', {}, { timeout: 15000 })
    const id = store.items.find((x) => x.id !== 'old').id
    const item = () => store.items.find((x) => x.id === id)
    // Added, stored only, and unchecked: the score is still the model's.
    expect(files.list.slice(2).map((a) => [a.name, a.permission])).toEqual([['pilot.md', 'stored_only'], ['commitment.md', 'stored_only']])
    const ev = NAMES.flatMap((p) => item().stage5.pillars[p].evidence ?? [])
    expect(ev).toHaveLength(10)
    expect(ev.every((e) => e.checkedBy === null && e.kind && e.sourceFile && e.source === 'user_discovery')).toBe(true)
    expect(computeCompositeScore(item().stage5.pillars)).toBe(70)
    fireEvent.click(inPanel().getByRole('button', { name: 'Approve' }))

    await inPanel().findByText('Make the PDF report?', {}, { timeout: 15000 })
    const checked = NAMES.flatMap((p) => item().stage5.pillars[p].evidence ?? [])
    expect(checked.every((e) => e.checkedBy?.name === 'Mat K.')).toBe(true)
    // Two direct items from different files on every pillar: each at least 9.
    expect(computeCompositeScore(item().stage5.pillars)).toBe(90)
    expect(computeCompositeScore(item().stage5.pillars, { evidence: false })).toBe(70)   // the model's own score is unchanged
    expect(audit.mock.calls.map(([e]) => `${e.action} ${e.outcome}`)).toEqual(expect.arrayContaining(['uploadFiles applied', 'addEvidence applied', 'checkEvidence applied']))
  }, 60_000)

  it('answers filled in from outside the card show in it, to read and change; nothing is sent until you continue', async () => {
    app()
    await askDoIt()
    const qs = getDoIt().questions
    act(() => fillAnswers(Object.fromEntries(qs.map((q) => [q.id, { value: `Sample answer for ${q.id}` }]))))
    expect(await inPanel().findByDisplayValue(`Sample answer for ${qs[0].id}`)).toBeTruthy()
    expect(getDoIt().session.state).toBe('clarifying')
    expect(getDoIt().session.answers ?? {}).toEqual({})
  })

  it('a request without files plans none of these steps', async () => {
    app()
    await askDoIt()
    await answerHealthQuestions()
    expect(inPanel().getByRole('region', { name: 'Resume: what .0 does next' }).textContent).not.toMatch(/Read the client's files|validation evidence/)
  }, 20_000)
})
