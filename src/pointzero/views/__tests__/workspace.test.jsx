// The sprint workspace (PRD §6.1–6.2): stepper and Next best action, per-stage
// retry, the Decision view (verdict always shown with its rationale, Why not
// Build), confirming evidence (only by a click; verdict recomputed in code),
// the disposition, and web research being off until turned on.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => { store.saved.push(structuredClone(it)); store.items = store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) }),
}))
const runSprint = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../core/runner.js', () => ({ runSprint }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield 'text' }) }))
vi.mock('../../core/api.js', () => ({
  researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })), planResearch: vi.fn(),
  startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import { _reset as resetToasts } from '../../ui/toastStore.js'
import ToastContainer from '../../ui/ToastContainer.jsx'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const draft = (n) => ({ id: `ev-${n}`, source: 'llm', confirmedAt: null, url: `https://example.org/${n}`, domain: 'example.org', claim: `${n} claim`, publishedDate: '2026-06-01', snippet: 'text' })
function sprint(extra = {}) {
  return {
    id: 's1', title: 'Gym churn', problemStatement: 'Independent gym owners lose members silently.', status: 'complete',
    followUpQuestions: 'Q1', problemDiscovery: 'A1',
    stage1: { what: 'x' }, stage2: [], stage3: [], stage4: [], stage6: { next30Days: ['a'] },
    stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8, evidence: [draft(n)] }])) },
    stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
    ...extra,
  }
}

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/sprints/:id" element={<><SprintWorkspace /><Where /><ToastContainer /></>} /></Routes>
  </MemoryRouter>,
)

beforeEach(() => { store.items = []; store.saved = []; runSprint.mockClear(); resetToasts() })

