// src/components/moneyFlow/v2/PresetChips.jsx
//
// Two modes (Redesign Spec §2.9 + reference gallery):
//  - single (default): single-select type/category picker. Active teal.
//  - multi: multi-add seeding chips for list-building (bills/subs). Each chip
//    toggles; selected shows a check (magenta), unselected a +. `value` is an
//    array, `onChange` receives the next array.

import { Plus, Check } from 'lucide-react'

export default function PresetChips({ options = [], value, onChange, multi = false, className = '' }) {
  if (multi) {
    const selected = Array.isArray(value) ? value : []
    const toggle = (v) => {
      const has = selected.includes(v)
      onChange?.(has ? selected.filter((x) => x !== v) : [...selected, v])
    }
    return (
      <div className={`grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))] ${className}`}>
        {options.map((opt) => {
          const on = selected.includes(opt.value)
          return (
            <button aria-label="Toggle"
              key={opt.value}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(opt.value)}
              className={[
                'flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium border transition-all duration-150',
                on
                  ? 'bg-[rgba(217,70,239,0.15)] border-[rgba(217,70,239,0.45)] text-white'
                  : 'bg-[rgba(255,255,255,0.03)] border-[rgba(255,255,255,0.08)] text-[rgba(255,255,255,0.70)] hover:border-[rgba(255,255,255,0.18)] hover:text-white',
              ].join(' ')}
            >
              <span className="truncate">{opt.label}</span>
              {on ? (
                <Check size={15} className="flex-shrink-0 text-[#e879f9]" />
              ) : (
                <Plus size={15} className="flex-shrink-0 text-[rgba(255,255,255,0.40)]" />
              )}
            </button>
          )
        })}
      </div>
    )
  }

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
              'px-4 py-2 rounded-xl text-sm font-semibold transition-all duration-150 border',
              active
                ? 'bg-[rgba(45,212,191,0.18)] border-[rgba(45,212,191,0.50)] text-[#99f6e4]'
                : 'bg-[rgba(255,255,255,0.04)] border-[rgba(255,255,255,0.08)] text-[rgba(255,255,255,0.70)] hover:text-white hover:border-[rgba(45,212,191,0.35)]',
            ].join(' ')}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
