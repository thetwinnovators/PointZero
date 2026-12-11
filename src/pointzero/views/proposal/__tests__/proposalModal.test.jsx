// The client proposal window and its PDF (user, 2026-12-07): text edits in
// place, Escape cancels an edit without closing the window, Approve stays off
// until nothing blocks it, and the print document carries your branding on
// every page with no placeholders. Fixture data is made up.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('../../../core/api.js', () => ({
  getProposalSettings: vi.fn(async () => ({ company: COMPANY, rates: { currency: 'GBP', dayRate: 900 } })),
  saveProposalSettings: vi.fn(async (x) => x),
  exportHtmlPdf: vi.fn(async () => new Blob(['%PDF'])),
}))
vi.mock('../../../lib/llm/ollama.js', () => ({ streamChat: async function* () {} }))

import ProposalModal from '../ProposalModal.jsx'
import { proposalHtml } from '../proposalPrint.js'
import { draftProposal, reviewItems, confirmItem, approvalGate, visibleSlides, update } from '../../../core/proposal.js'

const LOGO = 'data:image/png;base64,iVBORw0KGgo='
const COMPANY = { name: 'Fieldwork Studio', website: 'fieldwork.example', positioning: 'Research-led service design.', contact: 'Sam Lee, Director', accent: '#0a7b83', logo: LOGO }
const ITEM = {
  id: 'cd_view_fixture',
  title: 'Repeat prescriptions',
  projectMode: 'client_discovery',
  clientProfile: {
    clientName: 'Northwind Pharmacies',
    problemYours: 'Patients phone several times to ask whether a repeat prescription is ready.',
    problemClient: 'Our phones never stop ringing about prescriptions.',
    success: 'Half as many status calls within six months.',
  },
  knownUnknown: { problemClient: { state: 'known-client' } },
  stage1: { what: 'Patients cannot tell when a prescription is ready.' },
  stage3: [{ title: 'Ready text', pitch: 'A text tells the patient when it is ready.' }],
}
const NOW = new Date('2026-12-07T10:00:00Z')

const draft = () => draftProposal(ITEM, { settings: { company: COMPANY, rates: { currency: 'GBP', dayRate: 900 } }, now: NOW, who: 'Kel A.' })
/** A draft with the client contact given and every figure confirmed. */
function ready() {
  let p = update(draft(), 'client', { ...draft().client, contact: 'Alex Moss, Operations Director' })
  for (const c of reviewItems(p).confirm) p = confirmItem(p, c.id, true)
  return p
}

function open(p, extra = {}) {
  const onSave = vi.fn()
  const onClose = vi.fn()
  render(<ProposalModal open item={ITEM} proposal={p} onSave={onSave} onClose={onClose} {...extra} />)
  return { onSave, onClose }
}

beforeEach(() => { localStorage.clear() })

describe('ProposalModal', () => {
  it('edits a slide title in place and saves it', async () => {
    const { onSave } = open(draft())
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: /^Edit Cover title/ }))
    const box = screen.getByRole('textbox', { name: 'Edit Cover title' })
    fireEvent.change(box, { target: { value: 'A calmer counter for Northwind' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    const last = onSave.mock.calls.at(-1)[0]
    expect(last.slides.cover.title).toBe('A calmer counter for Northwind')
  })

  it('cancels an edit with Escape without closing the window', async () => {
    const { onSave, onClose } = open(draft())
    await act(async () => {})
    const before = onSave.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /^Edit Cover title/ }))
    const box = screen.getByRole('textbox', { name: 'Edit Cover title' })
    fireEvent.change(box, { target: { value: 'Not kept' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(onSave.mock.calls.length).toBe(before)
    expect(screen.queryByRole('textbox', { name: 'Edit Cover title' })).toBeNull()
  })

  it('sets an option price by typing on the Investment slide', async () => {
    const p = { ...draft(), dayRate: null }
    const { onSave } = open(p)
    await act(async () => {})
    fireEvent.click(document.querySelector('[data-pz-entity-id="investment"]'))
    const first = p.options[0]
    fireEvent.click(screen.getByRole('button', { name: `Edit ${first.name} price: Price to be set` }))
    const box = screen.getByRole('textbox', { name: `Edit ${first.name} price` })
    fireEvent.change(box, { target: { value: '$12,500' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    const last = onSave.mock.calls.at(-1)[0]
    expect(last.options[0].price).toBe(12500)
    expect(screen.getByRole('button', { name: /^Edit .* price: \$12,500/ })).toBeTruthy()
  })

  it('keeps Approve off while something blocks it, and on once nothing does', async () => {
    open(draft())
    await act(async () => {})
    expect(screen.getByRole('button', { name: /Approve and export PDF/ })).toBeDisabled()
    expect(screen.getByText(/^Clear .* first\.$/)).toBeTruthy()
  })

  it('opens Approve when the review is clear', async () => {
    const p = ready()
    expect(approvalGate(p).ok).toBe(true)
    open(p)
    await act(async () => {})
    expect(screen.getByRole('button', { name: /Approve and export PDF/ })).toBeEnabled()
  })
})

describe('proposalHtml', () => {
  it('prints one branded page per visible slide with no placeholders', () => {
    const p = ready()
    const html = proposalHtml(p, {})
    const n = visibleSlides(p).length
    expect(html.match(/<section class="slide/g)).toHaveLength(n)
    // Logo on the cover and in every footer; the company name in every footer.
    expect(html.split(LOGO).length - 1).toBe(n)
    expect(html.match(/<div class="foot">/g)).toHaveLength(n - 1)
    expect(html).toContain('#0a7b83')
    expect(html).toContain('<meta name="author" content="Fieldwork Studio">')
    expect(html).not.toMatch(/TBD|\[Client\]|Price to be set|undefined|NaN/)
    expect(html).toContain('@page')
  })
})
