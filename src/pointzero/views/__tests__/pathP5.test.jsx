// One Start, Curated Path update, phase P5, on screen: "Ask Copilot to
// recommend" (CP-4), time-box mode (CP-20) and your templates (CP-18), and
// the report builder's path order (CP-16).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import PathScreen from '../path/PathScreen.jsx'
import { TEMPLATES_KEY } from '../../core/pathTemplates.js'

function Harness({ start = ['framing', 'painMap', 'concepts', 'scorecard', 'evidence', 'summary'], context = null, ask }) {
  const [selection, setSelection] = useState(start)
  const [order, setOrder] = useState([])
  const [settings, setSettings] = useState({})
  return (
    <>
      <PathScreen selection={selection} onSelection={setSelection} order={order} onOrder={setOrder} settings={settings} onSettings={setSettings}
        recommended={{ outputs: ['intents', 'personas'], from: 'Idea and users' }} context={context} ask={ask} />
      <output data-testid="sel">{selection.map((s) => (typeof s === 'string' ? s : `${s.key}:${s.depth ?? ''}`)).join(',')}</output>
    </>
  )
}
const steps = () => [...document.querySelectorAll('[data-pz-id="path.step"]')].map((li) => li.dataset.step)
const editPath = () => fireEvent.click(screen.getByRole('button', { name: /Edit path|Choose outputs|Change outputs/ }))

beforeEach(() => localStorage.removeItem(TEMPLATES_KEY))

describe('Ask Agent .0 to recommend (CP-4)', () => {
  it('fills the picker with what Agent .0 proposes, says why, and Undo puts back what you had', async () => {
    const ask = vi.fn(async () => ({ by: 'copilot', outputs: ['personas', 'journey'], why: 'It is about how people use it.' }))
    render(<Harness context={{ statement: 'Shoppers abandon carts', answers: {} }} ask={ask} />)
    editPath()
    fireEvent.click(screen.getByRole('button', { name: 'Ask Agent .0 to recommend' }))
    expect(await screen.findByText(/Agent .0 suggests: Personas \(hypothesis\), Journey map\. Why: It is about how people use it\./)).toBeTruthy()
    expect(ask).toHaveBeenCalledWith({ statement: 'Shoppers abandon carts', answers: {} }, expect.objectContaining({ signal: expect.anything() }))
    expect(screen.getByTestId('sel').textContent).toBe('personas,journey')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByTestId('sel').textContent).toBe('framing,painMap,concepts,scorecard,evidence,summary')
  })

  it('says when PointZero used its own rules instead', async () => {
    const ask = async () => ({ by: 'rules', outputs: ['tracker'], why: 'From your answers: Client discovery.', note: 'Agent .0 is not available. PointZero used its own rules instead.' })
    render(<Harness context={{ statement: 's', answers: {} }} ask={ask} />)
    editPath()
    fireEvent.click(screen.getByRole('button', { name: 'Ask Agent .0 to recommend' }))
    expect(await screen.findByText(/Agent .0 is not available\. PointZero used its own rules instead\./)).toBeTruthy()
  })

  it('is not offered without something to read', () => {
    render(<Harness />)
    editPath()
    expect(screen.queryByRole('button', { name: 'Ask Agent .0 to recommend' })).toBeNull()
  })
})

describe('How much time do you have? (CP-20)', () => {
  it('15 minutes proposes the shortest useful path, says what was left out, and Undo restores it', () => {
    render(<Harness start={['framing', 'painMap', 'concepts', 'scorecard', 'evidence', 'summary', 'interviewGuide', 'competitive', 'prd', 'personas', 'journey']} />)
    const before = steps()
    fireEvent.click(within(document.querySelector('[data-pz-id="path.timebox"]')).getByLabelText(/15 minutes/))
    expect(screen.getByText(/Fits in 15 minutes: .*Left out to fit: .*Add them back any time\./)).toBeTruthy()
    expect(steps().length).toBeLessThan(before.length)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(steps()).toEqual(before)
  })
})

describe('Your templates (CP-18)', () => {
  it('saves this path as a template and uses it as a preset next time', () => {
    const { unmount } = render(<Harness start={['tracker', 'personas']} />)
    editPath()
    fireEvent.click(screen.getByRole('button', { name: 'Save this path as a template' }))
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'My client prep path' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }))
    expect(screen.getByText(/Saved as “My client prep path”/)).toBeTruthy()
    unmount()

    render(<Harness start={['framing']} />)
    editPath()
    const use = screen.getByRole('button', { name: /^My client prep path/ })
    expect(use.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(use)
    expect(screen.getByTestId('sel').textContent).toBe('tracker:,personas:')
    expect(screen.getByText(/Your outputs now match your template “My client prep path”/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /^My client prep path/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Delete template My client prep path' }))
    expect(screen.queryByRole('button', { name: /^My client prep path/ })).toBeNull()
  })
})

describe('Your path says each thing once (P6, PZ-UX-020)', () => {
  it('explains the depths once, not on every step', () => {
    render(<Harness />)
    const rows = document.querySelectorAll('[data-pz-id="path.step"]')
    expect(rows.length).toBe(7)
    expect(screen.queryByText(/a first pass to react to/i)).toBeNull()           // nothing to explain while folded (F10)
    fireEvent.click(screen.getAllByRole('button', { name: /^Change: / })[0])   // in a modal (user, 2026-12-03)
    expect(screen.getAllByText(/A first pass to react to|a first pass to react to/)).toHaveLength(1)
    expect(screen.getAllByRole('group', { name: /^Depth: / })).toHaveLength(1)   // a fieldset since the library RadioCards (2026-12-09)
  })
})
