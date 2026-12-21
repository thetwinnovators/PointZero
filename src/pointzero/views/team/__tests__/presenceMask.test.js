// What the simulated Claude records in an anonymized client project passes
// through the masker, and it never takes text from a file panel (Task 6).
import { it, expect } from 'vitest'
import { claudeRecordFilter } from '../PresenceLayer.jsx'

const item = { id: 'p1', projectMode: 'client_discovery', clientProfile: { clientName: 'Harlan & Cole' }, anonymize: { enabled: true, alias: 'HamCom' } }

it('masks what Claude records and keeps it out of file panels', () => {
  const f = claudeRecordFilter(item, { protect: true, files: [{ id: 'f1', name: 'brief.pdf' }], members: [] })
  expect(f.text('“Harlan & Cole runs brief.pdf”')).toBe('“HamCom runs File 1”')
  document.body.innerHTML = '<div data-pz-files><p id="in">x</p></div><p id="out">y</p>'
  expect(f.allows(document.getElementById('in'))).toBe(false)
  expect(f.allows(document.getElementById('out'))).toBe(true)
})

it('skips a card that holds a file panel', () => {
  const f = claudeRecordFilter(item, { protect: true, files: [{ id: 'f1', name: 'brief.pdf' }], members: [] })
  document.body.innerHTML = '<section id="outer"><h2>Define</h2><div data-pz-files><p>brief.pdf</p></div></section>'
  expect(f.allows(document.getElementById('outer'))).toBe(false)
})

it('changes nothing when open', () => {
  const f = claudeRecordFilter({ ...item, projectMode: 'idea' }, { protect: true, files: [], members: [] })
  expect(f.text('Harlan & Cole')).toBe('Harlan & Cole')
})

it('changes nothing when the protection is off', () => {
  const f = claudeRecordFilter(item, { protect: false, files: [{ id: 'f1', name: 'brief.pdf' }], members: [] })
  expect(f.text('Harlan & Cole runs brief.pdf')).toBe('Harlan & Cole runs brief.pdf')
  document.body.innerHTML = '<div data-pz-files><p id="in">x</p></div>'
  expect(f.allows(document.getElementById('in'))).toBe(true)
})

it('masks teammates named in page text', () => {
  const f = claudeRecordFilter(item, { protect: true, files: [], members: [{ id: 'm1', name: 'Dana Whitfield' }] })
  expect(f.text('Dana Whitfield owns the pricing card')).not.toContain('Dana')
})

it('returns nothing raw when blocked', () => {
  const blocked = { ...item, anonymize: { enabled: false, alias: 'HamCom' } }
  const f = claudeRecordFilter(blocked, { protect: true, files: [], members: [] })
  expect(f.text('Harlan & Cole')).toBe('')
  document.body.innerHTML = '<p id="out">y</p>'
  expect(f.allows(document.getElementById('out'))).toBe(false)
})

it("skips .0's notes on a file on the Review page, and still reads other review items", async () => {
  const { createElement: h } = await import('react')
  const { render, screen, cleanup } = await import('@testing-library/react')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: ReviewView } = await import('../../review/ReviewView.jsx')
  const { newReviewItem } = await import('../../../core/review.js')
  document.body.innerHTML = ''
  const notes = newReviewItem({ id: 'rv_file_f1', group: 'content', kind: 'attachment-summary', target: 'file:f1', title: '.0\'s notes on “Plant review.docx”',
    text: '- The plant lead said "we lose forty orders a week to late picks"', sources: [{ name: 'Plant review.docx', passages: 3 }], entity: 'f1', risk: 'low' })
  const other = newReviewItem({ id: 'rv_h1', group: 'content', kind: 'note', target: null, title: 'A drafted note to check', text: 'Orders ship late on Mondays across every store' })
  const project = { ...item, reviewItems: [notes, other] }
  const s = { item: project, latest: { current: project }, save: async () => {} }
  const f = claudeRecordFilter(project, { protect: true, files: [], members: [] })
  const show = (id) => render(h(MemoryRouter, { initialEntries: [`/?item=${id}`] }, h(ReviewView, { s })))

  show('rv_file_f1')
  for (const t of [/forty orders/, /^\.0's notes on/]) {
    const els = screen.getAllByText(t)
    expect(els.length).toBeGreaterThan(0)
    for (const el of els) expect(f.allows(el)).toBe(false)
  }
  cleanup()
  show('rv_h1')
  expect(f.allows(screen.getByText('Orders ship late on Mondays across every store'))).toBe(true)
  expect(f.allows(screen.getByRole('heading', { name: 'A drafted note to check' }))).toBe(true)
  cleanup()
})
