// A spinner on a tab while it generates (user, 2026-12-09: "show a progress
// spinner when the tab or page is generating something").
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import PhaseParts from '../sprint/PhaseParts.jsx'
import { PhaseTabs } from '../sprint/parts.jsx'
import { Generating } from '../../design/components/Generating.jsx'

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  window.scrollTo = vi.fn()
})

const flush = () => act(() => new Promise((r) => setTimeout(r, 40)))

function Parts({ start = false }) {
  const [on, setOn] = useState(start)
  return (
    <>
      <button type="button" onClick={() => setOn((v) => !v)}>toggle</button>
      <PhaseParts phase="ideate" title="Ideate" parts={[
        { id: 'concepts', label: 'Solution concepts', node: on ? <Generating label="Generating: concepts" /> : <p>Concepts</p> },
        { id: 'value', label: 'Value proposition', node: <p>Value</p> },
      ]} />
    </>
  )
}

describe('tab spinner while generating', () => {
  it('marks only the part whose panel is generating, and clears when it stops', async () => {
    render(<MemoryRouter><Parts /></MemoryRouter>)
    await flush()
    const tab = screen.getByRole('tab', { name: /Solution concepts/ })
    expect(tab.querySelector('[data-pz-tab-busy]')).toBeNull()
    act(() => screen.getByRole('button', { name: 'toggle' }).click())
    await flush()
    expect(tab.querySelector('[data-pz-tab-busy]')).not.toBeNull()
    expect(tab).toHaveAccessibleName(/generating/i)
    expect(screen.getByRole('tab', { name: /Value proposition/ }).querySelector('[data-pz-tab-busy]')).toBeNull()
    act(() => screen.getByRole('button', { name: 'toggle' }).click())
    await flush()
    expect(tab.querySelector('[data-pz-tab-busy]')).toBeNull()
  })

  it('spins a phase tab whose analysis stage is running', () => {
    const states = { define: { state: 'done', note: 'Done' }, ideate: { state: 'open', note: 'Running' } }
    render(<PhaseTabs phases={[{ id: 'define', label: 'Define' }, { id: 'ideate', label: 'Ideate' }]} states={states} current="define" onSelect={() => {}} busy={['ideate']} />)
    expect(screen.getByRole('tab', { name: /Ideate/ }).querySelector('[data-pz-tab-busy]')).not.toBeNull()
    expect(screen.getByRole('tab', { name: /Define/ }).querySelector('[data-pz-tab-busy]')).toBeNull()
  })
})
