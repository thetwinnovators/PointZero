// src/pointzero/ui/brandIcons.jsx — the real marks of the coding tools, from
// simple-icons (user, 2026-12-09: "use the actual logos"). Each takes the
// same props as a lucide icon (size, className), so it drops into RadioCards;
// it fills with the text colour around it, like the other icons.
import { siClaude, siCursor, siGithub } from 'simple-icons'

// Lucide props such as strokeWidth are accepted and ignored.
function brand(icon, name) {
  const Mark = ({ size = 20, className = '' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" className={className} data-pz-brand={name}>
      <path d={icon.path} />
    </svg>
  )
  Mark.displayName = `${name}Mark`
  return Mark
}

export const ClaudeCodeMark = brand(siClaude, 'ClaudeCode')
export const CursorMark = brand(siCursor, 'Cursor')
export const GitHubMark = brand(siGithub, 'GitHub')
