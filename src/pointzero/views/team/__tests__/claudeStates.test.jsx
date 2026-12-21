import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, within, renderHook, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import TeamBar from '../TeamBar.jsx'
import { setProtectClients } from '../../../core/claudeProtect.js'
import { useProtectClients, useProjectFiles } from '../claudeHooks.js'
import { listAttachments } from '../../../core/api.js'
import { ATTACHMENTS_CHANGED, rememberFiles } from '../../../core/fileKnowledge.js'

vi.mock('../../../core/api.js', async (importOriginal) => ({ ...(await importOriginal()), listAttachments: vi.fn() }))

const team = [{ id: 'a', name: 'Kel A.', role: 'edit', colour: 'teal' }]
const client = (on) => ({ id: 'p1', title: 'HamCom scheduling', projectMode: 'client_discovery', clientProfile: { clientName: 'Harlan & Cole' }, anonymize: { enabled: on, alias: 'HamCom' } })
const open = (item, extra = {}) => {
  render(<MemoryRouter><TeamBar projectId="p1" members={team} onSave={() => {}} item={item} files={[]} {...extra} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: /^Share/ }))
  return screen.getByRole('dialog')
}

beforeEach(() => { localStorage.clear() })

describe('Connect Claude in a client project', () => {
  it('blocked: reason and Turn on Anonymize, no Connect Claude', () => {
    const onTurnOnAnonymize = vi.fn()
    const d = open(client(false), { onTurnOnAnonymize })
    expect(within(d).getByText('Claude cannot connect to this client project.')).toBeTruthy()
    expect(within(d).queryByRole('button', { name: 'Connect Claude' })).toBeNull()
    fireEvent.click(within(d).getByRole('button', { name: 'Turn on Anonymize' }))
    expect(onTurnOnAnonymize).toHaveBeenCalled()
  })
  it('masked: Connect Claude and the preview button, which opens the dialog', () => {
    const d = open(client(true))
    expect(within(d).getByRole('button', { name: 'Connect Claude' })).toBeTruthy()
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    expect(within(preview).getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(within(preview).queryByText(/Harlan/)).toBeNull()
  })
  it('protection off: the note and today\'s controls', () => {
    setProtectClients(false)
    const d = open(client(false))
    expect(within(d).getByText(/Client projects are not protected from Claude/)).toBeTruthy()
    expect(within(d).getByRole('button', { name: 'Connect Claude' })).toBeTruthy()
  })
  it('an idea project shows today\'s section', () => {
    const d = open({ id: 'p2', projectMode: 'idea' })
    expect(within(d).queryByText(/not protected/)).toBeNull()
    expect(within(d).queryByText(/masked copy/)).toBeNull()
  })
})

describe('the masked note and the preview', () => {
  const rich = () => ({
    ...client(true),
    clientProfile: {
      clientName: 'Harlan & Cole',
      problemYours: 'Harlan & Cole ships late. Ask Dana Price at dana@harlan.example or +1 614 555 0100.',
      stakeholders: 'Dana Price (VP of operations), shift supervisors',
    },
  })

  it('names the alias, or leaves it out with no client name', () => {
    let d = open(client(true))
    expect(within(d).getByText(/with HamCom in place of the client's name/)).toBeTruthy()
    cleanup()
    d = open({ ...client(true), clientProfile: {} })
    expect(within(d).getByText("Claude reads a masked copy of this project, with people's names, emails and phone numbers hidden, and no files.")).toBeTruthy()
  })

  it('shows the counts, the sections and the masked words shaded', () => {
    const files = [{ id: 'f1', name: 'Harlan ops review.pdf' }, { id: 'f2', name: 'plants.xlsx' }]
    const d = open(rich(), { files })
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    expect(within(preview).getByText('A masked copy of HamCom scheduling, built just now. The project itself does not change.')).toBeTruthy()
    for (const chip of ['1 client name', '1 email', '1 phone number', '2 files left out']) expect(within(preview).getByText(chip)).toBeTruthy()
    expect(within(preview).getByText(/^\d+ people$/)).toBeTruthy()
    expect(within(preview).getByRole('button', { name: /Define/ })).toBeTruthy()
    expect(within(preview).queryByText(/Harlan|Dana|Price|555/)).toBeNull()
    const shaded = [...preview.querySelectorAll('mark')].map((m) => m.textContent)
    expect(shaded).toEqual(expect.arrayContaining(['HamCom', '[email]', '[phone]', 'the VP of operations']))
  })

  it('the subtitle comes from the masked copy: No person, email or phone in it', () => {
    const d = open({ ...client(true), title: 'Kel A. and dana@harlan.example on Harlan & Cole scheduling' })
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    const subtitle = within(preview).getByText(/^A masked copy of /)
    expect(subtitle.textContent).not.toMatch(/Kel|dana@|Harlan/)
    expect(subtitle.textContent).toMatch(/\[email\]/)
    expect(subtitle.textContent).toMatch(/HamCom/)
  })

  it('lists the left-out files by label and type, never by name, under Define', () => {
    const files = [{ id: 'f1', name: 'Harlan ops review.pdf' }, { id: 'f2', name: 'Shift roster 2026.xlsx' }]
    const d = open(rich(), { files })
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    const block = preview.querySelector('[data-claude-files]')
    expect(block).toBeTruthy()
    expect(within(block).getByRole('heading', { name: 'Files' })).toBeTruthy()
    expect(block.textContent).toMatch(/File 1 PDF, File 2 XLSX\. Names and contents are left out\./)
    expect([...block.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['File 1', 'File 2'])
    expect(block.querySelector('mark').className).toMatch(/bg-subtle/)
    expect(preview.textContent).not.toMatch(/ops review|Shift roster|\.pdf|\.xlsx/i)
  })

  it('with no Define section the files get their own entry, and with no files there is no block', () => {
    let d = open(client(true), { files: [{ id: 'f1', name: 'brief.docx' }] })
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    let preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    expect(within(preview).getByRole('button', { name: /^Files/ })).toBeTruthy()
    expect(preview.querySelector('[data-claude-files]').textContent).toMatch(/File 1 DOCX/)
    cleanup()
    d = open(rich())
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    expect(preview.querySelector('[data-claude-files]')).toBeNull()
    expect(within(preview).queryByRole('button', { name: /^Files/ })).toBeNull()
  })

  it('Connect Claude in the preview connects the picked account and closes', () => {
    const onSave = vi.fn()
    const d = open(client(true), { onSave })
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    fireEvent.click(within(preview).getByRole('button', { name: 'Connect Claude' }))
    expect(onSave).toHaveBeenCalled()
    expect(onSave.mock.calls[0][0].find((m) => m.id === 'a').claude).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'What Claude will read' })).toBeNull()
  })

  it('masks the client website and counts it in a links chip', () => {
    const d = open({ ...rich(), clientProfile: { ...rich().clientProfile, links: 'https://www.harlancole.com' } })
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    expect(within(preview).getByText('1 link')).toBeTruthy()
    expect(preview.textContent).not.toMatch(/harlancole/)
    expect([...preview.querySelectorAll('mark')].map((m) => m.textContent)).toContain('[link]')
  })

  it('takes in files that arrive while the preview is open', () => {
    const tree = (files) => <MemoryRouter><TeamBar projectId="p1" members={team} onSave={() => {}} item={rich()} files={files} /></MemoryRouter>
    const { rerender } = render(tree([]))
    fireEvent.click(screen.getByRole('button', { name: /^Share/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'See what Claude will read' }))
    expect(within(screen.getByRole('dialog', { name: 'What Claude will read' })).queryByText(/left out$/)).toBeNull()
    rerender(tree([{ id: 'f1', name: 'Harlan ops review.pdf' }]))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    expect(within(preview).getByText('1 file left out')).toBeTruthy()
    expect(preview.querySelector('[data-claude-files]').textContent).toMatch(/File 1 PDF/)
  })

  it('Cancel closes the preview and leaves the panel open', () => {
    const d = open(client(true))
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'What Claude will read' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'What Claude will read' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Share this project' })).toBeTruthy()
  })
})

describe('claudeHooks', () => {
  it('useProtectClients follows the setting', () => {
    const { result } = renderHook(() => useProtectClients())
    expect(result.current).toBe(true)
    setProtectClients(false)
    return waitFor(() => expect(result.current).toBe(false))
  })
  it('useProjectFiles lists the attachments, and nothing on an error', async () => {
    listAttachments.mockResolvedValueOnce({ attachments: [{ id: 'f1', name: 'brief.pdf', size: 3 }] })
    const ok = renderHook(() => useProjectFiles('p1'))
    expect(ok.result.current).toEqual([])
    await waitFor(() => expect(ok.result.current).toEqual([{ id: 'f1', name: 'brief.pdf' }]))
    listAttachments.mockRejectedValueOnce(new Error('offline'))
    const bad = renderHook(() => useProjectFiles('p2'))
    await new Promise((r) => setTimeout(r, 0))
    expect(bad.result.current).toEqual([])
  })
  it('useProjectFiles lists the files again when they change, and keeps the last list on a failed refetch', async () => {
    listAttachments.mockReset()
    listAttachments.mockResolvedValueOnce({ attachments: [{ id: 'f1', name: 'brief.pdf' }] })
    const { result } = renderHook(() => useProjectFiles('p3'))
    await waitFor(() => expect(result.current).toEqual([{ id: 'f1', name: 'brief.pdf' }]))
    // An upload or delete in the files panel: It lists them again and remembers the notes (rememberFiles).
    listAttachments.mockResolvedValueOnce({ attachments: [{ id: 'f1', name: 'brief.pdf' }, { id: 'f2', name: 'roster.xlsx' }] })
    rememberFiles('p3', [])
    await waitFor(() => expect(result.current.map((f) => f.name)).toEqual(['brief.pdf', 'roster.xlsx']))
    // Files Do it for me uploaded.
    listAttachments.mockResolvedValueOnce({ attachments: [{ id: 'f2', name: 'roster.xlsx' }] })
    window.dispatchEvent(new CustomEvent(ATTACHMENTS_CHANGED, { detail: { sprintId: 'p3' } }))
    await waitFor(() => expect(result.current.map((f) => f.name)).toEqual(['roster.xlsx']))
    // Another project's change is not this one's.
    const calls = listAttachments.mock.calls.length
    window.dispatchEvent(new CustomEvent(ATTACHMENTS_CHANGED, { detail: { sprintId: 'other' } }))
    expect(listAttachments.mock.calls.length).toBe(calls)
    // A failed refetch keeps what was listed, so no name goes unmasked.
    listAttachments.mockRejectedValueOnce(new Error('offline'))
    rememberFiles('p3', [])
    await waitFor(() => expect(listAttachments.mock.calls.length).toBe(calls + 1))
    await new Promise((r) => setTimeout(r, 0))
    expect(result.current.map((f) => f.name)).toEqual(['roster.xlsx'])
  })
})
