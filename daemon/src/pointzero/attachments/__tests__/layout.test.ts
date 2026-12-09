// A file laid out as written, for the viewer (user, 2026-12-09: "make this wider
// and main the original format"). Fake data only.
import { describe, it, expect } from 'vitest'
import { Document, Packer, Paragraph, HeadingLevel, Table, TableRow, TableCell } from 'docx'
import { layoutOf } from '../extract.js'

describe('layoutOf', () => {
  it('gives a Word file as HTML, with its headings and tables', async () => {
    const cell = (t: string) => new TableCell({ children: [new Paragraph(t)] })
    const buf = await Packer.toBuffer(new Document({ sections: [{ children: [
      new Paragraph({ text: 'Workflow and operational data', heading: HeadingLevel.HEADING_1 }),
      new Table({ rows: [new TableRow({ children: [cell('Step'), cell('Owner')] }), new TableRow({ children: [cell('Export'), cell('Planner')] })] }),
    ] }] }))
    const r = await layoutOf('05_Workflow.docx', buf)
    expect(r.kind).toBe('html')
    const html = (r as { html: string }).html
    expect(html).toContain('<h1>Workflow and operational data</h1>')
    expect(html).toMatch(/<table>[\s\S]*Step[\s\S]*Planner[\s\S]*<\/table>/)
  })

  it('gives text, Markdown and CSV as their own text', async () => {
    expect(await layoutOf('a.csv', Buffer.from('Metric,Value\nOTIF,81%'))).toEqual({ kind: 'text', ext: 'csv', text: 'Metric,Value\nOTIF,81%' })
    expect(await layoutOf('a.md', Buffer.from('# Notes'))).toEqual({ kind: 'text', ext: 'md', text: '# Notes' })
  })

  it('falls back to the passages for PDF, PowerPoint and broken Word files', async () => {
    expect(await layoutOf('a.pdf', Buffer.from('%PDF-1.4'))).toEqual({ kind: 'passages' })
    expect(await layoutOf('a.pptx', Buffer.from('PK'))).toEqual({ kind: 'passages' })
    expect(await layoutOf('fake.docx', Buffer.from('not a zip'))).toEqual({ kind: 'passages' })
  })
})
