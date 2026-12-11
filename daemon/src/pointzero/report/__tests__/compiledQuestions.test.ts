// Compiled questions (user, 2026-12-08): every accepted question in the
// client report, grouped by who to ask. Made-up data only.

import { describe, it, expect } from 'vitest'
import { compiledQuestions, renderClientHtml } from '../clientPdf.js'
import { renderClientMarkdown } from '../clientMarkdown.js'

const item = () => ({
  id: 'pz_test', projectMode: 'client_discovery', title: 'Brightwater Bikes: slow repairs',
  anonymize: { enabled: true, alias: 'the bike shop' }, clientProfile: { clientName: 'Brightwater Bikes' },
  questionsToAsk: [
    { id: 'q1', text: 'How long does a Brightwater Bikes repair take?', audience: 'business', askWho: 'The owner', status: 'open', method: 'meeting', why: 'No repair times are recorded.' },
    { id: 'q2', text: 'Which parts run out most often?', audience: 'workflow', askWho: 'The workshop lead', status: 'answered', method: 'data', answer: 'Brake pads, every month.', answeredBy: 'The workshop lead' },
    { id: 'q3', text: 'What do customers ask when they call?', audience: 'workflow', askWho: 'the workshop lead', status: 'open', method: 'interview' },
    { id: 'q6', text: 'Which repairs come back within a month?', audience: 'workflow', askWho: 'The workshop lead', status: 'asked', method: 'data' },
    { id: 'q4', text: 'Who updates the booking system?', audience: 'technical', status: 'open', method: 'documents' },
    { id: 'q5', text: 'An unreviewed Agent .0 draft question?', audience: 'users', askWho: 'A recent customer', status: 'open', review: 'pending' },
  ],
})

describe('Compiled questions in the client report', () => {
  it('groups by who to ask, names first by open count, then unnamed by audience', () => {
    const c = compiledQuestions(item() as never)
    expect(c.groups.map((g) => g.who)).toEqual(['The workshop lead', 'The owner', 'No one named yet: Technical'])
    expect(c.groups[2]!.suggested).toBe('The systems owner')
    expect(c).toMatchObject({ total: 5, open: 4, answered: 1, drafts: 1 })
    // Open, then asked, then answered; "the workshop lead" and "The workshop lead" are one person.
    expect(c.groups[0]!.questions.map((q) => q['id'])).toEqual(['q3', 'q6', 'q2'])
  })

  it('prints the page in the HTML, masked, without drafts, and leaves it out when unticked', () => {
    const html = renderClientHtml(item() as never, '2026-12-08', { attachments: [] })
    expect(html).toContain('Compiled questions')
    expect(html).toContain('<h2>The workshop lead</h2>')
    expect(html).toContain('No one named yet: Technical')
    expect(html).toContain('Suggested: The systems owner.')
    expect(html).toContain('1 Agent .0 draft is left out')
    expect(html).not.toContain('An unreviewed Agent .0 draft question')
    expect(html).not.toMatch(/Brightwater/)
    const skipped = renderClientHtml(item() as never, '2026-12-08', { attachments: [], skip: new Set(['questions']) })
    expect(skipped).not.toContain('<h2>The workshop lead</h2>')
  })

  it('adds the same section to the Markdown download', () => {
    const md = renderClientMarkdown(item(), '2026-12-08')
    expect(md).toContain('## Compiled questions')
    expect(md).toContain('5 questions, 4 open, 1 answered. 1 Agent .0 draft is left out until you accept it.')
    expect(md).toContain('### The workshop lead')
    expect(md).toContain('  - Answer: Brake pads, every month. (The workshop lead)')
    expect(md).toContain('- Who updates the booking system? (Technical, Open, Documents)')
    expect(md).not.toContain('An unreviewed Agent .0 draft question')
    expect(md).not.toMatch(/Brightwater/)
  })
})
