// The hypothesis register on screen, D2 (Client Discovery update §3.5; tests
// 2, 3, 4, 5, 6 and 12 of §7): adding one, drafting from Define with the model
// mocked, drafts pending review in the register and in Review, only you set
// the status, and readiness computed by code.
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
const api = vi.hoisted(() => ({ retrieve: vi.fn() }))
vi.mock('../../core/api.js', () => ({
  auditCopilot: vi.fn(async () => ({})), exportSprintPdf: vi.fn(),
  researchHealth: vi.fn(async () => ({ health: { ok: true } })), researchSearch: vi.fn(), planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(),
  attachmentInfo: vi.fn(async () => ({ maxBytes: 1024, types: ['txt'], ollamaRemote: false })),
  listAttachments: vi.fn(async () => ({ attachments: [] })), uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(),
  retrieveAttachments: api.retrieve, attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(), attachmentFile: vi.fn(),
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
// Phases 2 and 3 done: a business model card and a linked intent chain, so
// drafting hypotheses is the next step.
const E = (id, extra) => ({ id, basis: { kind: 'you', note: '', source: null, fields: [] }, hypothesisIds: [], origin: 'you', model: null, review: null, history: [], createdAt: '2026-12-01T00:00:00Z', ...extra })
const DISCOVERED = {
  businessModel: [E('dx_1', { kind: 'canvas', block: 'value', text: 'Refills without a phone call.' })],
  operationsMap: [], stakeholders: [],
  intents: [
    E('in_b', { kind: 'business', text: 'Fewer refill calls.', serves: [] }),
    E('in_u', { kind: 'user', text: 'see when my refill is ready', serves: ['in_b'] }),
    E('in_s', { kind: 'ui', screen: 'Refill status', text: 'See the status of a refill', serves: ['in_u'] }),
  ],
}
const client = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'The client: Patients keep phoning', problemStatement: PROBLEM,
  clientProfile: { clientName: 'Northwind', problemYours: PROBLEM, industry: 'Retail pharmacy' },
  knownUnknown: { problemYours: { state: 'known-client' } }, anonymize: { enabled: true, alias: '' },
  hypotheses: [], hypothesisRuns: [], reviewItems: [], updatedAt: '2026-12-01T00:00:00Z', ...DISCOVERED, ...extra,
})
const DRAFTS = JSON.stringify({ hypotheses: [
  { statement: 'We believe that the client loses staff hours to refill calls because patients cannot see refill status.', type: 'operations', basedOn: ['problemYours'], files: [1], howToCheck: 'Ask how many calls a day are about refills.', wouldChangeIf: 'Most calls are about stock.' },
  { statement: 'We believe that older patients prefer the phone because they distrust apps.', type: 'user', basedOn: [], files: [], howToCheck: 'Ask store managers.', wouldChangeIf: 'Many patients use the website.' },
] })
const hyp = (extra) => ({ id: 'h1', statement: 'We believe that store managers want fewer calls because calls interrupt dispensing.', type: 'stakeholder', basis: { kind: 'you', fields: [], files: [] }, status: 'assumed', risk: null, method: '', changeIf: '', origin: 'you', review: null, history: [], createdAt: '2026-12-01T00:00:00Z', ...extra })

beforeEach(() => {
  store.items = []; store.saved = []; llm.answer = DRAFTS; llm.calls = []
  api.retrieve.mockReset()
  api.retrieve.mockImplementation(async () => ({ passages: [{ attachmentId: 'at_1', name: 'Northwind brief.txt', n: 0, text: 'Northwind has 14 stores.' }], storedOnly: [] }))
})

const card = (statement) => screen.getByText(statement).closest('[data-pz-id="validate.hypothesis"]')

describe('the register (CD-4)', () => {
  it('opens on phase 5 with an empty state, and Draft from Define is the one primary', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=validate')
    expect(await screen.findByRole('heading', { level: 2, name: 'Hypotheses' })).toBeTruthy()
    expect(screen.getByText('No hypotheses yet')).toBeTruthy()
    // The header gives only the reason; the screen's own button is the primary (PZ-UX-011).
    expect(document.querySelector('[data-pz-id="client.next-step"]')).toBeNull()
    const draft = document.querySelector('[data-pz-id="validate.draft"]')
    expect(draft.className).toMatch(/\bpz-agent-button\b/)
    // Questions to ask, further down, keeps its own Draft button (every Draft button is the gradient, 2026-12-07).
    expect([...document.querySelectorAll('button')].filter((b) => !b.closest('[data-pz-id="validate.questions"]') && /\bpz-agent-button\b/.test(b.className) && /\btext-page\b/.test(b.className))).toHaveLength(1)
    // Readiness is a small button with the headline numbers; the details open in a dialog.
    const readyBtn = document.querySelector('[data-pz-id="validate.readiness.open"]')
    expect(readyBtn.textContent).toMatch(/Readiness: 0 hypotheses, 0 high priority/)
    expect(document.querySelector('[data-pz-id="validate.readiness"]')).toBeNull()
    readyBtn.focus()
    fireEvent.click(readyBtn)
    const dialog = screen.getByRole('dialog', { name: 'Readiness to validate' })
    expect(within(dialog).getByText(/6 areas with no information/)).toBeTruthy()
    expect(document.activeElement).toBe(dialog)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(readyBtn)
  })

  it('adds a hypothesis you write; its status follows where it came from, and confidence is computed', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=validate')
    fireEvent.click(await screen.findByRole('button', { name: 'Add hypothesis' }))
    expect(screen.getAllByRole('button', { name: /^Add/ }).map((b) => b.textContent)).toEqual(['Add hypothesis', 'Add to the register'])   // Questions to ask is its own tab now (2026-12-08)
    fireEvent.change(screen.getByLabelText(/Statement/), { target: { value: 'short' } })
    fireEvent.click(document.querySelector('[data-pz-id="validate.form.save"]'))
    expect(screen.getByText(/at least 20 characters/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Statement/), { target: { value: 'We believe that pharmacists lose an hour a day to calls because there is no status page.' } })
    fireEvent.change(screen.getByLabelText(/^Type/), { target: { value: 'operations' } })
    fireEvent.change(screen.getByLabelText(/^Where it came from/), { target: { value: 'client' } })
    fireEvent.change(screen.getByLabelText(/^Risk if it is wrong/), { target: { value: 'high' } })
    fireEvent.click(document.querySelector('[data-pz-id="validate.form.save"]'))
    await waitFor(() => expect(store.items[0].hypotheses).toHaveLength(1))
    expect(store.items[0].hypotheses[0]).toMatchObject({ status: 'client-reported', type: 'operations', risk: 'high', origin: 'you' })
    const c = await waitFor(() => card('We believe that pharmacists lose an hour a day to calls because there is no status page.'))
    expect(within(c).getByText('Client-reported', { selector: 'span' })).toBeTruthy()
    expect(within(c).getByText(/The client said so; not yet checked/)).toBeTruthy()
    expect(within(c).getByText('High', { selector: 'span.font-data' })).toBeTruthy()   // priority: high risk × medium confidence = 6
  })
})

