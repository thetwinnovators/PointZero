// src/pointzero/views/sprint/downloads.js — saving export files, shared by
// the header's Report button, Build's buttons and Copilot's exportPdf action.

import { exportSprintPdf } from '../../core/api.js'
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

/** The report as Markdown, made in the browser: works when the server is down. */
export function downloadReportMarkdown(item) {
  const name = `${fileName(item)}-${suffix(item)}.md`
  saveBlob(new Blob([reportMarkdown(item)], { type: 'text/markdown' }), name)
  return name
}
