// src/lib/money/k401Content.js
//
// Educational 401(k) content for the Money Flow v2 401k tabs — the year-end
// checklist and the strategy library. Static 2026 figures (mirrors the legacy
// /money/invest/401k pages). Pure data, no UI.

export const LIMITS_2026 = {
  deferral: 23500,
  catchUp: 7500, // ages 50–59 and 64+
  superCatchUp: 11250, // ages 60–63 (SECURE 2.0)
  total: 70000, // §415(c) total annual additions
}

// 2026 year-end checklist (spec §5.7.1).
export const YEAR_END_CHECKLIST = [
  {
    id: 'max_deferral',
    text: 'Verify employee deferral will reach the IRS limit by Dec 31',
    detail: 'Check YTD contributions in your plan portal. Use the retirement calculator to project your year-end total and adjust your % if needed.',
  },
  {
    id: 'catch_up',
    text: 'If age 50–63: confirm catch-up (or super catch-up) contributions are active',
    detail: 'Ages 50–59 and 64+: $7,500 catch-up available. Ages 60–63: $11,250 super catch-up under SECURE 2.0. Check your plan enrollment to confirm the extra amount is being withheld.',
  },
  {
    id: 'match_capture',
    text: 'Confirm you will capture the full employer match through Dec 31',
    detail: 'Some plans require active employment on Dec 31 to receive the full-year match. Verify your plan rules if you are considering a year-end job change.',
  },
  {
    id: 'true_up',
    text: 'If front-loading: confirm whether the plan has a true-up for missed per-paycheck match',
    detail: 'Front-loading without a true-up can cost match dollars (paychecks with $0 contribution get no match). Verify in your Summary Plan Description or with HR.',
  },
  {
    id: 'rebalance',
    text: 'Rebalance fund allocations inside the 401(k) to your target allocation',
    detail: 'Market drift can shift your allocation meaningfully in a year. Log in to your plan portal and rebalance to your intended stock/bond/international split before year-end.',
  },
  {
    id: 'roth_conversion',
    text: 'If considering an in-plan Roth conversion: complete it before Dec 31',
    detail: 'In-plan Roth conversions must occur before Dec 31 to count in the current tax year. The converted amount is ordinary income for the year — model the tax impact first.',
  },
  {
    id: 'beneficiary',
    text: 'Confirm beneficiary designations are current and match your estate plan',
    detail: 'Beneficiary designations on retirement accounts override wills. Verify primary and contingent beneficiaries. Marriage, divorce, birth, and death are common triggers for updates.',
  },
]

export const NEXT_YEAR_NOTE =
  'Estimated ~$24,000 employee · ~$7,500 catch-up (COLA estimate pending the IRS announcement). The IRS announces COLA adjustments each October — update your contribution % as soon as the new limit is confirmed to maximize from January 1.'

