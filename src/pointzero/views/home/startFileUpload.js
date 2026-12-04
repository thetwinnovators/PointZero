// src/pointzero/views/home/startFileUpload.js — attaching the files chosen on the
// start screen to the new project (StartFiles.jsx shows them).

import { uploadAttachment } from '../../core/api.js'
import { toBase64 } from '../../ui/fileData.js'

/** The most files the start screen takes at once; more go through the Files panel. */
export const MAX_START_FILES = 5

/** Attach the chosen files to a new project, readable by Agent .0. Resolves to the ones that failed, with why. */
export async function uploadStartFiles(sprintId, files) {
  const failed = []
  for (const f of files) {
    try { await uploadAttachment(sprintId, { name: f.name, data: await toBase64(f), permission: 'read' }) }
    catch (e) { failed.push(`${f.name}: ${e?.message ?? e}`) }
  }
  return failed
}
