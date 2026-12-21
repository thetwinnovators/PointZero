// src/pointzero/views/sprint/AttachmentsPanel.jsx — files attached to the
// sprint (unattended update §3).
//
// Every file is uploaded with a choice made for it, never a silent default
// (AT-1): "Upload and read file" (Copilot can read it) or "Upload file for
// future context" (stored only). The choice can be changed per file at any
// time (AT-2) and shows as an icon and a label (AT-5). The server enforces it
// when Copilot asks for passages; this page only shows and changes it.
// .0 reads every file it may read, the whole file, and keeps notes on
// it that go with every prompt about the project (user, 2026-12-07; see
// core/fileKnowledge.js). The notes wait for your review (AT-13). Open shows
// the text, passage by passage (Show me for citations, AT-6); Delete asks
// first (AT-11).

import { Card, EmptyState, Skeleton } from '../../design/components/Misc.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import FileTypeIcon from '../../design/components/FileTypeIcon.jsx'
import { TrayCard } from '../../design/components/TrayPanel.jsx'
import { Paperclip, ChevronRight, Eye, Lock, Download, Trash2, X, AlertTriangle, RefreshCw, FileText, FolderOpen, BookOpenCheck, BookOpen, Loader2 } from 'lucide-react'
import FileDropZone from '../../ui/FileDropZone.jsx'
import UploadGuide from './UploadGuide.jsx'
import Button from '../../design/components/Button.jsx'
import { Checkbox } from '../../design/components/Field.jsx'
import { RadioGroup } from '../../design/components/RadioGroup.jsx'
import { PendingReview, Chip } from '../../design/components/Badge.jsx'
import { Section } from './parts.jsx'
import {
  attachmentInfo, listAttachments, uploadAttachment, setAttachmentPermission, deleteAttachment, attachmentText, attachmentLayout, attachmentFile,
} from '../../core/api.js'
import { readFileIntoProject, rememberFiles, ATTACHMENTS_CHANGED } from '../../core/fileKnowledge.js'
import { addReviewItems, newReviewItem } from '../../core/review.js'
import { saveBlob } from './downloads.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { askCheck, applyCheck } from '../../core/conflictCheck.js'
import { conflictTitle } from '../../core/conflicts.js'
import { mb, toBase64 } from '../../ui/fileData.js'
import DocLayout from '../../ui/DocLayout.jsx'
import { TabList } from '../../design/components/Tabs.jsx'
import ConnectedInfo from './ConnectedInfo.jsx'
import { takeUploads } from './uploadHandoff.js'

const REMEMBER_KEY = 'pz_attach_choice'
const readRemembered = () => { try { return localStorage.getItem(REMEMBER_KEY) } catch { return null } }
const CHOICES = [
  { id: 'read', label: 'Upload and read file', hint: ".0 reads the whole file and keeps notes on it in the project's context, for every answer and draft. You can check the notes." },
  { id: 'stored_only', label: 'Upload file for future context', hint: 'Stored with the project. .0 does not read it until you allow it.' },
]

/** What .0 knows from a file: reading it, its notes, or why there are none. */
// Whether .0 has read the file (user, 2026-12-09: "Add an indicate that .0 read this
// document"): read in full, with its notes in the project's context; reading now; or
// readable but not read yet. A stored-only file shows nothing here: its switch says it.
export function ReadMark({ a, state }) {
  const day = (v) => String(v ?? '').slice(0, 10)
  let mark = null
  if (state && !state.error) mark = { icon: Loader2, word: '.0 is reading', title: 'Reading the whole file now.', spin: true }
  else if (a.permission === 'read' && a.notes) mark = { icon: BookOpenCheck, word: 'Read by .0', title: `Read in full${a.lastReadAt ? ` (last ${day(a.lastReadAt)})` : ''}. Its notes are in the project's context.`, tone: 'copilot' }
  else if (a.permission === 'read' && a.readable) mark = { icon: BookOpen, word: 'Not read yet', title: 'Readable by .0, but not read in full yet. Read again reads it now.' }
  if (!mark) return null
  return (
    <span data-pz-id="define.files.read-mark" data-pz-entity-id={a.id} title={mark.title} className="inline-flex">
      <Chip tone={mark.tone ?? 'neutral'} className={mark.spin ? '[&>svg]:animate-spin motion-reduce:[&>svg]:animate-none' : ''}
        icon={mark.icon}>{mark.word}</Chip>
      <span className="sr-only">{mark.title}</span>
    </span>
  )
}

