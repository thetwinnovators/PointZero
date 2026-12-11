// Phases 2 and 3 of Understand a client on screen, D3 (Client Discovery
// update §3.2–3.3; CD-7, CD-20, test 14 of §7): the Business Model Canvas,
// drafts from Define pending review with the model mocked, the intent map with
// its gaps as text (keyboard and screen reader), the screen inventory export,
// and discovery drafts decided in Review.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => {
    store.saved.push(structuredClone(it))
    store.items = store.items.map((x) => (x.id === it.id ? structuredClone(it) : x))
  }),
  deleteItem: vi.fn(),
}))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))
const llm = vi.hoisted(() => ({ answer: '', calls: [] }))
vi.mock('../../lib/llm/ollama.js', () => ({
  streamChat: vi.fn(async function* (messages, opts) { llm.calls.push({ messages, opts }); yield llm.answer }),
}))
vi.mock('../../core/api.js', () => ({
  auditCopilot: vi.fn(async () => ({})), exportSprintPdf: vi.fn(),
  researchHealth: vi.fn(async () => ({ health: { ok: true } })), researchSearch: vi.fn(), planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(),
  attachmentInfo: vi.fn(async () => ({ maxBytes: 1024, types: ['txt'], ollamaRemote: false })),
  listAttachments: vi.fn(async () => ({ attachments: [] })), uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(),
  retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(), attachmentFile: vi.fn(),
}))
const saved = vi.hoisted(() => ({ files: [] }))
vi.mock('../sprint/downloads.js', () => ({
  fileName: () => 'northwind',
  saveBlob: vi.fn((blob, name) => saved.files.push({ blob, name })),
  downloadSprintPdf: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import ReviewRepository from '../review/ReviewRepository.jsx'

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/sprints/:id" element={<><SprintWorkspace /><Where /><ReviewRepository /></>} /></Routes>
  </MemoryRouter>,
)

const PROBLEM = 'Patients keep phoning Northwind to ask whether repeat prescriptions are ready.'
const E = (id, extra) => ({ id, basis: { kind: 'you', note: '', source: null, fields: [] }, hypothesisIds: [], origin: 'you', model: null, review: null, history: [], createdAt: '2026-12-01T00:00:00Z', ...extra })
const client = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'The client: Patients keep phoning', problemStatement: PROBLEM,
  clientProfile: { clientName: 'Northwind', problemYours: PROBLEM, industry: 'Retail pharmacy' },
  knownUnknown: { problemYours: { state: 'known-client' } }, anonymize: { enabled: true, alias: '' },
  hypotheses: [], hypothesisRuns: [], reviewItems: [], businessModel: [], operationsMap: [], stakeholders: [], intents: [], discoveryRuns: [],
  updatedAt: '2026-12-01T00:00:00Z', ...extra,
})
// A linked chain, plus a business intent nothing serves (one gap).
const INTENTS = [
  E('in_b', { kind: 'business', text: 'Fewer refill calls to Northwind stores.', serves: [] }),
  E('in_u', { kind: 'user', text: 'see when my refill is ready', serves: ['in_b'] }),
  E('in_s', { kind: 'ui', screen: 'Refill status', text: 'See the status of each refill', communicate: 'What to do if it is out of stock', serves: ['in_u'] }),
  E('in_lone', { kind: 'business', text: 'Grow online orders.', serves: [] }),
]

beforeEach(() => { store.items = []; store.saved = []; llm.answer = ''; llm.calls = []; saved.files = [] })

describe('Business context (phase 2)', () => {
  it('Draft from Define is the one primary; a card you add lands in its block and the summary', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=business')
    expect(await screen.findByRole('heading', { level: 2, name: 'Business canvas' })).toBeTruthy()
    expect(document.querySelector('[data-pz-id="client.next-step"]')).toBeNull()      // the screen's own button is the primary
    expect(document.querySelector('[data-pz-id="business.draft"]').className).toMatch(/\bpz-agent-button\b/)
    expect(document.querySelectorAll('[data-pz-id="business.canvas.block"]')).toHaveLength(9)
    fireEvent.click(screen.getByRole('button', { name: 'Add the first card to Value propositions' }))
    fireEvent.change(screen.getByLabelText(/What you think/), { target: { value: 'Patients choose Northwind for its friendly pharmacists.' } })
    fireEvent.click(document.querySelector('[data-pz-id="discovery.form.save"]'))
    await waitFor(() => expect(store.items[0].businessModel).toHaveLength(1))
    expect(store.items[0].businessModel[0]).toMatchObject({ block: 'value', origin: 'you', review: null })
    const block = document.querySelector('[data-pz-id="business.canvas.block"][data-pz-entity-id="value"]')
    expect(await within(block).findByText(/friendly pharmacists/)).toBeTruthy()
  })

  it('drafts are pending review and count for nothing until accepted (CD-20)', async () => {
    store.items = [client()]
    llm.answer = JSON.stringify({ cards: [{ block: 'Revenue streams', text: 'Most revenue comes from NHS prescription fees.', basedOn: ['industry'] }] })
    open('/sprints/c1?phase=business')
    fireEvent.click(await screen.findByRole('button', { name: 'Draft from Define' }))
    expect(await screen.findByRole('heading', { name: 'Drafts to review (1)' })).toBeTruthy()
    expect(store.items[0].businessModel[0]).toMatchObject({ block: 'revenue', origin: 'model', review: 'pending' })
    expect(store.items[0].discoveryRuns[0].raw).toBe(llm.answer)          // the raw answer is kept
    const facts = llm.calls[0].messages.map((m) => m.content).join('\n')
    expect(facts).not.toMatch(/Northwind/)                                  // masked: Anonymize is on
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    await waitFor(() => expect(store.items[0].businessModel[0].review).toBe('accepted'))
    expect(store.items[0].reviewItems[0].state).not.toBe('pending')
  })
})

