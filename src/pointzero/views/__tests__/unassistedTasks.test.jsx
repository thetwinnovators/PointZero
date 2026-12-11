// The core tasks with no Copilot and no help (Client Discovery update §5.2,
// test 13): "every screen is understandable without Copilot". Each task is
// done with the screen alone, and every control it uses must be one that
// study mode (?study=unassisted) leaves on screen.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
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
const runSprint = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../core/runner.js', () => ({ runSprint }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield 'text' }) }))
vi.mock('../../core/api.js', () => ({
  auditCopilot: vi.fn(async () => ({})), scoutIdeas: vi.fn(),
  researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })), planResearch: vi.fn(),
  startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
}))
const pdf = vi.hoisted(() => vi.fn(async () => 'report.pdf'))
vi.mock('../sprint/downloads.js', () => ({ downloadSprintPdf: pdf, fileName: () => 'f', saveBlob: () => {} }))

import HomeView from '../home/HomeView.jsx'
import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import { hiddenAnchors } from '../../core/study.js'
import { addHypothesis } from '../../core/hypotheses.js'

const HIDDEN = new Set(hiddenAnchors('unassisted'))
const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const source = (n) => ({ id: `ev-${n}`, source: 'web', confirmedAt: null, url: `https://example.org/${n}`, domain: 'example.org', claim: `${n} claim`, publishedDate: '2026-06-01', snippet: 'text' })
const finished = () => ({
  id: 's1', title: 'Gym churn', problemStatement: 'Independent gym owners lose members silently in the first 90 days.', status: 'complete',
  followUpQuestions: 'Q1', problemDiscovery: 'A1', updatedAt: '2026-12-01T00:00:00Z',
  stage1: { what: 'x' }, stage2: [], stage3: [], stage4: [], stage6: { next30Days: ['a'] },
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8, evidence: [source(n)] }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
})

/** Click a control as a person would, and fail if study mode would have hidden it. */
function use(el) {
  const anchor = el.closest('[data-pz-id]')?.dataset.pzId
  expect(HIDDEN.has(anchor), `the task used "${anchor}", which needs .0 or help`).toBe(false)
  fireEvent.click(el)
}

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const app = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/" element={<HomeView />} />
      <Route path="/sprints/:id" element={<SprintWorkspace />} />
    </Routes>
    <Where />
  </MemoryRouter>,
)

beforeEach(() => { store.items = []; store.saved = []; runSprint.mockClear(); pdf.mockClear() })

