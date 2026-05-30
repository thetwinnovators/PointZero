import { useNavigate } from 'react-router-dom'
import { TrendingUp, Gift, Percent, Clock, Shield, BarChart2 } from 'lucide-react'
import MoneyLayout from '../../MoneyLayout.jsx'
import { useStoreSelector } from '../../../../store/useStore.js'
import { currentLimits } from '../../../../lib/money/irsLimits.js'

const INVEST_SUB_NAV = [
  { label: 'Overview',     path: '/money/invest' },
  { label: 'Accounts',     path: '/money/invest/accounts' },
  { label: 'Allocation',   path: '/money/invest/allocation' },
  { label: 'Concepts',     path: '/money/invest/concepts' },
  { label: 'Calculators',  path: '/money/invest/calculators' },
  { label: 'Earnings',     path: '/money/invest/earnings' },
  { label: '401(k)',        path: '/money/invest/401k' },
]

const K401_SUB_NAV = [
  { label: 'Overview',    path: '/money/invest/401k' },
  { label: 'Profile',     path: '/money/invest/401k/profile' },
  { label: 'Calculators', path: '/money/invest/401k/calc' },
  { label: 'Strategies',  path: '/money/invest/401k/strategies' },
  { label: 'Year-End',    path: '/money/invest/401k/year-end' },
]

