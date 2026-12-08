// The composer (FR-3: Start disabled with a reason; proposed, editable title)
// and the Projects list (coverage beside the score, filters, delete with undo).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], saved: [], deleted: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => ({ ...i }))),
  saveItem: vi.fn(async (it) => { store.saved.push(it) }),
  deleteItem: vi.fn(async (id) => { store.deleted.push(id) }),
  createItem: (title, problemStatement) => ({ id: 'vf_new', title, problemStatement, status: 'draft', createdAt: 'x', updatedAt: 'x' }),
}))
vi.mock('../../core/api.js', () => ({ scoutIdeas: vi.fn(), attachmentInfo: vi.fn(async () => ({ remote: false })) }))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn() }))

import HomeView from '../home/HomeView.jsx'
import { readStart } from '../../core/questionnaire.js'
import { getCopilotHost } from '../../core/copilot/host.js'
import IdeasView from '../ideas/IdeasView.jsx'
import ReviewRepository from '../review/ReviewRepository.jsx'
import { openReview, closeReview } from '../review/reviewHubStore.js'
import ToastContainer from '../../ui/ToastContainer.jsx'
import { _reset as resetToasts } from '../../ui/toastStore.js'

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }
const at = (path, el) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="*" element={<>{el}<Where /><ToastContainer /></>} /></Routes>
  </MemoryRouter>,
)

const pillars = (s) => Object.fromEntries(['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility'].map((n) => [n, { score: s }]))

beforeEach(() => { store.items = []; store.saved = []; store.deleted = []; resetToasts() })
afterEach(() => { vi.useRealTimers() })

