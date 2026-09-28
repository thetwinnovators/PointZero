import { saveLocal } from '../../lib/storage/saveLocal.js'
// src/views/workflows/generatedDocsFolder.js
// Ensures the "Generated Docs" virtual folder exists in the flowagent.v1
// localStorage store. Uses a stable well-known ID so deepLinks work predictably.

const STORAGE_KEY = 'flowagent.v1'
const FOLDER_ID   = 'folder_generated_docs'
const FOLDER_NAME = 'Generated Docs'

export function ensureGeneratedDocsFolder() {
  let state = {}
  try { state = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') } catch {}

  const folders = state.folders ?? {}
  if (!folders[FOLDER_ID]) {
    // Create the folder if it doesn't exist
    const next = {
      ...state,
      folders: {
        ...folders,
        [FOLDER_ID]: {
          id:        FOLDER_ID,
          name:      FOLDER_NAME,
          createdAt: new Date().toISOString(),
        },
      },
    }
    // A generated document that did not file is one the workflow will report
    // as produced and My Documents will not have.
    saveLocal(STORAGE_KEY, next, { matters: true, what: 'The generated document' })

    // Dispatch synthetic storage event so the React store picks up the change
    try {
      window.dispatchEvent(new StorageEvent('storage', {
        key:         STORAGE_KEY,
        newValue:    JSON.stringify(next),
        storageArea: localStorage,
      }))
    } catch {}
  }

  return FOLDER_ID
}

export { FOLDER_ID as GENERATED_DOCS_FOLDER_ID }
