// src/components/moneyFlow/v2/DayPalette.jsx
//
// 31-cell numeric palette for due dates (Redesign Spec §2.9). Active cell
// magenta, inactive ghost. No calendar widget.

export default function DayPalette({ value, onChange, className = '' }) {
  const days = Array.from({ length: 31 }, (_, i) => i + 1)
  return (
    <div className={`grid grid-cols-7 gap-1.5 ${className}`} role="grid" aria-label="Day of month">
      {days.map((d) => {
        const active = d === value
        return (
          <button
            key={d}
            type="button"
            aria-pressed={active}
            onClick={() => onChange?.(d)}
            className={[
              'h-8 rounded-md text-sm font-medium tabular-nums transition-colors duration-150 border',
              active
                ? 'bg-[rgba(217,70,239,0.22)] border-[rgba(217,70,239,0.50)] text-white'
                : 'bg-[rgba(255,255,255,0.03)] border-transparent text-[rgba(255,255,255,0.55)] hover:bg-[rgba(255,255,255,0.07)] hover:text-white',
            ].join(' ')}
          >
            {d}
          </button>
        )
      })}
    </div>
  )
}
