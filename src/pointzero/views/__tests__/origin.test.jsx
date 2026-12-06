// AI or you, on screen (Phase 5e): AI content carries a chip and a slight
// highlight; your edit turns it into "AI, edited by you"; your own writing
// stays unmarked; the analysis stages say they are the AI's.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => { store.items = store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) }),
}))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield 'Generated questions.' }) }))
vi.mock('../../core/api.js', () => ({
  auditCopilot: vi.fn(async () => ({})), researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 1, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentText: vi.fn(), attachmentFile: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = () => ({
  id: 's1', title: 'Gym churn', problemStatement: 'Gym owners lose members in the first ninety days.', status: 'complete',
  followUpQuestions: '', problemDiscovery: 'My own interview notes.',
  stage1: { what: 'Members drift away' }, stage2: [], stage3: [], stage4: [], stage6: {},
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 7 }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
  provenance: { problemStatement: { by: 'you' }, problemDiscovery: { by: 'you' }, stage5: { by: 'ai', model: 'qwen2.5:7b', via: 'analysis' } },
})
const open = (path) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/sprints/:id" element={<SprintWorkspace />} /></Routes></MemoryRouter>)
// Outside the problem framing, which the analysis wrote and Define shows (user, 2026-12-03).
const chips = () => [...document.querySelectorAll('[data-origin]')].filter((e) => !e.closest('#define-framing')).filter((e) => e.tagName === 'SPAN').map((e) => e.dataset.origin)

beforeEach(() => { store.items = [sprint()] })

describe('AI or you, on screen', () => {
  it('Generate marks the field AI with a highlight; your edit makes it "AI, edited by you"; your own text is unmarked', async () => {
    open('/sprints/s1?phase=define')
    await screen.findByText('Gym churn', { selector: 'h1' })
    expect(chips()).toEqual([])                                                              // all yours so far
    fireEvent.click(await screen.findByRole('tab', { name: 'User interview' }))   // its own page (user, 2026-12-06)
    fireEvent.click(screen.getByRole('button', { name: 'Generate questions' }))
    await waitFor(() => expect(store.items[0].provenance.followUpQuestions).toMatchObject({ by: 'ai', via: 'generate' }))
    await waitFor(() => expect(chips()).toContain('ai'))
    expect(document.querySelector('div[data-origin="ai"]').className).not.toMatch(/pz-ai-wash/)      // no wash: the AI pill is the label (user, 2026-12-05)
    expect(document.querySelector('div[data-origin="ai"]').className).not.toMatch(/border-l/)
    // Read first (user, 2026-12-03): Edit opens the text box.
    fireEvent.click(document.querySelector('[data-pz-id="sprint.generated.edit"][data-pz-entity-id="define.questions.generate"]'))
    const box = document.querySelector('textarea[data-pz-entity-id="define.questions.generate"][data-pz-id="sprint.generated.text"]')
    fireEvent.change(box, { target: { value: 'Generated questions, sharpened by me.' } })
    expect(await screen.findByText('AI, edited by you')).toBeTruthy()
  })

  it('the analysis stages and the pillar scores say they are the AI\'s; the score says PointZero computes it', async () => {
    // The first stage, the problem framing, is read in Define.
    open('/sprints/s1?phase=define')
    await screen.findByText('Gym churn', { selector: 'h1' })
    expect(within(document.querySelector('#define-framing')).getByText('AI').closest('[title]').getAttribute('title')).toMatch(/inferred, from before PointZero recorded this/)
    open('/sprints/s1?phase=decide')
    expect((await screen.findAllByText('Pillar scores: AI')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/PointZero computes the score from them; the AI does not set it/).length).toBeGreaterThan(0)
  })
})
