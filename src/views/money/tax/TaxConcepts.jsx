import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { TaxAdviceBanner } from './FlowTax.jsx'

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

// ─── Concept library ──────────────────────────────────────────────────────────

const CONCEPTS = [
  // ── Tax-Advantaged Accounts ─────────────────────────────────────────────
  {
    id: 'taa-401k',
    category: 'Tax-Advantaged Accounts',
    title: '401(k) Contribution Rules',
    definition: 'A 401(k) lets employees defer salary pre-tax (Traditional) or after-tax (Roth) up to the IRS annual limit. The 2026 employee deferral limit is $23,500, with a $7,500 catch-up for age 50+ and an $11,250 super catch-up for ages 60-63 (SECURE 2.0). Employer contributions and employee deferrals combined cannot exceed $70,000.',
    example: 'Age 62 in 2026: defer $23,500 + $11,250 super catch-up = $34,750. With employer match of $10,000, total = $44,750 — all within the $70,000 §415(c) cap.',
    sourceName: 'IRS: 401(k) Plans',
    source: 'https://www.irs.gov/retirement-plans/401k-plans',
  },
  {
    id: 'taa-roth-ira',
    category: 'Tax-Advantaged Accounts',
    title: 'Roth IRA Rules',
    definition: 'Roth IRA contributions are after-tax; qualified withdrawals (including all earnings after age 59½ with a 5-year account history) are completely tax-free. 2026 contribution limit: $7,000 ($8,000 age 50+). Income phase-out: $150,000–$165,000 single / $236,000–$246,000 MFJ.',
    example: 'Single filer, $140K income: full $7,000 Roth contribution allowed. At $160K income: partially phased out. At $165K+: ineligible for direct contribution (use backdoor Roth).',
    sourceName: 'IRS: Roth IRAs',
    source: 'https://www.irs.gov/retirement-plans/roth-iras',
  },
  {
    id: 'taa-traditional-ira',
    category: 'Tax-Advantaged Accounts',
    title: 'Traditional IRA',
    definition: 'Traditional IRA contributions may be tax-deductible depending on income and whether you have a workplace retirement plan. Growth is tax-deferred. Withdrawals in retirement are ordinary income. Required Minimum Distributions begin at age 73.',
    example: 'No workplace plan: full deduction up to $7,000 regardless of income. With workplace plan, single filer: deductible up to $77K income (2026), partially phased out to $87K.',
    sourceName: 'IRS: Traditional IRAs',
    source: 'https://www.irs.gov/retirement-plans/traditional-iras',
  },
  {
    id: 'taa-hsa',
    category: 'Tax-Advantaged Accounts',
    title: 'HSA Triple-Tax Advantage',
    definition: 'The Health Savings Account has three tax benefits: (1) contributions are pre-tax / tax-deductible, (2) investment growth is tax-deferred, (3) withdrawals for qualified medical expenses are tax-free. After age 65, withdrawals for any purpose are taxed as ordinary income like a Traditional IRA.',
    example: '2026 family limit: $8,750. Invest in index funds, let it grow for 20 years at 7%/yr = ~$376K. Pay medical costs out-of-pocket and save receipts — reimburse yourself at any point in the future, tax-free.',
    sourceName: 'IRS Pub 969: HSAs',
    source: 'https://www.irs.gov/publications/p969',
  },
  {
    id: 'taa-fsa',
    category: 'Tax-Advantaged Accounts',
    title: 'Flexible Spending Account (FSA)',
    definition: 'A Flexible Spending Account lets employees set aside pre-tax dollars for qualified medical expenses. 2026 limit: $3,300. Use-it-or-lose-it: funds must be spent by the plan year end (with optional 2.5-month grace period or up to $660 rollover). Not investable; best used for predictable medical costs.',
    example: 'Contribute $3,300 to FSA; save ~$726 in taxes (22% bracket). Use for glasses, dental work, prescriptions, and many OTC items. Must spend before plan deadline or forfeit.',
    sourceName: 'IRS Pub 969: FSAs',
    source: 'https://www.irs.gov/publications/p969',
  },
  {
    id: 'taa-529',
    category: 'Tax-Advantaged Accounts',
    title: '529 Education Plan',
    definition: 'A 529 plan lets you invest after-tax dollars for education expenses; growth and qualified withdrawals are tax-free federally. Many states provide a state income tax deduction for contributions. SECURE 2.0 allows unused 529 funds to be rolled into a Roth IRA for the beneficiary (up to $35,000 lifetime, 15-year rule applies).',
    example: 'Contribute $10,000/yr for 18 years at 7% growth = ~$338K. Withdraw for college tuition, room & board, K-12 tuition (up to $10K/yr): zero federal tax on all growth.',
    sourceName: 'IRS Pub 970: Education Benefits',
    source: 'https://www.irs.gov/publications/p970',
  },

  // ── Tax Strategies ──────────────────────────────────────────────────────
  {
    id: 'ts-tlh',
    category: 'Tax Strategies',
    title: 'Tax-Loss Harvesting',
    definition: 'Selling securities at a loss to offset capital gains (and up to $3,000/yr of ordinary income). Losses carry forward indefinitely. Immediately reinvest in a similar-but-not-substantially-identical security to maintain market exposure. Watch the 30-day wash-sale rule.',
    example: 'You hold VTI with a $15,000 unrealized loss. Sell VTI, buy SCHB immediately. Harvest $15,000 in losses to offset gains this year. Unused losses carry to future years.',
    sourceName: 'IRS Pub 550: Investment Income',
    source: 'https://www.irs.gov/publications/p550',
  },
  {
    id: 'ts-tgh',
    category: 'Tax Strategies',
    title: 'Tax-Gain Harvesting',
    definition: 'Intentionally realizing long-term capital gains in a year when your income is low enough to qualify for the 0% LTCG rate (taxable income below ~$47,025 single / $94,050 MFJ in 2026). You permanently reset cost basis upward with no federal tax cost.',
    example: 'In a sabbatical year with $40K taxable income (single), sell $15,000 of appreciated VTI. Pay 0% LTCG federally. Immediately rebuy — new basis is $15K higher, reducing future capital gains.',
    sourceName: 'IRS Topic 409: Capital Gains',
    source: 'https://www.irs.gov/taxtopics/tc409',
  },
  {
    id: 'ts-asset-location',
    category: 'Tax Strategies',
    title: 'Asset Location',
    definition: 'Placing investments in the account type where they are taxed most favorably. Bond funds and REITs (high ordinary income) belong in tax-deferred accounts. Tax-efficient index funds belong in taxable accounts. High-growth individual stocks belong in Roth.',
    example: 'Hold bonds in Traditional IRA (defers ordinary income tax), total stock market in taxable (qualified dividends, favorable capital gains), and high-growth tech in Roth (all future gains tax-free).',
    sourceName: 'Bogleheads: Tax-Efficient Fund Placement',
    source: 'https://www.bogleheads.org/wiki/Tax-efficient_fund_placement',
  },
  {
    id: 'ts-roth-conversion',
    category: 'Tax Strategies',
    title: 'Roth Conversion',
    definition: 'Converting Traditional IRA or 401(k) funds to Roth by paying income tax on the converted amount now, in exchange for tax-free growth and withdrawals. Most valuable in low-income years (below your long-run tax rate). Deadline: December 31 of the tax year.',
    example: 'You retire at 58, income drops to $40K. Convert $30K from Traditional IRA to Roth — taxed at ~12%. Over 25 years at 7%, that $30K grows to ~$163K entirely tax-free.',
    sourceName: 'IRS: Roth Conversions',
    source: 'https://www.irs.gov/retirement-plans/roth-iras',
  },
  {
    id: 'ts-mega-backdoor',
    category: 'Tax Strategies',
    title: 'Mega Backdoor Roth',
    definition: 'Contributing after-tax dollars to a 401(k) beyond the employee deferral limit, then converting those contributions in-plan to Roth. Requires the plan to allow both after-tax contributions and in-service distributions or in-plan Roth conversions. Can fund up to the §415(c) limit ($70,000 in 2026).',
    example: 'Max $23,500 pre-tax 401(k). Employer contributes $6,500. Remaining §415(c) room: $40,000 in after-tax. Convert all $40,000 in-plan to Roth. Total Roth-equivalent this year: $63,500.',
    sourceName: 'Bogleheads: Mega Backdoor Roth',
    source: 'https://www.bogleheads.org/wiki/Mega-backdoor_Roth',
  },

  // ── Special Income ──────────────────────────────────────────────────────
  {
    id: 'si-rsu',
    category: 'Special Income',
    title: 'RSU Vesting Tax',
    definition: 'RSU vesting creates ordinary income equal to the fair market value of shares on the vest date. Employers withhold at the supplemental rate (~22% federal). Your cost basis = FMV at vest. Subsequent price movement is a capital gain (short or long term based on holding period from vest).',
    example: '500 RSUs vest at $80/share = $40,000 ordinary income. Employer withholds ~$12,400 (31% total). You receive ~345 net shares. If sold at $90/share 13 months later, $5,000 LTCG at favorable rates.',
    sourceName: 'IRS Pub 525: Taxable Income',
    source: 'https://www.irs.gov/publications/p525',
  },
  {
    id: 'si-iso',
    category: 'Special Income',
    title: 'ISO Exercise',
    definition: 'Incentive Stock Options can qualify for LTCG treatment if you hold shares 2 years from grant and 1 year from exercise. No ordinary income at exercise for regular tax — but the spread is an AMT preference item. Exercising ISOs can trigger AMT. The "qualifying disposition" holding period is critical.',
    example: 'Strike $10, FMV at exercise $50. Spread = $40/share. For regular tax: zero income at exercise. For AMT: $40/share is an AMT add-back. If held >1yr from exercise and >2yr from grant, all gain is LTCG. Otherwise ordinary income.',
    sourceName: 'IRS Topic 427: Stock Options',
    source: 'https://www.irs.gov/taxtopics/tc427',
  },
  {
    id: 'si-nso',
    category: 'Special Income',
    title: 'NSO Exercise',
    definition: 'Non-qualified Stock Options create ordinary income (subject to FICA) at exercise equal to the spread (FMV minus strike price). Your cost basis = FMV at exercise. Subsequent gains are capital gains. No AMT exposure — NSOs are taxed simply and predictably.',
    example: 'NSO strike $10, FMV at exercise $50, 1,000 shares. $40,000 ordinary income + FICA at exercise. Employer withholds taxes. New basis = $50,000. Sell at $60: $10,000 LTCG (if held >1yr).',
    sourceName: 'IRS Topic 427: Stock Options',
    source: 'https://www.irs.gov/taxtopics/tc427',
  },
  {
    id: 'si-espp',
    category: 'Special Income',
    title: 'ESPP Discount',
    definition: 'Employee Stock Purchase Plans let employees buy company stock at up to 15% off the lower of the beginning or end of the offering period. The discount is ordinary income on purchase; further gains are capital gains. Qualifying dispositions (hold >1yr from purchase, >2yr from offering start) get LTCG treatment on most gains.',
    example: 'Stock was $100 at offering start, $120 at purchase; buy at $85 (15% off lower price). $15/share discount = ordinary income. Sell at $120: $20/share additional gain. Hold >2yr from offering start for LTCG on the $20.',
    sourceName: 'IRS Pub 525: Taxable Income',
    source: 'https://www.irs.gov/publications/p525',
  },
  {
    id: 'si-k1',
    category: 'Special Income',
    title: 'K-1 Income',
    definition: 'A Schedule K-1 reports your share of income, deductions, and credits from partnerships, S-corps, trusts, and estates. K-1 income can include ordinary income, capital gains, rental income, and various separately stated items — each taxed differently. K-1s often arrive late (after the standard April 15 deadline).',
    example: 'LP investment issues K-1: $5,000 ordinary income, $2,000 LTCG, $500 section 179 deduction. Each component flows through to your 1040 in the appropriate section. May require amended return if K-1 arrives late.',
    sourceName: 'IRS: Schedule K-1',
    source: 'https://www.irs.gov/forms-pubs/about-schedule-k-1-form-1065',
  },
  {
    id: 'si-rental',
    category: 'Special Income',
    title: 'Rental Income',
    definition: 'Rental income is ordinary income. Deductible expenses include mortgage interest, property taxes, insurance, repairs, depreciation (27.5-year residential life), and management fees. Passive activity loss rules may limit deductions if you are not a real estate professional.',
    example: 'Rental income: $24,000. Deductions: mortgage interest $9,000, taxes $3,000, insurance $1,200, repairs $800, depreciation $5,455 = $19,455. Taxable rental income: $4,545.',
    sourceName: 'IRS Pub 527: Residential Rental Property',
    source: 'https://www.irs.gov/publications/p527',
  },

  // ── Deductions ──────────────────────────────────────────────────────────
  {
    id: 'ded-standard',
    category: 'Deductions',
    title: 'Standard Deduction',
    definition: 'The standard deduction is a flat dollar amount that reduces taxable income without itemizing expenses. 2026 amounts: $14,600 (single), $29,200 (MFJ), $21,900 (HoH). About 90% of filers take the standard deduction. Indexed for inflation annually.',
    example: 'Single filer, $80,000 AGI. Standard deduction: $14,600. Taxable income: $65,400. No need to track and itemize individual deductions — simple and available to all.',
    sourceName: 'IRS: Standard Deduction',
    source: 'https://www.irs.gov/taxtopics/tc551',
  },
  {
    id: 'ded-itemized',
    category: 'Deductions',
    title: 'Itemized Deductions',
    definition: 'You can itemize deductions on Schedule A if they exceed the standard deduction. Common items: mortgage interest, state & local taxes (SALT, capped at $10,000), charitable contributions, and medical expenses exceeding 7.5% of AGI. Itemizing requires documentation.',
    example: 'MFJ: mortgage interest $15,000 + SALT $10,000 (capped) + charity $5,000 = $30,000 itemized vs $29,200 standard. Itemizing saves an additional $800 in deductions — worth it by a slim margin.',
    sourceName: 'IRS: Itemized Deductions (Schedule A)',
    source: 'https://www.irs.gov/forms-pubs/about-schedule-a-form-1040',
  },
  {
    id: 'ded-above-line',
    category: 'Deductions',
    title: 'Above-the-Line Deductions',
    definition: 'Above-the-line deductions reduce Adjusted Gross Income (AGI) and are available even if you take the standard deduction. Key ones: student loan interest (up to $2,500), HSA contributions, 50% of self-employment tax, IRA contributions (if deductible), and educator expenses.',
    example: 'Self-employed, $120,000 gross income. SE tax: $16,955. Deduct 50% = $8,477. HSA contribution: $4,400. IRA: $7,000. AGI = $120,000 - $8,477 - $4,400 - $7,000 = $100,123 before standard deduction.',
    sourceName: 'IRS Form 1040 Schedule 1',
    source: 'https://www.irs.gov/forms-pubs/about-schedule-1-form-1040',
  },
  {
    id: 'ded-qbi',
    category: 'Deductions',
    title: 'QBI Deduction (§199A)',
    definition: 'The Qualified Business Income deduction allows pass-through business owners (sole proprietors, S-corps, partnerships) to deduct up to 20% of qualified business income. Phase-outs apply above $197,300 (single) / $394,600 (MFJ) in 2026 for most service businesses. W-2 wages and qualified property limitations apply at higher incomes.',
    example: 'Freelancer with $100K net SE income: 20% × $100K = $20,000 QBI deduction. Taxable income reduced by $20,000 before applying standard deduction. This is one of the most valuable deductions for the self-employed.',
    sourceName: 'IRS: Qualified Business Income Deduction',
    source: 'https://www.irs.gov/newsroom/qualified-business-income-deduction',
  },

  // ── Credits ─────────────────────────────────────────────────────────────
  {
    id: 'cr-saver',
    category: 'Credits',
    title: "Saver's Credit",
    definition: "The Saver's Credit (Retirement Savings Contributions Credit) is a nonrefundable credit of 10-50% of retirement contributions (up to $2,000 / $4,000 MFJ) for low-to-moderate income filers. Unlike deductions, credits directly reduce your tax bill dollar-for-dollar.",
    example: 'Single filer, $22,000 income: 50% credit rate. Contribute $2,000 to IRA → credit = $1,000 off your tax bill. Income limit for any credit (single): ~$38,500 in 2026.',
    sourceName: "IRS: Saver's Credit",
    source: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-savings-contributions-savers-credit',
  },
  {
    id: 'cr-child',
    category: 'Credits',
    title: 'Child Tax Credit',
    definition: 'Up to $2,000 per qualifying child under 17 (partially refundable up to $1,700 in 2026). Phases out starting at $200,000 (single) / $400,000 (MFJ). The Additional Child Tax Credit is the refundable portion — you can receive up to $1,700 even with no tax liability.',
    example: 'MFJ, $150,000 income, 2 kids: $4,000 total CTC, full credit (below phase-out threshold). If only $2,500 tax liability, remaining $1,500 may be partially refundable as ACTC.',
    sourceName: 'IRS: Child Tax Credit',
    source: 'https://www.irs.gov/credits-deductions/individuals/child-tax-credit',
  },
  {
    id: 'cr-eitc',
    category: 'Credits',
    title: 'Earned Income Tax Credit (EITC)',
    definition: 'The EITC is a refundable credit for low-to-moderate income workers. The credit amount increases with income up to a peak, then phases out. Maximum credit in 2026: $7,830 with 3+ qualifying children. Even childless workers may claim a small EITC. Must have earned income.',
    example: 'MFJ, $40,000 earned income, 2 children: EITC ~$6,600. If your tax bill is $3,000, the EITC results in a $3,600 refund (refundable). One of the largest credits for eligible filers.',
    sourceName: 'IRS: EITC',
    source: 'https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit-eitc',
  },
  {
    id: 'cr-aotc',
    category: 'Credits',
    title: 'American Opportunity Tax Credit',
    definition: 'The AOTC provides up to $2,500/yr for the first 4 years of post-secondary education. 40% is refundable ($1,000). Income phase-out: $80,000-$90,000 single / $160,000-$180,000 MFJ. Covers tuition, fees, and course materials.',
    example: 'Parent paying $10,000 tuition for a sophomore. AOTC credit: $2,500 (100% of first $2K + 25% of next $2K). Up to $1,000 is refundable. Claim on Form 8863.',
    sourceName: 'IRS: AOTC',
    source: 'https://www.irs.gov/credits-deductions/individuals/aotc',
  },
  {
    id: 'cr-llc',
    category: 'Credits',
    title: 'Lifetime Learning Credit',
    definition: 'The LLC provides 20% of up to $10,000 in qualified education expenses = max $2,000/yr. Available for any year of post-secondary education (no 4-year limit), graduate school, and professional courses. Non-refundable. Income phase-out same as AOTC.',
    example: 'You take an evening MBA course: $5,000 tuition. LLC = 20% × $5,000 = $1,000 non-refundable credit. Can be used for any number of years, unlike AOTC.',
    sourceName: 'IRS: Lifetime Learning Credit',
    source: 'https://www.irs.gov/credits-deductions/individuals/llc',
  },

  // ── Estate / Gift ────────────────────────────────────────────────────────
  {
    id: 'eg-annual-gift',
    category: 'Estate / Gift',
    title: 'Annual Gift Tax Exclusion',
    definition: 'You can give up to $18,000 per recipient per year (2024; $19,000 proposed for 2025-26) without gift tax or reporting requirements. Gifts above this amount count against your lifetime exemption. Married couples can "split" gifts to give $36,000 per recipient.',
    example: 'Give $18,000 each to 3 children = $54,000 total, zero gift tax and no Form 709 required. Give $25,000 to one child: $18,000 is excluded, $7,000 reduces your lifetime exemption (no tax due unless lifetime total exceeds ~$13.6M).',
    sourceName: 'IRS: Gift Tax',
    source: 'https://www.irs.gov/businesses/small-businesses-self-employed/frequently-asked-questions-on-gift-taxes',
  },
  {
    id: 'eg-lifetime',
    category: 'Estate / Gift',
    title: 'Lifetime Estate & Gift Tax Exemption',
    definition: 'The unified federal estate and gift tax exemption is ~$13.61M per person in 2024 (inflation-adjusted). Without legislative action, it sunsets to approximately $7M in 2026. Assets above the exemption are taxed at 40%. Portability allows surviving spouses to use a deceased spouse\'s unused exemption.',
    example: 'Estate of $15M in 2026 (after sunset at ~$7M): ~$8M is taxable at 40% = ~$3.2M estate tax. Same estate in 2025 ($13.61M exemption): only $1.39M taxable = ~$556K tax. Planning window is open now.',
    sourceName: 'IRS: Estate Tax',
    source: 'https://www.irs.gov/businesses/small-businesses-self-employed/estate-tax',
  },
  {
    id: 'eg-step-up',
    category: 'Estate / Gift',
    title: 'Step-Up in Basis',
    definition: 'Assets inherited at death receive a new cost basis equal to the fair market value on the date of death ("stepped up"), eliminating the capital gain accrued during the decedent\'s lifetime. Gifted assets carry over the donor\'s original basis (no step-up).',
    example: 'Parent bought VTI at $50/share in 2000; worth $300/share at death. Heir inherits and immediately sells at $300. Capital gain: $0 (basis stepped up to $300). If gifted instead: heir inherits $50 basis, owes tax on $250/share gain.',
    sourceName: 'IRS: Inherited Assets Basis',
    source: 'https://www.irs.gov/taxtopics/tc703',
  },
  {
    id: 'eg-portability',
    category: 'Estate / Gift',
    title: 'Estate Tax Portability',
    definition: 'Portability allows a surviving spouse to use the deceased spouse\'s unused estate and gift tax exemption (DSUE). Requires a timely filed estate tax return (Form 706) — even if no estate tax is owed — to elect portability. Can effectively double the exemption for married couples.',
    example: 'Spouse A dies in 2025 with $5M estate; $8.61M unused exemption. Spouse B elects portability by filing Form 706. Spouse B now has $13.61M own exemption + $8.61M DSUE = $22.22M total protection.',
    sourceName: 'IRS: Portability',
    source: 'https://www.irs.gov/businesses/small-businesses-self-employed/portability-of-a-deceased-spouses-unused-exclusion',
  },

  // ── Estimated Taxes ──────────────────────────────────────────────────────
  {
    id: 'et-safe-harbor',
    category: 'Estimated Taxes',
    title: 'Safe Harbor Rule',
    definition: 'To avoid underpayment penalties, you must pay the lesser of: (a) 100% of last year\'s tax liability, or (b) 90% of this year\'s tax. High-income filers (prior year income >$150K) must pay 110% of last year\'s tax for the 100% safe harbor. Withholding counts toward estimated payments.',
    example: 'You owed $20,000 in 2025. Safe harbor = $20,000. Pay at least $5,000/quarter (via withholding + estimates). Even if you owe $30,000 in 2026, you avoid the underpayment penalty.',
    sourceName: 'IRS: Underpayment Penalty',
    source: 'https://www.irs.gov/taxtopics/tc306',
  },
  {
    id: 'et-underpayment',
    category: 'Estimated Taxes',
    title: 'Underpayment Penalty',
    definition: 'If you owe more than $1,000 at filing and haven\'t met the safe harbor, the IRS charges an underpayment penalty (approximately the federal short-term rate + 3%). It accrues quarterly. The penalty is computed per quarter — paying late in the year doesn\'t fully offset underpayment in earlier quarters.',
    example: 'You owed $8,000 at filing, didn\'t pay estimated taxes. Penalty rate ~7% (2025). Penalty ≈ $560. Not catastrophic, but preventable. If $100,000+ underpayment, penalties become significant.',
    sourceName: 'IRS Topic 306: Penalty for Underpayment',
    source: 'https://www.irs.gov/taxtopics/tc306',
  },
  {
    id: 'et-quarterly',
    category: 'Estimated Taxes',
    title: 'Quarterly Payment Schedule',
    definition: 'Estimated tax payments are due four times per year: April 15 (Q1), June 15 (Q2), September 15 (Q3), and January 15 of the following year (Q4). These dates apply to income earned in roughly equal periods — not evenly spaced quarters. Missing a payment date accrues penalty for that period.',
    example: '2026 payment dates: April 15, June 15, September 15, 2026; January 15, 2027. Self-employed or anyone with significant non-withheld income (dividends, rental, freelance) should track these dates carefully.',
    sourceName: 'IRS: Estimated Taxes',
    source: 'https://www.irs.gov/payments/estimated-taxes',
  },
  {
    id: 'et-who-pays',
    category: 'Estimated Taxes',
    title: 'Who Must Pay Estimated Taxes',
    definition: 'You must pay estimated taxes if you expect to owe at least $1,000 in federal taxes after withholding and credits, AND your withholding will cover less than 90% of this year\'s tax or 100% of last year\'s tax. Common scenarios: self-employment income, freelance, investment income, rental income, large capital gains, RSU vesting.',
    example: 'W-2 employee gets $50,000 in consulting side income with no withholding. Estimated additional tax: ~$14,000. Must pay quarterly estimates to avoid underpayment penalty. Can also increase W-4 withholding at day job to cover.',
    sourceName: 'IRS: Estimated Taxes',
    source: 'https://www.irs.gov/payments/estimated-taxes',
  },

  // ── Capital Gains ────────────────────────────────────────────────────────
  {
    id: 'cg-stlt',
    category: 'Capital Gains',
    title: 'Short-Term vs Long-Term Capital Gains',
    definition: 'Capital gains on assets held 1 year or less are short-term, taxed as ordinary income (up to 37%). Assets held more than 1 year qualify for long-term capital gains rates: 0%, 15%, or 20% based on income. The 1-year threshold is exactly 1 day more than 1 year.',
    example: 'Buy stock Jan 1, 2025. Sell Jan 1, 2026 — short-term (exactly 1 year). Sell Jan 2, 2026 — long-term. Difference in tax rate could be 22% vs 15% = significant on large gains.',
    sourceName: 'IRS Topic 409: Capital Gains',
    source: 'https://www.irs.gov/taxtopics/tc409',
  },
  {
    id: 'cg-wash-sale',
    category: 'Capital Gains',
    title: 'Wash Sale Rule',
    definition: 'The wash sale rule disallows a capital loss if you buy the same or substantially identical security within 30 days before or after the sale. The disallowed loss is added to the cost basis of the replacement security (deferred, not permanently lost). Applies across all your accounts including IRAs.',
    example: 'Sell VTI at a $5,000 loss on December 1. Buy VTI again on December 20. Wash sale: $5,000 loss disallowed, added to new basis. To harvest the loss, buy SCHB (similar but different ETF) instead.',
    sourceName: 'IRS Pub 550: Wash Sales',
    source: 'https://www.irs.gov/publications/p550',
  },
  {
    id: 'cg-0pct',
    category: 'Capital Gains',
    title: '0% LTCG Bracket',
    definition: 'Long-term capital gains are taxed at 0% if your taxable income is below approximately $47,025 (single) or $94,050 (MFJ) in 2026. This bracket creates a powerful tax planning window: you can realize gains with zero federal tax and reset your cost basis, reducing future taxable gains.',
    example: 'Single filer, $35,000 taxable income. LTCG threshold: $47,025. You can realize up to $12,025 in LTCG at 0%. Sell and immediately rebuy appreciated positions to step up basis permanently.',
    sourceName: 'IRS: Tax Rates on Capital Gains',
    source: 'https://www.irs.gov/taxtopics/tc409',
  },
  {
    id: 'cg-niit',
    category: 'Capital Gains',
    title: 'Net Investment Income Tax (NIIT)',
    definition: 'A 3.8% surtax on net investment income (dividends, interest, capital gains, rental income, passive activity income) for high earners. Applies to the lesser of NII or the amount by which MAGI exceeds $200,000 (single) / $250,000 (MFJ). Stacks on top of regular capital gains rates.',
    example: 'Single filer: $220,000 MAGI, $15,000 LTCG. NIIT base = min($15,000, $220,000-$200,000) = $15,000 (excess over threshold). NIIT = 3.8% × $15,000 = $570. Long-term capital gains effective rate: 15% + 3.8% = 18.8%.',
    sourceName: 'IRS: Net Investment Income Tax',
    source: 'https://www.irs.gov/taxtopics/tc559',
  },
  {
    id: 'cg-1231',
    category: 'Capital Gains',
    title: 'Section 1231 Gains',
    definition: 'Section 1231 gains arise from the sale of depreciable business property (real estate, equipment) held for more than 1 year. Net §1231 gains are taxed at long-term capital gains rates. Net §1231 losses are ordinary losses (more favorable than capital losses — not subject to the $3,000 limit). Depreciation recapture may convert some gains to ordinary income.',
    example: 'Sell a rental property held 10 years for a gain. Depreciation recapture is taxed at max 25% (unrecaptured §1250). Remaining gain is §1231 gain, taxed at LTCG rates (15-20%). Both portions taxed more favorably than ordinary income.',
    sourceName: 'IRS: Section 1231 Gains',
    source: 'https://www.irs.gov/taxtopics/tc409',
  },
]

