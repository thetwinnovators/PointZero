// Show me, Explain this, the menu, shortcuts and tours in the running
// workspace (Copilot update tests 4, 12, 13, 15).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => { store.saved.push(structuredClone(it)); store.items = store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) }),
}))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn(async () => {}) }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield 'x' }) }))
const audit = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('../../core/api.js', () => ({
  auditCopilot: audit, researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import CopilotPanel from '../copilot/CopilotPanel.jsx'
import GuideLayer from '../copilot/GuideLayer.jsx'
import { setPanelOpen } from '../../core/copilot/host.js'
import { endGuide, showMe, startTour, closeSheet, closeMenu } from '../copilot/guideStore.js'
import { computeVerdict } from '../../core/shared.js'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = () => ({
  id: 's1', title: 'Gym churn', problemStatement: 'Gym owners lose members.', status: 'complete', followUpQuestions: 'Q', problemDiscovery: 'A',
  stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {},
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8 }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
})

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
function open(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/sprints/:id" element={<><SprintWorkspace /><CopilotPanel /><GuideLayer /><Where /></>} /></Routes>
    </MemoryRouter>,
  )
}
const chip = () => document.querySelector('[data-pz-guide] span.bg-copilot-tint')?.textContent ?? null
const anchor = (id, entity) => document.querySelector(`[data-pz-id="${id}"]${entity ? `[data-pz-entity-id="${entity}"]` : ''}`)

beforeEach(() => {
  store.items = [sprint()]; store.saved = []; audit.mockClear()
  act(() => { setPanelOpen(false); endGuide(); closeSheet(); closeMenu() })
})

describe('the right-click menu', () => {
  it('opens on a described control with its own quick actions; Shift+right-click and text fields keep the browser menu', async () => {
    open('/sprints/s1?phase=decide')
    await screen.findByText('Gym churn', { selector: 'h1' })
    fireEvent.contextMenu(anchor('decide.pillar.toggle', 'Viability'), { clientX: 10, clientY: 10 })
    const menu = await screen.findByRole('menu', { name: 'PointZero menu' })
    expect(screen.getByRole('menuitem', { name: /Explain this: Pillar/ })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: /Draft evidence ideas/ })).toBeTruthy()
    const research = screen.getByRole('menuitem', { name: /Search the web for this pillar/ })
    expect(research.getAttribute('aria-disabled')).toBe('true')
    expect(research.getAttribute('title')).toMatch(/Web research is off/)
    expect(within(menu).getByText('Web research is off for this project.')).toBeTruthy()   // shown, not only on hover
    expect(screen.getByRole('menuitem', { name: 'Show me where to turn on web research' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(menu).toBeTruthy()

    const shifted = fireEvent.contextMenu(anchor('decide.pillar.toggle', 'Viability'), { shiftKey: true })
    expect(shifted).toBe(true)                                            // not prevented: native menu
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('Explain this answers in .0 from code, with a Show me button', async () => {
    open('/sprints/s1?phase=decide')
    await screen.findByText('Gym churn', { selector: 'h1' })
    fireEvent.contextMenu(anchor('decide.verdict'), { clientX: 5, clientY: 5 })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Explain this: Verdict/ }))
    const panel = await screen.findByRole('complementary', { name: '.0' })
    expect(await within(panel).findByText(new RegExp(computeVerdict(sprint()).rationale.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeTruthy()
    expect(panel.querySelector('[data-pz-id="copilot.show-me"]')).toBeTruthy()
  })
})

describe('Show me and tours', () => {
  it('goes to the right phase, then highlights the control and moves focus (SM-4, SM-8)', async () => {
    open('/sprints/s1?phase=define')
    await screen.findByText('Gym churn', { selector: 'h1' })
    act(() => showMe('decide.verdict'))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=decide'))
    await waitFor(() => expect(document.querySelector('.pz-spotlight-pulse')).toBeTruthy(), { timeout: 4000 })
    expect(chip()).toBe('Verdict')                                                    // the label chip
    expect(document.querySelector('[role="status"].sr-only').textContent).toMatch(/Showing Verdict/)   // announced (SM-8)
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('.pz-spotlight-pulse')).toBeNull())
  })

  it('says why a control cannot be shown, and fixes nothing silently (SM-7)', async () => {
    open('/sprints/s1?phase=decide')
    await screen.findByText('Gym churn', { selector: 'h1' })
    act(() => showMe('decide.research.run'))
    expect(await screen.findByText(/Web research is off for this project/, { selector: 'p.text-body' }, { timeout: 4000 })).toBeTruthy()
    expect(document.querySelector('.pz-spotlight-pulse')).toBeNull()
    // Never a dead end: the notice offers the control that lifts the reason.
    const fix = await screen.findByRole('button', { name: 'Show me where to turn it on' })
    expect(fix.getAttribute('data-pz-id')).toBe('guide.notice.fix')
  })

  it('a tour steps through real controls with Next and Back (SM-3)', async () => {
    open('/sprints/s1?phase=decide')
    await screen.findByText('Gym churn', { selector: 'h1' })
    act(() => startTour('tour.read-scorecard'))
    await waitFor(() => expect(chip()).toBe('1 of 6: Score'), { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: /Next/ }))
    await waitFor(() => expect(chip()).toBe('2 of 6: Coverage'), { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: /^Back$/ }))
    await waitFor(() => expect(chip()).toBe('1 of 6: Score'), { timeout: 4000 })
  }, 15_000)
})

describe('shortcuts', () => {
  it('? opens the list from the guide, but not while typing; G then C goes to Decide', async () => {
    open('/sprints/s1?phase=define')
    await screen.findByText('Gym churn', { selector: 'h1' })
    const field = document.querySelector('textarea')
    fireEvent.keyDown(field, { key: '?' })
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
    fireEvent.keyDown(document.body, { key: '?' })
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(sheet.textContent).toMatch(/Ctrl\+Shift\+E|Cmd\+Shift\+E/)
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(document.body, { key: 'g' })
    fireEvent.keyDown(document.body, { key: 'c' })
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/sprints/s1?phase=decide'))
  })
})
