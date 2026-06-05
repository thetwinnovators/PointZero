// src/views/sitemap/HealthPanel.jsx
// Repo Health and Diagnostics panel components for the Sitemap page (Phase 4).

import { useState, useEffect } from 'react'
import { CheckCircle2, AlertTriangle, XCircle, RefreshCw } from 'lucide-react'
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { useNavigate } from 'react-router-dom'

// ── Storage helpers ────────────────────────────────────────────────────────────

const REPO_KEY = 'flowagent.repoHealth.history'
const DIAG_KEY = 'flowagent.diagnostics.history'

export function getRepoHistory() { try { return JSON.parse(localStorage.getItem(REPO_KEY) ?? '[]') } catch { return [] } }
export function getDiagHistory() { try { return JSON.parse(localStorage.getItem(DIAG_KEY) ?? '[]') } catch { return [] } }

// ── Status helpers ─────────────────────────────────────────────────────────────

function statusFromScore(score) {
  if (score == null) return 'unknown'
  if (score >= 80) return 'healthy'
  if (score >= 50) return 'warning'
  return 'critical'
}

const STATUS_META = {
  healthy:  { Icon: CheckCircle2,  color: 'text-teal-400',  bg: 'bg-teal-500/10',  border: 'border-teal-500/25',  label: '✓ Healthy'  },
  warning:  { Icon: AlertTriangle, color: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/25', label: '⚠ Issues detected' },
  critical: { Icon: XCircle,       color: 'text-red-400',   bg: 'bg-red-500/10',   border: 'border-red-500/25',   label: '✗ Critical'  },
  unknown:  { Icon: RefreshCw,     color: 'text-white/30',  bg: 'bg-white/[0.04]', border: 'border-white/[0.08]', label: 'No scans yet' },
}

function timeAgo(ts) {
  if (!ts) return 'Never'
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60)  return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

// ── Sparkline (tiny SVG, no lib) ──────────────────────────────────────────────

function Sparkline({ data, color = '#2dd4bf' }) {
  if (!data || data.length < 2) return <div className="w-16 h-5" />
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const w = 64, h = 20
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w
    const y = h - ((v - min) / range) * (h - 2) - 1
    return `${x},${y}`
  }).join(' ')
  return (
    <svg width={w} height={h} className="flex-shrink-0">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// ── HealthHero ────────────────────────────────────────────────────────────────

export function HealthHero({ lastScan, workflowName }) {
  const navigate = useNavigate()
  const score    = lastScan?.score ?? null
  const status   = statusFromScore(score)
  const meta     = STATUS_META[status]
  const Icon     = meta.Icon

  return (
    <div className={`rounded-xl p-5 flex items-center gap-5 border ${meta.bg} ${meta.border}`}>
      <Icon size={28} className={meta.color} />
      <div className="flex-1 min-w-0">
        <div className={`text-[15px] font-semibold ${meta.color}`}>{meta.label}</div>
        <div className="text-[11px] text-[color:var(--color-text-tertiary)] mt-0.5">
          Last scan: {timeAgo(lastScan?.ts)} {score != null && `· Score: ${score}/100`}
        </div>
      </div>
      <button
        onClick={() => navigate('/workflows')}
        className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium text-white/60 hover:text-white/80 transition-colors"
        style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.10)' }}
      >
        <RefreshCw size={12} />
        Run {workflowName ?? 'Scan'}
      </button>
    </div>
  )
}

// ── MetricCard ────────────────────────────────────────────────────────────────

export function MetricCard({ label, value, unit = '', history = [], goodIfLow = true }) {
  const isGood = goodIfLow ? (value === 0 || value == null) : (value != null && value > 80)
  const color  = value == null ? 'text-white/30' : isGood ? 'text-teal-400' : 'text-amber-400'
  const sparkColor = isGood ? '#2dd4bf' : '#fbbf24'

  return (
    <div className="rounded-lg p-4 border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] flex flex-col gap-3 min-w-[160px]">
      <div className="text-[10.5px] text-[color:var(--color-text-tertiary)] leading-none">{label}</div>
      <div className="flex items-end gap-2">
        <span className={`text-[22px] font-semibold tabular-nums leading-none ${color}`}>
          {value ?? '—'}
        </span>
        {unit && <span className="text-[11px] text-[color:var(--color-text-quaternary)] mb-0.5">{unit}</span>}
      </div>
      <Sparkline data={history} color={sparkColor} />
    </div>
  )
}

// ── IssueTable ────────────────────────────────────────────────────────────────

const SEV_COLOR = {
  critical: 'text-red-400 bg-red-500/10 border-red-500/25',
  high:     'text-orange-400 bg-orange-500/10 border-orange-500/25',
  medium:   'text-amber-400 bg-amber-500/10 border-amber-500/25',
  low:      'text-sky-400 bg-sky-500/10 border-sky-500/25',
  info:     'text-white/40 bg-white/[0.04] border-white/[0.08]',
}