function FileKnowledge({ a, state, review }) {
  if (state && !state.error) {
    return (
      <p role="status" className="text-caption font-normal text-ink-soft">
        .0 is reading the whole file{state.total ? `: part ${Math.min(state.done + 1, state.total)} of ${state.total}` : ''}. Its notes then go into the project's context.
      </p>
    )
  }
  if (state?.error) return <p role="alert" className="text-caption font-normal text-ink-soft">.0 could not read it: {state.error}</p>
  if (a.permission !== 'read') return a.readable ? <p className="text-caption font-normal text-ink-soft">Not in the project's context. Set it to Readable by .0 to add it.</p> : null
  if (!a.notes) return null
  return (
    // No grey fill (user, 2026-12-08): a plain disclosure with a chevron, the
    // notes indented under it once open.
    <details className="group flex flex-col gap-1">
      <summary data-pz-id="define.files.notes" className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-caption text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" className="transition-transform duration-150 ease-out-soft group-open:rotate-90" />
        .0's notes, in the project's context {review && ['pending', 'skipped', 'stale'].includes(review.state) && <PendingReview />}
      </summary>
      <p className="max-w-[80ch] whitespace-pre-wrap pl-5 pt-1 text-caption font-normal text-ink-soft">{a.notes}</p>
    </details>
  )
}

