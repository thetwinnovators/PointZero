import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import EmpathyMap from '../client/EmpathyMap.jsx'

afterEach(cleanup)

describe('EmpathyMap (user, 2026-12-05: in the persona\'s own voice)', () => {
  it('lists several entries, with Says and Thinks in speech marks', () => {
    render(<EmpathyMap e={{ id: 'p1', says: 'I just need to know it is ready.\nCan you text me instead?', thinks: 'They have lost it again', feels: 'Anxious before the weekend\nRelieved when it is ready' }} />)
    const map = screen.getByLabelText('Empathy map')
    expect(within(map).getByText('“I just need to know it is ready.”')).toBeTruthy()
    expect(within(map).getByText('“Can you text me instead?”')).toBeTruthy()
    expect(within(map).getByText('“They have lost it again”')).toBeTruthy()
    expect(within(map).getByText('Relieved when it is ready').tagName).toBe('LI')
  })
})