describe('HomeView: one start (Curated Path update P2)', () => {
  it('keeps Continue disabled until there is text, with no line under it', async () => {
    at('/', <HomeView />)
    const go = screen.getByRole('button', { name: 'Continue' })
    expect(go.disabled).toBe(true)
    expect(screen.queryByText('Describe the problem to start.')).toBeNull()        // removed (user, 2026-12-03)
    expect(screen.queryByRole('radio')).toBeNull()                                  // no mode to choose (CP-1)
    // A short idea is let through, with a hint, never an error (usability test, 2026-12-03).
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: 'Gym members quit after a month' } })
    expect(screen.getByText(/Good start. We'll ask a few questions/)).toBeTruthy()
    expect(screen.getByLabelText(/In your own words/).getAttribute('aria-invalid')).toBeNull()
    expect(go.disabled).toBe(false)
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: 'Independent gym owners lose members in the first 90 days.' } })
    expect(go.disabled).toBe(false)
  })

  it('the intents can be picked together, start the sentence, and show their outcomes (user, 2026-12-06)', () => {
    at('/', <HomeView />)
    const box = screen.getByLabelText(/In your own words/)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Other (enter your own text)' }))
    expect(box.value).toBe('')
    expect(document.activeElement).toBe(box)
    fireEvent.click(screen.getByRole('checkbox', { name: "I need to understand my client's and their users' needs" }))
    expect(box.value).toBe("I need to understand my client's needs and their users' needs: ")
    fireEvent.click(screen.getByRole('checkbox', { name: 'I want to validate an idea or a concept' }))
    expect(box.value).toMatch(/^I need to understand/)                     // with several, the box is left alone
    for (const name of ['Other (enter your own text)', "I need to understand my client's and their users' needs", 'I want to validate an idea or a concept']) {
      expect(screen.getByRole('checkbox', { name }).getAttribute('aria-checked')).toBe('true')
    }
    expect(screen.getByText(/A verdict \(Build, Validate, Park or Drop\)/)).toBeTruthy()
    expect(screen.getByText(/Hypotheses with a validation plan/)).toBeTruthy()
    expect(readStart(box.value).situation.value).toBe('client')
    expect(readStart('I want to validate an idea or a concept: a gym app').situation.value).toBe('idea')
    expect(readStart('I have a problem I want to solve: x').situation).toBeUndefined()   // asked, not guessed
    expect(screen.getByRole('heading', { level: 1, name: 'What problem are we solving today?' })).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('asks the quick questions, proposes a name, and saves the answers, type and outputs', async () => {
    at('/', <HomeView />)
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: 'Independent gym owners lose members in the first 90 days.' } })
    // The name sits with your words on the start (user, 2026-12-03).
    expect(screen.getByLabelText(/^Project name/).value).toBe('Independent gym owners lose members in the first…')
    fireEvent.change(screen.getByLabelText(/^Project name/), { target: { value: 'Gym churn' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByText(/Looks like:/)).toBeNull()                       // asked, so not shown as a guess first
    for (const t of ["What's the situation?", 'What do you want to walk away with?', 'Who will see the result?', 'How much time do you have now?']) expect(screen.getByRole('group', { name: t })).toBeTruthy()
    expect(screen.getAllByText(/^Why we ask:/).length).toBeGreaterThanOrEqual(3)

    expect(screen.queryByLabelText(/^Project name/)).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /^I want to validate my own idea/ }))
    expect(screen.getByRole('radio', { name: /^I want to validate my own idea.*Selected/ }).checked).toBe(true)   // selected: mark and word, not colour alone
    expect(screen.getByText(/Looks like: Evaluating an idea\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /^Yes/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Let Agent .0 decide: How much time/ }))
    expect(screen.getByText(/Assumed by Agent .0: About an hour/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Skip: Who will see/ }))

    fireEvent.click(screen.getByRole('button', { name: 'Continue to your path' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Your path' })).toBeTruthy()
    // What happens first is step 1, and the button names it (usability test, 2026-12-03).
    expect(screen.getByRole('heading', { level: 3, name: /Interview your target user$/ })).toBeTruthy()
    expect(document.querySelector('[data-pz-id="path.first"]').textContent).toMatch(/^Step 1/)   // icons, not numbers, on screen (user, 2026-12-03)
    expect(document.querySelector('[data-pz-id="path.step"]').textContent).toMatch(/^Step 2/)
    fireEvent.click(screen.getByRole('button', { name: 'Start with step 1: interview your target user' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/sprints/vf_new?run=questions'))
    const saved = store.saved[0]
    expect(saved).toMatchObject({ title: 'Gym churn', projectType: 'idea', deepResearchEnabled: true, researchSettings: { enabled: true } })
    expect(saved.intakeAnswers.situation).toMatchObject({ value: 'idea', label: 'I want to validate my own idea', by: 'you' })
    expect(saved.intakeAnswers.time).toMatchObject({ value: '1h', by: 'copilot' })
    expect(saved.intakeAnswers.audience).toMatchObject({ value: null, by: 'skipped' })
    expect(saved.desiredOutputs.map((o) => o.key)).toEqual(['framing', 'painMap', 'concepts', 'scorecard', 'evidence', 'summary'])
    // The path you approved is saved with the project, computed by code (CP-5, §6).
    expect(saved.pathPlan).toMatchObject({ version: 1, verdict: true, approvedBy: 'you' })
    expect(saved.pathPlan.steps.map((s) => s.key)).toEqual(['framing', 'painMap', 'concepts', 'feasibility', 'scorecard', 'evidence', 'summary'])
    expect(saved.pathPlan.steps.find((s) => s.key === 'feasibility')).toMatchObject({ autoAdded: true })
  })

  it('a client start: the situation is not asked again, Improve with Agent .0 fills the box, Save as draft keeps it', async () => {
    at('/', <HomeView />)
    const improve = screen.getByRole('button', { name: 'Improve with Agent .0' })
    expect(improve.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/In your own words/), { target: { value: 'My client: patients ring the pharmacy' } })
    expect(improve.disabled).toBe(false)
    expect(getCopilotHost().composer().problemStatement).toBe('My client: patients ring the pharmacy')
    act(() => getCopilotHost().updateField('problemStatement', 'My client: patients ring the pharmacy repeatedly to ask about repeat prescriptions.', { by: 'copilot' }))
    expect(screen.getByLabelText(/In your own words/).value).toMatch(/repeatedly/)

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByRole('group', { name: "What's the situation?" })).toBeNull()
    expect(screen.getByText(/Looks like: Client discovery\./)).toBeTruthy()
    expect(screen.getByLabelText(/Client name/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/ideas'))
    expect(store.saved[0]).toMatchObject({ projectType: 'client', problemStatement: 'My client: patients ring the pharmacy repeatedly to ask about repeat prescriptions.' })
    expect(store.saved[0].intakeAnswers.situation).toMatchObject({ value: 'client', by: 'start' })
  })

  it('one link to your projects, with how many are in progress', async () => {
    store.items = [{ id: '1', status: 'draft' }, { id: '2', status: 'failed' }, { id: '3', status: 'complete' }]
    at('/', <HomeView />)
    const link = (await screen.findByText(/Your projects/)).closest('a')
    expect(link.textContent).toBe('Your projects (2 in progress)')
    expect(link.getAttribute('href')).toBe('/ideas')
    expect([...document.querySelectorAll('a[href^="/ideas"]')]).toHaveLength(1)        // no second link to the same place
  })
})

describe('IdeasView', () => {
  beforeEach(() => {
    store.items = [
      { id: 'a', title: 'Alpha', status: 'complete', updatedAt: '2026-11-30T00:00:00Z', stage5: { pillars: pillars(8) } },
      { id: 'b', title: 'Beta', status: 'draft', updatedAt: '2026-12-01T00:00:00Z' },
      { id: 'p', title: 'Scouted', status: 'proposed', source: 'idea_scout', problemStatement: 'x' },
    ]
  })

  it('shows score with pillar and evidence coverage, and keeps proposals out of the list', async () => {
    at('/ideas', <IdeasView />)
    const card = (await screen.findByRole('link', { name: 'Alpha' })).closest('article')
    expect(within(card).getByText('80')).toBeTruthy()
    expect(within(card).getByLabelText('5 of 5 pillars scored')).toBeTruthy()
    expect(within(card).getByLabelText('0 of 5 pillars backed')).toBeTruthy()   // the number only, no bar (user, 2026-12-05)
    expect(within(card).getByText('Validate')).toBeTruthy()     // capped: no evidence
    expect(screen.queryByText(/Suggested by Agent .0/)).toBeNull()                // Scout's ideas wait on Review (user, 2026-12-04)
    expect(screen.getAllByRole('article').filter((a) => a.dataset.pzEntity === 'sprint')).toHaveLength(2)
  })

  it('puts the Scout suggestions in the Review modal, labelled AI and Hypothesis', async () => {
    openReview()
    at('/', <ReviewRepository />)
    const section = (await screen.findByRole('heading', { name: /Suggested by Agent \.0 \(1\)/ })).closest('section')
    const card = within(section).getByRole('article')
    expect(within(card).getByText('Hypothesis')).toBeTruthy()
    expect(within(card).getByText('AI')).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Approve' })).toBeTruthy()
    expect(within(card).getByRole('button', { name: 'Dismiss' })).toBeTruthy()
    // The note is short; See details opens the whole idea in a dialog (user, 2026-12-04).
    expect(within(card).queryByRole('button', { name: 'Later' })).toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: 'See details' }))
    // The details open over the Review modal.
    const dialog = (await screen.findAllByRole('dialog')).at(-1)
    expect(within(dialog).getByText('Who it affects')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Later' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Edit' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    closeReview()
  })

  it('lists every project in one list, narrowed by what each is for (user, 2026-12-06)', async () => {
    store.items.push({ id: 'c', title: 'Clinic intake', status: 'draft', projectMode: 'client_discovery', updatedAt: '2026-12-01T00:00:00Z' })
    at('/ideas', <IdeasView />)
    const list = (await screen.findByRole('heading', { name: /Your projects/ })).closest('section')
    expect(within(list).getByRole('link', { name: 'Alpha' })).toBeTruthy()
    expect(within(list).getByRole('link', { name: 'Clinic intake' })).toBeTruthy()
    const pills = screen.getByRole('radiogroup', { name: 'Show projects for' })
    fireEvent.click(within(pills).getByRole('radio', { name: /^Understand a client's needs/ }))
    const clients = screen.getByRole('heading', { name: /Understand a client's needs/ }).closest('section')
    expect(within(clients).getByRole('link', { name: 'Clinic intake' })).toBeTruthy()
    expect(within(clients).queryByRole('link', { name: 'Alpha' })).toBeNull()     // older idea projects count as Validate an idea
    fireEvent.click(within(pills).getByRole('radio', { name: /^Validate an idea/ }))
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeTruthy()
    fireEvent.click(within(pills).getByRole('radio', { name: /^All/ }))
  })

  it('explains a scoring term from the manifest on keyboard focus, and Escape closes it', async () => {
    at('/ideas', <IdeasView />)
    const help = (await screen.findAllByRole('button', { name: 'What is Pillar coverage?' }))[0]
    fireEvent.focus(help)
    const tip = screen.getByRole('tooltip')
    expect(tip.textContent).toMatch(/How many of the five pillars have a score/)
    expect(help.getAttribute('aria-describedby')).toBe(tip.id)
    fireEvent.keyDown(help, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('applies the status filter from the address', async () => {
    at('/ideas?status=in-progress', <IdeasView />)
    expect(await screen.findByText('Beta')).toBeTruthy()
    expect(screen.queryByText('Alpha')).toBeNull()
  })

  it('hides a deleted project at once, and Undo keeps it', async () => {
    at('/ideas', <IdeasView />)
    await screen.findByText('Alpha')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }))
    expect(screen.queryByRole('link', { name: 'Alpha' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('link', { name: 'Alpha' })).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(11_000) })
    expect(store.deleted).toEqual([])
  })

  it('deletes for good after 10 seconds without Undo', async () => {
    at('/ideas', <IdeasView />)
    await screen.findByText('Beta')
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Beta' }))
    await act(async () => { vi.advanceTimersByTime(10_000) })
    expect(store.deleted).toEqual(['b'])
  })
})
