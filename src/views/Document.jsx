import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import Breadcrumb from '../components/ui/Breadcrumb.jsx'
import { ChevronDown, Sparkles, Trash2, Save, Pencil, Plus, RefreshCw, Copy, Check, Download, Wand2, FileCode2, AlertCircle } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import { Input } from '../components/ui/Form.jsx'
import { LoadingSpinner } from '../components/ui/Loading.jsx'
import { useSeed } from '../store/useSeed.js'
import { useStoreSelector, useStoreActions, isDaemonKnowledgeActive, hydrateDocumentContent } from '../store/useStore.js'
import { fetchDocument } from '../store/knowledgeStorage.js'
import { useConfirm } from '../components/ui/ConfirmProvider.jsx'
import { OLLAMA_CONFIG } from '../lib/llm/ollamaConfig.js'
import { generateResponse } from '../lib/llm/ollama.js'
import FileTypeChip from '../components/document/FileTypeChip.jsx'
import MarkdownViewer from '../components/document/MarkdownViewer.jsx'
import { PROCESSING_VERSION } from '../lib/document/normalizeMarkdown.js'
import { usePublishFocus, usePublishViewState } from '../context/RouteContextProvider.jsx'

function formatDate(iso) {
  if (!iso) return ''
  try { return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) } catch { return iso }
}

