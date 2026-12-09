// src/pointzero/ui/ClaudeMark.jsx — a small mark for Claude next to the name
// of the person whose account it came in through (user, 2026-12-04). The real
// Claude mark from simple-icons (user, 2026-12-09: "use the actual logos"),
// in the Claude token colour.
import { siClaude } from 'simple-icons'

export default function ClaudeMark({ size = 16, label, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 fill-claude ${className}`}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'} data-pz-claude-mark="">
      <path d={siClaude.path} />
    </svg>
  )
}
