// The .0 pictogram follows the way forward an empty state offers (user, 2026-12-08).
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Flame } from 'lucide-react'
import { EmptyState } from '../Misc.jsx'
import Button from '../Button.jsx'

const lookOf = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>).container.querySelector('[data-pz-look]').dataset.pzLook

describe('Empty state pictogram', () => {
  it('is the empty zero when you can add it yourself', () => {
    expect(lookOf(<EmptyState icon={Flame} title="No stages yet" action={<Button pzId="t.add">Add the first stage</Button>}>Text.</EmptyState>)).toBe('add')
  })
  it('shows Agent .0 when a Draft button is on offer, even beside another button', () => {
    expect(lookOf(<EmptyState icon={Flame} title="No stages yet" action={(
      <div><Button pzId="t.draft" variant="agent">Draft the journey</Button><Button pzId="t.add">Add the first stage</Button></div>
    )}>Text.</EmptyState>)).toBe('agent')
  })
  it('holds the section icon when the way forward is somewhere else', () => {
    const { container } = render(<MemoryRouter><EmptyState icon={Flame} title="No personas yet" action={<Button pzId="t.go" to="/x">Go to Users</Button>}>Text.</EmptyState></MemoryRouter>)
    expect(container.querySelector('[data-pz-look]').dataset.pzLook).toBe('elsewhere')
    expect(container.querySelector('svg .lucide-flame, svg.lucide-flame')).not.toBeNull()
  })
  it('lets a page choose', () => {
    expect(lookOf(<EmptyState icon={Flame} title="T" look="agent" action={<Button pzId="t.add">Add</Button>}>Text.</EmptyState>)).toBe('agent')
  })
})
