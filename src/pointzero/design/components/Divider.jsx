// src/pointzero/design/components/Divider.jsx — Divider (component library,
// 2026-12-09). Hairline only: 1 px in the line colour, never thicker and
// never coloured. A real <hr>, so screen readers hear a separator; the
// vertical one, between items in a toolbar, is a span with the separator
// role. Prefer space over a divider; use one where space alone does not
// show that two groups are separate.

const SPACE = { none: 'my-0', sm: 'my-3', md: 'my-6', lg: 'my-10' }

/**
 * @param {object} p
 * @param {'none'|'sm'|'md'|'lg'} [p.spacing]  space above and below
 * @param {boolean} [p.inset]                  starts in line with indented content
 * @param {boolean} [p.vertical]               between items in a row
 */
export function Divider({ spacing = 'md', inset = false, vertical = false, className = '' }) {
  if (vertical) return <span role="separator" aria-orientation="vertical" className={`mx-1 inline-block h-6 w-px shrink-0 self-center bg-line ${className}`} />
  return <hr className={`border-0 border-t border-line ${SPACE[spacing] ?? SPACE.md} ${inset ? 'ml-11' : ''} ${className}`} />
}
