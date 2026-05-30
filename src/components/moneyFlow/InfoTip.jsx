import { useState, useId } from 'react'

export default function InfoTip({ label }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen(v => !v)}
        className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-semibold"
        style={{
          background: 'rgba(255,255,255,0.06)',
          color: 'rgba(255,255,255,0.55)',
          border: '1px solid rgba(255,255,255,0.10)',
          lineHeight: 1,
        }}
      >i</button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className="absolute z-50 top-full mt-1 right-0 w-56 mf-tooltip text-[11px] leading-snug"
          style={{ color: 'rgba(255,255,255,0.78)' }}
        >
          {label}
        </span>
      )}
    </span>
  )
}