describe('core tasks with no .0 and no help', () => {
  it('study mode hides .0 and help, and nothing the tasks below need', () => {
    for (const id of ['shell.copilot', 'home.composer.do-it', 'home.composer.improve', 'shell.help', 'help.show-me']) expect(HIDDEN.has(id)).toBe(true)
    for (const id of ['home.composer.start', 'analyse.run.start', 'decide.evidence.confirm', 'decide.disposition.save', 'build.export.pdf']) expect(HIDDEN.has(id)).toBe(false)
  })

  it('1. start a project from a problem statement', async () => {
    app('/')
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: 'Independent gym owners lose members in the first 90 days.' } })
    use(screen.getByRole('button', { name: 'Continue' }))
    use(screen.getByRole('button', { name: 'Continue to your path' }))
    use(screen.getByRole('button', { name: 'Start with step 1: interview your target user' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/^\/sprints\/[^?]+\?run=questions$/))
    expect(store.saved[0].title).toBeTruthy()
  })

  it('2. run the analysis', async () => {
    store.items = [{ ...finished(), status: 'draft', stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null }]
    app('/sprints/s1?phase=analyse')
    // One Run analysis button, on the screen; the header gives the reason (PZ-UX-011).
    const buttons = await screen.findAllByRole('button', { name: 'Run analysis' })
    expect(buttons).toHaveLength(1)
    use(buttons[0])
    await waitFor(() => expect(runSprint).toHaveBeenCalledTimes(1))
  })

  it('3. find the verdict and why it is not Build, on the screen', async () => {
    store.items = [finished()]
    app('/sprints/s1?phase=decide')
    // Why not Build lived in the side column, now removed (user, 2026-12-10); the Decision page says what would change it.
    expect(await screen.findByText('What would change the decision')).toBeTruthy()
    expect(document.querySelector('[data-pz-id="decide.verdict"]').textContent).toMatch(/Score \d+/)   // the reason, in plain words
  })

  it('4. confirm a source, and see the evidence count change', async () => {
    store.items = [finished()]
    app('/sprints/s1?phase=decide&part=decision')
    // Pillars and evidence is folded into the Decision page (user, 2026-12-09).
    // Pillars and evidence is always open now (user, 2026-12-10).
    use((await screen.findAllByRole('button', { name: /Desirability/ }))[0])
    use(await screen.findByRole('button', { name: 'Confirm source' }))
    await waitFor(() => expect(store.saved.at(-1)?.stage5.pillars.Desirability.evidence[0].confirmedAt).toBeTruthy())
  })

  it('5. record your decision', async () => {
    store.items = [finished()]
    app('/sprints/s1?phase=decide&part=decision')
    use(await screen.findByRole('radio', { name: 'Go ahead' }))
    fireEvent.change(screen.getByLabelText(/Decided by/), { target: { value: 'ldr_amara' } })
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'The evidence holds up' } })
    use(screen.getByRole('button', { name: 'Save and sign' }))
    await waitFor(() => expect(store.saved.at(-1)?.disposition?.value).toBe('validated'))
  })

  it('6. make the report', async () => {
    store.items = [finished()]
    app('/sprints/s1?phase=build&part=export')
    use(await screen.findByRole('button', { name: 'PDF' }))
    await waitFor(() => expect(pdf).toHaveBeenCalledTimes(1))
  })

  it('7. start a project to understand a client, keeping their name out', async () => {
    app('/')
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: 'Patients keep phoning the pharmacy chain to ask whether repeat prescriptions are ready.' } })
    use(screen.getByRole('button', { name: 'Continue' }))
    use(screen.getByRole('radio', { name: /^I want to solve a client's problem/ }))
    fireEvent.change(screen.getByLabelText(/Client name/), { target: { value: 'Northwind' } })
    use(screen.getByLabelText(/Anonymize client/))
    use(screen.getByRole('button', { name: 'Continue to your path' }))
    use(screen.getByRole('button', { name: 'Start with step 1: frame the client' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/^\/sprints\/[^?]+\?phase=frame$/))
    expect(store.saved[0]).toMatchObject({ projectMode: 'client_discovery', anonymize: { enabled: true } })
    expect(await screen.findByRole('heading', { level: 2, name: 'Define' })).toBeTruthy()
  })

  it('8. say how much is known and the one thing most worth finding out', async () => {
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: refills', problemStatement: 'Patients keep phoning about repeat prescriptions.', clientProfile: { problemYours: 'Patients keep phoning about repeat prescriptions.' }, knownUnknown: { problemYours: { state: 'known-client' } }, anonymize: { enabled: false, alias: '' } }]
    app('/sprints/c1?phase=frame')
    const tracker = await screen.findByRole('region', { name: 'What you know' })
    expect(tracker.querySelector('[role="meter"]').getAttribute('aria-valuetext')).toBe('15% known')
    const first = tracker.querySelector('[data-pz-id="frame.tracker.find"]')
    expect(first.textContent).toMatch(/The problem, in the client's words/)
    use(first)
    await waitFor(() => expect(document.activeElement?.dataset.pzEntityId).toBe('problemClient'))
  })

  it('9. write down one belief about the client, and say how much it would matter if it were wrong', async () => {
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: refills', problemStatement: 'Patients keep phoning about repeat prescriptions.', clientProfile: { problemYours: 'Patients keep phoning about repeat prescriptions.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [] }]
    app('/sprints/c1?phase=validate')
    use(await screen.findByRole('button', { name: 'Add the first hypothesis' }))
    fireEvent.change(screen.getByLabelText(/Statement/), { target: { value: 'We believe that store staff lose an hour a day to refill calls because patients cannot see the status.' } })
    fireEvent.change(screen.getByLabelText(/^Risk if it is wrong/), { target: { value: 'high' } })
    use(screen.getByRole('button', { name: 'Add to the register' }))
    await waitFor(() => expect(store.items[0].hypotheses?.[0]).toMatchObject({ risk: 'high', status: 'assumed' }))
    expect(await screen.findByRole('heading', { name: 'Hypotheses (1)' })).toBeTruthy()
  })

  it('11. write down how the client most likely makes money, and turn it into a hypothesis to check', async () => {
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: refills', problemStatement: 'Patients keep phoning about repeat prescriptions.', clientProfile: { problemYours: 'Patients keep phoning about repeat prescriptions.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [], businessModel: [] }]
    app('/sprints/c1?phase=business')
    // Revenue is not in the research, so the block asks the question instead of guessing.
    const ask = await waitFor(() => { const el = document.querySelector('[data-pz-id="business.canvas.ask"][data-pz-entity-id="revenue"]'); expect(el).toBeTruthy(); return el })
    expect(ask.textContent).toMatch(/Ask the client/)
    use(within(ask).getByRole('button', { name: 'Add what they said' }))
    fireEvent.change(screen.getByLabelText(/What you think/), { target: { value: 'Most revenue comes from NHS prescription fees.' } })
    fireEvent.change(screen.getByLabelText(/^Figure/), { target: { value: 'About 70% of revenue' } })
    use(document.querySelector('[data-pz-id="discovery.form.save"]'))
    await waitFor(() => expect(store.items[0].businessModel[0]).toMatchObject({ block: 'revenue', figure: 'About 70% of revenue', basis: { kind: 'client' } }))
    use(await screen.findByRole('button', { name: 'Add to the register' }))
    use(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add to the register' }))
    await waitFor(() => expect(store.items[0].hypotheses).toHaveLength(1))
    expect(store.items[0].businessModel[0].hypothesisIds).toEqual([store.items[0].hypotheses[0].id])
  })

  it('12. find something in the intent map that nothing links to, and say why it matters', async () => {
    const e = (id, x) => ({ id, basis: { kind: 'you' }, hypothesisIds: [], origin: 'you', review: null, history: [], ...x })
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: refills', problemStatement: 'Patients keep phoning about repeat prescriptions.', clientProfile: { problemYours: 'Patients keep phoning about repeat prescriptions.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [],
      intents: [e('in_b', { kind: 'business', text: 'Fewer refill calls.', serves: [] }), e('in_u', { kind: 'user', text: 'see when my refill is ready', serves: ['in_b'] })] }]
    app('/sprints/c1?phase=users')
    const gaps = await screen.findByRole('complementary', { name: 'Gaps and conflicts' })
    const gap = within(gaps).getByRole('button', { name: /No screen or step lets users do this/ })
    use(gap)                                           // Show on map: focus lands on that intent
    expect(document.activeElement?.dataset.pzEntityId).toBe('in_u')
    use(document.activeElement)                        // open it to read why it matters
    const selected = await screen.findByRole('dialog')
    expect(selected.textContent).toMatch(/No screen or step lets users do this\. Edit it to link it, or ask the client\./)
  })

  it("13. draw where a persona's journey hurts, and say which stage is worst", async () => {
    const persona = { id: 'dx_p', kind: 'personas', text: 'Shift worker on repeat medication', intentIds: [], basis: { kind: 'you' }, hypothesisIds: [], origin: 'you', review: null, history: [] }
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: refills', problemStatement: 'Patients keep phoning about repeat prescriptions.', clientProfile: { problemYours: 'Patients keep phoning about repeat prescriptions.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [], personas: [persona], journeys: [] }]
    app('/sprints/c1?phase=define&part=journeys')
    use(await screen.findByRole('button', { name: 'Add a stage' }))
    fireEvent.change(screen.getByLabelText(/^Stage/), { target: { value: 'Asks for a refill' } })
    use(document.querySelector('[data-pz-id="discovery.form.save"]'))
    await waitFor(() => expect(store.items[0].journeys[0]).toMatchObject({ kind: 'stage', personaId: 'dx_p', text: 'Asks for a refill' }))
    use(await screen.findByRole('button', { name: 'Add to Pain points at Asks for a refill' }))
    fireEvent.change(screen.getByLabelText(/What you think/), { target: { value: 'Nobody says when it will be ready.' } })
    use(document.querySelector('[data-pz-id="discovery.form.save"]'))
    await waitFor(() => expect(store.items[0].journeys[1]).toMatchObject({ kind: 'cell', lane: 'pain', severity: '' }))
    // The rating is under the journey map, in the same sub-tab (2026-12-09).
    const sev = await screen.findByLabelText('Severity')
    expect(HIDDEN.has(sev.dataset.pzId)).toBe(false)
    fireEvent.change(sev, { target: { value: 'high' } })
    await waitFor(() => expect(store.items[0].journeys[1].severity).toBe('high'))
    expect(await screen.findByText('Worst stage: Asks for a refill (High).')).toBeTruthy()
  })

  it('14. plan the research that would check a hypothesis', async () => {
    const base = { id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: refills', problemStatement: 'Patients keep phoning about repeat prescriptions.', clientProfile: { problemYours: 'Patients keep phoning about repeat prescriptions.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [], researchPlan: [] }
    store.items = [addHypothesis(base, { statement: 'We believe that patients phone because they cannot see the refill status.', type: 'user' }).item]
    app('/sprints/c1?phase=validate&part=plan')
    expect((await screen.findByRole('heading', { name: /Open hypotheses no question checks yet/ })).textContent).toMatch(/yet\s*1$/)
    use(screen.getByRole('button', { name: 'Add a question' }))
    fireEvent.change(screen.getByLabelText(/What we need to learn/), { target: { value: 'How patients find out today that a refill is ready' } })
    use(screen.getByLabelText(/patients phone because they cannot see the refill status/))
    use(document.querySelector('[data-pz-id="discovery.form.save"]'))
    await waitFor(() => expect(store.items[0].researchPlan[0].hypothesisIds).toEqual([store.items[0].hypotheses[0].id]))
    const plan = await screen.findByRole('region', { name: 'The plan' })
    expect(within(plan).getByRole('rowheader', { name: 'User interviews' })).toBeTruthy()
    expect(plan.textContent).toMatch(/1 question, about \d+ weeks?/)
    expect(screen.queryByText(/Open hypotheses no question checks yet/)).toBeNull()
  })
})
