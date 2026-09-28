// src/store/directDocumentStorage.js
// Write a document directly to the flowagent.v1 localStorage store without
// going through the React hook. Used by the workflow executor (which runs
// outside of React) so generated documents appear in My Documents.
//
// Mirrors the same shape that addDocument() in useStore.js produces.

import { signal } from '../lib/telemetry/signals.js'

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
    // QuotaExceededError — slim write without content bodies.
    //
    // This one is a real fallback and it works: the documents survive, their
    // text does not. Said out loud rather than done quietly, because "your
    // document saved" and "your document saved without its contents" are
    // different outcomes and only one of them is what the user thinks happened.
    try {
      const slim = { ...next, documentContents: {} }
      serialised = JSON.stringify(slim)
      localStorage.setItem(STORAGE_KEY, serialised)
      signal({
        level: 'degraded',
        source: 'store:documents',
        title: 'Saved without document contents — the store is full',
        detail: 'The browser refused the full write, so the documents were kept and their text '
          + 'bodies dropped. Export or remove some documents to make room.',
      })
    } catch {
      // ── Both writes refused. Nothing was saved. ──
      //
      // This was `catch {}`, which is the single worst instance of the pattern
      // in this repository: the caller carries on, the UI shows the document,
      // and the next reload has none of it. A save that silently did not happen
      // is data loss wearing the appearance of success.
      serialised = null
      signal({
        level: 'error',
        source: 'store:documents',
        title: 'Nothing was saved — the browser refused the write',
        detail: 'Both the full and the reduced write failed, so this change exists only on '
          + 'screen and will be gone on reload. Storage is full, or site data is blocked.',
      })
    }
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
