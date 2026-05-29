// src/lib/moneyFlow/moneyFlowSystemPrompt.js
// Builds the §10.1 Money Flow profile block for injection into the AI system prompt.
// Called from QuickChatLauncher when route is /money-flow/*.

/**
 * Returns true if the given pathname is inside Money Flow.
 */
export function isMoneyFlowRoute(pathname) {
  return typeof pathname === 'string' && pathname.startsWith('/money-flow')
}

/** Safe dollar formatter — matches MoneyFlowChart's fmtDollar */
function fmt(n) {
  if (n == null || !isFinite(n)) return '$0'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

/**
 * Builds the personalized Money Flow profile string for §10.1 system prompt injection.
 * Returns empty string if onboarding is not yet completed.
 *
 * @param {object|null} onboarding — moneyFlowOnboarding store slice
 * @returns {string}
 */
export function buildMoneyFlowProfileBlock(onboarding) {
  if (!onboarding?.completedAt) return ''

  const income      = onboarding.income ?? {}
  const bills       = onboarding.bills ?? []
  const debts       = onboarding.debts ?? []
  const retirement  = onboarding.retirement ?? {}
  const goals       = onboarding.goals ?? []
  const personality = onboarding.personality ?? {}

  // Annualize income → monthly
  const multipliers = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12, annual: 1 }
  const annualNet = Number(income.net ?? 0) * (multipliers[income.frequency ?? 'biweekly'] ?? 26)
  const monthlyNet = Math.round(annualNet / 12)

  const totalBills = bills.reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const discretionary = Math.max(0, monthlyNet - totalBills)

  const debtList = debts.length
    ? debts.map(d => `${d.label || d.type || 'Debt'} (${fmt(d.balance)} @ ${d.apr ?? 0}% APR, min $${d.minPayment ?? 0}/mo)`).join(', ')
    : 'none'

  const fourOhOneK   = retirement.fourOhOneK ?? {}
  const rothIra      = retirement.rothIra ?? {}
  const retirementStr = fourOhOneK.enabled
    ? `401(k) at ${fourOhOneK.contribPct ?? 0}% contribution (balance ${fmt(fourOhOneK.balance ?? 0)}, match: ${fourOhOneK.matchFormula || 'unknown'})`
    : 'No 401(k) enabled'
  const rothStr = `Roth IRA YTD: ${fmt(rothIra.ytdContrib ?? 0)}`

  const goalList = goals.length
    ? goals.map(g => `${g.label} (target ${fmt(g.target)}, due ${g.dueDate ?? 'no date'}, priority ${g.priority ?? 'medium'}, $${g.monthlyNeeded ?? 0}/mo needed)`).join('; ')
    : 'none'

  return `You are inside Money Flow, JENO's private money tool.

Tone: calm, direct, never lecturing. Give real recommendations with computed outcomes. Show your math when asked, hide it by default. Use the JENO money profile below to personalize.

JENO's money profile:
- Net take-home: ${fmt(monthlyNet)}/month
- Fixed bills: ${fmt(totalBills)}/month
- Discretionary: ${fmt(discretionary)}/month
- Debts: ${debtList}
- Retirement: ${retirementStr}, ${rothStr}
- Goals: ${goalList}
- Risk comfort: ${personality.riskComfort ?? 3}/5
- Frugality: ${personality.frugality ?? 3}/5
- Detail level: ${personality.detailLevel ?? 3}/5  ← use this to set verbosity

What you can do:
- Recommend specific contribution %, payoff strategies, bucket reallocations. Show the dollar impact.
- Reference IRS limits, employer match formulas, marginal tax brackets. Cite the source line.
- Refer out to CPA/EA/NAPFA/XYPN only for tax-specific or legal questions, not for general planning.

What you don't do:
- Lecture about disclaimers — those live in the footer.
- Recommend specific investments (individual stocks, specific funds). Stick to allocation categories ("a low-cost target-date fund").
- Reference Sayvings. Money Flow is separate.
- Touch payment APIs. There are none. You can remind me to pay, not pay for me.`
}
