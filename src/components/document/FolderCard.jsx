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

// Append a 2-char hex alpha to a #rrggbb colour string.
// e.g. alpha('#60a5fa', 0.20) → '#60a5fa33'
function alpha(hex, opacity) {
  return hex + Math.round(opacity * 255).toString(16).padStart(2, '0')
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

  // Dynamic colour intensities
  const tabBg   = isDragOver ? alpha(accentColor, 0.70) : isHovered ? alpha(accentColor, 0.55) : alpha(accentColor, 0.42)
  const bodyBg  = isDragOver ? alpha(accentColor, 0.22) : isHovered ? alpha(accentColor, 0.15) : alpha(accentColor, 0.10)
  const borderC = isDragOver ? accentColor              : isHovered ? alpha(accentColor, 0.55) : alpha(accentColor, 0.35)
  const shadow  = isDragOver
    ? `0 0 0 1px ${alpha(accentColor, 0.6)}, 0 6px 24px ${alpha(accentColor, 0.22)}`
    : isHovered
      ? `0 4px 18px ${alpha(accentColor, 0.16)}`
      : 'none'

  return (
    <article
      className="group relative"
      style={{ cursor: isRenaming ? 'default' : 'pointer' }}
      onClick={!isRenaming ? () => onClick?.() : undefined}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* ── Folder tab ── */}
      <div
        className="transition-colors"
        style={{
          width: '44%',
          height: 11,
          marginLeft: 10,
          borderRadius: '6px 6px 0 0',
          background: tabBg,
        }}
      />

      {/* ── Folder body ── */}
      <div
        className="overflow-hidden transition-all relative"
        style={{
          borderRadius: '0 10px 10px 10px',
          border: `1px solid ${borderC}`,
          background: bodyBg,
          boxShadow: shadow,
        }}
      >
        {/* AI Memory decorative watermark */}
        {isAiMemory && (
          <Brain
            size={72}
            className="absolute -bottom-2 -right-2 pointer-events-none select-none"
            style={{ color: '#a855f7', opacity: 0.08 }}
            aria-hidden="true"
          />
        )}

        {/* Content */}
        <div className="px-4 pt-4 pb-1">
          {isRenaming && !isAiMemory ? (
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={onKey}
              onClick={(e) => e.stopPropagation()}
              className="text-[14px] font-semibold leading-snug w-full bg-transparent outline-none text-white/90"
              style={{ borderBottom: `1px solid ${alpha(accentColor, 0.6)}` }}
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
            className="text-[11px] mt-1"
            style={{ color: alpha(accentColor, 0.65) }}
          >
            {docCount} doc{docCount === 1 ? '' : 's'}
          </p>
        </div>

        {/* Hover actions */}
        <div className="px-2.5 pb-2.5 pt-1 flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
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
      </div>
    </article>
  )
}
