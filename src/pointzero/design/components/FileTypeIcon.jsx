// src/pointzero/design/components/FileTypeIcon.jsx — a file's icon by its type
// (user, 2026-12-08: "the icon should be the icon of the file type"). The shape
// says the family (document, spreadsheet, slides, image…) and a type colour
// helps the eye; the type is also written beside it, so it is never colour alone.

import { FileText, FileSpreadsheet, Presentation, FileImage, FileCode, FileArchive, FileAudio, FileVideo, File } from 'lucide-react'

const FAMILIES = [
  { exts: ['pdf'], Icon: FileText, cls: 'text-drop-accent', name: 'PDF', tag: 'PDF' },
  { exts: ['doc', 'docx', 'odt', 'rtf', 'pages'], Icon: FileText, cls: 'text-presence-4', name: 'Word document', tag: 'DOC' },
  { exts: ['xls', 'xlsx', 'xlsm', 'ods', 'csv', 'tsv', 'numbers'], Icon: FileSpreadsheet, cls: 'text-build', name: 'Spreadsheet', tag: 'XLS' },
  { exts: ['ppt', 'pptx', 'odp', 'key'], Icon: Presentation, cls: 'text-presence-6', name: 'Slides', tag: 'PPT' },
  { exts: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'bmp', 'tif', 'tiff'], Icon: FileImage, cls: 'text-copilot', name: 'Image' },
  { exts: ['md', 'markdown', 'txt', 'text'], Icon: FileText, cls: 'text-ink-soft', name: 'Text' },
  { exts: ['json', 'xml', 'html', 'htm', 'yaml', 'yml', 'js', 'ts', 'py'], Icon: FileCode, cls: 'text-primary', name: 'Code' },
  { exts: ['zip', 'rar', '7z', 'gz', 'tar'], Icon: FileArchive, cls: 'text-ink-soft', name: 'Archive' },
  { exts: ['mp3', 'wav', 'm4a', 'ogg', 'flac'], Icon: FileAudio, cls: 'text-presence-2', name: 'Audio' },
  { exts: ['mp4', 'mov', 'webm', 'avi', 'mkv'], Icon: FileVideo, cls: 'text-presence-2', name: 'Video' },
]

/** The file's extension, lower case, from `ext` or the name. */
function extOf(name, ext) {
  const e = String(ext ?? '').replace(/^\./, '').trim()
  if (e) return e.toLowerCase()
  const m = String(name ?? '').match(/\.([a-z0-9]+)$/i)
  return m ? m[1].toLowerCase() : ''
}

function fileFamily(name, ext) {
  const e = extOf(name, ext)
  return FAMILIES.find((f) => f.exts.includes(e)) ?? { Icon: File, cls: 'text-ink-soft', name: 'File' }
}

/**
 * A page with its type on a band (user, 2026-12-09: "use the .doc icon/logo here"):
 * DOC, PDF, XLS or PPT in white on the type's colour. Drawn, not a vendor logo;
 * the type is also written beside it, so the band is a cue, not the only label.
 */
function TaggedFile({ tag, size, className }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" className={className}>
      <path d="M6 2h8.5L20 7.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" className="fill-page" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M14 2v4.5a1 1 0 0 0 1 1H20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="1" y="11" width="17" height="8" rx="1.5" fill="currentColor" />
      <text x="9.5" y="17.1" textAnchor="middle" fontSize="6.2" fontWeight="700" letterSpacing="0.2" className="fill-page font-data">{tag}</text>
    </svg>
  )
}

export default function FileTypeIcon({ name, ext, size = 16, className = '' }) {
  const { Icon, cls, tag } = fileFamily(name, ext)
  // The band needs room to read; small sizes keep the plain outline.
  if (tag && size >= 20) return <TaggedFile tag={tag} size={size} className={`shrink-0 ${cls} ${className}`} />
  return <Icon size={size} strokeWidth={1.5} aria-hidden="true" className={`shrink-0 ${cls} ${className}`} />
}
