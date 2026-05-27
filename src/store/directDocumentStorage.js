// src/store/directDocumentStorage.js
// Write a document directly to the flowagent.v1 localStorage store without
// going through the React hook. Used by the workflow executor (which runs
// outside of React) so generated documents appear in My Documents.
//
// Mirrors the same shape that addDocument() in useStore.js produces.

const STORAGE_KEY = 'flowagent.v1'

export function addDocumentDirect(data) {
  let state = {}
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) state = JSON.parse(raw)
  } catch {}

  const id         = `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  const now        = new Date().toISOString()
  const plainText  = String(data.plainText || '').trim()
  const wordCount  = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0
  const firstLine  = plainText.split('\n').find((l) => l.trim()) || 'Untitled'

  const meta = {
    id,
    title:             String(data.title || '').trim() || firstLine.replace(/^#+\s*/, '').slice(0, 80),
    sourceType:        data.sourceType || 'workflow',
    fileName:          data.fileName   || null,
    mimeType:          'text/markdown',
    url:               null,
    createdAt:         now,
    updatedAt:         now,
    topics:            [],
    tags:              Array.isArray(data.tags) ? data.tags : [],
    summary:           data.summary    || null,
    excerpt:           plainText.slice(0, 240) || null,
    wordCount,
    folderId:          data.folderId  || null,
    processingStatus:  'processed',
    processingError:   null,
    lastProcessedAt:   now,
    processingVersion: 1,
  }

  const content = {
    id,
    plainText,
    raw:                data.raw                || null,
    normalizedMarkdown: data.normalizedMarkdown || plainText || null,
  }

  const next = {
    ...state,
    documents:        { ...(state.documents        || {}), [id]: meta    },
    documentContents: { ...(state.documentContents || {}), [id]: content },
  }

  let serialised = null
  try {
    serialised = JSON.stringify(next)
    localStorage.setItem(STORAGE_KEY, serialised)
  } catch {
    // QuotaExceededError — slim write without content bodies
    try {
      const slim = { ...next, documentContents: {} }
      serialised = JSON.stringify(slim)
      localStorage.setItem(STORAGE_KEY, serialised)
    } catch {}
  }

  // The native 'storage' event only fires in OTHER tabs. Dispatch a synthetic
  // one so useStore's listener reacts immediately in the same tab — otherwise
  // the new document won't appear in My Documents until the next focus/poll.
  if (serialised) {
    try {
      window.dispatchEvent(new StorageEvent('storage', {
        key:      STORAGE_KEY,
        newValue: serialised,
        storageArea: localStorage,
      }))
    } catch { /* synthetic dispatch unsupported — store will catch up on next poll */ }
  }

  return meta
}
