// src/components/ui/Tip.jsx
// Lightweight hover tooltip — pure CSS, no state, no portal.
// Usage: <Tip text="…" pos="top|bottom|left|right"><button>…</button></Tip>
// The children are wrapped in an inline-flex span that carries the group/tip class.

const PLACEMENT = {
  top:    { bottom: 'calc(100% + 6px)', left: '50%',         transform: 'translateX(-50%)' },
  bottom: { top:    'calc(100% + 6px)', left: '50%',         transform: 'translateX(-50%)' },
  right:  { left:   'calc(100% + 6px)', top:  '50%',         transform: 'translateY(-50%)' },
  left:   { right:  'calc(100% + 6px)', top:  '50%',         transform: 'translateY(-50%)' },
}

// block=true renders a block-level wrapper (use when wrapping full-width rows).
// If text is falsy, renders children with no tooltip (safe for optional tips).
export function Tip({ text, children, pos = 'top', className = '', block = false }) {
  if (!text) return <>{children}</>
  return (
    <span className={`relative group/tip ${block ? 'block' : 'inline-flex'} ${className}`}>
      {children}
      <span
        className="pointer-events-none absolute z-50 max-w-[220px] text-center whitespace-normal leading-snug rounded-md px-2.5 py-1.5 text-[10px] opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150"
        style={{
          ...PLACEMENT[pos],
          background: 'rgba(10,14,26,0.96)',
          color:      'rgba(255,255,255,0.72)',
          border:     '1px solid rgba(255,255,255,0.10)',
          boxShadow:  '0 4px 14px rgba(0,0,0,0.5)',
        }}
      >
        {text}
      </span>
    </span>
  )
}