// Usability test, 2026-12-03 (F6): "I pressed Draft the business model and it
// only changed tabs." The header's draft step opens the phase and drafts.
describe("the header's draft step drafts, not only opens the phase", () => {
  it('"Draft the business model" from Define opens Business and starts the draft', async () => {
    store.items = [client()]
    llm.answer = JSON.stringify({ cards: [{ block: 'Revenue streams', text: 'Most revenue comes from NHS prescription fees.', basedOn: ['industry'] }] })
    open('/sprints/c1?phase=frame')
    const next = await waitFor(() => { const b = document.querySelector('[data-pz-id="client.next-step"]'); expect(b).toBeTruthy(); return b })
    expect(next.textContent).toMatch(/Draft the business model/)
    fireEvent.click(next)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/phase=business/))
    expect(await screen.findByRole('heading', { name: 'Drafts to review (1)' })).toBeTruthy()
    expect(llm.calls).toHaveLength(1)                                      // drafted once, not twice
    expect(store.items[0].businessModel[0]).toMatchObject({ origin: 'model', review: 'pending' })   // still yours to accept
  })

  it('opening Business by its tab does not draft', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=business')
    await screen.findByRole('heading', { level: 2, name: 'Business canvas' })
    await new Promise((r) => setTimeout(r, 50))
    expect(llm.calls).toHaveLength(0)
  })
})

