// src/pointzero/views/client/meetingSheet.js — "Take to the meeting": the
// questions on screen (they follow the filters) as a printable page. The
// server prints it as a PDF; the browser's own print dialog is the fallback.
// Masked when Anonymize is on, like every export.

import { exportHtmlPdf } from '../../core/api.js'
import { maskClient, projectTitle, aliasOf } from '../../core/clientDiscovery.js'
import { meetingSheet } from '../../core/questions.js'
import { saveBlob, fileName } from '../sprint/downloads.js'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

// Print colours by name only: black ink, grey rules.
const STYLE = `
@page { size: A4; margin: 18mm 16mm; }
body { font-family: "Public Sans", sans-serif; color: black; font-size: 11pt; line-height: 1.45; margin: 0; }
h1 { font-size: 18pt; margin: 0 0 2pt; }
h2 { font-size: 13pt; margin: 18pt 0 6pt; padding-bottom: 3pt; border-bottom: 1px solid silver; }
.meta, .why { color: dimgray; font-size: 10pt; margin: 0; }
ol { margin: 4pt 0 0 18pt; padding: 0; }
.item { break-inside: avoid; margin: 0 0 12pt; }
.item b { display: block; font-size: 11.5pt; }
.answer { margin: 4pt 0 0; font-size: 10pt; }
.lines { margin-top: 6pt; }
.lines div { border-bottom: 1px solid silver; height: 18pt; }
`

/** The sheet as a standalone HTML page. `list` is the questions as filtered on screen. */
export function meetingHtml(item, list, { at = new Date().toISOString() } = {}) {
  const who = aliasOf(item) ?? (String(item?.clientProfile?.clientName ?? '').trim() || projectTitle(item) || 'the client')
  const sheet = meetingSheet(item, list, { title: who, at })
  const m = (t) => esc(maskClient(t, item))
  const body = [
    `<h1>${m(sheet.title)}</h1>`,
    `<p class="meta">${esc(fmt(sheet.date))}. ${sheet.count} open ${sheet.count === 1 ? 'question' : 'questions'}, grouped by audience. Made in PointZero; every question is about something still to check.</p>`,
    sheet.first.length ? `<h2>Most worth asking first</h2><ol>${sheet.first.map((t) => `<li>${m(t)}</li>`).join('')}</ol>` : '',
    ...sheet.groups.map((g) => `<h2>${esc(g.title)}</h2>${g.items.map((q) => `<div class="item"><b>${m(q.text)}</b><p class="why">Why: ${m(q.why || 'Not given.')} Supports: ${m(q.supports || 'nothing linked')}.${q.askWho ? ` Ask: ${m(q.askWho)}.` : ''}</p>${q.answer ? `<p class="answer">Answer: ${m(q.answer)}</p>` : '<div class="lines" aria-label="Space for notes"><div></div><div></div><div></div></div>'}</div>`).join('')}`),
  ].join('')
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${m(sheet.title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`
}

/** Save the sheet as a PDF through the server. Throws with the server's reason. */
export async function downloadMeetingPdf(item, list) {
  const html = meetingHtml(item, list)
  const name = `${fileName(item)}-questions-to-ask.pdf`
  saveBlob(await exportHtmlPdf(html, 'Questions to ask'), name)
  return name
}

/** Print the sheet through the browser's own dialog. */
export function printMeetingSheet(item, list) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.srcdoc = meetingHtml(item, list)
  frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 60_000) }
  document.body.appendChild(frame)
}
