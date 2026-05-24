// src/views/sitemap/DiffView.jsx
// Two-column "Before / After" diff renderer.
// Renders original and replacement as parallel line tables — no external diff
// library needed because original/replacement are exact verbatim strings.

export function DiffView({ original, replacement, filePath }) {
  const beforeLines = (original   ?? '').split('\n')
  const afterLines  = (replacement ?? '').split('\n')
  const rowCount    = Math.max(beforeLines.length, afterLines.length)

  return (
    <div
      className="rounded-lg overflow-hidden text-[11px] font-mono w-full"
      style={{ border: '1px solid var(--color-border-subtle)' }}
    >
      {/* Header row */}
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div
          className="px-3 py-1.5 text-[10px] font-sans text-rose-300/60 tracking-wide"
          style={{ background: 'rgba(239,68,68,0.06)', borderBottom: '1px solid var(--color-bg-glass-strong)' }}
        >
          Before — {filePath}
        </div>
        <div
          className="px-3 py-1.5 text-[10px] font-sans text-emerald-300/60 tracking-wide"
          style={{
            background: 'rgba(52,211,153,0.06)',
            borderBottom: '1px solid var(--color-bg-glass-strong)',
            borderLeft: '1px solid var(--color-bg-glass-strong)',
          }}
        >
          After
        </div>
      </div>

      {/* Diff rows */}
      <div
        className="grid overflow-y-auto overflow-x-auto"
        style={{ gridTemplateColumns: '1fr 1fr', maxHeight: 320 }}
      >
        {Array.from({ length: rowCount }, (_, i) => {
          const before = beforeLines[i] ?? ''
          const after  = afterLines[i]  ?? ''
          const changed = before !== after
          return (
            <div key={i} className="contents">
              <div
                className="px-3 py-0.5 whitespace-pre leading-5 min-h-[1.25rem]"
                style={{
                  background: changed ? 'rgba(239,68,68,0.08)' : 'transparent',
                  color: changed ? 'rgba(252,165,165,0.85)' : 'rgba(255,255,255,0.30)',
                }}
              >
                {before}
              </div>
              <div
                className="px-3 py-0.5 whitespace-pre leading-5 min-h-[1.25rem]"
                style={{
                  background: changed ? 'rgba(52,211,153,0.08)' : 'transparent',
                  color: changed ? 'rgba(110,231,183,0.85)' : 'rgba(255,255,255,0.30)',
                  borderLeft: '1px solid rgba(255,255,255,0.05)',
                }}
              >
                {after}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
