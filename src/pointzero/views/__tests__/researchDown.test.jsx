// Usability test, 2026-12-03 (F8): the search service reached no engines and
// the Web research section did not say what that meant. With it failing, the
// section names what failed, what it means for the verdict (by the verdict's
// own 60% rule) and what to do; never an empty section.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const api = vi.hoisted(() => ({ health: null, test: null }))
vi.mock('../../core/api.js', () => ({
  researchHealth: vi.fn(async () => ({ health: api.health })),
  testResearch: vi.fn(async () => ({ health: api.test })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(),
}))

import ResearchPanel from '../sprint/ResearchPanel.jsx'
import { researchDownEffect } from '../../core/decision.js'
import { _reset } from '../../ui/toastStore.js'

const NOW = new Date('2026-12-01T12:00:00Z')
const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const mine = { id: 'u', source: 'user_discovery', claim: 'x' }
const scored = (evidence = {}) => ({ pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8, ...(evidence[n] ? { evidence: evidence[n] } : {}) }])) })
const project = (extra = {}) => ({ id: 'p1', title: 'Gym churn', researchSettings: { enabled: true }, researchRuns: [], ...extra })
const panel = (item) => {
  const s = { item, latest: { current: item }, save: vi.fn(), refresh: vi.fn() }
  return render(<MemoryRouter><ResearchPanel s={s} /><section id="decide-pillars"><h2>Pillars and evidence</h2></section></MemoryRouter>)
}

beforeEach(() => { _reset(); api.health = null; api.test = null })

describe('what web research being down means for the verdict', () => {
  it('no evidence of your own: BUILD is not possible, and how many pillars would lift it', () => {
    expect(researchDownEffect({ stage5: scored() }, NOW)).toBe("Evidence is the model's own on every pillar, so the verdict cannot be BUILD. Adding your own evidence to 3 pillars would lift that limit.")
  })
  it('some of your own: how many more', () => {
    expect(researchDownEffect({ stage5: scored({ Desirability: [mine] }) }, NOW)).toMatch(/^Outside evidence for 1 of 5 pillars only, so the verdict cannot be BUILD\. Adding your own evidence to 2 more/)
  })
  it('enough of your own: the verdict does not depend on it', () => {
    expect(researchDownEffect({ stage5: scored({ Desirability: [mine], Feasibility: [mine], Viability: [mine] }) }, NOW)).toMatch(/does not depend on web research/)
  })
  it('not scored yet: the rule, plainly', () => {
    expect(researchDownEffect({}, NOW)).toMatch(/only from the model and from what you add yourself/)
  })
})

describe('the Web research section when the search service fails', () => {
  it('says what failed, its effect, and offers test, settings and your own evidence', async () => {
    api.health = { ok: false, message: 'Your search service answered, but every engine failed: google (blocked), bing (timeout).' }
    panel(project({ stage5: scored() }))
    const down = await waitFor(() => { const d = document.querySelector('[data-pz-id="decide.research.down"]'); expect(d).toBeTruthy(); return d })
    expect(within(down).getByText('Web research is not working right now')).toBeTruthy()
    expect(within(down).getByText(/every engine failed: google \(blocked\)/)).toBeTruthy()
    expect(within(down).getByText(/so the verdict cannot be BUILD/)).toBeTruthy()
    expect(down.textContent).not.toMatch(/SearXNG|instance/)
    expect(within(down).getByRole('link', { name: 'Change the search service in Settings' }).getAttribute('href')).toBe('/settings')
    fireEvent.click(within(down).getByRole('button', { name: 'Add your own evidence' }))
    expect(document.activeElement.textContent).toBe('Pillars and evidence')
  })

  it('Test the connection checks again and clears the status when it works', async () => {
    api.health = { ok: false, message: "Can't reach your search service at http://127.0.0.1:8888." }
    api.test = { ok: true, message: null }
    panel(project())
    fireEvent.click(await screen.findByRole('button', { name: 'Test the connection' }))
    await waitFor(() => expect(document.querySelector('[data-pz-id="decide.research.down"]')).toBeNull())
    expect(screen.getByText(/Search service: working/)).toBeTruthy()
  })

  it('says nothing is wrong when it works, and the project needs no research to be usable', async () => {
    api.health = { ok: true, message: null }
    panel(project())
    expect(await screen.findByText(/Search service: working/)).toBeTruthy()
    expect(document.querySelector('[data-pz-id="decide.research.down"]')).toBeNull()
  })
})
