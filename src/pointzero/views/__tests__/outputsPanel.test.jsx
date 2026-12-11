// One Start, Curated Path update, phase P4: the Outputs panel (CP-13)
// and changing the path mid-project from it (CP-14).
import { describe, it, expect, vi } from 'vitest'
import { useRef, useState } from 'react'
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react'
import OutputsPanel from '../path/OutputsPanel.jsx'
import { openEditPath } from '../path/editPath.js'
import { buildPath, pathPlanOf } from '../../core/pathBuilder.js'
import { withOutputStatus } from '../../core/outputState.js'

const AT = '2026-12-02T10:00:00.000Z'
const stage = (n, text = `stage ${n}`) => ({ n, text })
const start = () => withOutputStatus({
  id: 'p4', title: 'Refills', projectMode: 'idea', projectType: 'idea', status: 'complete',
  pathPlan: pathPlanOf(buildPath(['concepts']), { at: AT }), desiredOutputs: ['concepts'],
  stage1: stage(1), stage2: stage(2), stage3: stage(3),
}, { at: AT })

function Harness({ item: first, onShow = () => {}, onRegenerate = null }) {
  const [item, setItem] = useState(first)
  const latest = useRef(item)
  const s = { item, latest, running: false, generating: null, save: async (next) => { latest.current = withOutputStatus(next); setItem(latest.current) } }
  return (
    <>
      <OutputsPanel s={s} onShow={onShow} onRegenerate={onRegenerate} />
      <output data-testid="item">{JSON.stringify({ stage3: item.stage3, version: item.pathPlan?.version, steps: item.pathPlan?.steps.map((x) => x.key) })}</output>
    </>
  )
}
const row = (key) => document.querySelector(`[data-pz-id="outputs.row"][data-output="${key}"]`)
// Saved outputs have a status; the rest are there to tick on.
const savedRows = (panel) => [...panel.querySelectorAll('[data-pz-id="outputs.row"]')].filter((r) => !['off', 'adding'].includes(r.dataset.status))
const saved = () => JSON.parse(screen.getByTestId('item').textContent)

