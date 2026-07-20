// src/lib/moneyFlow/scenarioProjector.js
//
// Deterministic month-by-month cashflow scenario projector. Pure computation —
// NO React, NO store, NO LLM anywhere in the math. All money in INTEGER CENTS.
//
// Consumes the planGenerator's inputs (buildPlanInputsFromStore output — income
// only ever user-entered, bills, debts, goals) and projects a baseline plus
// variants ("cancel flagged subs" from the subscription audit, "cut variable
// spend 10%", "extra $X to debt"). Output per scenario: months to the $1,000
// starter emergency fund, months to the full EF (3 months of bills), the
// debt-free date, and a 12-month net-position curve for a small chart.
//
// Monthly waterfall (mirrors planGenerator §3.2 order):
//   1. interest accrues on each debt (apr/12, rounded to cents)
//   2. debt minimums are paid (capped at balance — a cleared debt's minimum
//      returns to capacity)
//   3. cash = income − bills − extra outflow − variable spend − minimums paid;
//      a deficit month drains the emergency fund instead of allocating
//   4. starter EF up to $1,000
//   5. extra debt paydown: 50% of remaining cash (+ any variant extra),
//      avalanche order (highest APR first)
//   6. emergency fund up to 3 × monthly bills
//   7. whatever remains accrues to goals/savings
//
// Net position (the "net-worth-ish" curve) = EF + goal savings + principal
// repaid since month 0 (interest accrued reduces it — honest cost of debt).

export const PROJECTOR_VERSION = '1.0'

export const STARTER_EF_CENTS = 100_000 // $1,000 starter emergency fund
export const EF_MONTHS_OF_BILLS = 3     // "full" EF target
const DEBT_EXTRA_SHARE = 0.5            // planGenerator's EXTRA_CAPACITY_DEBT_ALLOCATION
const HORIZON_MONTHS = 600              // 50yr cap — beyond this a target is 'null' (not reached)
const CURVE_MONTHS = 12

const toCents = (dollars) => Math.round((Number(dollars) || 0) * 100)

/** Normalize an income object ({ net, frequency }, dollars) to monthly cents. */
export function monthlyIncomeCents(income) {
  const raw = Number(income?.net) || 0
  const freq = income?.frequency || 'monthly'
  let monthly
  if (freq === 'biweekly') monthly = (raw * 26) / 12
  else if (freq === 'weekly') monthly = (raw * 52) / 12
  else if (freq === 'semimonthly') monthly = raw * 2
  else if (freq === 'annually') monthly = raw / 12
  else monthly = raw
  return Math.round(monthly * 100)
}

/**
 * Build the projector's base numbers from buildPlanInputsFromStore output.
 * @param {object} planInputs — { status, profile: { income, bills, debts }, goals }
 * @param {object} [opts]
 * @param {number} [opts.monthlyVariableSpend] — dollars (onboarding slice)
 * @param {number} [opts.extraMonthlyOutflow_cents] — real recurring outflow not
 *        represented in the plan bills (e.g. audit-flagged Plaid-detected subs),
 *        so a "cancel" variant's delta is measured against a baseline that
 *        actually spends it.
 * @returns {{status:'ok', base} | {status:'no_data', reason:string}}
 */
export function buildBaseFromPlanInputs(planInputs, opts = {}) {
  if (!planInputs || planInputs.status !== 'ok') {
    return { status: 'no_data', reason: planInputs?.reason || 'no_income' }
  }
  const p = planInputs.profile || {}
  const bills = Array.isArray(p.bills) ? p.bills : []
  const debts = Array.isArray(p.debts) ? p.debts : []
  return {
    status: 'ok',
    base: {
      monthlyIncome_cents: monthlyIncomeCents(p.income),
      monthlyBills_cents: bills.reduce((s, b) => s + toCents(b.amount), 0),
      monthlyVariable_cents: toCents(opts.monthlyVariableSpend),
      extraOutflow_cents: Math.max(0, Math.round(Number(opts.extraMonthlyOutflow_cents) || 0)),
      debts: debts
        .filter((d) => (Number(d.balance) || 0) > 0)
        .map((d) => ({
          id: d.id ?? null,
          label: d.label || d.type || 'debt',
          balance_cents: toCents(d.balance),
          apr: Number(d.apr) || 0,
          minPayment_cents: toCents(d.minPayment),
        })),
      efInitial_cents: 0,
    },
  }
}

/**
 * Project one scenario. Pure and deterministic (pass opts.now for stable dates).
 * @param {object} base — buildBaseFromPlanInputs().base (or the same shape, cents)
 * @param {object} [mods] — variant modifiers:
 *   billsDelta_cents (±), extraOutflowDelta_cents (±), variableSpendPct
 *   (e.g. -0.10 = cut 10%), extraDebt_cents (extra monthly debt payment),
 *   incomeDelta_cents (±)
 * @param {object} [opts] — { now?: epoch ms }
 */
