// src/components/moneyFlow/v2/PillRow.jsx
//
// Single-select pill group for <=6 options (Redesign Spec §2.9). Active pill
// teal, inactive ghost. options: [{ value, label }].

export default function PillRow({ options = [], value, onChange, className = '' }) {
  return (
    <div className={`flex flex-wrap gap-2 ${className}`} role="radiogroup">
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange?.(opt.value)}
            className={[
              'px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors duration-150 border',
              active
                ? 'bg-[rgba(45,212,191,0.16)] border-[rgba(45,212,191,0.45)] text-[#5eead4]'
                : 'bg-[rgba(255,255,255,0.03)] border-[rgba(255,255,255,0.08)] text-[rgba(255,255,255,0.62)] hover:text-white hover:border-[rgba(45,212,191,0.30)]',
            ].join(' ')}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