// Usability test, 2026-12-03 (F7): "It made the hypothesis, but where did it go?"
describe('making a hypothesis from an entry shows where it went', () => {
  it('a toast with the count and Show me; the button reads Added; Show me focuses and lights the row', async () => {
    const { default: ToastContainer } = await import('../../ui/ToastContainer.jsx')
    const { _reset } = await import('../../ui/toastStore.js')
    _reset()
    store.items = [client({ businessModel: [E('dx_1', { kind: 'canvas', block: 'revenue', text: 'Mostly NHS prescription fees.' })] })]
    render(
      <MemoryRouter initialEntries={['/sprints/c1?phase=business']}>
        <Routes><Route path="/sprints/:id" element={<><SprintWorkspace /><Where /><ToastContainer /></>} /></Routes>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Add to the register' }))
    const statement = screen.getByLabelText(/^Statement/)
    expect(statement.value).toBe("We believe that this is true of the client's revenue streams: Mostly NHS prescription fees.")
    const add = within(screen.getByRole('dialog')).getByRole('button', { name: 'Add to the register' })
    fireEvent.click(add)
    fireEvent.click(add)                                                     // a double press adds it once
    const toast = await screen.findByText('Hypothesis added to the register')
    expect(toast.closest('[role="status"]')).toBeTruthy()                  // announced
    expect(screen.getByText(/The register now has 1 hypothesis\./)).toBeTruthy()
    expect(store.items[0].hypotheses).toHaveLength(1)
    const h = store.items[0].hypotheses[0]
    expect(store.items[0].businessModel[0].hypothesisIds).toEqual([h.id])
    const btn = document.querySelector('[data-pz-id="discovery.entry.to-register"]')
    expect(btn.textContent).toBe('Added')
    expect(btn.getAttribute('aria-disabled')).toBe('true')
    expect(document.querySelector('[data-pz-id="discovery.entry.show-hypothesis"]')).toBeTruthy()   // lasting, after the toast goes
    fireEvent.click(screen.getByRole('button', { name: 'Show me' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/phase=validate/))
    await waitFor(() => expect(document.activeElement?.dataset?.pzEntityId).toBe(h.id))
    expect(document.activeElement.dataset.pzLit).toBe('true')
    expect(screen.getByRole('heading', { name: 'Hypotheses (1)' })).toBeTruthy()
  })
})

describe('Intents and the value proposition (phase 3, test 14)', () => {
  it('the Value Proposition Canvas, in Ideate: product and customer sides, a card you add lands in its block and the summary', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=ideate&part=value')
    expect(await screen.findByRole('heading', { level: 3, name: 'Product' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Customer' })).toBeTruthy()
    expect(document.querySelectorAll('[data-pz-id="research.value.block"]')).toHaveLength(9)
    fireEvent.click(screen.getByRole('button', { name: 'Add the first card to Fears' }))
    fireEvent.change(screen.getByLabelText(/What you think/), { target: { value: 'Turning up and the medicine is not ready.' } })
    fireEvent.click(document.querySelector('[data-pz-id="discovery.form.save"]'))
    await waitFor(() => expect(store.items[0].valueProposition).toHaveLength(1))
    const fears = document.querySelector('[data-pz-id="research.value.block"][data-pz-entity-id="fears"]')
    expect(within(fears).getByText(/Turning up and the medicine is not ready/)).toBeTruthy()
    const summary = document.querySelector('[data-pz-id="research.value.summary"]')
    expect(summary.textContent).not.toMatch(/Fears/)
    expect(summary.textContent).toMatch(/Wants/)
  })

  it('the map shows gaps with a word and an icon, and every node reads as text', async () => {
    store.items = [client({ businessModel: [E('dx_1', { kind: 'canvas', block: 'value', text: 'Refills without a call.' })], intents: INTENTS })]
    open('/sprints/c1?phase=users')                                       // the old address opens Research's intent map
    expect(await screen.findByRole('heading', { level: 2, name: 'Intent map' })).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/phase=research&part=intents/))
    const nodes = [...document.querySelectorAll('[data-pz-id="users.map.node"]')]
    expect(nodes).toHaveLength(4)
    expect(nodes.every((n) => n.tagName === 'BUTTON')).toBe(true)            // reachable by keyboard
    const lone = nodes.find((n) => n.dataset.pzEntityId === 'in_lone')
    expect(lone.getAttribute('aria-label')).toMatch(/Gap: No user intent serves this business intent\./)
    expect(within(lone).getByText('Gap')).toBeTruthy()
    const user = nodes.find((n) => n.dataset.pzEntityId === 'in_u')
    expect(user.getAttribute('aria-label')).toMatch(/Serves Fewer refill calls/)
    // The panel lists the gap; Show on map locks that intent's links on the map
    // and moves focus to it, without covering the map with its dialog (user, 2026-12-08).
    const aside = document.querySelector('[data-pz-id="users.gaps"]')
    fireEvent.click(within(aside).getByRole('button', { name: /No user intent serves this business intent/ }))
    expect(document.querySelector('[data-pz-id="users.map.locked"]').textContent).toMatch(/Locked on:/)
    expect(document.activeElement).toBe(lone)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('you mark a conflict with a note; it shows on both intents', async () => {
    store.items = [client({ intents: INTENTS })]
    open('/sprints/c1?phase=users')
    fireEvent.click((await screen.findAllByRole('button', { name: /^Business intent: Fewer refill calls/ }))[0])
    fireEvent.click(screen.getByRole('button', { name: 'Mark a conflict' }))
    fireEvent.change(screen.getByLabelText(/Why they conflict/), { target: { value: 'Fewer calls, but patients want a person.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Mark the conflict' }))
    await waitFor(() => expect(store.items[0].intents.filter((e) => e.kind === 'conflict')).toHaveLength(1))
    expect(await screen.findByRole('heading', { name: 'Conflicts you marked (1)' })).toBeTruthy()
  })

  it('the screen inventory has a row per UI intent and exports Markdown and CSV', async () => {
    store.items = [client({ intents: INTENTS })]
    open('/sprints/c1?phase=users')
    fireEvent.click(await screen.findByRole('button', { name: 'Screen inventory' }))     // its own sub-tab (2026-12-09), listed in the stage rail
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('rowheader', { name: 'Refill status' })).toBeTruthy()
    expect(within(table).getByText(/Users: see when my refill is ready/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }))
    expect(saved.files.map((f) => f.name)).toEqual(['northwind-screen-inventory.md', 'northwind-screen-inventory.csv'])
  })

  it('drafted intents can be approved from the Review queue', async () => {
    store.items = [client({ businessModel: [E('dx_1', { kind: 'canvas', block: 'value', text: 'Refills without a call.' })] })]
    llm.answer = JSON.stringify({ business: [{ id: 'B1', intent: 'Cut refill calls to stores' }], user: [], ui: [], conflicts: [] })
    open('/sprints/c1?phase=users')
    fireEvent.click(await screen.findByRole('button', { name: 'Draft from Define' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Review (1)' }))
    const hub = await screen.findByRole('dialog', { name: /^Review \(/ })
    fireEvent.click(await within(hub).findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(store.items[0].intents[0].review).toBe('accepted'))
  })
})