function PermissionToggle({ a, onChange }) {
  const opts = [
    { id: 'read', icon: Eye, label: 'Readable by .0' },
    { id: 'stored_only', icon: Lock, label: 'Stored only' },
  ]
  return (
    // The app's segmented look: a soft track, the chosen side raised in white,
    // no dark outline (user, 2026-12-08).
    <div role="radiogroup" aria-label={`.0 access to ${a.name}`} className="inline-flex gap-0.5 rounded-card bg-line p-0.5">
      {opts.map((o) => {
        const Icon = o.icon
        const on = a.permission === o.id
        const disabled = o.id === 'read' && !a.readable
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} disabled={disabled} title={disabled ? a.message ?? 'PointZero cannot read this file.' : undefined}
            data-pz-id="define.files.permission" data-pz-entity-id={a.id} onClick={() => !on && onChange(o.id)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-caption transition-[background-color,box-shadow,color] duration-150 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${on ? 'bg-page font-semibold text-heading shadow-tab [&>svg]:text-primary' : 'font-normal text-ink-soft hover:bg-page/60 hover:text-ink'} disabled:cursor-not-allowed disabled:text-ink-muted disabled:hover:bg-transparent`}>
            <Icon size={14} strokeWidth={1.5} aria-hidden="true" />{o.label}
          </button>
        )
      })}
    </div>
  )
}

// Also opened from a card that names the file it came from (SourceDocs).
export function Viewer({ s, a, passage, startView = null, onClose, onDownload }) {
  const [parts, setParts] = useState(null)
  const [error, setError] = useState(null)
  // The file as it was written (user, 2026-12-09: "make this wider and main the original
  // format"): Word, CSV, text and Markdown files have a layout; PDF and PowerPoint show
  // the passages. A citation opens on its passage, so it starts on the passages.
  const [layout, setLayout] = useState(null)
  // As written is always the first tab (user, 2026-12-10: "make this the
  // default tab"), even when the viewer opens at a passage.
  const [view, setView] = useState(startView ?? 'written')
  useEffect(() => {
    let live = true
    attachmentLayout(s.item.id, a.id).then((r) => { if (live) setLayout(r ?? { kind: 'passages' }) }).catch(() => { if (live) setLayout({ kind: 'passages' }) })
    return () => { live = false }
  }, [s.item.id, a.id])
  const hasLayout = layout?.kind === 'html' || layout?.kind === 'text'
  const showWritten = view === 'written' && hasLayout
  // Try again reloads the text (user, 2026-12-08: never a dead end).
  const [tries, setTries] = useState(0)
  const ref = useRef(null)
  useEffect(() => {
    let live = true
    attachmentText(s.item.id, a.id).then((r) => { if (live) setParts(r.passages ?? []) }).catch((e) => { if (live) setError(String(e?.message ?? e)) })
    return () => { live = false }
  }, [s.item.id, a.id, tries])
  const retry = () => { setError(null); setParts(null); setTries((n) => n + 1) }
  useEffect(() => {
    if (parts && passage != null && !showWritten) document.getElementById(`file-passage-${passage}`)?.scrollIntoView?.({ block: 'center' })
    ref.current?.focus()
  }, [parts, passage, showWritten])
  return (
    <div role="dialog" aria-modal="true" aria-label={a.name} data-pz-id="define.files.viewer" data-pz-files className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 px-4" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div ref={ref} tabIndex={-1} className="flex h-[90vh] w-full max-w-[1200px] flex-col rounded-md border border-line bg-page shadow-pop">
        <header className="flex items-center gap-2 border-b border-line px-4 py-3">
          <FileTypeIcon name={a.name} ext={a.ext} size={18} />
          <h2 className="flex-1 truncate text-h3 text-heading">{a.name}</h2>
          <span className="text-caption font-normal text-ink-soft">{a.permission === 'read' ? 'Readable by .0' : 'Stored only: .0 reads it only when you allow it'}</span>
          <Button pzId="define.files.viewer-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />
        </header>
        {hasLayout && (
          <div className="border-b border-line px-6">
            <TabList pzId="define.files.viewer-view" label="How to show the file" look="underline" value={view} onChange={setView}
              tabs={[{ id: 'written', label: 'As written' }, { id: 'passages', label: 'Passages .0 reads' }]} />
          </div>
        )}
        {showWritten ? (
          <div className="flex-1 overflow-y-auto px-8 py-6"><DocLayout layout={layout} /></div>
        ) : (
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {error && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-body text-ink" role="alert">{error}</p>
              <div className="flex flex-wrap gap-2">
                <Button pzId="define.files.viewer-retry" variant="secondary" size="sm" icon={RefreshCw} onClick={retry}>Try again</Button>
                <Button pzId="define.files.viewer-download" variant="tertiary" size="sm" icon={Download} onClick={() => onDownload(a)}>Download</Button>
              </div>
            </div>
          )}
          {!parts && !error && (
            <div className="flex flex-col gap-2 py-2" role="status" aria-label="Loading the file's text">
              <Skeleton className="h-3 w-24" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-11/12" /><Skeleton className="h-3 w-4/5" />
            </div>
          )}
          {parts && parts.length === 0 && (
            <EmptyState icon={FileText} title="No text to show"
              action={<Button pzId="define.files.viewer-download" variant="secondary" size="sm" icon={Download} onClick={() => onDownload(a)}>Download</Button>}>
              {a.message ?? 'PointZero found no text in this file. Download the file to open it.'}
            </EmptyState>
          )}
          {parts?.map((t, i) => (
            <section key={i} id={`file-passage-${i}`} aria-label={`Passage ${i + 1}`} className={`border-b border-line py-2 last:border-0 ${i === passage ? 'bg-copilot-tint' : ''}`}>
              <p className="text-caption text-ink-soft">Passage {i + 1}</p>
              <p className="whitespace-pre-wrap text-body text-ink">{t}</p>
            </section>
          ))}
        </div>
        )}
      </div>
    </div>
  )
}

export default function AttachmentsPanel({ s, title = 'Upload documents' }) {
  const id = s.item.id
  const [params, setParams] = useSearchParams()
  const [files, setFiles] = useState(null)
  const [info, setInfo] = useState(null)
  const [pending, setPending] = useState(null)        // [{ file, choice }] waiting for the choice
  const [remember, setRemember] = useState(() => !!readRemembered())
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [error, setError] = useState(null)
  const input = useRef(null)
  // Reading files into the project's context: { [fileId]: { done, total } | { error } }.
  const [reading, setReading] = useState({})
  const queue = useRef(new Set())

  const refresh = useCallback(() => listAttachments(id).then((r) => {
    const list = r.attachments ?? []
    setFiles(list)
    rememberFiles(id, list)
    return list
  }).catch((e) => setError(String(e?.message ?? e))), [id])
  useEffect(() => { refresh(); attachmentInfo().then(setInfo).catch(() => {}) }, [refresh])
  // Files Do it for me uploaded (doitStore upload-files): list them, and they are read like yours.
  useEffect(() => {
    const on = (e) => { if (!e.detail?.sprintId || e.detail.sprintId === id) refresh() }
    window.addEventListener(ATTACHMENTS_CHANGED, on)
    return () => window.removeEventListener(ATTACHMENTS_CHANGED, on)
  }, [id, refresh])

  /** .0 reads a file and keeps its notes, pending your review (AT-13). */
  const readInto = useCallback(async (a) => {
    if (queue.current.has(a.id)) return
    // Notes you edited or replaced are yours: reading the file again never writes over them (user, 2026-12-09).
    const mine = (s.latest.current?.reviewItems ?? []).find((r) => r.id === `rv_file_${a.id}` && (r.state === 'edited' || r.state === 'replaced'))
    if (mine) {
      showToast({ severity: 'info', title: 'Kept as it is', body: `The notes on “${a.name}” have your edits, so PointZero kept them as they are.`, durationMs: 9000 })
      return
    }
    queue.current.add(a.id)
    setReading((cur) => ({ ...cur, [a.id]: { done: 0, total: 0 } }))
    try {
      const saved = await readFileIntoProject(id, a, { chat: streamChat, onProgress: (p) => setReading((cur) => ({ ...cur, [a.id]: p })) })
      setReading((cur) => { const n = { ...cur }; delete n[a.id]; return n })
      await s.save(addReviewItems(s.latest.current, [newReviewItem({
        id: `rv_file_${a.id}`, group: 'content', kind: 'attachment-summary', target: `file:${a.id}`, title: `.0's notes on “${a.name}”`, text: saved.notes,
        what: ".0 read the whole file and wrote these notes. They go with every answer and draft about this project.", why: 'Check that they say what the file says before relying on them.',
        alternatives: 'Read the file again, or set it to stored only to take it out of the project.', sources: [{ name: a.name, passages: a.passages }], anchor: 'define.files.open', entity: a.id, risk: 'low',
      })]))
      // Does it say otherwise about what was validated? Flagged, never decided (core/conflictCheck.js).
      if (isClientProject(s.latest.current)) {
        const file = { id: a.id, name: a.name, text: saved.text }
        const raw = await askCheck(s.latest.current, file, { chat: streamChat })
        const { item: checked, added } = applyCheck(s.latest.current, file, raw)
        if (added.length) {
          await s.save(checked)
          showToast({ severity: 'warning', title: added.length === 1 ? `${conflictTitle(checked, added[0])}` : `${added.length} hypotheses disputed by “${a.name}”`,
            body: 'They keep their status but stop counting as evidence until you review them.', durationMs: 10000,
            actions: [{ label: 'Review in Hypotheses', onClick: (tid) => { dismissToast(tid); setParams(new URLSearchParams({ phase: 'validate', part: 'register' })) } }] })
        }
      }
    } catch (e) {
      setReading((cur) => ({ ...cur, [a.id]: { error: String(e?.message ?? e) } }))
    } finally {
      queue.current.delete(a.id)
      await refresh()
    }
  }, [id, refresh, s, setParams])

  // Every file .0 may read, and has no notes on yet, is read once, one at a time.
  useEffect(() => {
    const todo = (files ?? []).filter((a) => a.permission === 'read' && a.readable && !a.notes && !reading[a.id] && !queue.current.has(a.id))
    if (!todo.length || Object.keys(reading).some((k) => !reading[k]?.error)) return
    readInto(todo[0])
  }, [files, reading, readInto])

  const viewing = files?.find((a) => a.id === params.get('file')) ?? null
  const passage = params.get('p') != null ? Number(params.get('p')) : null
  const openViewer = (aid, p = null) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('file', aid); if (p != null) n.set('p', String(p)); else n.delete('p'); return n })
  const closeViewer = () => setParams((cur) => { const n = new URLSearchParams(cur); n.delete('file'); n.delete('p'); return n })

  function choose(list) {
    const remembered = remember ? readRemembered() : null
    setPending([...list].map((file) => ({ file, choice: remembered })))
  }

  // Files chosen in Add research (Research sources) arrive here, waiting for
  // the choice of what .0 may do with each (user, 2026-12-10).
  useEffect(() => {
    const handed = takeUploads()
    if (!handed) return
    choose(handed)
    requestAnimationFrame(() => document.getElementById('define-files')?.scrollIntoView({ block: 'start' }))
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function upload() {
    setBusy(true); setError(null)
    if (remember) { try { localStorage.setItem(REMEMBER_KEY, pending[0]?.choice ?? '') } catch { /* per-viewer only */ } }
    else { try { localStorage.removeItem(REMEMBER_KEY) } catch { /* per-viewer only */ } }
    const done = []
    for (const p of pending) {
      if (info && p.file.size > info.maxBytes) { done.push({ name: p.file.name, error: `larger than ${mb(info.maxBytes)}` }); continue }
      try {
        const r = await uploadAttachment(id, { name: p.file.name, data: await toBase64(p.file), permission: p.choice })
        done.push({ name: p.file.name, attachment: r.attachment })
      } catch (e) { done.push({ name: p.file.name, error: String(e?.message ?? e) }) }
    }
    setPending(null); setBusy(false)
    await refresh()
    const failed = done.filter((d) => d.error)
    if (failed.length) setError(failed.map((d) => `${d.name}: ${d.error}`).join('; '))
    // Files uploaded to be read are then read into the project's context (the effect above).
  }

  async function setPermission(a, permission) {
    try { await setAttachmentPermission(id, a.id, permission); await refresh() } catch (e) { setError(String(e?.message ?? e)) }
  }

  async function remove(a) {
    try { await deleteAttachment(id, a.id); setConfirm(null); await refresh(); showToast({ severity: 'success', title: 'File deleted', body: a.name, durationMs: 4000 }) }
    catch (e) { setError(String(e?.message ?? e)) }
  }

  async function download(a) {
    try { saveBlob(await attachmentFile(id, a.id), a.name) } catch (e) { setError(String(e?.message ?? e)) }
  }

  const summaryOf = (a) => (s.item.reviewItems ?? []).find((r) => r.id === `rv_file_${a.id}` && r.state !== 'rejected')

  // Connected information (user, 2026-12-10): a row opens its tab; with nothing
  // linked yet, the way on is where drafting starts for this kind of project.
  const goTo = (phase, part) => setParams(new URLSearchParams(part ? { phase, part } : { phase }))
  const draftFrom = isClientProject(s.item)
    ? { label: 'Draft the Business Model Canvas', go: () => goTo('business', 'canvas') }
    : { label: 'Go to Problem framing', go: () => goTo('define', 'problem') }

  return (
    // data-pz-files: The simulated Claude never takes text from here in an
    // anonymized client project (PresenceLayer). `contents` keeps the layout.
    <div data-pz-files className="contents">
    {/* Two containers (user, 2026-12-08): adding files, then the files you have. */}
    <Section id="define-files" title={title} icon={Paperclip} cards
      actions={<UploadGuide maxSize={info ? mb(info.maxBytes) : '20 MB'} />}>
      <TrayCard data-pz-id="define.files.uploader">
      <p className="max-w-[80ch] text-body text-ink">Interview notes, survey results, support tickets, figures or competitor research: anything that shows the problem through the people who have it. For each file you choose whether .0 may read it.</p>
      {/* Drag and drop, or browse (user, 2026-12-03). */}
      {!pending && (
        <FileDropZone pzId="define.files.attach" onFiles={choose} onBrowse={() => input.current?.click()} disabled={busy}
          hint={`PDF, DOCX, PPTX, TXT, Markdown and CSV can be read, up to ${info ? mb(info.maxBytes) : '20 MB'} each. Other files are stored only.`} />
      )}
      <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-pz-id="define.files.input"
        onChange={(e) => { if (e.target.files?.length) choose(e.target.files); e.target.value = '' }} />
      {files && files.length === 0 && !pending && (
        <EmptyState icon={Paperclip} title="No files yet"
          action={<Button pzId="define.files.empty.browse" variant="secondary" size="sm" icon={FolderOpen} disabled={busy} onClick={() => input.current?.click()}>Choose files</Button>}>
          Add a brief, notes or research. For each file you choose whether .0 may read it.
        </EmptyState>
      )}

      {pending && (
        // Lighter and more open (user, 2026-12-10: "Create some separation to this
        // layout. The grey is too dark"): a white panel, each file its own card.
        <div role="group" aria-label="Choose for each file" className="flex flex-col gap-5 rounded-md border border-line bg-page p-5">
          <div className="flex flex-col gap-1">
            <p className="text-body font-semibold text-heading">Choose what .0 may do with {pending.length === 1 ? 'this file' : 'each file'}.</p>
            <p className="text-caption font-normal text-ink-soft">Readable: PDF, DOCX, PPTX, TXT, Markdown, CSV, up to {info ? mb(info.maxBytes) : '20 MB'} each. Other files are stored only.</p>
          </div>
          {info?.ollamaRemote && (
            <p className="flex items-start gap-1.5 text-caption font-normal text-ink-soft" role="alert"><AlertTriangle size={14} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />
              Your model server is on another computer. When .0 reads a file, passages from it are sent there.</p>
          )}
          <ul className="flex flex-col gap-3">
            {pending.map((p, i) => (
              <li key={`${p.file.name}-${i}`} className="rounded-sm border border-line bg-page px-4 py-3">
                <RadioGroup pzId="define.files.choice"
                  legend={<>{p.file.name} <span className="font-normal text-ink-soft">· {mb(p.file.size)}</span></>}
                  hint={info && p.file.size > info.maxBytes ? 'Too large: it will not be uploaded.' : null}
                  value={p.choice} onChange={(v) => setPending((cur) => cur.map((x, j) => (j === i ? { ...x, choice: v } : x)))}
                  options={CHOICES.map((c) => ({ value: c.id, label: c.label, description: c.hint }))} />
              </li>
            ))}
          </ul>
          {pending.length > 1 && (
            <div className="-mt-2 flex flex-wrap gap-2">
              {CHOICES.map((c) => <Button key={c.id} pzId="define.files.apply-all" data-pz-entity-id={c.id} variant="tertiary" size="sm" onClick={() => setPending((cur) => cur.map((x) => ({ ...x, choice: c.id })))}>Apply “{c.label}” to all</Button>)}
            </div>
          )}
          <Checkbox pzId="define.files.remember" label="Remember my choice" description="Next time, start with the same choice selected. You still confirm each upload." checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Button pzId="define.files.upload" variant="primary" size="inner" loading={busy} disabled={busy || pending.some((p) => !p.choice)} onClick={upload}>Upload</Button>
            <Button pzId="define.files.cancel" variant="tertiary" size="inner" disabled={busy} onClick={() => setPending(null)}>Cancel</Button>
            {pending.some((p) => !p.choice) && <span className="text-caption font-normal text-ink-soft">Choose for every file to upload.</span>}
          </div>
        </div>
      )}

      {busy && <Generating label="Uploading. .0 then reads each file it may read and keeps notes on it in the project's context…" lines={2} />}

      {error && <p className="text-body text-ink" role="alert">{error}</p>}
      </TrayCard>

      {files && files.length > 0 && (
        // No container of its own (user, 2026-12-08): the file cards sit straight on
        // the section's tray, with no extra margin or background around them.
        <div data-pz-id="define.files.list" aria-labelledby="define-files-list-h" role="region" className="flex flex-col gap-4">
        <h3 id="define-files-list-h" className="flex items-baseline gap-2 text-h3 text-heading">
          Uploaded files<span className="font-data text-body font-normal text-ink-soft">{files.length}</span>
        </h3>
        {/* One card per file, with space between (user, 2026-12-08: "create some
            separation"): the type icon, name and details, the access switch, the
            notes, then the file's actions under a hairline. */}
        <ul className="flex flex-col gap-3">
          {files.map((a) => {
            const sum = summaryOf(a)
            return (
              // Hover state (user, 2026-12-10): a teal edge and a lift, as on the solution cards.
              <Card as="li" radius="md" key={a.id} className="flex flex-col gap-3 border border-line px-4 pb-2 pt-4 transition-[border-color,box-shadow] duration-200 ease-out-soft hover:border-primary-soft hover:shadow-raised focus-within:border-primary-soft" data-pz-entity="attachment" data-pz-entity-id={a.id}>
                <div className="flex flex-wrap items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-tray">
                    <FileTypeIcon name={a.name} ext={a.ext} size={30} />
                  </span>
                  <div className="flex min-w-[10rem] flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="break-words text-body font-semibold text-heading">{a.name}</span>
                      <ReadMark a={a} state={reading[a.id]} />
                    </span>
                    <p className="text-caption font-normal text-ink-soft">
                      {a.ext.toUpperCase() || 'File'} · {mb(a.size)}{a.pages ? ` · ${a.pages} ${a.pages === 1 ? 'page' : 'pages'}` : ''} · uploaded {String(a.uploadedAt).slice(0, 10)}
                      {a.lastReadAt ? ` · last read by .0 ${String(a.lastReadAt).slice(0, 10)}` : ' · not read by .0'}
                    </p>
                  </div>
                  <PermissionToggle a={a} onChange={(p) => setPermission(a, p)} />
                </div>
                {a.message && <p className="text-caption font-normal text-ink-soft">{a.message}</p>}
                <FileKnowledge a={a} state={reading[a.id]} review={sum} />
                <div className="-mx-2 flex flex-wrap items-center gap-1 border-t border-line px-0.5 pt-2">
                  <Button pzId="define.files.open" data-pz-entity-id={a.id} variant="tertiary" size="sm" onClick={() => openViewer(a.id)}>Open</Button>
                  {a.permission === 'read' && a.readable && (
                    <Button pzId="define.files.reread" data-pz-entity-id={a.id} variant="tertiary" size="sm" icon={RefreshCw} disabled={!!reading[a.id] && !reading[a.id].error} onClick={() => readInto(a)}>Read again</Button>
                  )}
                  <Button pzId="define.files.download" data-pz-entity-id={a.id} variant="tertiary" size="sm" icon={Download} onClick={() => download(a)}>Download</Button>
                  <ConnectedInfo item={s.item} a={a} onGo={goTo} onDraft={a.permission === 'read' ? draftFrom : null} />
                  {confirm === a.id ? (
                    <span className="inline-flex flex-wrap items-center gap-1 text-caption text-ink-soft" role="alert">
                      Delete “{a.name}”? The file and its index are removed; this cannot be undone.
                      <Button pzId="define.files.delete-confirm" data-pz-entity-id={a.id} variant="destructive" size="sm" onClick={() => remove(a)}>Delete</Button>
                      <Button pzId="define.files.delete-cancel" variant="tertiary" size="sm" onClick={() => setConfirm(null)}>Keep</Button>
                    </span>
                  ) : (
                    <Button pzId="define.files.delete" data-pz-entity-id={a.id} variant="tertiary" size="sm" icon={Trash2} onClick={() => setConfirm(a.id)}>Delete</Button>
                  )}
                </div>
              </Card>
            )
          })}
        </ul>
        </div>
      )}
      {viewing && <Viewer s={s} a={viewing} passage={passage} onClose={closeViewer} onDownload={download} />}
    </Section>
    </div>
  )
}
