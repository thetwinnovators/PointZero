// src/components/moneyFlow/v2/MonthYearPicker.jsx
//
// Two side-by-side dropdowns, no calendar (Redesign Spec §2.9). Goal target
// dates only need month granularity. value: { month: 1-12, year: YYYY }.

import Dropdown from './Dropdown.jsx'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export default function MonthYearPicker({ value = {}, onChange, yearsAhead = 30, className = '' }) {
  const thisYear = new Date().getFullYear()
  const monthOpts = MONTHS.map((m, i) => ({ value: i + 1, label: m }))
  const yearOpts = Array.from({ length: yearsAhead + 1 }, (_, i) => ({
    value: thisYear + i,
    label: String(thisYear + i),
  }))
  return (
    <div className={`grid grid-cols-2 gap-2 ${className}`}>
      <Dropdown options={monthOpts} value={value.month} placeholder="Month" onChange={(m) => onChange?.({ ...value, month: m })} />
      <Dropdown options={yearOpts} value={value.year} placeholder="Year" onChange={(y) => onChange?.({ ...value, year: y })} />
    </div>
  )
}
