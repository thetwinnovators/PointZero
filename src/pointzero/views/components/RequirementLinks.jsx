// src/pointzero/views/components/RequirementLinks.jsx — where a pain point or a
// solution shows up in the BRD and PRD (user, 2026-12-09: "Mapped the solution
// to the BRD and PRD if possible"). A word match, labelled as one: each link
// opens the file at the passage that shares the most words with the card.

import { useState } from 'react'
import { FileText } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Viewer } from '../sprint/AttachmentsPanel.jsx'
import { attachmentFile } from '../../core/api.js'
import { saveBlob } from '../sprint/downloads.js'
import { showToast } from '../../ui/toastStore.js'

const label = (l) => `${l.doc} · ${l.ref ?? `passage ${l.n + 1}`}`
const why = (l) => `Open ${l.name} at ${l.ref ?? `passage ${l.n + 1}`}. A word match: they share ${l.shared.slice(0, 6).join(', ')}. Check that it covers this.`

/** The links, as buttons that open the file at the passage. */
// inline: the links only, to sit in the same row as the card's source files
// (user, 2026-12-10: "duplicates", two rows of file links); each link's title
// still says it is a word match.
export default function RequirementLinks({ item, links, pzId = 'analyse.requirements.link', entityId = null, inline = false }) {
  const [open, setOpen] = useState(null)
  if (!item?.id || !links?.length) return null
  async function download(a) {
    try { saveBlob(await attachmentFile(item.id, a.id), a.name) } catch (e) {
      showToast({ severity: 'error', title: 'Could not download the file', body: String(e?.message ?? e), durationMs: 8000 })
    }
  }
  return (
    <div data-pz-role="requirement-links" className={inline ? 'contents' : 'flex flex-wrap items-center gap-x-3 gap-y-1'}>
      {!inline && (
        <span className="text-caption font-normal text-ink-soft" title="PointZero matched the words of this card to the passage that shares the most of them. Nobody has checked the match.">
          In the requirements, by word match:
        </span>
      )}
      {links.map((l) => (inline ? (
        <Button key={`${l.id}-${l.n}`} pzId={pzId} data-pz-entity-id={entityId ?? l.id} variant="source" title={why(l)}
          aria-label={`${why(l)}`} onClick={(e) => { e.stopPropagation(); setOpen(l) }}>
          <FileText size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{label(l)}</span>
        </Button>
      ) : (
        <Button key={`${l.id}-${l.n}`} pzId={pzId} data-pz-entity-id={entityId ?? l.id} variant="inline" icon={FileText} title={why(l)}
          className="text-caption!" onClick={(e) => { e.stopPropagation(); setOpen(l) }}>
          {label(l)}
        </Button>
      )))}
      {open && <Viewer s={{ item }} a={{ id: open.id, name: open.name, permission: 'read' }} passage={open.n} onClose={() => setOpen(null)} onDownload={download} />}
    </div>
  )
}

/** On a sticky note, which is itself a button: the documents' names only. */
export function RequirementMark({ links }) {
  if (!links?.length) return null
  const docs = [...new Set(links.map((l) => l.doc))]
  return (
    // Styled as the "From" source links (user, 2026-12-10), one per document; the
    // note itself opens to the passages, so these are not buttons of their own.
    <span data-pz-role="requirement-mark" className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"
      title={`Matched by words to ${links.map(label).join(' and ')}. Open the note to see the passage.`}>
      <span className="sr-only">In </span>
      {docs.map((d) => (
        <span key={d} className="inline-flex min-w-0 max-w-[7.5rem] items-center gap-0.5 text-source-link text-primary">
          <FileText size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /><span className="truncate">{d}</span>
        </span>
      ))}
    </span>
  )
}
