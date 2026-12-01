// src/pointzero/ui/TabBar.jsx
// Unified tab bar — gradient active indicator, full-bleed separator line.
//
// Props:
//   tabs     — Array<{ id, label, count?, Icon?, badge? }>
//   value    — active tab id
//   onChange — (id: string) => void
//   className — extra classes on the outer container
//              Use "-mx-6 px-6" when the TabBar is inside a "p-6" content area
//              so the border-b separator spans the full panel width.
//   landmark — a prefix that anchors each tab for PointZero's "show me X" glow,
//              rendered as data-pz-landmark="<prefix>-<tab id>". Omitted where a
//              tab bar has nothing anybody would ask to be shown.

export default function TabBar({ tabs, value, onChange, className = '', landmark = null }) {
  return (
    <div className={`flex border-b border-[color:var(--color-border-subtle)] ${className}`}>
      {tabs.map(({ id, label, count, Icon, badge, disabled }) => (
        <button
          key={id}
          onClick={() => !disabled && onChange(id)}
          disabled={disabled}
          data-pz-landmark={landmark ? `${landmark}-${id}` : undefined}
          title={disabled ? 'Complete Problem Discovery to unlock this section' : undefined}
          className={`relative flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
            disabled
              ? 'cursor-not-allowed opacity-40'
              : value === id
                ? 'text-white'
                : 'text-[color:var(--color-text-tertiary)] hover:text-white'
          }`}
        >
          {Icon && <Icon size={13} />}
          {label}
          {count != null && (
            <span className="ml-0.5 text-[11px] text-[color:var(--color-text-tertiary)]">
              {count}
            </span>
          )}
          {badge != null && badge > 0 && (
            <span
              className="ml-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none"
              style={{
                background: 'linear-gradient(135deg,#8b5cf6,#6366f1)',
                color: '#fff',
                minWidth: 16,
                textAlign: 'center',
              }}
            >
              {badge > 99 ? '99+' : badge}
            </span>
          )}
          {/* Gradient active underline — sits on top of the container border-b */}
          {value === id && (
            <span
              className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
              style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }}
            />
          )}
        </button>
      ))}
    </div>
  )
}
