import { useEffect, useRef, useState } from 'react'
import { Pencil, Trash2, Brain } from 'lucide-react'

// ── Per-folder color palette ───────────────────────────────────────────────────

const PALETTE = [
  '#e879f9', '#a78bfa', '#60a5fa', '#34d399',
  '#fb923c', '#f472b6', '#facc15', '#2dd4bf',
]

const AI_MEMORY_NAME = 'AI Memory'

function pickColor(id) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

// ── Custom folder SVG ─────────────────────────────────────────────────────────
// Based on the layered flat-folder shape from folder.svg (svgrepo.com).
// Color is applied via opacity layers so any PALETTE value works on dark bg.

function FolderSvg({ color, size = 28, glowOpacity = 0 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={glowOpacity > 0 ? { filter: `drop-shadow(0 0 4px ${color}${Math.round(glowOpacity * 255).toString(16).padStart(2, '0')})` } : undefined}
    >
      <g transform="translate(0 -1028.4)">
        {/* Back panel */}
        <path
          d="m2 1033.4c-1.1046 0-2 0.9-2 2v14c0 1.1 0.89543 2 2 2h20c1.105 0 2-0.9 2-2v-14c0-1.1-0.895-2-2-2h-20z"
          fill={color}
          fillOpacity="0.28"
        />
        {/* Tab / header */}
        <path
          d="m3 1029.4c-1.1046 0-2 0.9-2 2v14c0 1.1 0.8954 2 2 2h11 5 2c1.105 0 2-0.9 2-2v-9-3c0-1.1-0.895-2-2-2h-2-5-1l-3-2h-7z"
          fill={color}
          fillOpacity="0.46"
        />
        {/* Interior highlight strip */}
        <path
          d="m23 1042.4v-8c0-1.1-0.895-2-2-2h-11-5-2c-1.1046 0-2 0.9-2 2v8h22z"
          fill="white"
          fillOpacity="0.05"
        />
        {/* Front face */}
        <path
          d="m2 1033.4c-1.1046 0-2 0.9-2 2v6 1 6c0 1.1 0.89543 2 2 2h20c1.105 0 2-0.9 2-2v-6-1-6c0-1.1-0.895-2-2-2h-20z"
          fill={color}
          fillOpacity="0.82"
        />
      </g>
    </svg>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function FolderCard({
  folder,
  docCount,
  isRenaming,
  onRenameStart,
  onRenameCommit,
  onDelete,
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
  const isAiMemory = folder.name === AI_MEMORY_NAME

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
    if (e.key === 'Escape') { cancelledRef.current = true; setDraft(folder.name); onRenameCommit?.(null, null) }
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

  const accentColor = isAiMemory ? '#c084fc' : color

  return (
    <article
      className="rounded-xl overflow-hidden border transition-all flex flex-col group relative"
      style={{
        cursor: isRenaming ? 'default' : 'pointer',
        background: isDragOver
          ? `${accentColor}14`
          : isAiMemory
            ? 'linear-gradient(135deg, rgba(168,85,247,0.10) 0%, rgba(99,102,241,0.07) 100%)'
            : isHovered ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.04)',
        borderColor: isDragOver
          ? accentColor
          : isAiMemory
            ? `rgba(192,132,252,${isHovered ? 0.35 : 0.25})`
            : isHovered ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.08)',
        boxShadow: isDragOver
          ? `0 0 0 2px ${accentColor}44, inset 0 1px 0 rgba(255,255,255,0.06)`
          : 'inset 0 1px 0 rgba(255,255,255,0.04)',
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={!isRenaming ? () => onClick?.() : undefined}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* AI Memory decorative glyph */}
      {isAiMemory && (
        <Brain
          size={80}
          className="absolute -bottom-3 -right-2 pointer-events-none select-none"
          style={{ color: '#a855f7', opacity: 0.07 }}
          aria-hidden="true"
        />
      )}

      <div className="p-4 flex-1 flex flex-col">
        <div className="flex items-start gap-3">
          {/* Folder icon */}
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 transition-transform group-hover:scale-[1.04]"
            style={{
              background: isAiMemory
                ? 'linear-gradient(135deg, rgba(168,85,247,0.18), rgba(99,102,241,0.14))'
                : `${accentColor}18`,
            }}
          >
            {isAiMemory
              ? <Brain size={19} style={{ color: '#c084fc' }} />
              : <FolderSvg color={accentColor} size={22} glowOpacity={isDragOver ? 0.5 : 0} />
            }
          </div>

          <div className="flex-1 min-w-0">
            {isRenaming && !isAiMemory ? (
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={onKey}
                onClick={(e) => e.stopPropagation()}
                className="text-[14px] font-semibold leading-snug w-full bg-transparent outline-none text-white/90"
                style={{ borderBottom: `1px solid ${accentColor}99` }}
              />
            ) : (
              <h3
                className="text-[14px] font-semibold leading-snug line-clamp-2 text-white/90"
                onDoubleClick={!isAiMemory ? (e) => { e.stopPropagation(); onRenameStart?.(folder.id) } : undefined}
              >
                {folder.name}
              </h3>
            )}
            <p
              className="text-[11px] mt-0.5"
              style={{ color: isAiMemory ? 'rgba(192,132,252,0.7)' : 'rgba(255,255,255,0.35)' }}
            >
              {docCount} doc{docCount === 1 ? '' : 's'}
            </p>
          </div>
        </div>
      </div>

      {/* Hover actions */}
      <div className="px-3 pb-3 flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
        {!isAiMemory && (
          <button
            onClick={(e) => { e.stopPropagation(); onRenameStart?.(folder.id) }}
            className="p-1.5 rounded-md transition-colors text-white/30 hover:text-white/70 hover:bg-white/[0.07]"
            title="Rename folder"
            aria-label="Rename folder"
          >
            <Pencil size={12} />
          </button>
        )}
        {!isAiMemory && (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete?.(folder) }}
            className="p-1.5 rounded-md transition-colors text-rose-400/50 hover:text-rose-400 hover:bg-rose-500/[0.1]"
            title="Delete folder"
            aria-label="Delete folder"
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>
    </article>
  )
}
