# Money Flow v4 — Corrections after first pass

**Author**: senior staff engineer review based on running app screenshot vs. mockup at `money-flow-v4-mockups/`. Last shipped commit on `FM-AI` `main`.

**You did not implement the brand brief.** The shipped Dashboard does not match the deployed mockup (`https://www.perplexity.ai/computer/a/money-flow-v4-design-concepts-EhMLWWw9RKCb_6gKR_GOtw`). This document lists every violation with exact files, line ranges, and replacement code. No bandaids. Fix the source of each issue, not the symptoms.

Before you touch anything, re-read the standing brief at the top of `Claude-Handoff-Money-Flow-v4-Transactions-and-Nav.md`. Specifically:

- Dark purple, teal accents, glassmorphic.
- No yellow. No orange that reads as yellow.
- No curved edge bar graphs. Flat top.
- The chart area gradient fades to transparent toward the bottom of the bars.
- Never use outer glow or any glow effect. Thin gradient outlines that fade from color to transparent back to color at 45 degrees.
- Body copy not so white.
- Only logos (SVGs) or icons. No emojis.
- "+ Quick log" not "Log spend".
- All primary buttons magenta.
- Sliders, autocomplete, dropdowns. Frictionless input.
- `.money` class on every dollar amount (Space Grotesk).
- Universal `(i)` info icon on every card.

---

## Section A. Top-priority violations visible in the running app

### A1. Smooth area chart renders as a solid filled block

**File**: `src/components/moneyFlow/SmoothFlowChart.jsx` (lines 35 to 38 and line 65).

**Why it looks wrong**: You added an SVG `feGaussianBlur` glow filter and applied it to the entire `<Area>`. That blurs the fill so heavily that the chart loses its line and reads as one purple-teal blob. This is the exact "outer glow" the brief forbids.

**Replace the whole component** with the version below. Key changes:

- Drop the `feGaussianBlur` / `feMerge` filter entirely.
- Vertical fill gradient now fades to fully transparent at the bottom (already mostly correct, refine stops).
- Stroke gradient stays as a thin 45 degree purple to teal line, no glow.
- Add a 45 degree thin outline gradient on the card border (color to transparent to color), per the brief.
- Use `.money` class on the anchor value.
- Body subline color drops from `text-white/45` to `var(--text-secondary)` (0.55) which is darker.

```jsx
// src/components/moneyFlow/SmoothFlowChart.jsx
import { useId } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from 'recharts'

export default function SmoothFlowChart({ data, anchor }) {
  const uid = useId().replace(/:/g, '')
  return (
    <div className="mf-card mf-card--gradient-border p-5 mb-3">
      <div className="mb-3">
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--text-tertiary)] mb-1">
          {anchor.label}
        </p>
        <p className={`text-3xl font-semibold money ${anchor.valuePositive ? 'text-teal-300' : 'text-rose-300'}`}>
          {anchor.value < 0 ? '-' : ''}${Math.round(Math.abs(anchor.value)).toLocaleString()}
        </p>
        <p className="text-xs text-[color:var(--text-secondary)] mt-1">{anchor.subline}</p>
      </div>

      <ResponsiveContainer width="100%" height={180}>
        <AreaChart data={data} margin={{ top: 8, right: 4, left: -10, bottom: 0 }}>
          <defs>
            {/* Fill: color at top, fully transparent at the bottom of the bars. */}
            <linearGradient id={`flow-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#a78bfa" stopOpacity={0.40} />
              <stop offset="55%"  stopColor="#2dd4bf" stopOpacity={0.14} />
              <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.00} />
            </linearGradient>
            {/* Stroke: thin 45 degree color sweep, no glow. */}
            <linearGradient id={`flow-stroke-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%"   stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#2dd4bf" />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="4 4" stroke="rgba(255,255,255,0.05)" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: 'rgba(255,255,255,0.30)', fontSize: 10 }} axisLine={false} tickLine={false} />
          <YAxis
            width={45}
            tick={{ fill: 'rgba(255,255,255,0.25)', fontSize: 9 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v}`}
          />
          <Tooltip
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="mf-tooltip">
                  <p className="text-[color:var(--text-secondary)] mb-1">{label}</p>
                  <p className="money text-[color:var(--text-bright)]">${payload[0].value.toLocaleString()}</p>
                </div>
              ) : null
            }
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={`url(#flow-stroke-${uid})`}
            strokeWidth={1.75}
            fill={`url(#flow-area-${uid})`}
            isAnimationActive
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
```

### A2. Six-month bars have rounded tops

**File**: `src/views/moneyFlow/MoneyFlowLanding.jsx` lines 456 and 461.

**Bug**:
```jsx
<Bar dataKey="income" name="Income" fill="url(#hist-inc)" radius={[4, 4, 0, 0]}>
<Bar dataKey="bills"  name="Bills"  fill="url(#hist-bill)" radius={[4, 4, 0, 0]}>
```

**Fix**: Remove the `radius` prop entirely. Flat tops, per brief. While you are in there, also:

1. Replace orange Bills fill (`#fb923c`) with the magenta plum palette so the chart stays on brand. Orange reads as yellow on a dark background.
2. Confirm the gradient fades to transparent at the bottom of each bar.

Replace the `<defs>` block on lines 429 to 438 and the two `<Bar>` elements on lines 456 to 465:

```jsx
<defs>
  <linearGradient id="hist-inc" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%"   stopColor="#2dd4bf" stopOpacity={0.85} />
    <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.00} />
  </linearGradient>
  <linearGradient id="hist-bill" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%"   stopColor="#a78bfa" stopOpacity={0.80} />
    <stop offset="100%" stopColor="#a78bfa" stopOpacity={0.00} />
  </linearGradient>
</defs>
...
<Bar dataKey="income" name="Income" fill="url(#hist-inc)">
  {data.map((entry, idx) => <Cell key={idx} opacity={entry.isCurrent ? 1 : 0.55} />)}
</Bar>
<Bar dataKey="bills" name="Bills" fill="url(#hist-bill)">
  {data.map((entry, idx) => <Cell key={idx} opacity={entry.isCurrent ? 1 : 0.55} />)}
</Bar>
```

Same fix applies in `src/components/moneyFlow/MoneyFlowChart.jsx` line 280: delete `radius={[8, 8, 0, 0]}`.

### A3. Allocation bar is orange, purple, teal. Orange must go.

**File**: `src/views/moneyFlow/MoneyFlowLanding.jsx` lines 698 to 702.

**Bug**:
```jsx
const segs = [
  { label: 'Bills', pct: billsPct, color: '#fb923c' },
  { label: 'Goals', pct: goalsPct, color: '#a78bfa' },
  { label: 'Free',  pct: discPct,  color: '#2dd4bf' },
].filter(s => s.pct > 0)
```

**Fix**: Bills should not be orange. Use a desaturated rose for Bills (commitments) and keep plum for Goals, teal for Free.

```jsx
const segs = [
  { label: 'Bills', pct: billsPct, color: '#f0abfc' },  // soft magenta. NOT orange.
  { label: 'Goals', pct: goalsPct, color: '#a78bfa' },  // plum
  { label: 'Free',  pct: discPct,  color: '#5eead4' },  // teal
].filter(s => s.pct > 0)
```

Also the bar segments still use `borderRadius: 999` on line 712. The brief says flat. Change to `borderRadius: 2`.

### A4. Right rail says "Log spend" not "+ Quick log"

**File**: `src/components/moneyFlow/QuickActions.jsx` line 12.

**Bug**:
```jsx
<PlusCircle size={14} /> Log spend
```

**Fix**: Brief is explicit. Button label must read `+ Quick log`. Also the button must be magenta (primary action), not teal.

Replace the entire file:

```jsx
// src/components/moneyFlow/QuickActions.jsx
import { Plus, CalendarRange } from 'lucide-react'

export default function QuickActions({ onLogSpend, onPlanWeek }) {
  return (
    <div className="space-y-2">
      <button onClick={onLogSpend} className="btn btn-primary w-full justify-center">
        <Plus size={14} strokeWidth={2} /> Quick log
      </button>
      <button onClick={onPlanWeek} className="btn w-full justify-center">
        <CalendarRange size={14} strokeWidth={1.75} /> Plan next week
      </button>
    </div>
  )
}
```

Also rename the modal title in `MoneyFlowLanding.jsx` line 60 from `title="Log Spend"` to `title="Quick log"`, and update the comment on line 37.

### A5. Master Plan progress bar is a solid teal slab

**Visible in the screenshot**: the green bar across the Master Plan card is a flat 100% green rectangle. The brief calls for thin gradient outlines and gradients that fade. Look at the mockup's `mf-progress` styling — the bar should be a slim 4px height with a teal-to-plum gradient, not a fat 8px solid teal slab.

**File**: `src/components/moneyFlow/MasterPlanHero.jsx`.

Read your current implementation and:

1. Reduce the progress bar height to 4px.
2. Replace solid `#2dd4bf` fill with `linear-gradient(90deg, #5eead4, #c4b5d8)`.
3. Track background should be `rgba(255,255,255,0.06)`, no border.
4. The completed-task strikethrough line should be `rgba(255,255,255,0.20)` text. Right now it is too readable.

### A6. Body copy is still too white. Pin to design tokens.

The brief says "make the body copy not so white". The shipped code is full of inline `text-white/85`, `text-white/90`, even `text-white`. That is too bright.

**Action**: Add the token scale to `src/index.css` (search for `--color-text-primary`, append next to it):

```css
:root {
  --text-bright:    rgba(255,255,255,0.94);   /* .money, h1-h3, card titles only */
  --text-primary:   rgba(255,255,255,0.78);   /* body copy */
  --text-secondary: rgba(255,255,255,0.55);   /* sublines, labels */
  --text-tertiary:  rgba(255,255,255,0.36);   /* eyebrows, hints */
  --text-faint:     rgba(255,255,255,0.20);   /* dividers, disabled */
}
```

Then global find-and-replace inside `src/views/moneyFlow/` and `src/components/moneyFlow/`:

| Replace                | With                                       |
| ---------------------- | ------------------------------------------ |
| `text-white\b` (alone) | `text-[color:var(--text-bright)]`          |
| `text-white/9[05]`     | `text-[color:var(--text-bright)]`          |
| `text-white/85`        | `text-[color:var(--text-primary)]`         |
| `text-white/7[05]`     | `text-[color:var(--text-primary)]`         |
| `text-white/6[05]`     | `text-[color:var(--text-secondary)]`       |
| `text-white/5[05]`     | `text-[color:var(--text-secondary)]`       |
| `text-white/4[05]`     | `text-[color:var(--text-tertiary)]`        |
| `text-white/3[05]`     | `text-[color:var(--text-tertiary)]`        |
| `text-white/2[05]`     | `text-[color:var(--text-faint)]`           |

Do **not** swap inside the modal headers (`ProposedReplanModal.jsx`) or chart tooltips without testing — those need `--text-bright` to stay readable.

### A7. Cards are missing the gradient border outline

The mockup uses a 45 degree gradient border that fades from color to transparent to color. Right now your cards are flat `border: 1px solid rgba(255,255,255,0.07)`.

**Add to `src/index.css`** in the same Money Flow block:

```css
/* Money Flow base card with thin gradient outline (color → transparent → color, 45deg). */
.mf-card {
  background: rgba(255,255,255,0.025);
  border: 1px solid rgba(255,255,255,0.07);
  border-radius: 14px;
  position: relative;
}
.mf-card--gradient-border {
  border: none;
  padding: 1px;
  background:
    linear-gradient(rgba(8,10,18,0.92), rgba(8,10,18,0.92)) padding-box,
    linear-gradient(135deg,
      rgba(167,139,250,0.55) 0%,
      rgba(167,139,250,0.00) 40%,
      rgba(45,212,191,0.00) 60%,
      rgba(45,212,191,0.55) 100%) border-box;
}
.mf-card--gradient-border > * { position: relative; }

.mf-tooltip {
  background: rgba(10,12,22,0.95);
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 12px;
}
```

Apply `mf-card--gradient-border` to the hero (`SmoothFlowChart`), Master Plan hero, and any "primary surface" card. Leave secondary cards on plain `.mf-card`.

### A8. Universal `(i)` info icon is missing

The brief calls for a universal `(i)` info icon on every chart card. There is no `<InfoTip />` component in the repo. Build one.

**New file**: `src/components/moneyFlow/InfoTip.jsx`:

```jsx
import { useState, useId } from 'react'

export default function InfoTip({ label }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen(v => !v)}
        className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-semibold"
        style={{
          background: 'rgba(255,255,255,0.06)',
          color: 'rgba(255,255,255,0.55)',
          border: '1px solid rgba(255,255,255,0.10)',
          lineHeight: 1,
        }}
      >i</button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className="absolute z-50 top-full mt-1 right-0 w-56 mf-tooltip text-[11px] leading-snug"
          style={{ color: 'rgba(255,255,255,0.78)' }}
        >
          {label}
        </span>
      )}
    </span>
  )
}
```

Then add `<InfoTip label="..." />` next to every eyebrow label: "Left to spend", "Allocation this month", "6-Month Overview", "Spending trends and habits", "Wallet · Net worth", "Recent activity".

### A9. Quick log modal still uses free-text amount

The brief says **frictionless** input — sliders, autocomplete, dropdowns. `LogSpendModal` in `MoneyFlowLanding.jsx` lines 44 to 160 still uses `<input type="number">` for the amount and a vanilla `<select>` for category. Match the onboarding mockup style:

