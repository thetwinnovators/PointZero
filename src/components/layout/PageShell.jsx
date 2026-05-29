// src/components/layout/PageShell.jsx
// Main content area wrapper. Transparent background so the CanvasBackdrop shows through.
// Content cards inside use .canvas-card for glassmorphic surfaces.
export default function PageShell({ viewId, header, children, footer, maxWidth = 'wide', className = '' }) {
  const widthClass =
    maxWidth === 'narrow' ? 'max-w-3xl mx-auto' :
    maxWidth === 'reader' ? 'max-w-2xl mx-auto' :
    ''
  return (
    <div className={`canvas-content flex flex-col min-h-full ${className}`} data-fm-view={viewId || undefined}>
      <div className={`canvas-sheet flex-1 ${widthClass}`}>
        {header}
        {children}
      </div>
      {footer && (
        <footer className="canvas-footer">
          {footer}
        </footer>
      )}
    </div>
  )
}
