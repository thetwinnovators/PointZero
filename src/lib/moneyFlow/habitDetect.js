// src/lib/moneyFlow/habitDetect.js
export function detectHabits(spendLog, weeklyBudget) {
  if (!Array.isArray(spendLog) || spendLog.length < 5) return []

  const last30 = spendLog.filter(
    (e) => Date.now() - new Date(e.date).getTime() < 30 * 86_400_000,
  )
  const habits = []

  const lateNight = last30.filter((e) => {
    const h = new Date(e.createdAt ?? e.date).getHours()
    return h >= 22 || h < 2
  })
  if (lateNight.length >= 3) {
    const total = Math.round(lateNight.reduce((s, e) => s + Math.abs(e.amount), 0))
    habits.push({
      tone: 'warn',
      title: 'Late-night spending streak',
      detail: `${lateNight.length} purchases between 10pm and 2am this month.`,
      amount: total,
      trendUp: true,
    })
  }

  const dining = last30.filter((e) => e.category === 'food')
  const diningTotal = dining.reduce((s, e) => s + Math.abs(e.amount), 0)
  if (diningTotal > weeklyBudget * 4 * 0.3) {
    habits.push({
      tone: 'bad',
      title: 'Dining out heavy',
      detail: `${Math.round((diningTotal / (weeklyBudget * 4)) * 100)}% of monthly budget went to food.`,
      amount: Math.round(diningTotal),
      trendUp: true,
    })
  }

  const income = last30.filter((e) => e.category === 'income')
  if (income.length >= 2) {
    habits.push({
      tone: 'good',
      title: 'Income on schedule',
      detail: `${income.length} deposits this month, total trending up.`,
      amount: Math.round(income.reduce((s, e) => s + e.amount, 0)),
      trendUp: true,
    })
  }

  const subs = last30.filter((e) => /netflix|spotify|amazon|apple|hulu|disney/i.test(e.merchant ?? ''))
  if (subs.length >= 3) {
    habits.push({
      tone: 'warn',
      title: 'Subscription stack growing',
      detail: `${subs.length} subscription charges hit this month.`,
      amount: Math.round(subs.reduce((s, e) => s + Math.abs(e.amount), 0)),
      trendUp: true,
    })
  }

  return habits.slice(0, 4)
}
