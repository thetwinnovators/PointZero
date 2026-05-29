import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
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
              ? { background: 'rgba(250,204,21,0.18)', color: '#facc15', border: '1px solid rgba(250,204,21,0.35)' }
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

function StrategyCard({ num, title, tag, tagColor, children, locked }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: 'var(--color-bg-glass)', border: `1px solid ${locked ? 'rgba(248,113,113,0.2)' : 'var(--color-border-subtle)'}` }}
    >
      <button
        className="w-full flex items-center gap-3 px-5 py-4 text-left"
        onClick={() => setOpen(o => !o)}
      >
        <span className="text-xs font-mono w-5 flex-shrink-0" style={{ color: 'var(--color-text-tertiary)' }}>{num}</span>
        <span
          className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0"
          style={{ background: `${tagColor}20`, color: tagColor, border: `1px solid ${tagColor}44` }}
        >
          {tag}
        </span>
        <span className="text-sm font-semibold text-[color:var(--color-text-primary)] flex-1">{title}</span>
        <span className="text-xs ml-1 flex-shrink-0" style={{ color: 'var(--color-text-tertiary)' }}>
          {open ? '▲' : '▼'}
        </span>
      </button>
      {open && (
        <div className="px-5 pb-5 flex flex-col gap-3">
          {children}
        </div>
      )}
    </div>
  )
}

function Def({ children }) {
  return <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>{children}</p>
}

function Example({ children }) {
  return (
    <div className="rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(250,204,21,0.06)', border: '1px solid rgba(250,204,21,0.12)' }}>
      <p className="font-semibold mb-1" style={{ color: '#facc15' }}>Worked Example</p>
      <p style={{ color: 'var(--color-text-secondary)' }}>{children}</p>
    </div>
  )
}

function WhenApplies({ applies, doesNot }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
      <div>
        <p className="font-semibold mb-1" style={{ color: '#4ade80' }}>When it applies</p>
        <ul className="list-disc pl-4 flex flex-col gap-0.5" style={{ color: 'var(--color-text-secondary)' }}>
          {applies.map((s, i) => <li key={i}>{s}</li>)}
        </ul>
      </div>
      <div>
        <p className="font-semibold mb-1" style={{ color: '#f87171' }}>When it doesn't</p>
        <ul className="list-disc pl-4 flex flex-col gap-0.5" style={{ color: 'var(--color-text-secondary)' }}>
          {doesNot.map((s, i) => <li key={i}>{s}</li>)}
        </ul>
      </div>
    </div>
  )
}

function TaxForms({ forms }) {
  return (
    <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
      <span className="font-semibold" style={{ color: 'var(--color-text-secondary)' }}>Tax form impact: </span>
      {forms}
    </p>
  )
}

function Sources({ links }) {
  return (
    <p className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
      <span className="font-semibold" style={{ color: 'var(--color-text-secondary)' }}>Sources: </span>
      {links.map((l, i) => (
        <span key={i}>{i > 0 ? ' · ' : ''}<a href={l.url} target="_blank" rel="noopener noreferrer" style={{ color: '#60a5fa' }}>{l.label}</a></span>
      ))}
    </p>
  )
}

