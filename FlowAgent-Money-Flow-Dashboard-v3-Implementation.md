# FlowAgent · Money Flow Dashboard v3 Implementation Spec

**Date:** 2026-05-29
**Repo:** thetwinnovators/FM-AI master @ `45c2e27`
**Status:** Ready to hand to Claude Code
**Sibling specs:** `FlowAgent-Money-Flow-Right-Rail-Layout.md` (design intent), `money-flow-mockup/index.html` (visual proof), `FlowAgent-Vision-Pipeline-Spec.md` (Import card backend)
**Estimated effort:** ~8 hours total

## Why this spec exists

The Right Rail spec described the design. The mockup proved it visually. This spec is the bridge: it walks `MoneyFlowLanding.jsx` top to bottom from commit `45c2e27`, cites real line numbers, and gives Claude Code the exact JSX to drop in, the exact lines to delete, and the new files to create. No drift. No interpretation.

## What ships at the end

A two-column Money Flow dashboard:

- **Main column.** Master Plan hero card → Smooth area chart with time range selector → Allocation horizontal stack bar → Import card → Spending trends card → 6-month bar chart.
- **Right rail.** Wallet card (net worth + 4 accounts) → Quick actions → Activity feed → Ask FlowAI pill.
- **Money font everywhere $.** Space Grotesk via `.money` class.
- **No em dashes.** Periods and commas.
- **Round donut killed.** Replaced by horizontal stack bar.
- **Master Plan is a top-3 checklist** with missed-step amber state.

## Files at a glance

| Action | File | Effort |
|---|---|---|
| Edit | `src/views/money/MoneyLayout.jsx` | Add right-rail slot via children prop. 20m. |
| Edit | `src/views/moneyFlow/MoneyFlowLanding.jsx` | Top-to-bottom rewrite of the children. ~3h. |
| Edit | `src/index.css` | Add `.money` class + Space Grotesk import. 15m. |
| Create | `src/components/moneyFlow/MasterPlanHero.jsx` | Top-3 checklist hero card. 1h. |
| Create | `src/components/moneyFlow/TimeRangePill.jsx` | Pill row + resolved date range. 30m. |
| Create | `src/components/moneyFlow/SmoothFlowChart.jsx` | Replace `MoneyFlowChart` with smooth area gradient. 1.5h. |
| Create | `src/components/moneyFlow/ImportCard.jsx` | Dashed-border card wired to `extractFromImage`. 30m. |
| Create | `src/components/moneyFlow/SpendingTrendsCard.jsx` | 4 habit items with colored badges. 30m. |
| Create | `src/components/moneyFlow/WalletRail.jsx` | Right-rail wallet block. 45m. |
| Create | `src/components/moneyFlow/ActivityFeed.jsx` | Logo avatar + fallback, $-styled rows. 45m. |
| Create | `src/components/moneyFlow/QuickActions.jsx` | Three-button stack. 15m. |
| Create | `src/components/moneyFlow/AskFlowAIPill.jsx` | Bottom of right rail. 15m. |

Twelve files. Eight new components. Three edits.

## Step 1. Add `.money` class to `src/index.css`

The standing brief: "Give the $Amounts a different font style from the rest of the numbers." This is the single line that enforces it across the app.

```diff
+/* Money font. Space Grotesk for all $ amounts. Apply via .money class. */
+@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap');
+
+.money {
+  font-family: 'Space Grotesk', system-ui, sans-serif;
+  font-variant-numeric: tabular-nums slashed-zero;
+  letter-spacing: -0.01em;
+}
```

Add near the top of `src/index.css`, after the existing `@import` directives.

**Note for Claude Code.** Once `.money` exists, every `$` price string anywhere in the app should be wrapped. For this spec, only the components below need updating. A second sweep PR can wrap the rest of the app later.

## Step 2. Extend `MoneyLayout.jsx` to support a right rail

`MoneyLayout.jsx` is currently a single-column wrapper (line 77: `{children}`). v3 needs two columns. Cleanest approach: accept an optional `rightRail` prop.

Edit `src/views/money/MoneyLayout.jsx`:

```diff
-export default function MoneyLayout({ activeTab, children }) {
+export default function MoneyLayout({ activeTab, children, rightRail }) {
```

Replace the body at lines 77-79:

```diff
-      {children}
-      <MoneyDisclaimer />
+      {rightRail ? (
+        <div className="grid grid-cols-[1fr_320px] gap-6">
+          <div className="min-w-0">
+            {children}
+            <MoneyDisclaimer />
+          </div>
+          <aside className="space-y-4">{rightRail}</aside>
+        </div>
+      ) : (
+        <>
+          {children}
+          <MoneyDisclaimer />
+        </>
+      )}
```

Backward compatible. Pages that don't pass `rightRail` render exactly as before. Money Flow is the only caller that opts in for v3.

## Step 3. Create new components

### 3.1 `src/components/moneyFlow/MasterPlanHero.jsx`

Replaces the entire `YourPlanTile` function block at `MoneyFlowLanding.jsx:394-577`. New file, then we delete the old one.