function SideNav({ label, items, active }) {
  const navigate = useNavigate()
  return (
    <div>
      {label && (
        <p className="text-[10px] uppercase tracking-widest px-2 mb-1.5" style={{ color: 'var(--color-text-tertiary)' }}>
          {label}
        </p>
      )}
      <div className="flex flex-col gap-0.5">
        {items.map(item => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className="px-3 py-2 text-xs font-medium rounded-lg text-left transition-all"
            style={
              active === item.path
                ? { background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }
                : { background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid transparent' }
            }
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 10_000)    return `${sign}$${(abs / 1_000).toFixed(0)}K`
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(abs)}`
}

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

// Compute projected YTD end-of-year contribution at current rate
function computePacing(profile, snapshots, limits) {
  if (!profile) return null
  const year = new Date().getFullYear()
  const today = new Date()
  const dayOfYear = Math.floor((today - new Date(year, 0, 1)) / 86400000) + 1
  const totalDays = (new Date(year, 11, 31) - new Date(year, 0, 1)) / 86400000 + 1

  const salary = Number(profile.annualSalary) || 0
  if (salary <= 0) return null

  // Determine paycheck count from frequency
  const freq = profile.payFrequency || 'biweekly'
  const ppMap = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }
  const totalPP = ppMap[freq] || 26

  // Find most recent snapshot balance or derive YTD from contribution %
  const snapList = Array.isArray(snapshots) ? [...snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || '')) : []
  const latestSnap = snapList[snapList.length - 1]

  // Employee YTD contributed — use latest snapshot if available, otherwise compute from pacing
  const preTaxPct  = Number(profile.preTaxPct  ?? profile.contributionPct ?? 0) / 100
  const rothPct    = Number(profile.rothPct    ?? 0) / 100
  const afterTaxPct = Number(profile.afterTaxPct ?? 0) / 100
  const totalEmployeePct = preTaxPct + rothPct + afterTaxPct

  const annualEmployee = salary * totalEmployeePct
  const perPaycheck    = annualEmployee / totalPP

  // Paychecks elapsed (approx)
  const ppElapsed = Math.round((dayOfYear / totalDays) * totalPP)
  const ytdContributed = latestSnap?.ytdContributed ?? (perPaycheck * ppElapsed)
  const ppRemaining = totalPP - ppElapsed
  const projected = ytdContributed + (perPaycheck * ppRemaining)

  const employeeLimit = limits.employeeDeferral401k
  const pct = employeeLimit > 0 ? Math.min(100, (ytdContributed / employeeLimit) * 100) : 0

  const onPace = projected >= employeeLimit * 0.98
  const shortfall = Math.max(0, employeeLimit - projected)

  return {
    ytdContributed,
    employeeLimit,
    pct,
    projected,
    onPace,
    shortfall,
    year,
    annualEmployee,
  }
}

// Compute employer match $ from profile
function computeMatch(profile) {
  if (!profile) return null
  const salary = Number(profile.annualSalary) || 0
  if (salary <= 0) return null

  const freq = profile.payFrequency || 'biweekly'
  const ppMap = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }
  const totalPP = ppMap[freq] || 26

  const preTaxPct  = Number(profile.preTaxPct  ?? profile.contributionPct ?? 0) / 100
  const rothPct    = Number(profile.rothPct    ?? 0) / 100
  const totalEmpPct = preTaxPct + rothPct

  let matchDollars = 0
  const matchType = profile.matchType || 'tiered'

  if (matchType === 'flat') {
    matchDollars = salary * ((Number(profile.matchFlatPct) || 0) / 100)
  } else if (matchType === 'discretionary') {
    matchDollars = Number(profile.matchDiscretionaryAmt) || 0
  } else {
    // tiered (default)
    const tiers = profile.matchTiers || [{ matchOnFirst: 6, matchPct: 50 }]
    for (const tier of tiers) {
      const cap = (Number(tier.matchOnFirst) || 0) / 100
      const rate = (Number(tier.matchPct) || 0) / 100
      matchDollars += salary * Math.min(totalEmpPct, cap) * rate
    }
  }

  const minPctForFullMatch = (() => {
    if (matchType === 'flat') return 0
    if (matchType === 'discretionary') return 0
    const tiers = profile.matchTiers || [{ matchOnFirst: 6, matchPct: 50 }]
    return tiers.reduce((acc, t) => acc + (Number(t.matchOnFirst) || 0), 0)
  })()

  const leftOnTable = totalEmpPct * 100 < minPctForFullMatch
    ? (() => {
        let full = 0
        for (const tier of (profile.matchTiers || [{ matchOnFirst: 6, matchPct: 50 }])) {
          const cap = (Number(tier.matchOnFirst) || 0) / 100
          const rate = (Number(tier.matchPct) || 0) / 100
          full += salary * cap * rate
        }
        return full - matchDollars
      })()
    : 0

  return { matchDollars, leftOnTable, minPctForFullMatch, salary }
}

// Vesting schedule helper
function computeVesting(profile, matchDollars) {
  if (!profile || !matchDollars) return null
  const vestType = profile.vestingType || profile.vestingSchedule || 'immediate'
  if (vestType === 'immediate') return { vestedPct: 100, vestedAmt: matchDollars, unvestedAmt: 0, nextEvent: null }

  const hireDate = profile.hireDate ? new Date(profile.hireDate) : null
  if (!hireDate) return null
  const today = new Date()
  const yearsWorked = (today - hireDate) / (365.25 * 86400000)

  if (vestType === 'cliff') {
    const cliffYrs = Number(profile.vestingCliffYears) || 3
    const vestedPct = yearsWorked >= cliffYrs ? 100 : 0
    const vestedAmt = matchDollars * vestedPct / 100
    const nextDate = new Date(hireDate)
    nextDate.setFullYear(nextDate.getFullYear() + cliffYrs)
    return { vestedPct, vestedAmt, unvestedAmt: matchDollars - vestedAmt, nextEvent: nextDate.toISOString().slice(0, 10), nextEventAmt: matchDollars }
  }

  if (vestType === 'graded') {
    const schedule = profile.vestingGraded || [
      { year: 1, pct: 20 }, { year: 2, pct: 40 }, { year: 3, pct: 60 }, { year: 4, pct: 80 }, { year: 5, pct: 100 },
    ]
    let vestedPct = 0
    let nextPct = 100
    let nextDate = null
    for (const row of schedule) {
      if (yearsWorked >= row.year) vestedPct = row.pct
      else if (nextDate === null) {
        nextPct = row.pct
        const d = new Date(hireDate)
        d.setFullYear(d.getFullYear() + row.year)
        nextDate = d.toISOString().slice(0, 10)
      }
    }
    const vestedAmt = matchDollars * vestedPct / 100
    const nextEventAmt = matchDollars * nextPct / 100 - vestedAmt
    return { vestedPct, vestedAmt, unvestedAmt: matchDollars - vestedAmt, nextEvent: nextDate, nextEventAmt }
  }

  return null
}

function InfoCard({ title, children, icon, iconColor }) {
  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-3"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <div className="flex items-center gap-1.5">
        {icon && <span style={{ color: iconColor || 'var(--color-text-secondary)', opacity: 0.45 }}>{icon}</span>}
        <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-tertiary)' }}>
          {title}
        </h4>
      </div>
      {children}
    </div>
  )
}

function NoProfile({ navigate, hint, icon }) {
  return (
    <div className="flex flex-col items-center gap-3 py-4 text-center">
      {icon && <span style={{ color: 'var(--color-text-secondary)', opacity: 0.35 }}>{icon}</span>}
      <p className="text-sm text-[color:var(--color-text-secondary)]">
        Set up your 401(k) profile to unlock this card.
      </p>
      {hint && <p className="text-[11px] text-[color:var(--color-text-tertiary)] leading-relaxed" style={{ opacity: 0.75, maxWidth: 200 }}>{hint}</p>}
      <button
        onClick={() => navigate('/money/invest/401k/profile')}
        className="px-4 py-2 text-sm font-semibold rounded-lg"
        style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}
      >
        Set Up Profile →
      </button>
    </div>
  )
}

// Simple sparkline using SVG
function Sparkline({ data }) {
  if (!data || data.length < 2) return <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>No snapshot data yet.</p>
  const values = data.map(d => Number(d.balance) || 0)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const w = 260
  const h = 48
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w
    const y = h - ((v - min) / range) * h
    return `${x},${y}`
  }).join(' ')
  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} style={{ height: 48 }}>
      <polyline fill="none" stroke="#2dd4bf" strokeWidth="1.5" points={pts} />
    </svg>
  )
}

export default function Flow401k() {
  const navigate = useNavigate()
  const profile   = useStoreSelector(s => s.flow401kProfile)
  const snapshots = useStoreSelector(s => s.flow401kSnapshots)
  const limits    = currentLimits()
  const year      = new Date().getFullYear()

  const pacing  = computePacing(profile, snapshots, limits)
  const match   = computeMatch(profile)
  const vesting = match ? computeVesting(profile, match.matchDollars) : null

  const salary = Number(profile?.annualSalary) || 0
  const preTaxPct  = Number(profile?.preTaxPct  ?? profile?.contributionPct ?? 0) / 100
  const rothPct    = Number(profile?.rothPct    ?? 0) / 100
  const totalEmpPct = preTaxPct + rothPct
  const effectiveRate = salary > 0 && match
    ? ((salary * totalEmpPct + match.matchDollars) / salary) * 100
    : 0

  // Catch-up eligibility
  const age = Number(profile?.age) || 0
  const catchUpEligible = profile?.catchUpEligible || age >= 50
  const superCatchUpEligible = age >= 60 && age <= 63
  const catchUpBucket = superCatchUpEligible ? limits.superCatchUp60to63 : catchUpEligible ? limits.catchUp50Plus : 0

  // Balance over snapshots
  const snapList = Array.isArray(snapshots) ? [...snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || '')) : []

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">

        {/* ── Vertical left sidebar ───────────────────────────────────────── */}
        <aside
          className="flex-shrink-0 flex flex-col gap-5 self-start sticky top-6"
          style={{ width: 148 }}
        >
          <SideNav label="Invest" items={INVEST_SUB_NAV} active="/money/invest/401k" />
          <div style={{ height: 1, background: 'rgba(255,255,255,0.07)' }} />
          <SideNav label="401(k)" items={K401_SUB_NAV} active="/money/invest/401k" />
        </aside>

        {/* ── Main content ────────────────────────────────────────────────── */}
        <div className="flex-1 min-w-0">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">

        {/* Card 1: Pacing Dial */}
        <InfoCard title={`401(k) Pacing — ${year}`} icon={<TrendingUp size={13} />}>
          {!profile ? <NoProfile navigate={navigate} icon={<TrendingUp size={28} />} hint="Tracks your YTD contributions against the IRS limit and projects whether you'll max out by year-end." /> : !pacing ? (
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Add salary to your profile to see pacing.</p>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <span className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Contributed YTD</span>
                <span className="text-sm font-bold text-[color:var(--color-text-primary)]">
                  {fmt(pacing.ytdContributed)} <span className="text-xs font-normal" style={{ color: 'var(--color-text-tertiary)' }}>of {fmt(pacing.employeeLimit)}</span>
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${pacing.pct}%`, background: pacing.pct >= 100 ? '#4ade80' : '#2dd4bf' }}
                />
              </div>
              <div className="flex items-baseline justify-between text-xs">
                <span style={{ color: 'var(--color-text-tertiary)' }}>{pacing.pct.toFixed(0)}% · on pace for {fmt(pacing.projected)}</span>
                <span style={{ color: pacing.onPace ? '#4ade80' : '#f87171' }}>
                  {pacing.onPace ? 'On track' : `${fmt(pacing.shortfall)} short`}
                </span>
              </div>
              {!pacing.onPace && (
                <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  At current rate, you finish {fmt(pacing.shortfall)} short of the {year} IRS limit.
                </p>
              )}
            </div>
          )}
        </InfoCard>

        {/* Card 2: Match Capture */}
        <InfoCard title="Employer Match Capture" icon={<Gift size={13} />}>
          {!profile ? <NoProfile navigate={navigate} icon={<Gift size={28} />} hint="See how much employer match you're capturing each year — and how much you're leaving on the table." /> : !match ? (
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Configure salary and match formula in Profile.</p>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between text-xs">
                <span style={{ color: 'var(--color-text-secondary)' }}>Employer match / yr</span>
                <span className="font-bold" style={{ color: '#4ade80' }}>{fmtFull(match.matchDollars)}</span>
              </div>
              <div className="flex items-baseline justify-between text-xs">
                <span style={{ color: 'var(--color-text-secondary)' }}>Left on table</span>
                <span className="font-bold" style={{ color: match.leftOnTable > 0 ? '#f87171' : '#4ade80' }}>
                  {match.leftOnTable > 0 ? fmtFull(match.leftOnTable) : 'None — full match captured'}
                </span>
              </div>
              {match.leftOnTable > 0 && (
                <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Contribute at least {match.minPctForFullMatch}% to capture the full employer match.
                </p>
              )}
            </div>
          )}
        </InfoCard>

        {/* Card 3: Effective Contribution Rate */}
        <InfoCard title="Effective Contribution Rate" icon={<Percent size={13} />}>
          {!profile ? <NoProfile navigate={navigate} icon={<Percent size={28} />} hint="Your combined contribution rate including employer match — the real percentage of your salary going toward retirement." /> : (
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold" style={{ color: '#2dd4bf' }}>
                  {effectiveRate.toFixed(1)}%
                </span>
                <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>of salary</span>
              </div>
              <div className="text-xs flex flex-col gap-1" style={{ color: 'var(--color-text-secondary)' }}>
                <div className="flex justify-between">
                  <span>Your contributions</span>
                  <span>{(totalEmpPct * 100).toFixed(1)}%</span>
                </div>
                {match && (
                  <div className="flex justify-between">
                    <span>Employer match</span>
                    <span style={{ color: '#4ade80' }}>+{salary > 0 ? ((match.matchDollars / salary) * 100).toFixed(1) : '0'}%</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </InfoCard>

        {/* Card 4: Catch-Up Eligibility (only if eligible) */}
        {catchUpEligible ? (
          <InfoCard title="Catch-Up Eligibility" icon={<Clock size={13} />}>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="text-[10px] px-2 py-0.5 rounded-full"
                  style={{ background: superCatchUpEligible ? 'rgba(45,212,191,0.15)' : 'rgba(74,222,128,0.15)', color: superCatchUpEligible ? '#2dd4bf' : '#4ade80', border: `1px solid ${superCatchUpEligible ? 'rgba(45,212,191,0.4)' : 'rgba(74,222,128,0.4)'}` }}
                >
                  {superCatchUpEligible ? 'Super Catch-Up (60–63)' : 'Catch-Up (50+)'}
                </span>
              </div>
              <p className="text-2xl font-bold" style={{ color: '#2dd4bf' }}>{fmt(catchUpBucket)}</p>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                {superCatchUpEligible
                  ? `SECURE 2.0 super catch-up for ages 60–63 in ${year}. This is $11,250 — more than the standard $7,500 for ages 50–59 and 64+.`
                  : `Standard catch-up for ages 50+ in ${year}. Your total employee deferral limit is ${fmt(limits.employeeDeferral401k + catchUpBucket)}.`}
              </p>
              {salary >= 145000 && (
                <div className="rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(45,212,191,0.07)', border: '1px solid rgba(45,212,191,0.2)' }}>
                  <span style={{ color: '#2dd4bf' }} className="font-medium">SECURE 2.0 High-Earner Rule: </span>
                  <span style={{ color: 'var(--color-text-secondary)' }}>
                    Because your salary exceeds $145,000, catch-up contributions must be designated Roth (not pre-tax). Confirm this with your plan administrator.
                  </span>
                </div>
              )}
            </div>
          </InfoCard>
        ) : (
          <InfoCard title="Catch-Up Eligibility" icon={<Clock size={13} />}>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              Catch-up contributions are available at age 50+. {age > 0 ? `You have ${Math.max(0, 50 - age)} years until eligibility.` : 'Add your age to the profile.'}
            </p>
          </InfoCard>
        )}

        {/* Card 5: Vesting Schedule */}
        <InfoCard title="Vesting Schedule" icon={<Shield size={13} />}>
          {!profile ? <NoProfile navigate={navigate} icon={<Shield size={28} />} hint="Know how much of your employer match you'd keep if you changed jobs today." /> : !match ? (
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Configure match formula in Profile to see vesting.</p>
          ) : !vesting ? (
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>Add hire date to your profile to calculate vesting.</p>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline gap-4 text-xs">
                <div>
                  <p style={{ color: 'var(--color-text-tertiary)' }}>Vested</p>
                  <p className="text-base font-bold" style={{ color: '#4ade80' }}>{fmtFull(vesting.vestedAmt)}</p>
                </div>
                <div>
                  <p style={{ color: 'var(--color-text-tertiary)' }}>Unvested</p>
                  <p className="text-base font-bold" style={{ color: '#f87171' }}>{fmtFull(vesting.unvestedAmt)}</p>
                </div>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <div className="h-full rounded-full" style={{ width: `${vesting.vestedPct}%`, background: '#4ade80' }} />
              </div>
              {vesting.nextEvent && (
                <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                  Next vesting event: {vesting.nextEvent} — {fmtFull(vesting.nextEventAmt)} vests
                </p>
              )}
            </div>
          )}
        </InfoCard>

        {/* Card 6: Account Growth */}
        <InfoCard title="Account Growth" icon={<BarChart2 size={13} />}>
          {snapList.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <span style={{ color: 'var(--color-text-secondary)', opacity: 0.35 }}><BarChart2 size={28} /></span>
              <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                No balance snapshots yet.
              </p>
              <p className="text-[11px] text-[color:var(--color-text-tertiary)] leading-relaxed" style={{ opacity: 0.75, maxWidth: 200 }}>
                Add balance snapshots in your Profile to see how your 401(k) has grown over time.
              </p>
              <button
                onClick={() => navigate('/money/invest/401k/profile')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg"
                style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}
              >
                Add Snapshot →
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Sparkline data={snapList} />
              <div className="flex justify-between text-xs">
                <div>
                  <p style={{ color: 'var(--color-text-tertiary)' }}>Latest balance</p>
                  <p className="font-bold text-[color:var(--color-text-primary)]">{fmt(snapList[snapList.length - 1]?.balance || 0)}</p>
                </div>
                {snapList.length >= 2 && (
                  <div className="text-right">
                    <p style={{ color: 'var(--color-text-tertiary)' }}>Change</p>
                    <p className="font-bold" style={{ color: '#4ade80' }}>
                      +{fmt((snapList[snapList.length - 1]?.balance || 0) - (snapList[0]?.balance || 0))}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </InfoCard>

      </div>

      {/* Quick links */}
      <div className="flex flex-wrap gap-2 mt-4">
        {K401_SUB_NAV.filter(n => n.path !== '/money/invest/401k').map(item => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className="px-4 py-2 text-sm font-semibold rounded-lg transition-all"
            style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}
          >
            {item.label} →
          </button>
        ))}
      </div>
        </div> {/* end main content */}
      </div> {/* end flex gap-6 */}
    </MoneyLayout>
  )
}
