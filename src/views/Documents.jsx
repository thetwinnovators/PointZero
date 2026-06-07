import { useEffect, useMemo, useRef, useState } from 'react'
import { useInViewCards } from '../hooks/useInViewCards.js'
import { Link, useSearchParams } from 'react-router-dom'
import { FileText, Folder, FolderPlus, Plus, Inbox, Upload, CheckSquare, Square, X, Trash2, ChevronRight, FolderInput, Wand2, ChevronDown, MoreHorizontal, Share2 } from 'lucide-react'
import { useSeed } from '../store/useSeed.js'
import { useStore, useStoreSelector } from '../store/useStore.js'
import PasteDocumentModal from '../components/document/PasteDocumentModal.jsx'
import FolderCard from '../components/document/FolderCard.jsx'
import FileTypeChip from '../components/document/FileTypeChip.jsx'
import { useConfirm } from '../components/ui/ConfirmProvider.jsx'
import EmptyState from '../components/ui/EmptyState.jsx'
import Button from '../components/ui/Button.jsx'
import { Input, Select } from '../components/ui/Form.jsx'
import { LoadingSpinner } from '../components/ui/Loading.jsx'
import { extractDocument, ACCEPT_ATTR } from '../lib/document/extract.js'
import { normalizeMarkdown, PROCESSING_VERSION } from '../lib/document/normalizeMarkdown.js'

const PAGE_SIZE      = 24
const SHARED_DOCS_ID = 'system-shared-docs'
const SHARED_FOLDER  = { id: SHARED_DOCS_ID, name: 'Shared Documents' }

