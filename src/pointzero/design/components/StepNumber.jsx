// src/pointzero/design/components/StepNumber.jsx — the number of a step or a
// question, written .01, .02, .03 with the point in teal (user, 2026-12-09:
// "make the numbers larger and reformat them to read .01, .02, .03").
// Hidden from screen readers: the list or heading around it gives the order.
// Teal and bold, point and digits alike (user, 2026-12-09).
// size: "md" (20 px, h3), "lg" (24 px, h2) or "xl" (h1, to fill a tall row).

const SIZE = { md: 'text-h3', lg: 'text-h2', xl: 'text-h1' }

export function StepNumber({ n, size = 'lg', className = '' }) {
  return (
    <span aria-hidden="true" data-pz-step-number="" className={`shrink-0 font-data font-bold leading-none tabular-nums text-primary ${SIZE[size] ?? SIZE.lg} ${className}`}>
      <span className="text-primary">.</span>{String(n).padStart(2, '0')}
    </span>
  )
}
