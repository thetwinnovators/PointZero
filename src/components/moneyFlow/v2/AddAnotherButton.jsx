// src/components/moneyFlow/v2/AddAnotherButton.jsx
//
// Persistent ghost button below repeatable lists (Redesign Spec §2.9). No cap.

import { Plus } from 'lucide-react'

export default function AddAnotherButton({ label = 'Add another', onClick, className = '' }) {
  return (
    <button aria-label="Add"
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-[rgba(255,255,255,0.62)] border border-dashed border-[rgba(255,255,255,0.14)] hover:text-white hover:border-[rgba(217,70,239,0.40)] transition-colors ${className}`}
    >
      <Plus size={15} strokeWidth={2.2} />
      {label}
    </button>
  )
}
