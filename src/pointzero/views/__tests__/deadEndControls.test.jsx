// A failed or empty state always offers the control that resolves it: a draft
// that was not applied can be tried again, and an audit log that could not be
// read can be read again.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const api = vi.hoisted(() => ({ listCopilotAudit: vi.fn(), getImageQuota: vi.fn(async () => null) }))
vi.mock('../../core/api.js', () => api)

import DraftCard from '../copilot/DraftCard.jsx'
import GuideHealth from '../help/GuideHealth.jsx'

const plan = { action: 'updateField', label: 'Write the problem statement', risk: 'low', reversible: true, args: { field: 'problemStatement' }, preview: { kind: 'text', label: 'Problem statement', after: 'Gym owners lose members.' } }

describe('no dead ends', () => {
  it('a draft that was not applied keeps Try again and Discard', () => {
    const onApply = vi.fn()
    render(<DraftCard plan={plan} status="failed" message="The field is locked." onApply={onApply} onDiscard={vi.fn()} />)
    expect(screen.getByText('Not applied.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ action: 'updateField', args: expect.objectContaining({ value: 'Gym owners lose members.' }) }))
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy()
  })

  it('an applied draft offers no Try again', () => {
    render(<DraftCard plan={plan} status="applied" onApply={vi.fn()} onDiscard={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('the guide health report reads the audit log again on Try again', async () => {
    api.listCopilotAudit.mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce({ entries: [] })
    render(<GuideHealth />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read: Failed to fetch/)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/No drift/)).toBeTruthy()
    expect(api.listCopilotAudit).toHaveBeenCalledTimes(2)
  })
})
