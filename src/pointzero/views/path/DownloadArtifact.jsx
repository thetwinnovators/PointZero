// src/pointzero/views/path/DownloadArtifact.jsx — "Download: PDF, HTML,
// Markdown" for one output (user, 2026-12-04). Shown in Your outputs for every
// output that has something in it, and beside the outputs on their own pages
// (the canvas, the journey map). Nothing shows while the output is empty.

import { useState } from 'react'
import { FileDown } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { canExport } from '../../core/artifactExport.js'
import { downloadArtifact } from '../sprint/downloads.js'
import { showToast } from '../../ui/toastStore.js'

const FORMATS = [
  { key: 'pdf', label: 'PDF' },
  { key: 'html', label: 'HTML' },
  { key: 'md', label: 'Markdown' },
]

export default function DownloadArtifact({ item, outputKey, name }) {
  const [busy, setBusy] = useState(null)
  if (!canExport(item, outputKey)) return null
  async function get(format) {
    if (busy) return
    setBusy(format)
    try {
      const r = await downloadArtifact(item, outputKey, format)
      showToast(r.printed
        ? { severity: 'info', title: 'Choose Save as PDF', body: 'This PointZero server cannot make the PDF itself yet, so it opened your browser\'s print dialog. Restart the server to get the PDF as a file.' }
        : { severity: 'success', title: 'Saved', body: r.name })
    } catch (e) {
      showToast({ severity: 'error', title: 'The PDF could not be made', body: `${e?.message ?? e} Download the HTML or Markdown instead.` })
    } finally { setBusy(null) }
  }
  return (
    <div role="group" aria-label={`Download ${name}`} className="flex flex-wrap items-center gap-1">
      <span className="flex items-center gap-1 text-caption font-normal text-ink-soft"><FileDown size={14} strokeWidth={1.5} aria-hidden="true" />Download</span>
      {FORMATS.map((f) => (
        <Button key={f.key} pzId="outputs.download" data-pz-entity-id={`${outputKey}:${f.key}`} variant="tertiary" size="sm"
          disabled={!!busy} aria-label={`Download ${name} as ${f.label}`} onClick={() => get(f.key)}>
          {busy === f.key ? 'Saving…' : f.label}
        </Button>
      ))}
    </div>
  )
}