export function IssueTable({ findings = [] }) {
  if (!findings.length) return (
    <div className="text-[12px] text-[color:var(--color-text-tertiary)] py-4 text-center">
      No issues found in last scan.
    </div>
  )

  return (
    <div className="rounded-lg border border-[color:var(--color-border-subtle)] overflow-hidden">
      <div
        className="grid text-[10px] uppercase tracking-wider text-[color:var(--color-text-quaternary)] px-4 py-2 border-b border-[color:var(--color-border-subtle)]"
        style={{ gridTemplateColumns: '80px 1fr 200px 80px' }}
      >
        <span>Severity</span><span>Issue</span><span>Location</span><span>Action</span>
      </div>
      {findings.slice(0, 20).map((f, i) => (
        <div
          key={i}
          className="grid items-center px-4 py-2.5 border-b border-[color:var(--color-border-subtle)] last:border-0 hover:bg-white/[0.02] transition-colors text-[11.5px]"
          style={{ gridTemplateColumns: '80px 1fr 200px 80px' }}
        >
          <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium border w-fit ${SEV_COLOR[f.severity] ?? SEV_COLOR.info}`}>
            {f.severity ?? 'info'}
          </span>
          <span className="text-[color:var(--color-text-secondary)] truncate pr-4">{f.message}</span>
          <span className="text-[color:var(--color-text-quaternary)] truncate font-mono text-[10.5px]">{f.path ?? '—'}</span>
          <span className="text-[color:var(--color-text-tertiary)]">—</span>
        </div>
      ))}
    </div>
  )
}

// ── TrendChart ────────────────────────────────────────────────────────────────

export function TrendChart({ history = [] }) {
  if (history.length < 2) return (
    <div className="rounded-lg border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] p-4 flex items-center justify-center min-h-[120px]">
      <span className="text-[12px] text-[color:var(--color-text-tertiary)]">Run at least 2 scans to see the trend.</span>
    </div>
  )

  const data = history.slice(-30).map((h) => ({
    time: new Date(h.ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
    score: h.score ?? 0,
  }))

  return (
    <div className="rounded-lg border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] p-4">
      <div className="text-[10px] uppercase tracking-wider text-[color:var(--color-text-quaternary)] mb-3">Health score over time</div>
      <ResponsiveContainer width="100%" height={100}>
        <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
          <defs>
            <linearGradient id="healthGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#2dd4bf" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#2dd4bf" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="time" tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.25)' }} tickLine={false} axisLine={false} />
          <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.25)' }} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={{ background: 'rgb(13,13,21)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 11 }}
            labelStyle={{ color: 'rgba(255,255,255,0.5)' }}
            itemStyle={{ color: '#2dd4bf' }}
          />
          <Area type="monotone" dataKey="score" stroke="#2dd4bf" strokeWidth={1.5} fill="url(#healthGrad)" dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── RepoHealthPanel ───────────────────────────────────────────────────────────

export function RepoHealthPanel() {
  const [history, setHistory] = useState(() => getRepoHistory())
  const last = history[0] ?? null

  useEffect(() => {
    function onStorage(e) {
      if (e.key === REPO_KEY) setHistory(getRepoHistory())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const metricsHistory = (key) => history.map((h) => h.metrics?.[key] ?? 0).reverse()

  return (
    <div className="flex flex-col gap-5">
      <HealthHero lastScan={last} workflowName="Repo Health Scan" />

      <div className="flex flex-wrap gap-3">
        <MetricCard label="Open critical issues" value={last?.metrics?.criticalIssues ?? null} history={metricsHistory('criticalIssues')} goodIfLow />
        <MetricCard label="Stale branches" value={last?.metrics?.staleBranches ?? null} unit=">30d" history={metricsHistory('staleBranches')} goodIfLow />
        <MetricCard label="Files >1 MB" value={last?.metrics?.largeFiles ?? null} history={metricsHistory('largeFiles')} goodIfLow />
        <MetricCard label="Last commit" value={last?.metrics?.lastCommitHours ?? null} unit="h ago" history={metricsHistory('lastCommitHours')} goodIfLow={false} />
      </div>

      <div>
        <div className="text-[10.5px] uppercase tracking-wider text-[color:var(--color-text-quaternary)] mb-2">Findings</div>
        <IssueTable findings={last?.findings ?? []} />
      </div>

      <TrendChart history={history} />
    </div>
  )
}

// ── DiagnosticsPanel ──────────────────────────────────────────────────────────

export function DiagnosticsPanel() {
  const [history, setHistory] = useState(() => getDiagHistory())
  const last = history[0] ?? null

  useEffect(() => {
    function onStorage(e) {
      if (e.key === DIAG_KEY) setHistory(getDiagHistory())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const metricsHistory = (key) => history.map((h) => h[key] ?? 0).reverse()

  return (
    <div className="flex flex-col gap-5">
      {/* System checks — top half (Daemon Health) */}
      <div>
        <div className="text-[11px] font-medium text-[color:var(--color-text-secondary)] mb-3">System checks</div>
        <HealthHero lastScan={last} workflowName="Daemon Health Routine" />
        <div className="flex flex-wrap gap-3 mt-3">
          <MetricCard label="Errors (last 24h)" value={last?.errors24h ?? null} history={metricsHistory('errors24h')} goodIfLow />
          <MetricCard label="Top failing tool" value={last?.topFailingTool ?? (last ? 'None' : null)} history={[]} goodIfLow={false} />
          <MetricCard label="Slowest tool" value={last?.slowestTool ?? (last ? 'None' : null)} history={[]} goodIfLow={false} />
        </div>
      </div>

      {/* Error analysis — bottom half (Self-Debug) */}
      <div>
        <div className="text-[11px] font-medium text-[color:var(--color-text-secondary)] mb-3">Error analysis</div>
        <IssueTable findings={last?.issues ?? []} />
      </div>

      <TrendChart history={history} />
    </div>
  )
}
