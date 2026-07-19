// src/views/components/Scorecard.jsx
import {
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
  Customized,
} from 'recharts'

import { normalizeScoreEntry, pillarColor, scoreAnchorFor } from '../../venture-flow/ventureFlowShared.js'

// ── Helpers ───────────────────────────────────────────────────────────────────

// Pillar and sub-factor scores live on the 1–10 domain — use the shared
// pillarColor scale, never ScoreRing's 0–100 scoreColor.

function anchorTitle(score) {
  const a = scoreAnchorFor(score)
  return a ? `${score}/10 — ${a.label}: ${a.description}` : `${score}/10`
}

// ── 3-D horizontal cylinder sub-factor chart ─────────────────────────────────

const VB_W    = 300   // SVG viewBox width
const LBL_W   = 118  // label region width
const SCR_W   = 22   // score region width
const BAR_X0  = LBL_W + 4           // bar start x
const BAR_MAX = VB_W - BAR_X0 - SCR_W - 4  // max bar length (~152)
const BAR_H   = 9    // cylinder diameter
const CAP_RX  = 3    // ellipse x-radius for depth effect
const ROW_H   = 20   // height per row

function HorizCylinderChart({ factors }) {
  if (!factors?.length) return null
  const svgH = factors.length * ROW_H + 4

  return (
    <svg
      width="100%"
      height={svgH}
      viewBox={`0 0 ${VB_W} ${svgH}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ display: 'block', overflow: 'visible' }}
    >
      {factors.map((f, i) => {
        const col  = pillarColor(f.score)
        const cy   = i * ROW_H + ROW_H / 2
        const y0   = cy - BAR_H / 2
        const w    = Math.max(CAP_RX * 2, (f.score / 10) * BAR_MAX)
        const rx   = CAP_RX

        return (
          <g key={f.name}>
            <title>{`${f.name}: ${anchorTitle(f.score)}`}</title>
            {/* Label */}
            <text
              x={0} y={cy + 1}
              dominantBaseline="middle"
              fontSize={9} fill="rgba(255,255,255,0.52)"
              fontFamily="inherit"
              style={{ userSelect: 'none' }}
            >
              {f.name.length > 20 ? f.name.slice(0, 19) + '…' : f.name}
            </text>

            {/* Track */}
            <rect x={BAR_X0 + rx} y={y0} width={BAR_MAX - rx * 2} height={BAR_H}
              fill={col} fillOpacity={0.08} />
            <ellipse cx={BAR_X0 + rx} cy={cy} rx={rx} ry={BAR_H / 2}
              fill={col} fillOpacity={0.10} />
            <ellipse cx={BAR_X0 + BAR_MAX - rx} cy={cy} rx={rx} ry={BAR_H / 2}
              fill={col} fillOpacity={0.08} />

            {/* Filled cylinder body */}
            <rect x={BAR_X0 + rx} y={y0} width={Math.max(0, w - rx * 2)} height={BAR_H}
              fill={col} fillOpacity={0.68} />
            {/* Top highlight strip */}
            <rect x={BAR_X0 + rx} y={y0} width={Math.max(0, w - rx * 2)} height={BAR_H * 0.28}
              fill="white" fillOpacity={0.10} />
            {/* Back cap (far left edge, dimmer) */}
            <ellipse cx={BAR_X0 + rx} cy={cy} rx={rx} ry={BAR_H / 2}
              fill={col} fillOpacity={0.22} />
            {/* Front cap (right face, brighter) */}
            <ellipse cx={BAR_X0 + w - rx} cy={cy} rx={rx} ry={BAR_H / 2}
              fill={col} fillOpacity={0.95} />

            {/* Score number */}
            <text
              x={VB_W - SCR_W + 2} y={cy + 1}
              dominantBaseline="middle" textAnchor="end"
              fontSize={9} fontWeight="700"
              fill={col} fillOpacity={0.9}
              fontFamily="inherit"
              style={{ userSelect: 'none' }}
            >
              {f.score}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Scorecard({ scorecard }) {
  if (!scorecard) return null

  const { pillars, drivers, detractors } = scorecard

  // Build radar data — pillar scores are 1–10, so the radar is anchored to a
  // fixed 0–10 domain (fullMark + PolarRadiusAxis below), not auto-scaled.
  const radarData = pillars
    ? Object.entries(pillars).map(([name, val]) => ({
        subject: name,
        score: val?.score ?? 0,
        fullMark: 10,
      }))
    : []

  // Build pillar groups (each with their sub-factors) for the grouped bar chart
  const pillarGroups = pillars
    ? Object.entries(pillars).map(([pillarName, val]) => ({
        name: pillarName,
        score: val?.score ?? 0,
        factors: (val?.subFactors ?? []).map((sf) => ({
          name: sf.name,
          score: sf.score ?? 0,
        })),
      }))
    : []

  const hasRadar      = radarData.length > 0
  const hasSubFactors = pillarGroups.some((g) => g.factors.length > 0)
  const hasDrivers    = drivers?.length > 0
  const hasDetractors = detractors?.length > 0

  return (
    <div className="space-y-6">

      {/* ── 2 & 3. Left: Radar + insight cards  |  Right: Sub-factor bar ── */}
      {(hasRadar || hasSubFactors || hasDrivers || hasDetractors) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">

          {/* ── Left column: radar + drivers + detractors ── */}
          <div className="space-y-5">

            {hasRadar && (
              <div className="glass-panel rounded-xl p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-3">
                  Pillar Breakdown
                </div>
                <ResponsiveContainer width="100%" height={280}>
                  <RadarChart data={radarData} margin={{ top: 10, right: 20, bottom: 10, left: 20 }}>
                    {/* Inject radial gradient: teal center → magenta outer */}
                    <Customized component={({ cx, cy, outerRadius }) => (
                      <defs>
                        <radialGradient
                          id="radarScoreGrad"
                          cx={cx} cy={cy} r={outerRadius ?? 104}
                          gradientUnits="userSpaceOnUse"
                        >
                          <stop offset="0%"   stopColor="#14b8a6" stopOpacity="0.55" />
                          <stop offset="60%"  stopColor="#a855f7" stopOpacity="0.38" />
                          <stop offset="100%" stopColor="#ec4899" stopOpacity="0.22" />
                        </radialGradient>
                      </defs>
                    )} />
                    <PolarGrid stroke="rgba(255,255,255,0.08)" />
                    <PolarAngleAxis
                      dataKey="subject"
                      tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 11 }}
                    />
                    {/* Anchor the radius axis to the 1–10 pillar domain */}
                    <PolarRadiusAxis domain={[0, 10]} tick={false} axisLine={false} />
                    <Radar
                      dataKey="score"
                      fill="url(#radarScoreGrad)"
                      stroke="rgba(236,72,153,0.7)"
                      strokeWidth={1.5}
                      dot={{ fill: 'rgba(236,72,153,0.95)', r: 3, strokeWidth: 0 }}
                    />
                  </RadarChart>
                </ResponsiveContainer>

                {/* Pillar score metrics — scores are 1–10, so fill = score×10% */}
                <div className="mt-3 pt-3 space-y-2" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                  {radarData.map((d) => (
                    <div key={d.subject} className="flex items-center gap-3" title={anchorTitle(d.score)}>
                      <span className="text-[11px] text-white/50 w-28 flex-shrink-0">{d.subject}</span>
                      <div className="flex-1 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(0, Math.min(10, d.score)) * 10}%`,
                            background: pillarColor(d.score),
                            opacity: 0.75,
                          }}
                        />
                      </div>
                      <span
                        className="text-[12px] font-bold tabular-nums w-8 text-right flex-shrink-0"
                        style={{ color: pillarColor(d.score) }}
                      >
                        {d.score}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasDrivers && (
              <div className="glass-panel rounded-xl p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-3">
                  What&apos;s driving the score
                </div>
                <ul className="space-y-2.5">
                  {drivers.map((d, i) => {
                    const { label, detail } = normalizeScoreEntry(d)
                    return (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <span style={{ color: 'var(--color-success)' }} className="mt-0.5 text-base leading-none flex-shrink-0">▲</span>
                        <div className="min-w-0">
                          <div className="text-white/80 font-medium">{label}</div>
                          {detail && <div className="text-white/50 text-[12px] leading-relaxed mt-0.5">{detail}</div>}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {hasDetractors && (
              <div className="glass-panel rounded-xl p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-3">
                  What&apos;s pulling it down
                </div>
                <ul className="space-y-2.5">
                  {detractors.map((d, i) => {
                    const { label, detail } = normalizeScoreEntry(d)
                    return (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <span style={{ color: 'var(--color-warning)' }} className="mt-0.5 text-base leading-none flex-shrink-0">▼</span>
                        <div className="min-w-0">
                          <div className="text-white/80 font-medium">{label}</div>
                          {detail && <div className="text-white/50 text-[12px] leading-relaxed mt-0.5">{detail}</div>}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

          </div>

          {/* ── Right column: sub-factor bar chart ── */}
          {hasSubFactors && (
            <div className="glass-panel rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40 mb-4">
                Sub-Factor Scores
              </div>
              {/* Grouped sections — one mini bar chart per pillar */}
              <div className="space-y-5">
                {pillarGroups.map((group) => (
                  <div key={group.name}>
                    {/* Pillar divider header */}
                    <div className="flex items-center gap-2 mb-2" title={anchorTitle(group.score)}>
                      <span
                        className="text-[10px] font-bold uppercase tracking-widest flex-shrink-0"
                        style={{ color: pillarColor(group.score) }}
                      >
                        {group.name}
                      </span>
                      <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.07)' }} />
                      <span
                        className="text-[11px] font-bold tabular-nums flex-shrink-0"
                        style={{ color: pillarColor(group.score) }}
                      >
                        {group.score}
                      </span>
                    </div>

                    {/* 3-D cylinder chart for this group */}
                    {group.factors.length > 0 && (
                      <HorizCylinderChart factors={group.factors} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}

    </div>
  )
}
