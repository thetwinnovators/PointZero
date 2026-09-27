// src/data-flow/charts/ColorPicker.tsx
//
// Choosing the colours a chart draws with.
//
// ── One series at a time, and only the ones that exist ───────────────────────
//
// The picker lists the chart's actual series by name, so somebody changing the
// colour of "Europe" is looking at the word Europe rather than at swatch three.
// A chart with one series gets one row; nothing invites you to pick ten colours
// for a chart that draws one.
//
// ── Picking one colour does not mean picking all of them ─────────────────────
//
// Overrides are sparse. Setting the third series leaves the first two on the
// palette, and clearing one puts it back rather than leaving a hole — which is
// why the stored list can be shorter than the number of series and why an
// unset entry falls through to `colorAt`.

import { useEffect, useRef, useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { SERIES_COLORS, colorAt } from './theme.js'

/** A short row of colours worth having to hand. The app's own series palette,
 *  plus a few neutrals a chart often wants for a baseline or a total. */
const SUGGESTED: string[] = [
  ...SERIES_COLORS,
  '#ffffff', '#94a3b8', '#64748b', '#fbbf24', '#f87171', '#2dd4bf',
]

const isHex = (v: string): boolean => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)

export interface ColorPickerProps {
  /** One entry per series the chart actually draws, in order. */
  seriesNames: string[]
  /** The current overrides, sparse and possibly shorter than seriesNames. */
  colors: Array<string | null> | undefined
  /** Called with the next sparse list, or undefined when nothing is overridden. */
  onChange: (colors: Array<string | null> | undefined) => void
}

export default function ColorPicker({ seriesNames, colors, onChange }: ColorPickerProps) {
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const panel = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (editing === null) return
    const close = (e: MouseEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) setEditing(null)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [editing])

  /** The colour a series is currently drawn in, override or palette. */
  const current = (i: number): string => colors?.[i] ?? colorAt(i)

  const setAt = (i: number, value: string | null) => {
    // Null rather than a hole: JSON turns a hole into null anyway, and an
    // explicit null survives the round trip to storage unchanged.
    const next: Array<string | null> = [...(colors ?? [])]
    while (next.length <= i) next.push(null)
    next[i] = value
    // Trailing nulls carry no information; a list of nothing is no list.
    while (next.length > 0 && next[next.length - 1] === null) next.pop()
    onChange(next.length === 0 ? undefined : next)
  }

  const anyOverridden = (colors ?? []).some((c) => typeof c === 'string')

  return (
    <div className="space-y-1.5" data-fm-landmark="data-flow-colours">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-medium text-[color:var(--color-text-secondary)]">
          Colours
        </span>
        {anyOverridden && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]
              text-[color:var(--color-text-tertiary)] transition-colors
              hover:bg-[color:var(--color-bg-glass)] hover:text-white"
          >
            <RotateCcw size={10} aria-hidden="true" /> Reset
          </button>
        )}
      </div>

      <ul className="space-y-1">
        {seriesNames.map((name, i) => (
          <li key={`${name}-${i}`} className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(current(i))
                setEditing(editing === i ? null : i)
              }}
              aria-label={`Change the colour for ${name}`}
              className="h-5 w-5 shrink-0 rounded transition-transform hover:scale-110
                focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
              style={{
                background: current(i),
                border: '1px solid rgba(255,255,255,0.18)',
              }}
            />
            <span className="min-w-0 flex-1 truncate text-[11.5px]
              text-[color:var(--color-text-secondary)]">
              {name}
            </span>

            {editing === i && (
              <div
                ref={panel}
                className="absolute left-0 top-7 z-30 w-56 rounded-lg border
                  border-[color:var(--color-border-default)] bg-[#0b0d18] p-2.5 shadow-xl"
              >
                <div className="mb-2 grid grid-cols-8 gap-1">
                  {SUGGESTED.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => { setAt(i, c); setEditing(null) }}
                      aria-label={c}
                      title={c}
                      className="relative h-5 w-5 rounded transition-transform hover:scale-110
                        focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
                      style={{ background: c, border: '1px solid rgba(255,255,255,0.16)' }}
                    >
                      {current(i).toLowerCase() === c.toLowerCase() && (
                        <Check
                          size={11}
                          className="absolute inset-0 m-auto"
                          style={{ color: 'rgba(0,0,0,0.7)' }}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  {/* The platform picker, for anything not on the row above. */}
                  <input
                    type="color"
                    value={isHex(draft) ? draft : current(i)}
                    onChange={(e) => { setDraft(e.target.value); setAt(i, e.target.value) }}
                    aria-label={`Pick any colour for ${name}`}
                    className="h-6 w-8 shrink-0 cursor-pointer rounded border
                      border-[color:var(--color-border-default)] bg-transparent p-0"
                  />
                  <input
                    type="text"
                    value={draft}
                    spellCheck={false}
                    onChange={(e) => {
                      const v = e.target.value
                      setDraft(v)
                      // Applied as soon as it is a colour, so typing a valid
                      // value shows immediately and a half-typed one changes
                      // nothing rather than blanking the series.
                      if (isHex(v)) setAt(i, v)
                    }}
                    placeholder="#d946ef"
                    className={`min-w-0 flex-1 rounded border bg-[color:var(--color-bg-input)]
                      px-1.5 py-1 font-mono text-[11px] text-[color:var(--color-text-primary)]
                      focus:outline-none ${isHex(draft) || draft === ''
                        ? 'border-[color:var(--color-border-default)]'
                        : 'border-[color:var(--color-danger)]'}`}
                  />
                </div>

                {!isHex(draft) && draft !== '' && (
                  <p className="mt-1 text-[10.5px]" style={{ color: 'var(--color-danger)' }}>
                    A colour looks like #d946ef.
                  </p>
                )}

                {colors?.[i] !== undefined && (
                  <button
                    type="button"
                    onClick={() => { setAt(i, null); setEditing(null) }}
                    className="mt-2 w-full rounded px-2 py-1 text-[11px]
                      text-[color:var(--color-text-tertiary)] transition-colors
                      hover:bg-[color:var(--color-bg-glass)] hover:text-white"
                  >
                    Back to the default
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
