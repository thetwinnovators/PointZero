import { useEffect, useRef, useState } from 'react'
import { Pencil, Trash2, Brain } from 'lucide-react'

// ── Per-folder colour palette ─────────────────────────────────────────────────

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

// ── Folder SVG — the visual container ────────────────────────────────────────
// Paths taken directly from folder.svg (svgrepo layered flat folder).
// We colourise each layer using fillOpacity so the PALETTE colour reads
// correctly against the dark app background.

function FolderShape({ color, dragOver, hovered }) {
  // Back panel opacity
  const backOp  = dragOver ? 0.38 : hovered ? 0.32 : 0.26
  // Tab opacity
  const tabOp   = dragOver ? 0.62 : hovered ? 0.55 : 0.46
  // Front-face opacity
  const frontOp = dragOver ? 0.88 : hovered ? 0.82 : 0.74

  return (
    // viewBox matches the SVG's own 24×24 canvas.
    // preserveAspectRatio="none" lets us stretch to whatever card size we choose.
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      preserveAspectRatio="none"
      className="w-full h-full"
      aria-hidden="true"
    >
      <g transform="translate(0 -1028.4)">
        {/* Layer 1 — back panel */}
        <path
          d="m2 1033.4c-1.1046 0-2 0.9-2 2v14c0 1.1 0.89543 2 2 2h20c1.105 0 2-0.9 2-2v-14c0-1.1-0.895-2-2-2h-20z"
          fill={color}
          fillOpacity={backOp}
        />
        {/* Layer 2 — tab / header */}
        <path
          d="m3 1029.4c-1.1046 0-2 0.9-2 2v14c0 1.1 0.8954 2 2 2h11 5 2c1.105 0 2-0.9 2-2v-9-3c0-1.1-0.895-2-2-2h-2-5-1l-3-2h-7z"
          fill={color}
          fillOpacity={tabOp}
        />
        {/* Layer 3 — interior highlight (original was #bdc3c7, we use white) */}
        <path
          d="m23 1042.4v-8c0-1.1-0.895-2-2-2h-11-5-2c-1.1046 0-2 0.9-2 2v8h22z"
          fill="white"
          fillOpacity="0.05"
        />
        {/* Layer 4 — front face */}
        <path
          d="m2 1033.4c-1.1046 0-2 0.9-2 2v6 1 6c0 1.1 0.89543 2 2 2h20c1.105 0 2-0.9 2-2v-6-1-6c0-1.1-0.895-2-2-2h-20z"
          fill={color}
          fillOpacity={frontOp}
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
  const accentColor = isAiMemory ? '#c084fc' : color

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
      className="group relative select-none"
      style={{ cursor: isRenaming ? 'default' : 'pointer' }}
      onClick={!isRenaming ? () => onClick?.() : undefined}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* ── The SVG folder IS the card ── */}
      <div
        className="relative w-full transition-transform duration-150"
        style={{
          // 24:22 matches the SVG content's natural proportions
          aspectRatio: '24 / 22',
          filter: isDragOver
            ? `drop-shadow(0 0 8px ${accentColor}99)`
            : isHovered
              ? `drop-shadow(0 2px 8px ${accentColor}55)`
              : 'none',
          transform: isHovered ? 'translateY(-1px)' : 'none',
        }}
      >
        <FolderShape color={accentColor} dragOver={isDragOver} hovered={isHovered} />

        {/* AI Memory watermark — inside the folder body area */}
        {isAiMemory && (
          <Brain
            size={52}
            className="absolute bottom-[18%] right-[8%] pointer-events-none"
            style={{ color: '#a855f7', opacity: 0.15 }}
            aria-hidden="true"
          />
        )}

        {/* ── Text content — sits in the lower half of the folder body ── */}
        {/* The folder body starts ~35% from the top (the tab occupies the top portion).
            We position text at ~55% from top so it lands squarely in the front face. */}
        <div
          className="absolute inset-x-0 px-3"
          style={{ top: '52%' }}
        >
          {isRenaming && !isAiMemory ? (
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
              className="text-[13px] font-semibold leading-snug line-clamp-2 text-white/90 drop-shadow-sm"
              onDoubleClick={
                !isAiMemory
                  ? (e) => { e.stopPropagation(); onRenameStart?.(folder.id) }
                  : undefined
              }
            >
              {folder.name}
            </h3>
          )}
          <p className="text-[11px] mt-0.5 text-white/55">
            {docCount} doc{docCount === 1 ? '' : 's'}
          </p>
        </div>

        {/* ── Hover actions (rename / delete) ── */}
        <div
          className="absolute bottom-[6%] right-[4%] flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
        >
          {!isAiMemory && (
            <button
              onClick={(e) => { e.stopPropagation(); onRenameStart?.(folder.id) }}
              className="p-1.5 rounded transition-colors text-white/40 hover:text-white/80 hover:bg-white/[0.12]"
              title="Rename folder"
              aria-label="Rename folder"
            >
              <Pencil size={11} />
            </button>
          )}
          {!isAiMemory && (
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