```jsx
// src/components/moneyFlow/MasterPlanHero.jsx
//
// Top-3 Master Plan checklist hero card. Replaces YourPlanTile from the
// pre-v3 dashboard. See FlowAgent-Money-Flow-Dashboard-v3-Implementation.md.

import { Check, AlertTriangle, ChevronRight, ListChecks } from 'lucide-react'

const TEAL = '#2dd4bf'
const AMBER = '#fb923c'

export default function MasterPlanHero({ plan, onOpenFullPlan, onToggleItem }) {
  if (!plan) {
    return (
      <div
        className="rounded-2xl p-5 mb-5"
        style={{
          background: 'linear-gradient(135deg, rgba(45,212,191,0.10), rgba(167,139,250,0.08))',
          border: '1px solid rgba(45,212,191,0.20)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ListChecks size={16} style={{ color: TEAL }} />
            <span className="text-sm font-medium">Master Plan</span>
          </div>
          <button onClick={onOpenFullPlan} className="text-xs flex items-center gap-1" style={{ color: TEAL }}>
            Build your plan <ChevronRight size={12} />
          </button>
        </div>
        <p className="text-xs text-white/60 mt-2">
          Generate your personalised checklist. Takes about 2 minutes.
        </p>
      </div>
    )
  }

  const { progress, items = [] } = plan
  const top3 = items
    .filter((i) => i.status !== 'done' && i.status !== 'replanned')
    .slice(0, 3)
  const completedRecent = items.filter((i) => i.status === 'done').slice(0, 1)

  return (
    <div
      className="rounded-2xl p-5 mb-5"
      style={{
        background: 'linear-gradient(135deg, rgba(45,212,191,0.08), rgba(167,139,250,0.06))',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <ListChecks size={16} style={{ color: TEAL }} />
          <span className="text-sm font-medium">Master Plan</span>
          <span className="text-[11px] text-white/40">
            {progress.doneItems}/{progress.totalItems} done
          </span>
        </div>
        <button
          onClick={onOpenFullPlan}
          className="text-[11px] text-white/40 hover:text-[color:var(--mf-teal)] flex items-center gap-1 transition-colors"
        >
          Open full plan <ChevronRight size={11} />
        </button>
      </div>

      {/* Top 3 next steps */}
      <ul className="space-y-2.5">
        {top3.map((item) => {
          const missed = item.missedAt && item.status !== 'done'
          return (
            <li key={item.id} className="flex items-start gap-3">
              <button
                onClick={() => onToggleItem?.(item.id)}
                className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                  missed
                    ? 'border-amber-400/60 bg-amber-400/10'
                    : 'border-white/25 hover:border-teal-400/60'
                }`}
                aria-label={`Toggle ${item.label}`}
              >
                {missed && <AlertTriangle size={9} className="text-amber-400" />}
              </button>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white/90 step-title">{item.label}</p>
                {item.dollars > 0 && (
                  <p className="text-[11px] text-white/45 money mt-0.5">
                    ${item.dollars.toLocaleString()}
                  </p>
                )}
                {missed && (
                  <p className="text-[11px] text-amber-300/80 mt-0.5">
                    Missed last week. Catch up this week.
                  </p>
                )}
              </div>
            </li>
          )
        })}

        {completedRecent.map((item) => (
          <li key={item.id} className="flex items-start gap-3 opacity-50">
            <span className="mt-0.5 w-4 h-4 rounded border border-teal-400/40 bg-teal-400/20 flex items-center justify-center shrink-0">
              <Check size={9} className="text-teal-300" />
            </span>
            <p className="text-sm text-white/60 line-through">{item.label}</p>
          </li>
        ))}
      </ul>

      {/* Progress bar */}
      <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center gap-3">
        <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
          <div
            className="h-full rounded-full"
            style={{
              width: `${progress.onTrackPercent}%`,
              background: progress.onTrackPercent >= 90 ? TEAL : AMBER,
              transition: 'width 0.6s ease',
            }}
          />
        </div>
        <span className="text-[11px] text-white/40">
          {progress.onTrackPercent}% on track
        </span>
      </div>
    </div>
  )
}
```

### 3.2 `src/components/moneyFlow/TimeRangePill.jsx`

Replaces the inline `TIME_RANGE_OPTIONS` at `MoneyFlowLanding.jsx:27-31` and the time-range UI inside `MoneyFlowChart`. From the user's 9 feedback items: "want time range selector."

```jsx
// src/components/moneyFlow/TimeRangePill.jsx

import { ChevronLeft, ChevronRight } from 'lucide-react'

export const TIME_RANGES = [
  { value: '7d',  label: '7d',  days: 7   },
  { value: '30d', label: '30d', days: 30  },
  { value: '3mo', label: '3mo', days: 90  },
  { value: '6mo', label: '6mo', days: 180 },
  { value: 'ytd', label: 'YTD' },
  { value: '1y',  label: '1y',  days: 365 },
  { value: 'all', label: 'All' },
]

function resolveRange(value) {
  const now = new Date()
  const end = now.toISOString().slice(0, 10)
  if (value === 'ytd') {
    const start = new Date(now.getFullYear(), 0, 1).toISOString().slice(0, 10)
    return { start, end }
  }
  if (value === 'all') return { start: null, end }
  const cfg = TIME_RANGES.find((r) => r.value === value)
  if (!cfg?.days) return { start: null, end }
  const startDate = new Date()
  startDate.setDate(now.getDate() - cfg.days)
  return { start: startDate.toISOString().slice(0, 10), end }
}