export function projectScenario(base, mods = {}, opts = {}) {
  const now = Number(opts.now) || Date.now()
  const income = Math.max(0, (base.monthlyIncome_cents || 0) + Math.round(Number(mods.incomeDelta_cents) || 0))
  const bills = Math.max(0, (base.monthlyBills_cents || 0) + Math.round(Number(mods.billsDelta_cents) || 0))
  const extraOut = Math.max(0, (base.extraOutflow_cents || 0) + Math.round(Number(mods.extraOutflowDelta_cents) || 0))
  const variable = Math.max(0, Math.round((base.monthlyVariable_cents || 0) * (1 + (Number(mods.variableSpendPct) || 0))))
  const extraDebtBudget = Math.max(0, Math.round(Number(mods.extraDebt_cents) || 0))

  const efTarget = EF_MONTHS_OF_BILLS * (bills + extraOut)
  // Avalanche order — highest APR first (planGenerator default strategy).
  const debts = (base.debts || []).map((d) => ({ ...d })).sort((a, b) => b.apr - a.apr)
  const initialDebt = debts.reduce((s, d) => s + d.balance_cents, 0)

  let ef = Math.max(0, Math.round(base.efInitial_cents || 0))
  let goalSaved = 0
  let monthsToStarterEF = ef >= STARTER_EF_CENTS ? 0 : null
  let monthsToFullEF = efTarget > 0 ? (ef >= efTarget ? 0 : null) : null
  let debtFreeMonths = initialDebt === 0 ? 0 : null
  const series = []

  for (let m = 1; m <= HORIZON_MONTHS; m += 1) {
    // 1. interest accrual
    for (const d of debts) {
      if (d.balance_cents > 0 && d.apr > 0) {
        d.balance_cents += Math.round((d.balance_cents * d.apr) / 1200)
      }
    }
    // 2. minimums (capped at balance)
    let minsPaid = 0
    for (const d of debts) {
      if (d.balance_cents <= 0) continue
      const pay = Math.min(d.minPayment_cents, d.balance_cents)
      d.balance_cents -= pay
      minsPaid += pay
    }
    // 3. free cash — deficit months drain the EF instead of allocating
    let cash = income - bills - extraOut - variable - minsPaid
    if (cash < 0) {
      ef = Math.max(0, ef + cash)
      cash = 0
    }
    // 4. starter EF
    if (cash > 0 && ef < STARTER_EF_CENTS) {
      const put = Math.min(cash, STARTER_EF_CENTS - ef)
      ef += put
      cash -= put
    }
    // 5. extra debt paydown — 50% of remaining cash + variant extra, avalanche
    let totalDebt = debts.reduce((s, d) => s + d.balance_cents, 0)
    if (cash > 0 && totalDebt > 0) {
      let budget = Math.min(cash, Math.round(cash * DEBT_EXTRA_SHARE) + extraDebtBudget)
      for (const d of debts) {
        if (budget <= 0) break
        if (d.balance_cents <= 0) continue
        const pay = Math.min(budget, d.balance_cents)
        d.balance_cents -= pay
        budget -= pay
        cash -= pay
      }
      totalDebt = debts.reduce((s, d) => s + d.balance_cents, 0)
    }
    // 6. full EF
    if (cash > 0 && ef < efTarget) {
      const put = Math.min(cash, efTarget - ef)
      ef += put
      cash -= put
    }
    // 7. goals / general savings
    if (cash > 0) goalSaved += cash

    if (monthsToStarterEF === null && ef >= STARTER_EF_CENTS) monthsToStarterEF = m
    if (monthsToFullEF === null && efTarget > 0 && ef >= efTarget) monthsToFullEF = m
    if (debtFreeMonths === null && totalDebt === 0) debtFreeMonths = m

    if (m <= CURVE_MONTHS) {
      series.push({
        m,
        ef_cents: ef,
        debt_cents: totalDebt,
        goal_cents: goalSaved,
        net_cents: ef + goalSaved + (initialDebt - totalDebt),
      })
    }
    // Stop once every target is resolved and the chart window is filled.
    const starterDone = monthsToStarterEF !== null
    const fullDone = monthsToFullEF !== null || efTarget === 0
    const debtDone = debtFreeMonths !== null
    if (m >= CURVE_MONTHS && starterDone && fullDone && debtDone) break
  }

  return {
    version: PROJECTOR_VERSION,
    monthsToStarterEF,
    monthsToFullEF,
    debtFreeMonths,
    debtFreeDate: debtFreeMonths != null ? isoMonthsFromNow(debtFreeMonths, now) : null,
    efTarget_cents: efTarget,
    curve: series.map((s) => ({ m: s.m, net_cents: s.net_cents })),
    series,
    inputs: {
      monthlyIncome_cents: income,
      monthlyBills_cents: bills,
      extraOutflow_cents: extraOut,
      monthlyVariable_cents: variable,
      debtCount: debts.length,
      initialDebt_cents: initialDebt,
    },
  }
}

