// src/pointzero/ui/FileTypeIcon.jsx — what kind of file it is, at a glance
// (user, 2026-12-04: "this is a PDF so show a PDF logo"). A file icon in the
// type's colour and its short name (PDF, DOCX, CSV …) on a tint. The name is
// in heading ink on a tint, so it meets contrast; the colour is only a cue.

import { FileText, FileSpreadsheet, FileType, File } from 'lucide-react'

const KINDS = {
  pdf: { label: 'PDF', icon: FileText, tone: 'text-drop-accent', tint: 'bg-drop-tint' },
  docx: { label: 'DOCX', icon: FileType, tone: 'text-primary', tint: 'bg-primary-tint' },
  doc: { label: 'DOC', icon: FileType, tone: 'text-primary', tint: 'bg-primary-tint' },
  csv: { label: 'CSV', icon: FileSpreadsheet, tone: 'text-build-accent', tint: 'bg-build-tint' },
  md: { label: 'MD', icon: FileText, tone: 'text-copilot', tint: 'bg-copilot-tint' },
  markdown: { label: 'MD', icon: FileText, tone: 'text-copilot', tint: 'bg-copilot-tint' },
  txt: { label: 'TXT', icon: FileText, tone: 'text-ink-soft', tint: 'bg-subtle' },
}

/** The extension of a file name, lower case; '' when it has none. */
function extOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name ?? ''))
  return m ? m[1].toLowerCase() : ''
}

export default function FileTypeIcon({ name }) {
  const ext = extOf(name)
  const k = KINDS[ext] ?? { label: ext.toUpperCase().slice(0, 4) || 'FILE', icon: File, tone: 'text-ink-soft', tint: 'bg-subtle' }
  const Icon = k.icon
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 ${k.tint}`} title={`${k.label} file`}>
      <Icon size={16} strokeWidth={1.75} aria-hidden="true" className={k.tone} />
      <span className="text-caption font-semibold leading-none text-heading">{k.label}</span>
    </span>
  )
}