- Amount → `<input type="range">` slider 0 to 500 in $5 steps with live $ recap above.
- Category → chip row, not a dropdown.
- Merchant → `<input list="merchant-suggest">` with a `<datalist>` from `recentMerchants` (use the user's last 10 distinct merchants, or seed with `['Groceries', 'Coffee', 'Gas', ...]`).

The full TypeScript-style contract is in `Section 7.5` of `Claude-Handoff-Money-Flow-v4-Transactions-and-Nav.md`. Mirror it here.

### A10. Hard violations to remove

Grep results found these. Delete or rewrite them all:

| File                                                         | Line  | Violation                            | Action                                                                       |
| ------------------------------------------------------------ | ----- | ------------------------------------ | ---------------------------------------------------------------------------- |
| `src/components/moneyFlow/SmoothFlowChart.jsx`               | 35–38 | `feGaussianBlur` glow                | Delete entirely (handled in A1).                                             |
| `src/components/moneyFlow/WalletRail.jsx`                    | 11    | `boxShadow: '0 8px 24px ...'`        | Replace with the 45deg gradient outline using `.mf-card--gradient-border`.   |
| `src/components/moneyFlow/MoneyFlowChart.jsx`                | 63    | `boxShadow: '0 8px 32px ...'`        | Same fix as WalletRail.                                                      |
| `src/components/moneyFlow/MoneyFlowChart.jsx`                | 280   | `radius={[8,8,0,0]}`                 | Delete the prop. Flat top.                                                   |
| `src/components/moneyFlow/ProposedReplanModal.jsx`           | 38    | `boxShadow: '0 32px 80px ...'`       | Modal shadow ok to keep but reduce to `0 16px 40px rgba(0,0,0,0.55)`.        |
| `src/views/moneyFlow/MoneyFlowPlanWeek.jsx`                  | 235   | `boxShadow: '0 8px 32px ...'`        | Replace with gradient outline.                                               |
| `src/views/moneyFlow/MoneyFlowOnboarding.jsx`                | 278   | `boxShadow: '0 24px 64px ...'`       | Replace with gradient outline. Also: this is the **old** onboarding. Delete the file once routes point at `MoneyFlowOnboardingV2.jsx`. |
| `src/views/moneyFlow/MoneyDebtLanding.jsx`                   | 44    | `boxShadow`                          | Replace with gradient outline.                                               |
| `src/views/moneyFlow/MasterPlanView.jsx`                     | 139   | `boxShadow`                          | Replace with gradient outline.                                               |

The brief is unambiguous: **no glow, no drop shadow on cards.** Drop-shadow on modals is fine because they sit above the canvas, but use the smaller value above.

---

## Section A11. Dashboard layout does not match the mockup

**This is the biggest miss.** The shipped Dashboard is a hand-rolled layout that ignores the deployed concept. Open the mockup side by side before you start: `money-flow-v4-mockups/dashboard.html`. Copy its structure. Do not invent your own composition.

**File**: `src/views/moneyFlow/MoneyFlowLanding.jsx`.

**What the mockup actually shows, in order, inside `.page`**:

1. **Page header row** (currently missing):
   - Left: page title `Money Flow` with a wallet icon, plus a subtitle `Your personal financial advisor. Curated weekly. Based on your goals.`
   - Right: `Updated 5 min ago` meta text, then an `icon-btn` settings cog that links to `/money-flow/settings`. See A12 below.

2. **Master Plan card** (you have this, but oversized). Mockup version is **slim**: one-line task with a 4px gradient progress bar. See A5.

3. **Hero chart card** (currently rendered as oversized `LEFT TO SPEND $1,323` with a blurred blob). The mockup hero is structured as:
   - **`.hero-chart-head`** — two-column grid:
     - Left column: eyebrow `Net kept · since Dec 1, 2025`, big `.money` value `$10,531.42` with smaller `.cents`, delta line `+12.4% vs last month`.
     - Right column: `.hero-controls` with period segmented control (`1D 7D 1M 3M All`), export icon button, options icon button. Below that, `.hero-legend` row with four swatches: Income (teal), Out (plum), Debt cost (rose), Saved (green).
   - **`.hero-svg-wrap`** — the area chart itself with Y-axis labels on the left and X-axis dates below. Use the `SmoothFlowChart` from A1 but it must accept the legend keys and the right-aligned controls header.
   - **`.hero-callouts`** — four equal-width chips below the chart, separated by a top border. Each chip has a small dot, a label (`Income`, `Out`, `Debt cost`, `Saved`), and a `.money` amount.

   Drop the existing `LEFT TO SPEND` block entirely. The new hero is the chart-with-header pattern, not a giant numeric.

4. **Two-column row below the hero**:
   - Left: `Allocation this month` card (slim) per A3.
   - Right: `6-Month Overview` card per A2.

   This is **a single grid row**, not two stacked sections. `grid-template-columns: 1fr 1.4fr; gap: 16px`.

5. **Right rail (`aside`)**, top to bottom:
   - `Wallet` card with net worth `.money` value and account list.
   - `Bank Statement` and `Receipts` buttons (icon + label, paired side by side).
   - **`+ Quick log`** magenta primary button.
   - `Plan next week` neutral button.
   - `Recent activity` card.
   - `FlowAI daily check-in` callout card with dismiss `×`.
   - `Ask FlowAI` magenta CTA at the bottom.

**JSX skeleton** (mirror this in `MoneyFlowLanding.jsx`'s main return, before the `<MoneyDisclaimer />`):

```jsx
<>
  <PageHeader />               {/* A12 */}
  <MasterPlanHero />
  <SmoothFlowChart
    data={chartData}
    anchor={netKept}
    periods={['1D','7D','1M','3M','All']}
    legend={[
      { key:'income',    label:'Income',    color:'#5eead4' },
      { key:'out',       label:'Out',       color:'#c4b5d8' },
      { key:'debtCost',  label:'Debt cost', color:'#f87171' },
      { key:'saved',     label:'Saved',     color:'#86efac' },
    ]}
    callouts={[
      { label:'Income',    value: incomeMTD,   color:'#5eead4' },
      { label:'Out',       value: outMTD,      color:'#c4b5d8' },
      { label:'Debt cost', value: debtCostMTD, color:'#f87171' },
      { label:'Saved',     value: savedMTD,    color:'#86efac' },
    ]}
  />
  <div className="grid grid-cols-[1fr_1.4fr] gap-4 mt-4">
    <InlineAllocationBar income={income} bills={bills} goalsMonthly={goalsMonthly} />
    <MonthHistoryChart income={income} bills={bills} />
  </div>
</>
```

The `SmoothFlowChart` from A1 needs the extra header props above. Extend its signature; do not inline these into the parent.

**Reference image**: when in doubt, run the mockup site (`money-flow-v4-mockups/dashboard.html`) and compare element-for-element. The shipped dashboard should be visually indistinguishable from it.

---

## Section A12. Settings entry point is missing from the nav

**Symptom**: There is no way for a user to reach `/money-flow/settings`. The route exists in `src/App.jsx` line 206 and `MoneyFlowSettings.jsx` is fully implemented, but no UI links to it.

**Decision**: Do **not** add Settings as a top-level tab in `.site-nav`. The horizontal nav is for data views. Settings is a utility action. Put it as a **gear icon button** in the page header on every Money Flow page (Dashboard, Transactions, Goals, etc.).

**Fix 1**: Add a `PageHeader` component used by all Money Flow views.

New file `src/components/moneyFlow/PageHeader.jsx`:

```jsx
import { Wallet, Settings, RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

export default function PageHeader({ title = 'Money Flow', subtitle, icon: Icon = Wallet, updatedAt }) {
  const navigate = useNavigate()
  return (
    <header className="flex items-start justify-between mb-4">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-[20px] font-semibold text-[color:var(--text-bright)]">
          <Icon size={20} strokeWidth={1.75} />
          {title}
        </h1>
        {subtitle && (
          <p className="text-[13px] text-[color:var(--text-secondary)] mt-1">{subtitle}</p>
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {updatedAt && (
          <span className="text-[11px] text-[color:var(--text-tertiary)] inline-flex items-center gap-1">
            <RefreshCw size={11} strokeWidth={1.75} /> Updated {updatedAt}
          </span>
        )}
        <button
          type="button"
          onClick={() => navigate('/money-flow/settings')}
          aria-label="Money Flow settings"
          title="Money Flow settings"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[color:var(--text-secondary)] hover:text-[color:var(--text-bright)] hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid var(--color-border-subtle)' }}
        >
          <Settings size={16} strokeWidth={1.75} />
        </button>
      </div>
    </header>
  )
}
```

**Fix 2**: Use it at the top of every page. Examples:

- `MoneyFlowLanding.jsx`: `<PageHeader title="Money Flow" subtitle="Your personal financial advisor. Curated weekly. Based on your goals." updatedAt="5 min ago" />`
- `MoneyTransactionsLanding.jsx`: `<PageHeader title="Transactions" subtitle="All credits and debits across your accounts." />`
- `MoneyGoalsLanding.jsx`: `<PageHeader title="Goals" />`
- `Money401kLanding.jsx`: `<PageHeader title="401k Advisor" />`
- `MoneyDebtLanding.jsx`: `<PageHeader title="Debts" />`

**Fix 3**: On the Settings page itself, give the gear button an `aria-current="page"` styling (filled background) so the user knows where they are. Or simpler: on `/money-flow/settings`, replace the gear with a `← Back` button via a `backTo` prop.

**Acceptance**: From any Money Flow page at 1440 wide, a gear icon is visible in the top-right of the content area. Clicking it lands on `/money-flow/settings`. Pressing back returns the user to the previous page.

---

## Section A13. Half the nav tabs route to blank pages

**Symptom**: Master Plan, Budget, Expenses, Calendar, Invest, and Property tabs all land on a blank screen. 401k Advisor route exists but should be smoke-tested.

**Root cause**: `MoneyLayout.jsx` (the horizontal nav) ships tab paths that do not match the actual routes registered in `src/App.jsx`. Six of the ten tabs have **no route at all**, and one has a path typo.

**Audit table** (verify against `src/App.jsx` lines 193 to 208 and `src/views/money/MoneyLayout.jsx` lines 7 to 20):

| Tab label       | Nav path (`MoneyLayout.jsx`)   | App.jsx route               | Status                                  |
| --------------- | ------------------------------ | --------------------------- | --------------------------------------- |
| Dashboard       | `/money-flow`                  | `/money-flow`               | OK                                      |
| Transactions    | `/money-flow/transactions`     | `/money-flow/transactions`  | OK                                      |
| Goals           | `/money-flow/goals`            | `/money-flow/goals`         | OK                                      |
| **Master Plan** | `/money-flow/master-plan`      | `/money-flow/plan`          | **Path typo** — nav points at non-existent route |
| **Budget**      | `/money-flow/budget`           | none                        | **No view, no route**                   |
| **Expenses**    | `/money-flow/expenses`         | none                        | **No view, no route**                   |
| **Calendar**    | `/money-flow/calendar`         | none                        | **No view, no route**                   |
| 401k Advisor    | `/money-flow/401k`             | `/money-flow/401k`          | Smoke test required                     |
| **Invest**      | `/money-flow/invest`           | none                        | **No view, no route**                   |
| **Property**    | `/money-flow/property`         | none                        | **No view, no route**                   |

### Fix 1: Path typo for Master Plan

Pick one and apply consistently. Recommended: change the nav, keep the route. The existing `MasterPlanView` component is already registered at `/money-flow/plan` and there are likely deep links and analytics events pointing at it.

**Edit** `src/views/money/MoneyLayout.jsx` line 10:

```jsx
// Before
{ label: 'Master Plan',  path: '/money-flow/master-plan' },
// After
{ label: 'Master Plan',  path: '/money-flow/plan' },
```

Double check `isActive` still resolves: it does, because the route is exact match and there is no `/plan-week` collision (that route is `/money-flow/plan-week`, but the check uses `pathname.startsWith(tabPath + '/')`, so `/money-flow/plan` would also light up on `/money-flow/plan/history`. That is desired behavior — history is a sub-view of Master Plan.

### Fix 2: Stub views and routes for Budget, Expenses, Calendar, Invest, Property

These six tabs need first-pass implementations. **Do not delete them from the nav.** They were locked in the brand brief as Core (Budget, Expenses, Calendar) and Optional (Invest, Property) and the user will ship more views into them.

Build each as a **"coming soon" placeholder** that still uses `MoneyLayout` + `PageHeader` + `MoneyDisclaimer` so the nav stays consistent. Each page must look like a real page, not a 404.

New file template, `src/views/moneyFlow/MoneyBudgetLanding.jsx`:

```jsx
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import { PiggyBank } from 'lucide-react'

export default function MoneyBudgetLanding() {
  return (
    <MoneyLayout>
      <PageHeader
        title="Budget"
        subtitle="Set monthly caps and see how you are pacing."
        icon={PiggyBank}
      />
      <ComingSoonCard
        title="Budget is on the way"
        body="Set monthly caps for each spending category and watch your live pace against them. Tied directly to your Master Plan."
        bullets={[
          'Per-category monthly caps',
          'Pace pill: under, on track, over',
          'Auto-suggest caps from your last 3 months',
        ]}
      />
    </MoneyLayout>
  )
}
```

Create the matching shared component at `src/components/moneyFlow/ComingSoonCard.jsx`:

```jsx
import { Sparkles } from 'lucide-react'

export default function ComingSoonCard({ title, body, bullets = [] }) {
  return (
    <div className="mf-card mf-card--gradient-border p-6 max-w-2xl">
      <div className="flex items-center gap-2 mb-3 text-[color:var(--text-secondary)]">
        <Sparkles size={16} strokeWidth={1.75} />
        <span className="text-[11px] uppercase tracking-widest">Coming soon</span>
      </div>
      <h2 className="text-[18px] font-semibold text-[color:var(--text-bright)] mb-2">{title}</h2>
      <p className="text-[13px] text-[color:var(--text-primary)] leading-relaxed mb-4">{body}</p>
      {bullets.length > 0 && (
        <ul className="space-y-1.5">
          {bullets.map(b => (
            <li key={b} className="flex items-start gap-2 text-[13px] text-[color:var(--text-secondary)]">
              <span className="mt-1.5 w-1 h-1 rounded-full bg-[color:var(--mf-magenta-fg,#c4b5d8)] flex-shrink-0" />
              {b}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

Repeat for the other five views with the per-page copy below. **Use the exact title, subtitle, and bullets** so the placeholders feel intentional, not lorem.

| File                                                | Title       | Subtitle                                          | Icon            | Bullets                                                                                                                       |
| --------------------------------------------------- | ----------- | ------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `src/views/moneyFlow/MoneyBudgetLanding.jsx`        | Budget      | Set monthly caps and see how you are pacing.      | `PiggyBank`     | Per-category monthly caps. Pace pill: under, on track, over. Auto-suggest caps from your last 3 months.                       |
| `src/views/moneyFlow/MoneyExpensesLanding.jsx`      | Expenses    | Every outflow grouped, searchable, and tagged.    | `Receipt`       | Group by category, merchant, or tag. Recurring detector. Receipt OCR via the vision pipeline already in the repo.             |
| `src/views/moneyFlow/MoneyCalendarLanding.jsx`      | Calendar    | See bills, paychecks, and goals on a timeline.    | `CalendarDays`  | Month and week views. Bill due dates with reminders. Pay day markers and goal milestones.                                     |
| `src/views/moneyFlow/MoneyInvestLanding.jsx`        | Invest      | Track positions across brokerages.                | `LineChart`     | Manual position entry (no Plaid). Daily price refresh via existing finance connector. Allocation rings by sector.             |
| `src/views/moneyFlow/MoneyPropertyLanding.jsx`      | Property    | Track home equity, rentals, and projects.         | `Home`          | Estimated value with manual override. Mortgage payoff schedule. Capex projects log.                                           |

### Fix 3: Wire the new routes in `src/App.jsx`

Add lazy imports near line 82:

```jsx
const MoneyBudgetLanding    = lazy(() => import('./views/moneyFlow/MoneyBudgetLanding.jsx'))
const MoneyExpensesLanding  = lazy(() => import('./views/moneyFlow/MoneyExpensesLanding.jsx'))
const MoneyCalendarLanding  = lazy(() => import('./views/moneyFlow/MoneyCalendarLanding.jsx'))
const MoneyInvestLanding    = lazy(() => import('./views/moneyFlow/MoneyInvestLanding.jsx'))
const MoneyPropertyLanding  = lazy(() => import('./views/moneyFlow/MoneyPropertyLanding.jsx'))
```

Add routes inside the `/money-flow/*` group (after line 203):

```jsx
<Route path="/money-flow/budget"     element={<MoneyBudgetLanding />} />
<Route path="/money-flow/expenses"   element={<MoneyExpensesLanding />} />
<Route path="/money-flow/calendar"   element={<MoneyCalendarLanding />} />
<Route path="/money-flow/invest"     element={<MoneyInvestLanding />} />
<Route path="/money-flow/property"   element={<MoneyPropertyLanding />} />
```

### Fix 4: Add a route-level fallback

While you are in `App.jsx`, add a catch-all inside the money-flow scope so any future typo lands on a friendly page rather than the blank route:

```jsx
<Route path="/money-flow/*" element={<MoneyFlowNotFound />} />
```

The component lives at `src/views/moneyFlow/MoneyFlowNotFound.jsx`:

```jsx
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import Button from '../../components/ui/Button.jsx'
import { Compass } from 'lucide-react'

export default function MoneyFlowNotFound() {
  const navigate = useNavigate()
  return (
    <MoneyLayout>
      <PageHeader title="Page not found" icon={Compass} />
      <div className="mf-card p-6 max-w-md">
        <p className="text-[13px] text-[color:var(--text-primary)] mb-4">
          That Money Flow page does not exist. Head back to the dashboard.
        </p>
        <Button variant="primary" onClick={() => navigate('/money-flow')}>Back to dashboard</Button>
      </div>
    </MoneyLayout>
  )
}
```

### Fix 5: Smoke test 401k

`/money-flow/401k` is wired but the page may still depend on `MoneyLayout` not knowing about the v4 horizontal nav contract, or on `<PageHeader />` (which you have not added yet — see A12). After A12 lands, render `/money-flow/401k` and confirm the page header gear appears, the nav highlights the `401k Advisor` tab in teal, and the body renders.

### Acceptance criteria

From `/money-flow`, click every tab in order. All ten must:

1. Light up the correct tab in the horizontal nav (magenta for Core, teal for Optional).
2. Show a `PageHeader` with title, optional subtitle, and gear icon top-right.
3. Either show real content (Dashboard, Transactions, Goals, Master Plan, 401k Advisor) or the `ComingSoonCard` placeholder (Budget, Expenses, Calendar, Invest, Property).
4. Never show a blank page.

Add this to your QA grep before opening the PR. Should return zero unhandled tabs:

```bash
node -e "const tabs=require('./src/views/money/MoneyLayout.jsx'); console.log('verify each path in App.jsx routes')"
# Or simpler: manually diff tabs vs routes
grep -E \"path: '/money-flow\" src/views/money/MoneyLayout.jsx
grep -E 'path="/money-flow' src/App.jsx
```

Every nav `path:` must have a matching `<Route path="...">` in `App.jsx`.

---

## Section A14. Money Flow is not functional. Concrete bug list.

This section is the functional audit. The visual sections above will not matter if these bugs ship. Every item below is grounded in the file and line it lives in. No bandaids.

### A14.1 Quick log silently drops every entry

**File**: `src/views/moneyFlow/MoneyFlowLanding.jsx` lines 50 to 53.

```jsx
const handleSubmit = (e) => {
  e.preventDefault()
  onClose()
}
```

**Bug**: The form takes amount, category, merchant, and date from the user, then closes the modal without persisting anything. The store action `addSpendEntry` is already imported on line 480. It is just never called.

**Fix**: Wire `addSpendEntry` into the modal and call it on submit. Pass it down as a prop so the modal stays stateless.

```jsx
// Parent (around line 480):
const { toggleAdvisorPlanItem: togglePlanItem, addSpendEntry } = useStoreActions()
...
{showLogSpend && (
  <LogSpendModal
    onClose={() => setShowLogSpend(false)}
    onSave={addSpendEntry}
  />
)}

// Modal:
function LogSpendModal({ onClose, onSave }) {
  const [amount, setAmount]     = useState(25)
  const [category, setCategory] = useState('Groceries')
  const [merchant, setMerchant] = useState('')
  const [date, setDate]         = useState(new Date().toISOString().slice(0, 10))

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!amount || amount <= 0) return
    onSave({
      id: `spend-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      amount: -Math.abs(Number(amount)),  // outflow is negative
      category,
      merchant: merchant.trim() || category,
      date,
      source: 'manual',
      createdAt: new Date().toISOString(),
    })
    onClose()
  }
  ...
}
```

Verify `addSpendEntry` in `src/store/useStore.js` line 1790 appends to `moneyFlowSpendLog` and persists. It already does. If it does not, fix the store action, do not work around it.

### A14.2 Transactions page ignores logged spend

**File**: `src/views/moneyFlow/MoneyTransactionsLanding.jsx` line 19 and line 688.

```jsx
const SAMPLE_TRANSACTIONS = [ /* hardcoded fake data */ ]
...
let txns = [...SAMPLE_TRANSACTIONS]
```

**Bug**: The Transactions page reads from a hardcoded constant. It never touches `moneyFlowSpendLog`. Even after A14.1 lands, the user logs a spend and the Transactions tab still shows the canned demo rows.

**Fix**: Read from the store. Keep `SAMPLE_TRANSACTIONS` only as a fallback seed for first-run users (or delete it entirely).

```jsx
const spendLog = useStoreSelector(s => s.moneyFlowSpendLog) || []

// Normalize to the row shape the page already expects.
const userTxns = spendLog.map(s => ({
  id: s.id,
  date: s.date,
  merchant: s.merchant ?? s.category ?? 'Unknown',
  category: s.category ?? 'Other',
  amount: s.amount,            // already signed by addSpendEntry
  source: s.source ?? 'manual',
  needsReview: false,
}))

// First-run users see the demo set; once they log anything, demo is gone.
let txns = userTxns.length ? userTxns : SAMPLE_TRANSACTIONS
```

Update every other reference (`StatsStrip`, `totalCount`, the empty state) to use this `txns` variable instead of `SAMPLE_TRANSACTIONS` directly.

Also change the empty-state copy from `No transactions match your filters.` to a two-line message when the user has truly logged nothing: `No transactions yet. Tap + Quick log to add your first one.`

### A14.3 Dashboard chart shows nothing because `spendLog` is empty

**File**: `src/views/moneyFlow/MoneyFlowLanding.jsx` line 524 and line 681 (`buildChartSeries`).

**Bug**: The hero area chart calls `buildChartSeries(spendLog, timeRange, weeklyDiscretionary)`. For a brand-new account, `spendLog` is `[]`, so the chart renders a flat zero line. The user reads that as "this app is broken".

**Fix**: When the spend log is empty, show a real empty state instead of a useless flat chart. Render a centered hint inside `.hero-svg-wrap`:

```jsx
{spendLog.length === 0 ? (
  <EmptyChartState
    title="No activity yet"
    body="Log your first spend or import a bank statement to start seeing your flow."
    cta={{ label: '+ Quick log', onClick: () => setShowLogSpend(true) }}
  />
) : (
  <SmoothFlowChart data={chartData} anchor={netKept} ... />
)}
```

New component `src/components/moneyFlow/EmptyChartState.jsx`:

```jsx
import Button from '../ui/Button.jsx'
import { LineChart } from 'lucide-react'

export default function EmptyChartState({ title, body, cta }) {
  return (
    <div className="mf-card mf-card--gradient-border p-8 flex flex-col items-center text-center">
      <LineChart size={28} strokeWidth={1.5} className="text-[color:var(--text-tertiary)] mb-3" />
      <h3 className="text-[15px] font-semibold text-[color:var(--text-bright)] mb-1">{title}</h3>
      <p className="text-[13px] text-[color:var(--text-secondary)] max-w-sm mb-4">{body}</p>
      {cta && <Button variant="primary" onClick={cta.onClick}>{cta.label}</Button>}
    </div>
  )
}
```

Do the same for the 6-Month Overview bars and the Allocation bar. None of them should render against empty data.

### A14.4 Master Plan card is hardcoded `1/1 done`

**File**: `src/components/moneyFlow/MasterPlanHero.jsx`.

**Bug**: A new user with no plan still sees `Master Plan 1/1 done` with a 100% green bar. Check what the component renders when `moneyFlowAdvisorPlan` is null. It should show an empty state with a CTA to `/money-flow/plan`.

**Fix**: Read the plan from the store and short-circuit on empty:

```jsx
const plan = useStoreSelector(s => s.moneyFlowAdvisorPlan)
const items = plan?.items ?? []
if (!items.length) {
  return (
    <div className="mf-card p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-[color:var(--text-tertiary)]">Master plan</p>
          <p className="text-[13px] text-[color:var(--text-secondary)] mt-1">Build your plan to see weekly checkpoints here.</p>
        </div>
        <button onClick={() => navigate('/money-flow/plan')} className="btn btn-primary">Build plan</button>
      </div>
    </div>
  )
}
```

### A14.5 FlowAI daily check-in is hardcoded copy

The right rail card reads `1 goal needs $2.3k/month combined. Your Goals tracker is ready.` for every user. There is no logic deciding when to surface it, no goal count, no dismiss-persistence.

**Investigation needed**: open the component (likely `src/components/moneyFlow/` somewhere) and either (a) compute the copy from `moneyFlowGoals` + `moneyFlowAdvisorPlan`, or (b) hide the card entirely until `evaluateCheckIn` (already imported in `MoneyFlowLanding.jsx`) returns a real trigger. The current behavior is fake-functional and will erode trust.

### A14.6 Ask FlowAI uses an emoji

**File**: `src/components/moneyFlow/AskFlowAIPill.jsx` line 8.

```jsx
<span style={{ fontSize: 13 }}>✨</span> Ask FlowAI
```

**Bug**: Direct violation of "only logos (SVGs) or icons. No emojis."

**Fix**:

```jsx
import { Sparkles } from 'lucide-react'
...
<Sparkles size={14} strokeWidth={1.75} /> Ask FlowAI
```

Also the magenta color in this component (`#d946ef` / `#fae8ff`) is brighter than the rest of the brand. Swap to the locked palette:

```jsx
style={{
  background: '#3a2a4d',
  border: '1px solid rgba(167,139,250,0.28)',
  color: '#c4b5d8',
}}
```

### A14.7 Bank Statement and Receipts buttons do nothing

The right rail in the screenshot shows `Bank Statement` and `Receipts` buttons. Check the wiring (look in `MoneyFlowLanding.jsx` around where the rail JSX lives). If they are not connected to the existing vision pipeline (`extractFromImage` from `src/lib/moneyFlow/visionExtract.js`, already imported on line 20), wire them now or hide them.

Minimum acceptable behavior:
- `Bank Statement` opens a file picker for `.pdf`, `.csv`, `.png`, `.jpg`. Routes the file through `extractFromImage` (PDF/image) or the existing CSV parser. Shows `VisionReviewModal` with extracted rows. User confirms, rows persist via `addSpendEntry`.
- `Receipts` does the same scoped to single-transaction images.

If you cannot deliver wiring in this pass, **disable** the buttons with `opacity: 0.4`, `cursor: not-allowed`, and a tooltip `Coming soon`. Do not leave dead buttons enabled.

### A14.8 Empty states are missing everywhere

A new user reaches the Dashboard and sees: a chart with a blurred blob (or after A14.3, a real empty state), `0/1` plan, `No activity yet` recent activity, and zero context. The Transactions page shows fake demo rows. Goals page should be checked for the same issue.

**Standard for every Money Flow surface** (apply across `MoneyTransactionsLanding`, `MoneyGoalsLanding`, `MoneyDebtLanding`, `Money401kLanding`):

1. Detect the empty state at the top of the component.
2. Render `EmptyChartState` or a list-shaped equivalent with a primary CTA.
3. Never show fake demo data in production paths. If you keep `SAMPLE_TRANSACTIONS`, it must live behind a `?demo=1` query param or a dev-only flag.

### A14.9 Onboarding completion does not seed defaults

`Step4Income` in `MoneyFlowOnboardingV2.jsx` line 430 navigates to `/money-flow` but does not seed a starter Master Plan or default budget. So even a user who finishes the required onboarding lands on a Dashboard that says `No activity yet` everywhere.

**Fix**: After income save, also call:

```jsx
setMoneyFlowAdvisorPlan({
  id: `plan-${Date.now()}`,
  generatedAt: new Date().toISOString(),
  items: [
    { id: 'starter-1', title: `Save $${Math.round(takeHome * 0.10)}/mo toward emergency fund`, status: 'open', kind: 'savings' },
    { id: 'starter-2', title: 'Log every spend this week', status: 'open', kind: 'habit' },
    { id: 'starter-3', title: `Keep total bills under $${Math.round(takeHome * 0.50)}`, status: 'open', kind: 'budget' },
  ],
})
```

Use whatever shape `MasterPlanView` already expects (read it from the file). This seeds three items so the Master Plan tab is not empty on day one, and the Dashboard hero card lights up.

### A14.10 Functional acceptance criteria

After the fixes above ship, run this end-to-end smoke flow manually:

1. Clear local storage. Visit `/money-flow`. Land in onboarding.
2. Complete steps 1 to 4. Land on Dashboard.
3. Dashboard shows: 3 seeded master plan items, empty chart state with "Log your first spend" CTA, empty allocation bar with hint, empty 6-month bars with hint.
4. Click `+ Quick log`. Slider to $42, chip `Dining`, merchant `Pizza Place`. Save.
5. Dashboard chart updates immediately. Allocation bar updates. Recent activity shows the row.
6. Visit `/money-flow/transactions`. The Pizza Place row is at the top. Stats strip shows `Money out $42`. **No demo rows are visible.**
7. Visit `/money-flow/plan`. The 3 seeded items are listed. Toggle one to done. Return to Dashboard. Master Plan card shows `1/3 done` with a real progress fraction.
8. Visit `/money-flow/401k`, Goals, Master Plan, then every other tab. None show a blank page. Each shows real data, an empty state with a CTA, or a `ComingSoonCard`.
9. Click the settings gear from any page. Land on `/money-flow/settings`. Pages on the gear show the back button styling.
10. Reload the browser. All saved state is still present.

If any step fails, the redo is not done.

---

## Section A15. Onboarding flow and design do not match the mockup

**Reference**: `money-flow-v4-mockups/onboarding.html` (deployed at the Money Flow v4 design concepts site). Open it in a browser window next to the running app. The shipped `MoneyFlowOnboardingV2.jsx` and `.onb-*` CSS in `index.css` lines 1118 to ~1380 ship a stripped-down version that misses most of the design contract.

This section is everything Claude needs to bring the shipped onboarding to parity. Same rules apply: real fixes, no bandaids, ground every change in the file.

### A15.1 The progress rail is the wrong shape and position

**Mockup contract** (`onboarding.html` lines 11 to 24):
- **Pill-shaped** sticky bar with `border-radius: 999px`, glass background, blur backdrop.
- Sticky at `top: 56px` so it stays visible under the site nav.
- Three children in a flex row: left label (`Setup`), 4px gradient track, right label (`2 of 4 required`).
- Track fill is `linear-gradient(90deg, #5eead4, #c4b5d8)` at 4px height.

**Shipped** (`index.css` line 1127):
- Plain block, no border-radius pill, not sticky.
- 3px track (should be 4px).
- Single meta line above the track instead of left label + track + right label.

**Fix** — replace the `.onb-progress-rail` block:

```css
.onb-progress-rail {
  position: sticky; top: 56px; z-index: 40;
  background: rgba(5,7,15,0.85);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid var(--card-border, rgba(255,255,255,0.10));
  border-radius: 999px;
  padding: 10px 16px;
  display: flex; align-items: center; gap: 10px;
  width: 100%; max-width: 680px; margin: 0 auto 28px;
}
.onb-progress-rail .rail-meta {
  font-size: 11px; letter-spacing: 0.06em;
  color: var(--text-tertiary, rgba(255,255,255,0.36));
  margin: 0;
}
.onb-progress-rail .rail-track {
  flex: 1; height: 4px;
  background: rgba(255,255,255,0.06); border-radius: 999px;
  position: relative; overflow: hidden;
}
.onb-progress-rail .rail-fill {
  position: absolute; left: 0; top: 0; bottom: 0;
  background: linear-gradient(90deg, #5eead4, #c4b5d8);
  border-radius: 999px;
  transition: width 0.4s ease;
}
```

Update the `ProgressRail` component to render the left label + track + right label:

```jsx
function ProgressRail({ currentStep, unlockedDashboard }) {
  const totalSteps = unlockedDashboard ? 9 : 4
  const pct = Math.min(100, (currentStep / totalSteps) * 100)
  const right = unlockedDashboard
    ? `${currentStep} of 9 total`
    : `${currentStep} of 4 required`
  return (
    <div className="onb-progress-rail">
      <span className="rail-meta">Setup</span>
      <div className="rail-track"><div className="rail-fill" style={{ width: `${pct}%` }} /></div>
      <span className="rail-meta">{right}</span>
    </div>
  )
}
```

### A15.2 Page intro header is missing

**Mockup** (`onboarding.html` lines 230 to 240) shows a hero block above the progress rail with a 30px title (`Let's set up Money Flow`) and a 14px subtitle (`Four quick questions unlock your dashboard. Five more steps are optional and you can do them anytime.`).

**Shipped**: No header. The user lands straight on `Step 1 of 9` which feels abrupt.

**Fix**: Add an `OnboardingIntro` component rendered once at the top of the `MoneyFlowOnboardingV2` root, **above** the progress rail. Hide it once the user is past step 1 to keep the upper steps tight.

```jsx
function OnboardingIntro({ currentStep }) {
  if (currentStep > 1) return null
  return (
    <div className="onb-header">
      <h1 className="onb-page-title">Let's set up Money Flow</h1>
      <p className="onb-page-sub">Four quick questions unlock your dashboard. Five more steps are optional and you can do them anytime.</p>
    </div>
  )
}
```

CSS in `index.css`:
```css
.onb-header { margin: 24px 0 20px; padding: 0 60px; max-width: 720px; margin-left: auto; margin-right: auto; }
.onb-page-title { font-size: 30px; font-weight: 600; color: var(--text-bright); letter-spacing: -0.01em; margin-bottom: 8px; }
.onb-page-sub { font-size: 14px; color: var(--text-secondary); line-height: 1.6; }
@media (max-width: 800px) { .onb-header { padding: 0 16px; } }
```

### A15.3 Eyebrow is missing the Required / Skippable badge

**Mockup** (`onboarding.html` lines 253, 280, 388, etc.):
```html
<div class="onb-eyebrow">Step 1 of 9 <span class="badge req">Required</span></div>
```

Steps 1–4 carry the magenta `Required` badge. Steps 5–9 carry the muted `Skippable` badge.

**Shipped**: Just `Step 1 of 9` text. No badge. The user has no in-context signal of which steps are mandatory.

**Fix** — update `StepLayout` to accept a `state` and render the matching badge:

```jsx
function StepLayout({ stepNum, state, ... }) {
  const isRequired = state === 'required'
  return (
    <div className="onb-page">
      ...
      <div className="onb-card">
        <div className="onb-eyebrow">
          <span>Step {stepNum} of 9</span>
          <span className={`badge ${isRequired ? 'req' : 'skip'}`}>
            {isRequired ? 'Required' : 'Skippable'}
          </span>
        </div>
        ...
      </div>
    </div>
  )
}
```

CSS:
```css
.onb-eyebrow { display: flex; align-items: center; gap: 8px; }
.onb-eyebrow .badge { padding: 2px 8px; border-radius: 999px; font-size: 9.5px; letter-spacing: 0.08em; text-transform: uppercase; font-weight: 600; }
.onb-eyebrow .badge.req  { background: rgba(167,139,250,0.10); color: #c4b5d8; border: 1px solid rgba(167,139,250,0.30); }
.onb-eyebrow .badge.skip { background: rgba(255,255,255,0.04); color: var(--text-tertiary); border: 1px solid var(--card-border, rgba(255,255,255,0.10)); }
```

### A15.4 Step actions row is missing Back button and step-meta

**Mockup** (`onboarding.html` lines 160 to 167, 265 to 270):
```html
<div class="onb-actions">
  <button class="btn btn-ghost">← Back</button>
  <div class="right">
    <span class="step-meta">Takes 5 seconds</span>
    <button class="btn btn-primary">Continue →</button>
  </div>
</div>
```

The action row is a divider (`border-top`), with **Back on the left, step-meta hint + Continue on the right.** Each step has its own step-meta copy:
- Step 1: `Takes 5 seconds`
- Step 2: `Slide. Don't type.`
- Step 3: (no meta)
- Step 4: `Saves automatically`
- Step 5+: `Skip if you want`

**Shipped**: Just a single Continue button. No Back. No step-meta. No top border on the actions row.

**Fix**: Restructure every step's `actions` prop to use this pattern. The first step (Welcome) has no Back. Steps 5–9 also need a `Skip for now` ghost button.

```jsx
// Helper
function StepActions({ onBack, onContinue, onSkip, continueLabel = 'Continue', meta, disabled }) {
  return (
    <>
      <div className="left">
        {onBack && <button className="btn btn-ghost" onClick={onBack}>← Back</button>}
        {onSkip && <button className="btn btn-ghost onb-skip" onClick={onSkip}>Skip for now</button>}
      </div>
      <div className="right">
        {meta && <span className="step-meta">{meta}</span>}
        <button className="btn btn-primary" onClick={onContinue} disabled={disabled}>{continueLabel} →</button>
      </div>
    </>
  )
}
```

CSS already partially in place but needs the top border. Replace `.onb-actions`:
```css
.onb-actions {
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; margin-top: 22px; padding-top: 18px;
  border-top: 1px solid var(--card-border, rgba(255,255,255,0.10));
}
.onb-actions .left, .onb-actions .right { display: flex; gap: 8px; align-items: center; }
.step-meta { font-size: 11.5px; color: var(--text-tertiary, rgba(255,255,255,0.36)); }
```

### A15.5 Goal chips are wrong shape and missing icons + subtext

**Mockup** (`onboarding.html` lines 88 to 107):
- **2-column grid**, not a flex-wrap row.
- Each chip has a **left icon tile** (28x28 rounded square), **label**, and **subtext** describing the goal.
- Selected state: magenta border + tinted background + icon tile flips to magenta.

Example chip:
```
[icon] Pay off debt
       Credit cards, loans, student debt
```

Six preset chips:
1. Pay off debt — Credit cards, loans, student debt. Icon `CreditCard`.
2. Build emergency fund — 3-6 months of expenses. Icon `ShieldCheck`.
3. Save for a big purchase — House, car, vacation. Icon `Target`.
4. Invest for the future — Retirement, brokerage. Icon `TrendingUp`.
5. Cut monthly spending — Lower bills, reduce waste. Icon `Scissors`.
6. Just get organized — See everything in one place. Icon `LayoutDashboard`.

**Shipped**: Plain `.goal-chip` flex-wrap row with text labels only. No icons. No sub copy.

**Fix** — update `Step3Goal` chips JSX and CSS:

```jsx
const GOAL_CHIPS = [
  { id: 'debt',       icon: CreditCard,      label: 'Pay off debt',           sub: 'Credit cards, loans, student debt' },
  { id: 'emergency',  icon: ShieldCheck,     label: 'Build emergency fund',   sub: '3 to 6 months of expenses' },
  { id: 'purchase',   icon: Target,          label: 'Save for a big purchase',sub: 'House, car, vacation' },
  { id: 'invest',     icon: TrendingUp,      label: 'Invest for the future',  sub: 'Retirement, brokerage' },
  { id: 'cut',        icon: Scissors,        label: 'Cut monthly spending',   sub: 'Lower bills, reduce waste' },
  { id: 'organized',  icon: LayoutDashboard, label: 'Just get organized',     sub: 'See everything in one place' },
]

<div className="goal-grid">
  {GOAL_CHIPS.map(chip => {
    const Icon = chip.icon
    const active = selected === chip.id
    return (
      <button
        key={chip.id}
        type="button"
        onClick={() => setSelected(chip.id)}
        className={`goal-chip${active ? ' selected' : ''}`}
      >
        <span className="gc-icon"><Icon size={16} strokeWidth={1.75} /></span>
        <span>
          <span className="gc-label">{chip.label}</span>
          <span className="gc-sub">{chip.sub}</span>
        </span>
      </button>
    )
  })}
</div>
```

CSS additions:
```css
.goal-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.goal-chip {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 12px 14px; background: rgba(255,255,255,0.025);
  border: 1px solid var(--card-border, rgba(255,255,255,0.10));
  border-radius: 12px; cursor: pointer; transition: all 0.15s;
  text-align: left; font-family: inherit;
}
.goal-chip:hover { border-color: rgba(167,139,250,0.35); background: rgba(167,139,250,0.04); }
.goal-chip.selected { border-color: rgba(167,139,250,0.55); background: rgba(167,139,250,0.08); }
.goal-chip .gc-icon { flex-shrink: 0; width: 28px; height: 28px; border-radius: 8px; background: rgba(255,255,255,0.05); display: flex; align-items: center; justify-content: center; color: var(--text-bright); }
.goal-chip.selected .gc-icon { background: rgba(167,139,250,0.12); color: #c4b5d8; }
.goal-chip .gc-label { display: block; font-size: 13px; font-weight: 500; color: var(--text-primary); margin-bottom: 2px; }
.goal-chip .gc-sub { display: block; font-size: 11px; color: var(--text-tertiary); }
```

The `+ Add your own` custom row in `Step3Goal` should remain. Make it look like an outline chip in the same 2-column grid spanning both columns.

### A15.6 Snapshot live summary card is wrong color and shape

**Mockup** (`onboarding.html` lines 110 to 128): the `Step2Snapshot` live recap card has:
- Magenta-tinted background `rgba(167,139,250,0.05)` with magenta border `rgba(167,139,250,0.22)`.
- Three rows + a bold total row separated by a top border.
- Net value in larger 16px magenta type.

**Shipped**: confirm the JSX uses class `.snap-summary` and that the CSS exists. If `.snap-summary` styling is missing or generic, drop in:

```css
.snap-summary {
  margin-top: 8px; padding: 16px 18px;
  background: rgba(167,139,250,0.05);
  border: 1px solid rgba(167,139,250,0.22);
  border-radius: 12px;
}
.snap-summary .row { display: flex; justify-content: space-between; align-items: baseline; padding: 6px 0; font-size: 13px; color: var(--text-secondary); }
.snap-summary .row.total { border-top: 1px solid rgba(167,139,250,0.20); padding-top: 12px; margin-top: 6px; color: var(--text-bright); font-weight: 500; }
.snap-summary .v { font-weight: 500; }
.snap-summary .v.pos { color: #5eead4; }
.snap-summary .v.neg { color: #f87171; }
.snap-summary .v.net { color: #c4b5d8; font-size: 16px; }
```

### A15.7 Step badge has wrong icon style

**Mockup** (`onboarding.html` lines 28 to 39): the numbered circle has a small **lock SVG pip** for required steps and a thin **skip/arrow pip** for skippable steps. The pip overlaps the bottom-right of the circle. For required steps the pip is filled magenta (`#3a2a4d` with magenta border).

**Shipped**: pip uses `IconLock` / `IconArrow`. Verify against the mockup screenshot. The shipped pip is a bit large (18px) and the background is too dark. Use the mockup's `background: var(--card)` not `rgba(10,8,20,0.95)` so it sits on the card surface cleanly.

While you are in there, **delete the optional-state pip arrow** for steps 5–9. The mockup shows no pip for those steps when they are pre-unlock; only after unlock do they get the skip pip. Today the shipped code paints the arrow pip on every non-required step which is too noisy.

### A15.8 The onboarding page is missing the site nav

**Mockup** (`onboarding.html` lines 213 to 224): the page renders inside the standard site shell with the `Setup | Preview` horizontal nav (Onboarding tab active in magenta, Dashboard/Transactions/401k shown as teal preview tabs).

**Shipped**: `MoneyFlowOnboardingV2.jsx` renders to a bare div. No `MoneyLayout`, no nav. The user enters onboarding and loses all wayfinding.

**Decision**: Onboarding should render inside `MoneyLayout` **but with a special onboarding-mode nav** that hides the data tabs (Goals, Master Plan, etc.) and shows just `Setup` and `Preview` groups. Build it.

**Fix — Option A (recommended)**: Add an `onboardingMode` prop to `MoneyLayout`. When true, override the tab arrays:

```jsx
// MoneyLayout.jsx
const ONBOARDING_SETUP_TABS = [
  { label: 'Onboarding', path: '/money-flow/onboarding' },
]
const ONBOARDING_PREVIEW_TABS = [
  { label: 'Dashboard',    path: '/money-flow' },
  { label: 'Transactions', path: '/money-flow/transactions' },
  { label: '401k Advisor', path: '/money-flow/401k' },
]

export default function MoneyLayout({ children, rightRail, onboardingMode }) {
  const coreTabs     = onboardingMode ? ONBOARDING_SETUP_TABS   : CORE_TABS
  const optionalTabs = onboardingMode ? ONBOARDING_PREVIEW_TABS : OPTIONAL_TABS
  const coreLabel    = onboardingMode ? 'Setup'                 : null
  const optionalLabel= onboardingMode ? 'Preview'               : null
  ...
}
```

Then wrap `MoneyFlowOnboardingV2`'s return in `<MoneyLayout onboardingMode>`. The user keeps wayfinding and can preview the dashboard before finishing.

### A15.9 Continue button arrow direction is missing

**Mockup** uses `Continue →` and `← Back` with arrow glyphs. **Shipped**: just `Continue`. Add the arrows. Use Lucide `ArrowRight` and `ArrowLeft` icons inside the button, not Unicode characters, so styling is consistent:

```jsx
<button className="btn btn-primary" onClick={onContinue}>
  Continue <ArrowRight size={14} strokeWidth={2} />
</button>
```

### A15.10 Step-specific copy must match the mockup voice

These exact strings come from the mockup. Use them verbatim:

| Step | Eyebrow            | Title                                                          | Subtitle                                                                                                                          | Step meta              |
| ---- | ------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 1    | Step 1 of 9        | Hey. What should we call you?                                  | Just a first name. We use it to make the dashboard feel a little less robotic.                                                    | Takes 5 seconds        |
| 2    | Step 2 of 9        | A quick money snapshot                                         | Slide three numbers. They never leave your device, and you can refine them later.                                                 | Slide. Don't type.     |
| 3    | Step 3 of 9        | What's the one thing you want Money Flow to help with?         | Pick a primary goal. We use it to prioritize what shows up on your dashboard.                                                     | (none)                 |
| 4    | Step 4 of 9        | Income                                                         | One paycheck source unlocks your dashboard. You can add more later in settings.                                                   | Saves automatically    |
| 5    | Step 5 of 9        | Recurring bills (optional)                                     | Rent, utilities, subscriptions. Add what you remember. Skip and import a statement later if it's easier.                          | Skip if you want       |
| 6    | Step 6 of 9        | Debts (optional)                                               | Credit cards, loans, student debt. The Master Plan uses these to pace payoff.                                                     | Skip if you want       |
| 7    | Step 7 of 9        | Retirement (optional)                                          | 401k or IRA. Pull from a recent statement, or skip and we'll prompt later.                                                        | Skip if you want       |
| 8    | Step 8 of 9        | Notifications (optional)                                       | Choose where you want nudges and how often. Quiet hours are respected.                                                            | Change anytime         |
| 9    | Step 9 of 9        | You're set up.                                                 | Your dashboard is ready. Anything you skipped lives in settings.                                                                  | (none, just `Open dashboard →`) |

Double-check the current shipped strings and replace any that differ. The voice is short, plain, no em dashes, no emojis. Period after each sentence.

### A15.11 Acceptance criteria

Open the mockup at `onboarding.html` and the running app side by side. The two must match on every step for:

1. Sticky pill progress rail with `Setup` left, gradient track, `X of N` right.
2. Page intro header on step 1 only.
3. Eyebrow row with `Step N of 9` text and a `Required` (magenta) or `Skippable` (muted) badge.
4. Action row with **top border**, Back on left, step-meta + Continue on right. Skip-able steps also show `Skip for now`.
5. Step 3 goal chips in a 2-column grid with icon + label + subline.
6. Step 2 live snapshot card in magenta tint with 3 rows + total.
7. Step badges show a magenta lock pip for required, no pip for skippable (until unlocked).
8. Continue button has a `→` arrow icon (Lucide), Back has a `←` arrow icon.
9. Page renders inside `MoneyLayout` in onboarding mode showing `Setup | Preview` tabs.
10. All copy matches the table above verbatim.

Run this in DevTools after the fix lands and the test list should all evaluate `true`:
```js
// Quick sanity checks
!!document.querySelector('.onb-progress-rail .rail-track')   // pill rail present
!!document.querySelector('.onb-eyebrow .badge.req')           // required badge present
!!document.querySelector('.onb-actions .btn-ghost')           // back button present
document.querySelectorAll('.goal-chip .gc-icon').length === 6 // 6 goal chips have icons
```

When these pass, the onboarding design is at parity.

---

## Section B. Things you got right (do not break these)

- Horizontal `.site-nav` in `MoneyLayout.jsx` matches the mockup contract.
- Core (magenta) vs Optional (teal) tab tinting with the `::after` underline is correct.
- `.btn-primary` is repainted to plum and applied to onboarding CTAs.
- Two-column dashboard with right rail layout matches the spec.

---

## Section C. Acceptance criteria for the redo

A user opening `/money-flow` should see:

1. Horizontal nav with Money Flow brand on the left, Core then Optional groups, sticky on scroll.
2. Master Plan card with a thin 4px teal-to-plum gradient progress bar, no flat green slab.
3. **Smooth area chart** with a visible single line (not a blob), gradient filling fading to transparent at the bottom, no glow, no outer shadow.
4. **Six-month overview** with **flat-topped** bars, teal for Income, soft plum for Bills, no orange or yellow.
5. **Allocation this month** bar with magenta, plum, teal segments. Flat caps (2px radius, not pill-shaped).
6. Right rail shows `+ Quick log` magenta button on top, `Plan next week` neutral below.
7. Every card has a `(i)` info tip in the top-right of its header.
8. Quick log modal opens with a slider for amount, chip row for category, autocomplete merchant input.
9. No `text-white\b`, `text-white/85`, or `text-white/90` outside of the four allowed surfaces (`.money`, page H1, card titles, modal H2).
10. No `feGaussianBlur`, no `filter: blur` on any chart, no `boxShadow` on any data card.

Run this grep before opening a PR. It must return zero hits from any file in `src/components/moneyFlow/` or `src/views/moneyFlow/`:

```bash
git grep -nE 'feGaussianBlur|filter:.*blur|boxShadow.*rgba|radius=\[[1-9]|#fb923c|Log Spend|Log spend' src/components/moneyFlow/ src/views/moneyFlow/
```

If any line shows up, the violation is still there. Fix it before pushing.

---

## Section D. File touch list

Required edits:

- `src/index.css` — add `--text-*` tokens, `.mf-card`, `.mf-card--gradient-border`, `.mf-tooltip`.
- `src/components/moneyFlow/SmoothFlowChart.jsx` — full rewrite per A1.
- `src/components/moneyFlow/QuickActions.jsx` — full rewrite per A4.
- `src/components/moneyFlow/MasterPlanHero.jsx` — progress bar per A5.
- `src/components/moneyFlow/WalletRail.jsx` — drop `boxShadow`, add gradient border class.
- `src/components/moneyFlow/MoneyFlowChart.jsx` — drop `boxShadow`, drop `radius`.
- `src/components/moneyFlow/InfoTip.jsx` — new file per A8.
- `src/components/moneyFlow/PageHeader.jsx` — new file per A12. Used by every Money Flow page.
- Extend `SmoothFlowChart` props per A11 (`periods`, `legend`, `callouts`).
- `src/views/moneyFlow/MoneyFlowLanding.jsx`
  - **Restructure the main return to match the mockup per A11.** This is the biggest change. Drop the giant `LEFT TO SPEND $1,323` block.
  - Add `<PageHeader />` at the top per A12.
  - line 60 modal title to `Quick log`
  - lines 429 to 465 bars defs + flat tops
  - lines 698 to 702 allocation colors
  - line 712 borderRadius 2
  - global token replacement
  - add `<InfoTip />` to each section header
  - rewrite `LogSpendModal` per A9
- `src/views/moneyFlow/MoneyTransactionsLanding.jsx`, `MoneyGoalsLanding.jsx`, `Money401kLanding.jsx`, `MoneyDebtLanding.jsx` — add `<PageHeader />` per A12.
- `src/views/moneyFlow/MoneyFlowPlanWeek.jsx` — drop `boxShadow`.
- `src/views/moneyFlow/MoneyDebtLanding.jsx` — drop `boxShadow`.
- `src/views/moneyFlow/MasterPlanView.jsx` — drop `boxShadow`.
- `src/views/moneyFlow/MoneyFlowOnboarding.jsx` — delete file if routes are pointed at V2. Otherwise replace `boxShadow`.

Optional, recommended:

- Sweep all `text-white/*` opacity classes in `src/components/moneyFlow/` to use the new token vars.

When you are done, post **three** screenshots at 1440 wide, all overlayed on top of the mockup for direct visual diff:

1. `/money-flow` Dashboard — must match `money-flow-v4-mockups/dashboard.html` element for element (header, hero with period switcher + legend + callouts, allocation + 6-month row, right rail).
2. `/money-flow/transactions` — page header with title and gear visible.
3. Quick log modal open over the dashboard — slider, chip row, autocomplete merchant.

If the dashboard hero still shows a giant `LEFT TO SPEND` number, the redo is not done.

---

# Section E: Sayvings functionality to port into Money Flow

Source repo: `github.com/thetwinnovators/Sayvings`. **Ignore Sayvings' visual design** (light mode, teal, DM Sans). Port only the working logic listed below into Money Flow, keeping FlowAgent's dark purple/teal glassmorphic shell.

## E1. Port the entire `lib/storage.ts` math layer

Copy these pure functions into `src/views/moneyFlow/lib/mfMath.ts` (rename file to `mfMath` so it does not collide with FlowAgent's `storage`). They take plain typed inputs — zero coupling to Sayvings' LocalStorage layer. Wire them to read from `useStore.moneyFlowSpendLog`, `moneyFlowDebts`, `moneyFlowGoals`, `moneyFlowBills`, `moneyFlowRetirement` instead.

| Function | Use in Money Flow |
|---|---|
| `computeNetWorth(data)` | Master Plan header, dashboard right rail KPI |
| `computeTotalDebt(debts)` | Debt page (was blank) and dashboard summary |
| `computeMonthlyDebtPayments(debts)` | Master Plan affordability check |
| `computeBudgetTotals(categories)` | Budget page (was blank) |
| `computeDebtFreeMonths(debts, extraPayment)` | Master Plan, Debt page payoff date |
| `computeGoalMonths(goal)` | Goals widget, dashboard right rail |
| `formatCurrency(amount, compact)` | All `$` rendering. Replace ad-hoc `Intl.NumberFormat` calls |
| `formatMonths(months)` | "Debt free in 14mo", "2yr 3mo" |
| `getDaysUntil(dayOfMonth)` | Calendar page (was blank), upcoming bills |
| `updateStreak(profile)` | Daily-check-in streak in right rail |
| `allocateWindfall(amount, data)` | Quick log "I got a bonus" path, Money Flow AI advisor |

Acceptance: a unit test file `mfMath.spec.ts` proves each function against the Sayvings reference inputs (we can grab their test fixtures from the same file).

## E2. Port `runPayoffSimulation` for the Debt page

`pages/Debt.tsx` L33-90 has a real avalanche / snowball / hybrid simulator that returns `{ months, schedule, totalInterest }`. Copy verbatim into `src/views/moneyFlow/lib/debtSim.ts`. Wire it to:

- The Master Plan "Debt free in X" KPI (use `months`)
- A new `/money-flow/debt` page (replace the ComingSoonCard stub from A13)
- The Quick log windfall flow ("apply $500 windfall → what changes")

Keep the **strategy switch** (Avalanche / Snowball / Hybrid). Drop the emoji icons; use Lucide `Zap` / `Snowflake` / `Scale` instead.

## E3. Port `futureValue` + `calcReplacement` for 401k Advisor

`pages/Retirement.tsx` L19-30:

```ts
function futureValue(monthlyContrib, currentBalance, years, annualRate) { ... }
function calcReplacement(retirementBalance, withdrawalRate = 0.04) { ... }
```

Copy into `src/views/moneyFlow/lib/retirementMath.ts`. Wire to `/money-flow/401k-advisor` page (currently blank per the user's "These pages are blank" report). Use these as the engine behind:

- Projected balance at age 65
- Monthly replacement income at the 4% rule
- "If you contribute $X more per month" what-if slider

## E4. Port the rule-based chat engine for FlowAI Money Flow

`lib/chatEngine.ts` (502 lines) is a fully deterministic, no-LLM intent classifier with 17 intents (GREETING, DEBT_ADVICE, BUDGET_STATUS, WINDFALL_ADVICE, EMERGENCY_EXPENSE, RETIREMENT_ADVICE, NET_WORTH, WHAT_IF, etc.) and a `parseAmount` regex that handles "$5,000", "five hundred", "1.2k", etc.

**Use case in Money Flow:** the AskFlowAI pill on the Money Flow dashboard (`AskFlowAIPill.jsx`). Today it just opens generic FlowAI chat. Wire a **Money-Flow-scoped fast path** that:

1. Runs `detectIntent(message, lastIntent)` first.
2. If intent is recognized AND confidence ≥ 1, run the local deterministic response (no LLM round-trip, no spinner) using current `useStore` data.
3. If intent is `FALLBACK`, route to the existing FlowAI LLM path.

This gives instant answers for the 80% common queries ("how am I doing", "what if I pay $200 extra", "I got a $1000 bonus") and saves on FlowAI token cost.

Copy `chatEngine.ts` to `src/views/moneyFlow/lib/mfChatEngine.ts`. Strip the `chatHistory` write-back (FlowAgent already persists chat).

## E5. Port the bill calendar logic

`pages/Calendar.tsx` L21-79:

- `buildCalendarDays(year, month)` returns a 6×7 grid with padding for prev/next month days.
- `billsOnDay(day)` filter for the heatmap dots.
- `addBill` / `removeBill` flow.

Wire to `/money-flow/calendar` (currently blank). Storage location: `useStore.moneyFlowBills`. Render dots inside each day cell using **plum** for upcoming, **teal** for paid, **danger plum (`#f87171`)** for overdue. No orange. No yellow.

## E6. Port the budget category model

`pages/Budget.tsx` uses a typed `BudgetCategory { id, name, budgeted, spent, color, type }` with `'fixed' | 'variable' | 'savings'` types. The `computeBudgetTotals` helper returns `{ totalBudgeted, totalSpent, remaining }`.

Wire to `/money-flow/budget` (currently blank). Reuse the Quick log entry → category mapping so logged spend decrements the right category's `spent`.

## E7. Port the goal model and `GoalArc` SVG

The `Goal` interface (`storage.ts` L27-37) has `{ id, name, icon, targetAmount, currentAmount, monthlyContribution, targetDate }`. The `GoalArc` SVG component (Onboarding.tsx top of file) draws a 240° arc gauge with track + gradient stroke.

Reuse `Goal` interface as `useStore.moneyFlowGoals[]`. Reuse `GoalArc` in the Money Flow right rail and on the Master Plan — but swap the teal-only gradient for a **teal → plum** gradient matching brand palette.

## E8. Vendor in the shadcn primitives we actually need

From `client/src/components/ui/`, copy ONLY these into `src/components/ui/`:

- `slider.tsx` — needed for Quick log amount (A9)
- `command.tsx` + `popover.tsx` — needed for merchant autocomplete (A9)
- `dialog.tsx` — needed for Quick log modal
- `tabs.tsx` — needed for MoneyLayout Setup | Preview onboarding mode (A15.8)
- `progress.tsx` — needed for onboarding pill rail (A15.1) and Master Plan progress (A5)
- `tooltip.tsx` — needed for `(i)` InfoTip (A8)
- `select.tsx`, `radio-group.tsx`, `switch.tsx` — needed for Money Flow Settings page

**Skip** `accordion`, `breadcrumb`, `carousel`, `drawer`, `sidebar`, `pagination`, `menubar`, `navigation-menu`, `resizable`, `input-otp`, `hover-card`, `aspect-ratio`, `context-menu`, `toggle*`, `chart` (FlowAgent has its own Recharts), and anything else not on the list above. We don't need 47 components; we need 9.

After vendoring, **rewrite the CSS variables** at the top of each ported component to read FlowAgent's dark tokens (`--surface-1-dark`, `--text-primary`, etc.), not Sayvings' light tokens.

## E9. Things to NOT port

- **`index.css` theme tokens.** Sayvings is light mode with teal-only. Money Flow is dark glassmorphic. Hard skip.
- **DM Sans / DM Mono fonts.** Money Flow stays on its current stack with Space Grotesk for `.money`.
- **Wouter routing.** FlowAgent uses React Router. Do not swap.
- **Express + Drizzle backend.** Money Flow uses FlowAgent's Zustand store, no server.
- **Chat-style "Finn" onboarding (`pages/Onboarding.tsx` 1077 lines).** Do **not** retrofit this into Money Flow. The Money Flow onboarding is a step/progress-rail flow per A15. The Finn chat UX is fundamentally different and would violate the mockup. Cherry-pick `GoalArc` and `parseAmount` from this file only.
- **`updateStreak` daily check-in copy** — port the function but rewrite the user-facing strings to match Money Flow voice ("Day 5 of staying on track" not "🔥 5 day streak!").
- **Emoji icons everywhere** in Sayvings. Replace every emoji with a Lucide icon (already a banned-emoji rule in the standing brief).

## E10. File touch list for Section E

New files to create in FM-AI:

- `src/views/moneyFlow/lib/mfMath.ts` — ported from `storage.ts` L147-275
- `src/views/moneyFlow/lib/debtSim.ts` — ported from `Debt.tsx` L33-90
- `src/views/moneyFlow/lib/retirementMath.ts` — ported from `Retirement.tsx` L19-30
- `src/views/moneyFlow/lib/mfChatEngine.ts` — ported from `chatEngine.ts`
- `src/views/moneyFlow/lib/calendarUtils.ts` — ported `buildCalendarDays` + `getDaysUntil`
- `src/views/moneyFlow/components/GoalArc.jsx` — ported SVG, gradient swapped to teal→plum
- `src/components/ui/{slider,command,popover,dialog,tabs,progress,tooltip,select,radio-group,switch}.tsx` — vendored shadcn

Files to edit:

- `src/components/moneyFlow/AskFlowAIPill.jsx` — route through `mfChatEngine.detectIntent` first
- `src/views/moneyFlow/MoneyFlowLanding.jsx` — replace ad-hoc currency formatting with `formatCurrency`
- `src/views/moneyFlow/MoneyMasterPlan.jsx` — wire `computeDebtFreeMonths`, `computeGoalMonths`
- `src/views/moneyFlow/MoneyBudget.jsx` (new, replaces ComingSoonCard) — use `computeBudgetTotals`
- `src/views/moneyFlow/MoneyDebt.jsx` (new) — use `runPayoffSimulation`
- `src/views/moneyFlow/Money401k.jsx` (new) — use `futureValue` + `calcReplacement`
- `src/views/moneyFlow/MoneyCalendar.jsx` (new) — use `buildCalendarDays`
- `src/store/useStore.js` — add `moneyFlowDebts`, `moneyFlowGoals`, `moneyFlowBills`, `moneyFlowRetirement`, `moneyFlowBudgetCategories`, `moneyFlowProfile.streak/lastActiveDate`

## E11. Acceptance criteria for Section E

- Running `npm run dev` and visiting `/money-flow/debt`, `/money-flow/401k-advisor`, `/money-flow/calendar`, `/money-flow/budget` shows real working pages, not ComingSoonCard.
- Quick log with amount "1.2k" or "twelve hundred" parses to 1200 via `parseAmount`.
- Asking the AskFlowAI pill "how am I doing" returns a deterministic answer in under 50ms (no LLM round-trip).
- Master Plan "Debt free in" KPI matches `computeDebtFreeMonths` for the seeded debts.
- Adding a $500 windfall in the chat returns the allocator breakdown (emergency fund → high APR debt → goals).
- All currency renders go through `formatCurrency`. Zero raw `${amount.toFixed(2)}` strings remain in Money Flow views.

---

# Section F: Money Flow as Personal Financial Coach + Advisor (full audit)

> Premise: **Design language stays exactly as specified in A1-A15.** Functionality leaps to what Sayvings does and beyond. Money Flow becomes the user's financial coach — proactive, scenario-aware, and reactive to actual standing. The Daily Plan becomes a **Monthly Plan** that adapts each month based on what changed.

## F0. Audited inventory (what exists now, what is real vs stub)

Source of truth: `gh repo clone FM-AI` at commit `ee9c97c` plus `view` of every file under `src/views/moneyFlow/` and `src/views/money/`.

| Route | View file | Lines | State | Notes |
|---|---|---|---|---|
| `/money-flow` | `MoneyOverview.jsx` → `MoneyFlowLanding.jsx` | 21 / 797 | Real | Dashboard. Quick log handleSubmit is empty (A14.1). |
| `/money-flow/onboarding` | `MoneyFlowOnboardingV2.jsx` | 1285 | Real | Steps 1-9 wired. **`generateAdvisorPlan` already exists** (L964-1060) and seeds `moneyFlowAdvisorPlan`. Missing mockup chrome (A15). |
| `/money-flow/transactions` | `MoneyTransactionsLanding.jsx` | 822 | Real but broken | Uses `SAMPLE_TRANSACTIONS` hardcode at L19, L688, L785, L810. Ignores `moneyFlowSpendLog` (A14.2). |
| `/money-flow/plan` | `MasterPlanView.jsx` | 352 | Real | Plan items grouped by kind, item drawer, status mutations through `updateMoneyFlowPlanItem`. |
| `/money-flow/plan/history` | `PlanHistoryView.jsx` | 251 | Real | History of replans. |
| `/money-flow/checkin` | `MonthlyCheckIn.jsx` | 417 | Real | Already monthly cadence (good — matches user direction). |
| `/money-flow/plan-week` | `MoneyFlowPlanWeek.jsx` | 489 | Real but misaligned | Weekly sliders. **Rename to monthly per user direction**. |
| `/money-flow/goals` | `MoneyGoalsLanding.jsx` | 188 | Real | Goals list with chart. |
| `/money-flow/goals/new` | `GoalPlannerWizard.jsx` | 876 | Real | Multi-step goal builder. |
| `/money-flow/goals/:id` | `MoneyGoalDetail.jsx` | 228 | Real | Per-goal drill-in. |
| `/money-flow/debt` | `MoneyDebtLanding.jsx` | 412 | Real | Avalanche + snowball comparison via `src/lib/moneyFlow/debtStrategies.js`. |
| `/money-flow/401k` | `Money401kLanding.jsx` | 229 | Real | `fvAnnuity` projection, one chart. Missing what-if slider. |
| `/money-flow/budget` | `MoneyBudgetLanding.jsx` | **26** | **STUB** | ComingSoonCard only. |
| `/money-flow/expenses` | `MoneyExpensesLanding.jsx` | **26** | **STUB** | ComingSoonCard only. |
| `/money-flow/calendar` | `MoneyCalendarLanding.jsx` | **26** | **STUB** | ComingSoonCard only. |
| `/money-flow/invest` | `MoneyInvestLanding.jsx` | **26** | **STUB** | ComingSoonCard only. |
| `/money-flow/property` | `MoneyPropertyLanding.jsx` | **26** | **STUB** | ComingSoonCard only. |
| `/money-flow/settings` | `MoneyFlowSettings.jsx` | 30 | Thin wrapper | Delegates to `MoneyFlowSettingsPanel`. |
| `/money-flow/*` | `MoneyFlowNotFound.jsx` | 21 | Real | Catch-all. |

**Critical disconnect:** five primary nav tabs are 26-line ComingSoonCards. The user clicks Budget → blank. Clicks Expenses → blank. The product is 60% non-functional today.

## F1. Onboarding (Steps 1-9) — coach-ready audit

What's already wired (good):
- Step1 captures `firstName`.
- Step2 captures monthly take-home, fixed bills, variable spend.
- Step3 captures `primaryGoal` (paycheck-to-paycheck, save_house, retire, pay_off_debt, build_savings, invest).
- Step4 captures income source + pay frequency.
- Step5 captures recurring bills array `[{name, amount, dueDay, category}]`.
- Step6 captures debts array `[{lender, type, balance, apr, minPayment}]`.
- Step7 captures retirement profile `{accountType, contributionRatePercent, employerMatchPercent, currentBalance, age}`.
- Step8 captures notification prefs.
- Step9 calls `generateAdvisorPlan(onboarding)` which produces a real prioritized plan with 8 items.

What's missing for the coach pivot:
1. **F1.1 Risk profile.** Add a Step 2.5 (skippable, marked **Optional**) collecting risk tolerance (conservative / moderate / aggressive) via a single slider with a Lucide icon row. Drives investment recommendations and the Property mortgage payoff vs invest trade-off.
2. **F1.2 Dependents and age.** Step 7 already has age. Add `dependentsCount` (0/1/2/3+). Drives emergency fund target (3 months single → 6 months with dependents).
3. **F1.3 Housing status.** Step 5 lumps rent/mortgage in "recurring bills". Add explicit Step 5b: housing status (renter / owner with mortgage / owner outright / living with family). Drives Property page and the home-equity build-vs-invest scenario.
4. **F1.4 Insurance gaps.** New skippable step: do you have health, auto, renter/home, and term life? One row of 4 toggles. Drives a coach warning ("you have a kid and no term life — let's fix that") on dashboard.
5. **F1.5 Net cash on hand.** Step 2 captures income and outflows but not **cash in checking + savings today**. Add this to Step 2 — required, single number. Without it, "Build a 3-month emergency fund" item can't show progress.
6. **F1.6 Pre-existing savings goal seed.** If Step 3 picks `save_house`, prompt for target ($50k / $100k / custom) and target date. Today Step 3 only captures the category — `GoalPlannerWizard` is a separate flow the user has to find later. Seed one goal automatically at completion.
7. **F1.7 Persist mode flag.** Add `onboarding.mode = 'minimal' | 'detailed'` toggle on Step 1. Minimal = required fields only, ~3 minutes. Detailed = all skippable steps, ~8 minutes. Sayvings does the chat firehose; we do the choice.

Acceptance: after onboarding, the store has enough data to render every page meaningfully — no blank states.

## F2. Dashboard (`MoneyFlowLanding.jsx`) — coach surface

Current 797-line file renders chart + KPIs + Quick log. Coach add-ons:

1. **F2.1 Coach panel (top of right rail).** New `CoachPanel.jsx`. Shows up to 3 items:
   - **Today's headline** (one sentence from `coachEngine`: "You can finish your emergency fund 4 months faster if you redirect the Hulu+Netflix $24 to savings.")
   - **One-tap action** ("Cancel Hulu, redirect to Emergency Fund") that opens the Scenario Tester pre-filled.
   - **Streak chip** ("On plan 12 days").
2. **F2.2 Replace LEFT TO SPEND with `Coach Health Ring`.** A radial gauge 0-100 driven by `computeCoachScore(state)`. The big number is the score. Tap → opens drill-down: 4 sub-scores (Spending discipline, Savings rate, Debt trajectory, Emergency cushion).
3. **F2.3 What's changed since last month.** Below the hero. Three deltas vs prior month: spend delta, net-worth delta, savings-rate delta. Lucide trending-up / trending-down icons. No yellow.
4. **F2.4 Live scenario tester pill.** Next to AskFlowAI pill: "Run a scenario →". Opens the universal `ScenarioTester` modal (F8).

## F3. Quick log — frictionless real

Current handleSubmit at L50-53 of `MoneyFlowLanding.jsx` is **empty**. Fix per A14.1 PLUS:

1. **F3.1 Slider + chip row + autocomplete merchant** per A9.
2. **F3.2 Coach reaction.** After save, if amount > 1.5× the 90-day median for that category, show a one-line coach response in the toast: "That's 2.3× your usual Groceries. Want to look at the trend?" with a chip → opens Expenses page filtered to Groceries.
3. **F3.3 Voice quick log.** Mic button in modal header. Pipes through existing Eleven Labs / FlowAgent voice stack. "Twenty bucks for coffee at Starbucks" → fills amount=20, category=Coffee, merchant=Starbucks.
4. **F3.4 Receipt OCR.** Camera button. Pipes through the **vision pipeline already in the repo** (FlowAgent-Vision-Pipeline-Spec from prior turn). Extracts amount, merchant, date.

## F4. Transactions (`MoneyTransactionsLanding.jsx`) — wire to real spendLog

1. **F4.1** Replace `SAMPLE_TRANSACTIONS` with `moneyFlowSpendLog` (A14.2). Remove all 4 references.
2. **F4.2 Recurring detector.** New function in `mfMath.ts`: `detectRecurring(transactions, opts)` — groups by merchant + amount tolerance, returns `{merchant, avgAmount, cadence: 'weekly'|'monthly'|'annual', confidence}`. Surface a banner: "We found 7 recurring charges totaling $284/mo. Review →" → opens Calendar page.
3. **F4.3 Anomaly chip on each row.** If a transaction is > 2× the 90-day median for its category, render a small plum `(!)` chip with tooltip "2.4× your usual".
4. **F4.4 Bulk tag.** Multi-select rows → assign tag. Tags become Budget category source.

## F5. Master Plan (`MasterPlanView.jsx`) — already 80% there

Current file groups items by kind, has a drawer, supports replan. Coach add-ons:

1. **F5.1 "Why this item" explainer.** Each item has a Lucide `Info` button → InfoTip popover explaining the math behind the item ("Building 3 months at $4,200/mo means $12,600 in cash. You have $3,100. The $9,500 gap is what drives the priority.")
2. **F5.2 Confidence chip per item.** Coach calculates probability the item completes on time given current trajectory. High / Medium / Low. Tap → opens scenario tester to find what would move it to High.
3. **F5.3 Auto-replan trigger.** When the monthly check-in completes (F6), if any item slipped > 30 days behind expected, surface ProposedReplanModal automatically.

## F6. Monthly Check-In (`MonthlyCheckIn.jsx`) — already monthly (good)

The file is **already named `MonthlyCheckIn`** and lives at `/money-flow/checkin`. Aligns with user direction ("daily plan/checklist can be a monthly plan checklist"). Add:

1. **F6.1 First-of-month auto-prompt.** On dashboard load, if `Date()` is between the 1st and 5th of the month and `lastCheckIn` < this month, render a teal-bordered banner "It's monthly check-in time. 2 minutes →".
2. **F6.2 Inputs vs auto-pull.** Today the check-in asks the user for monthly income, fixed, variable, savings. Most should auto-pull from `moneyFlowSpendLog` for the prior month. The user only confirms / overrides.
3. **F6.3 Coach plan diff.** After check-in, render a "what changed" panel: items that moved priority, items completed, items added. Side-by-side old vs new dollar deltas.

## F7. Plan-Week → rename to Plan-Month (`MoneyFlowPlanWeek.jsx`)

User direction: **monthly, not daily, not weekly**. Today this page is weekly sliders. Action:

1. **F7.1** Rename file → `MoneyFlowPlanMonth.jsx`. Update route to `/money-flow/plan-month` (keep redirect from `/plan-week` for 1 release).
2. **F7.2 Sliders model monthly amounts.** Multiply each weekly value by 4.33 (or just use direct monthly inputs).
3. **F7.3 Live coach math.** Each slider movement updates 3 deltas:
   - Months to emergency fund (down by X)
   - Debt-free date (earlier by X)
   - 10-year compound impact (delta on projected balance at age 65)
4. **F7.4 Apply for next month.** Button persists the new bucket values into `moneyFlowBuckets[YYYY-MM+1]`. Locks in until edited again.

## F8. Universal Scenario Tester (new) — `ScenarioTester.jsx`

The user called these out as helpful. Build one universal modal accessible from dashboard pill, Master Plan items, Debt, 401k, Goals, Property.

1. **F8.1 Scenario types** (radio at top):
   - **Windfall** — "I got $X. Where does it go?"
   - **Income change** — "I got a raise / lost income of $X/mo."
   - **Spending cut** — "What if I cut $X/mo from category Y?"
   - **Extra debt payment** — "$X/mo extra to debt."
   - **Extra savings** — "$X/mo more to goal Y."
   - **Big purchase** — "Buy $X thing now or save first?"
   - **Job change** — "New job $X/year, location Y."
2. **F8.2 Engine.** New `src/views/moneyFlow/lib/scenarioEngine.js`. Each scenario type → pure function that takes `{state, params}` and returns `{summary, deltas, monthByMonth, recommendation}`.
3. **F8.3 Output.** Three sections:
   - **Headline:** "Cutting Dining by $200/mo gets you to your debt-free date 7 months sooner and saves $1,340 in interest."
   - **Comparison chart:** Baseline trajectory vs scenario trajectory, area chart, 5-year horizon. Use existing `SmoothFlowChart` with fade-to-transparent gradient (A1).
   - **Apply button:** "Make this my plan" → updates Master Plan items, persists scenario as `lastAppliedScenario` for undo.
4. **F8.4 Save scenarios.** Sidebar list of saved scenarios. Compare A vs B.

## F9. Budget (replace 26-line stub)

Port from Sayvings `pages/Budget.tsx` (392 lines). Adapt:

1. **F9.1 Data model.** `moneyFlowBudgetCategories: [{ id, name, type: 'fixed'|'variable'|'savings', budgeted, spent, color, alertAt }]`. Seed defaults from onboarding bills + variable spend split into Groceries / Dining / Transport / Entertainment / Subscriptions / Other.
2. **F9.2 Auto-suggest caps.** Button "Suggest caps from my last 3 months" → reads `moneyFlowSpendLog`, computes per-category median, sets `budgeted` to median × 1.1.
3. **F9.3 Live pacing.** For each category render the pace pill: Under (teal), On track (plum), Over (danger). Computed as `spent / budgeted` vs `daysElapsed / daysInMonth`.
4. **F9.4 Coach hook.** If any category is > 110% of cap by day 20, the coach surface a one-tap action: "Dining is at 124% of cap with 10 days left. Cap remaining $0 transfers automatically?"

## F10. Expenses (replace 26-line stub)

1. **F10.1 Group views.** Tabs: by Category / by Merchant / by Tag. Each list is a row with category icon (Lucide), merchant, amount, date, anomaly chip (F4.3).
2. **F10.2 Search and filter bar.** Date range, amount range, category multi-select, free text.
3. **F10.3 Recurring panel.** Top of page: results of `detectRecurring` (F4.2). Each row → toggle "Track as bill" → seeds Calendar.
4. **F10.4 Receipt thumbnails.** If `vision.receiptUrl` exists on the transaction, show a 32×32 thumb. Tap → fullscreen.

## F11. Calendar (replace 26-line stub)

Port `pages/Calendar.tsx` (313 lines) + `buildCalendarDays`. Adapt:

1. **F11.1 Month grid (6×7).** Day cells with bill chips (plum), pay-day markers (teal), goal milestones (plum). No yellow, no orange.
2. **F11.2 Week view toggle.** Pill at top: Month / Week. Week shows hours with bill due-by markers.
3. **F11.3 Forward projection.** Slider: "Show next N months". Up to 12. Renders projected paycheck dates and recurring bills forward.
4. **F11.4 Cash-flow line beneath grid.** Shows projected end-of-day cash balance for each future day. Red zones where projected balance dips below $500 (configurable). Coach surfaces: "You're projected to go negative on the 23rd. Want to move the credit card payment to the 27th?"

## F12. 401k Advisor (`Money401kLanding.jsx`) — extend

Current 229 lines has `fvAnnuity` projection. Add per F9.2 / Sayvings parity:

1. **F12.1 What-if sliders.** Three sliders: contribution % (0-25), annual return assumption (4-10%), retirement age (55-70). Live update of projected balance + monthly replacement income (4% rule, F11.3).
2. **F12.2 Match-gap callout.** If `contribPct < matchPct`, show a red-bordered card: "You're leaving $X/year of free money on the table. Bump to Y% to capture it." with one-tap "Show me the impact" → scenario tester pre-filled.
3. **F12.3 Roth vs Traditional.** Side-by-side card if `annualIncome < ROTH_INCOME_LIMIT`. Show 30-year after-tax balance both ways.
4. **F12.4 Catch-up reminder.** If `age >= 50` and `contrib < (limit + catchup)`, surface a teal action card.
5. **F12.5 Stress test.** New "Stress test" button. Models retirement under 3 scenarios: optimistic (10% return), base (7%), pessimistic (4%). Probability of running out by 85 for each.

## F13. Invest (replace 26-line stub) — no Plaid, no Stripe

Per standing brief: no new monthly spend, no Plaid. Manual entry only.

1. **F13.1 Position list.** `moneyFlowInvestPositions: [{ id, ticker, shares, costBasis, accountType, addedAt }]`.
2. **F13.2 Daily price refresh.** Use existing **finance connector** already in `<connectors>`. One scheduled fetch per ticker per day. Cache in store.
3. **F13.3 Allocation rings.** Donut with sector breakdown (port `DonutRing` from Sayvings, swap to teal→plum gradient).
4. **F13.4 Manual price override.** Each position row has an "Override price" pen icon — for private equity / non-public holdings.
5. **F13.5 Coach hook.** If allocation drift > 10% from target (set in onboarding via F1.1 risk profile), surface "Your stocks are 73% of allocation, target is 60%. Rebalance →" → scenario tester showing exact sell amounts.

## F14. Property (replace 26-line stub)

1. **F14.1 Property list.** `moneyFlowProperties: [{ id, address, type: 'primary'|'rental'|'land', purchasePrice, currentValue, mortgageBalance, mortgageAPR, mortgagePayment, mortgageTerm }]`.
2. **F14.2 Equity calc.** `equity = currentValue - mortgageBalance`. Render as a stacked horizontal bar (plum equity, teal mortgage). No orange.
3. **F14.3 Mortgage payoff schedule.** Reuse amortization math. Render schedule table + interest paid lifetime.
4. **F14.4 Extra payment scenario.** "$X extra/mo → payoff date + interest saved" — wired into universal Scenario Tester.
5. **F14.5 Pay down vs invest.** Side-by-side card: "If you have $500/mo extra, pay down mortgage at 6.5% APR or invest at projected 7% return?" Coach picks the better one given user's risk profile + mortgage APR + tax deduction status.
6. **F14.6 Capex projects.** Sub-list of property improvements with cost and date.

## F15. Goals — already solid, add coach overlay

`MoneyGoalsLanding` (188) + `MoneyGoalDetail` (228) + `GoalPlannerWizard` (876) are real. Add:

1. **F15.1 Time-to-goal chip on each row.** From `computeGoalMonths`.
2. **F15.2 Coach reorder.** If user has 3+ goals, coach suggests order: emergency fund → high-APR debt → highest-priority goal. One-tap "Apply coach order" → reorders.
3. **F15.3 Goal-fund-shifter scenario.** Tap any goal → "Pause this and redirect to another?" → opens Scenario Tester with both goals' deltas modeled.
4. **F15.4 Reuse `GoalArc` SVG** from Sayvings Onboarding for goal cards (gradient swapped to teal→plum).

## F16. Debt (`MoneyDebtLanding.jsx`) — extend

Already has avalanche + snowball strategy compare via `lib/moneyFlow/debtStrategies.js`. Add:

1. **F16.1 Hybrid strategy.** Port from Sayvings `runPayoffSimulation` hybrid branch (median-balance-aware). Third StrategyCard with Lucide `Scale` icon.
2. **F16.2 Per-debt avalanche detail.** Tap any debt row → drawer with monthly payment schedule + interest paid lifetime.
3. **F16.3 Consolidation explorer.** "Could a $X balance transfer at Y% APR save me?" — scenario tester pre-filled.
4. **F16.4 Coach hook.** If any card APR > 24%, surface persistent red banner: "[Card name] at 27% APR is bleeding $X/mo in interest. Top priority."

## F17. Settings (`MoneyFlowSettings.jsx`) — extend

Currently delegates to `MoneyFlowSettingsPanel`. Add:

1. **F17.1 Coach voice.** Toggle: Friendly / Direct / Just the facts. Affects all coach copy.
2. **F17.2 Monthly check-in reminder day.** Day of month 1-28.
3. **F17.3 Risk profile.** Edit slider (default from F1.1).
4. **F17.4 Currency** (USD default).
5. **F17.5 Data export.** Button: "Download my data as JSON / CSV."
6. **F17.6 Wipe and restart.** Button (confirm modal).

## F18. Coach engine (the brain) — new

Centralized in `src/views/moneyFlow/lib/coachEngine.js`. Pure functions, deterministic. Wraps everything above.

```js
export function computeCoachScore(state) {
  // 0-100 composite. Returns { score, components: { discipline, savings, debt, cushion } }
}

export function generateHeadline(state) {
  // Returns the single top-priority sentence shown on the dashboard CoachPanel.
  // Ranks across: debt-APR cuts, emergency-fund gaps, subscription bleed, budget overruns, match-gaps.
}

export function generateMonthlyPlan(state) {
  // Returns 4-6 high-leverage actions for the new month.
  // Reads: prior month spend, current balances, debts, goals, retirement, primary goal.
  // Output items have { id, label, category, dollars, why, confidence, action }.
}

export function runScenario(state, scenario) {
  // Dispatches to scenarioEngine.js per type.
}

export function detectChanges(state, prior) {
  // Diff this month vs last. Used by MonthlyCheckIn F6.3.
}

export function suggestAllocation(state, amount) {
  // The Sayvings windfall allocator, generalized. Emergency fund → high-APR debt → match gap → top goal → invest.
}
```

Tests in `coachEngine.spec.js` with seeded fixtures.

## F19. Data model additions to `useStore.js`

```js
// Already exist (do not duplicate):
// moneyFlowOnboarding, moneyFlowAdvisorPlan, moneyFlowSpendLog

// Add:
moneyFlowBudgetCategories: [],          // F9
moneyFlowProperties: [],                 // F14
moneyFlowInvestPositions: [],            // F13
moneyFlowBuckets: {},                    // F7  keyed by YYYY-MM
moneyFlowScenarios: [],                  // F8  saved scenarios
moneyFlowCoachState: {                   // F18
  score: 0,
  lastComputedAt: null,
  history: [],                           // monthly snapshots
  lastHeadline: null,
  voice: 'friendly',
  monthlyReminderDay: 1,
},
moneyFlowRiskProfile: 'moderate',        // F1.1
moneyFlowDependentsCount: 0,             // F1.2
moneyFlowHousingStatus: 'renter',        // F1.3
moneyFlowInsurance: { health: false, auto: false, home: false, life: false },  // F1.4
moneyFlowCashOnHand: 0,                  // F1.5
```

Add matching `setX` and persisted reducers. All persist to localStorage via the existing persist layer.

## F20. File touch list for Section F

**New files:**
- `src/views/moneyFlow/lib/mfMath.ts` (E1)
- `src/views/moneyFlow/lib/debtSim.ts` (E2 + F16.1)
- `src/views/moneyFlow/lib/retirementMath.ts` (E3 + F12)
- `src/views/moneyFlow/lib/mfChatEngine.ts` (E4)
- `src/views/moneyFlow/lib/calendarUtils.ts` (E5 + F11)
- `src/views/moneyFlow/lib/scenarioEngine.js` (F8)
- `src/views/moneyFlow/lib/coachEngine.js` (F18)
- `src/views/moneyFlow/MoneyBudgetLanding.jsx` (replace stub, F9)
- `src/views/moneyFlow/MoneyExpensesLanding.jsx` (replace stub, F10)
- `src/views/moneyFlow/MoneyCalendarLanding.jsx` (replace stub, F11)
- `src/views/moneyFlow/MoneyInvestLanding.jsx` (replace stub, F13)
- `src/views/moneyFlow/MoneyPropertyLanding.jsx` (replace stub, F14)
- `src/views/moneyFlow/MoneyFlowPlanMonth.jsx` (rename from PlanWeek, F7)
- `src/components/moneyFlow/CoachPanel.jsx` (F2.1)
- `src/components/moneyFlow/CoachHealthRing.jsx` (F2.2)
- `src/components/moneyFlow/ScenarioTester.jsx` (F8)
- `src/components/moneyFlow/GoalArc.jsx` (F15.4, ported from Sayvings)

**Edits:**
- `src/views/moneyFlow/MoneyFlowLanding.jsx` (F2 dashboard, F3 quick log)
- `src/views/moneyFlow/MoneyTransactionsLanding.jsx` (F4)
- `src/views/moneyFlow/MasterPlanView.jsx` (F5)
- `src/views/moneyFlow/MonthlyCheckIn.jsx` (F6)
- `src/views/moneyFlow/MoneyGoalsLanding.jsx` (F15)
- `src/views/moneyFlow/MoneyGoalDetail.jsx` (F15)
- `src/views/moneyFlow/MoneyDebtLanding.jsx` (F16)
- `src/views/moneyFlow/Money401kLanding.jsx` (F12)
- `src/views/moneyFlow/MoneyFlowOnboardingV2.jsx` (F1)
- `src/views/moneyFlow/MoneyFlowSettings.jsx` (F17)
- `src/components/money/MoneyFlowSettingsPanel.jsx` (F17 panel options)
- `src/App.jsx` (F7 route rename, redirect)
- `src/store/useStore.js` (F19 state additions)

## F21. Acceptance criteria for Section F

1. Click every tab in MoneyLayout — none renders a ComingSoonCard.
2. Open dashboard → see CoachPanel with a real headline that changes when underlying data changes.
3. Open Scenario Tester → run "Extra $200/mo to debt" → see specific date and dollar deltas.
4. Open Master Plan → tap an item → InfoTip explains the math.
5. Wait for the 1st of next month → dashboard shows MonthlyCheckIn banner.
6. Run MonthlyCheckIn → coach plan diff appears showing what changed.
7. Add a Property → see equity bar, payoff schedule, pay-down vs invest card.
8. Quick log → coach toast fires when amount is anomalous.
9. Open Calendar → forward 6 months → see projected negative-cash day flagged.
10. Open 401k Advisor → drag contribution slider → projection updates in real time.
11. Settings → flip coach voice to "Direct" → CoachPanel copy changes tone.
12. All `$` rendering goes through `formatCurrency`. Zero violations.
13. Zero design regressions versus A1-A15.

## F22. Phasing (so Claude does not boil the ocean)

**Phase 1 — Stop bleeding (must ship before coach add-ons):**
A1-A15 (design corrections), F4.1 (transactions wire to real log), F3.1 (Quick log works), F2.3 (what changed).

**Phase 2 — Fill the stubs:**
F9, F10, F11, F13, F14 (the 5 blank pages) using ported Sayvings math (E1-E5).

**Phase 3 — Coach layer:**
F18 engine, F2.1 CoachPanel, F2.2 Health Ring, F5.1-F5.3 plan annotations, F6.1-F6.3 monthly check-in upgrades.

**Phase 4 — Scenarios:**
F8 universal Scenario Tester, F12.5 retirement stress test, F14.5 mortgage vs invest, F16.3 consolidation explorer.

**Phase 5 — Polish:**
F1 onboarding additions, F3.3 voice, F3.4 OCR, F15 reorder + arc, F17 settings polish.

---

# Section A15.12: Drop Step 2 from onboarding

**User feedback:** "Some of the cards may not be necessary like card 2."

**Assessment:** Correct. Step 2 ("A quick money snapshot" — income / fixed bills / variable spend sliders) is **redundant**. The same data is captured precisely in:

- Step 4 (Income & paycheck rhythm) — overrides `monthlyTakeHome`
- Step 5 (Recurring bills) — itemized, overrides `monthlyFixedBills`
- Step 6 (Debts with min payment) — feeds the real obligations math

The Step 2 sliders are rough estimates that get overwritten 30 seconds later. They add friction, double-prompt the same info, and create a moment where the user thinks "didn't I already enter this?"

## A15.12.1 Remove Step 2 entirely

In `MoneyFlowOnboardingV2.jsx`:

- Delete `function Step2Snapshot` (L249-340).
- Renumber visible step labels: what was 3 → **Step 2 of 8**, 4 → **3 of 8**, 5 → **4 of 8** (Required), 6 → **5 of 8** (Optional), 7 → **6 of 8**, 8 → **7 of 8**, 9 → **8 of 8**.
- Update the `STEP_COUNT = 9` constant → `8`.
- Update progress rail to compute % over 8 steps.
- Update Step 1 (Welcome) `setMoneyFlowOnboarding({ firstName: trimmed, v2Step: 2 })` — still 2, just now points at what was Step 3 (Top goal).
- Update Step 3 (now 2) `v2Step: 4` → `v2Step: 3` and so on through the chain.
- Update `MoneyOverview.jsx` unlock gate. Today: `unlockedDashboard` is set when v2Step >= 4. Change threshold to >= 3 (since old Step 4 is now Step 3).

## A15.12.2 Pull cash-on-hand into the new Step 2 (Top goal) header

The one piece Step 2 captured that the later steps did **not** is the "looks like you keep about $X/mo" surplus. That's already derivable from `takeHome - fixedBills - variableSpend` once Steps 3-5 (renumbered) complete. No data loss.

**Exception:** F1.5 (Net cash on hand today) — still required, but it belongs in the renumbered Step 5 (Recurring bills / current standing) or as a single-line addition to Step 3 (Top goal), not as its own card.

## A15.12.3 Update mockup copy table

In Section A15.10's verbatim copy table, drop the Step 2 row and renumber 3-9 → 2-8. Eyebrow strings update to "Step N of 8". The Required / Optional / Finish badges stay the same (just shifted up one).

## A15.12.4 Reconsider other cards

While we're at it, audit the remaining cards for similar redundancy:

| Original step | Renumbered | Keep? | Why |
|---|---|---|---|
| 1 Welcome (name) | 1 | **Keep** | Personalizes coach copy. |
| 2 Snapshot (sliders) | — | **Drop** | Redundant with 4/5/6. |
| 3 Top goal | 2 | **Keep** | Drives plan prioritization. |
| 4 Income | 3 | **Keep** | Real income + frequency, needed for paycheck planning. |
| 5 Recurring bills | 4 | **Keep** | Itemized, drives Calendar + Budget seed. |
| 6 Debts | 5 | **Keep** | Drives Debt page + avalanche math. |
| 7 Retirement | 6 | **Keep** | Drives 401k Advisor. |
| 8 Notifications | 7 | **Consider merging into 8** | Just 4 toggles. Could live inside the Finish review card. |
| 9 Finish | 8 | **Keep** | Plan preview, the moment of value. |

Recommended further trim: **merge Step 8 (Notifications) into Step 8 Finish** as a one-row toggle group ("Send me a monthly check-in reminder on the 1st: ✓ in-app ✓ email ☐ push"). That brings the flow to **7 steps total**. Faster, less abandonment.

If Claude agrees, redo the renumbering as Step N of 7 in the copy table.

## A15.12.5 Acceptance

- Running onboarding from scratch: 7 cards (or 8 if Notifications stays separate), not 9.
- Progress rail fills correctly across the new count.
- No step asks for data already captured in a prior step.
- Store still ends up with the same shape (firstName, primaryGoal, monthlyTakeHome, recurringBills, v2Debts, v2Retirement, notificationPrefs).

---

# Section G: Money Flow UI/UX audit

> **User feedback:** "There are 2 setting icons in Money Flow. Please make sure there's an audit of the UI/UX as well."

This is the senior-staff-engineer UX pass. Grounded in actual files in the FM-AI repo at commit `ee9c97c`.

## G1. CRITICAL: Two settings icons on every page

**Location 1:** `src/views/money/MoneyLayout.jsx` L91-99. Gear icon in the top utility strip. Click → opens `MoneyFlowSettingsPanel` inline as a **modal**.

**Location 2:** `src/components/moneyFlow/PageHeader.jsx` L29-37. Gear icon to the right of every page title. Click → `navigate('/money-flow/settings')` **route push**.

Both visible at the same time. Both labeled "Money Flow settings" with the same Lucide `Settings` icon. Two different behaviors (modal vs route). The user sees the gear twice within a 200px vertical span on every page that uses `PageHeader` (Transactions, Debt, 401k Advisor, Goals, Property, Invest, Expenses, Budget, Calendar, Not Found — that's 10 of 12 nav targets).

This is a textbook duplicate-affordance bug.

### G1.1 Fix: remove the PageHeader gear, keep the MoneyLayout one

The MoneyLayout gear is the right one to keep — it lives in the persistent chrome at the top of the page, never moves, always reachable. The PageHeader gear was added as a fallback when nav-level Settings was missing. Now that the nav-level gear works, the page-level one is noise.

Edit `src/components/moneyFlow/PageHeader.jsx`:

- Delete L19-37 (the `<button>` with the `Settings` icon).
- Delete the `useNavigate` import (no longer needed).
- Delete the `Settings` import.
- Keep `RefreshCw` if `updatedAt` is still used.

Verify each PageHeader call site does not pass a Settings-related prop — none do.

### G1.2 The MoneyLayout gear modal vs route mismatch

`MoneyLayout.jsx` opens settings as a **modal** (L177-183) while the route `/money-flow/settings` exists and renders `MoneyFlowSettings.jsx` (L212 in `App.jsx`) which **also** mounts `MoneyFlowSettingsPanel`. Two ways to reach the same panel. The route exists as a permalink, the modal exists for in-context editing.

Decide one:

**Recommendation:** Keep both, but make them consistent:
- Modal stays for the in-context "I want to flip a toggle without leaving this page" case.
- Route stays for deep linking, sharing, and the rare "I want a full-page settings experience."
- **MoneyLayout gear opens the modal.** Within the modal, a small "Open full settings →" link in the footer navigates to `/money-flow/settings`.
- `MoneyFlowSettings.jsx` (the route view) should NOT show MoneyLayout chrome around it — when on the dedicated settings route, hide the tab bar so the user is not also tempted to click the same gear again. Set `MoneyLayout activeTab={null}` and conditionally hide the tab bar when activeTab is null.

## G2. "Updated 5 min ago" hardcoded

`MoneyLayout.jsx` L86 renders the literal string "Updated 5 min ago". It is never computed. Every Money Flow page shows this same lie.

### G2.1 Fix

Read `state.moneyFlowSpendLog` last entry timestamp, or `state.moneyFlowCoachState.lastComputedAt`, whichever is later. Compute a relative time string via `formatDistanceToNow` from `date-fns` (already in deps). If neither exists yet, hide the chip entirely instead of showing a fake value.

Also — PageHeader also accepts an `updatedAt` prop and renders the same chip. After G1.1, only the MoneyLayout version remains, but make sure it uses the same single source of truth.

## G3. "Seed data" toggle leaks demo state into production UI

`MoneyLayout.jsx` L65-79 renders a Seed data toggle in the top strip on every page. This is a developer affordance, not a user feature. It is wired to `toggleSeed` which clobbers real `moneyFlowSpendLog` / `moneyFlowDebts` / `moneyFlowGoals` data with sample fixtures.

### G3.1 Fix

- Gate the Seed toggle behind `import.meta.env.DEV` so it only renders in development builds.
- In production, drop the chip and the divider next to it.
- Move the dev-only seed toggle into a hidden corner (bottom-right floating chip, opacity 30) so it does not compete with the user's real chrome.

## G4. Core vs Optional tab divider has no label

`MoneyLayout.jsx` L132 renders a single hairline vertical divider between Core tabs (Dashboard / Transactions / Goals / Master Plan / Budget / Expenses / Calendar) and Optional tabs (401k Advisor / Invest / Property). Earlier you already removed the literal "Core" / "Optional" group labels per commit `ee9c97c`.

The divider with no label is ambiguous. The user has no way to know why some tabs are on the left and others on the right. The pixel-thin gap reads as "did the layout break?"

### G4.1 Fix

Two options:

**A. Drop the divider.** All 10 tabs flow horizontally as a single nav. Simplest. Recommended.

**B. Put the optional tabs behind a "More" dropdown.** If the bar is getting crowded, collapse Invest / Property / 401k Advisor into a Lucide `MoreHorizontal` dropdown. Keeps the bar to 7 visible items, never overflows.

Pick A for now. Revisit B if more pages get added.

## G5. Active tab indicator uses two different gradients

`MoneyLayout.jsx` L126 (Core tabs): `linear-gradient(90deg, #a78bfa, #2dd4bf)` (plum → teal).
`MoneyLayout.jsx` L148 (Optional tabs): `linear-gradient(90deg, #5eead4, #2dd4bf)` (teal → teal).

The user has no way to know why the active indicator changes color. Two tab groups, two indicator colors, no system. Reads as inconsistency.

### G5.1 Fix

Single underline gradient on **every** tab: `linear-gradient(90deg, #a78bfa, #2dd4bf)`. Plum-to-teal matches the brand palette. Remove the second gradient definition.

## G6. PageHeader subtitle inconsistency

PageHeader is used on 10 pages but only some pass `subtitle`. Transactions: "All credits and debits across your accounts." 401k Advisor: no subtitle. Goals: no subtitle. Debt: no subtitle. The stubs all have subtitles. The real pages don't.

### G6.1 Fix

Every PageHeader call gets a `subtitle`. Audit:

| Page | Current subtitle | Recommended |
|---|---|---|
| Transactions | "All credits and debits across your accounts." | Keep |
| Debt | (none) | "Avalanche, snowball, or hybrid. See which gets you debt-free fastest." |
| 401k Advisor | (none) | "Project your retirement balance and stress-test contributions." |
| Goals | (none) | "Track every saving target and how soon you reach it." |
| Budget | "Set monthly caps and see how you are pacing." | Keep |
| Expenses | "Every outflow grouped, searchable, and tagged." | Keep |
| Calendar | "See bills, paychecks, and goals on a timeline." | Keep |
| Invest | "Track positions across brokerages." | Keep |
| Property | "Track home equity, rentals, and projects." | Keep |
| Not Found | (none) | "We could not find that page in Money Flow." |

## G7. ComingSoonCard on 5 nav items

Already covered in F0 and A13. The user clicks Budget / Expenses / Calendar / Invest / Property and gets a coming-soon card. This is a UX-trust killer: 5 of the 10 nav tabs (50%) are non-functional.

### G7.1 Fix

Two options, pick one until Phase 2 of Section F ships:

**A. Hide the tabs that have no real implementation.** Comment out Budget / Expenses / Calendar / Invest / Property in `CORE_TABS` and `OPTIONAL_TABS`. Visit-by-URL still works for testing, but the user does not see broken promises.

**B. Show a single "Roadmap" tab** that explains what is coming and an expected date. Better than 5 separate stubs.

Pick A. Phase 2 of Section F replaces the stubs with real pages, then re-enable the tabs.

## G8. Inconsistent currency formatting

Multiple files redefine their own `fmtDollar` helper with slightly different behavior:

- `MoneyFlowLanding.jsx` — one version
- `MoneyTransactionsLanding.jsx` — another
- `MasterPlanView.jsx` L19-27 — third version
- `MoneyDebtLanding.jsx` L17 — fourth
- `MoneyGoalsLanding.jsx` L14-19 — fifth (with k-compact)
- `MoneyFlowPlanWeek.jsx` L29-36 — sixth (also k-compact, slightly different threshold)
- `MonthlyCheckIn.jsx` L14-19 — seventh

Seven implementations of the same function. Different abbreviation thresholds. Different rounding. Inconsistent user experience as you move between pages.

### G8.1 Fix

Already covered in E1 / F19. One `formatCurrency(amount, options)` in `src/views/moneyFlow/lib/mfMath.ts`. Every file imports it. Delete the 7 local copies. Lint rule: forbid raw `Intl.NumberFormat` calls inside `src/views/moneyFlow/`.

## G9. Onboarding lock icon on every step number

`onboarding.html` L? shows a `lock` SVG inside every step number badge. The lock implies "you can't get here yet" — but the user is **at** that step, so it's contradictory. Also, after completing a step, the lock stays (it represents "you can't skip ahead", but visually it reads as "still locked").

### G9.1 Fix

Step badge states:
- **Active step:** filled magenta circle, large step number, no lock.
- **Completed step:** filled teal circle, Lucide `Check` icon, no number.
- **Future step:** outlined circle with a faint number, **no lock**. Lock implies a punitive UX; the user just hasn't arrived yet.

Drop the lock SVG entirely from `onb-step .num` styles in `src/index.css`.

## G10. Toast and modal stacking

Multiple files render their own `Toast` (`MoneyDebtLanding.jsx` L36, others). No coordination. Two simultaneous toasts overlap. Modal z-index varies by file.

### G10.1 Fix

Use a single toast manager. The repo already has one (look for `src/components/Toast` or wire up `sonner` since shadcn ships with it). One `<Toaster />` at the App root. All views call `toast.success(...)` / `toast.error(...)`. Delete the local Toast definitions.

## G11. Right rail is gated behind `rightRail` prop

`MoneyLayout.jsx` L157-168 only renders the right rail aside if the page passes a `rightRail` prop. Today only the Dashboard does. The Coach Panel (F2.1) needs to live in the right rail of **every** page so the coach is always present.

### G11.1 Fix

Hoist the Coach Panel into MoneyLayout itself. Every page that does not opt out (`hideCoach` prop) gets a sticky right rail with:

1. CoachPanel (top — F2.1)
2. Optional page-specific rail content (passed via `rightRail` prop, rendered below)

Settings page opts out via `hideCoach`. Onboarding opts out via not using MoneyLayout at all.

## G12. Header eyebrow uppercase tracking is too aggressive

`MoneyFlowSettings.jsx` L23 uses `uppercase tracking-widest` for "Money Flow Settings". Compared to the rest of the chrome which uses sentence-case headers, this reads as belonging to a different design system.

### G12.1 Fix

Title case, no uppercase, no extra tracking. Match the rest of the page chrome.

## G13. Back button affordance inconsistency

`MoneyFlowSettings.jsx` L15-21 renders a custom "← Back to Money Flow" button. `MoneyGoalDetail.jsx` likely has its own. `GoalPlannerWizard.jsx` has its own. The arrow character is sometimes `←`, sometimes Lucide `ChevronLeft`, sometimes `ArrowLeft`.

### G13.1 Fix

One `<BackButton to={path} label={label} />` component in `src/components/moneyFlow/BackButton.jsx`. Always uses Lucide `ArrowLeft`. Always positioned top-left of the page content. Use it everywhere.

## G14. Color of debt / negative numbers

Multiple shades of red across files: `#f87171`, `#ef4444`, `#dc2626`, sometimes `rgba(248,113,113,0.x)`. Per the standing brief: no yellow, no orange. Red must also be consistent.

### G14.1 Fix

CSS variables in `index.css`:
```
--money-positive: #34d399;    /* teal-green for positive deltas */
--money-negative: #f87171;    /* soft red, NOT bright red */
--money-warning:  #c4b5d8;    /* plum, used instead of yellow for "watch" states */
```

All currency renderings use these variables. No yellow. No orange. No bright red.

## G15. Modal close button consistency

Some modals have an X in the top-right (Lucide `X`). Others have only a Cancel button in the footer. Some have both.

### G15.1 Fix

Every modal has an X in the top-right AND a Cancel button in the footer (for keyboard / accessibility). The X uses Lucide `X` at 18px. The Cancel button is a secondary variant.

## G16. Acceptance criteria for Section G

1. Visit any Money Flow page. There is exactly **one** gear icon on the page (the MoneyLayout one).
2. The "Updated X ago" chip shows a real relative time, or is hidden.
3. In production build (`npm run build`), the Seed data toggle is not rendered.
4. The tab bar has no divider, no separate gradient for Optional tabs.
5. Every PageHeader on every page has a subtitle.
6. ComingSoonCard does not appear in any nav tab (either stubs are filled or tabs are hidden).
7. All `$` rendering across Money Flow uses one `formatCurrency` import.
8. Onboarding step badges never show a lock icon.
9. Only one Toaster mounted in the app. Toasts never overlap.
10. The CoachPanel renders in the right rail of every Money Flow page that does not pass `hideCoach`.
11. "Money Flow Settings" header is title case, no aggressive tracking.
12. Every back-nav uses the shared BackButton component.
13. Negative amounts render in `--money-negative`, positive in `--money-positive`. No yellow, no orange.
14. Every modal has X in top-right plus Cancel in footer.

## G17. File touch list for Section G

**Edit:**
- `src/components/moneyFlow/PageHeader.jsx` — remove gear (G1.1)
- `src/views/money/MoneyLayout.jsx` — fix Updated time (G2.1), gate Seed dev-only (G3.1), drop divider (G4.1), unify tab gradient (G5.1), hoist CoachPanel (G11.1)
- `src/views/moneyFlow/MoneyFlowSettings.jsx` — title case header (G12.1), hide MoneyLayout tabs when active (G1.2)
- All 10 callers of PageHeader — add subtitle where missing (G6.1)
- All 7 files with local `fmtDollar` — delete local copy, import shared (G8.1)
- `src/index.css` — drop onboarding lock styles (G9.1), add money color variables (G14.1)
- All files with local `Toast` — switch to shared toaster (G10.1)
- All files with custom back nav — switch to `BackButton` (G13.1)
- `MoneyFlowOnboardingV2.jsx` — drop Step 2, renumber (A15.12)

**New:**
- `src/components/moneyFlow/BackButton.jsx` (G13.1)
- `src/components/moneyFlow/CoachPanel.jsx` (G11.1, also F2.1)
