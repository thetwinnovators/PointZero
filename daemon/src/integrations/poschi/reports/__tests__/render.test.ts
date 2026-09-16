// Scratch renderer: writes the sample report so the layout can be looked at.
// Not an assertion test — reportHtml.test.ts holds those.
import { describe, it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { buildReportHtml } from '../reportHtml.js'
import { htmlToPdf, closeHtmlPdfBrowser } from '../htmlPdf.js'
import { REPORT_WITH_EVERYTHING } from './fixtures.js'

const R: any = REPORT_WITH_EVERYTHING()

describe('sample render', () => {
  it('writes the html and the pdf', async () => {
    const { html } = buildReportHtml(R)
    writeFileSync(`${process.env.TEMP}/poschi-report.html`, html)
    writeFileSync(`${process.env.TEMP}/poschi-report.pdf`,
      await htmlToPdf(html, { stamp: new Date(R.updatedAt), title: R.title }))
    await closeHtmlPdfBrowser()
    console.log('RENDERED')
  }, 120_000)
})