// Strategy library (11). `example` text is static and illustrative.
export const K401_STRATEGIES = [
  {
    id: 'match-first',
    num: 1,
    title: 'Capture the full employer match first',
    tag: 'Universal',
    tagColor: '#4ade80',
    def: 'An employer match is an immediate 50–100% return on your contribution before any investment growth. No other vehicle offers a guaranteed return of this magnitude — it should be the first dollar in your savings priority stack.',
    example: '$100,000 salary, 50% match on the first 6% → contribute at least 6% ($6,000/yr) to capture the full $3,000/yr match. Leaving it uncaptured is $3,000 of free pay gone every year.',
    applies: ['Any plan with an employer match', 'All income levels', 'Before maxing an IRA or paying extra on low-rate debt'],
    doesNot: ['Plans with no employer match', 'Once you already contribute at or above the match threshold'],
    taxForms: 'W-2 box 12 code D (employee deferrals). The employer match is not separately itemized on your W-2.',
    sources: [{ label: 'IRS: 401(k) limits', url: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-401k-and-profit-sharing-plan-contribution-limits' }],
  },
  {
    id: 'front-load-trueup',
    num: 2,
    title: 'Front-load vs spread (with true-up)',
    tag: 'Timing',
    tagColor: '#2dd4bf',
    def: 'If your plan has a year-end true-up, you can front-load (reach the IRS limit early) without missing match dollars — the plan reconciles the full-year match you earned and credits any shortfall caused by front-loading.',
    example: 'You hit the $23,500 limit in the first 10 months and contribute $0 the last 2. Without a true-up you’d miss ~2 months of match (~$500 on a $3,000/yr match); with a true-up the plan deposits the missed amount at year-end.',
    applies: ['Plan explicitly offers a true-up', 'High earners who want to front-load in Q1', 'Anyone expecting a mid-year job change who wants to lock in contributions'],
    doesNot: ['Plans without a true-up (common — verify in the SPD)', 'Plans that match per paycheck with no year-end reconciliation'],
    taxForms: 'W-2 box 12 code D for your contributions. The true-up match is credited in the year received.',
    sources: [{ label: 'DOL: SPD rules', url: 'https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/understanding-your-retirement-plan-summary-plan-description' }],
  },
  {
    id: 'front-load-risk',
    num: 3,
    title: 'Front-load risk (no true-up)',
    tag: 'Risk',
    tagColor: '#f87171',
    def: 'Most plans match per paycheck. If you max out in March, contributions are $0 for April–December and a plan without a true-up will not match those zero-contribution paychecks — you permanently lose that match.',
    example: '$100,000 salary, 50% on the first 6%. Max the $23,500 in 7 months and you contribute $0 the last 5 — match lost ~$1,250 (5 × ~$250/mo). Spreading evenly (~23.5% of pay) avoids it entirely.',
    applies: ['You intend to front-load AND your plan has no true-up', 'Any plan that states match is calculated per paycheck'],
    doesNot: ['Plans with a true-up provision', 'Flat-% match plans (match is a % of total salary)', 'Discretionary plans'],
    taxForms: 'No separate form — W-2 box 12 code D ends up lower than the §402(g) limit because the employer stopped matching.',
    sources: [{ label: 'IRS: 401(k) plan overview', url: 'https://www.irs.gov/retirement-plans/plan-sponsor/401k-plan-overview' }],
  },
  {
    id: 'roth-vs-trad',
    num: 4,
    title: 'Roth vs Traditional decision tree',
    tag: 'Tax Strategy',
    tagColor: '#60a5fa',
    def: 'Roth vs Traditional is a bet on your future tax rate vs your current rate. Neither is universally better — the break-even is the retirement marginal rate at which both produce the same spendable income.',
    example: 'Current bracket 22%. If your retirement bracket is below 22%, Traditional wins; above 22%, Roth wins; at exactly 22% they’re mathematically equivalent (ignoring state-tax differences).',
    applies: ['Early career in the 12% or 22% bracket — Roth often favored', 'Peak earning years (32%+) — Traditional often favored', 'Uncertain future income — consider splitting both', 'Large Traditional balance with RMD/bracket-creep risk'],
    doesNot: ['Your plan only offers one type', 'You need every dollar of take-home pay right now'],
    taxForms: 'Traditional: W-2 box 12 code D (reduces Box 1 wages). Roth 401(k): box 12 code AA (does NOT reduce Box 1).',
    sources: [{ label: 'IRS: Roth comparison chart', url: 'https://www.irs.gov/retirement-plans/roth-comparison-chart' }],
  },
  {
    id: 'mega-backdoor',
    num: 5,
    title: 'Mega Backdoor Roth',
    tag: 'Plan Gated',
    tagColor: '#f87171',
    def: 'Uses the §415(c) total-additions limit ($70,000 in 2026), far above the $23,500 employee deferral. After maxing pre-tax/Roth you make additional after-tax contributions up to §415(c), then convert them to Roth in-plan (or via in-service distribution to a Roth IRA). Your plan must allow after-tax contributions AND in-plan conversions / in-service distributions — verify in the SPD.',
    example: '2026 §415(c): $70,000. Pre-tax: $23,500. Employer match (est.): $3,000. Remaining after-tax capacity ~$43,500 — convert that to Roth for Roth treatment well above the standard limit.',
    applies: ['High income, already maxing pre-tax 401k and IRA', 'Plan allows after-tax contributions AND in-service / in-plan Roth conversions', 'Want Roth space beyond the standard limit'],
    doesNot: ['Plans without an after-tax contribution option', 'Plans without in-service distribution or in-plan Roth conversion'],
    taxForms: 'W-2 box 12 codes D (pre-tax), AA (Roth), BB (in-plan conversion). 1099-R for in-service distributions; Form 8606 if routed to a Roth IRA.',
    sources: [
      { label: 'IRS: §415(c) limits', url: 'https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-415-limits-on-plan-contributions' },
      { label: 'IRS: in-plan Roth rollovers', url: 'https://www.irs.gov/retirement-plans/in-plan-roth-rollovers' },
    ],
  },
  {
    id: 'conversion-ladder',
    num: 6,
    title: 'Roth conversion ladder',
    tag: 'Advanced',
    tagColor: '#2dd4bf',
    def: 'A multi-year early-retirement strategy: convert Traditional 401(k)/IRA to Roth each year in amounts that keep you in a low bracket. After the 5-year holding period, each converted amount is accessible penalty-free — bridging the gap before 59½.',
    example: 'Retire at 50 with $1M Traditional; roll to a Traditional IRA. Convert ~$45,000/yr (staying in the 12% bracket). After 5 years the first conversion is accessible penalty-free; each later year another rung matures.',
    applies: ['Early retirees with low income in the gap years', 'Traditional balances large enough to risk future RMD creep', 'Low-bracket years before Social Security / pension income starts'],
    doesNot: ['Age 59½+ (direct withdrawals available)', 'High income in all retirement years', 'Short horizon (each conversion needs 5 years before access)'],
    taxForms: 'Form 8606 tracks Roth basis/conversions. 1099-R reports the conversion as income. The 5-year rule applies per conversion.',
    sources: [{ label: 'IRS Form 8606', url: 'https://www.irs.gov/forms-pubs/about-form-8606' }],
  },
  {
    id: 'backdoor-roth',
    num: 7,
    title: 'After-tax to Backdoor Roth (for high-MAGI)',
    tag: 'Advanced',
    tagColor: '#2dd4bf',
    def: 'Roth IRA direct contributions phase out at high MAGI. The backdoor Roth lets high earners still fund a Roth: make a non-deductible Traditional IRA contribution, then immediately convert to Roth. Rolling old 401(k) balances into your current plan (not an IRA) avoids the pro-rata rule.',
    example: '2026 Roth IRA phaseout (single): $150K–$165K MAGI. You earn $200K, so no direct Roth — contribute $7,000 non-deductible to a Traditional IRA, then convert. ~$0 tax if you hold no other pre-tax IRA dollars.',
    applies: ['MAGI above the Roth IRA phaseout', 'No pre-tax Traditional IRA balance (or all rolled into a 401k)', 'Want Roth IRA benefits without the income cap'],
    doesNot: ['Large pre-tax IRA balances you cannot roll into a 401k (pro-rata makes conversion taxable)', 'MAGI below the phaseout — direct Roth IRA is simpler'],
    taxForms: 'Form 8606 (non-deductible IRA basis) and 1099-R (conversion). Track basis each year you make a non-deductible contribution.',
    sources: [{ label: 'IRS: IRA deduction limits', url: 'https://www.irs.gov/retirement-plans/ira-deduction-limits' }],
  },
  {
    id: 'rule-of-55',
    num: 8,
    title: 'Rule of 55',
    tag: 'Early Access',
    tagColor: '#60a5fa',
    def: 'IRC §72(t)(2)(A)(v) allows penalty-free 401(k) withdrawals if you separate from service in or after the year you turn 55. No 10% penalty (income tax still applies). Applies only to the 401(k) at the employer you left.',
    example: 'Leave your employer at 56 with $400,000 in that employer’s 401(k) — withdraw any amount penalty-free (ordinary income still applies). Rolling to an IRA first would forfeit the Rule of 55; wait until 59½ if you roll.',
    applies: ['Separated from service at 55 or older', 'Funds in the 401(k) of the employer you left', 'Need income before 59½ without 72(t) SEPP complexity'],
    doesNot: ['Prior employer 401(k)s', 'IRAs (59½ rule applies instead)', 'Separated before the year you turn 55'],
    taxForms: '1099-R with distribution code 2 (early, exception applies). Income reported on Form 1040 line 5b.',
    sources: [{ label: 'IRS Topic 558: early distributions', url: 'https://www.irs.gov/taxtopics/tc558' }],
  },
  {
    id: 'nua',
    num: 9,
    title: 'Net Unrealized Appreciation (NUA)',
    tag: 'Company Stock',
    tagColor: '#2dd4bf',
    def: 'If your 401(k) holds appreciated employer stock, NUA lets you take a lump-sum distribution of that stock, pay ordinary income tax only on the cost basis, then long-term capital-gains rates on the appreciation when you sell — often far below ordinary rates.',
    example: 'Plan bought shares at $10; now $60 (1,000 shares = $60,000; basis $10,000; NUA $50,000). Pay ordinary tax on the $10,000 basis at distribution; long-term cap-gains on the $50,000 when you sell — vs ordinary rates if it stayed in the 401(k).',
    applies: ['Highly appreciated employer stock in the 401(k)', 'Taking a qualifying lump-sum distribution', 'Lower marginal rate in the distribution year than the LTCG rate'],
    doesNot: ['Stock with little appreciation', 'No employer stock in the plan', 'Lump-sum distribution not feasible'],
    taxForms: '1099-R box 6 shows the NUA. Ordinary income on box 2a (basis); long-term capital gain on the NUA when shares are sold (Schedule D).',
    sources: [{ label: 'IRS Topic 412: lump-sum distributions', url: 'https://www.irs.gov/taxtopics/tc412' }],
  },
  {
    id: 'pro-rata',
    num: 10,
    title: 'Pro-rata rule',
    tag: 'Conversion Math',
    tagColor: '#60a5fa',
    def: 'IRC §408(d)(2) prevents converting only after-tax IRA dollars to Roth. With a mix of pre-tax and after-tax IRA balances, every conversion is a proportional blend — so part of an intended "basis-only" conversion is taxable.',
    example: '$90,000 pre-tax rollover + $10,000 non-deductible = $100,000 IRA (10% basis). Convert $10,000 → 90% ($9,000) is taxable. Fix: roll the $90,000 pre-tax into your current 401(k) first, leaving only the $10,000 basis → ~0% taxable conversion.',
    applies: ['Executing a backdoor Roth with existing pre-tax IRA dollars', 'Deciding whether to roll an old 401(k) to an IRA vs the current 401(k)', 'Any Roth conversion with mixed IRA basis'],
    doesNot: ['You have no Traditional/rollover IRA balances', '401(k) in-plan conversions (pro-rata applies to IRAs, not in-plan 401k conversions)'],
    taxForms: 'Form 8606 is mandatory each year with a non-deductible contribution or conversion — failing to file can cause double taxation.',
    sources: [{ label: 'IRS Pub 590-B', url: 'https://www.irs.gov/publications/p590b' }],
  },
  {
    id: 'rmd',
    num: 11,
    title: 'RMD planning (age 73+ / 75+)',
    tag: 'Distribution',
    tagColor: '#60a5fa',
    def: 'Under SECURE 2.0, RMDs start at 73 (born 1951–1959) or 75 (born 1960+). They’re the prior-year Dec 31 balance divided by an IRS life-expectancy factor. Roth 401(k)s are now exempt (2024+); Roth IRAs never had RMDs. Traditional 401(k)/IRA balances are subject to them.',
    example: 'Age 74, Traditional 401(k) $1,000,000 (prior Dec 31). Uniform Lifetime factor 25.5 → RMD $39,216, added to ordinary income. Roth conversions in your 60s shrink the Traditional balance and lower future RMDs.',
    applies: ['Age 70+ planning for mandatory distributions', 'Large Traditional balances that will generate high RMD income', 'A spouse with much lower income in pre-RMD years (conversion opportunity)'],
    doesNot: ['Roth 401(k) (no RMD for the owner after SECURE 2.0)', 'Roth IRA (never subject to RMDs)', 'Still working past RMD age with funds at the current employer'],
    taxForms: 'Form 5329 if an RMD is missed (25% excise tax). RMDs are reported on 1099-R and taxed as ordinary income on Form 1040.',
    sources: [{ label: 'IRS: SECURE 2.0 summary', url: 'https://www.irs.gov/retirement-plans/secure-2-0-act-of-2022-changes-to-the-retirement-plan-environment' }],
  },
]
