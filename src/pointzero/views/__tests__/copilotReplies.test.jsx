// Agent .0 replies in the panel (chat formatting, phase 4): replies render as
// structure, not raw Markdown; labels show on the first message of a run;
// Copy is on every reply; Stop keeps the partial answer; an error shows a
// plain reason and Try again; one polite live region speaks, never per token;
// cited files appear under "Based on"; the source line and the hypothesis
// note are unchanged; focus stays in the message box.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => { store.saved.push(structuredClone(it)); store.items = store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) }),
}))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn(async () => {}) }))
// The model: chunks to stream, an error to throw, or wait for Stop after the chunks.
const model = vi.hoisted(() => ({ chunks: [], error: null, hang: false, gate: null }))
vi.mock('../../lib/llm/ollama.js', () => ({
  streamChat: vi.fn(async function* (_m, o) {
    if (model.error) throw model.error
    for (const c of model.chunks) { yield c; if (model.gate) await model.gate }
    if (model.hang) await new Promise((_, reject) => o?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
  }),
}))
const files = vi.hoisted(() => ({ passages: [] }))
vi.mock('../../core/api.js', () => ({
  auditCopilot: vi.fn(async () => ({})), researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })),
  retrieveAttachments: vi.fn(async () => ({ passages: files.passages, storedOnly: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
  generateImages: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import CopilotPanel from '../copilot/CopilotPanel.jsx'
import GuideLayer from '../copilot/GuideLayer.jsx'
import { setPanelOpen } from '../../core/copilot/host.js'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = () => ({
  id: 's1', title: 'Gym churn', problemStatement: 'Gym owners lose members.', status: 'complete', followUpQuestions: 'Q', problemDiscovery: 'A',
  stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {},
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8 }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
})

function open() {
  render(
    <MemoryRouter initialEntries={['/sprints/s1']}>
      <Routes><Route path="/sprints/:id" element={<><SprintWorkspace /><CopilotPanel /><GuideLayer /></>} /></Routes>
    </MemoryRouter>,
  )
}
const panel = () => screen.getByRole('complementary', { name: 'Agent .0' })
async function ready() {
  open()
  await screen.findAllByText('Gym churn', {}, { timeout: 5000 })
  act(() => setPanelOpen(true))
  await screen.findByLabelText('Message Agent .0')
}
function ask(text) {
  const box = screen.getByLabelText('Message Agent .0')
  fireEvent.change(box, { target: { value: text } })
  fireEvent.keyDown(box, { key: 'Enter' })
}
const live = () => panel().querySelector('[aria-live="polite"]')

beforeEach(() => {
  store.items = [sprint()]; store.saved = []
  Object.assign(model, { chunks: [], error: null, hang: false, gate: null })
  files.passages = []
  setPanelOpen(false)
})

describe('Agent .0 replies in the panel', () => {
  it('renders the reply as structure, with labels, time, AI pill and Copy', async () => {
    await ready()
    model.chunks = ['Owners notice too late.\n\n', '### What to test\n\n', '- Cost: low\n- Reach: high\n\n', '| Channel | Cost |\n| --- | --- |\n| SMS | 4 |\n']
    ask('How do owners find out members are leaving?')
    const h = await within(panel()).findByRole('heading', { name: 'What to test' }, { timeout: 5000 })
    expect(h.tagName).toBe('H3')
    expect(within(panel()).getAllByRole('list').length).toBeGreaterThan(0)
    expect(within(panel()).getByRole('region', { name: 'Table: Channel, Cost' })).toBeTruthy()
    expect(within(panel()).getByText('You')).toBeTruthy()
    expect(within(panel()).getByText('Agent .0')).toBeTruthy()
    expect(within(panel()).getAllByText('AI').length).toBeGreaterThan(0)
    expect(panel().querySelectorAll('time').length).toBe(2)
    expect(within(panel()).getByRole('button', { name: 'Copy reply' })).toBeTruthy()
    // The provenance sentence is unchanged.
    expect(within(panel()).getByText('Written by the model from your project and the app guide: a draft, not verified')).toBeTruthy()
    // Nothing of the raw Markdown shows.
    expect(panel().textContent).not.toMatch(/###|\| --- \|/)
    // Focus stays in the message box.
    expect(document.activeElement).toBe(screen.getByLabelText('Message Agent .0'))
  })

  it('shows labels on the first message of a run only, Copy on every reply', async () => {
    store.items = [{ ...sprint(), copilotHistory: [
      { id: 'a', role: 'user', text: 'First', at: '2026-12-09T10:00:00Z' },
      { id: 'b', role: 'copilot', text: 'One.', source: 'model', at: '2026-12-09T10:00:05Z' },
      { id: 'c', role: 'copilot', text: 'Two.', source: 'model', at: '2026-12-09T10:00:06Z' },
      { id: 'd', role: 'user', text: 'Second', at: '2026-12-09T10:01:00Z' },
      { id: 'e', role: 'user', text: 'Third', at: '2026-12-09T10:01:05Z' },
    ] }]
    await ready()
    await within(panel()).findByText('Two.', {}, { timeout: 5000 })
    expect(within(panel()).getAllByText('Agent .0').length).toBe(1)
    expect(within(panel()).getAllByText('You').length).toBe(2)
    expect(within(panel()).getAllByRole('button', { name: 'Copy reply' }).length).toBe(2)
  })

  it('keeps the partial answer on Stop, marked incomplete, with Ask again', async () => {
    await ready()
    model.chunks = ['Members leave when ', 'payments bounce']
    model.hang = true
    ask('Why do members leave?')
    await within(panel()).findByText(/payments bounce/, {}, { timeout: 5000 })
    expect(live().textContent).toBe('Agent .0 is writing')
    fireEvent.click(within(panel()).getByRole('button', { name: 'Stop' }))
    expect(await within(panel()).findByText('Stopped. The answer above is incomplete.', {}, { timeout: 5000 })).toBeTruthy()
    expect(within(panel()).getByText('Members leave when payments bounce')).toBeTruthy()
    expect(within(panel()).getByRole('button', { name: 'Ask again' })).toBeTruthy()
    expect(live().textContent).toBe('Stopped')
    await waitFor(() => expect(store.items[0].copilotHistory.at(-1)).toMatchObject({ stopped: true, text: 'Members leave when payments bounce', question: 'Why do members leave?' }))
  })

  it('shows a plain reason on an error, never the raw message, and Try again asks once more', async () => {
    await ready()
    model.error = new TypeError('Failed to fetch http://127.0.0.1:11434/api/chat at stack line 42')
    ask('Why do members leave?')
    const alert = await within(panel()).findByRole('alert', {}, { timeout: 5000 })
    expect(alert.textContent).toMatch(/Agent \.0 could not answer/)
    expect(alert.textContent).toMatch(/Check that Ollama is running/)
    expect(panel().textContent).not.toMatch(/11434|stack line|Failed to fetch/)
    model.error = null
    model.chunks = ['Because payments bounce.']
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await within(panel()).findByText('Because payments bounce.', {}, { timeout: 5000 })).toBeTruthy()
    expect(within(panel()).getAllByText('Why do members leave?').length).toBe(1)   // not asked twice
  })

  it('offers model settings and Try again when the model returns nothing', async () => {
    await ready()
    model.chunks = ['']
    ask('Why do members leave?')
    expect(await within(panel()).findByRole('button', { name: 'Open model settings' }, {}, { timeout: 5000 })).toBeTruthy()
    expect(within(panel()).getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('has one polite live region, outside the list, that does not repeat the stream', async () => {
    await ready()
    let release
    model.gate = new Promise((r) => { release = r })
    model.chunks = ['First part. ', 'Second part.']
    ask('Explain churn')
    await within(panel()).findByText(/First part/, {}, { timeout: 5000 })
    expect(panel().querySelectorAll('[aria-live]').length).toBe(1)
    expect(live().textContent).toBe('Agent .0 is writing')
    expect(panel().querySelector('[aria-busy="true"]')).toBeTruthy()
    model.gate = null
    release()
    await waitFor(() => expect(live().textContent).toBe('Agent .0 replied'), { timeout: 5000 })
  })

  it('lists cited files under "Based on" and makes the tag a source button', async () => {
    files.passages = [{ attachmentId: 'att1', name: 'interview-notes.md', n: 0, text: 'Owner A finds out when the payment bounces.' }]
    await ready()
    model.chunks = ['Owners find out when payments bounce [F1].']
    ask('What do the interview notes say about how owners find out?')
    const chip = await within(panel()).findByRole('button', { name: 'Source F1: interview-notes.md, passage 1' }, { timeout: 5000 })
    expect(chip).toBeTruthy()
    expect(within(panel()).getByText('Based on')).toBeTruthy()
    expect(panel().querySelector('[data-pz-id="copilot.citation"][data-pz-entity-id="att1"]')).toBeTruthy()
  })

  it('keeps the hypothesis note for an unsourced "validated"', async () => {
    await ready()
    model.chunks = ['Churn alerts are validated by owners.']
    ask('Are churn alerts wanted?')
    expect(await within(panel()).findByText(/treat it as a hypothesis until you check it/, {}, { timeout: 5000 })).toBeTruthy()
  })

  it('renders markup from the model as text', async () => {
    await ready()
    model.chunks = ['<img src=x onerror="window.__pwned=1"> [x](javascript:window.__pwned=2)']
    ask('Say something')
    await within(panel()).findByText(/<img src=x/, {}, { timeout: 5000 })
    expect(panel().querySelector('img')).toBeNull()
    expect([...panel().querySelectorAll('a')].some((a) => /javascript/i.test(a.getAttribute('href')))).toBe(false)
    expect(window.__pwned).toBeUndefined()
  })
})
