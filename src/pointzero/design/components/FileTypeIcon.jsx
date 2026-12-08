// src/pointzero/design/components/FileTypeIcon.jsx — a file's icon by its type
// (user, 2026-12-08: "the icon should be the icon of the file type"). The shape
// says the family (document, spreadsheet, slides, image…) and a type colour
// helps the eye; the type is also written beside it, so it is never colour alone.

import { FileText, FileSpreadsheet, Presentation, FileImage, FileCode, FileArchive, FileAudio, FileVideo, File } from 'lucide-react'

const FAMILIES = [
  { exts: ['pdf'], Icon: FileText, cls: 'text-drop-accent', name: 'PDF' },
  { exts: ['doc', 'docx', 'odt', 'rtf', 'pages'], Icon: FileText, cls: 'text-presence-4', name: 'Word document' },
  { exts: ['xls', 'xlsx', 'xlsm', 'ods', 'csv', 'tsv', 'numbers'], Icon: FileSpreadsheet, cls: 'text-build', name: 'Spreadsheet' },
  { exts: ['ppt', 'pptx', 'odp', 'key'], Icon: Presentation, cls: 'text-presence-6', name: 'Slides' },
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

export default function FileTypeIcon({ name, ext, size = 16, className = '' }) {
  const { Icon, cls } = fileFamily(name, ext)
  return <Icon size={size} strokeWidth={1.5} aria-hidden="true" className={`shrink-0 ${cls} ${className}`} />
}
