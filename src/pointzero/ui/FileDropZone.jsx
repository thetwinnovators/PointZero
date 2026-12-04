// src/pointzero/ui/FileDropZone.jsx — drag files in, or browse (user,
// 2026-12-03). A dashed box that lights up while files are over it. The
// button inside opens the file picker, so it works by keyboard too.

import { useRef, useState } from 'react'   // useRef: the drag depth below
import { Upload } from 'lucide-react'
import Button from '../design/components/Button.jsx'

/**
 * `onFiles(fileList)` gets what was dropped. `onBrowse` opens the caller's own
 * file input (kept with the caller, so its anchor stays in its file). `pzId`
 * names the browse button. `hint` is the line under the prompt (types, size).
 */
export default function FileDropZone({ onFiles, onBrowse, pzId, hint = null, disabled = false }) {
  const [over, setOver] = useState(false)
  const depth = useRef(0)   // dragenter and dragleave fire for every child; count them

  const take = (list) => { if (list?.length && !disabled) onFiles(list) }

  return (
    <div
      data-pz-drop=""
      onDragEnter={(e) => { e.preventDefault(); depth.current += 1; setOver(true) }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = disabled ? 'none' : 'copy' }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); depth.current = 0; setOver(false); take(e.dataTransfer.files) }}
      className={`flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-6 py-8 text-center transition-[background-color,border-color] duration-200 ease-out-soft ${
        over ? 'border-primary bg-primary-soft/60' : 'border-primary-soft bg-primary-tint'} ${disabled ? 'opacity-60' : ''}`}
    >
      <Upload size={24} strokeWidth={1.5} aria-hidden="true" className="text-primary" />
      <p className="text-body font-semibold text-heading">{over ? 'Drop to add' : 'Drag files here'}</p>
      {hint && <p className="text-caption font-normal text-ink-soft">{hint}</p>}
      <Button pzId={pzId} variant="secondary" size="sm" onClick={onBrowse} disabled={disabled} className="mt-1">Browse files</Button>
    </div>
  )
}
