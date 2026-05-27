// src/views/components/Scorecard.jsx
import {
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Cell,
  Tooltip,
} from 'recharts'

// ── Helpers ───────────────────────────────────────────────────────────────────

function scoreColor(n) {
  if (n >= 75) return 'var(--color-success)'
  if (n >= 60) return '#a78bfa'
  if (n >= 45) return 'var(--color-warning)'
  return 'var(--color-danger)'
}

function barColor(score) {
  if (score >= 7) return 'var(--color-success)'
  if (score >= 5) return 'var(--color-info)'
  return 'var(--color-warning)'
}

// ── ScoreRing (inline — VentureFlowDetail doesn't export it) ──────────────────

function ScoreRing({ score, size = 72 }) {
  const r    = size * 0.39
  const circ = 2 * Math.PI * r
  const fill = circ * (score / 100)
  const col  = scoreColor(score)
  const cx   = size / 2
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ flexShrink: 0 }}
    >
      <circle
        cx={cx} cy={cx} r={r}
        fill="none"
        stroke="var(--color-bg-glass-strong)"
        strokeWidth="5"
      />
      <circle
        cx={cx} cy={cx} r={r}
        fill="none"
        stroke={col}
        strokeWidth="5"
        strokeDasharray={`${fill} ${circ - fill}`}
        strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cx})`}
        style={{ opacity: 0.9, transition: 'stroke-dasharray 0.6s ease' }}
      />
      <text
        x={cx} y={cx + 5}
        textAnchor="middle"
        fill={col}
        fontSize={size * 0.22}
        fontWeight="700"
      >
        {score}
      </text>
    </svg>
  )
}

// ── Custom Tooltip for horizontal bar chart ───────────────────────────────────

function SubFactorTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div
      className="rounded-lg px-3 py-2 text-xs"
      style={{
        background: 'rgba(15,15,20,0.92)',
        border: '1px solid rgba(255,255,255,0.1)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <div className="font-medium text-white/90">{d.name}</div>
      <div className="text-white/55 mt-0.5">{d.pillar}</div>
      <div className="mt-1 font-semibold" style={{ color: barColor(d.score) }}>
        {d.score} / 10
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Scorecard({ scorecard }) {
  if (!scorecard) return null

  const { pillars, compositeScore, drivers, detractors } = scorecard

  // Build radar data
  const radarData = pillars
    ? Object.entries(pillars).map(([name, val]) => ({
        subject: name,
        score: val?.score ?? 0,
        fullMark: 100,
      }))
    : []

  // Build flat sub-factor data for horizontal bar
  const subFactorData = pillars
    ? Object.entries(pillars).flatMap(([pillarName, val]) =>
        (val?.subFactors ?? []).map((sf) => ({
          pillar: pillarName,
          name: sf.name,
          score: sf.score ?? 0,
        }))
      )
    : []

  const hasRadar      = radarData.length > 0
  const hasSubFactors = subFactorData.length > 0
  const hasDrivers    = drivers?.length > 0
  const hasDetractors = detractors?.length > 0

  const barChartHeight = Math.max(200, subFactorData.length * 22)

  return (
    <div className="space-y-6">

      {/* ── 1. Composite score ring ── */}
      {compositeScore != null && (
        <div className="flex flex-col items-center gap-2">
          <ScoreRing score={compositeScore} size={96} />
          <div className="text-xs text-white/50 uppercase tracking-wider">
            Composite Score
          </div>
        </div>
      )}

      {/* ── 2. Radar chart ── */}
      {hasRadar && (
        <div className="glass-panel rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-3">
            Pillar Breakdown
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <RadarChart data={radarData} margin={{ top: 10, right: 20, bottom: 10, left: 20 }}>
              <PolarGrid stroke="rgba(255,255,255,0.08)" />
              <PolarAngleAxis
                dataKey="subject"
                tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 11 }}
              />
              <Radar
                dataKey="score"
                fill="rgba(99,102,241,0.25)"
                stroke="rgba(99,102,241,0.7)"
                strokeWidth={1.5}
                dot={false}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* ── 3. Horizontal bar chart (sub-factors) ── */}
      {hasSubFactors && (
        <div className="glass-panel rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-3">
            Sub-Factor Scores
          </div>
          <ResponsiveContainer width="100%" height={barChartHeight}>
            <BarChart
              data={subFactorData}
              layout="vertical"
              margin={{ top: 0, right: 16, bottom: 0, left: 0 }}
            >
              <XAxis
                type="number"
                domain={[0, 10]}
                tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={160}
                tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<SubFactorTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
              <Bar dataKey="score" radius={[0, 3, 3, 0]} maxBarSize={12}>
                {subFactorData.map((entry, idx) => (
                  <Cell key={idx} fill={barColor(entry.score)} fillOpacity={0.85} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* ── 4. Drivers ── */}
      {hasDrivers && (
        <div className="glass-panel rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-3">
            What&apos;s driving the score
          </div>
          <ul className="space-y-2">
            {drivers.map((d, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <span style={{ color: 'var(--color-success)' }} className="mt-0.5 text-base leading-none">
                  ▲
                </span>
                <span className="text-white/75">{d}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ── 5. Detractors ── */}
      {hasDetractors && (
        <div className="glass-panel rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-3">
            What&apos;s pulling it down
          </div>
          <ul className="space-y-2">
            {detractors.map((d, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <span style={{ color: 'var(--color-warning)' }} className="mt-0.5 text-base leading-none">
                  ▼
                </span>
                <span className="text-white/75">{d}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

    </div>
  )
}