describe('drafting from Define (CD-20, tests 4, 5 and 6)', () => {
  it('sends masked facts and only readable files, asks for JSON, and adds drafts pending review', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=validate')
    fireEvent.click(await screen.findByRole('button', { name: 'Draft from Define' }))
    await waitFor(() => expect(store.items[0].hypotheses).toHaveLength(2))
    const sent = llm.calls[0].messages.map((m) => m.content).join('\n')
    expect(sent).not.toMatch(/Northwind/)                                   // masked, files included
    expect(sent).toMatch(/\[F1\] The client brief\.txt: The client has 14 stores\./)
    expect(llm.calls[0].opts.format).toBe('json')
    expect(api.retrieve).toHaveBeenCalledWith('c1', PROBLEM, { k: 2 })     // the server's permission-checked retrieval only
    expect(store.items[0].hypothesisRuns[0].raw).toBe(DRAFTS)
    expect(store.items[0].hypotheses.every((h) => h.review === 'pending' && h.origin === 'model')).toBe(true)

    expect(await screen.findByRole('heading', { name: 'Drafts to review (2)' })).toBeTruthy()
    const first = card('We believe that the client loses staff hours to refill calls because patients cannot see refill status.')
    expect(within(first).getByText('Pending review')).toBeTruthy()
    expect(within(first).getByText('Hypothesis')).toBeTruthy()
    expect(within(first).getByText(/Pending review: a model draft adds no confidence/)).toBeTruthy()
    expect(within(first).getByText(/file: The client brief\.txt/)).toBeTruthy()
    fireEvent.click(document.querySelector('[data-pz-id="validate.readiness.open"]'))
    const panel = document.querySelector('[data-pz-id="validate.readiness"]')
    expect(within(panel).getByText(/2 drafts wait for review and are not counted/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Review (2)' })).toBeTruthy()
  })

  it('accept counts a draft, reject removes it; the Review queue agrees', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=validate')
    fireEvent.click(await screen.findByRole('button', { name: 'Draft from Define' }))
    await screen.findByRole('heading', { name: 'Drafts to review (2)' })
    fireEvent.click(within(card('We believe that older patients prefer the phone because they distrust apps.')).getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(store.items[0].hypotheses).toHaveLength(1))
    fireEvent.click(within(card('We believe that the client loses staff hours to refill calls because patients cannot see refill status.')).getByRole('button', { name: 'Accept' }))
    await waitFor(() => expect(store.items[0].hypotheses[0].review).toBe('accepted'))
    expect(store.items[0].reviewItems.map((r) => r.state).sort()).toEqual(['approved', 'rejected'])
    expect(await screen.findByRole('heading', { name: 'Register (1)' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Review \(/ })).toBeNull()
  })

  it('a draft accepted from the Review queue joins the register', async () => {
    store.items = [client()]
    open('/sprints/c1?phase=validate')
    fireEvent.click(await screen.findByRole('button', { name: 'Draft from Define' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Review (2)' }))
    const hub = await screen.findByRole('dialog', { name: /^Review \(/ })
    fireEvent.click((await within(hub).findAllByRole('button', { name: 'Approve' }))[0])
    await waitFor(() => expect(store.items[0].hypotheses.filter((h) => h.review === 'accepted')).toHaveLength(1))
  })

  it('says so when the model returns nothing usable, and keeps its answer', async () => {
    llm.answer = 'Sorry, I cannot help.'
    store.items = [client()]
    open('/sprints/c1?phase=validate')
    fireEvent.click(await screen.findByRole('button', { name: 'Draft from Define' }))
    await waitFor(() => expect(store.items[0].hypothesisRuns).toHaveLength(1))
    expect(store.items[0].hypothesisRuns[0]).toMatchObject({ count: 0, raw: 'Sorry, I cannot help.', problem: expect.stringMatching(/expected form/) })
    expect(store.items[0].hypotheses).toHaveLength(0)
  })
})

describe('only you settle a hypothesis (invariant 2)', () => {
  it('marking it Validated records what you learned and makes it Done', async () => {
    store.items = [client({ hypotheses: [hyp()] })]
    open('/sprints/c1?phase=validate')
    const c = await waitFor(() => card(hyp().statement))
    expect(within(c).getByText('Risk not set; counted as Medium.')).toBeTruthy()
    fireEvent.click(within(c).getByRole('radio', { name: 'High' }))
    await waitFor(() => expect(store.items[0].hypotheses[0].risk).toBe('high'))
    fireEvent.change(within(card(hyp().statement)).getByLabelText(/Evidence status/), { target: { value: 'validated' } })
    await waitFor(() => expect(store.items[0].hypotheses[0].status).toBe('validated'))
    expect(store.items[0].hypotheses[0].history.at(-1)).toMatchObject({ by: 'you', from: 'assumed', to: 'validated' })
    const learned = await within(card(hyp().statement)).findByLabelText('What you learned')
    fireEvent.change(learned, { target: { value: 'Three store managers confirmed it.' } })
    fireEvent.blur(learned)
    await waitFor(() => expect(store.items[0].hypotheses[0].outcome).toBe('Three store managers confirmed it.'))
    expect(within(card(hyp().statement)).getByText('Done', { selector: 'span.font-data' })).toBeTruthy()
  })

  it('delete asks first', async () => {
    store.items = [client({ hypotheses: [hyp()] })]
    open('/sprints/c1?phase=validate')
    fireEvent.click(await screen.findByRole('button', { name: 'Delete this hypothesis' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))
    expect(store.items[0].hypotheses).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Delete this hypothesis' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(store.items[0].hypotheses).toHaveLength(0))
  })
})
