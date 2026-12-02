// The Scout gate exists so PointZero cannot put its own drafts into the user's
// Projects list unasked. These tests hold the two halves of that promise: the card
// shows what is being proposed, and each button reports the user's decision.

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Suggested from '../Suggested.jsx'
import { splitProposal, joinProposal } from '../../../core/proposals.js'

const ScoutProposals = (props) => <MemoryRouter><Suggested {...props} /></MemoryRouter>

const PROPOSAL = {
  id: 'vf_scout_1',
  title: 'Local Agent Audit Kit',
  problemStatement:
    'Teams running local agents cannot show what an agent did after the fact.\n\n' +
    'Target user: small teams shipping internal AI agents\n\n' +
    'Wedge: a drop-in audit log that records every tool call',
  shortSummary: 'Three of your saved sources raised this in the last month.',
  evidenceSummary: ['[topic] agent governance', '[doc] Loop engineering'],
}

describe('splitProposal', () => {
  it('separates problem, target user and wedge', () => {
    const p = splitProposal(PROPOSAL.problemStatement)
    expect(p.target).toBe('small teams shipping internal AI agents')
    expect(p.wedge).toBe('a drop-in audit log that records every tool call')
    expect(p.problem).toMatch(/cannot show what an agent did/)
    // The lines it lifted out must not be left behind in the problem text.
    expect(p.problem).not.toMatch(/Target user:|Wedge:/)
  })

  it('survives a statement with no target or wedge', () => {
    const p = splitProposal('Just a bare problem.')
    expect(p).toEqual({ problem: 'Just a bare problem.', target: '', wedge: '' })
  })

  it('treats missing input as empty rather than throwing', () => {
    expect(splitProposal(undefined).problem).toBe('')
    expect(splitProposal(null).problem).toBe('')
  })
})

describe('ScoutProposals', () => {
  const noop = () => {}

  it('renders nothing when there is nothing to approve', () => {
    const { container } = render(
      <Suggested proposals={[]} busy={false} onApprove={noop} onReject={noop} onDefer={noop} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the title, the problem and the proposed solution before approval', () => {
    render(
      <ScoutProposals proposals={[PROPOSAL]} busy={false} onApprove={noop} onReject={noop} onDefer={noop} />,
    )
    expect(screen.getByText('Local Agent Audit Kit')).toBeTruthy()
    expect(screen.getByText(/cannot show what an agent did/)).toBeTruthy()
    expect(screen.getByText('small teams shipping internal AI agents')).toBeTruthy()
    expect(screen.getByText(/a drop-in audit log/)).toBeTruthy()
    // Citing its sources is what makes the proposal checkable.
    expect(screen.getByText(/agent governance/)).toBeTruthy()
    // It must be explicit that this is not in the list yet.
    expect(screen.getByText(/None is in your list or scored until you approve it/i)).toBeTruthy()
  })

  it('passes no edits through when the user approves untouched', () => {
    const onApprove = vi.fn()
    render(
      <ScoutProposals proposals={[PROPOSAL]} busy={false} onApprove={onApprove} onReject={noop} onDefer={noop} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(onApprove).toHaveBeenCalledTimes(1)
    expect(onApprove.mock.calls[0][0].id).toBe('vf_scout_1')
    expect(onApprove.mock.calls[0][1]).toBeUndefined()
  })

  it('reports defer and discard as separate decisions', () => {
    const onDefer = vi.fn()
    const onReject = vi.fn()
    render(
      <ScoutProposals proposals={[PROPOSAL]} busy={false} onApprove={noop} onReject={onReject} onDefer={onDefer} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDefer).toHaveBeenCalledTimes(1)
    expect(onReject).toHaveBeenCalledTimes(1)
  })

  it('disables every decision while a write is in flight', () => {
    render(
      <ScoutProposals proposals={[PROPOSAL]} busy onApprove={noop} onReject={noop} onDefer={noop} />,
    )
    for (const name of ['Approve', 'Edit', 'Later', 'Dismiss']) {
      expect(screen.getByRole('button', { name }).disabled).toBe(true)
    }
  })

  it('passes the edited fields, rejoined, when the user approves after editing', () => {
    const onApprove = vi.fn()
    render(
      <ScoutProposals proposals={[PROPOSAL]} busy={false} onApprove={onApprove} onReject={noop} onDefer={noop} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Agent Audit Log' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve with edits' }))
    const edits = onApprove.mock.calls[0][1]
    expect(edits.title).toBe('Agent Audit Log')
    expect(splitProposal(edits.problemStatement).wedge).toBe('a drop-in audit log that records every tool call')
  })
})

describe('joinProposal', () => {
  it('is the inverse of splitProposal', () => {
    expect(joinProposal(splitProposal(PROPOSAL.problemStatement))).toBe(PROPOSAL.problemStatement)
  })
})
