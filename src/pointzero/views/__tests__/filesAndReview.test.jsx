// Files in Define (unattended update §3: AT-1, AT-2, AT-5, AT-11, AT-13) and
// the review queue (§2.5: RV-1 to RV-3, RV-5, RV-7, keys J/K/A/E/R), in the
// running sprint workspace with the server and the model mocked.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [], files: [] }))
vi.mock('../../core/storage.js', () => ({
  loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))),
  saveItem: vi.fn(async (it) => { store.items = store.items.map((x) => (x.id === it.id ? structuredClone(it) : x)) }),
}))
const runSprint = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../core/runner.js', () => ({ runSprint }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield 'A summary of the interview notes.' }) }))
const api = vi.hoisted(() => ({
  upload: vi.fn(), permission: vi.fn(), del: vi.fn(), retrieve: vi.fn(), notes: vi.fn(), audit: vi.fn(async () => ({})),
  layout: vi.fn(async () => ({ kind: 'passages' })),
}))
vi.mock('../../core/api.js', () => ({
  auditCopilot: api.audit, researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })),
  planResearch: vi.fn(), startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: store.files.map((f) => ({ ...f })) })),
  attachmentInfo: vi.fn(async () => ({ maxBytes: 20 * 1024 * 1024, types: ['pdf', 'docx', 'txt', 'md', 'csv'], ollamaRemote: true })),
  uploadAttachment: api.upload, setAttachmentPermission: api.permission, deleteAttachment: api.del, retrieveAttachments: api.retrieve, saveAttachmentNotes: api.notes,
  attachmentLayout: api.layout, attachmentText: vi.fn(async () => ({ passages: ['First passage.', 'Second passage.'] })), attachmentFile: vi.fn(),
}))

import SprintWorkspace from '../sprint/SprintWorkspace.jsx'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = (extra = {}) => ({
  id: 's1', title: 'Gym churn', problemStatement: 'Gym owners lose members.', status: 'complete', followUpQuestions: 'Q', problemDiscovery: 'A',
  stage1: {}, stage2: [], stage3: [], stage4: [], stage6: {}, stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 8 }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null }, ...extra,
})
const file = (extra = {}) => ({ id: 'at_0000000001', sprintId: 's1', name: 'notes.txt', ext: 'txt', size: 2048, permission: 'read', status: 'indexed', message: null, pages: null, chars: 40, passages: 1, uploadedAt: '2026-12-01T10:00:00.000Z', lastReadAt: null, readable: true, ...extra })
const open = (path) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/sprints/:id" element={<SprintWorkspace />} /></Routes></MemoryRouter>)

beforeEach(() => {
  store.items = [sprint()]; store.files = []
  for (const f of Object.values(api)) f.mockReset?.()
  api.audit.mockImplementation(async () => ({}))
  api.notes.mockImplementation(async (id, aid, notes) => { store.files = store.files.map((x) => (x.id === aid ? { ...x, notes } : x)); return { attachment: store.files.find((x) => x.id === aid) } })
  api.retrieve.mockImplementation(async () => ({ passages: [{ attachmentId: 'at_0000000002', name: 'interview.txt', n: 0, text: 'Lifters copy sets by hand.' }], storedOnly: [] }))
})

