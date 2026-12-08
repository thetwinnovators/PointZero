// src/pointzero/views/home/StartFiles.jsx — Upload files on the start screen
// (user, 2026-12-04): a client's brief, a request for service, notes. The
// project does not exist yet, so the files wait here and are attached when it
// is created (uploadStartFiles in startFileUpload.js), readable by Agent .0, as "Upload and read
// file" in the Files panel. You can change that there afterwards.

import { useRef } from 'react'
import { Paperclip, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { mb } from '../../ui/fileData.js'
import FileTypeIcon from '../../ui/FileTypeIcon.jsx'
import { MAX_START_FILES } from './startFileUpload.js'

const ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv'

/** The button, at the left of the start's actions. */
export function StartFilesButton({ files, onFiles, disabled }) {
  const input = useRef(null)
  const full = files.length >= MAX_START_FILES
  return (
    <>
      <input ref={input} data-pz-id="home.composer.file-input" type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])]
          const names = new Set(files.map((f) => `${f.name}:${f.size}`))
          onFiles([...files, ...picked.filter((f) => !names.has(`${f.name}:${f.size}`))].slice(0, MAX_START_FILES))
          e.target.value = ''
        }} />
      <Button pzId="home.composer.upload" size="lg" variant="tertiary" icon={Paperclip} disabled={disabled || full}
        title={full ? `Up to ${MAX_START_FILES} files here; add more in Files once the project is open.` : 'A brief, a request for service or notes: PDF, DOCX, TXT, Markdown or CSV.'}
        onClick={() => input.current?.click()}>
        Upload files
      </Button>
    </>
  )
}

/** The files chosen so far, each with a Remove. Nothing while there are none. */
export function StartFilesList({ files, onFiles }) {
  if (!files.length) return null
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label="Files to attach" className="flex flex-wrap gap-2">
        {files.map((f) => (
          <li key={`${f.name}:${f.size}`} data-pz-id="home.composer.file" className="inline-flex items-center gap-2 rounded-sm border border-line bg-page/80 py-1 pl-1.5 pr-1 text-body text-ink">
            <FileTypeIcon name={f.name} />
            <span className="max-w-[22rem] truncate" title={f.name}>{f.name}</span>
            <span className="text-caption font-normal text-ink-soft">{mb(f.size)}</span>
            <Button pzId="home.composer.file-remove" size="icon" variant="tertiary" icon={X} aria-label={`Remove ${f.name}`} title="Remove"
              onClick={() => onFiles(files.filter((x) => x !== f))} />
          </li>
        ))}
      </ul>
      <p className="text-caption font-normal text-ink-soft">
        Attached to the project when it is created, and readable by Agent .0. You can change that in Files.
      </p>
    </div>
  )
}
