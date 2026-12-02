// src/pointzero/views/sprint/downloads.js — saving export files, shared by
// Build's buttons and Copilot's exportPdf action.

import { exportSprintPdf } from '../../core/api.js'
import { maskClient } from '../../core/clientDiscovery.js'

// Masked when Anonymize is on (CD-14), so the client's name never lands in a file name.
export const fileName = (item) => (maskClient(item.conceptTitle || item.title || 'sprint', item)).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'sprint'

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
export async function downloadSprintPdf(item) {
  const name = `${fileName(item)}-sprint.pdf`
  saveBlob(await exportSprintPdf(item.id), name)
  return name
}