function relativeDate(iso) {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Math.floor((Date.now() - t) / 1000)
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export default function Documents() {
  const { topics: seedTopics, topicById } = useSeed()
  const {
    removeDocument, addDocument,
    addFolder, renameFolder, removeFolder, updateFolder, updateDocument,
    reprocessDocument, requestSummary,
  } = useStore()
  // Selector subscriptions — only re-render when these specific slices change,
  // so useMemo([documents]) / useMemo([folders]) stay stable across unrelated writes.
  const documents  = useStoreSelector(s => s.documents)
  const folders    = useStoreSelector(s => s.folders)
  const userTopics = useStoreSelector(s => s.userTopics)
  const confirm = useConfirm()

  const [showPaste, setShowPaste] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [filterTopic, setFilterTopic] = useState('')
  const [filterSource, setFilterSource] = useState('')
  const [page, setPage] = useState(1)
  const bulkInputRef = useRef(null)
  const [bulkStatus, setBulkStatus] = useState(null) // { ok, skipped, failures: string[] }
  // Bulk-select mode: checkboxes on each card; bulk delete from header.
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [searchParams, setSearchParams] = useSearchParams()
  const activeFolderId = searchParams.get('folder') || null
  function setActiveFolderId(id) {
    if (id) setSearchParams({ folder: id }, { replace: true })
    else setSearchParams({}, { replace: true })
  }
  const [showMoveMenu, setShowMoveMenu] = useState(false)
  const moveMenuRef = useRef(null)
  const moveBtnRef = useRef(null)
  const [renamingFolderId, setRenamingFolderId] = useState(null)
  const [addMenuOpen,      setAddMenuOpen     ] = useState(false)
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false)
  const draggedDocId = useRef(null)
  const docsRef = useRef(null)
  useInViewCards(docsRef)

  function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function exitSelectMode() {
    setSelectMode(false)
    setSelectedIds(new Set())
    setShowMoveMenu(false)
  }

  function bulkMove(targetFolderId) {
    const ids = [...selectedIds]
    if (ids.length === 0) return
    ids.forEach((id) => updateDocument(id, { folderId: targetFolderId || null }))
    setShowMoveMenu(false)
    exitSelectMode()
  }

  // Close move-menu when clicking outside it
  useEffect(() => {
    if (!showMoveMenu) return
    function onPointerDown(e) {
      if (
        moveMenuRef.current?.contains(e.target) ||
        moveBtnRef.current?.contains(e.target)
      ) return
      setShowMoveMenu(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [showMoveMenu])

  // Close add/overflow menus on outside click
  useEffect(() => {
    if (!addMenuOpen && !overflowMenuOpen) return
    function handler(e) {
      if (!e.target.closest('[data-menu-container]')) {
        setAddMenuOpen(false)
        setOverflowMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [addMenuOpen, overflowMenuOpen])

  async function askBulkDelete() {
    const ids = [...selectedIds]
    if (ids.length === 0) return
    const ok = await confirm({
      title: `Delete ${ids.length} document${ids.length === 1 ? '' : 's'}?`,
      message: 'This deletes the selected documents and their content. Topic links and any future citations are removed.',
      confirmLabel: `Delete ${ids.length}`,
      danger: true,
    })
    if (!ok) return
    ids.forEach((id) => removeDocument(id))
    exitSelectMode()
  }

  // Reset to first page whenever the filtered set changes shape.
  useEffect(() => { setPage(1) }, [filterText, filterTopic, filterSource, activeFolderId])

  // Bulk file ingest. Dispatches to format-specific extractors (txt, md, pdf,
  // docx, xls/xlsx, pptx, eml) and creates one Document per file with the
  // extracted plain text. Failures (unsupported format, empty, parse error)
  // are surfaced in the status banner with a short reason.
  async function onBulkPicked(e) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return

    let ok = 0
    const failures = []
    for (const f of files) {
      const result = await extractDocument(f)
      if (result.error) {
        failures.push(`${f.name} — ${result.error}`)
        continue
      }
      let normalizedMarkdown = null
      let processingStatus = 'failed'
      let processingError = null
      try {
        normalizedMarkdown = normalizeMarkdown(result.text, f.type || '')
        processingStatus = 'processed'
      } catch (err) {
        processingError = err?.message || 'Normalization failed'
      }

      const meta = addDocument({
        title: f.name.replace(/\.[^.]+$/, '').slice(0, 80),
        plainText: result.text,
        sourceType: 'upload',
        fileName: f.name,
        mimeType: f.type || null,
        normalizedMarkdown,
        processingStatus,
        processingError,
        processingVersion: PROCESSING_VERSION,
        // originalUrl is a session-scoped blob URL (valid until page reload).
        // kind identifies the format so the viewer can choose native rendering.
        originalUrl: result.originalUrl ?? null,
        kind:        result.kind ?? null,
      })
      if (meta?.id) {
        ok += 1
        requestSummary(meta.id)
      }
    }
    setBulkStatus({ ok, skipped: failures.length, failures })
    // Auto-clear status after 8s so the banner doesn't linger forever.
    setTimeout(() => setBulkStatus((cur) => (cur && cur.ok === ok && cur.skipped === failures.length ? null : cur)), 8000)
  }

  function topicNameFor(id) {
    return topicById(id)?.name || userTopics[id]?.name || null
  }

  async function askRemove(doc) {
    const ok = await confirm({
      title: `Delete "${doc.title}"?`,
      message: 'This deletes the document and its content. Topic links and any future citations are removed.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) removeDocument(doc.id)
  }

  const [formatAllProgress, setFormatAllProgress] = useState(null) // null | { current, total, done }

  async function formatAllDocuments() {
    const toProcess = Object.values(documents || {}).filter(
      (d) => d.processingStatus !== 'processed' || d.processingVersion !== PROCESSING_VERSION
    )
    if (toProcess.length === 0) {
      setFormatAllProgress({ current: 0, total: 0, done: true })
      setTimeout(() => setFormatAllProgress(null), 3000)
      return
    }
    setFormatAllProgress({ current: 0, total: toProcess.length, done: false })
    for (let i = 0; i < toProcess.length; i++) {
      const doc = toProcess[i]
      setFormatAllProgress({ current: i + 1, total: toProcess.length, done: false })
      updateDocument(doc.id, { processingStatus: 'reprocessing' })
      await reprocessDocument(doc.id)
    }
    setFormatAllProgress({ current: toProcess.length, total: toProcess.length, done: true })
    setTimeout(() => setFormatAllProgress(null), 4000)
  }

  const allFolders = useMemo(() =>
    Object.values(folders || {}).sort((a, b) => a.name.localeCompare(b.name)),
  [folders])

  const regularFolders = useMemo(() => allFolders.filter(f => f.name !== 'AI Memory'), [allFolders])
  const systemFolders  = useMemo(() => allFolders.filter(f => f.name === 'AI Memory'), [allFolders])

  const docCountFor = useMemo(() => {
    const counts = {}
    for (const doc of Object.values(documents || {})) {
      if (doc.folderId) counts[doc.folderId] = (counts[doc.folderId] || 0) + 1
    }
    return counts
  }, [documents])

  // Most-recently updated document per folder, for the "added X ago" label
  const lastDocAtFor = useMemo(() => {
    const dates = {}
    for (const doc of Object.values(documents || {})) {
      if (!doc.folderId) continue
      const ts = doc.updatedAt || doc.createdAt
      if (ts && (!dates[doc.folderId] || ts > dates[doc.folderId])) {
        dates[doc.folderId] = ts
      }
    }
    return dates
  }, [documents])

  async function askRemoveFolder(folder) {
    const count = docCountFor[folder.id] || 0
    const ok = await confirm({
      title: `Delete folder "${folder.name}"?`,
      message: count > 0
        ? `This deletes the folder. The ${count} document${count === 1 ? '' : 's'} inside will move to unfiled.`
        : 'This deletes the empty folder.',
      confirmLabel: 'Delete folder',
      danger: true,
    })
    if (ok) {
      removeFolder(folder.id)
      if (activeFolderId === folder.id) setActiveFolderId(null)
    }
  }

  function handleDragOver(e) {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }

  function handleDrop(e, folderId) {
    e.preventDefault()
    const docId = e.dataTransfer.getData('docId') || draggedDocId.current
    if (docId) updateDocument(docId, { folderId })
    draggedDocId.current = null
  }

  const allDocs = useMemo(() =>
    Object.values(documents || {}).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
  [documents])

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    return allDocs.filter((d) => {
      if (activeFolderId) {
        if (d.folderId !== activeFolderId) return false
      } else {
        if (d.folderId) return false
      }
      if (filterTopic && !(d.topics || []).includes(filterTopic)) return false
      if (filterSource && d.sourceType !== filterSource) return false
      if (q) {
        const hay = `${d.title || ''} ${d.excerpt || ''} ${(d.tags || []).join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allDocs, filterText, filterTopic, filterSource, activeFolderId])

  const visible = filtered.slice(0, page * PAGE_SIZE)
  const hasMore = visible.length < filtered.length

  const allTopics = useMemo(() => [
    ...seedTopics.map((t) => ({ id: t.id, name: t.name, isUser: false })),
    ...Object.values(userTopics).map((t) => ({ id: t.id, name: t.name, isUser: true })),
  ], [seedTopics, userTopics])

  return (
    <div className="p-6" data-fm-feature="documents-upload">
      <header className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <FileText size={20} className="text-[color:var(--color-topic)]" /> My Documents
          </h1>
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">
            Long-form notes, chat dumps, and articles you want FlowAgent to remember.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {selectMode ? (
            <>
              <span className="text-[11px] text-[color:var(--color-text-tertiary)] mr-1">
                {selectedIds.size} selected
              </span>
              <Button
                size="sm"
                icon={CheckSquare}
                onClick={() => {
                  const allSelected = visible.every((d) => selectedIds.has(d.id))
                  setSelectedIds((prev) => {
                    const next = new Set(prev)
                    if (allSelected) visible.forEach((d) => next.delete(d.id))
                    else visible.forEach((d) => next.add(d.id))
                    return next
                  })
                }}
              >
                Select visible
              </Button>
              <div className="relative">
                <Button
                  ref={moveBtnRef}
                  size="sm"
                  icon={FolderInput}
                  onClick={() => setShowMoveMenu((v) => !v)}
                  disabled={selectedIds.size === 0}
                  title="Move selected documents to a folder"
                >
                  Move to…
                </Button>
                {showMoveMenu ? (
                  <div
                    ref={moveMenuRef}
                    className="glass-panel-strong absolute right-0 top-full mt-1 z-50 w-52 overflow-hidden"
                  >
                    <div className="py-1">
                      <p className="text-[10px] uppercase tracking-wide text-white/40 font-medium px-3 pt-2 pb-1">
                        Move {selectedIds.size} doc{selectedIds.size === 1 ? '' : 's'} to
                      </p>
                      <button
                        onClick={() => bulkMove(null)}
                        className="w-full text-left px-3 py-2 text-sm text-white/80 hover:bg-white/[0.07] flex items-center gap-2"
                      >
                        <Inbox size={13} className="text-white/40 flex-shrink-0" /> Unfiled (root)
                      </button>
                      {allFolders.filter(f => f.name !== 'AI Memory').map((folder) => (
                        <button
                          key={folder.id}
                          onClick={() => bulkMove(folder.id)}
                          className="w-full text-left px-3 py-2 text-sm text-white/80 hover:bg-white/[0.07] flex items-center gap-2"
                        >
                          <Folder size={13} className="text-white/40 flex-shrink-0" /> {folder.name}
                        </button>
                      ))}
                      {allFolders.filter(f => f.name !== 'AI Memory').length === 0 ? (
                        <p className="text-[11px] text-white/30 px-3 pb-2">No folders yet — create one first.</p>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                onClick={askBulkDelete}
                disabled={selectedIds.size === 0}
              >
                Delete {selectedIds.size > 0 ? selectedIds.size : ''}
              </Button>
              <Button size="sm" icon={X} onClick={exitSelectMode}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              {/* Hidden file input — still needed */}
              <input
                ref={bulkInputRef}
                type="file"
                accept={ACCEPT_ATTR}
                multiple
                className="hidden"
                onChange={onBulkPicked}
              />

              {/* New Folder button */}
              <Button
                size="sm"
                icon={FolderPlus}
                onClick={() => {
                  const f = addFolder('New Folder')
                  setRenamingFolderId(f.id)
                }}
                title="Create a new folder"
              >
                New Folder
              </Button>

              {/* Add documents dropdown */}
              <div className="relative" data-menu-container>
                <Button
                  variant="primary"
                  size="sm"
                  icon={Plus}
                  onClick={() => { setAddMenuOpen(o => !o); setOverflowMenuOpen(false) }}
                  title="Upload or paste a document"
                >
                  Add documents <ChevronDown size={11} className="opacity-60 ml-0.5" />
                </Button>
                {addMenuOpen && (
                  <div
                    className="glass-panel-strong absolute right-0 top-full mt-1 z-50 w-48 overflow-hidden py-1"
                    onClick={() => setAddMenuOpen(false)}
                  >
                    <button
                      onClick={() => bulkInputRef.current?.click()}
                      className="flex items-center gap-2.5 w-full px-3 py-2 text-[13px] text-white/80 hover:bg-white/[0.06] transition-colors"
                    >
                      <Upload size={13} className="text-white/50 flex-shrink-0" /> Upload file(s)
                    </button>
                    <button
                      onClick={() => setShowPaste(true)}
                      className="flex items-center gap-2.5 w-full px-3 py-2 text-[13px] text-white/80 hover:bg-white/[0.06] transition-colors"
                    >
                      <FileText size={13} className="text-white/50 flex-shrink-0" /> New from text
                    </button>
                  </div>
                )}
              </div>

              {/* Overflow menu — Format All + Select */}
              <div className="relative" data-menu-container>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={MoreHorizontal}
                  onClick={() => { setOverflowMenuOpen(o => !o); setAddMenuOpen(false) }}
                  title="More actions"
                />
                {overflowMenuOpen && (
                  <div
                    className="glass-panel-strong absolute right-0 top-full mt-1 z-50 w-48 overflow-hidden py-1"
                    onClick={() => setOverflowMenuOpen(false)}
                  >
                    <button
                      onClick={formatAllDocuments}
                      disabled={!!formatAllProgress && !formatAllProgress.done}
                      className="flex items-center gap-2.5 w-full px-3 py-2 text-[13px] text-white/80 hover:bg-white/[0.06] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {formatAllProgress && !formatAllProgress.done ? (
                        <><LoadingSpinner size="sm" className="flex-shrink-0" /> {formatAllProgress.current}/{formatAllProgress.total}</>
                      ) : (
                        <><Wand2 size={13} className="text-white/50 flex-shrink-0" /> Format All</>
                      )}
                    </button>
                    <button
                      onClick={() => setSelectMode(true)}
                      disabled={allDocs.length === 0}
                      className="flex items-center gap-2.5 w-full px-3 py-2 text-[13px] text-white/80 hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                    >
                      <CheckSquare size={13} className="text-white/50 flex-shrink-0" /> Select
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      {bulkStatus ? (
        <div
          className="mb-4 px-3 py-2 rounded-lg border text-[12px]"
          style={
            bulkStatus.skipped === 0
              ? { borderColor: 'var(--color-success-border)', background: 'var(--color-success-bg)', color: 'var(--color-success)' }
              : { borderColor: 'var(--color-warning-border)', background: 'var(--color-warning-bg)', color: 'var(--color-warning)' }
          }
        >
          Uploaded {bulkStatus.ok} document{bulkStatus.ok === 1 ? '' : 's'}
          {bulkStatus.skipped > 0 ? `, skipped ${bulkStatus.skipped}` : ''}.
          {bulkStatus.failures.length > 0 ? (
            <span className="block text-[11px] mt-1 text-[color:var(--color-text-tertiary)] truncate">
              Skipped: {bulkStatus.failures.slice(0, 5).join(', ')}{bulkStatus.failures.length > 5 ? ` (+${bulkStatus.failures.length - 5} more)` : ''}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Filter bar */}
      <div className="p-3 mb-6 flex items-center gap-3 flex-wrap">
        <Input
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Search title, excerpt, tags…"
          className="text-sm flex-1 min-w-[200px] max-w-[360px]"
        />
        <Select
          value={filterTopic}
          onChange={(e) => setFilterTopic(e.target.value)}
          className="text-sm"
        >
          <option value="">All topics</option>
          {allTopics.map((t) => (
            <option key={t.id} value={t.id}>{t.name}{t.isUser ? ' (saved)' : ''}</option>
          ))}
        </Select>
        <Select
          value={filterSource}
          onChange={(e) => setFilterSource(e.target.value)}
          className="text-sm"
        >
          <option value="">All sources</option>
          <option value="pasted">Pasted</option>
          <option value="upload">Upload</option>
          <option value="saved-url">Saved URL</option>
        </Select>
        <span className="text-[11px] text-[color:var(--color-text-tertiary)] ml-auto">
          {filtered.length} of {activeFolderId ? (docCountFor[activeFolderId] || 0) : allDocs.length}
        </span>
      </div>

      {activeFolderId ? (
        <div className="mb-4 flex items-center gap-1.5 text-sm">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setActiveFolderId(null)}
            className="text-[color:var(--color-topic)] px-0"
          >
            Documents
          </Button>
          <ChevronRight size={13} className="text-white/30" />
          <span className="font-medium text-white/80">
            {activeFolderId === SHARED_DOCS_ID
              ? 'Shared Documents'
              : (folders || {})[activeFolderId]?.name || 'Folder'}
          </span>
        </div>
      ) : null}

      {/* System folders — Shared Documents (always pinned) + AI Memory (if present).
          Rendered at root regardless of the empty state so the default folders are
          always visible, even before any document or folder exists. */}
      {!activeFolderId ? (
        <div className="mb-5 pb-5 border-b border-white/[0.06]">
          <p className="text-[11px] uppercase tracking-wide text-[color:var(--color-text-tertiary)] font-medium mb-3">
            System
          </p>
          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: 'repeat(auto-fill, 200px)' }}
          >
            {systemFolders.map((folder) => (
              <FolderCard
                key={folder.id}
                folder={folder}
                docCount={docCountFor[folder.id] || 0}
                lastDocAt={lastDocAtFor[folder.id]}
                isRenaming={false}
                onRenameStart={() => {}}
                onRenameCommit={() => {}}
                onDelete={() => {}}
                onClick={() => { setActiveFolderId(folder.id); setPage(1) }}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, folder.id)}
              />
            ))}
            {/* Shared Documents — static folder for bro's FlowAgent documents */}
            <FolderCard
              folder={SHARED_FOLDER}
              docCount={docCountFor[SHARED_DOCS_ID] || 0}
              lastDocAt={lastDocAtFor[SHARED_DOCS_ID]}
              isRenaming={false}
              onRenameStart={() => {}}
              onRenameCommit={() => {}}
              onDelete={() => {}}
              onClick={() => { setActiveFolderId(SHARED_DOCS_ID); setPage(1) }}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, SHARED_DOCS_ID)}
            />
          </div>
        </div>
      ) : null}

      {filtered.length === 0 && (activeFolderId ? true : allFolders.length === 0) ? (
        <EmptyState
          icon={Inbox}
          title={allDocs.length === 0 ? 'No documents yet' : activeFolderId ? 'Folder is empty' : 'Nothing matches'}
          body={allDocs.length === 0
            ? 'Paste a chat transcript or a long note to get started. AI summaries land in Phase 2.'
            : activeFolderId
              ? 'Drag documents here from the root view, or upload new files.'
              : 'Loosen the filters above.'}
          action={allDocs.length === 0 ? (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                icon={Upload}
                onClick={() => bulkInputRef.current?.click()}
              >
                Upload file(s)
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={Plus}
                onClick={() => setShowPaste(true)}
              >
                New from text
              </Button>
            </div>
          ) : null}
        />
      ) : (
        <>
        <div
          ref={docsRef}
          className="grid gap-3"
          style={{ gridTemplateColumns: 'repeat(auto-fill, 190px)' }}
        >
          {/* Regular folder cards — only shown in root view */}
          {!activeFolderId ? regularFolders.map((folder, i) => (
            <div key={folder.id} className="fm-fade-up" style={{ '--fm-delay': `${i * 35}ms` }}>
              <FolderCard
                folder={folder}
                docCount={docCountFor[folder.id] || 0}
                lastDocAt={lastDocAtFor[folder.id]}
                isRenaming={renamingFolderId === folder.id}
                onRenameStart={(id) => setRenamingFolderId(id)}
                onRenameCommit={(id, name) => {
                  if (id && name) renameFolder(id, name)
                  setRenamingFolderId(null)
                }}
                onDelete={askRemoveFolder}
                onToggleShare={(f) => updateFolder(f.id, { shared: !f.shared })}
                onClick={() => { setActiveFolderId(folder.id); setPage(1) }}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, folder.id)}
              />
            </div>
          )) : null}

          {/* Document cards */}
          {visible.map((d, i) => {
            const topicNames = (d.topics || []).map(topicNameFor).filter(Boolean)
            const isSelected = selectMode && selectedIds.has(d.id)

            const body = (
              <>
                {/* ── Thumbnail preview — edge-to-edge (negative margins cancel the p-5 wrapper) ── */}
                <div
                  className="-mx-5 -mt-5 relative overflow-hidden"
                  style={{ height: 160, background: '#fff', borderBottom: '1px solid #e2e8f0' }}
                >
                  {/* File type chip + date */}
                  <div className="relative z-10 flex items-center justify-between px-3 pt-3">
                    <FileTypeChip sourceType={d.sourceType} fileName={d.fileName} />
                    <span className="text-[10px] text-gray-400 flex-shrink-0 tabular-nums">
                      {relativeDate(d.updatedAt || d.createdAt)}
                    </span>
                  </div>

                  {/* Title — below the file type chip */}
                  <div className="px-3 pt-2">
                    <h3 className="text-[13px] font-semibold leading-snug line-clamp-2 text-gray-900">
                      {d.title}
                    </h3>
                  </div>

                  {/* Simulated page lines — represent document body text */}
                  <div className="px-3 mt-3 flex flex-col gap-[5px]">
                    {[1, 0.87, 1, 0.73, 0.94, 0.61, 1, 0.79].map((w, idx) => (
                      <div
                        key={idx}
                        className="rounded-full bg-gray-200"
                        style={{ height: 5, width: `${w * 100}%` }}
                      />
                    ))}
                  </div>
                </div>

                {/* File name caption below the preview */}
                <p
                  className="mt-3 text-[10px] font-mono text-gray-400 truncate"
                  title={d.fileName || d.title}
                >
                  {d.fileName || d.title}
                </p>
              </>
            )

            return (
              <article
                key={d.id}
                data-fm-entity="document"
                data-fm-entity-id={d.id}
                data-fm-entity-label={d.title}
                draggable={!selectMode && !activeFolderId}
                onDragStart={(!selectMode && !activeFolderId) ? (e) => {
                  draggedDocId.current = d.id
                  e.dataTransfer.setData('docId', d.id)
                  e.dataTransfer.effectAllowed = 'move'
                } : undefined}
                style={{ '--fm-delay': `${i * 35}ms` }}
                className={`canvas-card rounded-lg overflow-hidden border transition-colors flex flex-col group shadow-sm relative ${
                  isSelected
                    ? 'border-teal-400 ring-2 ring-teal-400/40 bg-slate-50'
                    : selectMode
                      ? 'border-black/10 bg-slate-100 hover:bg-teal-50 hover:outline-2 hover:outline-teal-400'
                      : 'border-black/10 bg-slate-100 hover:bg-slate-200'
                }`}
              >
                {selectMode ? (
                  <span className="absolute top-2 right-2 z-10 pointer-events-none">
                    {isSelected ? (
                      <CheckSquare size={18} className="text-teal-500" />
                    ) : (
                      <Square size={18} className="text-gray-400" />
                    )}
                  </span>
                ) : null}
                {selectMode ? (
                  <button
                    type="button"
                    onClick={() => toggleSelect(d.id)}
                    aria-pressed={isSelected}
                    className="block p-5 flex-1 text-left w-full focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent-primary)] focus-visible:outline-none"
                  >
                    {body}
                  </button>
                ) : (
                  <Link to={`/documents/${d.id}`} className="block p-5 flex-1">
                    {body}
                  </Link>
                )}
                <div className="px-3 pb-2.5 flex items-center justify-between text-[10px] text-gray-400">
                  <span>{(d.wordCount || 0).toLocaleString()} words</span>
                  {selectMode ? null : (
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      {activeFolderId ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => updateDocument(d.id, { folderId: null })}
                          title="Remove from folder"
                          className="text-gray-400 hover:text-gray-600 text-[10px]"
                        >
                          Eject
                        </Button>
                      ) : null}
                      {activeFolderId !== SHARED_DOCS_ID && (
                        d.folderId === SHARED_DOCS_ID ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => updateDocument(d.id, { folderId: null })}
                            title="Remove from Shared Documents"
                            className="text-[10px] text-[color:var(--color-accent-primary)]"
                          >
                            Unshare
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => updateDocument(d.id, { folderId: SHARED_DOCS_ID })}
                            title="Share with Bro"
                            className="text-[10px] flex items-center gap-0.5"
                          >
                            <Share2 className="w-3 h-3" />Share
                          </Button>
                        )
                      )}
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => askRemove(d)}
                        className="text-[10px]"
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>

        <div className="text-center pt-6">
          {hasMore ? (
            <Button onClick={() => setPage((p) => p + 1)}>
              Load more <span className="text-[11px] text-[color:var(--color-text-tertiary)] ml-1">{visible.length} of {filtered.length}</span>
            </Button>
          ) : filtered.length > PAGE_SIZE ? (
            <p className="text-[11px] text-[color:var(--color-text-tertiary)]">All {filtered.length} documents loaded.</p>
          ) : null}
        </div>
        </>
      )}

      <PasteDocumentModal
        open={showPaste}
        onClose={() => setShowPaste(false)}
      />
    </div>
  )
}