describe('Files in Define (AT-1, AT-2, AT-5, AT-11, AT-13)', () => {
  it('every file needs a choice before it uploads; a file to read is read whole, and its notes wait for review', async () => {
    open('/sprints/s1?phase=frame&part=files')
    await screen.findByRole('heading', { name: 'No files yet' })
    api.upload.mockImplementation(async (id, body) => { const a = file({ id: 'at_0000000002', name: body.name, permission: body.permission }); store.files.push(a); return { attachment: a } })
    const input = document.querySelector('[data-pz-id="define.files.input"]')
    fireEvent.change(input, { target: { files: [new File(['Lifters copy sets by hand.'], 'interview.txt', { type: 'text/plain' }), new File(['x'], 'other.md')] } })
    const group = await screen.findByRole('group', { name: 'Choose for each file' })
    expect(within(group).getByText(/Your model server is on another computer/)).toBeTruthy()          // AT-8
    const upload = within(group).getByRole('button', { name: 'Upload' })
    expect(upload.disabled).toBe(true)                                                               // no silent default
    expect(within(group).getByText('Choose for every file to upload.')).toBeTruthy()
    fireEvent.click(within(group).getByRole('button', { name: /Apply “Upload file for future context” to all/ }))
    fireEvent.click(within(group).getAllByRole('radio', { name: /Upload and read file/ })[0])
    expect(upload.disabled).toBe(false)
    fireEvent.click(upload)
    await waitFor(() => expect(api.upload).toHaveBeenCalledTimes(2))
    expect(api.upload.mock.calls.map(([, b]) => [b.name, b.permission])).toEqual([['interview.txt', 'read'], ['other.md', 'stored_only']])
    expect(atob(api.upload.mock.calls[0][1].data)).toBe('Lifters copy sets by hand.')
    // .0 reads it through the same permission-checked retrieval; its notes stay with the file and wait for review.
    await waitFor(() => expect(store.items[0].reviewItems?.[0]).toMatchObject({ id: 'rv_file_at_0000000002', kind: 'attachment-summary', state: 'pending', text: 'A summary of the interview notes.' }), { timeout: 5000 })
    expect(api.retrieve).toHaveBeenCalledWith('s1', '', { k: 8, only: ['at_0000000002'], start: 0 })
    expect(api.notes).toHaveBeenCalledWith('s1', 'at_0000000002', 'A summary of the interview notes.')
  })

  it('shows each file\'s access with an icon and label; switching it and deleting it go to the server', async () => {
    store.files = [file(), file({ id: 'at_0000000003', name: 'scan.png', ext: 'png', permission: 'stored_only', status: 'unsupported', readable: false, message: 'PointZero cannot read .png files; it is kept as stored only.' })]
    api.permission.mockImplementation(async (id, aid, p) => { store.files = store.files.map((f) => (f.id === aid ? { ...f, permission: p } : f)); return {} })
    api.del.mockImplementation(async (id, aid) => { store.files = store.files.filter((f) => f.id !== aid); return {} })
    open('/sprints/s1?phase=frame&part=files')
    const access = await screen.findByRole('radiogroup', { name: '.0 access to notes.txt' })
    expect(within(access).getByRole('radio', { name: 'Readable by .0' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(access).getByRole('radio', { name: 'Stored only' }))
    await waitFor(() => expect(api.permission).toHaveBeenCalledWith('s1', 'at_0000000001', 'stored_only'))
    const png = screen.getByRole('radiogroup', { name: '.0 access to scan.png' })
    expect(within(png).getByRole('radio', { name: 'Readable by .0' }).disabled).toBe(true)       // cannot be read
    expect(screen.getByText('PointZero cannot read .png files; it is kept as stored only.')).toBeTruthy()

    const del = screen.getAllByRole('button', { name: 'Delete' })[0]
    fireEvent.click(del)
    expect(screen.getByText(/Delete “notes.txt”\? The file and its index are removed; this cannot be undone\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))
    expect(api.del).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).find((b) => b.dataset.pzId === 'define.files.delete-confirm'))
    await waitFor(() => expect(api.del).toHaveBeenCalledWith('s1', 'at_0000000001'))
  })

  it('Open shows the text, at the passage a citation points to', async () => {
    store.files = [file()]
    open('/sprints/s1?phase=frame&file=at_0000000001&p=1')
    const dialog = await screen.findByRole('dialog', { name: 'notes.txt' })
    expect(await within(dialog).findByText('Second passage.')).toBeTruthy()
    expect(within(dialog).getByRole('region', { name: 'Passage 2' }).className).toMatch(/bg-copilot-tint/)
  })

  // Wider, and as written (user, 2026-12-09: "make this wider and main the original format").
  it('Open shows a Word file as written, with Passages .0 reads beside it', async () => {
    api.layout.mockImplementationOnce(async () => ({ kind: 'html', html: '<h1>Workflow</h1><table><tr><td>Step</td><td>Owner</td></tr></table>' }))
    store.files = [file()]
    open('/sprints/s1?phase=frame&file=at_0000000001')
    const dialog = await screen.findByRole('dialog', { name: 'notes.txt' })
    expect(await within(dialog).findByRole('heading', { name: 'Workflow' })).toBeTruthy()
    expect(within(dialog).getByRole('table')).toBeTruthy()
    expect(within(dialog).getByRole('tab', { name: 'As written' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Passages .0 reads' }))
    expect(await within(dialog).findByText('Second passage.')).toBeTruthy()
  })
})

const item = (extra) => ({
  id: extra.id, group: extra.group, kind: extra.kind ?? extra.group, target: extra.target ?? null, title: extra.title, what: extra.what ?? 'w', why: extra.why ?? 'y',
  alternatives: '', sources: [], anchor: null, entity: null, text: extra.text ?? null, state: 'pending', createdAt: '2026-12-01T10:00:00.000Z', history: [],
})

describe('the review queue (RV-1 to RV-3, RV-5, RV-7)', () => {
  it('groups the items, moves with J and K, approves with A, edits a field with E, and makes what depends on it stale', async () => {
    store.items = [sprint({
      reviewItems: [
        item({ id: 'rv_stmt', group: 'provisional', kind: 'provisional', target: 'problemStatement', title: 'Problem statement: .0\'s draft' }),
        item({ id: 'rv_s2', group: 'content', kind: 'stage', target: 'stage2', title: 'Stage 2: Pain points' }),
      ],
      copilotAssumptions: [{ id: 'as_goal', text: 'Goal: Decide whether to build (.0 assumed this)', origin: 'assumed', affects: 'analysis', reviewedAt: null }],
    })]
    open('/sprints/s1?view=review')
    const nav = await screen.findByRole('navigation', { name: 'Items to review' })
    expect(within(nav).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Provisional choices (2)', 'Generated content to verify (1)'])
    const current = () => within(nav).getAllByRole('button').find((b) => b.getAttribute('aria-current') === 'true')?.textContent
    expect(current()).toMatch(/Problem statement/)
    fireEvent.keyDown(window, { key: 'j' })
    await waitFor(() => expect(current()).toMatch(/Goal: Decide whether to build/))
    fireEvent.keyDown(window, { key: 'a' })                                                         // the assumption, approved
    await waitFor(() => expect(store.items[0].copilotAssumptions[0].reviewedAt).toBeTruthy())
    fireEvent.keyDown(window, { key: 'k' })
    await waitFor(() => expect(current()).toMatch(/Problem statement/))
    fireEvent.keyDown(window, { key: 'e' })
    const box = await screen.findByRole('textbox', { name: 'Edit' })
    expect(box.value).toBe('Gym owners lose members.')
    fireEvent.change(box, { target: { value: 'Independent gym owners lose a fifth of new members in 90 days.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(store.items[0].problemStatement).toBe('Independent gym owners lose a fifth of new members in 90 days.'))
    const states = Object.fromEntries(store.items[0].reviewItems.map((r) => [r.id, r.state]))
    expect(states.rv_stmt).toBe('edited')
    expect(states.rv_s2).toBe('pending')                                                            // already open: stays as it is
    expect(store.items[0].reviewItems.filter((r) => r.state === 'stale').map((r) => r.target)).toEqual(['stage1', 'stage3', 'stage4', 'stage5', 'stage6'])
    expect(api.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'review', outcome: 'edited', args: expect.objectContaining({ before: 'Gym owners lose members.' }) }))
  })

  it('rejecting a stage re-runs it and the stages after it, then clears their staleness', async () => {
    store.items = [sprint({ reviewItems: [item({ id: 'rv_s4', group: 'content', kind: 'stage', target: 'stage4', title: 'Stage 4: Feasibility' })] })]
    open('/sprints/s1?view=review')
    await screen.findByRole('navigation', { name: 'Items to review' })
    fireEvent.keyDown(window, { key: 'r' })
    await waitFor(() => expect(runSprint).toHaveBeenCalled())
    expect(runSprint.mock.calls[0][3]).toEqual({ only: ['stage4', 'stage5', 'stage6'] })
    await waitFor(() => expect(store.items[0].reviewItems.every((r) => r.state !== 'stale')).toBe(true))
    expect(store.items[0].reviewItems.find((r) => r.id === 'rv_s4').state).toBe('rejected')
  })

  it('sign-off appears only once nothing is pending, and the project then says who reviewed it', async () => {
    store.items = [sprint({ reviewItems: [{ ...item({ id: 'rv_done', group: 'content', title: 'Done item' }), state: 'approved', decidedAt: '2026-12-01T10:00:00.000Z' }] })]
    open('/sprints/s1?view=review')
    fireEvent.click(await screen.findByRole('button', { name: 'Sign off the review' }))
    expect(await screen.findByText(/^Reviewed on \d{4}-\d{2}-\d{2} by you\.$/)).toBeTruthy()
    expect(store.items[0].reviewSignoff).toMatchObject({ by: 'you' })
  })

  it('the project header offers Review while anything is pending, and Decide says the verdict is Provisional', async () => {
    store.items = [sprint({ reviewItems: [item({ id: 'rv_s5', group: 'content', kind: 'stage', target: 'stage5', title: 'Stage 5' })] })]
    open('/sprints/s1?phase=decide&part=decision')
    expect(await screen.findByRole('button', { name: 'Review (1)' })).toBeTruthy()
    expect(screen.getAllByText(/Provisional: 1 item needs your review\./).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: 'Review now' })[0].getAttribute('href')).toBe('/sprints/s1?view=review')
  })
})
