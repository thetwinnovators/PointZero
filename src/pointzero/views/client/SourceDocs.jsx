// src/pointzero/views/client/SourceDocs.jsx — the file an item's content came
// from, named on the item (user, 2026-12-08: "If the information on the card
// was provided from a client document, place the name/link of the document
// here"; 2026-12-10: on every item drafted from a file, 11 px bold, no pill).
// Selecting it opens the file in the app as written. Only files PointZero
// recorded when drafting are named; nothing is guessed.

import { useState } from 'react'
import { FileText } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Viewer } from '../sprint/AttachmentsPanel.jsx'
import { attachmentFile } from '../../core/api.js'
import { saveBlob } from '../sprint/downloads.js'
import { showToast } from '../../ui/toastStore.js'

/**
 * `files`: [{ id, name, n }]. `label` is the word before the links ("From"),
 * or null on a sticky note where the links speak for themselves.
 */
export default function SourceDocs({ item, files, pzId, label = 'From', className = '', children = null }) {
  const [open, setOpen] = useState(null)
  // One link per file: a passage and .0's notes on the same file are one source.
  const list = []
  for (const f of (Array.isArray(files) ? files : []).filter((x) => x?.name)) {
    const at = list.findIndex((x) => (x.id && f.id ? x.id === f.id : x.name === f.name))
    if (at < 0) list.push(f)
    else if (list[at].n == null && f.n != null) list[at] = f
  }
  if (!list.length) return null
  async function download(a) {
    try { saveBlob(await attachmentFile(item.id, a.id), a.name) } catch (e) {
      showToast({ severity: 'error', title: 'Could not download the file', body: `${String(e?.message ?? e)} It may have been removed from Upload documents in Brief & files.`, durationMs: 8000 })
    }
  }
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 ${className}`} data-pz-source-docs="">
      {label && <span className="text-source-link font-normal text-ink-soft">{label}</span>}
      {list.map((f) => (f.id && item?.id ? (
        <Button key={`${f.id}-${f.n}`} pzId={pzId} variant="source" data-pz-entity-id={f.id} title={`Open ${f.name}`}
          aria-label={`Open ${f.name}, the file this came from`}
          onClick={(e) => { e.stopPropagation(); setOpen(f) }}>
          <FileText size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{f.name}</span>
        </Button>
      ) : (
        <span key={f.name} title={f.name} className="inline-flex min-w-0 max-w-[7.5rem] items-center gap-0.5 text-source-link text-ink">
          <FileText size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /><span className="truncate">{f.name}</span>
        </span>
      )))}
      {children}
      {open && <Viewer s={{ item }} a={{ id: open.id, name: open.name, permission: 'read' }} passage={open.n} startView="written" onClose={() => setOpen(null)} onDownload={download} />}
    </span>
  )
}