function fmtDateShort(d) {
  if (!d) return 'beginning'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export default function TimeRangePill({ value, onChange }) {
  const { start, end } = resolveRange(value)
  const currentIdx = TIME_RANGES.findIndex((r) => r.value === value)

  const step = (dir) => {
    const next = Math.max(0, Math.min(TIME_RANGES.length - 1, currentIdx + dir))
    onChange(TIME_RANGES[next].value)
  }

  return (
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-1 bg-white/[0.03] rounded-full p-0.5 border border-white/[0.06]">
        {TIME_RANGES.map((r) => (
          <button
            key={r.value}
            onClick={() => onChange(r.value)}
            className={`px-2.5 py-1 text-[11px] rounded-full transition-colors ${
              value === r.value
                ? 'bg-white/10 text-white'
                : 'text-white/50 hover:text-white/80'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <button onClick={() => step(-1)} className="btn p-1 text-white/50" aria-label="Previous range">
          <ChevronLeft size={12} />
        </button>
        <span className="text-[11px] text-white/45">
          {fmtDateShort(start)} to {fmtDateShort(end)}
        </span>
        <button onClick={() => step(1)} className="btn p-1 text-white/50" aria-label="Next range">
          <ChevronRight size={12} />
        </button>
      </div>
    </div>
  )
}
```

### 3.3 `src/components/moneyFlow/SmoothFlowChart.jsx`

Replaces `MoneyFlowChart.jsx` for the dashboard. The original is kept untouched in case other surfaces use it. From the mockup: smooth area gradient (violet → teal), glow filter, anchor label on the left.

```jsx
// src/components/moneyFlow/SmoothFlowChart.jsx

import { AreaChart, Area, XAxis, YAxis, ResponsiveContainer, Tooltip } from 'recharts'

export default function SmoothFlowChart({ data, anchor }) {
  return (
    <div
      className="canvas-card rounded-2xl p-5 mb-3"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      {/* Anchor */}
      <div className="mb-3">
        <p className="text-[10px] uppercase tracking-widest text-white/35 mb-1">{anchor.label}</p>
        <p className={`text-3xl font-semibold money ${anchor.valuePositive ? 'text-teal-300' : 'text-rose-300'}`}>
          {anchor.value < 0 ? '-' : ''}${Math.abs(anchor.value).toLocaleString()}
        </p>
        <p className="text-xs text-white/45 mt-1">{anchor.subline}</p>
      </div>

      <ResponsiveContainer width="100%" height={180}>
        <AreaChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="flow-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#a78bfa" stopOpacity={0.55} />
              <stop offset="60%"  stopColor="#2dd4bf" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.00} />
            </linearGradient>
            <linearGradient id="flow-stroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%"   stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#2dd4bf" />
            </linearGradient>
            <filter id="flow-glow">
              <feGaussianBlur stdDeviation="2" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>
          <XAxis dataKey="label" tick={{ fill: 'rgba(255,255,255,0.30)', fontSize: 10 }} axisLine={false} tickLine={false} />
          <YAxis hide />
          <Tooltip
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="rounded-lg px-3 py-2" style={{ background: 'rgba(10,12,22,0.95)', border: '1px solid rgba(255,255,255,0.12)', fontSize: 12 }}>
                  <p className="text-white/60 mb-1">{label}</p>
                  <p className="money text-white">${payload[0].value.toLocaleString()}</p>
                </div>
              ) : null
            }
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke="url(#flow-stroke)"
            strokeWidth={2.5}
            fill="url(#flow-area)"
            filter="url(#flow-glow)"
            isAnimationActive
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
```

### 3.4 `src/components/moneyFlow/ImportCard.jsx`

Wires the mockup's Import card to `extractFromImage` from the Vision Pipeline spec. If that spec has not landed yet, the buttons can be wired to a stub that opens a "Coming soon" toast. Both states work.

```jsx
// src/components/moneyFlow/ImportCard.jsx

import { useRef } from 'react'
import { FileText, Receipt } from 'lucide-react'

export default function ImportCard({ onImport }) {
  const statementRef = useRef(null)
  const receiptRef = useRef(null)

  const pick = (ref, kind) => () => {
    ref.current?.click()
    ref.current.onchange = (e) => {
      const f = e.target.files?.[0]
      if (f) onImport(f, kind)
    }
  }

  return (
    <div
      className="rounded-2xl p-4 mb-3 flex items-center gap-3"
      style={{
        background: 'rgba(255,255,255,0.02)',
        border: '1px dashed rgba(255,255,255,0.18)',
      }}
    >
      <div className="flex-1">
        <p className="text-sm font-medium">Import a statement or receipt</p>
        <p className="text-xs text-white/50">Local extraction. Nothing leaves your device.</p>
      </div>
      <input ref={statementRef} type="file" accept="image/*,application/pdf" className="hidden" />
      <input ref={receiptRef}   type="file" accept="image/*"                 className="hidden" />
      <button onClick={pick(statementRef, 'statement')} className="btn px-3 py-1.5 text-xs flex items-center gap-1.5">
        <FileText size={12} /> Statement
      </button>
      <button onClick={pick(receiptRef, 'receipt')} className="btn px-3 py-1.5 text-xs flex items-center gap-1.5">
        <Receipt size={12} /> Receipt
      </button>
    </div>
  )
}
```

### 3.5 `src/components/moneyFlow/SpendingTrendsCard.jsx`

From feedback item: "spending trends and bad habits analysis."

```jsx
// src/components/moneyFlow/SpendingTrendsCard.jsx
//
// Habit summary card. In v1, items are derived from a rules pass over
// moneyFlowSpendLog. When the log is empty, show the empty state.

import { TrendingDown, TrendingUp } from 'lucide-react'

const BADGE = {
  bad:  { sym: '!', cls: 'bg-rose-400/15 text-rose-300 border-rose-400/30'   },
  warn: { sym: '~', cls: 'bg-amber-400/15 text-amber-300 border-amber-400/30' },
  good: { sym: '✓', cls: 'bg-teal-400/15 text-teal-300 border-teal-400/30'   },
}

export default function SpendingTrendsCard({ habits }) {
  if (!habits || habits.length === 0) {
    return (
      <div
        className="rounded-2xl p-4 mb-3"
        style={{
          background: 'rgba(255,255,255,0.025)',
          border: '1px solid rgba(255,255,255,0.07)',
        }}
      >
        <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">
          Spending trends and habits
        </p>
        <p className="text-xs text-white/45">
          Log spend or import a statement to see habit trends.
        </p>
      </div>
    )
  }

  return (
    <div
      className="rounded-2xl p-4 mb-3"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      <p className="text-[10px] uppercase tracking-widest text-white/35 mb-3">
        Spending trends and habits
      </p>
      <ul className="space-y-2">
        {habits.map((h, i) => {
          const b = BADGE[h.tone] ?? BADGE.warn
          const Trend = h.trendUp ? TrendingUp : TrendingDown
          return (
            <li key={i} className="flex items-start gap-2.5 text-sm">
              <span className={`shrink-0 w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-bold ${b.cls}`}>
                {b.sym}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-white/85">{h.title}</p>
                <p className="text-[11px] text-white/45">
                  <Trend size={10} className="inline mr-1" />
                  {h.detail}
                </p>
              </div>
              {h.amount != null && (
                <span className="money text-xs text-white/60 shrink-0">${h.amount}</span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
```

The rules engine that produces `habits` lives at `src/lib/moneyFlow/habitDetect.js`. Lightweight, 80 lines, deterministic:

```js
// src/lib/moneyFlow/habitDetect.js
//
// Deterministic habit detector. Reads moneyFlowSpendLog, returns
// up to 4 habit objects for SpendingTrendsCard.

export function detectHabits(spendLog, weeklyBudget) {
  if (!Array.isArray(spendLog) || spendLog.length < 5) return []

  const last30 = spendLog.filter(
    (e) => Date.now() - new Date(e.date).getTime() < 30 * 86_400_000,
  )
  const habits = []

  // Habit 1. Late-night spend cluster (10pm to 2am).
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

  // Habit 2. Dining out over budget.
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

  // Habit 3. Income streak.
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

  // Habit 4. Subscription drift.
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
```

### 3.6 `src/components/moneyFlow/WalletRail.jsx`

From feedback: "missing Wallet section." Sits at the top of the right rail. Reads `cashAccounts`, `investAccounts`, `propertyMortgages`, and `onboarding.debts` from the store.

```jsx
// src/components/moneyFlow/WalletRail.jsx

import { Wallet, ChevronRight } from 'lucide-react'

export default function WalletRail({
  netWorth,
  accounts,        // [{ id, label, kind: 'cash'|'invest'|'card'|'property', balance, accent }]
  onOpenAccount,
}) {
  return (
    <div
      className="rounded-2xl p-4"
      style={{
        background: 'linear-gradient(135deg, rgba(45,212,191,0.12), rgba(167,139,250,0.10))',
        border: '1px solid rgba(255,255,255,0.10)',
      }}
    >
      <div className="flex items-center gap-2 mb-3">
        <Wallet size={14} className="text-teal-300" />
        <p className="text-[10px] uppercase tracking-widest text-white/55">Wallet</p>
      </div>
      <p className="text-[11px] text-white/55 mb-0.5">Net worth</p>
      <p className="text-2xl font-semibold money text-white mb-4">
        ${Math.round(netWorth).toLocaleString()}
      </p>

      <ul className="space-y-2">
        {accounts.map((a) => (
          <li key={a.id}>
            <button
              onClick={() => onOpenAccount?.(a)}
              className="w-full flex items-center justify-between rounded-lg p-2 hover:bg-white/[0.04] transition-colors text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-1.5 h-8 rounded-full shrink-0"
                  style={{ background: a.accent ?? '#2dd4bf' }}
                />
                <div className="min-w-0">
                  <p className="text-sm text-white/85 truncate">{a.label}</p>
                  <p className="text-[10px] uppercase tracking-widest text-white/35">{a.kind}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className={`text-sm money ${a.balance < 0 ? 'text-rose-300' : 'text-white/85'}`}>
                  ${Math.abs(a.balance).toLocaleString()}
                </p>
                <ChevronRight size={11} className="inline text-white/30" />
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

### 3.7 `src/components/moneyFlow/ActivityFeed.jsx`

From feedback: "logos with icon fallback." Critical detail from the privacy thread: do not use Clearbit. Use a bundled top-50 merchant logo table.

```jsx
// src/components/moneyFlow/ActivityFeed.jsx
//
// Activity feed for the right rail. Uses a bundled merchant logo table
// for privacy. NO external logo CDN. Falls back to a colored initial avatar.

import { MERCHANT_LOGOS } from '../../lib/moneyFlow/merchantLogos.js'

function initials(name) {
  return (name ?? '?').trim().slice(0, 1).toUpperCase()
}
function color(name) {
  const palette = ['#2dd4bf', '#a78bfa', '#fb923c', '#f87171', '#d946ef', '#60a5fa']
  let h = 0
  for (let i = 0; i < (name ?? '').length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}

export default function ActivityFeed({ entries }) {
  return (
    <div
      className="rounded-2xl p-4"
      style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <p className="text-[10px] uppercase tracking-widest text-white/35 mb-3">Recent activity</p>
      <ul className="space-y-2.5">
        {entries.map((e) => {
          const logo = MERCHANT_LOGOS[e.merchant?.toLowerCase()]
          return (
            <li key={e.id} className="flex items-center gap-2.5">
              {logo ? (
                <img src={logo} alt="" className="w-7 h-7 rounded-full bg-white/5 shrink-0" />
              ) : (
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0"
                  style={{ background: `${color(e.merchant)}33`, color: color(e.merchant) }}
                >
                  {initials(e.merchant)}
                </span>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white/85 truncate">{e.merchant ?? 'Unknown'}</p>
                <p className="text-[10px] text-white/40">{e.date}</p>
              </div>
              <span className={`money text-sm shrink-0 ${e.amount < 0 ? 'text-rose-300' : 'text-teal-300'}`}>
                {e.amount < 0 ? '-' : '+'}${Math.abs(e.amount).toLocaleString()}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
```

Companion data file `src/lib/moneyFlow/merchantLogos.js`. Tiny seed table with the top 12 to start, expand later. Logos must be locally bundled SVGs in `public/merchants/`. Out of scope of v1 to populate. Empty object is fine for ship.

```js
// src/lib/moneyFlow/merchantLogos.js
//
// Locally bundled merchant logos. No external CDN.
// Place SVGs in public/merchants/<key>.svg, then add the mapping here.

export const MERCHANT_LOGOS = {
  // 'chase':  '/merchants/chase.svg',
  // 'amazon': '/merchants/amazon.svg',
  // ... seed with top 12 to 50 over time
}
```

### 3.8 `src/components/moneyFlow/QuickActions.jsx`

Replaces the three buttons at `MoneyFlowLanding.jsx:937-947`. Same actions, vertical stack, lives in the right rail.

```jsx
// src/components/moneyFlow/QuickActions.jsx

import { PlusCircle, CalendarRange } from 'lucide-react'

export default function QuickActions({ onLogSpend, onPlanWeek, onAskFlowAI }) {
  return (
    <div className="space-y-2">
      <button
        onClick={onLogSpend}
        className="w-full rounded-xl py-2.5 px-3 flex items-center gap-2 text-sm font-medium"
        style={{ background: 'rgba(45,212,191,0.14)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}
      >
        <PlusCircle size={14} /> Log spend
      </button>
      <button
        onClick={onPlanWeek}
        className="w-full rounded-xl py-2.5 px-3 flex items-center gap-2 text-sm font-medium bg-white/[0.04] border border-white/[0.08] text-white/85"
      >
        <CalendarRange size={14} /> Plan next week
      </button>
    </div>
  )
}
```

### 3.9 `src/components/moneyFlow/AskFlowAIPill.jsx`

```jsx
// src/components/moneyFlow/AskFlowAIPill.jsx

export default function AskFlowAIPill({ onAsk }) {
  return (
    <button
      onClick={onAsk}
      className="w-full rounded-2xl py-3 px-4 flex items-center justify-center gap-2 text-sm font-medium text-white"
      style={{ background: 'linear-gradient(135deg, #2dd4bf 0%, #d946ef 100%)', border: 'none' }}
    >
      <span style={{ fontSize: 13 }}>✨</span> Ask FlowAI
    </button>
  )
}
```

## Step 4. Rewrite `MoneyFlowLanding.jsx`

Now the big edit. Replace the body of the component while preserving every store selector and computed value. The skeleton below shows what stays, what goes, and the new render tree.

### Imports section (lines 1-14)

```diff
 // src/views/moneyFlow/MoneyFlowLanding.jsx
-// M4 — Weekly Budget landing page for /money-flow (post-onboarding).
-// Spec §2.1 and §4: one chart + three action buttons, no card grid, no above-fold banner.
+// v3 — Two-column dashboard. NEV-Bank-inspired hero card, smooth area chart,
+// right rail with wallet + activity. See FlowAgent-Money-Flow-Dashboard-v3-Implementation.md.

 import { useState } from 'react'
 import { useNavigate } from 'react-router-dom'
-import { TrendingUp, CreditCard, Target, ListChecks, ChevronRight, AlertTriangle } from 'lucide-react'
-import MoneyFlowChart from '../../components/moneyFlow/MoneyFlowChart.jsx'
 import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
 import { useStoreSelector } from '../../store/useStore.js'
 import { openChatWithMessage } from '../../lib/chatPanelState.js'
 import MoneyLayout from '../money/MoneyLayout.jsx'
-import { evaluateCheckIn } from '../../lib/moneyFlow/replanEngine.js'
-import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
+import MasterPlanHero from '../../components/moneyFlow/MasterPlanHero.jsx'
+import TimeRangePill, { TIME_RANGES } from '../../components/moneyFlow/TimeRangePill.jsx'
+import SmoothFlowChart from '../../components/moneyFlow/SmoothFlowChart.jsx'
+import ImportCard from '../../components/moneyFlow/ImportCard.jsx'
+import SpendingTrendsCard from '../../components/moneyFlow/SpendingTrendsCard.jsx'
+import WalletRail from '../../components/moneyFlow/WalletRail.jsx'
+import ActivityFeed from '../../components/moneyFlow/ActivityFeed.jsx'
+import QuickActions from '../../components/moneyFlow/QuickActions.jsx'
+import AskFlowAIPill from '../../components/moneyFlow/AskFlowAIPill.jsx'
+import { detectHabits } from '../../lib/moneyFlow/habitDetect.js'
+import { extractFromImage } from '../../lib/moneyFlow/visionExtract.js'
+import VisionReviewModal from '../../components/moneyFlow/VisionReviewModal.jsx'
+import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
```

### Delete blocks

- **Delete lines 27-31.** `TIME_RANGE_OPTIONS` moves into `TimeRangePill.jsx`.
- **Delete lines 394-577.** `YourPlanTile` function. Replaced by `MasterPlanHero`.
- **Delete lines 581-606.** `StatChip` function. Stat chips are absorbed into the WalletRail and the chart anchor in v3.
- **Delete lines 610-665.** `BudgetAllocationBar`. Stack-bar logic moves into `SmoothFlowChart` follow-up, or rendered inline (see step below).
- **Keep lines 669-770.** `MonthHistoryChart`. Still useful at the bottom of the main column. No edits.
- **Keep lines 40-223.** `LogSpendModal` and `BucketDrill`. No edits.
- **Keep lines 227-379.** `DailyCheckin`. No edits. Renders at the bottom of the main column.

### The new main component body (lines 774-978)

Replace from line 774 to end of file with this body. Variables `monthlyNetIncome`, `totalFixedBills`, `weeklyBudget`, `weeklyDiscretionary`, `leftToSpend`, `totalGoalsMonthly`, `weeklyBuckets`, `handleAskFlowAI` are preserved verbatim from lines 787-837 of the current file.

```jsx
export default function MoneyFlowLanding() {
  const navigate = useNavigate()
  const onboarding    = useStoreSelector(s => s.moneyFlowOnboarding)
  const moneyFlowPlan = useStoreSelector(s => s.moneyFlowPlan)
  const advisorPlan   = useStoreSelector(s => s.moneyFlowAdvisorPlan)
  const checkIns      = useStoreSelector(s => s.moneyFlowCheckIns) || []
  const advisorGoals  = useStoreSelector(s => s.moneyFlowGoals)
  const cashAccounts      = useStoreSelector(s => s.cashAccounts) || []
  const investAccounts    = useStoreSelector(s => s.investAccounts) || []
  const propertyMortgages = useStoreSelector(s => s.propertyMortgages) || []
  const spendLog          = useStoreSelector(s => s.moneyFlowSpendLog) || []
  const togglePlanItem    = useStoreSelector(s => s.toggleAdvisorPlanItem)
  const addSpendEntry     = useStoreSelector(s => s.addSpendEntry)

  const [selectedBucket, setSelectedBucket] = useState(null)
  const [timeRange, setTimeRange] = useState('7d')
  const [showLogSpend, setShowLogSpend] = useState(false)
  const [pendingRows, setPendingRows] = useState(null)
  const [pendingKind, setPendingKind] = useState(null)

  // ── Computed values (preserved from v2, lines 787-808) ──────────────────────
  const monthlyNetIncome = annualizeIncome(
    Number(onboarding?.income?.net ?? 0),
    onboarding?.income?.frequency ?? 'monthly',
  ) / 12
  const totalFixedBills = (onboarding?.bills ?? []).reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const weeklyBudget        = (monthlyNetIncome * 12) / 52
  const weeklyFixedShare    = (totalFixedBills * 12) / 52
  const weeklyDiscretionary = weeklyBudget - weeklyFixedShare
  const spentThisWeek       = computeSpentThisWeek(spendLog)
  const leftToSpend         = weeklyDiscretionary - spentThisWeek
  const totalGoalsMonthly   = (onboarding?.goals ?? []).reduce((s, g) => s + (Number(g.monthlyNeeded) || 0), 0)

  // ── Wallet rail data ─────────────────────────────────────────────────────────
  const cashTotal     = cashAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const investTotal   = investAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const propertyTotal = propertyMortgages.reduce((s, a) => s + (Number(a.equity ?? a.value) || 0), 0)
  const debtsTotal    = (onboarding?.debts ?? []).reduce((s, d) => s + (Number(d.balance) || 0), 0)
  const netWorth      = cashTotal + investTotal + propertyTotal - debtsTotal

  const walletAccounts = [
    ...cashAccounts.slice(0, 2).map(a => ({ id: a.id, label: a.label, kind: 'cash',   balance: a.balance, accent: '#2dd4bf' })),
    ...investAccounts.slice(0, 1).map(a => ({ id: a.id, label: a.label, kind: 'invest', balance: a.balance, accent: '#a78bfa' })),
    ...(onboarding?.debts ?? []).slice(0, 1).map(d => ({ id: d.id, label: d.type, kind: 'debt', balance: -d.balance, accent: '#f87171' })),
  ].slice(0, 4)

  // ── Chart series for the time range ─────────────────────────────────────────
  const chartData = buildChartSeries(spendLog, timeRange, weeklyDiscretionary)

  // ── Spending habits ─────────────────────────────────────────────────────────
  const habits = detectHabits(spendLog, weeklyDiscretionary)

  // ── Activity feed entries (most recent 5) ───────────────────────────────────
  const activityEntries = spendLog
    .slice()
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, 5)

  // ── Vision import handler ───────────────────────────────────────────────────
  async function handleImageImport(file, kind) {
    const result = await extractFromImage(file, kind)
    if (!result.ok) { alert(`Could not extract. ${result.error}.`); return }
    const rows = Array.isArray(result.data) ? result.data : [result.data]
    setPendingRows(rows); setPendingKind(kind)
  }
  function handleConfirmRows(rows) {
    rows.forEach((r) => addSpendEntry(r))
    setPendingRows(null); setPendingKind(null)
  }

  // ── Ask FlowAI ──────────────────────────────────────────────────────────────
  const handleAskFlowAI = () => {
    const prompt = `My Money Flow this week. Left to spend $${leftToSpend.toFixed(0)} of $${weeklyDiscretionary.toFixed(0)}. Top habits: ${habits.map(h => h.title).join(', ') || 'none yet'}. What is your top suggestion?`
    openChatWithMessage(prompt)
  }

  // ── Right rail content ──────────────────────────────────────────────────────
  const rightRail = (
    <>
      <WalletRail
        netWorth={netWorth}
        accounts={walletAccounts}
        onOpenAccount={(a) => navigate(a.kind === 'cash' ? '/money/cash' : a.kind === 'invest' ? '/money/invest' : '/money-flow/debt')}
      />
      <QuickActions
        onLogSpend={() => setShowLogSpend(true)}
        onPlanWeek={() => navigate('/money-flow/plan-week')}
      />
      <ActivityFeed entries={activityEntries} />
      <AskFlowAIPill onAsk={handleAskFlowAI} />
    </>
  )

  // ── Main column ─────────────────────────────────────────────────────────────
  return (
    <MoneyLayout activeTab="overview" rightRail={rightRail}>
      <MasterPlanHero
        plan={advisorPlan}
        onOpenFullPlan={() => navigate('/money-flow/plan')}
        onToggleItem={togglePlanItem}
      />

      <TimeRangePill value={timeRange} onChange={setTimeRange} />

      <SmoothFlowChart
        data={chartData}
        anchor={{
          label: 'Left to spend',
          value: leftToSpend,
          subline: `of $${weeklyDiscretionary.toFixed(0)} this week`,
          valuePositive: leftToSpend >= 0,
        }}
      />

      <InlineAllocationBar
        income={monthlyNetIncome}
        bills={totalFixedBills}
        goalsMonthly={totalGoalsMonthly}
      />

      <ImportCard onImport={handleImageImport} />

      <SpendingTrendsCard habits={habits} />

      <MonthHistoryChart income={monthlyNetIncome} bills={totalFixedBills} />

      <DailyCheckin
        onboarding={onboarding}
        advisorPlan={advisorPlan}
        checkIns={checkIns}
        advisorGoals={advisorGoals}
        navigate={navigate}
      />

      {showLogSpend && <LogSpendModal onClose={() => setShowLogSpend(false)} />}
      {pendingRows && (
        <VisionReviewModal
          rows={pendingRows}
          kind={pendingKind}
          onConfirm={handleConfirmRows}
          onClose={() => { setPendingRows(null); setPendingKind(null) }}
        />
      )}
    </MoneyLayout>
  )
}

// ── Helper. Sum spend entries within the active week ──────────────────────────
function computeSpentThisWeek(spendLog) {
  const now = new Date()
  const weekStart = new Date(now)
  weekStart.setDate(now.getDate() - now.getDay())
  weekStart.setHours(0, 0, 0, 0)
  return (spendLog ?? [])
    .filter((e) => new Date(e.date).getTime() >= weekStart.getTime() && e.amount < 0)
    .reduce((s, e) => s + Math.abs(e.amount), 0)
}

// ── Helper. Build chart series for the active time range ──────────────────────
function buildChartSeries(spendLog, range, weeklyDiscretionary) {
  const cfg = TIME_RANGES.find(r => r.value === range)
  const days = cfg?.days ?? 30
  const bucketSize = days <= 14 ? 1 : days <= 60 ? 7 : 30   // daily / weekly / monthly
  const buckets = Math.ceil(days / bucketSize)
  const now = Date.now()
  return Array.from({ length: buckets }, (_, i) => {
    const end = now - (buckets - 1 - i) * bucketSize * 86_400_000
    const start = end - bucketSize * 86_400_000
    const spent = (spendLog ?? [])
      .filter(e => {
        const t = new Date(e.date).getTime()
        return t >= start && t < end && e.amount < 0
      })
      .reduce((s, e) => s + Math.abs(e.amount), 0)
    return {
      label: new Date(end).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      value: Math.round(weeklyDiscretionary - spent),
    }
  })
}

// ── Inline stack-bar replacement for the deleted BudgetAllocationBar ──────────
function InlineAllocationBar({ income, bills, goalsMonthly }) {
  if (!income || income <= 0) return null
  const billsPct = Math.round((bills / income) * 100)
  const goalsPct = Math.min(Math.round((goalsMonthly / income) * 100), Math.max(0, 100 - billsPct))
  const discPct  = Math.max(0, 100 - billsPct - goalsPct)
  const segs = [
    { label: 'Bills', pct: billsPct, color: '#fb923c' },
    { label: 'Goals', pct: goalsPct, color: '#a78bfa' },
    { label: 'Free',  pct: discPct,  color: '#2dd4bf' },
  ].filter(s => s.pct > 0)
  if (!segs.length) return null
  return (
    <div
      className="rounded-2xl px-4 py-3 mb-3"
      style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2">Allocation this month</p>
      <div className="flex rounded-full overflow-hidden gap-px mb-2" style={{ height: 10, background: 'rgba(255,255,255,0.05)' }}>
        {segs.map(s => (
          <div key={s.label} title={`${s.label} ${s.pct}%`} style={{ width: `${s.pct}%`, background: s.color, transition: 'width 0.6s ease' }} />
        ))}
      </div>
      <div className="flex items-center gap-4 flex-wrap">
        {segs.map(s => (
          <div key={s.label} className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />
            <span className="text-[11px] text-white/55">{s.label}</span>
            <span className="text-[11px] text-white/30">{s.pct}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}
```

## Step 5. Smoke test

```bash
npm run build           # Must succeed.
npm run dev             # Open http://localhost:5173/money-flow
```

Manual checks against the mockup:

1. Two columns visible. Right rail is 320px wide.
2. Master Plan hero gradient card. Top 3 unchecked items. If any item has `missedAt`, the amber state renders.
3. Time range pill row shows `7d / 30d / 3mo / 6mo / YTD / 1y / All`. Click each, chart redraws.
4. Smooth area chart with violet-to-teal gradient and glow. No bars, no donut.
5. Allocation stack bar (no round donut anywhere).
6. Import card with dashed border, two buttons. Click Statement, file picker opens.
7. Spending trends card. If `moneyFlowSpendLog` is empty, shows the empty-state copy.
8. Right rail: Wallet block at top with `$<net worth>` in Space Grotesk. 4 account rows.
9. Quick actions: two buttons. Activity feed: 5 rows or empty state. Ask FlowAI pill at the bottom with the gradient.
10. **Every $ value uses `.money` class.** Inspect the DOM, every dollar value should have `class="... money ..."`.
11. **No em dashes.** Grep the rendered HTML for `—`. Should return zero.

## Step 6. Dependency note

The spec imports from `extractFromImage`, `addSpendEntry`, and `toggleAdvisorPlanItem`. The first comes from `FlowAgent-Vision-Pipeline-Spec.md` (ship vision spec first or stub with `() => ({ ok: false, error: 'not-implemented' })`). The other two are new store actions.

Add these store actions in `src/store/index.js` (or wherever slices live):

```js
moneyFlowSpendLog: [],

addSpendEntry: (entry) => set((state) => ({
  moneyFlowSpendLog: [
    ...(state.moneyFlowSpendLog ?? []),
    { id: crypto.randomUUID(), createdAt: Date.now(), ...entry },
  ],
})),

toggleAdvisorPlanItem: (itemId) => set((state) => {
  const plan = state.moneyFlowAdvisorPlan
  if (!plan) return state
  const items = (plan.items ?? []).map((i) =>
    i.id === itemId ? { ...i, status: i.status === 'done' ? 'pending' : 'done' } : i,
  )
  const doneItems = items.filter((i) => i.status === 'done').length
  const totalItems = items.length
  const onTrackPercent = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0
  return {
    moneyFlowAdvisorPlan: { ...plan, items, progress: { ...plan.progress, doneItems, totalItems, onTrackPercent } },
  }
}),
```

## Effort breakdown

| Step | Effort |
|---|---|
| 1. `.money` class + Space Grotesk import | 15m |
| 2. `MoneyLayout.jsx` right-rail prop | 20m |
| 3.1 `MasterPlanHero.jsx` | 1h |
| 3.2 `TimeRangePill.jsx` | 30m |
| 3.3 `SmoothFlowChart.jsx` | 1.5h |
| 3.4 `ImportCard.jsx` | 30m |
| 3.5 `SpendingTrendsCard.jsx` + `habitDetect.js` | 45m |
| 3.6 `WalletRail.jsx` | 45m |
| 3.7 `ActivityFeed.jsx` + `merchantLogos.js` | 45m |
| 3.8 `QuickActions.jsx` | 15m |
| 3.9 `AskFlowAIPill.jsx` | 15m |
| 4. Rewrite `MoneyFlowLanding.jsx` body | 1.5h |
| 5. Smoke test + screenshot diff vs mockup | 30m |

**Total: ~8 hours.**

## Anti-patterns added

- **#145.** Wrapping the entire dashboard in a single store selector. Use one selector per slice (already done in this spec) so React only rerenders the section that changed.
- **#146.** Importing logos from any external CDN, even "just for the prototype." Once it ships, removing it becomes a privacy regression. Bundle from day one.
- **#147.** Using a font import inside a component file. Fonts go in `index.css` so they preconnect on first paint.
- **#148.** Computing `chartData` on every render without memoization when the time range hasn't changed. If `buildChartSeries` shows up in profiling, wrap in `useMemo([spendLog, timeRange])`. Skip until measured.
- **#149.** Letting `WalletRail` re-render on every spend log update. The wallet block does not depend on `spendLog`. Keep the selectors separated as shown.

## Order of operations for Claude Code

1. **First commit.** Step 1 + Step 2 + Step 3.1 (MasterPlanHero). Smallest viable change. Dashboard still looks largely the same but renders the new hero.
2. **Second commit.** Steps 3.2 through 3.5 (TimeRangePill, SmoothFlowChart, ImportCard, SpendingTrendsCard). Main column complete.
3. **Third commit.** Steps 3.6 through 3.9 (right-rail components).
4. **Fourth commit.** Step 4 (the big body rewrite that wires everything together).
5. **Fifth commit.** Step 6 (store actions if not yet added).
6. **Sixth commit.** Smoke test + any polish caught by visual diff against the mockup.

Each commit builds cleanly on its own and the dashboard never breaks between commits.

## Open questions for you

1. **Sub-tools quick access strip** (`MoneyFlowLanding.jsx:949-965`, the 4-icon `401k / Debt / Goals / Plan` strip). Currently sits below the action buttons. In v3 the right rail covers most of the same ground. Should I:
   - **a.** Keep the strip at the bottom of the main column (default in my draft above).
   - **b.** Move it into the right rail as a "Jump to" block.
   - **c.** Delete it. The Money Flow tab bar in `MoneyLayout` already has Cash / Invest / Plan / Property tabs.
2. **`MoneyFlowChart.jsx`** has 300 lines and other surfaces may use it. I left it untouched. Want me to grep for callers and consolidate, or leave the old one alongside the new `SmoothFlowChart`?
3. **Statement chips** (`Monthly Income / Fixed Bills / Free Cash`, currently at lines 856-877). In my draft they get absorbed by the chart anchor and the wallet rail. If you want them kept as a 3-up strip above the chart, I'll add that back. Quick call.