describe('Outputs (CP-13)', () => {
  it('the header button says how many are done, and opens the list in path order with a status word for each', () => {
    render(<Harness item={start()} />)
    // Shown as "3/3 done" (user, 2026-12-08); named "3 of 3 done" for screen readers.
    expect(screen.getByRole('button', { name: /^Outputs: 3 of 3 done/ }).querySelector('[aria-hidden="true"]:not(svg)')?.textContent).toBe('3/3 done')
    fireEvent.click(screen.getByRole('button', { name: /^Outputs: 3 of 3 done/ }))
    const panel = screen.getByRole('dialog', { name: 'Outputs' })
    expect(savedRows(panel).map((r) => r.dataset.output)).toEqual(['framing', 'painMap', 'concepts'])
    expect(within(row('concepts')).getByText('Done')).toBeTruthy()
  })

  it('Show me opens the phase where the output is', () => {
    const onShow = vi.fn()
    render(<Harness item={start()} onShow={onShow} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    fireEvent.click(within(row('painMap')).getByRole('button', { name: 'Show me: Problem definition, Pain points' }))
    expect(onShow).toHaveBeenCalledWith('define', 'pains')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a changed input marks its dependents stale, with why, Show me and Keep it as it is; no .0 buttons in Outputs', () => {
    const changed = withOutputStatus({ ...start(), stage1: stage(1, 'a new framing') })
    const { unmount } = render(<Harness item={changed} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs: 1 of 3 dones*2 stale/ }))
    expect(within(row('painMap')).getByText('Stale')).toBeTruthy()
    expect(within(row('painMap')).getByText('Problem framing changed after this was made.')).toBeTruthy()
    // Streamlined (user, 2026-12-09): no Regenerate or Draft from Define here; Show me goes where it is made.
    expect(screen.queryByRole('button', { name: /^Regenerate|Draft .* from Define/ })).toBeNull()
    expect(within(row('painMap')).getByRole('button', { name: 'Show me: Problem definition, Pain points' })).toBeTruthy()
    unmount()

    render(<Harness item={changed} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    fireEvent.click(within(row('painMap')).getByRole('button', { name: 'Keep it as it is' }))
    expect(within(row('painMap')).getByText('Done')).toBeTruthy()
    expect(within(row('concepts')).getByText('Stale')).toBeTruthy()       // framing, which it reads too, still changed
    fireEvent.click(within(row('concepts')).getByRole('button', { name: 'Keep it as it is' }))
    expect(within(row('concepts')).getByText('Done')).toBeTruthy()
  })

  it('says when this kind of project does not show an output yet', () => {
    const item = withOutputStatus({ ...start(), pathPlan: pathPlanOf(buildPath(['concepts', 'stakeholders']), { at: AT }), desiredOutputs: ['concepts', 'stakeholders'] })
    render(<Harness item={item} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    expect(within(row('stakeholders')).getByText('Not shown for this kind of project yet.')).toBeTruthy()
    expect(within(row('stakeholders')).queryByRole('button', { name: /Show me/ })).toBeNull()
  })
})

// Adding and removing happen on the same view, by stage, with a tick on each card (user, 2026-12-09: "combine these view").
const side = () => within(document.querySelector('[data-pz-id="outputs.side"]'))
// Save the path and Undo sit in the modal's footer (user, 2026-12-10).
const panel = () => within(document.querySelector('[data-pz-id="outputs.panel"]'))

describe('changing the path mid-project (CP-14)', () => {
  it('adding an output saves a new version with only the new steps; what was made stays', async () => {
    render(<Harness item={start()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    expect(side().getByRole('checkbox', { name: 'Solution concepts' }).checked).toBe(true)
    expect(panel().queryByRole('button', { name: 'Save the path' })).toBeNull()   // nothing changed yet
    fireEvent.click(side().getByRole('checkbox', { name: 'Feasibility matrix' }))
    fireEvent.click(panel().getByRole('button', { name: 'Save the path' }))
    expect((await screen.findByText(/^Path saved/)).textContent).toBe('Path saved (version 2). Added one step, not started yet.')
    expect(saved()).toMatchObject({ version: 2, steps: ['framing', 'painMap', 'concepts', 'feasibility'], stage3: stage(3) })
    expect(within(row('feasibility')).getByText('Not started')).toBeTruthy()
    expect(within(row('concepts')).getByText('Done')).toBeTruthy()
  })

  it('removing an output keeps what it made, and says so', async () => {
    render(<Harness item={start()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    fireEvent.click(side().getByRole('checkbox', { name: 'Competitors & market' }))
    fireEvent.click(side().getByRole('checkbox', { name: 'Solution concepts' }))
    fireEvent.click(panel().getByRole('button', { name: 'Save the path' }))
    expect((await screen.findByText(/^Path saved/)).textContent).toBe('Path saved (version 2). Added one step, not started yet. Removed 2 outputs from the path; what they made is kept.')   // Competitors & market in; Solution concepts and the Pain points it needed out
    expect(saved().stage3).toEqual(stage(3))
  })

  it('Undo these changes puts the ticks back and saves nothing', () => {
    render(<Harness item={start()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    fireEvent.click(side().getByRole('checkbox', { name: 'Feasibility matrix' }))
    fireEvent.click(panel().getByRole('button', { name: 'Undo these changes' }))
    expect(side().getByRole('checkbox', { name: 'Feasibility matrix' }).checked).toBe(false)
    expect(panel().queryByRole('button', { name: 'Save the path' })).toBeNull()
    expect(saved().version).toBe(1)
  })

  it('one view: each output under its stage, a card with its status on the path, a small card to tick off it', () => {
    render(<Harness item={start()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    const stage = (key) => document.querySelector(`[data-pz-id="outputs.side.stage"][data-pz-entity-id="${key}"]`)
    // On the path: the full card, with its status, holds the tick.
    expect(stage('ideation').contains(row('concepts'))).toBe(true)
    expect(within(row('concepts')).getByRole('checkbox', { name: 'Solution concepts' }).checked).toBe(true)
    expect(within(row('concepts')).getByText('Done')).toBeTruthy()
    expect(stage('discovery').contains(row('painMap'))).toBe(true)
    // Off the path: the same small card, unticked, with no status.
    expect(within(stage('decision')).getByRole('checkbox', { name: 'Feasibility matrix' }).checked).toBe(false)
    expect(row('feasibility').dataset.status).toBe('off')
    // Unticking a card says what happens on save, and keeps the card where it is.
    fireEvent.click(within(row('concepts')).getByRole('checkbox', { name: 'Solution concepts' }))
    expect(within(row('concepts')).getByText('Comes off when you save; what it made stays.')).toBeTruthy()
  })

  it('the full editor is one click away, and Cancel comes back to Outputs', () => {
    render(<Harness item={start()} />)
    fireEvent.click(screen.getByRole('button', { name: /^Outputs/ }))
    fireEvent.click(side().getByRole('button', { name: 'Order, depth and templates' }))
    expect(screen.getByRole('dialog', { name: 'Edit your path' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('dialog', { name: 'Outputs' })).toBeTruthy()
    expect(saved().version).toBe(1)
  })

  it('"Not in your path" elsewhere in the project opens Outputs with the panel focused', async () => {
    render(<Harness item={start()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => openEditPath())
    expect(screen.getByRole('dialog', { name: 'Outputs' })).toBeTruthy()
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^3 of 3 done\. Path version 1\. Tick an output/))
  })
})
