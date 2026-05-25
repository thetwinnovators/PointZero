// Document generation adapter — PDF, PPTX, DOCX, HTML→PDF.
// Saves output files to the provided docsDir.
// Each call returns { fileId, path, filename, mimeType }.

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import type { PDFFont, PDFPage } from 'pdf-lib'
import PptxGenJS from 'pptxgenjs'
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx'
import { chromium } from 'playwright'

export interface DocSection {
  heading?: string
  body: string
}

export interface DocSlide {
  title: string
  body?: string
  imageUrl?: string
}

interface DocResult {
  fileId: string
  path: string
  filename: string
  mimeType: string
}

function makeId(): string {
  return randomBytes(8).toString('hex')
}

/**
 * Word-wrap `text` so each line fits within `maxWidth` points at `fontSize`.
 * pdf-lib does not auto-wrap, so we must do it manually.
 */
function wrapText(text: string, maxWidth: number, fontSize: number, font: PDFFont): string[] {
  const lines: string[] = []
  // Split on existing newlines first
  for (const para of text.split('\n')) {
    const words = para.split(' ')
    let current = ''
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (font.widthOfTextAtSize(candidate, fontSize) > maxWidth && current) {
        lines.push(current)
        current = word
      } else {
        current = candidate
      }
    }
    if (current) lines.push(current)
  }
  return lines
}

export function createDocumentAdapter(docsDir: string) {
  /**
   * Returns the current page and a function to draw text that auto-creates
   * new pages when we run out of vertical space.
   */
  function makePageContext(pdfDoc: PDFDocument, pageW: number, pageH: number, _margin: number) {
    let page: PDFPage = pdfDoc.addPage([pageW, pageH])
    let y = pageH - 60

    function ensureSpace(needed: number) {
      if (y - needed < 50) {
        page = pdfDoc.addPage([pageW, pageH])
        y = pageH - 60
      }
    }

    return { getPage: () => page, getY: () => y, setY: (v: number) => { y = v }, ensureSpace }
  }

  return {
    /** Create a styled PDF from structured sections. */
    async createPdf(params: {
      title: string
      sections: DocSection[]
      coverImageUrl?: string
    }): Promise<DocResult> {
      await mkdir(docsDir, { recursive: true })

      const pdfDoc = await PDFDocument.create()
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
      const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold)

      const A4W = 595.28
      const A4H = 841.89
      const margin = 50
      const contentW = A4W - margin * 2

      const ctx = makePageContext(pdfDoc, A4W, A4H, margin)

      // Title
      ctx.ensureSpace(50)
      ctx.getPage().drawText(params.title.slice(0, 120), {
        x: margin, y: ctx.getY(), size: 24, font: boldFont,
        color: rgb(0.08, 0.08, 0.08),
      })
      ctx.setY(ctx.getY() - 50)

      // Sections
      for (const section of params.sections) {
        if (section.heading) {
          ctx.ensureSpace(30)
          ctx.getPage().drawText(section.heading.slice(0, 120), {
            x: margin, y: ctx.getY(), size: 15, font: boldFont,
            color: rgb(0.2, 0.2, 0.2),
          })
          ctx.setY(ctx.getY() - 24)
        }

        const lines = wrapText(section.body, contentW, 12, font)
        for (const line of lines) {
          ctx.ensureSpace(18)
          ctx.getPage().drawText(line, {
            x: margin, y: ctx.getY(), size: 12, font,
            color: rgb(0.15, 0.15, 0.15),
          })
          ctx.setY(ctx.getY() - 16)
        }
        ctx.setY(ctx.getY() - 12) // paragraph gap
      }

      const bytes = await pdfDoc.save()
      const id = makeId()
      const filename = `${id}.pdf`
      const filePath = join(docsDir, filename)
      await writeFile(filePath, bytes)
      return { fileId: id, path: filePath, filename, mimeType: 'application/pdf' }
    },

    /** Create a PPTX presentation from an array of slides. */
    async createPptx(params: { slides: DocSlide[] }): Promise<DocResult> {
      await mkdir(docsDir, { recursive: true })

      const prs = new PptxGenJS()
      prs.layout = 'LAYOUT_WIDE'

      for (const slide of params.slides) {
        const s = prs.addSlide()
        s.addText(slide.title, {
          x: 0.5, y: 0.4, w: '88%', h: 0.9,
          fontSize: 28, bold: true, color: '1a1a2e',
        })
        if (slide.body) {
          s.addText(slide.body, {
            x: 0.5, y: 1.5, w: '88%', h: 3.5,
            fontSize: 18, color: '333333', wrap: true,
          })
        }
        if (slide.imageUrl) {
          try {
            s.addImage({ path: slide.imageUrl, x: 0.5, y: 3.8, w: 5, h: 3 })
          } catch {
            // image load failures are non-fatal
          }
        }
      }

      const id = makeId()
      const filename = `${id}.pptx`
      const filePath = join(docsDir, filename)
      await prs.writeFile({ fileName: filePath })
      return {
        fileId: id,
        path: filePath,
        filename,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      }
    },

    /** Create a DOCX document from structured sections. */
    async createDocx(params: {
      title: string
      sections: DocSection[]
    }): Promise<DocResult> {
      await mkdir(docsDir, { recursive: true })

      const children: Paragraph[] = [
        new Paragraph({ text: params.title, heading: HeadingLevel.HEADING_1 }),
        new Paragraph({ text: '' }),
      ]

      for (const section of params.sections) {
        if (section.heading) {
          children.push(new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_2 }))
        }
        children.push(
          new Paragraph({ children: [new TextRun({ text: section.body, size: 24 })] }),
        )
        children.push(new Paragraph({ text: '' }))
      }

      const doc = new Document({ sections: [{ children }] })
      const buffer = await Packer.toBuffer(doc)
      const id = makeId()
      const filename = `${id}.docx`
      const filePath = join(docsDir, filename)
      await writeFile(filePath, buffer)
      return {
        fileId: id,
        path: filePath,
        filename,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }
    },

    /** Render arbitrary HTML+CSS to a PDF using Playwright/Chromium. */
    async htmlToPdf(params: { html: string; css?: string }): Promise<DocResult> {
      await mkdir(docsDir, { recursive: true })

      const fullHtml = params.css
        ? `<!DOCTYPE html><html><head><style>${params.css}</style></head><body>${params.html}</body></html>`
        : `<!DOCTYPE html><html><body>${params.html}</body></html>`

      const browser = await chromium.launch({ headless: true })
      try {
        const page = await browser.newPage()
        await page.setContent(fullHtml, { waitUntil: 'networkidle' })
        const id = makeId()
        const filename = `${id}.pdf`
        const filePath = join(docsDir, filename)
        await page.pdf({ path: filePath, format: 'A4', printBackground: true })
        return { fileId: id, path: filePath, filename, mimeType: 'application/pdf' }
      } finally {
        await browser.close()
      }
    },
  }
}
