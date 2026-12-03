// One Start, Curated Path update, phase P3: Your path and the output picker
// (CP-3, CP-4, CP-6, CP-7, CP-9, CP-11, CP-21; §7 tests 4, 5 and 13).
import { describe, it, expect } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import PathScreen from '../path/PathScreen.jsx'
import { CATALOG, OUTPUT_KEYS } from '../../core/outputs.js'
import { SAMPLES } from '../../core/outputSamples.js'

function Harness({ start = ['personas', 'empathyMap', 'journey', 'interviewGuide'] }) {
  const [selection, setSelection] = useState(start)
  const [order, setOrder] = useState([])
  const [settings, setSettings] = useState({})
  return (
    <>
      <PathScreen selection={selection} onSelection={setSelection} order={order} onOrder={setOrder} settings={settings} onSettings={setSettings}
        recommended={{ outputs: ['intents', 'personas'], from: 'Idea and users' }} />
      <output data-testid="sel">{selection.join(',')}</output>
    </>
  )
}
const steps = () => [...document.querySelectorAll('[data-pz-id="path.step"]')].map((li) => li.dataset.step)
const step = (key) => document.querySelector(`[data-pz-id="path.step"][data-step="${key}"]`)

const change = (name) => fireEvent.click(screen.getByRole('button', { name: `Change: ${name}` }))