export default function K401Strategies() {
  const profile = useStoreSelector(s => s.flow401kProfile)
  const limits  = currentLimits()
  const year    = new Date().getFullYear()

  const salary      = Number(profile?.annualSalary) || 100000
  const preTaxPct   = Number(profile?.preTaxPct ?? profile?.contributionPct ?? 0)
  const matchTiers  = profile?.matchTiers || [{ matchOnFirst: 6, matchPct: 50 }]
  const age         = Number(profile?.age) || 0

  // Compute match for examples
  let matchDollars = 0
  for (const t of matchTiers) {
    const cap  = (Number(t.matchOnFirst) || 0) / 100
    const rate = (Number(t.matchPct) || 0) / 100
    matchDollars += salary * Math.min(preTaxPct / 100, cap) * rate
  }
  let fullMatch = 0
  for (const t of matchTiers) {
    const cap  = (Number(t.matchOnFirst) || 0) / 100
    const rate = (Number(t.matchPct) || 0) / 100
    fullMatch += salary * cap * rate
  }
  const minPctForMatch = matchTiers.reduce((acc, t) => acc + (Number(t.matchOnFirst) || 0), 0)

  const canMegaBackdoor = profile?.planAllowsAfterTax && profile?.planAllowsInServiceConversion
  const superCatchUp    = age >= 60 && age <= 63
  const catchUpEligible = age >= 50 || profile?.catchUpEligible

  return (
    <MoneyLayout activeTab="invest">
      <SubNav items={INVEST_SUB_NAV} active="/money/invest/401k" />
      <SubNav items={K401_SUB_NAV} active="/money/invest/401k/strategies" />

      {/* IRS limits banner */}
      <div
        className="rounded-xl px-4 py-3 mb-4 text-xs"
        style={{ background: 'rgba(250,204,21,0.06)', border: '1px solid rgba(250,204,21,0.15)', color: 'var(--color-text-secondary)' }}
      >
        <span style={{ color: '#facc15' }} className="font-medium">{year} IRS Limits — </span>
        Employee deferral: {fmtFull(limits.employeeDeferral401k)} ·
        Catch-up (50–59, 64+): {fmtFull(limits.catchUp50Plus)} ·
        Super catch-up (60–63): {fmtFull(limits.superCatchUp60to63)} ·
        §415(c) total: {fmtFull(limits.totalAnnualAdditions)}
      </div>

      <div className="flex flex-col gap-3">

        {/* Strategy 1 */}
        <StrategyCard num="1" title="Capture the full employer match first" tag="Universal" tagColor="#4ade80">
          <Def>
            An employer match is an immediate 50–100% return on your contribution before any investment growth occurs.
            No other investment vehicle offers a guaranteed return of this magnitude. The match should be the first dollar deployed in your savings priority stack.
          </Def>
          <Example>
            {profile
              ? `At a ${fmtFull(salary)} salary, the minimum contribution to capture the full match is ${minPctForMatch}% (${fmtFull(salary * minPctForMatch / 100)}/yr). Full match value: ${fmtFull(fullMatch)}/yr. If you're currently at ${preTaxPct}% and not capturing the full match, you're leaving ${fmtFull(Math.max(0, fullMatch - matchDollars))}/yr on the table.`
              : 'Example: $100,000 salary, 50% match on first 6% → minimum 6% contribution → $3,000/yr employer match. Leaving it uncaptured costs you $3,000 of free compensation per year.'
            }
          </Example>
          <WhenApplies
            applies={['Any plan with an employer match', 'All income levels', 'Before maxing IRA or paying extra debt']}
            doesNot={['Plans with no employer match (discretionary plans that pay $0)', 'Once you already contribute at or above the match threshold']}
          />
          <TaxForms forms="W-2 box 12 code D (employee deferrals). Employer match not separately itemized on W-2." />
          <Sources links={[
            { label: 'IRS: 401(k) limits', url: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-401k-and-profit-sharing-plan-contribution-limits' },
          ]} />
        </StrategyCard>

        {/* Strategy 2 */}
        <StrategyCard num="2" title="Front-load vs spread (with true-up)" tag="Timing" tagColor="#facc15">
          <Def>
            If your plan has a year-end true-up, you can front-load contributions (reach the IRS limit early in the year) without missing match dollars.
            The plan calculates the full-year match you earned and credits any shortfall caused by front-loading.
          </Def>
          <Example>
            {`You contribute the full ${fmtFull(limits.employeeDeferral401k)} employee deferral limit in the first 10 months of ${year}. For the last 2 months you contribute $0. Without a true-up, you'd miss 2 months of employer match (${fmtFull(fullMatch / 12 * 2)} at ${fmtFull(salary)} salary). With a true-up, the plan reconciles at year-end and deposits the missed ${fmtFull(fullMatch / 12 * 2)}.`}
          </Example>
          <WhenApplies
            applies={['Plan explicitly states it offers a true-up provision', 'High earners who want to front-load in Q1', 'Employees expecting a mid-year job change and wanting to lock in contributions']}
            doesNot={['Plans without a true-up (common — verify in SPD)', 'Plans that calculate match per paycheck with no year-end reconciliation']}
          />
          <TaxForms forms="W-2 box 12 code D for your contributions. True-up match credited in year received." />
          <Sources links={[
            { label: 'DOL SPD rules', url: 'https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/understanding-your-retirement-plan-summary-plan-description' },
          ]} />
        </StrategyCard>

        {/* Strategy 3 */}
        <StrategyCard num="3" title="Front-load risk (no true-up)" tag="Risk" tagColor="#f87171">
          <Def>
            Most 401(k) plans match per paycheck. If you max out your contributions in March, contributions are $0 for April–December.
            A plan without a true-up will not match those zero-contribution paychecks — you permanently lose that match.
          </Def>
          <Example>
            {`${fmtFull(salary)} salary, 50% match on first 6%. If you max contributions in 7 months (${fmtFull(limits.employeeDeferral401k)}), you contribute $0 the remaining 5 months. Match lost: ~${fmtFull(fullMatch / 12 * 5)} (5 months × ${fmtFull(fullMatch / 12)}/mo match foregone). Spreading at ${((limits.employeeDeferral401k / salary) * 100).toFixed(1)}% avoids this entirely.`}
          </Example>
          <WhenApplies
            applies={['You intend to front-load AND your plan has no true-up', 'Any plan that states match is calculated per paycheck period']}
            doesNot={['Plans with a true-up provision', 'Flat-% match plans (match is % of total salary, not per paycheck)', 'Discretionary plans']}
          />
          <TaxForms forms="No separate form. You'll see W-2 box 12 code D is lower than the §402(g) limit because employer stopped matching." />
          <Sources links={[
            { label: 'IRS: §401(m) matching rules', url: 'https://www.irs.gov/retirement-plans/plan-sponsor/401k-plan-overview' },
          ]} />
        </StrategyCard>

        {/* Strategy 4 */}
        <StrategyCard num="4" title="Roth vs Traditional decision tree" tag="Tax Strategy" tagColor="#60a5fa">
          <Def>
            The Roth vs Traditional choice is a bet on your future tax rate vs your current tax rate.
            Neither is universally better. The break-even is the retirement marginal rate at which both paths produce the same spendable income.
            Use the Roth vs Traditional calculator to model your specific inputs.
          </Def>
          <Example>
            {`Current bracket: 22%. If retirement bracket is below 22%, Traditional wins — you paid 22% tax deferral today and withdraw at a lower rate. If retirement bracket is above 22%, Roth wins — you locked in the lower current rate.
At the exact same rate (22% today and in retirement): mathematically equivalent assuming no state tax difference.`}
          </Example>
          <WhenApplies
            applies={['Early career in 12% or 22% bracket — Roth often favored', 'Peak earning years (32%+) — Traditional often favored', 'Uncertainty about retirement income — consider splitting both', 'Large traditional IRA balance causing RMD/bracket creep — Roth 401k reduces future RMDs']}
            doesNot={['If your plan only offers one type', 'If you need every dollar in take-home pay now (Roth reduces it slightly more)']}
          />
          <TaxForms forms="Traditional: W-2 box 12 code D (reduces Box 1 taxable wages). Roth 401k: W-2 box 12 code AA (does NOT reduce Box 1)." />
          <Sources links={[
            { label: 'IRS: Roth 401(k)', url: 'https://www.irs.gov/retirement-plans/roth-comparison-chart' },
            { label: 'IRS: designated Roth accounts', url: 'https://www.irs.gov/retirement-plans/designated-roth-accounts' },
          ]} />
        </StrategyCard>

        {/* Strategy 5 — gated */}
        <StrategyCard
          num="5"
          title="Mega Backdoor Roth"
          tag={canMegaBackdoor ? "Advanced" : "Plan Gated"}
          tagColor={canMegaBackdoor ? "#facc15" : "#f87171"}
          locked={!canMegaBackdoor}
        >
          {!canMegaBackdoor && (
            <div className="rounded-lg px-3 py-2 text-xs mb-1" style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.2)' }}>
              <p className="font-semibold mb-1" style={{ color: '#f87171' }}>Your plan does not support this strategy — confirm with HR.</p>
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Both flags must be enabled in your profile: "plan allows after-tax contributions" AND "plan allows in-service conversion."
                If your plan supports them but you haven't set the flags, update your Profile page.
              </p>
            </div>
          )}
          <Def>
            The Mega Backdoor Roth uses the §415(c) total annual additions limit ({fmtFull(limits.totalAnnualAdditions)} in {year}), which is much higher than the employee deferral limit.
            After maxing employee pre-tax and Roth contributions ({fmtFull(limits.employeeDeferral401k)}), you make additional after-tax (non-Roth) contributions up to the §415(c) limit.
            You then immediately convert those after-tax dollars to Roth within the plan (in-plan Roth conversion) or take an in-service distribution to a Roth IRA.
          </Def>
          <Example>
            {`${year} §415(c) limit: ${fmtFull(limits.totalAnnualAdditions)}.
Employee pre-tax: ${fmtFull(limits.employeeDeferral401k)}.
Employer match (estimated): ${fmtFull(fullMatch)}.
Remaining after-tax capacity: ${fmtFull(Math.max(0, limits.totalAnnualAdditions - limits.employeeDeferral401k - fullMatch))}.
Those after-tax dollars convert to Roth, giving you Roth treatment on that additional amount — well above the standard limit.`}
          </Example>
          <WhenApplies
            applies={['High income — already maxing pre-tax 401k and IRA', 'Plan explicitly allows after-tax contributions AND in-service conversions', 'Want additional Roth space beyond the standard Roth 401k limit']}
            doesNot={['Plans without after-tax contribution option', 'Plans without in-service distribution or in-plan Roth conversion', 'Employees whose MAGI makes standard Roth IRA unavailable (Mega BD is not affected by income)']}
          />
          <TaxForms forms="W-2 box 12 code D (pre-tax), code AA (designated Roth), code BB (in-plan Roth conversion). Form 1099-R for in-service distributions. Form 8606 if routed to Roth IRA." />
          <Sources links={[
            { label: 'IRS §415(c)', url: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-415-limits-on-plan-contributions' },
            { label: 'IRS: in-plan Roth rollovers', url: 'https://www.irs.gov/retirement-plans/in-plan-roth-rollovers' },
          ]} />
        </StrategyCard>

        {/* Strategy 6 */}
        <StrategyCard num="6" title="Roth conversion ladder" tag="Advanced" tagColor="#facc15">
          <Def>
            A Roth conversion ladder is a multi-year strategy: retire (or semi-retire) early, then convert a Traditional 401(k)/IRA balance to Roth each year
            in amounts that keep you in a low tax bracket. After the 5-year holding period, converted amounts are accessible penalty-free.
            Often used alongside a FIRE strategy to bridge the gap before age 59½.
          </Def>
          <Example>
            You retire at 50 with $1M in Traditional 401(k). You roll it to a Traditional IRA. Each year, you convert $45,000 (staying in the 12% bracket
            with modest other income). After 5 years, the first $45,000 converted is accessible tax-free. Each subsequent year, another rung of the ladder matures.
            You spend converted Roth dollars while the unconverted balance continues growing.
          </Example>
          <WhenApplies
            applies={['Early retirees with low income in retirement gap years', 'Traditional 401k/IRA balances too large (future RMD creep risk)', 'Low-bracket years after retirement, before Social Security or pension income starts']}
            doesNot={['Age 59½+ (direct withdrawals available; ladder less necessary)', 'High income in all retirement years (bracket never low enough to convert cheaply)', 'Short time horizon (each conversion needs 5 years before access)']}
          />
          <TaxForms forms="Form 8606: track Roth IRA basis and conversions. Form 1099-R: conversion reported as income. Roth distribution rules: 5-year rule applies per conversion." />
          <Sources links={[
            { label: 'IRS: Roth IRA conversions', url: 'https://www.irs.gov/retirement-plans/retirement-plans-faqs-regarding-iras-contributions' },
            { label: 'IRS Form 8606', url: 'https://www.irs.gov/forms-pubs/about-form-8606' },
          ]} />
        </StrategyCard>

        {/* Strategy 7 */}
        <StrategyCard num="7" title="After-tax to Backdoor Roth (for high-MAGI)" tag="Advanced" tagColor="#facc15">
          <Def>
            Roth IRA direct contributions phase out at high MAGI levels. The backdoor Roth IRA lets high earners still fund a Roth by making a non-deductible
            Traditional IRA contribution (Form 8606) and then immediately converting it to Roth. The 401(k) connect: rolling old 401(k) balances to your current plan
            (rather than to an IRA) avoids the pro-rata rule that can make the backdoor taxable.
          </Def>
          <Example>
            {`${year} Roth IRA phaseout (single): $150,000–$165,000 MAGI.
You earn $200,000. You can't contribute directly to a Roth IRA.
Solution: contribute $7,000 to a Traditional IRA (non-deductible, no basis), then immediately convert to Roth.
Tax owed on conversion: $0 (you had no deduction; the only gains are on the brief holding period).
Critical: keep no pre-tax IRA dollars — or the pro-rata rule applies and part of the conversion is taxable.`}
          </Example>
          <WhenApplies
            applies={['MAGI above Roth IRA phaseout thresholds', 'No pre-tax Traditional IRA balance (or all rolled into current 401k)', 'Wanting Roth IRA benefits without income cap']}
            doesNot={['You have large pre-tax IRA balances you cannot roll to a 401k (pro-rata rule makes conversion taxable)', 'Your MAGI is below the phaseout — direct Roth IRA is simpler']}
          />
          <TaxForms forms="Form 8606 (non-deductible IRA basis), Form 1099-R (conversion). Must track basis each year you make non-deductible contributions." />
          <Sources links={[
            { label: 'IRS: Traditional IRA deductibility', url: 'https://www.irs.gov/retirement-plans/ira-deduction-limits' },
            { label: 'IRS Form 8606', url: 'https://www.irs.gov/forms-pubs/about-form-8606' },
          ]} />
        </StrategyCard>

        {/* Strategy 8 */}
        <StrategyCard num="8" title="Rule of 55" tag="Early Access" tagColor="#60a5fa">
          <Def>
            The Rule of 55 (IRC §72(t)(2)(A)(v)) allows penalty-free 401(k) withdrawals if you separate from service in or after the year you turn 55.
            No 10% early withdrawal penalty. Normal income tax still applies. Applies only to the 401(k) at the employer you left — not prior 401(k)s or IRAs.
          </Def>
          <Example>
            You leave your employer in {year} at age 56. You have $400,000 in that employer's 401(k). You can withdraw any amount penalty-free.
            Each dollar withdrawn is ordinary income. If you take $50,000, it's added to other income for the year and taxed at your marginal rate.
            Rolling to an IRA first would remove the Rule of 55 protection — wait until 59½ if you roll.
          </Example>
          <WhenApplies
            applies={['Separated from service at 55 or older', 'Funds in the 401(k) of the employer you left', 'Needing income before age 59½ without 72(t) SEPP complexity']}
            doesNot={['Prior employer 401(k)s (must keep at the employer where you turned 55)', 'IRAs (59½ rule applies; Rule of 55 does not)', 'Separated before the year you turn 55']}
          />
          <TaxForms forms="Form 1099-R with distribution code 2 (early, exception applies). Income reported on Form 1040 line 4b/5b." />
          <Sources links={[
            { label: 'IRS §72(t)', url: 'https://www.irs.gov/retirement-plans/retirement-plans-faqs-regarding-substantially-equal-periodic-payments' },
            { label: 'IRS: early distributions', url: 'https://www.irs.gov/taxtopics/tc558' },
          ]} />
        </StrategyCard>

        {/* Strategy 9 */}
        <StrategyCard num="9" title="Net Unrealized Appreciation (NUA)" tag="Company Stock" tagColor="#facc15">
          <Def>
            If your 401(k) holds employer stock that has appreciated significantly, NUA treatment lets you take a lump-sum distribution of that stock,
            pay ordinary income tax only on the cost basis (what the plan paid for the shares), and then pay long-term capital gains rates on all the appreciation
            when you eventually sell. This can be dramatically lower than the ordinary income rate that would apply if the stock stayed in the 401(k).
          </Def>
          <Example>
            Plan purchased your company stock at $10/share. Current value: $60/share. You hold 1,000 shares in the plan ($60,000 value).
            Cost basis: $10,000. NUA: $50,000.
            On distribution: pay ordinary income tax on $10,000 (the basis).
            When you sell the shares: pay long-term capital gains tax on the $50,000 NUA (0%/15%/20% rate, not 22–37%).
            Vs. rolling to IRA: the full $60,000 growth would eventually be taxed at ordinary income rates.
          </Example>
          <WhenApplies
            applies={['Highly appreciated employer stock in 401(k)', 'Taking a lump-sum distribution (required for NUA treatment)', 'Lower marginal rate in the distribution year than long-term capital gains rate would impose']}
            doesNot={['Stock has little appreciation (NUA is small; not worth the complexity)', 'No employer stock in the plan', 'Lump-sum distribution not feasible (only partial distribution — NUA requires lump sum)']}
          />
          <TaxForms forms="Form 1099-R: Box 6 shows NUA amount. Ordinary income on Box 2a (cost basis). Long-term capital gain on NUA when shares sold (Schedule D)." />
          <Sources links={[
            { label: 'IRS: NUA treatment', url: 'https://www.irs.gov/publications/p575' },
            { label: 'IRS Topic 412: lump-sum distributions', url: 'https://www.irs.gov/taxtopics/tc412' },
          ]} />
        </StrategyCard>

        {/* Strategy 10 */}
        <StrategyCard num="10" title="Pro-rata rule" tag="Conversion Math" tagColor="#60a5fa">
          <Def>
            The pro-rata rule (IRC §408(d)(2)) prevents you from selectively converting only non-deductible (after-tax) IRA dollars to Roth.
            When you have a mix of pre-tax and after-tax IRA balances, every conversion is treated as a proportional blend.
            If 90% of your IRA is pre-tax and you convert $10,000, $9,000 is taxable even if you intended to convert only the $1,000 basis.
            Relevant to the backdoor Roth IRA and to rolling 401(k) into IRA.
          </Def>
          <Example>
            IRA balance: $90,000 pre-tax rollover + $10,000 non-deductible contribution = $100,000 total.
            Basis: $10,000 (10%). You convert $10,000 to Roth.
            Taxable portion: 90% × $10,000 = $9,000. Tax-free portion: $1,000.
            Solution: roll the $90,000 pre-tax amount into your current employer's 401(k) first (if it accepts rollovers). Then the IRA holds only the $10,000 basis → 0% taxable on conversion.
          </Example>
          <WhenApplies
            applies={['Executing a backdoor Roth IRA with existing pre-tax IRA dollars', 'Deciding whether to roll old 401(k) to IRA vs current 401(k)', 'Any Roth conversion when you have mixed IRA basis']}
            doesNot={['You have no Traditional/rollover IRA balances', '401(k) Roth conversions within a plan (pro-rata applies to IRAs, not 401k in-plan conversions)']}
          />
          <TaxForms forms="Form 8606 (mandatory each year with non-deductible IRA contribution or conversion). Failure to file Form 8606 can result in double taxation on withdrawal." />
          <Sources links={[
            { label: 'IRS §408(d)(2)', url: 'https://www.irs.gov/publications/p590b' },
            { label: 'IRS Form 8606 instructions', url: 'https://www.irs.gov/forms-pubs/about-form-8606' },
          ]} />
        </StrategyCard>

        {/* Strategy 11 */}
        <StrategyCard num="11" title="RMD planning (age 73+ / 75+)" tag="Distribution" tagColor="#60a5fa">
          <Def>
            Required Minimum Distributions (RMDs): under SECURE 2.0, the RMD start age increased.
            For those born between 1951–1959: RMDs start at age 73. For those born 1960+: RMDs start at age 75.
            RMDs are calculated annually using the account balance on Dec 31 of the prior year divided by an IRS life expectancy factor.
            Roth 401(k) accounts are now exempt from RMDs (SECURE 2.0, effective 2024). Roth IRAs have never had RMDs.
            Traditional 401(k) and IRA balances are subject to RMDs.
          </Def>
          <Example>
            Age 74, Traditional 401(k) balance on Dec 31 prior year: $1,000,000. IRS Uniform Lifetime Table factor (age 74): 25.5.
            RMD: $1,000,000 ÷ 25.5 = $39,216. This is added to ordinary income for the year.
            Strategy: Roth conversions before RMDs begin (say, ages 65–72) can reduce the Traditional balance and lower future RMDs, reducing bracket creep from forced income.
          </Example>
          <WhenApplies
            applies={['Age 70+ planning for mandatory distributions', 'Large Traditional 401(k)/IRA balances that will generate high RMD income', 'Married couples where one spouse has much lower income in pre-RMD years (conversion opportunity)']}
            doesNot={['Roth 401k (no RMD for account owner after SECURE 2.0)', 'Roth IRA (never subject to RMD)', 'Still working past RMD age with funds at current employer (can delay until retirement)']}
          />
          <TaxForms forms="Form 5329 (if RMD not taken — 25% excise tax). RMD amounts reported on Form 1099-R and taxed as ordinary income on Form 1040." />
          <Sources links={[
            { label: 'IRS RMD overview', url: 'https://www.irs.gov/retirement-plans/retirement-plans-faqs-regarding-required-minimum-distributions' },
            { label: 'IRS: SECURE 2.0 summary', url: 'https://www.irs.gov/retirement-plans/secure-2-0-act-of-2022-changes-to-the-retirement-plan-environment' },
            { label: 'IRS Pub 590-B', url: 'https://www.irs.gov/publications/p590b' },
          ]} />
        </StrategyCard>

      </div>
    </MoneyLayout>
  )
}
