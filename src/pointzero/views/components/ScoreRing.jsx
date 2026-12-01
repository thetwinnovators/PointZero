// src/pointzero/views/components/ScoreRing.jsx

export function scoreColor(n) {
  if (n >= 75) return 'var(--color-success)'
  if (n >= 60) return '#a78bfa'
  if (n >= 45) return 'var(--color-warning)'
  return 'var(--color-danger)'
}

export default function ScoreRing({ score, size = 72, fontScale = 0.24, strokeWidth = 5, textColor }) {
  const safeScore = Number.isFinite(Number(score))
    ? Math.max(0, Math.min(100, Number(score)))
    : 0
  const r    = size * 0.39
  const circ = 2 * Math.PI * r
  const fill = circ * (safeScore / 100)
  const col  = scoreColor(safeScore)
  const cx   = size / 2
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--color-bg-glass-strong)" strokeWidth={strokeWidth} />
      <circle
        cx={cx} cy={cx} r={r}
        fill="none"
        stroke={col}
        strokeWidth={strokeWidth}
        strokeDasharray={`${fill} ${circ - fill}`}
        style={{ opacity: safeScore > 0 ? 0.9 : 0, transition: 'stroke-dasharray 0.6s ease' }}
        strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cx})`}
      />
      <text
        x={cx} y={cx + 5}
        textAnchor="middle"
        fill={textColor ?? col}
        fontSize={size * fontScale}
        fontWeight="700"
        fontFamily="var(--font-sans)"
      >
        {Number.isFinite(Number(score)) ? Math.round(safeScore) : '—'}
      </text>
    </svg>
  )
}
