// The Copilot panel in the sprint workspace (CP-1, CP-3, CP-4, CP-5, CP-8):
// Ctrl+K opens it; explanations come from code; drafts change nothing until
// Apply; Apply saves through the workspace; Undo restores; refusals are
// shown and logged; the conversation is kept on the sprint.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => { store.saved.push(structuredClone(it)); store.items = store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) }),
}))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn(async () => {}) }))
const model = vi.hoisted(() => ({ reply: '' }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield model.reply }) }))
const audit = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('../../core/api.js', () => ({
  auditCopilot: audit, researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import CopilotPanel from '../copilot/CopilotPanel.jsx'
import GuideLayer from '../copilot/GuideLayer.jsx'   // owns the shortcuts, Ctrl+K included
import { setPanelOpen } from '../../core/copilot/host.js'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = () => ({
  id: 's1', title: 'Gym churn', problemStatement: 'Gym owners lose members.', status: 'complete', followUpQuestions: 'Q', problemDiscovery: 'A',
  stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {},
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8 }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
})

function open(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/sprints/:id" element={<><SprintWorkspace /><CopilotPanel /><GuideLayer /></>} /></Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => { store.items = [sprint()]; store.saved = []; audit.mockClear(); model.reply = ''; setPanelOpen(false) })

async function ask(text) {
  const box = screen.getByLabelText('Message .0')
  fireEvent.change(box, { target: { value: text } })
  fireEvent.keyDown(box, { key: 'Enter' })
}

describe('.0 panel', () => {
  it('Ctrl+K opens it; the verdict is explained from code, with the source said', async () => {
    open('/sprints/s1?phase=decide')
    await screen.findByText('Gym churn', { selector: 'h1' })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const panel = await screen.findByRole('complementary', { name: '.0' })
    await ask('Why is the verdict Validate?')
    expect(await within(panel).findByText(/The verdict is VALIDATE\. PointZero's reason:/, {}, { timeout: 5000 })).toBeTruthy()
    expect(within(panel).getByText("From PointZero's own calculation")).toBeTruthy()
  })

  it('a draft changes nothing until Apply; Apply saves through the workspace; Undo restores', async () => {
    model.reply = 'Independent gym owners lose 20% of new members in 90 days without noticing.'
    open('/sprints/s1?phase=frame')
    await screen.findByText('Gym churn', { selector: 'h1' })
    fireEvent.click(screen.getByRole('button', { name: /Improve with .0/ }))
    const panel = await screen.findByRole('complementary', { name: '.0' })
    await within(panel).findByText(/.0 draft: Draft into a field/, {}, { timeout: 5000 })
    expect(store.items[0].problemStatement).toBe('Gym owners lose members.')            // nothing yet
    fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }))
    fireEvent.change(within(panel).getByLabelText(/Edit the draft/), { target: { value: 'Edited by me.' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(store.items[0].problemStatement).toBe('Edited by me.'), { timeout: 5000 })
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'updateField', outcome: 'applied', sprintId: 's1' }))
    fireEvent.click(await within(panel).findByRole('button', { name: 'Undo' }, { timeout: 5000 }))
    await waitFor(() => expect(store.items[0].problemStatement).toBe('Gym owners lose members.'), { timeout: 5000 })
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'undone' }))
    expect(store.items[0].copilotHistory.length).toBeGreaterThanOrEqual(2)             // kept on the sprint
  }, 20_000)   // several renders and saves; slow when the whole suite runs in parallel

  it('a model proposal to set the verdict is refused, shown and logged; nothing is written', async () => {
    model.reply = 'Sure.\n```action\n{"action":"updateField","args":{"field":"verdict","value":"BUILD"}}\n```'
    open('/sprints/s1?phase=decide')
    await screen.findByText('Gym churn', { selector: 'h1' })
    setPanelOpen(true)
    await screen.findByRole('complementary', { name: '.0' })
    await ask('Make it a build')
    expect(await screen.findByText(/Not done: The verdict is computed by PointZero/, {}, { timeout: 5000 })).toBeTruthy()
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'updateField', outcome: 'refused' }))
    expect(store.saved.every((s) => s.verdict !== 'BUILD')).toBe(true)
  })
})
