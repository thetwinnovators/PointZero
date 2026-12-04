// One output as its own file (user, 2026-12-04): Markdown cut from the report,
// the journey map as a table, HTML from that Markdown, masked when Anonymize is on.
import { describe, it, expect } from 'vitest'
import { addEntry, entries } from '../discovery.js'
import { artifactMarkdown, artifactHtml, artifactFileName, canExport, exportableOutputs, markdownToHtml, sectionsNamed } from '../artifactExport.js'

const base = (extra = {}) => ({
  id: 'c1', projectMode: 'client_discovery', title: 'Northwind: refills',
  clientProfile: { clientName: 'Northwind', problemYours: 'Northwind patients phone about repeat prescriptions.' },
  knownUnknown: {}, anonymize: { enabled: false, alias: '' }, hypotheses: [], ...extra,
})
const add = (item, section, fields) => addEntry(item, section, fields).item

function withJourney(item) {
  let it = add(item, 'personas', { text: 'Pat, a patient' })
  const persona = entries(it, 'personas').at(-1)
  it = add(it, 'journeys', { kind: 'stage', personaId: persona.id, text: 'Asks for a refill' })
  const stage = entries(it, 'journeys').at(-1)
  it = add(it, 'journeys', { kind: 'cell', stageId: stage.id, lane: 'pain', text: 'Waits | on hold' })
  return it
}

describe('downloading one output', () => {
  it('cuts only that output from the report', () => {
    const it = add(base(), 'stakeholders', { text: 'Store managers' })
    const md = artifactMarkdown(it, 'stakeholders', { at: '2026-12-04T10:00:00Z' })
    expect(md).toMatch(/^# Stakeholder map/)
    expect(md).toContain('Store managers')
    expect(md).toContain('none is a finding')
    expect(md).not.toContain('## Business model')
    expect(md).not.toContain('## Hypothesis register')
  })

  it('has nothing to download for an output that is still empty', () => {
    expect(canExport(base(), 'businessModel')).toBe(false)
    expect(artifactMarkdown(base(), 'businessModel')).toBe('')
    expect(exportableOutputs(add(base(), 'canvas', { block: 'value', text: 'Speed.' }))).toContain('businessModel')
  })

  it('writes the journey map as a table, each cell with its label', () => {
    const md = artifactMarkdown(withJourney(base()), 'journey')
    expect(md).toContain('## Pat, a patient')
    expect(md).toContain('| Lane | Asks for a refill |')
    expect(md).toContain('| **Pain points** | Waits / on hold [Hypothesis] |')
    const html = artifactHtml(withJourney(base()), 'journey')
    expect(html).toMatch(/^<!DOCTYPE html>/)
    expect(html).toContain('<th scope="row"><strong>Pain points</strong></th>')
  })

  it('leaves drafts out of the journey map', () => {
    let it = withJourney(base())
    const cell = entries(it, 'journeys').at(-1)
    it = { ...it, journeys: entries(it, 'journeys').map((e) => (e.id === cell.id ? { ...e, review: 'pending' } : e)) }
    expect(artifactMarkdown(it, 'journey')).not.toContain('Waits')
  })

  it('masks the client when Anonymize is on, in the file and its name', () => {
    const it = add(base({ anonymize: { enabled: true, alias: 'Client A' } }), 'stakeholders', { text: 'Northwind store managers' })
    expect(artifactMarkdown(it, 'stakeholders')).not.toContain('Northwind')
    expect(artifactFileName(it, 'stakeholders')).not.toMatch(/northwind/)
  })

  it('escapes what it is given and keeps only web links', () => {
    const html = markdownToHtml('A <script>x</script> [site](https://example.com) [bad](javascript:alert(1))')
    expect(html).not.toContain('<script>')
    expect(html).toContain('<a href="https://example.com">site</a>')
    expect(html).not.toContain('href="javascript')
  })

  it('matches a heading with an origin mark after it', () => {
    expect(sectionsNamed('# T\n## Pain Points (AI)\n- one\n## Feasibility\n- two', ['Pain Points'])).toBe('## Pain Points (AI)\n- one')
  })
})
