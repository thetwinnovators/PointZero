// A `formatted` field (Competitors, Build): the text box only while the model
// writes or you edit; once written, the formatted result with an Edit button,
// its numbered list in two columns (user, 2026-12-07).
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { GeneratedField } from '../parts.jsx'

const TEXT = '## Competitors\n\n1. **Alpha** - books visits.\n\n2. **Beta** - sends reminders.\n\n3. **Gamma** - runs clinics.'

function field(props) {
  return render(
    <GeneratedField pzId="analyse.competitors.generate" title="Competitive research" value={TEXT} onChange={vi.fn()}
      onGenerate={vi.fn()} onStop={vi.fn()} generating={false} generateLabel="Research competitors" formatted previewColumns {...props} />,
  )
}

describe('GeneratedField, formatted', () => {
  it('collapses the text box once written and lays the list out in two columns', () => {
    const { container } = field()
    expect(container.querySelector('textarea')).toBeNull()
    const ols = container.querySelectorAll('ol')
    expect(ols).toHaveLength(1)
    expect(ols[0].children).toHaveLength(3)
    expect(container.querySelector('[data-pz-id="sprint.generated.text"]').className).toContain('md:[&_ol]:grid-cols-2')
  })

  it('opens the text box with Edit', () => {
    const { container } = field()
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }))
    expect(container.querySelector('textarea')).not.toBeNull()
  })

  it('shows the text box while the model writes', () => {
    const { container } = field({ generating: true })
    expect(container.querySelector('textarea')).not.toBeNull()
  })
})
