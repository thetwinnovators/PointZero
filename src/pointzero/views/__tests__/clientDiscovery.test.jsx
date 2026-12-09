// Understand a client, D1 (Client Discovery update §2.4, §3.1; tests 1, 2,
// 3 and 7 of §8): choosing the kind on New project, starting a client
// project, the Define workspace with its tracker, and Anonymize in titles, the
// Projects list and what Copilot is told.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => {
    store.saved.push(structuredClone(it))
    store.items = store.items.some((x) => x.id === it.id) ? store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) : [...store.items, structuredClone(it)]
  }),
  deleteItem: vi.fn(),
  createItem: (title, problemStatement, { mode = 'idea', type = null } = {}) => ({ id: 'vf_new', title, problemStatement, projectMode: mode, projectType: type, status: 'draft', createdAt: 'x', updatedAt: 'x' }),
}))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield '' }) }))
vi.mock('../../core/api.js', () => ({
  scoutIdeas: vi.fn(), auditCopilot: vi.fn(async () => ({})), exportSprintPdf: vi.fn(),
  researchHealth: vi.fn(async () => ({ health: { ok: true } })), researchSearch: vi.fn(), planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(),
  attachmentInfo: vi.fn(async () => ({ maxBytes: 1024, types: ['txt'], ollamaRemote: true })),
  listAttachments: vi.fn(async () => ({ attachments: [] })), uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(),
  retrieveAttachments: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(), attachmentFile: vi.fn(),
}))

import HomeView from '../home/HomeView.jsx'
import IdeasView from '../ideas/IdeasView.jsx'
import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import { getCopilotHost } from '../../core/copilot/host.js'
import { clientFacts } from '../../core/clientDiscovery.js'
import { fileName } from '../sprint/downloads.js'

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const at = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/" element={<><HomeView /><Where /></>} />
      <Route path="/ideas" element={<IdeasView />} />
      <Route path="/sprints/:id" element={<><SprintWorkspace /><Where /></>} />
    </Routes>
  </MemoryRouter>,
)

const PROBLEM = 'Repeat prescriptions are slow: patients call several times to ask whether they are ready.'
const client = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: Repeat prescriptions are slow', problemStatement: PROBLEM,
  clientProfile: { clientName: 'Northwind', problemYours: PROBLEM, industry: 'Retail pharmacy' },
  knownUnknown: { clientName: { state: 'known-client' }, problemYours: { state: 'known-client' } },
  anonymize: { enabled: false, alias: '' }, updatedAt: '2026-12-01T00:00:00Z', ...extra,
})

beforeEach(() => { store.items = []; store.saved = [] })

