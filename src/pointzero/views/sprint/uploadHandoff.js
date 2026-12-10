// src/pointzero/views/sprint/uploadHandoff.js — files chosen somewhere else in a
// project (Add research on Research sources, user 2026-12-10) are handed to
// Upload documents, which asks what .0 may do with each before uploading.
// Kept in memory only, for one hand-off.

let pending = null

/** Hold the chosen files until Upload documents opens. */
export function handOffUploads(files) {
  pending = Array.from(files ?? []).filter(Boolean)
}

/** The files handed off, once; null when there are none. */
export function takeUploads() {
  const list = pending
  pending = null
  return list?.length ? list : null
}
