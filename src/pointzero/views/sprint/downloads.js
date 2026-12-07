// src/pointzero/views/sprint/downloads.js — saving export files, shared by
// the header's Report button, Build's buttons and Copilot's exportPdf action.

import { exportSprintPdf, exportHtmlPdf } from '../../core/api.js'
import { artifactMarkdown, artifactHtml, artifactFileName, artifactTitle } from '../../core/artifactExport.js'
import { maskClient, isClientProject } from '../../core/clientDiscovery.js'
import { reportMarkdown } from '../../core/reportOutline.js'
import { projectName } from '../../core/projectName.js'

// Masked when Anonymize is on (CD-14), so the client's name never lands in a file name.
export const fileName = (item) => (maskClient(projectName(item, 'sprint'), item)).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'sprint'

/** "-sprint" for an idea project's files, "-discovery" for a client project's. */
const suffix = (item) => (isClientProject(item) ? 'discovery' : 'sprint')

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Ask the server for the PDF and save it. Throws with the server's reason. */
export async function downloadSprintPdf(item, { skip = [] } = {}) {
  const name = `${fileName(item)}-${suffix(item)}.pdf`
  saveBlob(await exportSprintPdf(item.id, { skip }), name)
  return name
}

/**
 * A client report as HTML or Markdown, made by the server in the same order as
 * the PDF: findings, evidence, what to do, then the records (user, 2026-12-07).
 * Markdown falls back to the browser's own when the server cannot make it.
 */
export async function downloadClientReport(item, format, { skip = [] } = {}) {
  const name = `${fileName(item)}-${suffix(item)}.${format}`
  try {
    saveBlob(await exportSprintPdf(item.id, { skip, format }), name)
    return name
  } catch (e) {
    if (format === 'md') return downloadReportMarkdown(item)
    throw e
  }
}

/** The report as Markdown, made in the browser: works when the server is down. */
export function downloadReportMarkdown(item) {
  const name = `${fileName(item)}-${suffix(item)}.md`
  saveBlob(new Blob([reportMarkdown(item)], { type: 'text/markdown' }), name)
  return name
}

/**
 * Print HTML through the browser's own dialog, where Save as PDF is one of
 * the printers: the PDF when the server cannot make one.
 */
function printHtml(html) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.srcdoc = html
  frame.onload = () => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 60_000)
  }
  document.body.appendChild(frame)
}

/**
 * One output as a file (user, 2026-12-04). `format` is 'pdf', 'html' or 'md'.
 * Resolves to { name } for a saved file, or { printed: true } when the PDF went
 * to the print dialog because this server cannot print one.
 */
export async function downloadArtifact(item, key, format) {
  const base = artifactFileName(item, key)
  if (format === 'md') {
    saveBlob(new Blob([artifactMarkdown(item, key)], { type: 'text/markdown' }), `${base}.md`)
    return { name: `${base}.md` }
  }
  const html = artifactHtml(item, key)
  if (format === 'html') {
    saveBlob(new Blob([html], { type: 'text/html' }), `${base}.html`)
    return { name: `${base}.html` }
  }
  try {
    saveBlob(await exportHtmlPdf(html, artifactTitle(item, key)), `${base}.pdf`)
    return { name: `${base}.pdf` }
  } catch (e) {
    // A server started before this export existed has no route for it (404).
    if (e?.status !== 404) throw e
    printHtml(html)
    return { printed: true }
  }
}