/** Positive = the variant reaches the target sooner / ends richer. */
export function compareScenarios(baseline, variant) {
  const monthsSooner = (b, v) => (b != null && v != null ? b - v : null)
  const bNet = baseline.curve[baseline.curve.length - 1]?.net_cents ?? 0
  const vNet = variant.curve[variant.curve.length - 1]?.net_cents ?? 0
  return {
    starterEFMonthsSooner: monthsSooner(baseline.monthsToStarterEF, variant.monthsToStarterEF),
    fullEFMonthsSooner: monthsSooner(baseline.monthsToFullEF, variant.monthsToFullEF),
    debtFreeMonthsSooner: monthsSooner(baseline.debtFreeMonths, variant.debtFreeMonths),
    twelveMoNetDelta_cents: vNet - bNet,
  }
}

/**
 * Project a baseline plus variants in one call.
 * @param {object} planInputs — buildPlanInputsFromStore output
 * @param {object} [opts] — { variants?, monthlyVariableSpend?, extraMonthlyOutflow_cents?, now? }
 *   variants: [{ id, label, description?, mods }]
 */
export function projectScenarios(planInputs, opts = {}) {
  const built = buildBaseFromPlanInputs(planInputs, opts)
  if (built.status !== 'ok') return { status: 'no_data', reason: built.reason }
  const baseline = projectScenario(built.base, {}, opts)
  const variants = (opts.variants || []).map((v) => {
    const projection = projectScenario(built.base, v.mods || {}, opts)
    return {
      id: v.id,
      label: v.label,
      description: v.description || '',
      projection,
      delta: compareScenarios(baseline, projection),
    }
  })
  return { status: 'ok', baseline, variants, base: built.base }
}

// ── Standard variant builders (deterministic, data-gated) ────────────────────

/** "Cancel flagged subs" — from the subscription audit's flagged list.
 *  Flagged store-bills reduce plan bills; flagged Plaid-detected subs reduce
 *  the extra-outflow line (the caller must pass the same split as baseline
 *  extraMonthlyOutflow_cents so the baseline actually carries that spending). */
export function cancelFlaggedSubsVariant(flagged) {
  const list = Array.isArray(flagged) ? flagged : []
  const fromBills = list.filter((f) => f.source === 'bills').reduce((s, f) => s + (f.monthly_cents || 0), 0)
  const fromTxns = list.filter((f) => f.source !== 'bills').reduce((s, f) => s + (f.monthly_cents || 0), 0)
  const monthly = fromBills + fromTxns
  if (monthly <= 0) return null
  return {
    id: 'cancel_flagged_subs',
    label: 'Cancel flagged subs',
    description: `Drops the audit-flagged subscriptions (${list.length}) worth ${(monthly / 100).toFixed(2)}/mo if cancelled.`,
    mods: { billsDelta_cents: -fromBills, extraOutflowDelta_cents: -fromTxns },
    flaggedMonthly_cents: monthly,
    flaggedFromTxns_cents: fromTxns,
  }
}

/** "Cut variable spend 10%" — only meaningful when variable spend exists. */
export function cutVariableSpendVariant(monthlyVariableSpendDollars, pct = 0.10) {
  if (toCents(monthlyVariableSpendDollars) <= 0) return null
  return {
    id: 'cut_variable_10',
    label: `Cut variable spend ${Math.round(pct * 100)}%`,
    description: 'Trims day-to-day variable spending; everything else unchanged.',
    mods: { variableSpendPct: -pct },
  }
}

/** "Extra $X/mo to debt" — only when a debt exists. */
export function extraToDebtVariant(debts, dollarsPerMonth = 100) {
  const hasDebt = (Array.isArray(debts) ? debts : []).some((d) => (Number(d.balance) || 0) > 0)
  if (!hasDebt) return null
  return {
    id: `extra_debt_${dollarsPerMonth}`,
    label: `Extra $${dollarsPerMonth} to debt`,
    description: 'Redirects that much of monthly free cash to the highest-APR debt.',
    mods: { extraDebt_cents: dollarsPerMonth * 100 },
  }
}

// UTC month arithmetic — identical output in every timezone.
function isoMonthsFromNow(months, nowMs) {
  const d = new Date(nowMs)
  const shifted = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate()))
  return shifted.toISOString().slice(0, 10)
}
