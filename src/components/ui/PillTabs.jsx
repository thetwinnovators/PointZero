// src/components/ui/PillTabs.jsx
// Shared pill-style tab switcher used in FlowTask, VentureFlow, and TaskCalendar.
// tabs: Array<{ id: string, label: string, Icon?: ComponentType, badge?: number }>
// value: currently selected tab id
// onChange: (id: string) => void

export default function PillTabs({ tabs, value, onChange, className = '' }) {
  return (
    <div
      className={`flex items-center gap-0.5 rounded-lg p-0.5 ${className}`}
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      {tabs.map(({ id, label, Icon, badge }) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium transition-colors ${
            value === id ? 'bg-white/[0.08] text-white' : 'text-white/40 hover:text-white/70'
          }`}
        >
          {Icon && <Icon size={13} />}
          {label}
          {badge != null && badge > 0 && (
            <span
              className="ml-0.5 text-[10px] px-1.5 py-0.5 rounded-full font-semibold"
              style={{
                background: value === id ? 'rgba(255,255,255,0.1)' : 'var(--color-bg-glass-strong)',
                color: 'rgba(255,255,255,0.4)',
              }}
            >
              {badge}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