describe('New project: one start, the kind inferred (CD test 1, Curated Path P2 §7 test 2)', () => {
  it('has no mode to choose; the type follows the answers and can be changed', async () => {
    at('/')
    expect(screen.getByRole('heading', { level: 1, name: 'What problem are we solving today?' })).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: PROBLEM } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByText(/Looks like:/)).toBeNull()                       // not a guess before the question that decides it
    fireEvent.click(screen.getByRole('radio', { name: /^I want to solve a client's problem/ }))
    expect(screen.getByText(/Looks like: Client discovery\./)).toBeTruthy()
    expect(screen.getByText('How client discovery runs')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Change intent' }))
    fireEvent.click(screen.getByRole('radio', { name: /^Idea and users/ }))
    expect(screen.getByText(/Looks like: Idea and users\./)).toBeTruthy()
    expect(screen.getByText(/You chose Idea and users\./)).toBeTruthy()
  })

  it('starting a client project saves its kind, intake and Anonymize, and opens Define', async () => {
    at('/')
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: PROBLEM } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByRole('radio', { name: /^I want to solve a client's problem/ }))
    fireEvent.change(screen.getByLabelText(/Client name/), { target: { value: 'Northwind' } })
    fireEvent.click(screen.getByLabelText(/Anonymize client/))
    expect(await screen.findByText(/model server is on another computer/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue to your path' }))
    const start = screen.getByRole('button', { name: 'Start with step 1: frame the client' })
    expect(start.disabled).toBe(false)
    fireEvent.click(start)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/sprints/vf_new?phase=frame'))
    expect(store.saved[0].intakeAnswers.clientName).toMatchObject({ value: 'Northwind', by: 'you' })
    expect(store.saved[0]).toMatchObject({
      projectMode: 'client_discovery',
      projectType: 'client',
      clientProfile: { problemYours: PROBLEM, clientName: 'Northwind' },
      knownUnknown: { problemYours: { state: 'known-client' }, clientName: { state: 'known-client' } },
      anonymize: { enabled: true, alias: '' },
    })
    expect(store.saved[0].title).not.toMatch(/Northwind/)          // masked from the start
    expect(store.saved[0].title).toMatch(/^The client: /)
    expect(store.saved[0].titleSource).toBe('proposed')
  })

  // Usability test, 2026-12-03: a client project's name can be set at the start, and it is yours.
  it('a name you type for a client project is kept, with the client masked in it', async () => {
    at('/')
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: PROBLEM } })
    // The name sits with your words on the start (user, 2026-12-03).
    fireEvent.change(screen.getByLabelText(/Project name/), { target: { value: 'Northwind refill calls' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByRole('radio', { name: /^I want to solve a client's problem/ }))
    fireEvent.change(screen.getByLabelText(/Client name/), { target: { value: 'Northwind' } })
    fireEvent.click(screen.getByLabelText(/Anonymize client/))
    fireEvent.click(screen.getByRole('button', { name: 'Continue to your path' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start with step 1: frame the client' }))
    await waitFor(() => expect(store.saved[0]).toBeTruthy())
    expect(store.saved[0]).toMatchObject({ title: 'The client refill calls', titleSource: 'user' })
  })
})

describe('Define (CD tests 2 and 3)', () => {
  it('shows the intake, the tracker computed from it, and one next step', async () => {
    store.items = [client()]
    at('/sprints/c1?phase=frame')
    expect(await screen.findByRole('heading', { level: 1, name: /Northwind: Repeat/ })).toBeTruthy()
    const tracker = document.querySelector('[data-pz-id="frame.tracker"]')
    // Two known (name, problem), one assumed (industry), nine unknown.
    expect(within(tracker).getByLabelText('2 Known (from client)')).toBeTruthy()
    expect(within(tracker).getByLabelText('1 Assumed')).toBeTruthy()
    expect(within(tracker).getByLabelText('9 Unknown')).toBeTruthy()
    expect(within(tracker).getByRole('meter').getAttribute('aria-valuenow')).toBe('18')   // (1 + 5) / 34
    // The highest-weight unknown fields, unknown before assumed.
    const finds = [...tracker.querySelectorAll('[data-pz-id="frame.tracker.find"]')].map((b) => b.dataset.pzEntityId)
    expect(finds).toEqual(['problemClient', 'asked', 'success'])
    const next = document.querySelector('[data-pz-id="client.next-step"]')
    expect(next.textContent).toMatch(/Draft the business model/)   // the problem is set, so the business model is next
    expect(document.querySelectorAll('[data-pz-id="client.next-step"]')).toHaveLength(1)
    // Every phase is built now (D4 added CX & UX research): none is locked.
    expect(screen.queryAllByText('In a later update')).toHaveLength(0)
  })

  it('marking where a fact came from moves it to known', async () => {
    store.items = [client()]
    at('/sprints/c1?phase=frame')
    await screen.findByRole('heading', { level: 1 })
    // One chip beside the label opens the choices (UX review X1, user 2026-12-08).
    fireEvent.click(screen.getByRole('button', { name: /^Where "Industry" came from/ }))
    const menu = screen.getByRole('menu', { name: 'Where "Industry" came from' })
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /^Public source/ }))
    await waitFor(() => expect(store.items[0].knownUnknown.industry).toEqual({ state: 'known-public' }))
    expect(await screen.findByLabelText('Source')).toBeTruthy()
    const tracker = document.querySelector('[data-pz-id="frame.tracker"]')
    await waitFor(() => expect(within(tracker).getByLabelText('1 Known (public source)')).toBeTruthy())
  })

  it('.0 gets a masked project and cannot run idea actions on it', async () => {
    store.items = [client({ anonymize: { enabled: true, alias: 'a pharmacy chain' }, title: 'Northwind: Repeat prescriptions are slow' })]
    at('/sprints/c1?phase=frame')
    expect(await screen.findByRole('heading', { level: 1, name: /^A pharmacy chain: Repeat/ })).toBeTruthy()
    expect(screen.getByText('Anonymized')).toBeTruthy()
    const host = getCopilotHost()
    expect(host.kind).toBe('client')
    expect(JSON.stringify(host.latest())).not.toMatch(/Northwind/)
    expect(host.run).toBeUndefined()
  })
})

describe('Anonymize everywhere it shows (CD test 7)', () => {
  it('the Projects list shows the masked title and how much is known, no score', async () => {
    store.items = [client({ anonymize: { enabled: true, alias: '' } })]
    at('/ideas')
    const link = await screen.findByRole('link', { name: /^The client: Repeat/ })
    const card = link.closest('article')
    expect(within(card).getByText("Understand a client's needs")).toBeTruthy()   // its intent (user, 2026-12-06)
    expect(within(card).getByRole('meter', { name: /intake is known/ }).getAttribute('aria-valuenow')).toBe('18')
    expect(within(card).queryByText('Score')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Northwind/)
  })

  it('file names and .0 facts never carry the real name', () => {
    const item = client({ anonymize: { enabled: true, alias: 'a pharmacy chain' }, clientProfile: { ...client().clientProfile, success: "Northwind's calls halve" } })
    expect(fileName(item)).toBe('a-pharmacy-chain-repeat-prescriptions-are-slow')
    const facts = clientFacts(item, { phase: 'frame' })
    expect(facts).not.toMatch(/Northwind/i)
    expect(facts).toMatch(/A pharmacy chain's calls halve/)
    expect(facts).toMatch(/Everything this project produces is a hypothesis/)
    expect(facts).toMatch(/never invent details about the client/)
    expect(facts).toMatch(/Industry \(Assumed\): Retail pharmacy/)
  })
})
