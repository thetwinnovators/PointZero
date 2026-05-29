import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Landmark, TrendingUp, Target, Receipt, Building2,
  ChevronRight, BookOpen,
} from 'lucide-react'
import MoneyLayout from './MoneyLayout.jsx'
import { useStoreSelector } from '../../store/useStore.js'
import MoneyFlowOnboarding from '../moneyFlow/MoneyFlowOnboarding.jsx'
import MoneyFlowLanding from '../moneyFlow/MoneyFlowLanding.jsx'

// ─── Formatters ───────────────────────────────────────────────────────────────

function formatCurrency(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`
  }
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)}`
}

// ─── Section: Net Worth Card ──────────────────────────────────────────────────

function NetWorthCard({ cashAccounts, investAccounts, properties, propertyMortgages, planGoals }) {
  const cashTotal = Object.values(cashAccounts || {}).reduce(
    (sum, a) => sum + (Number(a.balance) || 0), 0
  )
  const investTotal = Object.values(investAccounts || {}).reduce(
    (sum, a) => sum + (Number(a.balance) || 0), 0
  )
  const propertyEquity = Object.values(properties || {}).reduce((sum, p) => {
    const value = Number(p.value) || 0
    // Find the mortgage for this property
    const mortgage = Object.values(propertyMortgages || {}).find(m => m.propertyId === p.id)
    const balance = mortgage ? (Number(mortgage.balance) || 0) : (Number(p.mortgage) || 0)
    return sum + (value - balance)
  }, 0)

  const netWorth = cashTotal + investTotal + propertyEquity

  // Find primary retirement goal
  const retirementGoal = Object.values(planGoals || {}).find(g => g.type === 'retirement')
  const goalProgress = retirementGoal && retirementGoal.targetAmount > 0
    ? Math.min(100, Math.round(((Number(retirementGoal.currentAmount) || 0) / retirementGoal.targetAmount) * 100))
    : null

  return (
    <div
      className="rounded-xl p-6 mb-6"
      style={{
        background: 'var(--color-bg-glass-strong)',
        border: '1px solid rgba(45,212,191,0.15)',
      }}
    >
      {/* Primary metric */}
      <div className="flex items-end justify-between mb-1">
        <div>
          <p className="text-xs text-[color:var(--color-text-tertiary)] uppercase tracking-widest mb-1">
            Est. Net Worth
          </p>
          <p className="text-4xl font-bold" style={{ color: '#2dd4bf' }}>
            {formatCurrency(netWorth)}
          </p>
        </div>
        {/* Delta chip — placeholder until history data exists */}
        <span
          className="text-xs px-2.5 py-1 rounded-full font-medium self-end mb-1"
          style={{ background: 'rgba(74,222,128,0.12)', color: '#4ade80' }}
        >
          ▲ add data to track delta
        </span>
      </div>

      {/* Asset breakdown pills */}
      <div className="flex gap-3 mt-3 mb-4 text-xs text-[color:var(--color-text-secondary)]">
        <span>Cash <strong className="text-[color:var(--color-text-primary)]">{formatCurrency(cashTotal)}</strong></span>
        <span className="opacity-30">·</span>
        <span>Invest <strong className="text-[color:var(--color-text-primary)]">{formatCurrency(investTotal)}</strong></span>
        <span className="opacity-30">·</span>
        <span>Property equity <strong className="text-[color:var(--color-text-primary)]">{formatCurrency(propertyEquity)}</strong></span>
      </div>

      {/* Retirement goal progress */}
      {retirementGoal ? (
        <div className="mb-4">
          <div className="flex justify-between text-xs text-[color:var(--color-text-secondary)] mb-1.5">
            <span>Retirement goal — {retirementGoal.name || 'Retirement'}</span>
            <span>{goalProgress}% of {formatCurrency(retirementGoal.targetAmount)}</span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${goalProgress}%`, background: '#2dd4bf' }}
            />
          </div>
        </div>
      ) : (
        <p className="text-xs text-[color:var(--color-text-tertiary)] mb-4">
          No retirement goal set — add one in <span className="text-[#2dd4bf]">Plan</span> to track progress here.
        </p>
      )}

      {/* Sparkline placeholder */}
      <div
        className="rounded-lg flex items-center justify-center py-4 text-xs text-[color:var(--color-text-tertiary)]"
        style={{ background: 'rgba(255,255,255,0.03)', border: '1px dashed rgba(255,255,255,0.08)' }}
      >
        12-month trend · add data to see chart
      </div>
    </div>
  )
}

// ─── Section: At A Glance ─────────────────────────────────────────────────────

const MODULE_CARDS = [
  {
    id: 'cash',
    label: 'Cash',
    icon: Landmark,
    path: '/money/cash',
    getPrimary: (s) => {
      const total = Object.values(s.cashAccounts || {}).reduce(
        (sum, a) => sum + (Number(a.balance) || 0), 0
      )
      return formatCurrency(total)
    },
    getSecondary: (s) => {
      const count = Object.keys(s.cashAccounts || {}).length
      return count === 0 ? 'No accounts added' : `${count} account${count === 1 ? '' : 's'} · savings rate pending`
    },
  },
  {
    id: 'invest',
    label: 'Invest',
    icon: TrendingUp,
    path: '/money/invest',
    getPrimary: (s) => {
      const total = Object.values(s.investAccounts || {}).reduce(
        (sum, a) => sum + (Number(a.balance) || 0), 0
      )
      return formatCurrency(total)
    },
    getSecondary: (s) => {
      const hasAlloc = s.investTargetAlloc && Object.keys(s.investTargetAlloc || {}).length > 0
      return hasAlloc ? 'Target allocation set' : 'No allocation set yet'
    },
  },
  {
    id: 'plan',
    label: 'Plan',
    icon: Target,
    path: '/money/plan',
    getPrimary: (s) => {
      const goals = Object.values(s.planGoals || {})
      if (goals.length === 0) return 'No goals'
      const onTrack = goals.filter(g => {
        if (!g.targetAmount || !g.targetDate) return false
        const progress = (Number(g.currentAmount) || 0) / g.targetAmount
        const now = Date.now()
        const due = new Date(g.targetDate).getTime()
        const created = new Date(g.createdAt || now).getTime()
        const elapsed = (now - created) / (due - created)
        return progress >= elapsed * 0.9
      }).length
      return `${onTrack}/${goals.length} on track`
    },
    getSecondary: (_s) => 'View goals & scenarios',
  },
  {
    id: 'tax',
    label: 'Tax',
    icon: Receipt,
    path: '/money/tax',
    getPrimary: (s) => {
      const status = s.taxAssumptions?.filingStatus || 'single'
      return status.charAt(0).toUpperCase() + status.slice(1)
    },
    getSecondary: (s) => {
      const year = new Date().getFullYear()
      const yrData = (s.taxYears || {})[year]
      return yrData ? `YTD contributions tracked` : 'No data for current year'
    },
  },
  {
    id: 'property',
    label: 'Property',
    icon: Building2,
    path: '/money/property',
    getPrimary: (s) => {
      const equity = Object.values(s.properties || {}).reduce((sum, p) => {
        const value = Number(p.value) || 0
        const mortgage = Object.values(s.propertyMortgages || {}).find(m => m.propertyId === p.id)
        const balance = mortgage ? (Number(mortgage.balance) || 0) : (Number(p.mortgage) || 0)
        return sum + (value - balance)
      }, 0)
      return formatCurrency(equity)
    },
    getSecondary: (s) => {
      const count = Object.keys(s.properties || {}).length
      const rentalCount = Object.keys(s.propertyRentals || {}).length
      if (count === 0) return 'No properties added'
      return `${count} propert${count === 1 ? 'y' : 'ies'}${rentalCount > 0 ? ` · ${rentalCount} rental` : ''}`
    },
  },
]

function AtAGlance({ state }) {
  const navigate = useNavigate()
  return (
    <section className="mb-6">
      <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest mb-3">
        This Month At A Glance
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {MODULE_CARDS.map(card => {
          const Icon = card.icon
          return (
            <button
              key={card.id}
              onClick={() => navigate(card.path)}
              className="group text-left rounded-xl p-4 transition-all"
              style={{
                background: 'var(--color-bg-glass)',
                border: '1px solid var(--color-border-subtle)',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.border = '1px solid rgba(45,212,191,0.35)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.border = '1px solid var(--color-border-subtle)'
              }}
            >
              <div className="flex items-center gap-2 mb-2">
                <Icon size={14} style={{ color: '#2dd4bf' }} />
                <span className="text-xs font-medium text-[color:var(--color-text-secondary)]">
                  {card.label}
                </span>
              </div>
              <p className="text-lg font-semibold text-[color:var(--color-text-primary)] leading-none mb-1">
                {card.getPrimary(state)}
              </p>
              <p className="text-[11px] text-[color:var(--color-text-tertiary)] leading-snug">
                {card.getSecondary(state)}
              </p>
            </button>
          )
        })}
      </div>
    </section>
  )
}

// ─── Section: Worth Knowing ───────────────────────────────────────────────────

const MODULE_TAG_STYLES = {
  cash:     { background: 'rgba(96,165,250,0.12)',  color: '#60a5fa'  },
  invest:   { background: 'rgba(167,139,250,0.12)', color: '#a78bfa'  },
  plan:     { background: 'rgba(74,222,128,0.12)',  color: '#4ade80'  },
  tax:      { background: 'rgba(251,146,60,0.12)',  color: '#fb923c'  },
  property: { background: 'rgba(34,211,238,0.12)',  color: '#22d3ee'  },
}

function WorthKnowing({ moneyObservations }) {
  const [expanded, setExpanded] = useState({})
  const items = Object.values(moneyObservations || {})
    .filter(o => !o.dismissed)
    .sort((a, b) => (b.surfacedAt || 0) - (a.surfacedAt || 0))
    .slice(0, 5)

  return (
    <section className="mb-6">
      <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest mb-3">
        Worth Knowing This Week
      </h2>
      {items.length === 0 ? (
        <div
          className="rounded-xl p-5 text-sm text-[color:var(--color-text-tertiary)]"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px dashed var(--color-border-subtle)',
          }}
        >
          Run the synthesis workflow to surface observations.
        </div>
      ) : (
        <div
          className="rounded-xl divide-y"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px solid var(--color-border-subtle)',
            divideBorderColor: 'var(--color-border-subtle)',
          }}
        >
          {items.map(obs => {
            const tagStyle = MODULE_TAG_STYLES[obs.module] || MODULE_TAG_STYLES.cash
            const isOpen = expanded[obs.id]
            return (
              <div key={obs.id} className="p-4">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 text-[color:var(--color-text-tertiary)]">·</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-[color:var(--color-text-primary)] leading-snug mb-1.5">
                      {obs.text}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      {obs.module && (
                        <span
                          className="text-[10px] font-medium px-2 py-0.5 rounded-full"
                          style={tagStyle}
                        >
                          {obs.module}
                        </span>
                      )}
                      {obs.whyItMatters && (
                        <button
                          className="text-[11px] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
                          onClick={() => setExpanded(prev => ({ ...prev, [obs.id]: !prev[obs.id] }))}
                        >
                          {isOpen ? 'Hide' : 'Why this matters ↓'}
                        </button>
                      )}
                    </div>
                    {isOpen && obs.whyItMatters && (
                      <p className="mt-2 text-xs text-[color:var(--color-text-secondary)] leading-relaxed">
                        {obs.whyItMatters}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

// ─── Section: Recent Workflows ────────────────────────────────────────────────

const PLACEHOLDER_WORKFLOWS = [
  { name: 'Daily Cash Briefing',       schedule: 'scheduled · 7:00 AM daily'  },
  { name: 'Quarterly Allocation Review', schedule: 'scheduled · quarterly'    },
  { name: 'Cross-Module Synthesis',    schedule: 'scheduled · 6:30 AM daily'  },
]

function RecentWorkflows() {
  const navigate = useNavigate()
  return (
    <section className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
          Recent Workflows
        </h2>
        <button
          onClick={() => navigate('/workflows')}
          className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors flex items-center gap-1"
        >
          All workflows <ChevronRight size={12} />
        </button>
      </div>
      <div
        className="rounded-xl divide-y"
        style={{
          background: 'var(--color-bg-glass)',
          border: '1px solid var(--color-border-subtle)',
        }}
      >
        {PLACEHOLDER_WORKFLOWS.map(wf => (
          <div
            key={wf.name}
            className="flex items-center justify-between px-4 py-3 cursor-pointer group"
            onClick={() => navigate('/workflows')}
          >
            <div>
              <p className="text-sm text-[color:var(--color-text-primary)] group-hover:text-[#2dd4bf] transition-colors">
                {wf.name}
              </p>
              <p className="text-[11px] text-[color:var(--color-text-tertiary)] mt-0.5">
                {wf.schedule}
              </p>
            </div>
            <ChevronRight size={14} className="text-[color:var(--color-text-tertiary)] group-hover:text-[#2dd4bf] transition-colors" />
          </div>
        ))}
      </div>
    </section>
  )
}

// ─── Section: Educational Card ────────────────────────────────────────────────

function EducationalCard() {
  const navigate = useNavigate()
  return (
    <section className="mb-6">
      <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest mb-3">
        Educational Card of the Week
      </h2>
      <div
        className="rounded-xl p-5 flex items-start gap-4"
        style={{
          background: 'var(--color-bg-glass)',
          border: '1px solid rgba(45,212,191,0.12)',
        }}
      >
        <div
          className="flex-shrink-0 rounded-lg p-2.5"
          style={{ background: 'rgba(45,212,191,0.1)' }}
        >
          <BookOpen size={18} style={{ color: '#2dd4bf' }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-[color:var(--color-text-primary)] mb-0.5">
            401(k) Match Optimizer
          </p>
          <p className="text-xs text-[color:var(--color-text-secondary)] mb-3">
            Understanding how to maximize your employer match
          </p>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-[color:var(--color-text-tertiary)]">3-minute read</span>
            <button
              onClick={() => navigate('/money/invest/401k/strategies')}
              className="text-xs font-medium transition-colors"
              style={{ color: '#2dd4bf' }}
              onMouseEnter={e => { e.currentTarget.style.opacity = '0.8' }}
              onMouseLeave={e => { e.currentTarget.style.opacity = '1' }}
            >
              Read →
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

// M2/M4 — gate the landing page behind the onboarding wizard until completed.
// Once onboarding.completedAt is set, render the M4 Weekly Budget landing
// (MoneyFlowLanding) instead of the old card-grid overview content.
// The gate is its own component so MoneyOverviewContent's hooks always run in a
// stable order (no conditional hooks / early-return-before-hooks violation).
export default function MoneyOverview() {
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  if (!onboarding?.completedAt) {
    return <MoneyFlowOnboarding />
  }
  return <MoneyFlowLanding />
}

function MoneyOverviewContent() {
  const cashAccounts      = useStoreSelector(s => s.cashAccounts)
  const investAccounts    = useStoreSelector(s => s.investAccounts)
  const properties        = useStoreSelector(s => s.properties)
  const propertyMortgages = useStoreSelector(s => s.propertyMortgages)
  const planGoals         = useStoreSelector(s => s.planGoals)
  const investTargetAlloc = useStoreSelector(s => s.investTargetAlloc)
  const taxAssumptions    = useStoreSelector(s => s.taxAssumptions)
  const taxYears          = useStoreSelector(s => s.taxYears)
  const propertyRentals   = useStoreSelector(s => s.propertyRentals)
  const moneyObservations = useStoreSelector(s => s.moneyObservations)

  // Assemble a state slice for card helpers
  const state = {
    cashAccounts,
    investAccounts,
    properties,
    propertyMortgages,
    planGoals,
    investTargetAlloc,
    taxAssumptions,
    taxYears,
    propertyRentals,
    moneyObservations,
  }

  return (
    <MoneyLayout activeTab="overview">
      <NetWorthCard
        cashAccounts={cashAccounts}
        investAccounts={investAccounts}
        properties={properties}
        propertyMortgages={propertyMortgages}
        planGoals={planGoals}
      />
      <AtAGlance state={state} />
      <WorthKnowing moneyObservations={moneyObservations} />
      <RecentWorkflows />
      <EducationalCard />
    </MoneyLayout>
  )
}
