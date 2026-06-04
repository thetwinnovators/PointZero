import { useEffect, useRef, useState } from 'react'
import { Pencil, Trash2, Brain, Folder, Share2 } from 'lucide-react'

// ── Per-folder colour palette ─────────────────────────────────────────────────

const PALETTE = [
  '#818cf8', // indigo-400
  '#a78bfa', // violet-400
  '#60a5fa', // blue-400
  '#5eead4', // teal-300
  '#7dd3fc', // sky-300
  '#c084fc', // purple-400
  '#34d399', // emerald-400
  '#94a3b8', // slate-400
]

const AI_MEMORY_NAME  = 'AI Memory'
const SHARED_DOCS_ID  = 'system-shared-docs'

function timeAgoShort(dateStr) {
  if (!dateStr) return null
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return null
  const diff = Date.now() - d.getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1)  return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const day = Math.floor(h / 24)
  if (day < 7) return `${day}d ago`
  if (day < 31) return `${Math.floor(day / 7)}w ago`
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function pickColor(id) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

// ── Main component ────────────────────────────────────────────────────────────

export default function FolderCard({
  folder,
  docCount,
  lastDocAt,
  isRenaming,
  onRenameStart,
  onRenameCommit,
  onDelete,
  onToggleShare,
  onClick,
  onDragOver,
  onDrop,
}) {
  const [draft, setDraft] = useState(folder.name)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isHovered, setIsHovered] = useState(false)
  const inputRef = useRef(null)
  const cancelledRef = useRef(false)
  const color = pickColor(folder.id)
  const isAiMemory     = folder.name === AI_MEMORY_NAME
  const isSystemShared = folder.id   === SHARED_DOCS_ID   // the pinned "Shared Documents" folder
  const isUserShared   = !!folder.shared                  // a regular folder the user shared with bro
  const isShared       = isSystemShared || isUserShared   // drives the cyan "shared" treatment
  const accentColor = isAiMemory ? '#c084fc' : isShared ? '#22d3ee' : color

  useEffect(() => {
    setDraft(folder.name)
    if (isRenaming) {
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }, [isRenaming, folder.name])

  function commit() {
    if (cancelledRef.current) { cancelledRef.current = false; return }
    onRenameCommit?.(folder.id, draft.trim() || folder.name)
  }

  function onKey(e) {
    if (e.key === 'Enter') { e.preventDefault(); commit() }
    if (e.key === 'Escape') {
      cancelledRef.current = true
      setDraft(folder.name)
      onRenameCommit?.(null, null)
    }
  }

  function handleDragOver(e) {
    setIsDragOver(true)
    onDragOver?.(e)
  }

  function handleDragLeave(e) {
    if (e.currentTarget.contains(e.relatedTarget)) return
    setIsDragOver(false)
  }

  function handleDrop(e) {
    setIsDragOver(false)
    onDrop?.(e)
  }

  return (
    <article
      className="canvas-card group relative select-none"
      style={{ cursor: isRenaming ? 'default' : 'pointer' }}
      onClick={!isRenaming ? () => onClick?.() : undefined}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div
        className="relative w-full rounded-xl overflow-hidden transition-all duration-150"
        style={{
          aspectRatio: '4 / 3',
          background: isDragOver
            ? 'rgba(255,255,255,0.09)'
            : isAiMemory
              ? isHovered
                ? 'linear-gradient(135deg, rgba(236,64,210,0.12) 0%, rgba(45,212,191,0.08) 100%)'
                : 'linear-gradient(135deg, rgba(236,64,210,0.08) 0%, rgba(45,212,191,0.05) 100%)'
              : isShared
                ? isHovered
                  ? 'linear-gradient(135deg, rgba(34,211,238,0.12) 0%, rgba(99,102,241,0.08) 100%)'
                  : 'linear-gradient(135deg, rgba(34,211,238,0.08) 0%, rgba(99,102,241,0.05) 100%)'
                : isHovered
                  ? 'rgba(255,255,255,0.06)'
                  : 'rgba(255,255,255,0.035)',
          border: isDragOver
            ? `1px solid ${accentColor}55`
            : isHovered
              ? `1px solid rgba(255,255,255,0.10)`
              : `1px solid rgba(255,255,255,0.06)`,
          backdropFilter: 'blur(10px)',
          boxShadow: isDragOver
            ? `0 0 20px ${accentColor}33, inset 0 1px 0 rgba(255,255,255,0.08)`
            : isHovered
              ? `0 6px 20px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.07)`
              : `0 2px 8px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.04)`,
          transform: isHovered ? 'translateY(-2px)' : 'none',
        }}
      >
        {/* Coloured top accent strip */}
        <div
          className="absolute top-0 inset-x-0 h-[2px] rounded-t-xl"
          style={{ background: accentColor, opacity: isDragOver ? 0.7 : isHovered ? 0.5 : 0.3 }}
        />

        {/* Icon area */}
        <div className="absolute top-[18%] left-[12%]">
          {isAiMemory ? (
            <Brain   size={32} style={{ color: accentColor, opacity: 0.75 }} aria-hidden="true" />
          ) : isSystemShared ? (
            <Share2  size={32} style={{ color: accentColor, opacity: 0.75 }} aria-hidden="true" />
          ) : (
            <Folder  size={32} style={{ color: accentColor, opacity: 0.75 }} aria-hidden="true" />
          )}
        </div>

        {/* Faint large watermark icon */}
        <div className="absolute bottom-[10%] right-[6%] pointer-events-none">
          {isAiMemory ? (
            <Brain   size={52} style={{ color: accentColor, opacity: 0.07 }} aria-hidden="true" />
          ) : isSystemShared ? (
            <Share2  size={52} style={{ color: accentColor, opacity: 0.07 }} aria-hidden="true" />
          ) : (
            <Folder  size={52} style={{ color: accentColor, opacity: 0.07 }} aria-hidden="true" />
          )}
        </div>

        {/* Text content */}
        <div className="absolute inset-x-0 bottom-0 px-3 pb-3 pt-2">
          {isRenaming && !isAiMemory && !isSystemShared ? (
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={onKey}
              onClick={(e) => e.stopPropagation()}
              className="text-[13px] font-semibold w-full bg-transparent outline-none text-white/90"
              style={{ borderBottom: `1px solid ${accentColor}bb` }}
            />
          ) : (
            <h3
              className="text-[13px] font-semibold leading-snug line-clamp-2 text-white/90"
              onDoubleClick={
                !isAiMemory && !isSystemShared
                  ? (e) => { e.stopPropagation(); onRenameStart?.(folder.id) }
                  : undefined
              }
            >
              {folder.name}
            </h3>
          )}
          <p className="text-[11px] mt-0.5 text-white/45 flex items-center gap-1.5">
            <span>{docCount} doc{docCount === 1 ? '' : 's'}</span>
            {timeAgoShort(lastDocAt) && (
              <span className="text-white/25">· {timeAgoShort(lastDocAt)}</span>
            )}
            {isUserShared && (
              <span className="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-medium text-cyan-300 bg-cyan-400/10 border border-cyan-400/20">
                <Share2 size={8} /> Shared
              </span>
            )}
          </p>
        </div>

        {/* Hover actions */}
        <div className="absolute top-[10%] right-[6%] flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          {!isAiMemory && !isSystemShared && (
            <button
              onClick={(e) => { e.stopPropagation(); onToggleShare?.(folder) }}
              className={`p-1.5 rounded transition-colors hover:bg-white/[0.12] ${isUserShared ? 'text-cyan-300' : 'text-white/40 hover:text-cyan-300'}`}
              title={isUserShared ? 'Unshare folder' : 'Share folder with Bro'}
              aria-label={isUserShared ? 'Unshare folder' : 'Share folder with Bro'}
            >
              <Share2 size={11} />
            </button>
          )}
          {!isAiMemory && !isSystemShared && (
            <button
              onClick={(e) => { e.stopPropagation(); onRenameStart?.(folder.id) }}
              className="p-1.5 rounded transition-colors text-white/40 hover:text-white/80 hover:bg-white/[0.12]"
              title="Rename folder"
              aria-label="Rename folder"
            >
              <Pencil size={11} />
            </button>
          )}
          {!isAiMemory && !isSystemShared && (
            <button
              onClick={(e) => { e.stopPropagation(); onDelete?.(folder) }}
              className="p-1.5 rounded transition-colors text-rose-400/50 hover:text-rose-300 hover:bg-rose-500/[0.15]"
              title="Delete folder"
              aria-label="Delete folder"
            >
              <Trash2 size={11} />
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