describe('workspace', () => {
  it('opens on the overview, whose current stage opens where the next best action points, and the rail switches stages', async () => {
    store.items = [sprint()]
    open('/sprints/s1')
    await screen.findByText('Gym churn', { selector: 'h1' })
    // The overview (user, 2026-12-09): the problem, then one card per stage; one primary, on the current stage.
    expect(screen.getByText('Independent gym owners lose members silently.')).toBeTruthy()
    const cards = [...document.querySelectorAll('[data-pz-id="stage.card"] h3')].map((h) => h.textContent)
    expect(cards).toEqual(['Stage 1: Brief & files', 'Stage 2: Discovery', 'Stage 3: Ideation', 'Stage 4: Validation', 'Stage 5: Decision', 'Stage 6: Build & hand over'])
    expect(document.querySelectorAll('[data-pz-id="stage.card.continue"]')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /^(Continue|Start) Decision/ }))
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=decide')
    // Decide opens on the Priority matrix, which has no Gather evidence of its own since its side column went
    // (user, 2026-12-10), so the header leads there; on the Decision page the screen's button is the primary (PZ-UX-011).
    expect(document.querySelector('[data-pz-id="sprint.next-best-action"]').textContent).toBe('Gather evidence')
    const gather = screen.getAllByRole('button', { name: 'Gather evidence' })
    expect(gather).toHaveLength(1)
    expect(gather[0].className).toMatch(/\bbg-action\b/)
    fireEvent.click(screen.getByRole('button', { name: /^Ideation/ }))
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=ideate')
    expect(document.querySelector('[data-pz-id="sprint.next-best-action"]').textContent).toBe('Gather evidence')   // elsewhere, the header leads there
    expect(screen.getByRole('button', { name: /^Analysis: 6 of 6$/ })).toBeTruthy()   // the analysis is in the header, not a tab
  })

  it('Define is the first tab: what you want to do and the files; Problem definition, then Research, come next', async () => {
    store.items = [{ id: 's1', title: 'Gym churn', problemStatement: '', status: 'draft' }]
    open('/sprints/s1')
    await screen.findByText('Gym churn', { selector: 'h1' })
    // No statement yet: the overview says so and offers the way to write it (no dead end).
    expect(screen.getByText(/No problem statement yet/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Write it in Define' })).toBeTruthy()
    // Brief & files is the current stage, and opens on Define.
    fireEvent.click(screen.getByRole('button', { name: /^Start Brief & files/ }))
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=frame')
    expect(await screen.findByRole('heading', { name: 'What you want to do' })).toBeTruthy()
    // The files have their own sub-tab, Upload documents (user, 2026-12-09).
    expect(document.querySelector('[data-pz-id="define.files.input"]')).toBeNull()
    const upload = [...document.querySelectorAll('[data-pz-id="stage.rail.part"]')].find((b) => b.textContent.includes('Upload documents'))
    fireEvent.click(upload)
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=frame&part=files')
    expect(await screen.findByRole('heading', { name: 'Upload documents' })).toBeTruthy()
    expect(document.querySelector('[data-pz-id="define.files.input"]')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Continue to Problem definition/ }))
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=define&part=problem')
    // Problem definition right after Define (user, 2026-12-09), then Research: both in Discovery, in that order.
    expect([...document.querySelectorAll('[data-pz-id="stage.rail.tab"]')].map((t) => t.textContent)).toEqual(['Problem definition', 'CX research'])
  })

  it('the rail goes back to the overview, and a stage card invites someone to that stage only', async () => {
    store.items = [sprint()]
    open('/sprints/s1?phase=ideate')
    fireEvent.click(await screen.findByRole('button', { name: 'Back to project overview' }))
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1')
    fireEvent.click(await screen.findByRole('button', { name: 'Invite to Discovery' }))
    const dialog = await screen.findByRole('dialog', { name: 'Invite to Discovery' })
    fireEvent.change(within(dialog).getByLabelText('Name or email'), { target: { value: 'kel.a@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Invite' }))
    expect(await within(dialog).findByText('Kel A.')).toBeTruthy()
    const team = JSON.parse(localStorage.getItem('pz_team_s1'))
    expect(team).toEqual([expect.objectContaining({ name: 'Kel A.', stages: ['discovery'] })])
    localStorage.removeItem('pz_team_s1')
  })

  it('Problem definition goes on to Research; Research goes back to frame the problem, then on to Ideate', async () => {
    store.items = [{ id: 's1', title: 'Gym churn', problemStatement: 'Members cancel in month two.', status: 'draft', followUpQuestions: '1. WHO: Who cancels?' }]
    open('/sprints/s1?phase=define')
    await screen.findByText('Gym churn', { selector: 'h1' })
    expect(screen.getByText('The problem framing reads your interview answers. Next, the user interview in Research.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Continue to Research/ }))
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=research&part=interview')
    // No answer yet: the way forward is the interview itself.
    expect(await screen.findByRole('button', { name: 'Go to User interview' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Back to Problem definition/ })).toBeNull()
  })

  it('with an answer in and nothing framed yet, Research goes back to Problem definition', async () => {
    store.items = [{ id: 's1', title: 'Gym churn', problemStatement: 'Members cancel in month two.', status: 'draft', followUpQuestions: '1. WHO: Who cancels?', problemDiscovery: 'WHO: New members in their second month.' }]
    open('/sprints/s1?phase=research')
    await screen.findByText('Gym churn', { selector: 'h1' })
    expect(await screen.findByText('Your answers are in. Next, frame the problem and its pain points in Problem definition.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Back to Problem definition/ }))
    expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=define&part=problem')
  })

  it('Research has an answer box under each follow-up question, in two columns, saved as you type', async () => {
    store.items = [sprint({ followUpQuestions: '1. WHO: Who has the problem?\n2. COST: What does it cost them?' })]
    open('/sprints/s1?phase=research')   // the interview is in Research (user, 2026-12-08)
    fireEvent.click(await screen.findByRole('radio', { name: 'Live interview' }))
    const list = await screen.findByRole('list', { name: 'Questions and answers' })
    expect(list.className).toMatch(/pg-md:grid-cols-2/)
    expect(screen.getByText('0 of 2 answered')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Answer to question 2: COST/), { target: { value: 'About two hours a week.' } })
    expect(await screen.findByText('1 of 2 answered')).toBeTruthy()
    await waitFor(() => expect(store.saved.at(-1)?.interviewAnswers).toEqual([expect.objectContaining({ question: 'COST: What does it cost them?', answer: 'About two hours a week.' })]), { timeout: 2000 })
  })

  it('Research keeps questions, live answers and simulated answers in one card, with a switch between the answers', async () => {
    store.items = [sprint({ followUpQuestions: '1. WHO: Who has the problem?', problemDiscovery: 'Q1: Mostly carers of older patients.' })]
    open('/sprints/s1?phase=research')
    const card = (await screen.findByRole('heading', { name: 'Target user questionnaire' })).closest('section')
    // The questions have no heading of their own; their buttons are in the card's title bar (user, 2026-12-03).
    expect(within(card).queryByRole('heading', { name: 'Follow-up questions' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Interview answers' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Discovery interview' })).toBeNull()
    // No live answers yet but simulated ones exist: it opens on Simulated.
    expect(within(card).getByRole('radio', { name: 'Simulated' }).getAttribute('aria-checked')).toBe('true')
    // One .0 button per page (user, 2026-12-09): its list holds Answer again.
    const agent = () => document.querySelector('[data-pz-id="page.agent"]')
    fireEvent.click(agent())
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Answer again' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    expect(within(card).queryByRole('button', { name: 'Answer again' })).toBeNull()
    fireEvent.click(within(card).getByRole('radio', { name: 'Live interview' }))
    expect(within(card).getByRole('list', { name: 'Questions and answers' })).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Answer again' })).toBeNull())
    if (agent()) {
      fireEvent.click(agent())
      expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Answer again' })).toBeNull()
    }
  })

  it('Build gives the launch readiness tasks with their AI prompts for the chosen tool, and the complete PRD only at 70 or more', async () => {
    store.items = [sprint({ stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 6, evidence: [draft(n)] }])) }, stage3: [{ title: 'Churn alert', pitch: 'Warns before a member leaves.', v1Scope: 'Import visits; flag lapsing members' }] })]
    open('/sprints/s1?phase=build')
    const list = await screen.findByRole('list', { name: 'Launch readiness tasks' })
    // A prototype for the client first (user, 2026-12-10): one screen per scope item.
    expect(list.querySelectorAll('[data-pz-id="build.handoff.prompt"]')).toHaveLength(8)
    expect(within(list).getByText('Save the prototype brief as CLAUDE.md')).toBeTruthy()
    expect(within(list).getByText('Build screen 2 of 2: flag lapsing members')).toBeTruthy()
    // The first task is open: its purpose, its subtasks, then its AI prompt.
    expect(within(list).getByRole('heading', { name: 'Purpose' })).toBeTruthy()
    expect(within(list).getByText('Paste the brief exactly as written')).toBeTruthy()
    expect(within(list).getByRole('heading', { name: 'AI prompt for Claude Code' })).toBeTruthy()
    // The full v1 is one switch away.
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'What to build' })).getByRole('radio', { name: 'Full v1' }))
    expect(list.querySelectorAll('[data-pz-id="build.handoff.prompt"]')).toHaveLength(8)
    fireEvent.click(within(list).getByRole('button', { name: /Put v1 online/ }))
    expect(within(list).getByText('Choose where it runs, with your yes')).toBeTruthy()
    expect(within(list).getByText('Save the project brief as CLAUDE.md')).toBeTruthy()
    expect(within(list).getByText('Build capability 2 of 2: flag lapsing members')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Coding tool' })).getByRole('radio', { name: 'Cursor' }))
    expect(within(list).getByText('Save the project brief as .cursor/rules/project.mdc')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Complete PRD' }))   // in the stage rail (user, 2026-12-09)
    expect(screen.getByText(/Scored \d+\/100\. A PRD is only produced at 70 or more/)).toBeTruthy()
  })

  it('retries one failed stage only, from the stage list (FR-4) and from the next best action', async () => {
    store.items = [sprint({ status: 'partial', stage4: null, stageErrors: { stage4: 'empty-response' } })]
    open('/sprints/s1?phase=analyse')                                      // the old address still opens the project
    // The stages open in a dialog from the header's Analysis button, which says one failed.
    fireEvent.click(await screen.findByRole('button', { name: /Analysis: 5 of 6, 1 failed/ }))
    expect(await screen.findByText(/The model answered with nothing/)).toBeTruthy()         // FR-17
    fireEvent.click(screen.getByRole('button', { name: 'Retry this stage' }))
    await waitFor(() => expect(runSprint).toHaveBeenCalledTimes(1))
    expect(runSprint.mock.calls[0][3]).toEqual({ only: ['stage4'] })
  })

  it('shows the verdict with its rationale and why it is not Build', async () => {
    store.items = [sprint()]
    open('/sprints/s1?phase=decide')
    const verdict = (await screen.findAllByText('Validate'))[0]
    expect(verdict).toBeTruthy()
    expect(screen.getAllByText(/meets the BUILD bar, but the scores carry no recorded evidence|only 0% of pillars/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/No outside evidence yet for any of the 5 pillars\. Build also needs outside evidence on at least 3 of the 5 pillars, so 3 more/).length).toBeGreaterThan(0)
  })

  it('confirming sources is a click per source; the verdict moves to Build in code and is saved', async () => {
    store.items = [sprint()]
    open('/sprints/s1?phase=decide&part=decision')
    for (const n of NAMES.slice(0, 3)) {
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${n}`) }))
      const row = screen.getByText(`${n} claim`).closest('li')
      fireEvent.click(within(row).getByRole('button', { name: 'Confirm source' }))
      await waitFor(() => expect(within(screen.getByText(`${n} claim`).closest('li')).getByText(/Confirmed, counts/)).toBeTruthy())
    }
    await waitFor(() => expect(store.saved.at(-1).verdict).toBe('BUILD'))
    expect(store.saved.at(-1).verdictRationale).toMatch(/60%/)
    expect(store.saved.at(-1).compositeScore).toBe(80)                                       // computed by code from the pillars, unchanged by evidence
    // The change note (FR-10): in a toast now, and kept in the verdict history.
    await waitFor(() => expect(screen.getAllByText(/Validate → Build/).length).toBeGreaterThanOrEqual(2))
    expect(screen.getByText(/Verdict history \(1\)/)).toBeTruthy()
    expect(store.saved.at(-1).verdictHistory).toHaveLength(1)
  })

  it('records a disposition without changing the run status', async () => {
    store.items = [sprint()]
    open('/sprints/s1?phase=decide&part=decision')
    fireEvent.click(await screen.findByRole('radio', { name: 'Park it' }))
    fireEvent.change(screen.getByLabelText(/Decided by/), { target: { value: 'ldr_priya' } })
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'Waiting for pricing' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and sign' }))
    await waitFor(() => expect(store.saved.at(-1).disposition).toMatchObject({ value: 'parked', reason: 'Waiting for pricing', by: { name: 'Priya Nair', role: 'Operations Manager' } }))
    expect(store.saved.at(-1).disposition.signature).toMatch(/^PZ-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)
    // The signed card is placed below, with nothing to clear.
    expect(await screen.findByText(/Signature ID PZ-/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
    expect(store.saved.at(-1).status).toBe('complete')
  })

  it('web research is off until turned on, and the privacy notice is shown', async () => {
    store.items = [sprint()]
    open('/sprints/s1?phase=decide&part=decision')
    expect(await screen.findByText(/Web research sends your search queries to the search engines your SearXNG instance uses/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Propose queries' })).toBeNull()
    fireEvent.click(screen.getByLabelText(/Use web research for this project/))
    await waitFor(() => expect(store.saved.at(-1).researchSettings).toMatchObject({ enabled: true }))
    expect(await screen.findByRole('button', { name: 'Propose queries' })).toBeTruthy()
  })
})
