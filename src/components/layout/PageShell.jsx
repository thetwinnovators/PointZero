// src/components/layout/PageShell.jsx
// Standard page layout wrapper. Enforces consistent padding, optional content
// width, and an optional sticky footer.
//
// maxWidth:
//   'narrow'  — max-w-3xl mx-auto (768px)  — detail pages, forms
//   'reader'  — max-w-2xl mx-auto (672px)  — reading-focused pages
//   'wide'    — no max-width (default)     — dashboards, tables, full-canvas
export default function PageShell({
  header,
  children,
  footer,
  maxWidth = 'wide',
  className = '',
}) {
  const widthClass =
    maxWidth === 'narrow' ? 'max-w-3xl mx-auto' :
    maxWidth === 'reader' ? 'max-w-2xl mx-auto' :
    ''
  return (
    <div className={`flex flex-col min-h-full ${className}`}>
      <div className={`flex-1 px-6 py-6 ${widthClass}`}>
        {header}
        {children}
      </div>
      {footer && (
        <footer className="mt-auto px-6 py-4 border-t border-[color:var(--color-border-subtle)] text-[11px] text-[color:var(--color-text-tertiary)] flex items-center justify-between">
          {footer}
        </footer>
      )}
    </div>
  )
}
