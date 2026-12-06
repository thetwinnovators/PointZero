// src/pointzero/views/components/Scorecard.jsx
// Displays a scorecard it is given: pillar radar, per-pillar bars, drivers and
// detractors. Nothing here computes or alters a score.
import { TrendingUp, TrendingDown } from 'lucide-react'
import {
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
} from 'recharts'

import { normalizeScoreEntry, scoreAnchorFor } from '../../core/shared.js'

// ── Helpers ───────────────────────────────────────────────────────────────────

// Pillar and sub-factor scores live on the 1–10 domain.

function anchorTitle(score) {
  const a = scoreAnchorFor(score)
  return a ? `${score}/10 — ${a.label}: ${a.description}` : `${score}/10`
}

function barPercent(score) {
  const n = Number(score)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(10, n)) * 10
}

// One labelled bar: label, bar in the primary colour, the number written beside it.
function ScoreBar({ label, score, labelWidth = 'w-32' }) {
  return (
    <div className="flex items-center gap-3" title={anchorTitle(score)}>
      <span className={`${labelWidth} shrink-0 text-caption font-normal text-ink-soft`}>{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-xs bg-subtle">
        <div className="h-full rounded-xs bg-primary" style={{ width: `${barPercent(score)}%` }} />
      </div>
      <span className="w-12 shrink-0 text-right text-caption font-semibold tabular-nums text-ink">
        {score}/10
      </span>
    </div>
  )
}

function Panel({ title, children, ...rest }) {
  return (
    <section {...rest} className="rounded-xl bg-page p-4 shadow-card">
      <h3 className="mb-3 text-body font-semibold text-title">{title}</h3>
      {children}
    </section>
  )
}

function InsightList({ items, Icon, kindLabel }) {
  return (
    <ul className="space-y-2.5">
      {items.map((d, i) => {
        const { label, detail } = normalizeScoreEntry(d)
        return (
          <li key={i} className="flex items-start gap-2 text-body text-ink">
            <Icon size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink" aria-hidden="true" />
            <div className="min-w-0">
              <span className="sr-only">{kindLabel}: </span>
              <div className="font-medium">{label}</div>
              {detail && <div className="mt-0.5 text-caption font-normal text-ink-soft">{detail}</div>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function Scorecard({ scorecard }) {
  if (!scorecard) return null

  const { pillars, drivers, detractors } = scorecard

  // Pillar scores are 1–10, so the radar is anchored to a fixed 0–10 domain.
  const radarData = pillars
    ? Object.entries(pillars).map(([name, val]) => ({
        subject: name,
        score: val?.score ?? 0,
        fullMark: 10,
      }))
    : []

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

  if (!(hasRadar || hasSubFactors || hasDrivers || hasDetractors)) return null

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
      <div className="space-y-5">
        {hasRadar && (
          <Panel data-pz-id="decide.scorecard.pillars" title="Pillar breakdown">
            <ResponsiveContainer width="100%" height={280}>
              <RadarChart data={radarData} margin={{ top: 10, right: 20, bottom: 10, left: 20 }}>
                <PolarGrid stroke="var(--color-line)" />
                <PolarAngleAxis
                  dataKey="subject"
                  tick={{ fill: 'var(--color-ink)', fontSize: 12 }}
                />
                <PolarRadiusAxis domain={[0, 10]} tick={false} axisLine={false} />
                <Radar
                  dataKey="score"
                  fill="var(--color-primary-soft)"
                  fillOpacity={0.6}
                  stroke="var(--color-primary)"
                  strokeWidth={1.5}
                  dot={{ fill: 'var(--color-primary)', r: 3, strokeWidth: 0 }}
                />
              </RadarChart>
            </ResponsiveContainer>

            <div className="mt-3 space-y-2 border-t border-line pt-3">
              {radarData.map((d) => (
                <ScoreBar key={d.subject} label={d.subject} score={d.score} />
              ))}
            </div>
          </Panel>
        )}

        {hasDrivers && (
          <Panel data-pz-id="decide.scorecard.drivers" title="What's driving the score">
            <InsightList items={drivers} Icon={TrendingUp} kindLabel="Raises the score" />
          </Panel>
        )}

        {hasDetractors && (
          <Panel data-pz-id="decide.scorecard.detractors" title="What's pulling it down">
            <InsightList items={detractors} Icon={TrendingDown} kindLabel="Lowers the score" />
          </Panel>
        )}
      </div>

      {hasSubFactors && (
        // One card per pillar (user, 2026-12-06), under one heading.
        <section data-pz-id="decide.scorecard.subfactors" className="flex flex-col gap-3">
          <h3 className="text-body font-semibold text-title">Sub-factor scores</h3>
          <div className="flex flex-col gap-3">
            {pillarGroups.map((group) => (
              <div key={group.name} className="rounded-xl bg-page p-4 shadow-card">
                <div
                  className="mb-2 flex items-center gap-2 border-b border-line pb-1"
                  title={anchorTitle(group.score)}
                >
                  <span className="text-caption font-semibold text-primary">{group.name}</span>
                  <span className="ml-auto text-caption font-semibold tabular-nums text-ink">
                    {group.score}/10
                  </span>
                </div>
                {group.factors.length > 0 && (
                  <div className="space-y-1.5">
                    {group.factors.map((f) => (
                      <ScoreBar key={f.name} label={f.name} score={f.score} labelWidth="w-40" />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