describe('Your path', () => {
  it('shows ordered steps with time, Why this?, what was added and the totals; no verdict without the scorecard', () => {
    render(<Harness />)
    expect(screen.getByRole('heading', { level: 2, name: 'Your path' })).toBeTruthy()
    expect(steps()).toEqual(['tracker', 'personas', 'empathyMap', 'journey', 'interviewGuide'])
    expect(within(step('tracker')).getByText(/Added for you:/).parentElement.textContent).toMatch(/Personas \(hypothesis\), Empathy map and Journey map need Known vs unknown tracker/)
    expect(within(step('journey')).queryByText('Why this?')).toBeNull()             // folded until Change (F10)
    expect(within(step('journey')).getByText(/^A persona's/)).toBeTruthy()   // what you get, in plain words
    change('Journey map')
    expect(within(step('journey')).getByText('Why this?')).toBeTruthy()
    expect(within(step('journey')).getByText('Hypothesis')).toBeTruthy()          // integrity labels stay (CP-12)
    expect(screen.getByText(/5 steps, about \d+ minutes\./)).toBeTruthy()
    expect(screen.queryByText(/model runs?/)).toBeNull()
    expect(screen.getByText(/No verdict: add the Idea scorecard/)).toBeTruthy()
  })

  it('Empathy map without Value proposition: no value-proposition step; it stays under Also available (§7 test 4)', () => {
    render(<Harness start={['empathyMap']} />)
    expect(steps()).toEqual(['tracker', 'personas', 'empathyMap'])
    const also = document.querySelector('[data-pz-id="path.also"]')
    expect(within(also).queryByText('Value proposition')).toBeNull()               // folded (F10)
    fireEvent.click(within(also).getByRole('button', { name: /^Show \d+ more you can add/ }))
    expect(within(also).getByText('Value proposition')).toBeTruthy()
    const later = CATALOG.filter((o) => o.ready === false)
    expect(within(also).getAllByRole('button', { name: /^Add / })).toHaveLength(CATALOG.length - 3 - later.length)
    for (const o of later) {
      expect(within(also).queryByRole('button', { name: `Add ${o.name}` })).toBeNull()   // not built yet: no Add
      expect(also.querySelector('[data-pz-id="path.also.later"]').textContent).toContain(o.name)
    }
  })

  it('asks before removing an output others need, shows the effect, and Undo puts it back (§7 test 5)', () => {
    render(<Harness />)
    change('Personas (hypothesis)')
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Personas (hypothesis)' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove Personas (hypothesis)?' })
    expect(dialog.textContent).toMatch(/also removes Empathy map and Journey map, which need it/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep them' }))
    expect(steps()).toContain('personas')

    fireEvent.click(screen.getByRole('button', { name: 'Remove: Personas (hypothesis)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove them' }))
    expect(screen.getByTestId('sel').textContent).toBe('interviewGuide')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByTestId('sel').textContent).toBe('personas,empathyMap,journey,interviewGuide')
  })

  it('removes an output nothing needs without asking', () => {
    render(<Harness />)
    change('Interview guide')
    fireEvent.click(screen.getByRole('button', { name: 'Remove: Interview guide' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(steps()).not.toContain('interviewGuide')
  })

  it('sets depth per step, with the choice marked by a check and a word, and the estimate follows', () => {
    render(<Harness start={['framing']} />)
    expect(screen.getByText(/1 step, about 3 minutes/)).toBeTruthy()
    change('Problem statement and framing')
    const deep = screen.getByRole('radio', { name: /^Deep/ })
    fireEvent.click(deep)
    expect(deep.checked).toBe(true)
    expect(screen.getByRole('radio', { name: /^Deep.*Selected/ })).toBeTruthy()
    expect(screen.getByText(/1 step, about 5 minutes/)).toBeTruthy()
  })

  it('skips a step for now, also one added for another, and says what that affects', () => {
    render(<Harness start={['journey']} />)
    change('Personas (hypothesis)')
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now: Personas (hypothesis)' }))
    expect(within(step('personas')).getByText('Skipped for now')).toBeTruthy()
    expect(within(step('personas')).getByText(/Added for you:/)).toBeTruthy()      // still marked as added
    expect(within(step('journey')).getByText(/Needs Personas \(hypothesis\), which you skipped/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Include: Personas (hypothesis)' }))
    expect(within(step('personas')).queryByText('Skipped for now')).toBeNull()
  })

  it('reorders steps that do not depend on each other, and says why not otherwise', () => {
    render(<Harness start={['framing', 'interviewGuide']} />)
    expect(steps()).toEqual(['framing', 'interviewGuide'])
    change('Interview guide')
    fireEvent.click(screen.getByRole('button', { name: 'Move up: Interview guide' }))
    expect(steps()).toEqual(['interviewGuide', 'framing'])
  })

  it('refuses a move that would put a step before what it needs', () => {
    render(<Harness start={['painMap']} />)
    change('Pain point map')
    fireEvent.click(screen.getByRole('button', { name: 'Move up: Pain point map' }))
    expect(screen.getByText('Pain point map needs Problem statement and framing, so it has to come after it.')).toBeTruthy()
    expect(steps()).toEqual(['framing', 'painMap'])
  })

  it('shows eight steps at first and the rest on request', () => {
    render(<Harness start={OUTPUT_KEYS} />)
    expect(steps()).toHaveLength(8)
    fireEvent.click(screen.getByRole('button', { name: `Show all ${OUTPUT_KEYS.length} steps` }))
    expect(steps()).toHaveLength(OUTPUT_KEYS.length)
  })

  it('says when the path ends in a verdict, and when an output is not built yet', () => {
    render(<Harness start={['scorecard', 'jobs']} />)
    expect(screen.getByText(/Ends in a verdict computed by PointZero\./)).toBeTruthy()
    expect(within(step('jobs')).getByText(/Not built yet/)).toBeTruthy()
  })
})

describe('the picker', () => {
  it('lists every output in five groups with what it needs, its time and a preview; search narrows it', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit path' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Choose your outputs' })).toBeTruthy()
    expect(document.querySelectorAll('[data-pz-id="path.output"]')).toHaveLength(CATALOG.length)
    for (const g of ['Understand the situation', 'Understand people', 'Shape the solution', 'Decide', 'Plan and hand off']) expect(screen.getByRole('heading', { level: 3, name: g })).toBeTruthy()
    const journey = document.querySelector('[data-output="journey"]')
    expect(journey.textContent).toMatch(/Needs: Personas \(hypothesis\)/)
    expect(journey.textContent).toMatch(/About 6 min/)
    expect(within(journey).getByText('Selected')).toBeTruthy()
    expect(document.querySelector('[data-output="tracker"]').textContent).toMatch(/In your path: Personas \(hypothesis\), Empathy map and Journey map need/)
    fireEvent.change(screen.getByLabelText('Search outputs'), { target: { value: 'empathy' } })
    expect([...document.querySelectorAll('[data-pz-id="path.output"]')].map((c) => c.dataset.output)).toEqual(['empathyMap'])
  })

  it('ticks and unticks outputs, asking first when others need one', () => {
    render(<Harness start={['empathyMap']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit path' }))
    fireEvent.click(within(document.querySelector('[data-output="valueProp"]')).getByRole('checkbox'))
    expect(screen.getByTestId('sel').textContent).toBe('empathyMap,valueProp')
    fireEvent.click(within(document.querySelector('[data-output="personas"]')).getByRole('checkbox'))
    expect(screen.getByRole('dialog').textContent).toMatch(/also removes Empathy map/)
  })

  it('applies a preset or Recommend for me, and Undo restores the choice', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit path' }))
    fireEvent.click(screen.getByRole('button', { name: /^Should I build this\?/ }))
    expect(screen.getByTestId('sel').textContent).toBe('framing,painMap,concepts,scorecard,evidence,summary')
    expect(screen.getByRole('button', { name: /^Should I build this\?.*Selected/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /^Recommend for me/ }))
    expect(screen.getByTestId('sel').textContent).toBe('intents,personas')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByTestId('sel').textContent).toBe('framing,painMap,concepts,scorecard,evidence,summary')
  })
})

describe('See an example (CP-9)', () => {
  it('has a sample for every output', () => {
    for (const k of OUTPUT_KEYS) expect(SAMPLES[k], k).toBeTruthy()
  })

  it('shows the example in a dialog, clearly marked as a sample', () => {
    render(<Harness />)
    change('Empathy map')
    fireEvent.click(screen.getByRole('button', { name: 'See an example: Empathy map' }))
    const d = screen.getByRole('dialog', { name: 'Example: Empathy map' })
    expect(d.textContent).toMatch(/Sample content\./)
    expect(d.textContent).toMatch(/made-up project/)
    expect(within(d).getByText('Feels')).toBeTruthy()
    fireEvent.click(within(d).getByRole('button', { name: 'Close the example' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('accessibility (§7 test 13)', () => {
  it('has no icon-only controls: every button and choice has a text name', () => {
    render(<Harness />)
    const check = () => {
      for (const b of screen.getAllByRole('button')) expect(b.textContent.trim() || b.getAttribute('aria-label'), b.outerHTML.slice(0, 80)).toMatch(/\w/)
      for (const r of screen.queryAllByRole('radio')) expect(r.closest('label').textContent).toMatch(/\w/)
    }
    check()
    fireEvent.click(screen.getByRole('button', { name: 'Edit path' }))
    check()
    for (const c of screen.getAllByRole('checkbox')) expect(c.closest('label').textContent).toMatch(/\w/)
  })
})
