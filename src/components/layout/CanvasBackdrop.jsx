// src/components/layout/CanvasBackdrop.jsx
// Persistent dot-grid canvas backdrop — renders once at app mount, never re-renders.
// Fixed-positioned, z-index 0, behind everything. GPU-composited, zero re-paint cost.
import { memo } from 'react'

function CanvasBackdrop() {
  return (
    <div className="canvas-backdrop" aria-hidden="true">
      <div className="canvas-backdrop__grid" />
      <div className="canvas-backdrop__gradient canvas-backdrop__gradient--tl" />
      <div className="canvas-backdrop__gradient canvas-backdrop__gradient--br" />
      <div className="canvas-backdrop__vignette" />
    </div>
  )
}

export default memo(CanvasBackdrop)
