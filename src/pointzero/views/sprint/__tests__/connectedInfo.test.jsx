// A file card lists what in the project came from the file (user, 2026-12-10). Fake data only.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const guide = vi.hoisted(() => ({ showMe: vi.fn() }))
vi.mock('../../copilot/guideStore.js', () => guide)

import ConnectedInfo from '../ConnectedInfo.jsx'

const file = { id: 'at_fake', name: 'fake-prd.docx', permission: 'read' }
const item = {
  id: 'p_fake',
  stage2: [{ id: 'pp_1', title: 'No-shows cost money', files: [{ id: 'at_fake', name: 'fake-prd.docx', n: null }] }],
  hypotheses: [{ id: 'h_1', statement: 'We believe that reminders cut no-shows.', review: 'pending', basis: { files: [{ id: 'at_fake', name: 'fake-prd.docx', n: 1 }] } }],
}

describe('Connected information', () => {
  it('counts the items on the button and lists them by kind', () => {
    render(<ConnectedInfo item={item} a={file} onGo={() => {}} />)
    const button = screen.getByRole('button', { name: /Connected information: 2 items came from fake-prd\.docx/ })
    fireEvent.click(button)
    expect(screen.getByRole('heading', { name: /Pain points/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Hypotheses/ })).toBeTruthy()
    expect(screen.getByText('No-shows cost money')).toBeTruthy()
    expect(screen.getByText('Draft to review')).toBeTruthy()
  })

  it('Go to it opens the tab and points at the item', () => {
    const onGo = vi.fn()
    render(<ConnectedInfo item={item} a={file} onGo={onGo} />)
    fireEvent.click(screen.getByRole('button', { name: /Connected information/ }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Go to it' })[0])
    expect(onGo).toHaveBeenCalledWith('define', 'pains')
    expect(guide.showMe).toHaveBeenCalledWith('analyse.ideation.note', { entity: 'pp_1' })
  })

  it('with nothing linked, says so and offers the way on', () => {
    const go = vi.fn()
    render(<ConnectedInfo item={{ id: 'p_empty' }} a={file} onGo={() => {}} onDraft={{ label: 'Go to Problem framing', go }} />)
    fireEvent.click(screen.getByRole('button', { name: /Connected information: 0 items/ }))
    expect(screen.getByText('Nothing is linked to this file yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to Problem framing' }))
    expect(go).toHaveBeenCalled()
  })
})
