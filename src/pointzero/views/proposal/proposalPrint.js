// src/pointzero/views/proposal/proposalPrint.js — the approved proposal as
// one HTML document for the server to print (user, 2026-12-07). It is made
// from the same slide components as the preview, so the PDF is what you
// approved. The server embeds the fonts, prints one slide per 16:9 page with
// no script and no network, and adds bookmarks from each slide's title.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Slide } from './Slides.jsx'
import { proposalCss, readTokens } from './proposalStyle.js'
import { visibleSlides } from '../../core/proposal.js'
import { exportHtmlPdf } from '../../core/api.js'
import { saveBlob } from '../sprint/downloads.js'
import { pdfName } from '../../core/proposal.js'
import { buildProposalPptx, pptxName } from '../../core/proposalPptx.js'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The deck as a print document. */
export function proposalHtml(p, tokens = readTokens()) {
  const ids = visibleSlides(p)
  const slides = renderToStaticMarkup(createElement('div', { className: 'pzp' }, ids.map((id, i) => createElement(Slide, { key: id, p, id, n: i + 1, of: ids.length }))))
  const title = `Proposal for ${p.client?.name ?? 'the client'}, ${p.id}, version ${p.version}`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>`
    + `<meta name="author" content="${esc(p.company?.name)}"><style>${proposalCss({ tokens, accent: p.company?.accent, print: true })}</style></head>`
    + `<body>${slides}</body></html>`
}

/** Save the approved proposal as <Client>-Proposal-<ID>-v<n>.pptx (user, 2026-12-10). Made on this computer; nothing is sent. */
export async function downloadProposalPptx(p) {
  const name = pptxName(p)
  const blob = await buildProposalPptx(p)
  saveBlob(blob, name)
  return { name, bytes: blob.size }
}

/** Print the approved proposal and save it as <Client>-Proposal-<ID>-v<n>.pdf. Nothing is sent anywhere else. */
export async function downloadProposalPdf(p) {
  const name = pdfName(p)
  // The bookmarks are each slide's title on one line: Chromium's own run the
  // words of a wrapped title together ("no-showrates"), so the server swaps
  // these in (user, 2026-12-07).
  const outline = visibleSlides(p).map((id) => p.slides[id].title)
  const blob = await exportHtmlPdf(proposalHtml(p), `Proposal for ${p.client?.name ?? 'the client'} (${p.id} v${p.version})`, { slides: true, author: p.company?.name ?? '', outline })
  saveBlob(blob, name)
  return { name, bytes: blob.size }
}
