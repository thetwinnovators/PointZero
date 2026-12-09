// Personas and empathy maps: Accept all beside Drafts to review (user, 2026-12-09:
// "Where is the approve all button?"). Fake data only.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SprintPersonas from '../sprint/SprintPersonas.jsx'
import { addEntry, entries } from '../../core/discovery.js'
import { isPending } from '../../core/hypotheses.js'

function withDrafts() {
  let item = { id: 'vf_test_personas', title: 'Fake bike shop', problemStatement: 'Riders cannot book a repair slot online.' }
  for (const text of ['A commuter who rides every day', 'A weekend rider with an old bike']) {
    item = addEntry(item, 'personas', { text }).item
  }
  // As the model leaves them: pending review.
  const store = Object.keys(item).find((k) => Array.isArray(item[k]) && item[k].length === 2)
  return { ...item, [store]: item[store].map((e) => ({ ...e, review: 'pending' })) }
}

describe('Personas and empathy maps: Accept all', () => {
  it('accepts every draft at once and is not the page primary', async () => {
    const item = withDrafts()
    expect(entries(item, 'personas').filter(isPending)).toHaveLength(2)
    const latest = { current: item }
    const save = vi.fn((next) => { latest.current = next })
    render(<MemoryRouter><SprintPersonas s={{ item, latest, save }} /></MemoryRouter>)
    const btn = screen.getByRole('button', { name: 'Accept all (2)' })
    expect(btn.getAttribute('data-pz-id')).toBe('define.personas.accept-all')
    expect(btn.className).not.toMatch(/bg-action /)
    fireEvent.click(btn)
    expect(save).toHaveBeenCalledTimes(1)
    const next = save.mock.calls[0][0]
    expect(entries(next, 'personas')).toHaveLength(2)
    expect(entries(next, 'personas').filter(isPending)).toHaveLength(0)
  })
})
