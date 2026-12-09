// Personas in phase 3 and the CX & UX research phase (Client Discovery
// update §3.3, §3.4, CD-8 to CD-10; D4): persona cards say they are a
// hypothesis, a drafted journey waits for review in the grid, screenshots are
// offered only with a vision model chosen in Settings, and what you write
// about the interface is saved with the project.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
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
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))
const chat = vi.hoisted(() => ({ reply: '', calls: [] }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* (messages, opts) { chat.calls.push({ messages, opts }); yield chat.reply }) }))
vi.mock('../../core/api.js', () => ({
  auditCopilot: vi.fn(async () => ({})), scoutIdeas: vi.fn(), exportSprintPdf: vi.fn(),
  researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })), planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 1024, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import { setOllamaVisionModel } from '../../lib/llm/ollamaConfig.js'

const at = (path) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/sprints/:id" element={<SprintWorkspace />} /></Routes></MemoryRouter>)
const e = (id, x) => ({ id, basis: { kind: 'you' }, hypothesisIds: [], origin: 'you', review: null, history: [], ...x })
const client = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: refills', problemStatement: 'Patients keep phoning about repeat prescriptions.',
  clientProfile: { problemYours: 'Patients keep phoning about repeat prescriptions.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [],
  intents: [e('in_u', { kind: 'user', text: 'see when my refill is ready', serves: [] })], ...extra,
})

beforeEach(() => { store.items = []; store.saved = []; chat.reply = ''; chat.calls = [] })
afterEach(() => setOllamaVisionModel(''))

describe('personas (in Research since 2026-12-08)', () => {
  it('adds a persona linked to a user intent; the card says it is a hypothesis', async () => {
    store.items = [client()]
    at('/sprints/c1?phase=research&part=personas')
    expect(await screen.findByText('No personas yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add persona' }))
    fireEvent.change(screen.getByLabelText(/Who they are/), { target: { value: 'Shift worker on repeat medication' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /see when my refill is ready/ }))
    fireEvent.click(document.querySelector('[data-pz-id="discovery.form.save"]'))
    await waitFor(() => expect(store.items[0].personas[0]).toMatchObject({ kind: 'personas', intentIds: ['in_u'] }))
    const cards = await screen.findByRole('region', { name: 'Personas (1)' })
    expect(cards.textContent).toMatch(/User intents: see when my refill is ready/)
    expect(cards.textContent).toMatch(/Hypothesis: not based on research\./)
  })
})

describe('CX & UX research (phase 4)', () => {
  const persona = e('dx_p', { kind: 'personas', text: 'Shift worker', intentIds: ['in_u'] })

  it('a drafted journey waits in the grid as Pending review, and counts for nothing until accepted', async () => {
    store.items = [client({ personas: [persona], journeys: [] })]
    chat.reply = JSON.stringify({ stages: [{ stage: 'Asks for a refill', actions: 'Phones the store', emotion: 'Worried', feeling: 2, pain: 'Nobody answers' }] })
    at('/sprints/c1?phase=define&part=journeys')                          // journey maps are in Problem definition
    const draft = await screen.findByRole('button', { name: 'Draft the journey' })
    // The project's next step is elsewhere (the business model), so the action bar keeps the one
    // primary and this draft button stays secondary (PZ-UX-011: one primary per screen).
    expect(screen.getByRole('button', { name: 'Draft the business model' }).className).toMatch(/bg-action/)
    expect(draft.className).not.toMatch(/bg-action/)
    fireEvent.click(draft)
    await waitFor(() => expect(store.items[0].journeys).toHaveLength(4))
    expect(chat.calls[0].messages[1].content).toMatch(/Persona: Shift worker/)
    const map = await screen.findByRole('region', { name: /Journey map, 1 stage/ })
    // The count and the review note are in the page header (user, 2026-12-09: one header).
    expect(screen.getByText(/4 drafts wait for review/)).toBeTruthy()
    expect(within(map).getAllByText('Pending review').length).toBe(4)
    expect(screen.queryByRole('figure')?.textContent ?? '').toMatch(/0 of 0|^$/)
    const stage = map.querySelector('thead [data-pz-id="discovery.entry"]')
    fireEvent.click(within(stage).getByRole('button', { name: 'Accept' }))
    await waitFor(() => expect(store.items[0].journeys.find((x) => x.kind === 'stage').review).not.toBe('pending'))
    expect(await screen.findByText(/How it feels, stage by stage/)).toBeTruthy()
    expect(screen.getByText(/Drawn by PointZero from the accepted Emotions cells you rated \(0 of 1 stages\)/)).toBeTruthy()
  })

  it('screenshots are offered only with a model for screenshots, and the description is saved', async () => {
    store.items = [client()]
    at('/sprints/c1?phase=research&part=review')
    await screen.findByLabelText(/The interface, in your words/)
    expect(screen.getByText('To include screenshots, choose a model for screenshots in Settings.')).toBeTruthy()
    expect(document.querySelector('[data-pz-id="research.ux.shots"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Draft findings' }).disabled).toBe(true)
    const box = screen.getByLabelText(/The interface, in your words/)
    fireEvent.change(box, { target: { value: 'The refill form returns to the home page with no message.' } })
    fireEvent.blur(box)
    await waitFor(() => expect(store.items[0].uxSource).toEqual({ text: 'The refill form returns to the home page with no message.' }))
    expect(screen.getByRole('button', { name: 'Draft findings' }).disabled).toBe(false)
    expect(screen.getByText(/Jakob Nielsen's 10 usability heuristics|No findings yet/)).toBeTruthy()
  })

  it('with a vision model chosen, up to three screenshots can be added', async () => {
    setOllamaVisionModel('qwen2.5vl:3b')
    store.items = [client()]
    at('/sprints/c1?phase=research&part=review')
    await screen.findByLabelText(/The interface, in your words/)
    const input = document.querySelector('[data-pz-id="research.ux.shots"]')
    expect(input).toBeTruthy()
    expect(input.getAttribute('accept')).toBe('image/*')
    expect(screen.getByText(/sent only to qwen2\.5vl:3b on this computer/)).toBeTruthy()
  })
})
