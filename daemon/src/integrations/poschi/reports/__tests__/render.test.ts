// Scratch renderer: writes the sample report so the layout can be looked at.
// Not an assertion test — reportHtml.test.ts holds those.
import { describe, it } from 'vitest'
import { writeFileSync } from 'node:fs'
// `tmpdir()`, not `process.env.TEMP`: TEMP is a Windows variable, and
// everywhere else it is undefined, so the path became the literal string
// "undefined/poschi-report.html" and the write failed.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildReportHtml } from '../reportHtml.js'
import { htmlToPdf, closeHtmlPdfBrowser } from '../htmlPdf.js'
import { REPORT_WITH_EVERYTHING } from './fixtures.js'

const R: any = REPORT_WITH_EVERYTHING()

describe('sample render', () => {
  it('writes the html and the pdf', async () => {
    const { html } = buildReportHtml(R)
    writeFileSync(join(tmpdir(), 'poschi-report.html'), html)
    writeFileSync(join(tmpdir(), 'poschi-report.pdf'),
      await htmlToPdf(html, { stamp: new Date(R.updatedAt), title: R.title }))
    await closeHtmlPdfBrowser()
    console.log('RENDERED')
  }, 120_000)
})
