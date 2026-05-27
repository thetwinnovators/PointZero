// src/components/ui/EmptyState.jsx
export function EmptyState({ icon: Icon, title, body, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center py-20 text-center ${className}`}>
      {Icon && (
        <div className="w-12 h-12 rounded-full bg-[color:var(--color-bg-glass-strong)] border border-[color:var(--color-border-default)] flex items-center justify-center mb-4">
          <Icon size={20} className="text-[color:var(--color-text-tertiary)]" />
        </div>
      )}
      <p className="text-base font-semibold text-[color:var(--color-text-primary)]">
        {title}
      </p>
      {body && (
        <p className="text-sm text-[color:var(--color-text-tertiary)] mt-2 max-w-sm">
          {body}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export default EmptyState;
