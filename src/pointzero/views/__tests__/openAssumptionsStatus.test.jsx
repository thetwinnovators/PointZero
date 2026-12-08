// Information registry (was Still to check): the status badge on each row is a picker that saves at once
// (user, 2026-12-08: "allow users to change the status here"). Made-up data.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () {}) }))

const { default: OpenAssumptions } = await import('../client/OpenAssumptions.jsx')
const { addHypothesis } = await import('../../core/hypotheses.js')
const { addEntry, accepted } = await import('../../core/discovery.js')

function project() {
  let item = { id: 'vf_fake_ferry', title: 'Ferry kiosk', projectMode: 'client_discovery', problemStatement: 'Islanders queue at a ticket kiosk.' }
  item = addHypothesis(item, { statement: 'Advance booking would cut missed crossings.', type: 'user', basis: { kind: 'you' } }).item
  item = addEntry(item, 'stakeholders', { text: 'Kiosk staff', basis: { kind: 'you' } }).item
  return item
}

describe('Information registry: change the status in the list', () => {
  it('saves a hypothesis status and an entry status through save(fn)', () => {
    let item = project()
    const save = vi.fn((fn) => { item = fn(item) })
    render(<OpenAssumptions item={item} goTo={() => {}} save={save} />)
    fireEvent.click(screen.getByRole('button', { name: /Information registry/ }))
    const pickers = within(screen.getByRole('dialog')).getAllByRole('combobox', { name: /^Status:/ })
    expect(pickers.length).toBeGreaterThanOrEqual(2)

    fireEvent.change(pickers[0], { target: { value: 'client-reported' } })
    expect(save).toHaveBeenCalledTimes(1)
    expect(item.hypotheses[0].status).toBe('client-reported')

    fireEvent.change(pickers[1], { target: { value: 'validated' } })
    expect(save).toHaveBeenCalledTimes(2)
    expect(accepted(item, 'stakeholders')[0].status).toBe('validated')
  })

  it('without save, the badges only show', () => {
    render(<OpenAssumptions item={project()} goTo={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Information registry/ }))
    expect(within(screen.getByRole('dialog')).queryAllByRole('combobox')).toHaveLength(0)
  })
})
