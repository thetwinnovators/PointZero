import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { TaxAdviceBanner } from './FlowTax.jsx'
import { useStoreSelector } from '../../../store/useStore.js'
import { currentLimits } from '../../../lib/money/irsLimits.js'

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

const TAX_SUB_NAV = [
  { label: 'Overview',      path: '/money/tax' },
  { label: 'Current Year',  path: '/money/tax/current' },
  { label: 'Opportunities', path: '/money/tax/opportunities' },
  { label: 'Year-End',      path: '/money/tax/year-end' },
  { label: 'History',       path: '/money/tax/history' },
  { label: 'Concepts',      path: '/money/tax/concepts' },
]

function TaxSubNav({ active }) {
  const navigate = useNavigate()
  return (
    <div className="flex gap-1 mb-6 overflow-x-auto pb-0.5">
      {TAX_SUB_NAV.map(item => (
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

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

// Standard deduction 2026
const STANDARD_DEDUCTIONS_2026 = { single: 14600, mfj: 29200, hoh: 21900 }
// 0% LTCG brackets 2026
const LTCG_0_SINGLE = 47025
const LTCG_0_MFJ = 94050

// ─── Opportunity Card ─────────────────────────────────────────────────────────

function OpportunityCard({ title, applicable, why, what, concept, irsLink }) {
  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-3 transition-all"
      style={{
        background: applicable ? 'var(--color-bg-glass)' : 'rgba(255,255,255,0.02)',
        border: `1px solid ${applicable ? 'var(--color-border-subtle)' : 'rgba(255,255,255,0.04)'}`,
        opacity: applicable ? 1 : 0.55,
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3
            className="text-sm font-semibold"
            style={{ color: applicable ? 'var(--color-text-primary)' : 'var(--color-text-tertiary)' }}
          >
            {applicable ? '&#9889; ' : ''}{title}
          </h3>
          <span
            className="text-[10px] px-2 py-0.5 rounded-full self-start"
            style={
              applicable
                ? { background: 'rgba(250,204,21,0.12)', color: '#facc15' }
                : { background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-tertiary)' }
            }
          >
            {applicable ? 'May apply' : 'Not applicable based on your data'}
          </span>
        </div>
      </div>

      {applicable ? (
        <>
          <div className="flex flex-col gap-2">
            <div>
              <p className="text-[10px] font-semibold text-[color:var(--color-text-tertiary)] uppercase tracking-wider mb-1">Why it may apply</p>
              <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed">{why}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold text-[color:var(--color-text-tertiary)] uppercase tracking-wider mb-1">What to consider</p>
              <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed">{what}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <a
              href="https://www.aicpa-cima.com/forms/findacpa"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs px-3 py-1.5 rounded-full transition-all font-medium"
              style={{ background: 'rgba(250,204,21,0.15)', color: '#facc15', border: '1px solid rgba(250,204,21,0.3)' }}
            >
              Consult a CPA or EA &rarr;
            </a>
            {irsLink && (
              <a href={irsLink.url} target="_blank" rel="noopener noreferrer" className="text-xs text-[color:var(--color-text-tertiary)] hover:text-amber-400 underline">
                {irsLink.label} &rarr;
              </a>
            )}
          </div>
        </>
      ) : (
        <p className="text-xs text-[color:var(--color-text-tertiary)]">
          {concept}
        </p>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function TaxOpportunities() {
  const taxYears       = useStoreSelector(s => s.taxYears)
  const taxAssumptions = useStoreSelector(s => s.taxAssumptions)
  const investHoldings = useStoreSelector(s => s.investHoldings)
  const investAccounts = useStoreSelector(s => s.investAccounts)
  const investContributions = useStoreSelector(s => s.investContributions)
  const flow401kProfile = useStoreSelector(s => s.flow401kProfile)

  const year = new Date().getFullYear()
  const limits = useMemo(() => currentLimits(), [])
  const filingStatus = taxAssumptions?.filingStatus || 'single'
  const bkey = filingStatus === 'mfj' ? 'mfj' : filingStatus === 'hoh' ? 'hoh' : 'single'
  const yearData = taxYears?.[year] ?? {}
  const agi = Number(yearData?.agi) || 0
  const incomeRows = yearData?.incomeRows || []
  const grossIncome = incomeRows.reduce((s, r) => s + (Number(r.amount) || 0), 0)

  const opportunities = useMemo(() => {
    // 1. Tax-loss harvesting
    let harvestableLoss = 0
    Object.values(investHoldings || {}).forEach(h => {
      const shares = Number(h.shares) || 0
      const cost = shares * (Number(h.costBasisPerShare) || 0)
      const val = shares * (Number(h.currentPrice) || 0)
      if (cost > 0 && val > 0 && cost - val > 0) harvestableLoss += cost - val
    })
    const tlhApplicable = harvestableLoss > 500

    // 2. Charitable bunching
    const itemized = yearData?.itemized || {}
    const charitable = Number(itemized.charitable) || 0
    const stdDed = STANDARD_DEDUCTIONS_2026[bkey]
    const itemizedTotal = ['mortgageInterest', 'stateTaxes', 'charitable', 'medicalExpenses']
      .reduce((s, k) => s + Math.min(Number(itemized[k]) || 0, k === 'stateTaxes' ? 10000 : Infinity), 0)
    const bunchingApplicable = itemizedTotal > 0 && itemizedTotal < stdDed && itemizedTotal > stdDed * 0.6

    // 3. HSA gap
    let hsaYTD = 0
    Object.entries(investContributions || {}).forEach(([key, amount]) => {
      if (!key.endsWith(`_${year}`)) return
      const acctId = key.replace(`_${year}`, '')
      const acct = (investAccounts || {})[acctId]
      if (acct && (acct.type || '').toLowerCase() === 'hsa') {
        hsaYTD += Number(amount) || 0
      }
    })
    const hsaGap = limits.hsaIndividual - hsaYTD
    const hsaApplicable = hsaGap > 0

    // 4. Roth conversion window
    // Determine bracket from agi. In 22% or lower bracket = potentially good window
    const isBelowConvThreshold = agi > 0 && agi < (bkey === 'mfj' ? 94300 : 47150)
    const rothConvApplicable = isBelowConvThreshold

    // 5. Capital gains harvest
    const ltcgThreshold = bkey === 'mfj' ? LTCG_0_MFJ : LTCG_0_SINGLE
    const taxableIncome = Math.max(0, agi - stdDed)
    const cgHarvestApplicable = taxableIncome > 0 && taxableIncome < ltcgThreshold

    // 6. FSA forfeiture risk
    // If user has FSA account with a balance, flag
    let fsaBalance = 0
    Object.values(investAccounts || {}).forEach(a => {
      if ((a.type || '').toLowerCase() === 'fsa') {
        fsaBalance += Number(a.balance) || 0
      }
    })
    const fsaApplicable = fsaBalance > 500

    // 7. Backdoor Roth window
    // High MAGI + no traditional IRA balance
    let tradIRABalance = 0
    Object.values(investAccounts || {}).forEach(a => {
      const t = (a.type || '').toLowerCase()
      if (t === 'traditional' || t === 'traditional_ira' || t === 'ira') {
        tradIRABalance += Number(a.balance) || 0
      }
    })
    const rothPhaseoutSingle = limits.rothIRAPhaseoutSingle_start
    const rothPhaseoutMFJ = limits.rothIRAPhaseoutMFJ_start
    const rothThreshold = bkey === 'mfj' ? rothPhaseoutMFJ : rothPhaseoutSingle
    const backdoorApplicable = agi > rothThreshold && tradIRABalance === 0

    // 8. Mega backdoor
    const megaApplicable = !!(
      flow401kProfile?.planAllowsAfterTax &&
      flow401kProfile?.planAllowsInServiceConversion
    )

    return {
      tlh: { applicable: tlhApplicable, harvestableLoss },
      bunching: { applicable: bunchingApplicable, itemizedTotal, stdDed },
      hsaGap: { applicable: hsaApplicable, hsaGap, hsaYTD },
      rothConv: { applicable: rothConvApplicable, agi, threshold: bkey === 'mfj' ? 94300 : 47150 },
      cgHarvest: { applicable: cgHarvestApplicable, taxableIncome, ltcgThreshold },
      fsa: { applicable: fsaApplicable, fsaBalance },
      backdoor: { applicable: backdoorApplicable, agi, rothThreshold },
      mega: { applicable: megaApplicable },
    }
  }, [investHoldings, investAccounts, investContributions, flow401kProfile, yearData, agi, bkey, limits, year, stdDed])

  // destructure for clarity
  const { tlh, bunching, hsaGap, rothConv, cgHarvest, fsa, backdoor, mega } = opportunities
  const stdDed = STANDARD_DEDUCTIONS_2026[bkey]

  return (
    <MoneyLayout activeTab="tax">
      <TaxSubNav active="/money/tax/opportunities" />
      <TaxAdviceBanner />

      <p className="text-xs text-[color:var(--color-text-secondary)] mb-5">
        Opportunities are computed from your current data. Each one is educational — verify suitability with a CPA or EA before acting.
      </p>

      <div className="flex flex-col gap-4">
        {/* 1. Tax-loss harvesting */}
        <OpportunityCard
          title="Tax-Loss Harvesting"
          applicable={tlh.applicable}
          why={`You have ${fmtFull(tlh.harvestableLoss)} in unrealized losses across your holdings. Realizing these losses can offset capital gains (and up to $3,000/yr of ordinary income), reducing your current-year tax bill.`}
          what="Sell the losing position(s) and immediately reinvest in a similar (but not substantially identical) security to maintain market exposure. Watch the 30-day wash-sale window. Losses carry forward indefinitely."
          concept="Tax-loss harvesting applies when you have holdings with unrealized losses greater than $500. None detected in your current holdings."
          irsLink={{ url: 'https://www.irs.gov/publications/p550', label: 'IRS Pub 550' }}
        />

        {/* 2. Charitable bunching */}
        <OpportunityCard
          title="Charitable Bunching"
          applicable={bunching.applicable}
          why={`Your itemized deductions (${fmtFull(bunching.itemizedTotal)}) are below the standard deduction (${fmtFull(bunching.stdDed)}), but you're giving charitably. By bunching two years of charitable giving into one year, you may exceed the standard deduction threshold and get a larger combined benefit.`}
          what="Give two years of charitable contributions in one calendar year (or use a Donor-Advised Fund), then take the standard deduction the next year. Net effect: larger total deduction over two years."
          concept="Charitable bunching applies when itemized deductions are near (but below) the standard deduction. Your data doesn't currently show this pattern."
          irsLink={{ url: 'https://www.irs.gov/charities-non-profits/charitable-contributions', label: 'IRS: Charitable Contributions' }}
        />

        {/* 3. HSA contribution gap */}
        <OpportunityCard
          title="HSA Contribution Gap"
          applicable={hsaGap.applicable}
          why={`You've contributed ${fmtFull(hsaGap.hsaYTD)} to your HSA this year, leaving ${fmtFull(hsaGap.hsaGap)} of the ${fmtFull(limits.hsaIndividual)} individual limit unused. HSA contributions are triple-tax-advantaged: pre-tax in, tax-free growth, tax-free out for medical expenses.`}
          what="Max out your HSA before the April 15 contribution deadline (prior year contributions are allowed until then). Invest the balance in index funds for long-term tax-free growth. Save receipts for future tax-free reimbursement."
          concept="HSA gap applies when your year-to-date HSA contributions are below the annual limit. No HSA account with tracked contributions detected."
          irsLink={{ url: 'https://www.irs.gov/publications/p969', label: 'IRS Pub 969: HSAs' }}
        />

        {/* 4. Roth conversion window */}
        <OpportunityCard
          title="Roth Conversion Window"
          applicable={rothConv.applicable}
          why={`Your projected income (${fmtFull(rothConv.agi)}) is below the 22% bracket threshold (${fmtFull(rothConv.threshold)}). Low-income years are ideal for converting Traditional IRA / 401(k) funds to Roth at lower marginal rates.`}
          what="Determine how much you can convert before jumping into a higher bracket. Convert before December 31. Pay the tax from non-IRA funds for maximum benefit. Model the long-term benefit with a CPA."
          concept="Roth conversion is most valuable in below-22%-bracket years. Your current projected income is not clearly in a low-bracket window."
          irsLink={{ url: 'https://www.irs.gov/retirement-plans/roth-iras', label: 'IRS: Roth IRAs' }}
        />

        {/* 5. Capital gains harvest */}
        <OpportunityCard
          title="Capital Gains Harvest (0% Rate)"
          applicable={cgHarvest.applicable}
          why={`Your estimated taxable income (${fmtFull(cgHarvest.taxableIncome)}) is below the 0% long-term capital gains threshold (${fmtFull(cgHarvest.ltcgThreshold)} for ${bkey === 'mfj' ? 'MFJ' : 'single'}). You may be able to realize long-term gains with zero federal capital gains tax, permanently stepping up your cost basis.`}
          what="Sell appreciated long-term holdings, recognize the gain at 0%, and immediately rebuy to reset your cost basis. This reduces future taxable gains. Be mindful of income limits and state taxes."
          concept="Capital gains harvesting at 0% applies when your taxable income is below the 0% LTCG threshold. Your current income level doesn't clearly qualify."
          irsLink={{ url: 'https://www.irs.gov/taxtopics/tc409', label: 'IRS Topic 409: Capital Gains' }}
        />

        {/* 6. FSA forfeiture risk */}
        <OpportunityCard
          title="FSA Forfeiture Risk"
          applicable={fsa.applicable}
          why={`An FSA account with ${fmtFull(fsa.fsaBalance)} balance was detected. FSA funds are use-it-or-lose-it (with limited grace periods). If you won't spend this before year-end, you may forfeit unused funds.`}
          what="Review eligible FSA expenses: medical, dental, vision, prescriptions, and many OTC items (since 2020). Use FSA funds for eligible purchases before your plan's deadline. Check your plan's grace period or rollover rules (limited to $660 in 2026)."
          concept="FSA forfeiture risk applies if you have an FSA account with a balance likely to exceed year-end medical expenses. No FSA account detected in your accounts."
          irsLink={{ url: 'https://www.irs.gov/publications/p969', label: 'IRS Pub 969: FSAs' }}
        />

        {/* 7. Backdoor Roth window */}
        <OpportunityCard
          title="Backdoor Roth IRA"
          applicable={backdoor.applicable}
          why={`Your income (${fmtFull(backdoor.agi)}) exceeds the Roth IRA direct contribution phase-out (${fmtFull(backdoor.rothThreshold)}), but you have no pre-existing Traditional IRA balance. This is the ideal setup for a clean backdoor Roth conversion with no pro-rata tax complications.`}
          what="Contribute $7,000 (2026 limit) to a non-deductible Traditional IRA, then immediately convert to Roth. File Form 8606. If done quickly after contribution, minimal taxable gain. Confirm no other IRA balances that could trigger pro-rata rule."
          concept="Backdoor Roth applies when income exceeds Roth limits and you have no pre-tax IRA balance. Either your income is within direct contribution limits, or you have existing Traditional IRA balances that would complicate the strategy."
          irsLink={{ url: 'https://www.irs.gov/publications/p590a', label: 'IRS Pub 590-A: IRA Contributions' }}
        />

        {/* 8. Mega backdoor Roth */}
        <OpportunityCard
          title="Mega Backdoor Roth"
          applicable={mega.applicable}
          why="Your 401(k) profile indicates your plan supports after-tax contributions AND in-service distributions or in-plan Roth conversions. This allows contributing up to the §415(c) limit ($70,000 in 2026) in Roth-equivalent money beyond the standard $23,500 deferral limit."
          what="Contribute after-tax dollars to your 401(k) beyond the employee deferral limit. Then convert them in-plan to Roth (or roll to a Roth IRA). Confirm with your plan administrator that your specific plan allows both after-tax contributions and in-service distributions."
          concept="Mega backdoor Roth requires a 401(k) plan that explicitly allows both after-tax contributions and in-service distributions/Roth conversions. Your 401(k) profile doesn't currently indicate both features are available."
          irsLink={{ url: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-401k-and-profit-sharing-plan-contribution-limits', label: 'IRS: 401(k) Contribution Limits' }}
        />
      </div>
    </MoneyLayout>
  )
}
