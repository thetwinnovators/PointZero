// src/components/moneyFlow/v2/SampleBadge.jsx
//
// Demo-data honesty (redesign fix #6): a small consistent pill that marks any
// card rendering hardcoded demo constants while Plaid is unlinked / no real
// data exists yet. Drop it into the card/section header next to the title.

export default function SampleBadge({ className = '' }) {
  return (
    <span
      title="Illustrative sample — not your data. Link a bank or add your own numbers to replace it."
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-[rgba(251,191,36,0.35)] bg-[rgba(251,191,36,0.12)] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#fcd34d] ${className}`}
    >
      Sample data
    </span>
  )
}
