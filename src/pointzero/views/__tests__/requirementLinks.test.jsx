// Solutions and pain points matched to the BRD and PRD by their words (user,
// 2026-12-09: "Mapped the solution to the BRD and PRD if possible"). Fake data only.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../../core/api.js', () => ({
  attachmentFile: vi.fn(),
  attachmentLayout: vi.fn(async () => ({ kind: 'passages' })),
  attachmentText: vi.fn(async () => ({ passages: ['Purpose of the document.', 'BR-3 Planners rebuild the weekly press schedule in minutes after a machine breakdown.'] })),
}))

const { default: PainSolutionMap } = await import('../components/PainSolutionMap.jsx')

const BRD = [{ doc: 'BRD', id: 'at_1', name: '03_BRD.docx', passages: ['Purpose of the document.', 'BR-3 Planners rebuild the weekly press schedule in minutes after a machine breakdown.'] }]
const pains = [
  { id: 'pp_1', title: 'Manual schedule rebuilds', description: 'Planners rebuild the weekly schedule by hand after every breakdown.', severity: 'critical' },
  { id: 'pp_2', title: 'Scrap rates', description: 'Too much scrap.', severity: 'minor' },
]
const solutions = [{ id: 'sc_1', title: 'Scheduling platform', pitch: 'Rebuilds the weekly press schedule in minutes after a breakdown.', addressesPainIds: ['pp_1'] }]

describe('BRD and PRD links', () => {
  it('links a matching solution to the passage, labelled as a word match, and opens the file there', async () => {
    render(<PainSolutionMap show="both" stage2={pains} stage3={solutions} item={{ id: 'vf_fake' }} reqDocs={BRD} />)
    const card = document.querySelector('[data-solution-id="sc_1"]')
    expect(within(card).getByText(/by word match/)).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: /BRD · BR-3/ }))
    const dialog = await screen.findByRole('dialog', { name: '03_BRD.docx' })
    expect(within(dialog).getByRole('region', { name: 'Passage 2' }).className).toMatch(/bg-copilot-tint/)
  })

  it('marks the matching pain note, not the one with too few words in common', () => {
    render(<PainSolutionMap show="pains" stage2={pains} stage3={[]} item={{ id: 'vf_fake' }} reqDocs={BRD} />)
    const marks = document.querySelectorAll('[data-pz-role="requirement-mark"]')
    expect(marks).toHaveLength(1)
    expect(marks[0].closest('[data-pain-id]').getAttribute('data-pain-id')).toBe('pp_1')
    expect(marks[0].textContent).toBe('In BRD')
  })

  it('shows nothing without a BRD or PRD', () => {
    render(<PainSolutionMap show="both" stage2={pains} stage3={solutions} item={{ id: 'vf_fake' }} reqDocs={[]} />)
    expect(document.querySelector('[data-pz-role="requirement-links"], [data-pz-role="requirement-mark"]')).toBeNull()
  })
})
