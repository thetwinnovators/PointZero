// UX review G3/G4: the Report button says what the report holds, and the
// Markdown copy works without the server, masked for a client project.

import { describe, it, expect } from 'vitest'
import { reportSections, reportCompleteness, clientReportMarkdown, reportMarkdown } from '../reportOutline.js'

describe('the report outline', () => {
  it('counts the sections an idea project has reached', () => {
    const item = { title: 'T', problemStatement: 'p', verdict: 'BUILD', stage1: { who: 'x' }, stage3: [{ title: 'c' }] }
    const s = reportSections(item)
    expect(s.find((x) => x.key === 'recommendation').done).toBe(true)
    expect(s.find((x) => x.key === 'decision').done).toBe(false)
    expect(reportCompleteness(item)).toMatchObject({ done: 3, total: 13, text: 'Report includes 3 of 13 sections' })
  })

  it('has the client sections for a client project', () => {
    const item = { projectMode: 'client_discovery', problemStatement: 'p', hypotheses: [{ statement: 'h' }] }
    expect(reportSections(item).map((x) => x.title)).toContain('Hypothesis register and readiness')
    expect(reportCompleteness(item).text).toBe('Report includes 2 of 8 sections')
  })

  it('makes a client Markdown report with every list, masked when Anonymize is on', () => {
    const item = {
      projectMode: 'client_discovery', title: 'Northwind: slow refills', problemStatement: 'Northwind patients call a lot.',
      anonymize: { enabled: true, alias: 'the pharmacy' }, clientProfile: { clientName: 'Northwind', industry: 'Pharmacy' },
      businessModel: [{ id: 'b1', block: 'revenue', text: 'Fees from Northwind prescriptions' }],
      personas: [{ id: 'p1', text: 'Shift worker', review: 'pending' }],
      hypotheses: [{ id: 'h1', statement: 'They want a status page', type: 'user', status: 'sourced', risk: 'high' }],
    }
    const md = clientReportMarkdown(item, { at: '2026-11-01' })
    expect(md).not.toMatch(/Northwind/)
    for (const t of ['Fees from the pharmacy prescriptions', 'Shift worker', 'Pending review', 'They want a status page', 'Sourced']) expect(md).toContain(t)
    expect(reportMarkdown(item)).toContain('## Hypothesis register')
  })
})
