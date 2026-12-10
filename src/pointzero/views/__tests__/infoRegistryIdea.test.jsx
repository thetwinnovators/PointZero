// The Info registry in an idea project (user, 2026-12-09: "where is the Info
// Registry?"): its hypotheses and what .0 assumed that nobody has reviewed.
// Made-up data.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () {}) }))
vi.mock('../../core/storage.js', () => ({ loadItems: vi.fn(async () => []) }))

const { default: OpenAssumptions } = await import('../client/OpenAssumptions.jsx')
const { addHypothesis } = await import('../../core/hypotheses.js')

function idea() {
  let item = {
    id: 'vf_fake_kiosk', title: 'Ferry kiosk', problemStatement: 'Islanders queue at a ticket kiosk.',
    copilotAssumptions: [
      { id: 'as_goal', text: 'Goal: decide whether to build (.0 assumed this)', origin: 'assumed', affects: 'analysis', reviewedAt: null },
      { id: 'as_done', text: 'Audience: islanders', origin: 'assumed', affects: 'analysis', reviewedAt: '2026-12-09T10:00:00Z' },
    ],
  }
  item = addHypothesis(item, { statement: 'Advance booking would cut missed crossings.', type: 'user', basis: { kind: 'you' } }).item
  return item
}

describe('Info registry in an idea project', () => {
  it('counts and lists the open hypothesis and the unreviewed assumption, not the reviewed one', async () => {
    const goTo = vi.fn()
    render(<OpenAssumptions item={idea()} goTo={goTo} />)
    fireEvent.click(screen.getByRole('button', { name: /Info registry \(2\)/ }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Advance booking would cut missed crossings.')).toBeTruthy()
    expect(within(dialog).getByText('Goal: decide whether to build (.0 assumed this)')).toBeTruthy()
    expect(within(dialog).queryByText('Audience: islanders')).toBeNull()
    const assumed = dialog.querySelector('[data-pz-id="client.assumptions.assumed"]')
    fireEvent.click(within(assumed).getByRole('button', { name: 'Go to it' }))
    expect(goTo).toHaveBeenCalledWith('decide', null, { view: 'review' })
  })
})
