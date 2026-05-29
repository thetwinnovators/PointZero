import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

const INVEST_SUB_NAV = [
  { label: 'Overview',     path: '/money/invest' },
  { label: 'Accounts',     path: '/money/invest/accounts' },
  { label: 'Allocation',   path: '/money/invest/allocation' },
  { label: 'Concepts',     path: '/money/invest/concepts' },
  { label: 'Calculators',  path: '/money/invest/calculators' },
  { label: 'Earnings',     path: '/money/invest/earnings' },
  { label: '401(k)',        path: '/money/invest/401k' },
]

function InvestSubNav({ active }) {
  const navigate = useNavigate()
  return (
    <div className="flex gap-1 mb-6 overflow-x-auto pb-0.5">
      {INVEST_SUB_NAV.map(item => (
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

// ─── Concept data ─────────────────────────────────────────────────────────────

const CONCEPTS = [
  // ── Account Types ──────────────────────────────────────────────────────
  {
    id: 'roth-ira',
    category: 'Account Types',
    title: 'Roth IRA',
    definition: 'A Roth IRA is an individual retirement account funded with after-tax dollars. Qualified withdrawals in retirement — including all earnings — are completely tax-free. Contributions (not earnings) can be withdrawn at any time without penalty.',
    example: 'You contribute $7,000 in 2026. Over 30 years at 7%/yr, it grows to ~$53,000. You pay zero tax on the $46,000 gain.',
    whenApplies: 'Best when you expect your tax rate in retirement to be higher than today, or when you want maximum flexibility.',
    whenNot: 'Income limits apply (phases out ~$150K–$165K single / $236K–$246K MFJ in 2026). Traditional IRA may be better if you need the current-year deduction.',
    source: 'https://www.irs.gov/retirement-plans/roth-iras',
    sourceName: 'IRS: Roth IRAs',
    relevantNote: 'A Roth IRA is a common first investment account for early savers.',
  },
  {
    id: 'traditional-ira',
    category: 'Account Types',
    title: 'Traditional IRA',
    definition: 'A Traditional IRA lets you contribute pre-tax dollars (if deductible), reducing your taxable income today. Funds grow tax-deferred; withdrawals in retirement are taxed as ordinary income. Required minimum distributions start at age 73.',
    example: 'You\'re in the 22% bracket and contribute $7,000 deductible. Tax savings today: ~$1,540. Growth is tax-deferred until you withdraw.',
    whenApplies: 'Best when you expect a lower tax bracket in retirement, or when you need the current-year tax deduction.',
    whenNot: 'RMDs at 73 force withdrawals even if you don\'t need the money. Non-deductible contributions create a tracking burden (Form 8606).',
    source: 'https://www.irs.gov/retirement-plans/traditional-iras',
    sourceName: 'IRS: Traditional IRAs',
    relevantNote: 'A deductible Traditional IRA reduces your taxable income today.',
  },
  {
    id: '401k',
    category: 'Account Types',
    title: '401(k)',
    definition: 'A 401(k) is an employer-sponsored defined-contribution retirement plan. Contributions are pre-tax (Traditional) or after-tax (Roth 401k), up to the annual IRS employee deferral limit. Many employers match contributions — free money with an instant 50–100% return.',
    example: '2026 limit: $23,500 employee deferral ($35,000 if 60–63 via SECURE 2.0 super catch-up). Employer matches $3,000 on $6,000 contributed = $9,000 invested immediately.',
    whenApplies: 'Always contribute at least enough to capture the full employer match first — it\'s an instant guaranteed return.',
    whenNot: 'Investment menu is limited by the plan. High-fee plans may warrant stopping at the match and using an IRA instead.',
    source: 'https://www.irs.gov/retirement-plans/401k-plans',
    sourceName: 'IRS: 401(k) Plans',
    relevantNote: 'Capture your full employer match before investing elsewhere.',
  },
  {
    id: '403b',
    category: 'Account Types',
    title: '403(b)',
    definition: 'A 403(b) is similar to a 401(k) but offered by public schools, non-profits, and certain hospitals. Same contribution limits apply. Often has Roth and Traditional options. Some plans offer a special additional catch-up for employees with 15+ years of service.',
    example: 'A public school teacher contributes $23,500 in 2026, gets a $5,000 school match, and may use the 15-year special catch-up for an extra $3,000.',
    whenApplies: 'If your employer is a public school, non-profit, or hospital and offers a 403(b), treat it the same as a 401(k).',
    whenNot: 'Same caveats as 401(k): watch expense ratios. Annuity products in some 403(b) plans have high fees.',
    source: 'https://www.irs.gov/retirement-plans/403b-tax-sheltered-annuity-plans',
    sourceName: 'IRS: 403(b) Plans',
    relevantNote: 'Common for educators, healthcare workers, and non-profit employees.',
  },
  {
    id: 'hsa',
    category: 'Account Types',
    title: 'HSA (Health Savings Account)',
    definition: 'An HSA is a triple-tax-advantaged account: contributions are pre-tax, growth is tax-deferred, and withdrawals for qualified medical expenses are tax-free. After age 65 you can withdraw for any purpose (taxed as ordinary income, like a Traditional IRA).',
    example: '2026 family limit: $8,750. If invested in index funds and left untouched, a maxed HSA for 20 years at 7%/yr grows to ~$376K — all available tax-free for medical costs.',
    whenApplies: 'Only available with a High Deductible Health Plan (HDHP). Best used as a "stealth IRA" by paying medical costs out-of-pocket and investing the HSA.',
    whenNot: 'Not compatible with non-HDHP health plans. Ineligible after enrolling in Medicare.',
    source: 'https://www.irs.gov/publications/p969',
    sourceName: 'IRS Publication 969: HSAs',
    relevantNote: 'Often called the "triple tax advantage" account — the best tax treatment of any account type.',
  },
  {
    id: 'sep-ira',
    category: 'Account Types',
    title: 'SEP-IRA',
    definition: 'A Simplified Employee Pension IRA is for self-employed individuals and small business owners. Contribution limit is 25% of net self-employment income, up to the §415(c) limit ($70,000 in 2026). No catch-up contributions; no Roth option.',
    example: 'Self-employed consultant earning $200K net: can contribute up to $50,000 (25% × $200K). This reduces taxable self-employment income significantly.',
    whenApplies: 'Easiest high-limit retirement account for sole proprietors and freelancers. No employee contributions to administer.',
    whenNot: 'If you have employees, you must contribute the same percentage for them. Solo 401(k) often preferred for self-employed with no employees.',
    source: 'https://www.irs.gov/retirement-plans/sep-plans-faqs',
    sourceName: 'IRS: SEP Plans FAQs',
    relevantNote: 'Best for high-earning self-employed individuals who want simplicity.',
  },
  {
    id: 'solo-401k',
    category: 'Account Types',
    title: 'Solo 401(k)',
    definition: 'A Solo 401(k) is a 401(k) for self-employed individuals with no full-time employees other than a spouse. Allows both employee deferrals ($23,500 in 2026) AND employer contributions (up to 25% of W-2 or net SE income), reaching the §415(c) limit.',
    example: 'Freelancer earning $100K: $23,500 employee deferral + ~$18,587 employer contribution = $42,087 total, vs SEP-IRA limit of $25,000.',
    whenApplies: 'Self-employed with no employees. Reaches higher limits than SEP-IRA at moderate income levels. Can include Roth option.',
    whenNot: 'Requires IRS Form 5500-EZ filing once assets exceed $250K. More administrative work than SEP-IRA.',
    source: 'https://www.irs.gov/retirement-plans/one-participant-401k-plans',
    sourceName: 'IRS: One-Participant 401(k) Plans',
    relevantNote: 'Preferred over SEP-IRA for most self-employed individuals at typical income levels.',
  },
  {
    id: 'backdoor-roth',
    category: 'Account Types',
    title: 'Backdoor Roth IRA',
    definition: 'A strategy for high-income earners who exceed Roth IRA income limits. You contribute to a non-deductible Traditional IRA, then convert it to a Roth IRA. The conversion is taxable only on any gains between contribution and conversion.',
    example: 'Earn $300K (exceeds Roth limit). Contribute $7,000 non-deductible to Traditional IRA, convert to Roth same week. If no gains, zero tax due on conversion. File Form 8606.',
    whenApplies: 'Income exceeds Roth IRA phase-out. No existing pre-tax IRA balance (otherwise "pro-rata rule" creates unexpected taxes).',
    whenNot: 'If you have a large pre-tax Traditional IRA balance, the pro-rata rule means most of the conversion is taxable. Consider rolling pre-tax IRA into a 401(k) first.',
    source: 'https://www.investopedia.com/terms/b/backdoor-roth-ira.asp',
    sourceName: 'Investopedia: Backdoor Roth IRA',
    relevantNote: 'Commonly used by high earners who still want Roth benefits.',
  },
  {
    id: 'mega-backdoor-roth',
    category: 'Account Types',
    title: 'Mega Backdoor Roth',
    definition: 'An advanced strategy using after-tax 401(k) contributions above the employee deferral limit. If your plan allows in-service withdrawals or Roth in-plan conversions, you can convert those after-tax contributions to Roth — effectively funding up to the §415(c) limit ($70,000 in 2026) in Roth-equivalent money.',
    example: 'You max $23,500 pre-tax 401(k). Your plan allows $46,500 additional after-tax contributions. You convert them to Roth in-plan. Total Roth-equivalent: $70,000.',
    whenApplies: 'Your 401(k) plan must explicitly allow after-tax contributions AND in-service distributions or in-plan Roth conversions. Check your plan document (SPD).',
    whenNot: 'Most 401(k) plans don\'t allow this. Plan must support the specific mechanics. High administrative awareness required.',
    source: 'https://www.bogleheads.org/wiki/Mega-backdoor_Roth',
    sourceName: 'Bogleheads Wiki: Mega Backdoor Roth',
    relevantNote: 'Powerful but plan-dependent. Check your Summary Plan Description first.',
  },

  // ── Tax Strategies ─────────────────────────────────────────────────────
  {
    id: 'tax-loss-harvesting',
    category: 'Tax Strategies',
    title: 'Tax-Loss Harvesting',
    definition: 'Selling securities at a loss to offset capital gains (and up to $3,000/yr of ordinary income). The loss is "harvested" while maintaining similar market exposure by buying a replacement security. Losses carry forward indefinitely.',
    example: 'You hold VTI with a $10,000 loss. You sell it, buy SCHB (similar but not "substantially identical"). You offset $10,000 of other gains — saving ~$2,000 in taxes at 20% LTCG rate.',
    whenApplies: 'Best in taxable brokerage accounts. Most valuable in high-gain years or when you have significant unrealized losses.',
    whenNot: 'Wash-sale rule: buying the same (or substantially identical) security within 30 days before or after the sale disallows the loss. Meaningless in tax-advantaged accounts.',
    source: 'https://www.irs.gov/publications/p550',
    sourceName: 'IRS Publication 550: Investment Income and Expenses',
    relevantNote: 'Best applied in taxable accounts during market downturns.',
  },
  {
    id: 'tax-gain-harvesting',
    category: 'Tax Strategies',
    title: 'Tax-Gain Harvesting',
    definition: 'Intentionally realizing long-term capital gains when your income is low enough to qualify for the 0% LTCG rate (income below ~$47K single / $94K MFJ in 2026). You reset your cost basis upward with no tax cost.',
    example: 'In a year with low income, you sell $20,000 of appreciated VTI. At 0% LTCG rate, you owe $0 in federal tax. You immediately rebuy, stepping up your cost basis — locking in future tax savings.',
    whenApplies: 'Low-income years (early retirement, sabbatical, career transition). 0% LTCG bracket is a limited window.',
    whenNot: 'If your marginal income pushes you above the 0% threshold, gains become taxable. State taxes may still apply.',
    source: 'https://www.irs.gov/taxtopics/tc409',
    sourceName: 'IRS Topic 409: Capital Gains and Losses',
    relevantNote: 'Particularly useful in early retirement years before Social Security / RMDs begin.',
  },
  {
    id: 'asset-location',
    category: 'Tax Strategies',
    title: 'Asset Location',
    definition: 'Placing assets in the account type where they are taxed most favorably. High-yield bonds and REITs (ordinary income) go in tax-deferred accounts; tax-efficient total-market index funds go in taxable accounts; individual stocks with growth potential go in Roth.',
    example: 'You hold 60% stocks / 40% bonds. Bonds in Traditional IRA, stocks in Roth IRA and taxable. Bonds would generate ordinary-income dividends if in taxable — defer them.',
    whenApplies: 'Most impactful when you have both taxable and tax-advantaged accounts and meaningful bond/REIT exposure.',
    whenNot: 'If all assets are in one account type, location strategy doesn\'t apply. Small portfolios gain little from the complexity.',
    source: 'https://www.bogleheads.org/wiki/Tax-efficient_fund_placement',
    sourceName: 'Bogleheads Wiki: Tax-Efficient Fund Placement',
    relevantNote: 'Meaningfully reduces your lifetime tax drag with no change in risk.',
  },
  {
    id: 'roth-conversion-ladder',
    category: 'Tax Strategies',
    title: 'Roth Conversion Ladder',
    definition: 'A strategy for early retirees: convert Traditional IRA / 401(k) funds to Roth each year, paying income tax at low marginal rates in low-income years. After a 5-year seasoning period, the converted principal can be withdrawn tax- and penalty-free.',
    example: 'You retire at 45 with $1M Traditional IRA. Convert $50K/yr to Roth for 5 years (taxed at ~12%). At 50, you access the first conversion tax- and penalty-free. Repeat each year.',
    whenApplies: 'Early retirees (before 59½) who need to bridge pre-59½ income from tax-advantaged accounts. Requires 5 years of living expenses in taxable/Roth principal to start.',
    whenNot: 'High income in early retirement years reduces the tax efficiency. Complex; requires careful tracking of conversion dates.',
    source: 'https://www.madfientist.com/how-to-access-retirement-funds-early/',
    sourceName: 'Mad Fientist: Roth Conversion Ladder',
    relevantNote: 'The key early-retirement strategy for accessing tax-advantaged funds before 59½.',
  },

  // ── Allocation Frameworks ──────────────────────────────────────────────
  {
    id: 'three-fund',
    category: 'Allocation Frameworks',
    title: 'Three-Fund Portfolio (Bogleheads)',
    definition: 'Own the entire market in three low-cost index funds: US total market, international total market, and US bonds. Simple, diversified, low-cost, and academically defensible. No stock-picking or market-timing required.',
    example: 'VTI (US total market) + VXUS (international) + BND (bonds). Example: 70% VTI / 20% VXUS / 10% BND. Annual rebalancing is the only active decision.',
    whenApplies: 'The default recommendation for any investor who doesn\'t want to spend time on investing. Outperforms most active managers over 20+ year periods.',
    whenNot: 'Won\'t outperform in periods when US large-cap growth dominates. Some investors want more factor exposure (value, small-cap, quality).',
    source: 'https://www.bogleheads.org/wiki/Three-fund_portfolio',
    sourceName: 'Bogleheads Wiki: Three-Fund Portfolio',
    relevantNote: 'The simplest and most evidence-backed long-term strategy for most investors.',
  },
  {
    id: 'target-date',
    category: 'Allocation Frameworks',
    title: 'Target-Date Funds',
    definition: 'All-in-one funds that automatically shift from stocks to bonds as the target retirement year approaches. "Set and forget" — no rebalancing required. Typically available in 5-year increments (e.g., Vanguard Target 2055).',
    example: 'VTTSX (Target Retirement 2060): currently ~90% stocks, 10% bonds. Will shift to ~50/50 by 2060. Expense ratio 0.08%.',
    whenApplies: '401(k) investors who don\'t want to make any investment decisions. Single-fund simplicity in tax-advantaged accounts.',
    whenNot: 'Slightly higher ER than building a three-fund yourself. Less flexible for tax-efficient asset location across account types.',
    source: 'https://investor.vanguard.com/investor-resources-education/article/target-date-funds',
    sourceName: 'Vanguard: Target-Date Funds',
    relevantNote: 'The default recommendation inside 401(k) plans for investors who want zero management.',
  },
  {
    id: 'age-based-allocation',
    category: 'Allocation Frameworks',
    title: 'Age-Based Allocation Rules',
    definition: 'Heuristic rules linking stock allocation to age. "110 minus age" (moderate) = stocks %. Three common variants exist based on risk tolerance. These are starting points, not prescriptions — your personal situation matters more.',
    example: 'Age 35: Conservative = 100−35 = 65% stocks. Moderate = 110−35 = 75% stocks. Aggressive = 120−35 = 85% stocks.',
    whenApplies: 'Quick starting point for setting an asset allocation. Useful for the concepts card and portfolio review.',
    whenNot: 'Ignores income stability, other assets (home equity, pension), risk tolerance, and goals. A financial plan is more accurate.',
    source: 'https://www.bogleheads.org/wiki/Asset_allocation',
    sourceName: 'Bogleheads Wiki: Asset Allocation',
    relevantNote: 'Use as a sanity check, not a mandate.',
  },
  {
    id: 'factor-tilted',
    category: 'Allocation Frameworks',
    title: 'Factor-Tilted Portfolio',
    definition: 'Overweighting portfolios toward factors with historically higher long-run returns: value (cheap stocks), small-cap, profitability/quality, momentum. Adds complexity and tracking error vs market cap. Theoretically higher expected return over 15+ year horizons.',
    example: 'Add AVUV (Avantis US Small-Cap Value) alongside VTI. Instead of 100% VTI, hold 70% VTI + 30% AVUV for a value/size tilt.',
    whenApplies: 'Investors with long time horizons who can tolerate extended periods of underperformance vs the S&P 500. Evidence-based but requires conviction to stick with during growth-dominated markets.',
    whenNot: 'Factor premiums can go dormant for 10–15 years (value was dead from 2007–2021). If you can\'t stay the course, stick with total market.',
    source: 'https://www.dimensional.com/us-en/insights/the-history-of-factor-investing',
    sourceName: 'Dimensional Fund Advisors: Factor Investing',
    relevantNote: 'Adds expected return potential at the cost of complexity and tracking error.',
  },
  {
    id: 'all-weather',
    category: 'Allocation Frameworks',
    title: 'All-Weather Portfolio',
    definition: 'Ray Dalio\'s portfolio designed to perform in all economic environments (growth, recession, inflation, deflation): 30% stocks, 40% long-term bonds, 15% intermediate bonds, 7.5% gold, 7.5% commodities. Aims for low volatility across economic regimes.',
    example: 'ETF implementation: VTI 30%, TLT 40%, IEF 15%, GLD 7.5%, DJP 7.5%. Lower returns than 100% stocks historically but much lower max drawdown.',
    whenApplies: 'Investors who prioritize capital preservation and smooth returns over maximum long-term growth. Near-retirement or low risk-tolerance investors.',
    whenNot: 'Expected to underperform 100% equities over very long horizons. Significant bond allocation hurts returns in rising-rate environments.',
    source: 'https://www.iwillteachyoutoberich.com/blog/all-weather-portfolio/',
    sourceName: 'I Will Teach You To Be Rich: All-Weather Portfolio',
    relevantNote: 'Best for investors who lose sleep over volatility rather than returns.',
  },

  // ── Order Types ────────────────────────────────────────────────────────
  {
    id: 'market-order',
    category: 'Order Types',
    title: 'Market Order',
    definition: 'An order to buy or sell a security immediately at the current market price. Execution is guaranteed; price is not. In volatile markets or thin securities, the fill price can differ significantly from the quoted price (slippage).',
    example: 'VTI is quoted at $250.10. You submit a market buy. You receive shares at $250.12 due to the bid-ask spread.',
    whenApplies: 'Highly liquid ETFs and stocks (e.g., SPY, VTI, AAPL) during normal market hours. When you want certainty of execution over price precision.',
    whenNot: 'Thinly traded stocks or ETFs. Pre/post-market hours. During extreme volatility (flash crashes). Use a limit order instead.',
    source: 'https://www.investopedia.com/terms/m/marketorder.asp',
    sourceName: 'Investopedia: Market Order',
    relevantNote: 'Fine for broad index ETF purchases during regular hours.',
  },
  {
    id: 'limit-order',
    category: 'Order Types',
    title: 'Limit Order',
    definition: 'An order to buy or sell only at a specified price or better. Buy limit orders execute at or below your limit price; sell limit orders at or above. Execution is not guaranteed if the price never reaches your limit.',
    example: 'VTI is at $250. You place a buy limit at $248. If VTI dips to $248 within the day, your order fills. If it never drops that far, it doesn\'t execute.',
    whenApplies: 'When price matters more than certainty of execution. Always use for thinly traded securities. Pre/post-market hours.',
    whenNot: 'When you want immediate execution at any price. Risk of missing a purchase if the price moves away from your limit.',
    source: 'https://www.investopedia.com/terms/l/limitorder.asp',
    sourceName: 'Investopedia: Limit Order',
    relevantNote: 'Default order type for buying individual stocks or less-liquid ETFs.',
  },
  {
    id: 'stop-loss',
    category: 'Order Types',
    title: 'Stop-Loss Order',
    definition: 'An order that becomes a market order once the stock hits a specified "stop" price. Used to limit losses. If the stock falls to your stop price, a market sell is triggered at the next available price — which may be below your stop in a fast market.',
    example: 'You hold XYZ at $100. You set a stop-loss at $90. XYZ drops to $90; a market sell triggers. You exit at ~$89.80 (slippage in a fast-moving market).',
    whenApplies: 'Individual stock positions where you want automatic downside protection. Active traders managing concentrated positions.',
    whenNot: 'Index fund buy-and-hold investors. Normal volatility can trigger stops prematurely. Gap-downs can skip your stop entirely.',
    source: 'https://www.investopedia.com/terms/s/stop-lossorder.asp',
    sourceName: 'Investopedia: Stop-Loss Order',
    relevantNote: 'Rarely useful for passive index investors; more relevant for active stock traders.',
  },
  {
    id: 'stop-limit',
    category: 'Order Types',
    title: 'Stop-Limit Order',
    definition: 'A combination: when the stop price is reached, a limit order (not market) is placed. Avoids the slippage of a stop-market order but risks non-execution if the stock gaps past your limit price.',
    example: 'Stop at $90, limit at $88. When XYZ hits $90, a limit sell at $88 is placed. If XYZ gaps to $85, the limit doesn\'t fill — you remain holding below your intended exit.',
    whenApplies: 'When you want to avoid excessive slippage but still want automated exit. More precise than a stop-loss but with non-execution risk.',
    whenNot: 'In fast-moving or gapping markets, you can end up holding a position much further in loss than intended.',
    source: 'https://www.investopedia.com/terms/s/stop-limitorder.asp',
    sourceName: 'Investopedia: Stop-Limit Order',
    relevantNote: 'Useful for active traders; generally not needed for index fund investors.',
  },
  {
    id: 'trailing-stop',
    category: 'Order Types',
    title: 'Trailing Stop',
    definition: 'A stop that moves up automatically with the stock price (for longs) by a fixed amount or percentage. It locks in gains as the stock rises while still providing an exit if the stock reverses by more than your trail amount.',
    example: 'You buy at $100, set a 10% trailing stop. Stock rises to $150; stop moves to $135. Stock drops to $135 — sell triggers. You exit at ~$134.',
    whenApplies: 'Active traders holding winners who want to "let profits run" with automated protection.',
    whenNot: 'Normal volatility in volatile stocks can trigger trailing stops prematurely. Not suitable for long-term buy-and-hold index investing.',
    source: 'https://www.investopedia.com/terms/t/trailingstop.asp',
    sourceName: 'Investopedia: Trailing Stop',
    relevantNote: 'Primarily a tool for active traders, not passive investors.',
  },

  // ── Risk Concepts ──────────────────────────────────────────────────────
  {
    id: 'standard-deviation',
    category: 'Risk Concepts',
    title: 'Standard Deviation (Volatility)',
    definition: 'A measure of how spread out returns are around their average. Higher standard deviation = wider range of possible outcomes = higher volatility. The S&P 500 has a historical annualized std dev of ~15–17%.',
    example: 'A fund with 10% average return and 15% std dev: roughly 68% of years land between -5% and +25%. A bond fund at 4% avg / 5% std dev: 68% of years land between -1% and +9%.',
    whenApplies: 'Comparing funds of the same type. Risk-adjusted return comparisons (paired with Sharpe ratio).',
    whenNot: 'Doesn\'t capture tail risk (black swans). Assumes normal distribution of returns (financial returns have fat tails).',
    source: 'https://www.investopedia.com/terms/s/standarddeviation.asp',
    sourceName: 'Investopedia: Standard Deviation',
    relevantNote: 'The most widely used volatility metric — the denominator of the Sharpe ratio.',
  },
  {
    id: 'sharpe-ratio',
    category: 'Risk Concepts',
    title: 'Sharpe Ratio',
    definition: 'Risk-adjusted return: (portfolio return − risk-free rate) / standard deviation. A higher Sharpe means more return per unit of risk taken. Sharpe > 1 is generally considered good; > 2 is very good.',
    example: 'Fund A: 10% return, 15% std dev, 5% risk-free rate → Sharpe = (10-5)/15 = 0.33. Fund B: 8% return, 6% std dev → Sharpe = (8-5)/6 = 0.50. B is better risk-adjusted despite lower returns.',
    whenApplies: 'Comparing two strategies or funds with different volatility profiles. Useful when deciding between more and less aggressive allocations.',
    whenNot: 'Assumes returns are normally distributed. Negative Sharpe ratios are misleading. Doesn\'t distinguish between upside and downside volatility.',
    source: 'https://www.investopedia.com/terms/s/sharperatio.asp',
    sourceName: 'Investopedia: Sharpe Ratio',
    relevantNote: 'The standard metric for comparing risk-adjusted performance across funds.',
  },
  {
    id: 'beta',
    category: 'Risk Concepts',
    title: 'Beta',
    definition: 'Beta measures a security\'s sensitivity to market movements relative to a benchmark (typically S&P 500 = 1.0). Beta 1.5 means the stock tends to move 1.5x the market. Beta 0.7 means 70% of market movement.',
    example: 'S&P 500 drops 10%. A beta-1.5 tech stock typically drops ~15%. A beta-0.5 utility stock typically drops ~5%.',
    whenApplies: 'Assessing market risk of individual positions. Portfolio construction: blending high/low beta to achieve desired sensitivity.',
    whenNot: 'Beta is backward-looking and unstable. It measures systematic risk only — doesn\'t capture company-specific risk.',
    source: 'https://www.investopedia.com/terms/b/beta.asp',
    sourceName: 'Investopedia: Beta',
    relevantNote: 'More useful for individual stocks than for diversified funds.',
  },
  {
    id: 'drawdown',
    category: 'Risk Concepts',
    title: 'Drawdown',
    definition: 'The peak-to-trough decline of an investment. Maximum drawdown (MDD) is the worst decline from a historical high. S&P 500 max drawdown in 2008–09: ~57%. Recovery from a 50% drawdown requires a 100% gain.',
    example: 'You invest $100K in early 2008. By March 2009 it\'s worth $43K (57% drawdown). A 100% rally from the trough returns you to breakeven — which took until 2013.',
    whenApplies: 'Understanding the worst-case scenario for a portfolio. Stress-testing retirement plans (sequence-of-returns risk).',
    whenNot: 'Past max drawdown doesn\'t bound future drawdowns. Short historical periods understate true tail risk.',
    source: 'https://www.investopedia.com/terms/m/maximum-drawdown-mdd.asp',
    sourceName: 'Investopedia: Maximum Drawdown',
    relevantNote: 'The most emotionally resonant risk metric — how much can you lose before selling?',
  },
  {
    id: 'sequence-returns-risk',
    category: 'Risk Concepts',
    title: 'Sequence-of-Returns Risk',
    definition: 'The risk that the timing of investment returns — not just the average — determines portfolio survival. Poor returns early in retirement combined with ongoing withdrawals can permanently deplete a portfolio even if long-run returns are fine.',
    example: 'Two retirees both experience 6%/yr average returns over 30 years. Retiree A gets bad returns early → portfolio depleted in year 22. Retiree B gets good returns early → portfolio thrives. Same average, very different outcomes.',
    whenApplies: 'Anyone withdrawing from a portfolio (especially the first 5–10 years of retirement). The primary risk managed by bond tents and guardrail strategies.',
    whenNot: 'Accumulation phase: sequence risk works in your favor (bad markets early mean cheaper shares, recovered before withdrawal).',
    source: 'https://www.kitces.com/blog/understanding-sequence-of-return-risk-the-bad-timing-scenario-for-retirement-portfolios/',
    sourceName: 'Kitces: Sequence of Return Risk',
    relevantNote: 'The central risk for early retirees. Mitigated by cash buffers, bond tents, and flexible spending.',
  },

  // ── Compensation ───────────────────────────────────────────────────────
  {
    id: 'rsu-tax',
    category: 'Compensation',
    title: 'RSU Tax Treatment',
    definition: 'Restricted Stock Units vest as ordinary income at the fair market value (FMV) on the vest date. Your cost basis = FMV at vest. Future appreciation after vest is a capital gain. Employers typically withhold taxes on vest using stock supplemental wage withholding (~22% federal + FICA).',
    example: '1,000 RSUs vest at $50/share = $50,000 ordinary income. ~$15,000 withheld for taxes. You receive ~700 net shares. If sold at $60/share later, $10,000 gain × your LTCG rate.',
    whenApplies: 'Any employee receiving RSU grants from their employer.',
    whenNot: 'Does not apply to stock options (ISOs or NSOs have different tax treatment).',
    source: 'https://www.irs.gov/publications/p525',
    sourceName: 'IRS Publication 525: Taxable and Nontaxable Income',
    relevantNote: 'Many RSU holders unknowingly under-withhold. Check your W-4 supplemental withholding.',
  },
  {
    id: 'espp',
    category: 'Compensation',
    title: 'ESPP (Employee Stock Purchase Plan)',
    definition: 'ESPPs let employees buy company stock at a discount (up to 15% off the lower of beginning or ending price in a offering period) via payroll deductions. The discount is ordinary income on purchase; subsequent gains are capital gains.',
    example: 'Stock was $100 at offering start. At end of 6-month period, stock is $120. You buy at $100 × 85% = $85/share. $15/share discount = ordinary income. If sold at $120, $35/share total gain: $15 ordinary + $20 LTCG (if held >1yr from purchase).',
    whenApplies: 'Any employee offered an ESPP. The discount represents a guaranteed return — generally worth maximizing if cash flow allows.',
    whenNot: 'Concentrates risk in employer stock. Sell promptly after purchase unless you have strong conviction in the company.',
    source: 'https://www.irs.gov/publications/p525',
    sourceName: 'IRS Publication 525',
    relevantNote: 'The 15% discount is roughly a guaranteed 17.6% return — usually worth maxing.',
  },
  {
    id: 'iso-vs-nso',
    category: 'Compensation',
    title: 'ISO vs NSO (Stock Options)',
    definition: 'Incentive Stock Options (ISOs) may qualify for long-term capital gains tax treatment if holding requirements are met. Non-qualified Stock Options (NSOs) create ordinary income at exercise equal to the spread (FMV − strike price). ISOs trigger AMT risk at exercise.',
    example: 'NSO: Strike $10, FMV at exercise $40 → $30/share ordinary income + FICA at exercise. ISO: Same spread, but NO income at exercise for regular tax (AMT applies). If held 2yr from grant + 1yr from exercise → all gains LTCG.',
    whenApplies: 'Startup employees and executives with equity compensation. Tax planning around exercise timing is critical.',
    whenNot: 'Complexity high — consult a tax advisor before exercising significant option positions, especially ISOs with AMT exposure.',
    source: 'https://www.irs.gov/taxtopics/tc427',
    sourceName: 'IRS Topic 427: Stock Options',
    relevantNote: 'Stock option tax planning is one of the highest-value areas for equity-compensated employees.',
  },
  {
    id: 'vesting-cliffs',
    category: 'Compensation',
    title: 'Vesting Cliffs',
    definition: 'A cliff is a date before which no equity vests. The most common structure is a 1-year cliff: you receive 0 equity in month 1–11, then 25% on the 12-month anniversary, then monthly/quarterly thereafter (4-year total). Leaving before the cliff forfeits all unvested equity.',
    example: '4-year / 1-year cliff: 25% vests at month 12, then 2.08%/month for 36 more months. If you leave at month 11, you get nothing. Leave at month 13, you keep the first 25%.',
    whenApplies: 'All employees receiving equity (RSUs, options, founder shares). Critical for job change timing decisions.',
    whenNot: 'Retention-focused cliff decisions should also consider role quality, learning, and total comp — don\'t let a cliff trap you in a bad role.',
    source: 'https://www.investopedia.com/terms/v/vesting.asp',
    sourceName: 'Investopedia: Vesting',
    relevantNote: 'Cliff timing is often the single biggest financial consideration in job change timing.',
  },

  // ── Behavioral ─────────────────────────────────────────────────────────
  {
    id: 'dca',
    category: 'Behavioral',
    title: 'Dollar-Cost Averaging (DCA)',
    definition: 'Investing a fixed dollar amount at regular intervals regardless of price. You automatically buy more shares when prices are low and fewer when prices are high. Reduces the risk of investing a large sum at a market peak.',
    example: 'Invest $500/month into VTI. In a downturn, your $500 buys more shares. Over time you pay an average cost lower than the arithmetic average price.',
    whenApplies: 'Ongoing savings from income (natural DCA). When transitioning a cash windfall into the market and sequence anxiety is high.',
    whenNot: 'Research shows lump-sum investing outperforms DCA ~67% of the time over 10-year periods. DCA is mostly a behavioral tool to overcome inertia and loss aversion.',
    source: 'https://www.bogleheads.org/wiki/Dollar_cost_averaging',
    sourceName: 'Bogleheads Wiki: Dollar Cost Averaging',
    relevantNote: 'Rational for ongoing income investing. For windfalls, lump-sum usually wins mathematically.',
  },
  {
    id: 'lump-sum-vs-dca',
    category: 'Behavioral',
    title: 'Lump-Sum vs DCA',
    definition: 'When investing a windfall (inheritance, bonus, RSU vest), you face the choice: invest all at once (lump-sum) or spread it over time (DCA). Historical data shows lump-sum outperforms DCA ~67% of the time across major markets, because markets trend up over time.',
    example: 'Vanguard study: $1M invested lump-sum beats $1M invested over 12 months (DCA) ~67% of the time with median outperformance of ~2.3% at the end of 12 months.',
    whenApplies: 'Lump-sum is mathematically optimal when you have high conviction and a long time horizon. DCA makes sense for behavioral reasons when market anxiety is high.',
    whenNot: 'If a large lump-sum would cause you to panic-sell in a downturn, DCA over 3–6 months provides peace of mind that may be worth the statistical cost.',
    source: 'https://corporate.vanguard.com/content/dam/corp/research/pdf/Dollar-cost_averaging_just_means_taking_risk_later_INVSOUR062016_Online.pdf',
    sourceName: 'Vanguard Research: DCA vs Lump-Sum',
    relevantNote: 'Lump-sum wins statistically; DCA wins behaviorally. Know which you need.',
  },
  {
    id: 'loss-aversion',
    category: 'Behavioral',
    title: 'Loss Aversion',
    definition: 'The psychological tendency to feel losses ~2x more intensely than equivalent gains. Causes investors to hold losers too long (avoiding realized loss), sell winners too early, and exit the market during downturns — the inverse of what maximizes returns.',
    example: 'A $10,000 gain feels about as good as losing $5,000 feels bad. This asymmetry causes investors to check portfolios less during downturns (ostrich effect) and sell at the worst possible time.',
    whenApplies: 'Understanding why market downturns cause panic-selling and why you may be holding losing positions too long. The main argument for automating investments and not checking too often.',
    whenNot: 'Awareness alone doesn\'t fully override the instinct. Use automation (auto-invest, auto-rebalance) to remove emotion from the equation.',
    source: 'https://www.behavioraleconomics.com/resources/mini-encyclopedia-of-be/loss-aversion/',
    sourceName: 'Behavioral Economics: Loss Aversion',
    relevantNote: 'The most documented cognitive bias in investing. Automation is the best defense.',
  },

  // ── Withdrawal ─────────────────────────────────────────────────────────
  {
    id: 'four-percent-rule',
    category: 'Withdrawal',
    title: '4% Rule (Bengen)',
    definition: 'Based on William Bengen\'s 1994 research: withdrawing 4% of a portfolio in year 1, then adjusting for inflation each year, has historically sustained a 30-year retirement across all historical US market periods (including 1929, 1966). Assumes ~50-75% equities.',
    example: '$1M portfolio: 4% = $40,000/yr initial withdrawal, inflation-adjusted. Historically successful across all rolling 30-year periods in US market data since 1926.',
    whenApplies: 'Setting a retirement number: spend / 0.04 = required portfolio. Standard starting point for retirement planning.',
    whenNot: 'Based on US historical data only. 30-year horizon may be too short for early retirees (age 40–55 may need 40–60 year horizons). Some researchers now suggest 3.3-3.5% for longer horizons or international diversification.',
    source: 'https://www.kitces.com/blog/evaluating-portfolio-sustainable-withdrawal-rates-within-a-low-interest-rate-world/',
    sourceName: 'Kitces: Evaluating Portfolio Sustainable Withdrawal Rates',
    relevantNote: 'The foundational retirement math rule. Widely known but often misapplied to early retirees.',
  },
  {
    id: 'swr',
    category: 'Withdrawal',
    title: 'Safe Withdrawal Rate (SWR)',
    definition: 'The maximum withdrawal rate that historically has not depleted a portfolio over a specified time period. Varies by equity allocation, time horizon, and market conditions. Generally cited at 3.5–4% for 30 years, lower for longer horizons.',
    example: '4% SWR → $1M portfolio → $40K/yr. 3.5% SWR (for 40-year horizon) → $1.14M needed for same $40K/yr spend. The difference: $143K more required at retirement.',
    whenApplies: 'Sizing your retirement portfolio. The core FI/RE calculation.',
    whenNot: 'Historical SWRs are based on US data. Global diversification, flexible spending rules (guardrails), or part-time income can reduce required portfolio.',
    source: 'https://earlyretirementnow.com/2016/12/07/the-ultimate-guide-to-safe-withdrawal-rates-part-1-intro/',
    sourceName: 'Early Retirement Now: The Ultimate Guide to Safe Withdrawal Rates',
    relevantNote: 'Early retirees should use 3.3–3.5% rather than 4% to account for longer horizons.',
  },
  {
    id: 'guyton-klinger',
    category: 'Withdrawal',
    title: 'Guyton-Klinger Guardrails',
    definition: 'A dynamic withdrawal strategy where you adjust spending up or down based on portfolio performance relative to rules. "Guardrails" define thresholds: if the withdrawal rate gets too high, cut spending; if too low (portfolio grew a lot), increase spending.',
    example: 'Start at 4.5% SWR. If portfolio falls and WR exceeds 5.4% (upper guardrail), cut withdrawals 10%. If portfolio grows and WR drops below 3.6% (lower guardrail), increase 10%. More sustainable than rigid inflation-only adjustment.',
    whenApplies: 'Retirees with flexible spending who want to maximize initial withdrawal rate. Requires spending flexibility — can\'t be dependent on every dollar.',
    whenNot: 'Requires willingness to cut spending in bad markets. Not suitable if all spending is non-discretionary.',
    source: 'https://www.kitces.com/blog/annual-rebalancing-portfolio-guardrails-ratchet-method-to-systematically-lock-in-investment-gains/',
    sourceName: 'Kitces: Portfolio Guardrails Strategy',
    relevantNote: 'Allows a higher initial withdrawal rate (~4.5%) in exchange for spending flexibility.',
  },
  {
    id: 'bond-tent',
    category: 'Withdrawal',
    title: 'Bond Tent (Rising Equity Glidepath)',
    definition: 'A bond tent is a strategy of holding MORE bonds in the years around retirement than you will in late retirement, then gradually increasing equity allocation as you age. Counterintuitively, this increases equity from ~40% at retirement to ~70% by age 80. It mitigates sequence-of-returns risk during the most vulnerable years.',
    example: 'Age 55: 60% equity. Age 60 (retire): 50% equity (peak bond tent). Age 70: 60% equity. Age 80: 70% equity. The extra bonds provide a stable source of spending if equities drop in early retirement.',
    whenApplies: 'Retirees with significant sequence-of-returns exposure. Early retirees (55-65) who want to protect against a bad sequence in the first decade.',
    whenNot: 'Investors with very stable alternative income (pension, annuity) who don\'t need to draw from the portfolio in bad markets.',
    source: 'https://earlyretirementnow.com/2017/09/06/the-ultimate-guide-to-safe-withdrawal-rates-part-19-equity-glidepaths/',
    sourceName: 'Early Retirement Now: Equity Glidepaths',
    relevantNote: 'One of the most effective sequence-of-returns mitigation strategies for early retirees.',
  },
]

// ─── Category colors ──────────────────────────────────────────────────────────

const CATEGORY_COLORS = {
  'Account Types':           { bg: 'rgba(45,212,191,0.12)',  fg: '#2dd4bf' },
  'Tax Strategies':          { bg: 'rgba(74,222,128,0.12)',  fg: '#4ade80' },
  'Allocation Frameworks':   { bg: 'rgba(96,165,250,0.12)',  fg: '#60a5fa' },
  'Order Types':             { bg: 'rgba(249,115,22,0.12)',  fg: '#f97316' },
  'Risk Concepts':           { bg: 'rgba(251,113,133,0.12)', fg: '#fb7185' },
  'Compensation':            { bg: 'rgba(192,132,252,0.12)', fg: '#c084fc' },
  'Behavioral':              { bg: 'rgba(232,121,249,0.12)', fg: '#e879f9' },
  'Withdrawal':              { bg: 'rgba(34,211,238,0.12)',  fg: '#22d3ee' },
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
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">
              {concept.title}
            </h3>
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
          style={{ color: '#2dd4bf' }}
        >
          {expanded ? 'Less ▲' : 'More ▼'}
        </button>
      </div>

      {/* Definition */}
      <p className="text-sm text-[color:var(--color-text-secondary)] leading-relaxed">
        {concept.definition}
      </p>

      {/* Expanded content */}
      {expanded && (
        <div className="flex flex-col gap-3 pt-1 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
          {/* Worked example */}
          <div>
            <p className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-wider mb-1">
              Worked Example
            </p>
            <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed bg-white/[0.03] rounded-lg p-3">
              {concept.example}
            </p>
          </div>

          {/* When it applies */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold mb-1" style={{ color: '#4ade80' }}>When it applies</p>
              <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed">
                {concept.whenApplies}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold mb-1" style={{ color: '#f87171' }}>When it doesn't</p>
              <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed">
                {concept.whenNot}
              </p>
            </div>
          </div>

          {/* Relevant to you */}
          <div
            className="rounded-lg px-3 py-2 text-xs"
            style={{ background: `${colors.bg}`, border: `1px solid ${colors.fg}33` }}
          >
            <span className="font-semibold" style={{ color: colors.fg }}>Relevant to you because: </span>
            <span className="text-[color:var(--color-text-secondary)]">{concept.relevantNote}</span>
          </div>

          {/* Source link */}
          <a
            href={concept.source}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs transition-colors"
            style={{ color: '#2dd4bf' }}
          >
            Source: {concept.sourceName} ↗
          </a>
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

function InvestSideNav({ active }) {
  const navigate = useNavigate()
  return (
    <aside className="flex-shrink-0 self-start sticky top-6" style={{ width: 148 }}>
      <p className="text-[10px] uppercase tracking-widest px-2 mb-1.5" style={{ color: 'var(--color-text-tertiary)' }}>
        Invest
      </p>
      <div className="flex flex-col gap-0.5">
        {INVEST_SUB_NAV.map(item => (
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
    </aside>
  )
}

export default function InvestConcepts() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return CONCEPTS.filter(c => {
      const matchesSearch = !q ||
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.definition.toLowerCase().includes(q)
      const matchesCategory = !activeCategory || c.category === activeCategory
      return matchesSearch && matchesCategory
    })
  }, [search, activeCategory])

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">
        <InvestSideNav active="/money/invest/concepts" />
        <div className="flex-1 min-w-0">
      {/* Search + filter */}
      <div className="flex flex-col gap-3 mb-5">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search concepts by name or category..."
          className="w-full rounded-xl px-4 py-2.5 text-sm text-[color:var(--color-text-primary)]"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        />
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setActiveCategory(null)}
            className="px-3 py-1 text-xs rounded-full transition-all"
            style={
              !activeCategory
                ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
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

      {/* Count */}
      <p className="text-xs text-[color:var(--color-text-tertiary)] mb-4">
        {filtered.length} concept{filtered.length !== 1 ? 's' : ''}
        {search && ` matching "${search}"`}
        {activeCategory && ` in ${activeCategory}`}
      </p>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="text-center py-12 text-sm text-[color:var(--color-text-tertiary)]">
          No concepts match your search.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map(c => (
            <ConceptCard key={c.id} concept={c} />
          ))}
        </div>
      )}
        </div>
      </div>
    </MoneyLayout>
  )
}
