// src/pointzero/views/sprint/filesTab.js — whether Brief & files shows its
// Upload documents sub-tab (user, 2026-12-09: "Place upload documents in it's own tab").

/** For the sub-tab, and for a link that opens a file (?file=), so older links still land on the file. */
export const showsFiles = (params) => params.get('part') === 'files' || params.has('file')