export default function Document() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { topics: seedTopics, topicById } = useSeed()
  const userTopics         = useStoreSelector(s => s.userTopics)
  const folders            = useStoreSelector(s => s.folders)
  // Subscription-only selectors: not used by name, but keep this component
  // subscribed so documentById/documentContentById (which read memoryState
  // directly) return fresh data whenever documents or their contents change.
  const _documents         = useStoreSelector(s => s.documents)
  const _documentContents  = useStoreSelector(s => s.documentContents)
  const { documentById, documentContentById, updateDocument, removeDocument, reprocessDocument, requestSummary } = useStoreActions()
  const confirm = useConfirm()

  const meta = documentById(id)
  const content = documentContentById(id)

  usePublishFocus({
    type: 'document',
    id: meta?.id ?? id ?? null,
    label: meta?.title ?? null,
    snippet: (content?.plainText ?? '').slice(0, 200) || null,
  }, [meta?.id, meta?.title])

  usePublishViewState({
    wordCount: content?.plainText ? Math.round(content.plainText.split(/\s+/).length) : 0,
  }, [meta?.id])

  const [copied, setCopied] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [tagsInput, setTagsInput] = useState('')
  const [tagsTouched, setTagsTouched] = useState(false)
  const [autoSelecting, setAutoSelecting] = useState(false)
  const [autoSelectResult, setAutoSelectResult] = useState(null) // null | number
  const [topicsExpanded, setTopicsExpanded] = useState(true)

  // Sync drafts when the underlying doc changes
  useEffect(() => {
    setTitleDraft(meta?.title || '')
    setTagsInput((meta?.tags || []).join(', '))
    setTagsTouched(false)
  }, [meta?.id, meta?.title]) // eslint-disable-line react-hooks/exhaustive-deps

  // Daemon list rows are light (no body). If the store's copy lacks content —
  // e.g. localStorage quota-dropped it — fetch the full document from the
  // daemon knowledge store and hydrate it back in. Store copy wins when present.
  const hasContent = Boolean(content?.plainText)
  useEffect(() => {
    if (!id || hasContent || !isDaemonKnowledgeActive()) return
    let alive = true
    fetchDocument(id).then((doc) => {
      if (alive && doc?.content) hydrateDocumentContent(id, doc.content)
    })
    return () => { alive = false }
  }, [id, hasContent])

  // Persist tags after a short idle (avoids a save per keystroke)
  const tagDebounceRef = useRef(null)
  useEffect(() => {
    if (!tagsTouched || !meta) return
    clearTimeout(tagDebounceRef.current)
    tagDebounceRef.current = setTimeout(() => {
      const tags = tagsInput.split(',').map((t) => t.trim()).filter(Boolean)
      updateDocument(meta.id, { tags })
    }, 600)
    return () => clearTimeout(tagDebounceRef.current)
  }, [tagsInput, tagsTouched, meta, updateDocument])

  const allTopics = useMemo(() => [
    ...seedTopics.map((t) => ({ id: t.id, name: t.name, isUser: false })),
    ...Object.values(userTopics).map((t) => ({ id: t.id, name: t.name, isUser: true })),
  ], [seedTopics, userTopics])

  if (!meta) {
    return (
      <div className="p-6">
        <div className="mb-4">
          <Breadcrumb items={[{ label: 'My Documents', to: '/documents' }, { label: 'Not found', current: true }]} />
        </div>
        <h1 className="text-2xl font-semibold mt-4">Document not found</h1>
      </div>
    )
  }

  function commitTitle() {
    const next = titleDraft.trim()
    if (!next) { setTitleDraft(meta.title); setEditingTitle(false); return }
    if (next !== meta.title) updateDocument(meta.id, { title: next })
    setEditingTitle(false)
  }

  function toggleTopic(topicId) {
    const has = (meta.topics || []).includes(topicId)
    const next = has
      ? (meta.topics || []).filter((t) => t !== topicId)
      : [...(meta.topics || []), topicId]
    updateDocument(meta.id, { topics: next })
  }

  async function askDelete() {
    const ok = await confirm({
      title: `Delete "${meta.title}"?`,
      message: 'This deletes the document and its content. Topic links and any future citations are removed.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) {
      removeDocument(meta.id)
      navigate('/documents')
    }
  }

  // Auto-select topics using Ollama. Sends document context + full topic list to
  // the local LLM and asks it to return only the names of relevant topics.
  // Falls back gracefully if Ollama is off or unavailable.
  async function autoSelectTopics() {
    if (autoSelecting) return
    setAutoSelecting(true)
    setAutoSelectResult(null)

    const unlinked = allTopics.filter((t) => !(meta.topics || []).includes(t.id))
    if (unlinked.length === 0) {
      setAutoSelecting(false)
      setAutoSelectResult(0)
      setTimeout(() => setAutoSelectResult(null), 2500)
      return
    }

    // Build a compact document snapshot for the prompt
    const docSnap = [
      `Title: ${meta.title || '(untitled)'}`,
      meta.summary ? `Summary: ${meta.summary}` : meta.excerpt ? `Excerpt: ${meta.excerpt}` : '',
      (meta.tags || []).length ? `Tags: ${meta.tags.join(', ')}` : '',
      content?.plainText ? `Content (excerpt): ${content.plainText.slice(0, 1200)}` : '',
    ].filter(Boolean).join('\n')

    const topicList = unlinked.map((t) => t.name).join(', ')

    const prompt =
      `You are a document tagging assistant. Given the document below, select which topics from the provided list are genuinely relevant to its content.\n\n` +
      `Rules:\n` +
      `- Only select topics that are clearly discussed or directly relevant to the document.\n` +
      `- Do NOT select topics that are only tangentially related or merely share a word.\n` +
      `- Return ONLY a comma-separated list of exact topic names from the list. Nothing else — no explanation, no numbers, no punctuation other than commas.\n` +
      `- If nothing is relevant, return the single word: NONE\n\n` +
      `DOCUMENT:\n${docSnap}\n\n` +
      `AVAILABLE TOPICS:\n${topicList}\n\n` +
      `RELEVANT TOPICS:`

    let newIds = []

    if (OLLAMA_CONFIG.enabled) {
      const response = await generateResponse(prompt, { temperature: 0.1 })
      if (response && response.trim().toUpperCase() !== 'NONE') {
        // Normalise: lower-case, trim each name, then match back to topic IDs
        const returned = response.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
        const nameMap = new Map(unlinked.map((t) => [t.name.toLowerCase(), t.id]))
        for (const name of returned) {
          const id = nameMap.get(name)
          if (id) newIds.push(id)
        }
      }
    }

    if (newIds.length > 0) {
      updateDocument(meta.id, { topics: [...(meta.topics || []), ...newIds] })
    }
    setAutoSelecting(false)
    setAutoSelectResult(newIds.length)
    setTimeout(() => setAutoSelectResult(null), 3000)
  }

  const linkedTopicIds = new Set(meta.topics || [])
  const versionOutdated = meta.processingStatus === 'processed' &&
    meta.processingVersion && meta.processingVersion !== PROCESSING_VERSION

  return (
    <div className="p-6">
      {/* Breadcrumb navigation */}
      <div className="mb-4">
        <Breadcrumb
          items={[
            { label: 'My Documents', to: '/documents' },
            ...(meta.folderId && folders?.[meta.folderId]
              ? [{ label: folders[meta.folderId].name, to: `/documents?folder=${meta.folderId}` }]
              : []),
            { label: meta.title, current: true },
          ]}
        />
      </div>

      <header className="glass-panel p-6 mb-6">
        <div className="flex items-center gap-2 mb-3">
          <FileTypeChip sourceType={meta.sourceType} fileName={meta.fileName} />
          {meta.fileName ? (
            <span className="text-[11px] text-[color:var(--color-text-tertiary)] font-mono truncate" title={meta.fileName}>
              {meta.fileName}
            </span>
          ) : null}
          <span className="text-[11px] text-[color:var(--color-text-tertiary)]">
            {meta.fileName ? '· ' : ''}{meta.wordCount || 0} words · created {formatDate(meta.createdAt)}
            {meta.updatedAt && meta.updatedAt !== meta.createdAt ? ` · updated ${formatDate(meta.updatedAt)}` : ''}
          </span>
        </div>

        {editingTitle ? (
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => { if (e.key === 'Enter') commitTitle(); if (e.key === 'Escape') { setTitleDraft(meta.title); setEditingTitle(false) } }}
              className="flex-1 text-2xl font-semibold tracking-tight"
            />
            <Button size="sm" icon={Save} onClick={commitTitle}>
              Save
            </Button>
          </div>
        ) : (
          <div className="flex items-start gap-2">
            <h1 className="text-3xl font-semibold tracking-tight flex-1">{meta.title}</h1>
            <div className="flex items-center gap-1 flex-shrink-0 mt-1">
              <Button
                variant="ghost"
                size="sm"
                icon={Pencil}
                onClick={() => setEditingTitle(true)}
                aria-label="Edit title"
                title="Edit title"
              />
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                onClick={askDelete}
                aria-label="Delete document"
                title="Delete document"
              />
            </div>
          </div>
        )}

        <div className="mt-4">
          <div className="flex items-center justify-between mb-2">
            <button
              onClick={() => setTopicsExpanded((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-[color:var(--color-text-tertiary)] font-medium hover:text-white/70 transition-colors"
            >
              <ChevronDown
                size={12}
                className="transition-transform duration-200"
                style={{ transform: topicsExpanded ? 'rotate(0deg)' : 'rotate(-90deg)' }}
              />
              Topics
            </button>
            {allTopics.length > 0 ? (
              <button
                onClick={autoSelectTopics}
                disabled={autoSelecting || !OLLAMA_CONFIG.enabled}
                className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border transition-colors disabled:cursor-not-allowed ${
                  autoSelecting
                    ? 'border-white/10 text-white/30'
                    : autoSelectResult === null
                    ? 'border-[color:var(--color-border-subtle)] text-[color:var(--color-text-tertiary)] hover:text-white hover:border-white/20'
                    : autoSelectResult > 0
                    ? 'border-teal-400/30 text-teal-400 bg-teal-400/5'
                    : 'border-white/10 text-white/30'
                }`}
                title={
                  !OLLAMA_CONFIG.enabled
                    ? 'Enable Ollama in the gear menu to use AI topic selection'
                    : 'Auto-match topics using AI'
                }
              >
                {autoSelecting ? (
                  <><LoadingSpinner size="sm" /> Thinking…</>
                ) : autoSelectResult === null ? (
                  <><Wand2 size={10} /> Auto-select</>
                ) : autoSelectResult > 0 ? (
                  <><Check size={10} /> {autoSelectResult} added</>
                ) : (
                  <><Check size={10} /> No matches</>
                )}
              </button>
            ) : null}
          </div>
          {topicsExpanded && (
            <div className="flex flex-wrap gap-1.5">
              {allTopics.map((t) => {
                const on = linkedTopicIds.has(t.id)
                return (
                  <button aria-label="Toggle topic"
                    key={t.id}
                    onClick={() => toggleTopic(t.id)}
                    className={`text-[11px] uppercase tracking-wide font-medium px-2 py-0.5 rounded border transition-colors ${
                      on
                        ? 'text-[color:var(--color-topic)] border-[color:var(--color-topic)]/40 bg-[color:var(--color-topic)]/10'
                        : 'text-[color:var(--color-text-secondary)] border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] hover:bg-[color:var(--color-bg-glass-strong)]'
                    }`}
                  >
                    {on ? null : <Plus size={10} className="inline mr-0.5" />}
                    {t.name}{t.isUser ? ' · saved' : ''}
                  </button>
                )
              })}
              {allTopics.length === 0 ? (
                <span className="text-[11px] text-[color:var(--color-text-tertiary)]">
                  No topics yet. Save a search or follow a seed topic.
                </span>
              ) : null}
            </div>
          )}
        </div>

        <div className="mt-4">
          <label htmlFor="doc-tags" className="block text-[11px] uppercase tracking-wide text-[color:var(--color-text-tertiary)] font-medium mb-2">
            Tags <span className="text-[color:var(--color-text-tertiary)] normal-case ml-1">(comma-separated)</span>
          </label>
          <Input
            id="doc-tags"
            value={tagsInput}
            onChange={(e) => { setTagsInput(e.target.value); setTagsTouched(true) }}
            placeholder="research, notes, claude"
            className="text-sm"
          />
        </div>
      </header>

      {/* Summary — generated via Ollama when enabled, falls back to excerpt otherwise */}
      <section className="glass-panel p-5 mb-6">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <Sparkles size={14} className="text-[color:var(--color-text-tertiary)]" />
            <h2 className="text-[11px] uppercase tracking-wide text-[color:var(--color-text-tertiary)] font-medium">Summary</h2>
            {meta.summaryStatus === 'pending' ? (
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-[color:var(--color-text-tertiary)]">
                <LoadingSpinner size="sm" /> generating
              </span>
            ) : null}
          </div>
          {OLLAMA_CONFIG.enabled ? (
            <Button
              size="sm"
              icon={RefreshCw}
              loading={meta.summaryStatus === 'pending'}
              disabled={meta.summaryStatus === 'pending'}
              onClick={() => requestSummary(meta.id)}
              title={meta.summary ? 'Regenerate summary' : 'Generate summary'}
            >
              {meta.summary ? 'Regenerate' : 'Generate'}
            </Button>
          ) : null}
        </div>
        {meta.summary ? (
          <p className="text-sm text-[color:var(--color-text-secondary)] leading-relaxed">{meta.summary}</p>
        ) : meta.summaryStatus === 'failed' ? (
          <p className="text-sm text-amber-300">
            Couldn't generate a summary. Check that Ollama is running (<code className="text-[color:var(--color-text-tertiary)]">docker ps</code>) and the model is pulled.
            Excerpt fallback below.
          </p>
        ) : !OLLAMA_CONFIG.enabled ? (
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            Enable Ollama in the gear menu (top right) to auto-summarize new documents. Until then the excerpt is the first 240 characters of your paste.
          </p>
        ) : (
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            Click <strong>Generate</strong> above to summarize this document.
          </p>
        )}
        {!meta.summary && meta.excerpt ? (
          <p className="mt-3 text-[12px] italic text-[color:var(--color-text-tertiary)] line-clamp-3">"{meta.excerpt}"</p>
        ) : null}
      </section>

      {/* Content viewer */}
      <section className="rounded-lg border border-black/10 bg-slate-100 shadow-sm p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-gray-700">Content</h2>
            {/* Processing status badge */}
            {meta.processingStatus === 'processed' && (
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide font-medium px-1.5 py-0.5 rounded border border-teal-400/30 text-teal-600 bg-teal-50">
                <FileCode2 size={9} /> Markdown
              </span>
            )}
            {versionOutdated && (
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide font-medium px-1.5 py-0.5 rounded border border-amber-400/40 text-amber-600 bg-amber-50"
                title={`Processed with normalizer v${meta.processingVersion}; current is v${PROCESSING_VERSION}. Click Reprocess to update.`}>
                update available
              </span>
            )}
            {meta.processingStatus === 'reprocessing' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-gray-400">
                <LoadingSpinner size="sm" /> reformatting…
              </span>
            )}
            {meta.processingStatus === 'failed' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-amber-500" title={meta.processingError || 'Normalization failed'}>
                <AlertCircle size={9} /> plain text
              </span>
            )}
          </div>

          {content?.plainText ? (
            <div className="flex items-center gap-1">
              {/* Reprocess button — available for any stored document */}
              <Button
                variant="ghost"
                size="sm"
                icon={FileCode2}
                loading={meta.processingStatus === 'reprocessing'}
                disabled={meta.processingStatus === 'reprocessing'}
                onClick={() => {
                  updateDocument(meta.id, { processingStatus: 'reprocessing' })
                  reprocessDocument(meta.id)
                }}
                title="Re-convert to Markdown"
              >
                {meta.processingStatus === 'reprocessing' ? 'Processing…' : 'Reprocess'}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                icon={copied ? Check : Copy}
                onClick={async () => {
                  const textToCopy = content.normalizedMarkdown || content.plainText
                  try {
                    await navigator.clipboard.writeText(textToCopy)
                  } catch {
                    try {
                      const el = document.createElement('textarea')
                      el.value = textToCopy
                      el.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0'
                      document.body.appendChild(el)
                      el.focus()
                      el.select()
                      document.execCommand('copy')
                      document.body.removeChild(el)
                    } catch { /* truly blocked */ }
                  }
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                }}
                title="Copy content"
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                icon={Download}
                onClick={() => {
                  const text = content.normalizedMarkdown || content.plainText
                  const ext = content.normalizedMarkdown ? 'md' : 'txt'
                  const blob = new Blob([text], { type: 'text/plain' })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = `${meta.title || 'document'}.${ext}`
                  a.click()
                  URL.revokeObjectURL(url)
                }}
                title="Download"
              >
                Download
              </Button>
            </div>
          ) : null}
        </div>

        {content?.plainText ? (
          content.normalizedMarkdown ? (
            // Markdown view — structured, readable
            <div className="max-h-[72vh] overflow-auto pr-1">
              <MarkdownViewer
              markdown={content.normalizedMarkdown}
              originalUrl={content.originalUrl}
              kind={content.kind}
            />
            </div>
          ) : (
            // Plain text fallback
            <pre className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-800 font-sans max-h-[72vh] overflow-auto">
              {content.plainText}
            </pre>
          )
        ) : (
          <p className="text-sm text-gray-500">Content unavailable.</p>
        )}
      </section>
    </div>
  )
}
