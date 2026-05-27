// src/components/ui/PageHeader.jsx
// Standardised page-level header — icon + title + optional subtitle + optional
// right-side actions. Use this on every view to achieve consistent h1 sizing.
export default function PageHeader({ icon: Icon, title, subtitle, breadcrumb, actions, className = '' }) {
  return (
    <header className={`mb-6 flex items-start justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        {breadcrumb && <div className="mb-1.5">{breadcrumb}</div>}
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          {Icon && <Icon size={20} className="text-[color:var(--color-topic)] flex-shrink-0" />}
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>}
    </header>
  )
}
