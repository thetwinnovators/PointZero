// src/views/components/PainSolutionMap.jsx
import { useState, useRef, useEffect } from 'react'
import StickyNote from './StickyNote.jsx'

// ── Arrow SVG overlay ─────────────────────────────────────────────────────────

function ArrowOverlay({ paths }) {
  if (!paths || paths.length === 0) return null

  return (
    <svg
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        overflow: 'visible',
        width: '100%',
        height: '100%',
      }}
    >
      <defs>
        <marker
          id="arrowhead"
          markerWidth="6"
          markerHeight="6"
          refX="3"
          refY="3"
          orient="auto"
          markerUnits="strokeWidth"
        >
          <polygon
            points="0 0, 6 3, 0 6"
            fill="rgba(99,102,241,0.55)"
          />
        </marker>
      </defs>

      {paths.map(({ id, x1, y1, x2, y2 }) => {
        // Cubic bezier — control points pull horizontally for a smooth S-curve
        const midX  = (x1 + x2) / 2
        const cpX1  = x1 - Math.abs(midX - x1) * 0.5
        const cpX2  = x2 + Math.abs(midX - x2) * 0.5
        const d     = `M ${x1} ${y1} C ${cpX1} ${y1}, ${cpX2} ${y2}, ${x2} ${y2}`

        return (
          <path
            key={id}
            d={d}
            fill="none"
            stroke="rgba(99,102,241,0.5)"
            strokeWidth="1.5"
            strokeDasharray="4 3"
            markerEnd="url(#arrowhead)"
          />
        )
      })}
    </svg>
  )
}

// ── Solution card ─────────────────────────────────────────────────────────────

function SolutionCard({ solution, onMouseEnter, onMouseLeave }) {
  if (!solution) return null

  const { id, title, pitch, mechanism, v1Scope, addressesPainIds = [] } = solution

  return (
    <div
      data-solution-id={id}
      className="glass-panel p-4 mb-3 rounded-xl cursor-default"
      style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}
      onMouseEnter={() => onMouseEnter && onMouseEnter(id)}
      onMouseLeave={() => onMouseLeave && onMouseLeave()}
    >
      <div className="text-[13px] font-semibold text-white/90 mb-1">{title}</div>
      {pitch && (
        <div className="text-[12px] text-indigo-300/80 mb-2 italic">{pitch}</div>
      )}
      {mechanism && (
        <div className="text-[12px] text-white/55 mb-2">{mechanism}</div>
      )}
      {v1Scope && (
        <div className="text-[11px] font-medium text-teal-400/80">
          ✓ {v1Scope}
        </div>
      )}
      {addressesPainIds.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-2">
          {addressesPainIds.map((pid) => (
            <span
              key={pid}
              className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300/80 border border-indigo-500/20"
            >
              {pid}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function PainSolutionMap({ stage2, stage3, onPainClick }) {
  const containerRef      = useRef(null)
  const [arrowPaths, setArrowPaths]           = useState([])
  const [hoveredSolutionId, setHoveredSolutionId] = useState(null)

  // Derive which pain IDs are highlighted from the currently hovered solution
  const highlightedPainIds = (() => {
    if (!hoveredSolutionId || !stage3) return new Set()
    const solution = stage3.find((s) => s.id === hoveredSolutionId)
    return solution ? new Set(solution.addressesPainIds || []) : new Set()
  })()

  // Compute arrow paths whenever data or layout changes
  useEffect(() => {
    function computeArrows() {
      if (!containerRef.current) return
      const container     = containerRef.current
      const containerRect = container.getBoundingClientRect()
      const paths         = []

      for (const solution of (stage3 || [])) {
        const solutionEl = container.querySelector(`[data-solution-id="${solution.id}"]`)
        if (!solutionEl) continue
        const sRect = solutionEl.getBoundingClientRect()

        for (const painId of (solution.addressesPainIds || [])) {
          const painEl = container.querySelector(`[data-pain-id="${painId}"]`)
          if (!painEl) continue
          const pRect = painEl.getBoundingClientRect()

          // Arrow from left edge of solution card to right edge of pain note
          const x1 = sRect.left - containerRect.left
          const y1 = sRect.top  - containerRect.top  + sRect.height / 2
          const x2 = pRect.right - containerRect.left
          const y2 = pRect.top   - containerRect.top  + pRect.height / 2

          paths.push({ id: `${solution.id}-${painId}`, x1, y1, x2, y2 })
        }
      }
      setArrowPaths(paths)
    }

    computeArrows()
    const ro = new ResizeObserver(computeArrows)
    if (containerRef.current) ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [stage2, stage3])

  // ── Empty states ────────────────────────────────────────────────────────────

  const hasPains     = stage2 && stage2.length > 0
  const hasSolutions = stage3 && stage3.length > 0

  if (!hasPains && !hasSolutions) {
    return (
      <div className="text-[13px] text-white/40 text-center py-10">
        No pain points or solutions yet.
      </div>
    )
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Two-column map */}
      <div
        ref={containerRef}
        className="relative flex flex-col md:flex-row gap-14"
      >
        {/* Arrow overlay — absolutely positioned over the container */}
        <ArrowOverlay paths={arrowPaths} />

        {/* Left column: pain notes grid (40%) */}
        <div className="md:w-[40%] w-full">
          {hasPains ? (
            <div className="grid grid-cols-2 gap-3">
              {stage2.map((painPoint) => (
                <StickyNote
                  key={painPoint.id}
                  painPoint={painPoint}
                  isHighlighted={highlightedPainIds.has(painPoint.id)}
                  isDimmed={hoveredSolutionId !== null && !highlightedPainIds.has(painPoint.id)}
                  onClick={onPainClick || (() => {})}
                />
              ))}
            </div>
          ) : (
            <div className="text-[13px] text-white/40 text-center py-8">
              No pain points defined yet.
            </div>
          )}
        </div>

        {/* Right column: solution cards (60%) */}
        <div className="md:w-[60%] w-full">
          {hasSolutions ? (
            stage3.map((solution) => (
              <SolutionCard
                key={solution.id}
                solution={solution}
                onMouseEnter={(sid) => setHoveredSolutionId(sid)}
                onMouseLeave={() => setHoveredSolutionId(null)}
              />
            ))
          ) : (
            <div className="text-[13px] text-white/40 text-center py-8">
              No solutions defined yet.
            </div>
          )}
        </div>
      </div>

      {/* Buildable Concept summary — shown only when solutions exist */}
      {hasSolutions && (
        <div
          className="glass-panel p-5 mt-6 rounded-xl"
          style={{ borderColor: 'rgba(99,102,241,0.2)' }}
        >
          <div className="text-[11px] uppercase tracking-wider text-indigo-400/60 mb-2">
            Buildable Concept — v1
          </div>
          <div className="text-[13px] text-white/70">
            {stage3.map((s) => s.title).join(' · ')}
          </div>
        </div>
      )}
    </div>
  )
}
