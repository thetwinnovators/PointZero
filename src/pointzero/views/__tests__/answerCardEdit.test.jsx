// Each answer card has its own Edit (user, 2026-12-09: "separate cards should
// have their own edit"), and only that card's answer changes. Fake data only.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import { GeneratedField } from '../sprint/parts.jsx'

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  window.scrollTo = vi.fn()
})

const START = 'Q1: Who waits longest?\nThe late shift.\n\nQ2: What breaks first?\nThe booking form.'

function Field({ onSave }) {
  const [value, setValue] = useState(START)
  return (
    <MemoryRouter>
      <GeneratedField pzId="test.answers" title="Answers" value={value} readFirst
        questions={[{ n: 1, text: 'Who waits longest?' }, { n: 2, text: 'What breaks first?' }]}
        onChange={(v) => { setValue(v); onSave(v) }} onGenerate={() => {}} generateLabel="Generate answers" />
    </MemoryRouter>
  )
}

describe('answer cards', () => {
  it('edits one answer and leaves the other as it is', () => {
    const onSave = vi.fn()
    render(<Field onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit the answer to question 2' }))
    const box = screen.getByLabelText('The answer')
    expect(box.value).toContain('The booking form.')
    fireEvent.change(box, { target: { value: 'What breaks first?\nThe payment step.' } })
    const saved = onSave.mock.calls.at(-1)[0]
    expect(saved).toContain('Q1: Who waits longest?\nThe late shift.')
    expect(saved).toContain('Q2: What breaks first?\nThe payment step.')
    expect(saved).not.toContain('The booking form.')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByLabelText('The answer')).toBeNull()
  })
})