// ─── Category colors ──────────────────────────────────────────────────────────

const CATEGORY_COLORS = {
  'Tax-Advantaged Accounts': { bg: 'rgba(250,204,21,0.12)',  fg: '#facc15' },
  'Tax Strategies':          { bg: 'rgba(74,222,128,0.12)',  fg: '#4ade80' },
  'Special Income':          { bg: 'rgba(96,165,250,0.12)',  fg: '#60a5fa' },
  'Deductions':              { bg: 'rgba(249,115,22,0.12)',  fg: '#f97316' },
  'Credits':                 { bg: 'rgba(251,113,133,0.12)', fg: '#fb7185' },
  'Estate / Gift':           { bg: 'rgba(192,132,252,0.12)', fg: '#c084fc' },
  'Estimated Taxes':         { bg: 'rgba(232,121,249,0.12)', fg: '#e879f9' },
  'Capital Gains':           { bg: 'rgba(34,211,238,0.12)',  fg: '#22d3ee' },
}

const ALL_CATEGORIES = Object.keys(CATEGORY_COLORS)

// ─── Concept Card ─────────────────────────────────────────────────────────────

function ConceptCard({ concept }) {
  const [expanded, setExpanded] = useState(false)
  const colors = CATEGORY_COLORS[concept.category] || { bg: 'rgba(255,255,255,0.08)', fg: '#94a3b8' }

  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-3 transition-all"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">{concept.title}</h3>
            <span
              className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0"
              style={{ background: colors.bg, color: colors.fg }}
            >
              {concept.category}
            </span>
          </div>
        </div>
        <button
          onClick={() => setExpanded(v => !v)}
          className="text-xs flex-shrink-0 transition-colors"
          style={{ color: '#facc15' }}
        >
          {expanded ? 'Less ▲' : 'More ▼'}
        </button>
      </div>

      <p className="text-sm text-[color:var(--color-text-secondary)] leading-relaxed">{concept.definition}</p>

      {expanded && (
        <div className="flex flex-col gap-3 pt-1 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
          <div>
            <p className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-wider mb-1">Worked Example</p>
            <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed bg-white/[0.03] rounded-lg p-3">
              {concept.example}
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <a
              href="https://www.aicpa-cima.com/forms/findacpa"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs px-3 py-1 rounded-full transition-all"
              style={{ background: 'rgba(250,204,21,0.1)', color: '#facc15', border: '1px solid rgba(250,204,21,0.25)' }}
            >
              Find a CPA for this situation &rarr;
            </a>
            <a
              href={concept.source}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs transition-colors text-[color:var(--color-text-tertiary)] hover:text-amber-400 underline"
            >
              {concept.sourceName} &#8599;
            </a>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function TaxConcepts() {
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return CONCEPTS.filter(c => {
      const matchSearch = !q ||
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.definition.toLowerCase().includes(q)
      const matchCat = !activeCategory || c.category === activeCategory
      return matchSearch && matchCat
    })
  }, [search, activeCategory])

  return (
    <MoneyLayout activeTab="tax">
      <TaxSubNav active="/money/tax/concepts" />
      <TaxAdviceBanner />

      {/* Search + filter */}
      <div className="flex flex-col gap-3 mb-5">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search tax concepts by name or category..."
          className="w-full rounded-xl px-4 py-2.5 text-sm text-[color:var(--color-text-primary)]"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        />
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setActiveCategory(null)}
            className="px-3 py-1 text-xs rounded-full transition-all"
            style={
              !activeCategory
                ? { background: 'rgba(250,204,21,0.18)', color: '#facc15', border: '1px solid rgba(250,204,21,0.35)' }
                : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
            }
          >
            All ({CONCEPTS.length})
          </button>
          {ALL_CATEGORIES.map(cat => {
            const count = CONCEPTS.filter(c => c.category === cat).length
            const colors = CATEGORY_COLORS[cat]
            return (
              <button
                key={cat}
                onClick={() => setActiveCategory(activeCategory === cat ? null : cat)}
                className="px-3 py-1 text-xs rounded-full transition-all"
                style={
                  activeCategory === cat
                    ? { background: colors.bg, color: colors.fg, border: `1px solid ${colors.fg}66` }
                    : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
                }
              >
                {cat} ({count})
              </button>
            )
          })}
        </div>
      </div>

      <p className="text-xs text-[color:var(--color-text-tertiary)] mb-4">
        {filtered.length} concept{filtered.length !== 1 ? 's' : ''}
        {search && ` matching "${search}"`}
        {activeCategory && ` in ${activeCategory}`}
      </p>

      {filtered.length === 0 ? (
        <div className="text-center py-12 text-sm text-[color:var(--color-text-tertiary)]">
          No concepts match your search.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map(c => <ConceptCard key={c.id} concept={c} />)}
        </div>
      )}
    </MoneyLayout>
  )
}
