// src/pointzero/views/copilot/useImageUrl.js — an object URL for a generated
// image. The server wants the token on every request, which an <img src>
// cannot send, so the bytes are fetched once as a Blob and kept for the page.

import { useEffect, useState } from 'react'
import { imageBlob } from '../../core/api.js'

const urls = new Map()
const pending = new Map()
const MAX_KEPT = 80

function load(id) {
  if (urls.has(id)) return Promise.resolve(urls.get(id))
  if (!pending.has(id)) {
    pending.set(id, imageBlob(id).then((blob) => {
      const url = URL.createObjectURL(blob)
      urls.set(id, url)
      if (urls.size > MAX_KEPT) { const [old, u] = urls.entries().next().value; URL.revokeObjectURL(u); urls.delete(old) }
      return url
    }).finally(() => pending.delete(id)))
  }
  return pending.get(id)
}

/** { url, error } for an image id; url is null while it loads. */
export function useImageUrl(id) {
  const [state, setState] = useState({ id: null, url: null, error: null })
  useEffect(() => {
    if (!id || urls.has(id)) return undefined
    let live = true
    load(id).then((url) => live && setState({ id, url, error: null })).catch((e) => live && setState({ id, url: null, error: String(e?.message ?? e) }))
    return () => { live = false }
  }, [id])
  if (!id) return { url: null, error: null }
  if (urls.has(id)) return { url: urls.get(id), error: null }
  return state.id === id ? { url: state.url, error: state.error } : { url: null, error: null }
}

/** The Blob URL for Download, loading it if needed. */
export const imageUrl = (id) => load(id)
