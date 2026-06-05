// src/components/moneyFlow/v2/MoneyDial.jsx
//
// Slider + editable number field (Redesign Spec §2.9). Drag updates the field,
// typing updates the slider. Range-aware increments (arrow keys scale with the
// max). Teal-gradient track, magenta thumb, live tooltip on drag. No native
// range input — full control over the look.

import { useRef, useState } from 'react'

const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const snap = (n, step) => Math.round(n / step) * step

// Arrow-key / drag granularity scales with the field's magnitude (spec: $1 /
// $50 / $1000 depending on scale).
function rangeStep(max) {
  if (max <= 100) return 1
  if (max <= 1000) return 5
  if (max <= 10000) return 50
  if (max <= 100000) return 500
  return 1000
}

export default function MoneyDial({
  value = 0,
  onChange,
  min = 0,
  max = 10000,
  fieldMax,        // optional higher cap for the typed field — lets the slider top out at `max` while manual entry goes higher
  step,
  prefix = '$',
  suffix = '',
  className = '',
}) {
  const trackRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [draft, setDraft] = useState(null) // local edit buffer; null = mirror prop

  const fieldCap = fieldMax ?? max
  const v = clamp(Number(value) || 0, min, max)            // slider domain (pinned at max)
  const fieldV = clamp(Number(value) || 0, min, fieldCap)  // typed field (can exceed max)
  const stepSize = step ?? rangeStep(max)
  const pct = ((v - min) / (max - min || 1)) * 100

  const setFromClientX = (clientX) => {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = clamp((clientX - rect.left) / (rect.width || 1), 0, 1)
    onChange?.(clamp(snap(min + ratio * (max - min), stepSize), min, max))
  }

  const onPointerDown = (e) => {
    setDragging(true)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setFromClientX(e.clientX)
  }
  const onPointerMove = (e) => {
    if (dragging) setFromClientX(e.clientX)
  }
  const onPointerUp = (e) => {
    setDragging(false)
    e.currentTarget.releasePointerCapture?.(e.pointerId)
  }
  const onKeyDown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault()
      onChange?.(clamp(snap(v + stepSize, stepSize), min, max))
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault()
      onChange?.(clamp(snap(v - stepSize, stepSize), min, max))
    }
  }

  const display = draft !== null ? draft : String(fieldV)
  const onFieldChange = (e) => {
    const raw = e.target.value
    setDraft(raw)
    const n = parseFloat(raw.replace(/[^0-9.]/g, ''))
    if (Number.isFinite(n)) onChange?.(clamp(n, min, fieldCap))
  }

  return (
    <div className={`select-none ${className}`}>
      <div className="inline-flex items-center rounded-lg border border-[rgba(255,255,255,0.10)] bg-[rgba(255,255,255,0.05)] px-3 py-2 focus-within:border-[rgba(217,70,239,0.45)] transition-colors">
        {prefix ? <span className="money text-[rgba(255,255,255,0.50)] text-sm mr-0.5">{prefix}</span> : null}
        <input
          inputMode="decimal"
          value={display}
          onChange={onFieldChange}
          onFocus={() => setDraft(String(fieldV))}
          onBlur={() => setDraft(null)}
          aria-label="amount"
          className="money bg-transparent outline-none text-white text-sm w-24 tabular-nums"
        />
        {suffix ? <span className="money text-[rgba(255,255,255,0.50)] text-sm ml-0.5">{suffix}</span> : null}
      </div>

      <div className="relative mt-3 pt-2 pb-1">
        <div
          ref={trackRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          className="relative h-1.5 rounded-full bg-[rgba(255,255,255,0.10)] cursor-pointer touch-none"
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${pct}%`, background: '#2dd4bf' }}
          />
          <div
            role="slider"
            tabIndex={0}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={v}
            onKeyDown={onKeyDown}
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-2 border-[#2dd4bf] outline-none focus-visible:ring-2 focus-visible:ring-[rgba(45,212,191,0.55)]"
            style={{ left: `${pct}%` }}
          />
          {dragging ? (
            <div
              className="money pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-md border border-[rgba(255,255,255,0.12)] bg-[#1a1535] px-2 py-0.5 text-xs text-white"
              style={{ left: `${pct}%` }}
            >
              {prefix}
              {v.toLocaleString()}
              {suffix}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
