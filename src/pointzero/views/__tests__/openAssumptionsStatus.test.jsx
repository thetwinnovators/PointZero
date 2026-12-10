// Info registry (was Still to check): the status badge on each row is a picker that saves at once
// (user, 2026-12-08: "allow users to change the status here"). Made-up data.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () {}) }))

const { default: OpenAssumptions } = await import('../client/OpenAssumptions.jsx')
const { matcher } = await import('../../core/searchMatch.js')
const { addHypothesis } = await import('../../core/hypotheses.js')
const { addEntry, accepted } = await import('../../core/discovery.js')

function project() {
  let item = { id: 'vf_fake_ferry', title: 'Ferry kiosk', projectMode: 'client_discovery', problemStatement: 'Islanders queue at a ticket kiosk.' }
  item = addHypothesis(item, { statement: 'Advance booking would cut missed crossings.', type: 'user', basis: { kind: 'you' } }).item
  item = addEntry(item, 'stakeholders', { text: 'Kiosk staff', basis: { kind: 'you' } }).item
  return item
}

describe('Info registry: change the status in the list', () => {
  it('saves a hypothesis status and an entry status through save(fn)', () => {
    let item = project()
    const save = vi.fn((fn) => { item = fn(item) })
    render(<OpenAssumptions item={item} goTo={() => {}} save={save} />)
    fireEvent.click(screen.getByRole('button', { name: /Info registry/ }))
    // The status chips open the evidence status menu (2026-12-10: merged with the source picker).
    const pickers = () => within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Evidence status:/ })
    expect(pickers().length).toBeGreaterThanOrEqual(2)

    fireEvent.click(pickers()[0])
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Client-reported/ }))
    expect(save).toHaveBeenCalledTimes(1)
    expect(item.hypotheses[0].status).toBe('client-reported')

    fireEvent.click(pickers()[1])
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Validated/ }))
    expect(save).toHaveBeenCalledTimes(2)
    expect(accepted(item, 'stakeholders')[0].status).toBe('validated')
  })

  it('without save, the badges only show', () => {
    render(<OpenAssumptions item={project()} goTo={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Info registry/ }))
    expect(within(screen.getByRole('dialog')).queryAllByRole('button', { name: /^Evidence status:/ })).toHaveLength(0)
  })
})

describe('Info registry: search', () => {
  it('matches every word, in any order and case', () => {
    const hit = matcher('BOOKING advance')
    expect(hit('Advance booking would cut missed crossings.')).toBe(true)
    expect(hit('Advance tickets', 'Hypothesis')).toBe(false)
    expect(matcher('  ')('anything')).toBe(true)
  })

  it('filters the rows, counts the matches, and offers Clear search when nothing matches', () => {
    render(<OpenAssumptions item={project()} goTo={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Info registry/ }))
    const dialog = within(screen.getByRole('dialog'))
    const search = dialog.getByRole('searchbox', { name: 'Search the Info registry' })

    fireEvent.change(search, { target: { value: 'kiosk' } })
    expect(dialog.getByText('Kiosk staff')).toBeTruthy()
    expect(dialog.queryByText('Advance booking would cut missed crossings.')).toBeNull()
    expect(dialog.getByRole('status').textContent).toMatch(/^1 of \d+ items match$/)

    fireEvent.change(search, { target: { value: 'zeppelin' } })
    expect(dialog.getByText('Nothing matches')).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: 'Clear search' }))
    expect(dialog.getByText('Kiosk staff')).toBeTruthy()
    expect(dialog.getByText('Advance booking would cut missed crossings.')).toBeTruthy()
  })
})

describe('Info registry: areas not covered yet', () => {
  // The Readiness button folded into the registry (user, 2026-12-10). Made-up data.
  it('lists each area with no hypothesis and opens the Add form for it', () => {
    const goTo = vi.fn()
    render(<OpenAssumptions item={project()} goTo={goTo} save={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Info registry/ }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: /^Not covered yet \(\d+\)$/ })).toBeTruthy()
    const adds = within(dialog).getAllByRole('button', { name: /^Add a hypothesis about / })
    expect(adds.length).toBeGreaterThan(0)
    const type = adds[0].getAttribute('data-pz-entity-id')
    fireEvent.click(adds[0])
    expect(goTo).toHaveBeenCalledWith('validate', 'register', { add: type })
  })
})
