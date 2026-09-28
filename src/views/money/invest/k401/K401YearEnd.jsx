import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../../MoneyLayout.jsx'
import { useStoreSelector } from '../../../../store/useStore.js'
import { currentLimits, getLimits } from '../../../../lib/money/irsLimits.js'
import { saveLocal } from '../../../../lib/storage/saveLocal.js'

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

function SubNav({ items, active }) {
  const navigate = useNavigate()
  return (
    <div className="flex gap-1 mb-4 overflow-x-auto pb-0.5">
      {items.map(item => (
        <button
          key={item.path}
          onClick={() => navigate(item.path)}
          className="px-3 py-1.5 text-xs font-medium rounded-full whitespace-nowrap transition-all"
          style={
            active === item.path
              ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
              : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
          }
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
}

// 7 core checklist items per spec §5.7.1
const CORE_CHECKLIST = [
  {
    id: 'max_deferral',
    text: 'Verify employee deferral will reach the IRS limit by Dec 31',
    detail: 'Check YTD contributions in your plan portal. Use the Contribution Pacing calculator to project your year-end total and adjust your % if needed.',
  },
  {
    id: 'catch_up',
    text: 'If age 50–63: confirm catch-up (or super catch-up) contributions are active',
    detail: 'Ages 50–59 and 64+: $7,500 catch-up available. Ages 60–63: $11,250 super catch-up available under SECURE 2.0. Check your plan enrollment to confirm the extra amount is being withheld.',
  },
  {
    id: 'match_capture',
    text: 'Confirm you will capture the full employer match through Dec 31',
    detail: 'Some plans require active employment on Dec 31 to receive the full-year match. Verify your plan rules if you are considering a year-end job change.',
  },
  {
    id: 'true_up',
    text: 'If front-loading: confirm whether plan has a true-up for missed per-paycheck match',
    detail: 'Front-loading without a true-up can cost match dollars (paychecks with $0 contribution get no match). Verify in your Summary Plan Description or with HR.',
  },
  {
    id: 'rebalance',
    text: 'Rebalance fund allocations inside the 401(k) to your target allocation',
    detail: 'Market drift can shift your allocation meaningfully in a year. Log in to your plan portal and rebalance to your intended stock/bond/international split before year-end.',
  },
  {
    id: 'roth_conversion',
    text: 'If considering an in-plan Roth conversion: complete before Dec 31',
    detail: 'In-plan Roth conversions must occur before Dec 31 to count in the current tax year. The converted amount is ordinary income for the year — model the tax impact in your Roth vs Traditional calculator.',
  },
  {
    id: 'beneficiary',
    text: 'Confirm beneficiary designations are current and match your estate plan',
    detail: 'Beneficiary designations on retirement accounts override wills. Log in to your plan portal and verify primary and contingent beneficiaries. Major life events (marriage, divorce, birth, death) are common triggers for updates.',
  },
]

export default function K401YearEnd() {
  const navigate  = useNavigate()
  const profile   = useStoreSelector(s => s.flow401kProfile)
  const snapshots = useStoreSelector(s => s.flow401kSnapshots)
  const limits    = currentLimits()
  const year      = new Date().getFullYear()
  const storageKey = `fm_401k_yearend_${year}`

  // Persist checklist to localStorage
  const [checked, setChecked] = useState(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) || '{}') } catch { return {} }
  })
  useEffect(() => {
    // Ticked-off year-end items. Small, but it is a record of what they have
    // already done and re-doing tax admin is not a small annoyance.
    saveLocal(storageKey, checked, { matters: true, what: 'Your year-end checklist' })
  }, [checked, storageKey])

  function toggle(id) {
    setChecked(p => ({ ...p, [id]: !p[id] }))
  }

  const doneCount  = CORE_CHECKLIST.filter(i => checked[i.id]).length
  const totalCount = CORE_CHECKLIST.length
  const allDone    = doneCount === totalCount

  // True-up tracker
  const planOffersTrueUp = profile?.planOffersTrueUp || false
  const salary     = Number(profile?.annualSalary) || 0
  const preTaxPct  = Number(profile?.preTaxPct ?? profile?.contributionPct ?? 0)
  const rothPct    = Number(profile?.rothPct ?? 0)
  const totalEmpPct = preTaxPct + rothPct
  const freq = profile?.payFrequency || 'biweekly'
  const ppMap = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }
  const totalPP = ppMap[freq] || 26

  const matchTiers = profile?.matchTiers || [{ matchOnFirst: 6, matchPct: 50 }]
  let expectedFullMatch = 0
  if (profile?.matchType === 'flat') {
    expectedFullMatch = salary * ((Number(profile?.matchFlatPct) || 0) / 100)
  } else if (profile?.matchType === 'discretionary') {
    expectedFullMatch = Number(profile?.matchDiscretionaryAmt) || 0
  } else {
    for (const t of matchTiers) {
      const cap  = (Number(t.matchOnFirst) || 0) / 100
      const rate = (Number(t.matchPct) || 0) / 100
      expectedFullMatch += salary * Math.min(totalEmpPct / 100, cap) * rate
    }
  }

  // YTD from snapshots
  const snapList = Array.isArray(snapshots) ? [...snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || '')) : []
  const latestSnap = snapList[snapList.length - 1]
  const ytdEmployee = latestSnap?.ytdContributed ?? (salary * (totalEmpPct / 100) * (new Date().getMonth() / 12))

  // Excess deferral check
  const exceedsDeferralLimit = ytdEmployee > limits.employeeDeferral401k
  const excessAmt = Math.max(0, ytdEmployee - limits.employeeDeferral401k)

  // Catch-up eligibility
  const age = Number(profile?.age) || 0
  const catchUpEligible = profile?.catchUpEligible || age >= 50
  const superCatchUp    = age >= 60 && age <= 63
  const catchUpLimit    = superCatchUp ? limits.superCatchUp60to63 : limits.catchUp50Plus

  // Next-year limits estimate (current year + ~$500 estimate)
  const nextYear      = year + 1
  const nextLimits    = getLimits(nextYear)
  const nextYearEstimate = nextLimits.employeeDeferral401k === limits.employeeDeferral401k
    ? `Estimated ~${fmtFull(limits.employeeDeferral401k + 500)} employee · ~${fmtFull(limits.catchUp50Plus)} catch-up (COLA estimate pending IRS announcement)`
    : `${fmtFull(nextLimits.employeeDeferral401k)} employee · ${fmtFull(nextLimits.catchUp50Plus)} catch-up (ages 50+) · ${fmtFull(nextLimits.superCatchUp60to63)} super catch-up (ages 60–63)`

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/year-end" />

      <div className="flex flex-col gap-4">

        {/* ─── Main Checklist Card ─── */}
        <div
          className="rounded-xl p-5 flex flex-col gap-4"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">
              {year} Year-End 401(k) Checklist
            </h3>
            <span className="text-xs font-semibold" style={{ color: allDone ? '#4ade80' : '#2dd4bf' }}>
              {doneCount}/{totalCount}
            </span>
          </div>

          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${(doneCount / totalCount) * 100}%`, background: allDone ? '#4ade80' : '#2dd4bf' }}
            />
          </div>

          {/* Limits reminder */}
          <div className="rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.15)' }}>
            <span style={{ color: '#2dd4bf' }} className="font-medium">{year} Key Limits — </span>
            <span style={{ color: 'var(--color-text-secondary)' }}>
              Employee deferral: {fmtFull(limits.employeeDeferral401k)} ·
              Catch-up (50–59, 64+): {fmtFull(limits.catchUp50Plus)} ·
              Super catch-up (60–63): {fmtFull(limits.superCatchUp60to63)} ·
              §415(c) total: {fmtFull(limits.totalAnnualAdditions)}
            </span>
          </div>

          {/* The 7 checklist items */}
          <div className="flex flex-col gap-2">
            {CORE_CHECKLIST.map(item => {
              const done = Boolean(checked[item.id])
              return (
                <div key={item.id} className="rounded-lg overflow-hidden" style={{ border: `1px solid ${done ? 'rgba(74,222,128,0.2)' : 'transparent'}` }}>
                  <label
                    className="flex items-start gap-3 cursor-pointer px-3 py-2.5"
                    style={{ background: done ? 'rgba(74,222,128,0.06)' : 'rgba(255,255,255,0.02)' }}
                  >
                    <input
                      type="checkbox"
                      checked={done}
                      onChange={() => toggle(item.id)}
                      className="mt-0.5 flex-shrink-0"
                      style={{ accentColor: '#2dd4bf' }}
                    />
                    <div className="flex flex-col gap-0.5">
                      <span
                        className="text-xs leading-relaxed"
                        style={{
                          color: done ? 'var(--color-text-tertiary)' : 'var(--color-text-secondary)',
                          textDecoration: done ? 'line-through' : undefined,
                        }}
                      >
                        {item.text}
                      </span>
                      {!done && (
                        <span className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
                          {item.detail}
                        </span>
                      )}
                    </div>
                  </label>
                </div>
              )
            })}
          </div>

          {allDone && (
            <div className="rounded-lg px-4 py-3 text-sm font-semibold text-center" style={{ background: 'rgba(74,222,128,0.12)', color: '#4ade80', border: '1px solid rgba(74,222,128,0.3)' }}>
              All {year} year-end 401(k) checklist items complete.
            </div>
          )}
        </div>

        {/* ─── True-Up Tracker (if profile has true-up) ─── */}
        {planOffersTrueUp && salary > 0 && (
          <div className="rounded-xl p-5 flex flex-col gap-3" style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}>
            <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-tertiary)' }}>
              True-Up Tracker
            </h4>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              Your plan offers a year-end true-up. At year-end, the plan will compare your actual contribution % against the match formula and credit any match dollars you missed due to front-loading or uneven contributions.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div>
                <p style={{ color: 'var(--color-text-tertiary)' }}>Expected full-year match</p>
                <p className="font-bold" style={{ color: '#4ade80' }}>{fmtFull(expectedFullMatch)}</p>
              </div>
              <div>
                <p style={{ color: 'var(--color-text-tertiary)' }}>True-up posts</p>
                <p className="font-bold text-[color:var(--color-text-primary)]">Q1 {year + 1} (typically)</p>
              </div>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
              True-up timing varies by plan. Many plans process in January–March of the following year. Confirm exact timing with your plan administrator.
            </p>
          </div>
        )}

        {/* ─── Excess Deferral Warning ─── */}
        {exceedsDeferralLimit && (
          <div className="rounded-xl p-5 flex flex-col gap-3" style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)' }}>
            <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#f87171' }}>
              Excess Deferral Warning
            </h4>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              Your YTD employee contributions ({fmtFull(ytdEmployee)}) appear to exceed the {year} IRS employee deferral limit ({fmtFull(limits.employeeDeferral401k)}).
              Excess: <span style={{ color: '#f87171' }}>{fmtFull(excessAmt)}</span>.
            </p>
            <div className="text-xs flex flex-col gap-1" style={{ color: 'var(--color-text-secondary)' }}>
              <p className="font-semibold">Action required:</p>
              <ul className="list-disc pl-4 flex flex-col gap-0.5" style={{ color: 'var(--color-text-tertiary)' }}>
                <li>Notify your plan administrator immediately — excess deferrals must be returned to you by April 15 of the following year.</li>
                <li>The returned excess amount is taxable income in the year it was contributed (not the year returned).</li>
                <li>Earnings on the excess are also returned and taxable in the year of distribution.</li>
                <li>If the excess is not corrected by April 15, it may be taxed twice — once when contributed and once when eventually distributed.</li>
              </ul>
            </div>
          </div>
        )}

        {/* ─── Catch-Up Reminder ─── */}
        {catchUpEligible && (
          <div className="rounded-xl p-5 flex flex-col gap-3" style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}>
            <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-tertiary)' }}>
              Catch-Up Reminder
            </h4>
            <div className="flex items-center gap-2">
              <span
                className="text-[10px] px-2 py-0.5 rounded-full"
                style={superCatchUp
                  ? { background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
                  : { background: 'rgba(74,222,128,0.15)', color: '#4ade80', border: '1px solid rgba(74,222,128,0.35)' }
                }
              >
                {superCatchUp ? `SECURE 2.0 Super Catch-Up (60–63) — ${fmtFull(catchUpLimit)}` : `Standard Catch-Up (50+) — ${fmtFull(catchUpLimit)}`}
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
              Your total employee deferral limit for {year}: {fmtFull(limits.employeeDeferral401k + catchUpLimit)}
              {superCatchUp && ` (${fmtFull(limits.superCatchUp60to63)} super catch-up, ages 60–63 under SECURE 2.0 — greater than the standard $${(limits.catchUp50Plus/1000).toFixed(0)}K for ages 50–59 and 64+)`}.
            </p>
            {salary >= 145000 && (
              <div className="rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(45,212,191,0.07)', border: '1px solid rgba(45,212,191,0.2)' }}>
                <span style={{ color: '#2dd4bf' }} className="font-medium">SECURE 2.0 High-Earner Rule: </span>
                <span style={{ color: 'var(--color-text-secondary)' }}>
                  Salary exceeds $145,000 — catch-up contributions must be designated Roth. Confirm with your plan administrator.
                </span>
              </div>
            )}
          </div>
        )}

        {/* ─── Next-Year Limits ─── */}
        <div className="rounded-xl p-5 flex flex-col gap-3" style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}>
          <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-tertiary)' }}>
            {nextYear} Limits
          </h4>
          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            {nextYearEstimate}
          </p>
          <p className="text-[11px]" style={{ color: 'var(--color-text-tertiary)' }}>
            IRS announces COLA adjustments each October for the following year. Update your contribution % election as soon as the new limit is confirmed to maximize from January 1.
          </p>
          {profile && salary > 0 && (
            <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
              At your salary of {fmtFull(salary)}, hitting the {nextYear} limit would require approximately{' '}
              <span style={{ color: '#2dd4bf' }}>
                {((nextLimits.employeeDeferral401k / salary) * 100).toFixed(1)}%
              </span>{' '}
              contribution rate ({fmtFull(nextLimits.employeeDeferral401k / totalPP)} per paycheck over {totalPP} pay periods).
            </p>
          )}
        </div>

        <p className="text-[11px] italic px-1" style={{ color: 'var(--color-text-tertiary)' }}>
          This checklist is educational and informational. Confirm contribution limits, plan rules, and excess deferral procedures with your plan administrator. Consult a tax professional for Roth conversion and distribution decisions.
        </p>

      </div>
    </MoneyLayout>
  )
}
