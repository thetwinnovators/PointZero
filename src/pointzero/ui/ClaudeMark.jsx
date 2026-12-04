// src/pointzero/ui/ClaudeMark.jsx — a small mark for Claude next to the name
// of the person whose account it came in through (user, 2026-12-04). A
// stand-in sparkle drawn here, in the Claude token colour; swap in the
// official mark if you have the asset and the right to use it.

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315]

export default function ClaudeMark({ size = 16, label, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 fill-claude ${className}`}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'} data-pz-claude-mark="">
      {RAYS.map((deg, i) => (
        <rect key={deg} x="10.6" y={i % 2 ? 3.5 : 1.5} width="2.8" height={i % 2 ? 8.5 : 10.5} rx="1.4" transform={`rotate(${deg} 12 12)`} />
      ))}
    </svg>
  )
}
