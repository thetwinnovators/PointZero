// src/pointzero/views/client/SourceDocs.jsx — the client document a card's
// content came from, named in the card's footer (user, 2026-12-08: "If the
// information on the card was provided from a client document, place the
// name/link of the document here"). Selecting it opens the file at the
// passage the model read. Only files PointZero recorded when drafting are
// named; nothing is guessed.

import { useState } from 'react'
import FileTypeIcon from '../../design/components/FileTypeIcon.jsx'
import { Viewer } from '../sprint/AttachmentsPanel.jsx'
import { attachmentFile } from '../../core/api.js'
import { saveBlob } from '../sprint/downloads.js'
import { showToast } from '../../ui/toastStore.js'

export default function SourceDocs({ item, files, pzId }) {
  const [open, setOpen] = useState(null)
  const list = (Array.isArray(files) ? files : []).filter((f) => f?.name)
  if (!list.length) return null
  async function download(a) {
    try { saveBlob(await attachmentFile(item.id, a.id), a.name) } catch (e) {
      showToast({ severity: 'error', title: 'Could not download the file', body: `${String(e?.message ?? e)} It may have been removed from Upload documents in Define.`, durationMs: 8000 })
    }
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-pz-source-docs="">
      <span className="text-caption font-normal text-ink-soft">From</span>
      {list.map((f) => (f.id && item?.id ? (
        <button key={`${f.id}-${f.n}`} type="button" data-pz-id={pzId} data-pz-entity-id={f.id} title={`Open ${f.name}`}
          className="inline-flex min-w-0 items-center gap-1 text-body font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          onClick={() => setOpen(f)}>
          <FileTypeIcon name={f.name} size={16} />
          <span className="max-w-[18rem] truncate">{f.name}</span>
        </button>
      ) : (
        <span key={f.name} className="inline-flex min-w-0 items-center gap-1 text-body text-ink"><FileTypeIcon name={f.name} size={16} /><span className="max-w-[18rem] truncate">{f.name}</span></span>
      )))}
      {open && <Viewer s={{ item }} a={{ id: open.id, name: open.name, permission: 'read' }} passage={open.n} onClose={() => setOpen(null)} onDownload={download} />}
    </span>
  )
}
