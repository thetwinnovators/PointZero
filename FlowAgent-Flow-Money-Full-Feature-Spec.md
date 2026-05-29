# Flow Money — Full Feature Specification

**Date:** 2026-05-28
**Status:** Future-state feature specification — comprehensive
**Repo base:** `49bbc8b feat: GlobeView, VentureFlow, ContextMap polish + bug fixes`
**Owner:** Jeno (solo founder, Palm Bay FL)

**Active constraints:**
- No new monthly spend
- No Plaid, no Stripe, no payment features in FlowAgent
- Flow Money is a standalone module — not linked to any other product
- Match existing brand (dark purple, teal accents, glassmorphic)
- All AI output must pass compliance classification before display
- Education + observation + decision support only — never advice

---

## 0. Executive Summary

**Flow Money** is FlowAgent's umbrella module for personal financial intelligence. It helps the user understand, track, and reason about their money — never to direct it. The umbrella covers five sub-modules — **Cash**, **Invest**, **Plan**, **Tax**, **Property** — each focused on a distinct domain but composed through cross-module synthesis on a single landing page.

Flow Money is built around four operating principles:

1. **Education over advice.** Concepts, frameworks, calculators, and observations — never specific recommendations.
2. **Synthesis is the product.** The umbrella view reads across all modules to surface the 3-5 things the user actually needs to know this week.
3. **Refer out, don't replace.** When a question requires licensed professional advice (tax filing, RIA-level investment guidance, legal questions), Flow Money links to nearby professionals instead of generating advice.
4. **Audit everything.** Every AI response touching money is classified before display and logged locally — both for safety and as legal evidence the classifier ran.

---

## 1. Module Map

```
Flow Money (/money)
├── Overview ──────── /money              ← synthesis dashboard
├── Cash ──────────── /money/cash         ← budgeting, cash flow, subscriptions
├── Invest ────────── /money/invest       ← multi-account tracking, allocation
├── Plan ──────────── /money/plan         ← goals, scenarios, comparators
├── Tax ───────────── /money/tax          ← brackets, harvests, year-end
└── Property ──────── /money/property     ← real estate, rentals, concepts
```

Each module has its own routes, its own state slice, and its own AI workflows. The Overview page synthesizes across all five.

---

## 2. Navigation & Brand Surface

### 2.1 Left Rail integration

Slots into the existing `LeftRail.jsx` pattern (`src/components/layout/LeftRail.jsx:253-264`), grouped between Flow Trade and the bottom-pinned utility nav.

```
─────────────────────────────
  Flow Create
  ─────
  Flow Trade
  Flow Globe
  ─────
  Flow Money          ◄── new umbrella
    Cash
    Invest
    Plan
    Tax
    Property
  ─────
  Connections
  Notifications
─────────────────────────────
```

Sub-items render as indented `NavSubItem` components when the rail is expanded. When collapsed, only the top-level **Flow Money** icon shows; sub-items appear in a flyout panel on hover.

### 2.2 Visual identity

| Element | Spec |
|---|---|
| Top-level icon | `Wallet` (lucide-react) |
| Brand accent | `#facc15` (amber-400) — distinct from teal (share) and emerald (knowledge) |
| Sub-icons | Cash: `Banknote` · Invest: `LineChart` · Plan: `Target` · Tax: `Receipt` · Property: `Home` |
| Page header | Glassmorphic, dark purple base, amber accent in the active sub-tab indicator |
| Cards | Match existing `GlassCard.jsx` styling, amber border-accent on focus/active states |

### 2.3 Header (every Flow Money page)

```
┌──────────────────────────────────────────────────────────────┐
│  💰 Flow Money                              Updated 3 min ago │
│  ───────────────────────────────────────────────────────────  │
│  [ Overview ]  [ Cash ]  [ Invest ]  [ Plan ]  [ Tax ]  [ Property ]
└──────────────────────────────────────────────────────────────┘
```

Sub-tab indicator: amber underline, slightly thicker (3px) than other navs in the app, reinforcing the umbrella identity.

---

## 3. Overview Page — `/money`

The synthesis layer. The only page that reads across all five modules.

### 3.1 Layout

```
┌─────────────────────────────────────────────────────────────┐
│  NET WORTH                                                    │
│  $134,820       ▲ $1,240 (0.9%) this month                   │
│  ████████░░░░░░░░░░  Goal: $500K by 2032 (27%)               │
├─────────────────────────────────────────────────────────────┤
│  THIS MONTH AT A GLANCE                                       │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌────────┐ │
│  │💵 Cash  │ │📈 Invest│ │🎯 Plan  │ │🧾 Tax   │ │🏠 Prop. │ │
│  │$12,400  │ │$89,200  │ │3 of 5   │ │24% br.  │ │$42,800  │ │
│  │▲ Sav 34%│ │▲ Drift  │ │on track │ │$4.2K YTD│ │equity   │ │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └────────┘ │
├─────────────────────────────────────────────────────────────┤
│  WORTH KNOWING THIS WEEK                                      │
│  • Dining spending 28% above 90-day average                   │
│  • Q4 IRA contribution window closes in 47 days               │
│  • Tax-loss harvesting opportunity: $1,240 paper loss (edu.)  │
│  • 401(k) pace will miss employer match by $400/year          │
│                                       [ See all observations ] │
├─────────────────────────────────────────────────────────────┤
│  RECENT WORKFLOWS                                             │
│  · Daily Cash Briefing  · 7:00 AM  · view →                   │
│  · Quarterly Allocation Review · Mar 1 · view →               │
│  · Year-End Tax To-Do · Dec 1 · view →                        │
├─────────────────────────────────────────────────────────────┤
│  EDUCATIONAL CARD OF THE WEEK                                 │
│  "What is a mega backdoor Roth?"                              │
│  3-minute read · relevant because you max your 401(k)         │
│                                                  [ Read → ]   │
└─────────────────────────────────────────────────────────────┘

ⓘ Flow Money provides educational information and tools only. Not advice.
```

### 3.2 Sections

#### 3.2.1 Net Worth Card

- Single number, large type, amber accent
- Delta from last month with up/down chevron
- Progress bar toward primary long-term goal (set in Flow Plan)
- Sparkline below the number showing 12-month trend
- Click → drills into a full net-worth-over-time chart

**Data source:** Sum of `Flow Cash` balances + `Flow Invest` portfolio value + `Flow Property` equity − all liabilities tracked across modules.

#### 3.2.2 This Month At A Glance — Five Status Cards

Each card is a click-target into its module:

| Card | Primary Metric | Secondary |
|---|---|---|
| Cash | Net cash position | Savings rate vs target |
| Invest | Portfolio value | Allocation drift % |
| Plan | Goals on track / total | Next milestone |
| Tax | Projected bracket | YTD tax-advantaged contributions |
| Property | Total equity | Net rental cash flow |

#### 3.2.3 Worth Knowing This Week

Generated by the **Cross-Module Synthesis Workflow** (see §9.1). Surfaces 3-5 observations grounded in real data across modules. Each item:

- One-line statement of fact (never recommendation)
- "Why this matters" expandable detail
- Action link → drills into the relevant module page
- Educational tag if it crosses into concept territory

The "See all observations" link goes to a chronological feed of every observation generated by Flow Money — searchable, filterable by module.

#### 3.2.4 Recent Workflows

Last 3-5 Flow Money workflow runs across all modules. Each row: workflow name, run timestamp, status, view link.

#### 3.2.5 Educational Card of the Week

Highlighted concept from the cross-module library, selected based on user's current financial profile. Examples:
- User maxes 401(k) → surface mega backdoor explainer
- User has high MAGI → surface backdoor Roth explainer
- User owns rental → surface depreciation/cost-seg explainer
- User has RSUs (detected from broker tagging) → surface RSU tax explainer

#### 3.2.6 Persistent Disclaimer Footer

Non-dismissable for first 30 days of use. Reduces to small footer line after.

---

## 4. Flow Cash — `/money/cash`

Domain: Day-to-day money management. Income, spending, savings rate, subscriptions, short-term goals.

### 4.1 Pages within Flow Cash

| Sub-page | Path |
|---|---|
| Overview | `/money/cash` |
| Transactions | `/money/cash/transactions` |
| Budgets | `/money/cash/budgets` |
| Subscriptions | `/money/cash/subscriptions` |
| Goals | `/money/cash/goals` |
| Accounts | `/money/cash/accounts` |

### 4.2 Data sources (no Plaid in FlowAgent)

- **Manual entries:** transaction-by-transaction or batch
- **CSV import:** generic transaction-export format from any bank or budgeting tool
- **OFX/QFX import:** standard banking export format
- **Daemon-watched folder:** drop a CSV in `~/.flowagent/cash/inbox/` and it auto-imports

### 4.3 Cards on Overview page

| Card | What it shows |
|---|---|
| Net Cash Position | Sum of checking + savings + HYSA balances |
| Monthly Cash Flow Waterfall | Income → expenses → net, with categories |
| Savings Rate Ring | % of net income saved this month vs 90-day avg |
| Subscription Radar | Top 10 recurring debits, sorted by annual cost |
| Spending Category Heatmap | Each category: current month vs 90-day avg, with drift % |
| Account Balances | List of all linked/manual accounts with last-update timestamps |
| Cash Runway | Months of expenses covered by current liquid cash |

### 4.4 Transactions page

- Sortable, filterable table
- Bulk-categorize with multi-select
- AI-suggested categorization (local llama3.2:3b reads description, suggests category)
- Split-transaction support (e.g. Costco run partially groceries, partially household)
- Tags (separate from categories — e.g. `business-deductible`, `reimbursable`)
- Annotation field per transaction (private notes)
- Export to CSV / JSON

### 4.5 Budgets page

- Per-category monthly caps
- Visual: bar per category with current spend vs cap
- Drift alerts (configurable per-category: warn at 75%, alert at 100%, block at 110%)
- Rollover vs reset policy per category (e.g. rollover unused gas budget, reset dining budget)
- Yearly view showing budget adherence trend per category

### 4.6 Subscriptions page

Auto-detects recurring debits from transactions (same merchant, similar amount, monthly/yearly cadence).

For each subscription:
- Merchant name + last charge date
- Charge amount + cadence
- Annual cost
- Trend (raised, lowered, steady)
- "Last used" if linked to a service the user has manually marked
- One-click "Generate cancel-flow" — AI provides cancellation instructions for known services (links to cancellation pages, customer service numbers, email templates)

**Critical:** Cancellation is a generated guide, never an action the agent takes on the user's behalf.

### 4.7 Goals page (Cash-specific)

Short-term financial goals (sub-12 months):
- Emergency fund (3-month / 6-month expenses calculator)
- Vacation fund
- Major purchase savings (appliance, car down payment, etc.)
- Debt payoff (per debt, with payoff timeline)

Each goal:
- Target amount + target date
- Current progress (manual update or auto-pulled from earmarked account)
- Projection: at current rate, will hit by [date]
- Drift indicator if behind/ahead

### 4.8 Accounts page

- List of all linked accounts (manual entries today)
- Per account: type, institution, last balance, last update timestamp
- Manual balance refresh button
- Per-account note field

### 4.9 AI workflows for Flow Cash

| Workflow | Cadence | Output |
|---|---|---|
| Daily Cash Briefing | 7:00 AM daily | Summarizes overnight transactions, flags unusual debits |
| Weekly Subscription Audit | Fridays 9:00 AM | Flags new subscriptions, price changes, unused services |
| Month-End Wrap | Last day of month | Narrates the month's story: where money came in, where it went, vs targets |
| Anomaly Watch | Real-time (transaction add) | Flags transactions > 2 stddev above category mean |

### 4.10 State shape

```js
// Adds to src/store/useStore.js EMPTY:
cashAccounts:       {},   // id -> { id, name, type, institution, balance, updatedAt }
cashTransactions:   {},   // id -> { id, accountId, date, amount, merchant, category, tags, notes, isSplit, splits }
cashBudgets:        {},   // categoryId -> { cap, rollover, alertThresholds }
cashSubscriptions:  {},   // id -> { id, merchant, amount, cadence, lastChargeAt, status }
cashGoals:          {},   // id -> { id, name, targetAmount, targetDate, currentAmount, accountId }
```

---

## 5. Flow Invest — `/money/invest`

Domain: Investment account tracking, allocation analysis, contribution-limit tracking, educational concepts.

### 5.1 Pages within Flow Invest

| Sub-page | Path |
|---|---|
| Overview | `/money/invest` |
| Accounts | `/money/invest/accounts` |
| Allocation | `/money/invest/allocation` |
| Concepts | `/money/invest/concepts` |
| Calculators | `/money/invest/calculators` |
| Earnings | `/money/invest/earnings` |

### 5.2 Data sources

- **Alpaca** (already wired) — taxable trading + paper accounts
- **Manual entries** — IRA, Roth IRA, 401(k), HSA, brokerage at other institutions
- **CSV import** — broker statement upload
- **Free fundamental data** — yfinance (unofficial Yahoo Finance Python lib via daemon)

### 5.3 Overview cards

| Card | Shows |
|---|---|
| Total Portfolio Value | Sum across all investment accounts |
| Asset Allocation | Pie/donut: stocks / bonds / cash / alts |
| Account Type Mix | Bar: taxable / Roth / Traditional / HSA / 401(k) |
| Contribution YTD Tracker | Per account type: $X of $Y limit, days remaining |
| Performance vs Benchmark | Your portfolio vs VTI/VOO over selected window |
| Cost Basis Overview | Total gain/loss, unrealized vs realized, harvestable losses |
| Drift Indicator | Current allocation vs user-set target allocation |

### 5.4 Accounts page

For each account:
- Institution + account type + name
- Current value + cost basis + unrealized gain/loss
- Holdings table (ticker, shares, cost basis, current price, value, gain/loss)
- Per-account contribution YTD (for tax-advantaged accounts)
- Last-update timestamp + manual refresh button

### 5.5 Allocation page

- Current vs target allocation comparison
- Drift bar per asset class (how far from target)
- Geographic breakdown (domestic / international / emerging)
- Sector breakdown (technology, healthcare, financials, etc.)
- Account-type breakdown (taxable / tax-advantaged)
- **Rebalancing calculator** — user enters trades they're planning to execute on their broker; calculator shows resulting allocation. **No trade is executed by Flow Money.**

### 5.6 Concepts page

Educational library of investment concepts. Each concept is a card; clicking opens a full explainer.

Library includes:

| Category | Concepts |
|---|---|
| Account Types | Roth IRA, Traditional IRA, 401(k), 403(b), HSA, SEP-IRA, Solo 401(k), Backdoor Roth, Mega Backdoor Roth |
| Tax Strategies | Tax-loss harvesting, tax-gain harvesting, asset location, Roth conversion ladder |
| Allocation Frameworks | Three-fund (Bogleheads), target-date, age-based, factor-tilted, all-weather |
| Order Types | Market, limit, stop-loss, stop-limit, trailing stop |
| Risk Concepts | Standard deviation, Sharpe ratio, beta, drawdown, sequence-of-returns risk |
| Compensation | RSU tax treatment, ESPP discount, ISO vs NSO, vesting cliffs |
| Behavioral | Sequence-of-returns risk, dollar-cost averaging, lump-sum vs DCA studies |
| Withdrawal | 4% rule, safe withdrawal rates, Guyton-Klinger, bond tent |

Each concept card includes:
- Plain-English definition
- Worked example with numbers
- Pros / cons / when it applies
- "Relevant to you because [reason]" if applicable
- Links to authoritative sources (IRS publications, Bogleheads wiki, etc.)
- Related concepts

### 5.7 Calculators page

| Calculator | What it computes |
|---|---|
| Compound Interest | Starting balance + monthly contribution + years + rate → final value |
| Time to FI | Current portfolio + savings rate + expenses → years to financial independence |
| Target Retirement Number | Expected annual spend × multiplier → required portfolio at retirement |
| Withdrawal Sustainability | Portfolio + annual withdrawal + horizon + return assumption → success probability |
| Asset Allocation by Age | Age + risk tolerance → suggested allocation framework (educational, never binding) |
| Bond Tent | Years to retirement + current bond % → year-by-year glidepath to retirement |
| **401(k) suite** | Dedicated workspace — see §5.7.1 |

All calculators output **assumptions, methodology, and limitations** alongside the result. Never present a result as a recommendation.

---

### 5.7.1 Flow 401(k) — Guidance & Calculator Suite

Dedicated workspace at `/money/invest/401k`. Surfaces as its own nav pill on the Invest page (sibling to Holdings, Accounts, Calculators). Also appears as a card on the Flow Money Overview when the user has a 401(k) account in `investAccounts`.

**Why a dedicated module:** 401(k) is the single highest-leverage retirement decision for a W-2 employee, and it has more moving pieces (employer match, vesting, true-up, contribution windows, Roth vs Traditional, mega backdoor) than fit cleanly into a one-shot calculator. It gets its own home.

**Education-only.** Like the rest of Flow Money, the 401(k) module surfaces facts, runs math, and shows tradeoffs. It never says "contribute X to your 401(k)." It says "at $X contribution per paycheck, you reach the IRS limit in month Y and capture $Z of employer match." The user decides.

#### Pages within Flow 401(k)

| Sub-page | Path | Purpose |
|---|---|---|
| Overview | `/money/invest/401k` | This-year pacing dial + match capture status + key dates |
| Profile | `/money/invest/401k/profile` | Plan inputs (salary, match formula, contribution %, plan limits) |
| Calculators | `/money/invest/401k/calc` | All six calculators below |
| Strategy Library | `/money/invest/401k/strategies` | Roth vs Traditional, mega backdoor, after-tax conversions |
| Year-End | `/money/invest/401k/year-end` | Annual checklist + true-up tracker + carry-forward |

#### Overview cards

```
┌──────────────────────────────────────────────────────────────┐
│  401(k) Pacing — 2026                                        │
│  ─────────────────────────────────────────────────────────   │
│  Contributed YTD:           $14,250 of $23,500 IRS limit     │
│  ████████████████░░░░░░░░  61% · on pace for $22,900         │
│                                                              │
│  At current rate, you finish the year $600 short of limit.   │
│  At current rate, you capture $5,800 of $6,000 employer      │
│  match (missing $200).                                       │
│                                                              │
│  [ Run calculator ]   [ Adjust contribution % ]              │
└──────────────────────────────────────────────────────────────┘
```

| Card | Shows |
|---|---|
| Pacing Dial | YTD contribution vs IRS limit + projection to year-end |
| Match Capture | $ captured / $ available + dollars left on the table at current rate |
| Effective Contribution Rate | Your % of salary including employer match (vesting-adjusted optional) |
| Catch-Up Eligibility | If age ≥ 50, shows the $7,500 catch-up bucket separately |
| Vesting Schedule | Time-graded view: vested $ vs unvested $ in employer match |
| Account Growth | Account balance over time with contributions vs market gains broken out |

#### Profile inputs

Collected once, edited any time. Stored in Zustand as `flow401kProfile`:

| Field | Type | Notes |
|---|---|---|
| Annual gross salary | Number | Drives % math |
| Pay frequency | Select | Weekly / Bi-weekly / Semi-monthly / Monthly |
| Current contribution % | Number | Pre-tax + Roth + after-tax split fields |
| Employer match formula | Composer | See match formula composer below |
| Plan allows after-tax contributions | Boolean | Required for mega backdoor visibility |
| Plan allows in-service conversion | Boolean | Required for mega backdoor visibility |
| Plan true-up offered | Boolean | Changes match capture math |
| Vesting schedule | Composer | Cliff / Graded / Immediate |
| Bonus contribution % | Number | If bonuses go to 401(k) separately |
| Catch-up eligible (age ≥ 50) | Boolean | Auto from DOB if provided, else manual |
| Plan year start | Date | Most are calendar-year, some aren't |

**Match formula composer** handles the three common shapes:

```
[ Tiered ]  e.g. 100% on first 3%, 50% on next 2%
[ Flat % ]  e.g. 5% of salary regardless of contribution
[ Discretionary ] e.g. variable annual match, user enters expected $
```

**Vesting composer:**

```
[ Immediate ]            100% vested day one
[ Cliff ]                0% until year N, then 100%
[ Graded ]               20%/40%/60%/80%/100% over years 2-6 (custom percentages)
```

#### The six 401(k) calculators

**1. Match Optimizer** — "What's the minimum I need to contribute to capture the full employer match?"

```
Inputs:  salary, match formula, pay periods remaining
Outputs: 
  • Minimum % to capture full match: 5%
  • Minimum $ per paycheck: $192
  • Dollars left on the table at current rate: $200
  • If you increase to 5% starting next paycheck, you recover $185 of that
```

If the plan offers **true-up**, calculator notes: "Your plan trues up — even if you front-load and stop contributing, employer match catches up at year-end."

If no true-up: shows the front-loading risk explicitly. "If you hit the IRS limit in October, you lose Nov+Dec match because there's no contribution to match against."

**2. Contribution Pacing** — "At my current rate, when do I hit the IRS limit, and is that a problem?"

```
Inputs:  YTD contributed, current % per paycheck, paychecks remaining
Outputs:
  • Projected year-end total: $22,900
  • Hits IRS limit on: never (this year)  |  October 18
  • Front-loading risk if no true-up: $X of match lost
  • Suggested % to hit limit exactly on last paycheck: 14.2%
  • Suggested % to spread match across all paychecks: 9.8%
```

Hard-coded with current IRS limits, refreshed annually:
- 2026 employee deferral: $23,500 (placeholder — verify against [IRS limits page](https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-401k-and-profit-sharing-plan-contribution-limits) at build time)
- 2026 catch-up (age 50+): $7,500
- 2026 SECURE 2.0 super catch-up (ages 60-63): $11,250
- 2026 total annual additions (415(c)) limit: $70,000

Limits live in `src/lib/flowMoney/irsLimits.js` with a year-keyed object. AI workflow updates this file each January from the IRS announcement.

**3. Roth vs Traditional** — "Which bucket should new contributions go to?"

Education-first. Shows the math on both sides without picking.

```
Inputs:  current marginal tax bracket, expected retirement bracket, 
         years until retirement, expected return, contribution amount
Outputs:
  • Traditional path: $X today (pre-tax) → grows to $Y → taxed at retirement bracket → $Z spendable
  • Roth path: $X today (post-tax, so requires $X / (1-bracket) gross) → grows to $Y → no tax → $Y spendable
  • Equivalent comparison (apples to apples): if you can't afford the Roth gross-up, the Traditional approach effectively contributes more
  • Breakeven retirement bracket: at this bracket, the two paths are identical
  • Sensitivity table: outcomes at retirement brackets 12%/22%/24%/32%
```

The sensitivity table is the centerpiece — it shows the user *both answers can be right depending on assumptions*.

**4. Mega Backdoor Roth Capacity** — "How much can I move into a Roth via after-tax + in-service conversion?"

Only visible if profile has both `plan allows after-tax` and `plan allows in-service conversion` set to true. Otherwise hidden with a tooltip: "Your plan doesn't support this — confirm with HR."

```
Inputs:  salary, pre-tax + Roth contributions already planned, employer match $
Outputs:
  • 415(c) total limit: $70,000
  • Used by employee deferral: $23,500
  • Used by employer match: $6,000
  • Remaining after-tax capacity: $40,500
  • If contributed and converted: that's $40,500 of net-new Roth space
  • Per-paycheck after-tax %: 16.6% of salary
```

Warning footer: "After-tax contributions are not Roth contributions until they're converted. Confirm your plan's conversion mechanics (in-plan Roth conversion vs Roth IRA rollover) before contributing."

**5. Catch-Up & Super Catch-Up** — "If I'm 50+, how does the catch-up bucket work?"

Only visible if age ≥ 50.

```
Inputs:  age, salary, current contribution rate
Outputs:
  • Standard limit: $23,500
  • Catch-up addition (age 50+): $7,500
  • Super catch-up (ages 60-63 only): $11,250 instead of $7,500
  • Total available: $X
  • Your current rate captures: $Y of $X
  • SECURE 2.0 note: if your wages > $145k (indexed), catch-up MUST be Roth
```

SECURE 2.0 high-earner Roth-only catch-up rule is the gotcha here — most calculators miss this. Surface it prominently. ([IRS notice on SECURE 2.0 catch-up](https://www.irs.gov/retirement-plans/plan-participant-employee/retirement-topics-catch-up-contributions))

**6. Vesting & Job-Change Cost** — "If I leave this year, what do I forfeit?"

```
Inputs:  vesting schedule, tenure, employer match contributed YTD + lifetime
Outputs:
  • Vested employer match: $X (you keep)
  • Unvested employer match: $Y (you forfeit if you leave today)
  • Next vesting date: April 15, 2027
  • $ that vests on next date: $Z
  • Per-month vest pace: $W
```

This one is uniquely useful — it's the math people most often want and most rarely run.

#### Strategy Library entries (401(k)-specific)

Lives at `/money/invest/401k/strategies`. Each strategy is a concept card (same shape as §5.6) with a worked example using *the user's actual numbers* from their profile.

| Strategy | When it applies |
|---|---|
| Capture the full match first | Always — universal floor |
| Front-load vs spread (with true-up) | If plan trues up, front-loading is safe |
| Front-load risk (no true-up) | If plan doesn't true up, hitting limit early kills match |
| Roth vs Traditional decision tree | Bracket-dependent, age-dependent, future-tax-uncertain |
| Mega Backdoor Roth | Plan supports after-tax + in-service conversion + high income |
| Roth conversion ladder | Early retirement bridge |
| After-tax for non-deductible IRA → Backdoor Roth | Income > Roth IRA direct contribution limit |
| Rule of 55 | Separated from employer in or after year you turn 55 |
| Net Unrealized Appreciation (NUA) | Company stock inside 401(k) with low cost basis |
| Pro-rata rule | When you have pre-tax IRA money and want to backdoor Roth |
| RMD planning | Age 73+ (or 75+ depending on birth year per SECURE 2.0) |

Each card includes:
- Plain-English definition
- Worked example using the user's actual profile numbers
- When it applies / when it doesn't
- Tax-form impact (1099-R, Form 8606, etc.)
- Authoritative source links (IRS publications, Bogleheads wiki, plan SPD reference)

#### Year-End checklist

Lives at `/money/invest/401k/year-end`. Activates in October, prominent in November/December.

```
┌──────────────────────────────────────────────────────────────┐
│  401(k) Year-End — 2026                                       │
│  ─────────────────────────────────────────────────────────   │
│  ☑ Captured full employer match               ($6,000/$6,000)│
│  ☑ On pace to hit IRS limit                   ($23,500)      │
│  ☐ Reviewed Roth vs Traditional split for next year          │
│  ☐ Confirmed catch-up election (age 50+)                     │
│  ☐ Reviewed beneficiary designations                          │
│  ☐ Checked after-tax conversion timing (if mega backdoor)    │
│  ☐ Updated salary deferral % for next year (if salary change)│
│                                                              │
│  Next-year limits: $24,500 employee · $8,000 catch-up (est)  │
└──────────────────────────────────────────────────────────────┘
```

True-up tracker: if plan offers true-up, this shows the expected true-up dollar amount that will land in Q1 of next year and reminds user to budget for the bump in account balance.

Carry-forward: if user over-contributed (rare but happens with multiple employers), surfaces the excess deferral and links out to plan administrator action.

#### State shape additions

```js
// Adds to EMPTY:
flow401kProfile: null,        // single record, see Profile inputs above
flow401kSnapshots: [],        // YTD snapshots, taken on each paycheck import or manual entry
                              //   each: { date, employeeYTD, employerMatchYTD, balance, vestedBalance }
flow401kAssumptions: {        // for calculators, user-editable defaults
  expectedReturn: 0.07,
  currentTaxBracket: 0.22,
  retirementTaxBracket: 0.22,
  yearsToRetirement: 25,
}
```

#### AI workflows for Flow 401(k)

| Workflow | Cadence | Output |
|---|---|---|
| Mid-Year Pacing Check | June 15 | "At current rate, year-end projected at $X — adjust %?" |
| Match-Capture Watchdog | Daily during last 8 weeks of plan year | If projected to miss match, alert with the % adjustment needed |
| Year-End Checklist Generator | November 1 | Posts the checklist to Flow Tasks |
| IRS Limits Refresh | January 5 | Updates `irsLimits.js` with new year's published limits |
| True-Up Tracker | January 15 - March 31 | Watches for true-up deposit, confirms vs expected |
| Plan-Year Reset | First paycheck of new plan year | Resets pacing counters, archives prior year snapshot |

#### Critical UX rules (401(k)-specific)

- **Never recommend a contribution %.** The Match Optimizer surfaces the *minimum* % to capture full match — that's a calculation, not a recommendation. Always paired with: "This is the math. Your choice depends on cash flow needs and other goals."
- **Never claim Roth or Traditional is better.** The Roth vs Traditional calculator presents both, plus the sensitivity table. The user picks.
- **Always show employer-specific gotchas.** True-up, vesting schedule, plan-allowed strategies — these come from the user's profile and change the math materially. Don't compute as if all plans are the same.
- **Surface the SECURE 2.0 Roth catch-up rule** for high earners — most other calculators silently get this wrong.
- **Tax bracket inputs are user-supplied estimates, not IRS lookups.** Don't pretend to know the user's bracket. Show the worked example with their stated bracket and a sensitivity table at other brackets.
- **Mega backdoor gating.** Don't show the mega backdoor calculator if profile doesn't claim plan support. Don't claim a plan supports it based on assumption — only if user has explicitly set both flags.
- **No advisory output ever.** Every calculator output ends with the same boilerplate: *"This is educational math based on your inputs and stated assumptions. Confirm plan details with your plan administrator and tax treatment with a tax professional before acting."*

### 5.8 Earnings page

Earnings calendar for tickers held across accounts:
- Upcoming earnings dates (next 30/60/90 days)
- Past earnings results for held positions
- Beat/miss tracker
- Pre/post-earnings price moves (for context, not prediction)

Data via Alpaca's free earnings calendar endpoint or yfinance fallback.

### 5.9 AI workflows for Flow Invest

| Workflow | Cadence | Output |
|---|---|---|
| Quarterly Allocation Review | First Monday of each quarter | Summarizes drift vs target, contribution progress |
| Earnings Calendar Watch | Daily, 9:00 AM | Today's earnings for held positions |
| Contribution Window Alert | Monthly (1st), quarterly, year-end | "X days left to max [account]" |
| Concept of the Week | Weekly | Surfaces one concept relevant to current profile |
| Allocation Drift Alert | Real-time | When drift exceeds user-set threshold (e.g. ±5%) |

### 5.10 State shape

```js
// Adds to EMPTY:
investAccounts:      {},  // id -> { id, type, institution, name, holdings, balance, updatedAt }
investHoldings:      {},  // id -> { id, accountId, ticker, shares, costBasis, purchaseDate }
investTargetAlloc:   {},  // single record: { stocks, bonds, cash, alts, intl, emerging, ... }
investContributions: {},  // accountId+year -> contributed amount
```

### 5.11 Critical UX rules

- The "allocation drift" indicator shows the drift, **never recommends rebalancing trades**
- Drift indicator links to a rebalancing calculator the user fills out themselves
- "Performance vs benchmark" never displayed as ranking or rating
- No "top picks," no "should buy/sell" language anywhere
- Earnings calendar shows facts, never predicts
- Concepts library never says "you should do X" — always "X is one approach used by [framework]"

---

## 6. Flow Plan — `/money/plan`

Domain: Goal-setting, scenario modeling, decision support comparators.

This is the module that ties Cash + Invest + Tax + Property together into long-term planning.

### 6.1 Pages within Flow Plan

| Sub-page | Path |
|---|---|
| Overview | `/money/plan` |
| Goals | `/money/plan/goals` |
| Scenarios | `/money/plan/scenarios` |
| Timeline | `/money/plan/timeline` |
| Frameworks | `/money/plan/frameworks` |

### 6.2 Overview cards

| Card | Shows |
|---|---|
| Long-Term Goals | Top 3 active goals with progress + projection |
| FI Status | Current portfolio + savings rate → years to FI |
| Net Worth Projection | 10/20/30-year projection with confidence bands |
| Goal Drift Watch | Goals falling behind projection |

### 6.3 Goals page

Goals here are long-term (multi-year). Short-term goals live in Flow Cash.

For each goal:
- Goal name + target amount + target date
- Current progress (auto-computed from linked accounts/properties)
- Projection: at current contribution rate, projected to hit by [date] vs target
- Adjustment sliders: change contribution / change retirement age / change return assumption
- "Path" sub-view: month-by-month projection with assumptions visible

Goal types:
- Retirement (target year + annual spend)
- Major purchase (house down payment, etc.)
- College funding (per child + 529 tracking)
- Sabbatical / career break funding
- Pay-off (mortgage payoff date, all debt freedom)
- Custom

### 6.4 Scenarios page

The decision-support center. Side-by-side comparators that never name a winner.

**Critical UX rule:** Every comparator displays both options with break-even points and assumptions stated. Never labels one as better. The user picks.

#### Comparators included

| Comparator | Question |
|---|---|
| Roth vs Traditional | Tax bracket now vs retirement, with growth assumptions |
| Pay Down Debt vs Invest | Debt interest rate vs expected return, with risk tolerance |
| Lease vs Buy (Car) | Lease terms vs ownership total cost over horizon |
| Buy vs Rent (Home) | Price-to-rent ratio + horizon + opportunity cost |
| Refinance Worth-It | Current rate vs new rate + closing costs + break-even months |
| 15-year vs 30-year Mortgage | Payment difference vs interest savings + opportunity cost |
| Take Pension vs Lump Sum | Pension actuarial value vs lump-sum investment projection |
| HSA Spend vs Save | Spend HSA now vs invest and reimburse later |
| 529 vs Taxable | Tax benefits vs flexibility for kids' education |
| Roth Conversion | This year's conversion at current bracket vs deferred |
| Bond Allocation by Age | Age-in-bonds vs constant allocation vs rising glidepath |

#### Example: Roth vs Traditional comparator output

```
┌─────────────────────────────────────────────────────────────┐
│  Roth vs Traditional Contribution                            │
│  ────────────────────────────────────────────────────────    │
│  Your inputs:                                                 │
│    Current tax bracket:    24%                                │
│    Expected ret. bracket:  22%  [adjust]                      │
│    Contribution:           $7,000/yr                          │
│    Time horizon:           30 years                           │
│    Growth assumption:      7% annual                          │
│                                                                │
│  ─── ROTH (taxed now, tax-free later) ───                     │
│  Net out-of-pocket today:     $7,000                          │
│  Value at retirement:          $710,000                       │
│  Tax owed at withdrawal:       $0                             │
│  Net spendable retirement:     $710,000                       │
│                                                                │
│  ─── TRADITIONAL (deduct now, taxed later) ───                │
│  Tax savings today:            $1,680                         │
│  Net out-of-pocket today:      $5,320                         │
│  Value at retirement:          $710,000                       │
│  Tax owed at withdrawal:       $156,200                       │
│  Net spendable retirement:     $553,800                       │
│  If $1,680/yr savings invested: +$158,800                     │
│  Combined Traditional + savings: $868,800 ($712,600 after tax)│
│                                                                │
│  ─── BREAK-EVEN ───                                            │
│  If your retirement bracket equals current bracket: tie       │
│  (assuming the tax savings is actually invested)              │
│                                                                │
│  Your choice depends on:                                       │
│  • Belief about future tax rates                              │
│  • Whether you actually invest the tax savings                │
│  • Estate planning preferences (Roth has no RMDs)             │
│  • Current vs expected retirement bracket                     │
│                                                                │
│  Frameworks people use:                                        │
│  • "Traditional in high years, Roth in low years"             │
│  • "Always Roth if MAGI allows" (uncertainty hedge)           │
│  • Hybrid based on contribution year tax position             │
│                                                                │
│  [ Save this scenario ]  [ Adjust inputs ]  [ Learn more → ]  │
└─────────────────────────────────────────────────────────────┘

ⓘ This is an educational comparison. Not advice. Consult a CPA or RIA.
```

The result is **the math**, the framework choices, the assumptions, and the break-even. Never the answer.

### 6.5 Timeline page

Multi-decade visual timeline of major financial milestones:
- Income trajectory (current → peak earnings → retirement → SS start)
- Net worth projection
- Major events (kids' college, home purchase, retirement, RMDs starting at 73)
- Account drawdown sequence in retirement
- Tax-advantaged contribution windows (annual)

Sliders allow the user to model variables (retirement age, savings rate, return assumption, withdrawal rate). All projections show confidence bands, not point estimates.

### 6.6 Frameworks page

Educational library of long-term planning frameworks. Each is a card explaining the framework, who it suits, and how it'd apply to the user's numbers.

| Framework | Core Idea |
|---|---|
| Bogleheads Three-Fund | Total US + Total International + Total Bonds, set-and-forget |
| Target Date | Age-based glidepath managed by fund company |
| Coast FI | Save enough early that compound interest carries you to FI |
| Lean FI | Lower expense ceiling, accelerated timeline |
| Fat FI | Higher expense ceiling, extended accumulation |
| Barbell | Heavy cash + heavy equity, minimal bonds |
| Bucket Strategy | Cash bucket, bond bucket, equity bucket sequenced by withdrawal year |
| Yale Endowment | Diversified across alternatives + equities + bonds |
| All-Weather (Dalio) | Risk-parity across economic regimes |

Each framework card shows what the framework would say about the user's current allocation **for education**, never as a recommendation.

### 6.7 AI workflows for Flow Plan

| Workflow | Cadence | Output |
|---|---|---|
| Goal Drift Check | Weekly (Sunday) | Surfaces goals falling behind projection |
| Annual Review | January 1st | Year-over-year goal progress narration |
| Scenario Walk-Through | On-demand | AI walks user through what a comparator output means |
| Milestone Approach Alert | Triggered | When approaching major milestone (FI date, retirement age) |

### 6.8 State shape

```js
// Adds to EMPTY:
planGoals:     {},  // id -> { id, type, name, targetAmount, targetDate, currentAmount, linkedAccountIds }
planScenarios: {},  // id -> { id, type, inputs, computedAt }  ← saved scenarios for revisit
planAssumptions: {  // single record
  expectedReturn: 7.0,
  inflationRate: 3.0,
  expectedRetirementAge: 60,
  expectedRetirementBracket: 22,
},
```

---

## 7. Flow Tax — `/money/tax`

Domain: Tax awareness — bracket projection, harvest opportunities, deadlines, year-end planning. **Observational and educational only — never tax advice.**

### 7.1 Pages within Flow Tax

| Sub-page | Path |
|---|---|
| Overview | `/money/tax` |
| Current Year | `/money/tax/current` |
| Opportunities | `/money/tax/opportunities` |
| Year-End Checklist | `/money/tax/year-end` |
| Past Years | `/money/tax/history` |
| Concepts | `/money/tax/concepts` |

### 7.2 Overview cards

| Card | Shows |
|---|---|
| Projected Bracket | Current year MAGI projection → bracket (federal + state if FL = 0) |
| Effective Rate | YTD effective rate vs last year |
| Withholding Status | Projected refund/owed |
| Tax-Advantaged YTD | Contributions vs limits across all accounts |
| Harvestable Losses | Total paper losses in taxable accounts |
| Deadlines | Next quarterly payment, contribution deadline, filing deadline |

### 7.3 Current Year page

Detailed view of current tax year position:
- Income sources (W-2, 1099, K-1, capital gains, dividends)
- Above-the-line deductions
- Standard vs itemized (estimate of itemized)
- AMT exposure (if applicable)
- Net Investment Income Tax exposure (MAGI > thresholds)
- Additional Medicare Tax exposure
- Quarterly payments made vs required

### 7.4 Opportunities page

Observational only. Lists tax-aware opportunities. **Never recommends action.**

| Opportunity Type | Surface Condition |
|---|---|
| Tax-loss harvesting | Holding has unrealized loss > $500 |
| Charitable bunching | Itemized borderline + givable position |
| HSA contribution gap | YTD contribution < limit, account exists |
| Roth conversion window | Low-income year + tax-deferred balance |
| Capital gains harvest | In 0% LTCG bracket + appreciated taxable holding |
| FSA forfeiture risk | FSA balance > expected EOY claims |
| Backdoor Roth window | High MAGI + Traditional IRA balance = $0 |
| Mega backdoor Roth | 401(k) plan allows after-tax + in-service rollover |

Each opportunity card explains:
- The concept (with link to full explainer)
- Why it might apply to the user's situation
- What the user would need to consider
- Refer-out: "For specifics, consult a CPA or EA"
- Link to AICPA find-a-CPA or IRS EA search

### 7.5 Year-End Checklist page

Generated December 1st each year, refreshed weekly through Dec 31:
- Estimated quarterly payments (Q4 due Jan 15)
- IRA contribution deadline (April 15 next year)
- Roth conversion deadline (Dec 31)
- HSA contribution deadline (April 15 next year)
- 401(k) contribution deadline (Dec 31)
- FSA grace period / use-it-or-lose-it
- RMD deadline (Dec 31, if applicable)
- Charitable giving cutoff (Dec 31)
- Tax-loss harvesting cutoff (wash sale rule applies through Dec 31)
- W-4 adjustment for next year (if withholding off)

### 7.6 Past Years page

Manual entry of past year tax returns (or PDF parse if uploaded):
- Year-over-year AGI / taxable income trend
- Year-over-year effective rate trend
- Year-over-year deductions / credits
- Year-over-year tax-advantaged contributions

Useful for trend-spotting and audit preparation.

### 7.7 Concepts page

Tax-specific educational library:

| Category | Concepts |
|---|---|
| Tax-Advantaged Accounts | All account types with contribution rules |
| Tax Strategies | TLH, TGH, asset location, Roth conversion, mega backdoor |
| Special Income | RSU, ISO, NSO, ESPP, K-1, rental income, royalties |
| Deductions | Standard, itemized, above-the-line, QBI |
| Credits | Saver's credit, child tax credit, EITC, AOTC, LLC |
| Estate/Gift | Annual gift exclusion, lifetime exemption, step-up basis |
| Estimated Taxes | Safe harbor, underpayment penalty, quarterly schedule |
| Capital Gains | Short vs long-term, wash sale, 0% bracket, NIIT |

### 7.8 AI workflows for Flow Tax

| Workflow | Cadence | Output |
|---|---|---|
| Quarterly Tax Position Update | Mar 31, Jun 30, Sep 30, Dec 15 | Bracket projection + withholding adequacy |
| Year-End Tax To-Do | Dec 1 | Personalized checklist of remaining actions |
| Estimated Payment Reminder | Apr 10, Jun 10, Sep 10, Jan 10 | Quarterly payment due in 5 days |
| Tax-Loss Harvest Watch | Real-time | Holdings with growing paper losses |
| Wash Sale Watcher | Real-time | Flags potential wash sale conditions |

### 7.9 State shape

```js
// Adds to EMPTY:
taxYears:        {},  // year -> { agi, taxable, federal, state, effectiveRate, contributions, ... }
taxOpportunities: {}, // id -> { id, type, condition, surfacedAt, dismissedAt }
taxAssumptions: {     // single record
  filingStatus: 'single',     // or 'mfj', 'mfs', 'hoh', 'qw'
  state: 'FL',
  numDependents: 0,
},
```

### 7.10 Critical UX rules

- Every tax page has a prominent "Not tax advice — consult a CPA" banner
- "Refer to a CPA" links are first-class CTAs, not afterthoughts
- The classifier (see §10) treats tax questions with the tightest classification — anything specific routes to refer-out
- Never auto-execute a tax strategy (e.g. never auto-place tax-loss-harvest trades via Alpaca)

---

## 8. Flow Property — `/money/property`

Domain: Real estate tracking — primary residence, rental properties, watched properties. Plus educational concepts.

### 8.1 Pages within Flow Property

| Sub-page | Path |
|---|---|
| Overview | `/money/property` |
| Properties | `/money/property/owned` |
| Rentals | `/money/property/rentals` |
| Watchlist | `/money/property/watchlist` |
| Calculators | `/money/property/calculators` |
| Concepts | `/money/property/concepts` |

### 8.2 Data sources

- **Manual entries** primarily (purchase price, mortgage details, monthly costs)
- **Free APIs for value tracking:** [RentCast](https://www.rentcast.io) free tier (50 calls/mo), [ATTOM Data](https://api.developer.attomdata.com) free tier
- **Free mortgage rate data:** [Freddie Mac PMMS](https://www.freddiemac.com/pmms) (weekly survey, free)

### 8.3 Overview cards

| Card | Shows |
|---|---|
| Total Equity | Sum of equity across all owned properties |
| Properties Summary | Count + total value + total mortgage balance |
| Rental Cash Flow | Net monthly + annual across rentals |
| LTV Distribution | Loan-to-value ratio per property |
| Next Refi Opportunity | If any property's rate > current market rate + threshold |

### 8.4 Properties page (owned)

For each owned property:
- Address, type (primary, secondary, rental, vacant)
- Purchase price + date
- Current estimated value (from API or manual)
- Mortgage details: balance, rate, term remaining, monthly P&I
- Other monthly costs: taxes, insurance, HOA, utilities, maintenance reserve
- Equity calculation: value − mortgage balance
- Appreciation: % change since purchase (annualized + total)
- LTV ratio
- Property tax history
- Improvements log (for cost basis tracking)

### 8.5 Rentals page

For each rental property:
- All "owned" fields above
- Monthly rent income
- Per-month income statement: rent − mortgage − tax − insurance − HOA − maintenance reserve − management fee − vacancy reserve = net cash flow
- Annualized cash flow
- Cap rate (NOI / property value)
- Cash-on-cash return (annual cash flow / cash invested)
- 1% rule check (monthly rent / purchase price >= 1%)
- 50% rule check (expenses + maintenance approx 50% of rent)
- Vacancy tracking
- Tenant log (lease dates, deposit, notes)

### 8.6 Watchlist page

Properties the user is considering but doesn't own:
- Address, listing details
- Comp pulled from API
- Quick-calculator: at $X purchase price, $Y down, $Z mortgage rate → estimated cash flow + cap rate
- Per-watch notes
- Status tracker (researching / made offer / under contract / passed)

### 8.7 Calculators page

| Calculator | Computes |
|---|---|
| Cap Rate | NOI / property value |
| Cash-on-Cash Return | Annual cash flow / cash invested |
| DSCR | NOI / annual debt service |
| Mortgage Payment | Principal + interest by amortization |
| Refi Worth-It | Current vs new rate + closing costs + break-even months |
| BRRRR Projection | Buy + Rehab + Rent + Refi + Repeat over time |
| 1031 Exchange | Capital gains deferral on like-kind exchange |
| Cost Segregation | Accelerated depreciation potential |
| Rent vs Buy | Monthly cost comparison + opportunity cost |
| Investment Property Tax | Depreciation + deductible expenses |

### 8.8 Concepts page

Real estate educational library:

| Category | Concepts |
|---|---|
| Strategies | BRRRR, house hack, live-in flip, buy-and-hold, turnkey, syndication |
| Tax | Depreciation, cost segregation, 1031 exchange, opportunity zones, passive activity rules |
| Financing | Conventional, FHA, VA, DSCR loan, hard money, HELOC, cash-out refi |
| Analysis | Cap rate, cash-on-cash, IRR, NPV, gross rent multiplier |
| Management | Self-manage vs PM, screening, lease structures, eviction processes |
| Exit | Refi-to-pull-cash, sell-and-1031, sell-to-pay-off-other, inherit step-up |

### 8.9 AI workflows for Flow Property

| Workflow | Cadence | Output |
|---|---|---|
| Monthly Rental P&L | Last day of month | Per-rental income statement |
| Quarterly Property Value Update | Quarter end | API pull of estimated values |
| Refi Opportunity Watch | Weekly | Flags properties where current rate > market + threshold |
| Tax Year Prep | Dec 15 | Generates property-tax-relevant summary for CPA |

### 8.10 State shape

```js
// Adds to EMPTY:
properties:           {},  // id -> { id, address, type, purchaseDate, purchasePrice, value, mortgage, ... }
propertyMortgages:    {},  // id -> { id, propertyId, balance, rate, term, payment, ... }
propertyRentals:      {},  // id -> { id, propertyId, monthlyRent, leaseStart, leaseEnd, tenant, ... }
propertyTransactions: {},  // id -> { id, propertyId, date, type, amount, category, notes }
propertyWatchlist:    {},  // id -> { id, address, askingPrice, capRate, notes, status }
```

---

## 9. Cross-Module Synthesis — The Umbrella's Real Value

The reason Flow Money is an umbrella, not five separate features, is **synthesis** — observations only possible by reading across modules.

### 9.1 Cross-Module Synthesis Workflow

Runs daily at 6:30 AM (before the Overview page loads its 7:00 cards):

```
1. Pull current state from Cash, Invest, Plan, Tax, Property
2. Run 20+ synthesis rules against the combined dataset
3. Score each surfaced observation by relevance + urgency + uniqueness
4. Pick top 3-5 for Overview "Worth Knowing This Week"
5. Pick top 1 educational concept for "Card of the Week"
6. Generate AI narrative summary
7. Pass through compliance classifier
8. Write to observations slice
```

### 9.2 Example synthesis rules

| Rule | Modules | Output |
|---|---|---|
| 401(k) underfunded vs match | Invest + Cash | "$X/yr of employer match is being left on the table" |
| Refi pays for IRA gap | Property + Cash + Invest | "Refi savings could fund your IRA contribution gap" |
| Bracket-aware Roth window | Tax + Plan + Invest | "Low-income year — Roth conversion window may be relevant" |
| Spending drift vs goal | Cash + Plan | "At current cash flow drift, [goal] will arrive [X] months late" |
| Allocation drift vs life stage | Invest + Plan | "Drift exceeds threshold based on time-to-retirement" |
| Cash hoard vs opportunity | Cash + Invest | "$X above emergency fund threshold sitting in checking" |
| Property tax bracket awareness | Property + Tax | "Selling [property] this year would push into [bracket]" |
| Subscription audit vs goals | Cash + Plan | "Subscriptions = $Y/mo. Redirecting could hit [goal] [X] months earlier" |
| HSA superfund opportunity | Cash + Tax + Invest | "HSA contribution window + capacity = $X tax savings" |
| Wash sale risk | Tax + Invest | "Recent loss harvest + recent purchase = wash sale exposure" |

### 9.3 The narrative AI

The synthesis workflow doesn't just list observations — it narrates them:

```
"Quick read on your money this week: cash position is healthy and your
savings rate held above your 30% target for the third month running. The
thing worth attention: your 401(k) contribution pace is going to miss the
employer match by about $400 this year. You have room in your cash flow
to bump it. Separately, your dining category is 28% above your 90-day
average — worth a glance.

On the tax side, you've still got 47 days to top up your IRA for the year,
and there's a $1,240 paper loss in your VTI taxable position if you wanted
to learn about tax-loss harvesting. Educational only — not advice.

Worth knowing: your Roth conversion window concept card is relevant this
year because of your bracket position. Take a look when you have time.

The rest looks routine. No urgent moves."
```

That kind of summary is **the product**. No competitor has this, and you can build it with local llama3.2:3b + structured data.

---

## 10. Compliance Architecture

The most important architectural decision in Flow Money. Without this, the umbrella is legally unshippable.

### 10.1 Four-layer safety system

| Layer | Function | Where it lives |
|---|---|---|
| 1. Content classifier | Labels every AI response as educational/observational/advisory/transactional | `src/lib/money/complianceClassifier.js` |
| 2. Response router | Educational/observational → display · Advisory → rewrite · Transactional → refer-out | `src/lib/money/responseRouter.js` |
| 3. Persistent disclaimer | Non-dismissable footer on every `/money/*` page | `src/components/money/MoneyDisclaimer.jsx` |
| 4. Audit log | Local-only log of every classified response | `~/.flowagent/money/audit.db` (SQLite) |

### 10.2 Classifier implementation

```js
// src/lib/money/complianceClassifier.js

const CLASSIFIER_PROMPT = `
You are a financial content classifier. Read the text and output ONE label:

- educational:    Explains concepts, defines terms, walks through frameworks generally
- observational:  States facts about the user's actual financial data
- advisory:       Tells the user what they should do; recommends specific actions
- transactional:  Recommends a specific trade, allocation %, or transaction

Output exactly one word.

Text:
"""
{response}
"""
`

export async function classifyResponse(response) {
  const result = await ollama.generate({
    model: 'llama3.2:3b',
    prompt: CLASSIFIER_PROMPT.replace('{response}', response),
    options: { temperature: 0, num_predict: 5 },
  })
  const label = result.response.trim().toLowerCase()
  return ['educational', 'observational', 'advisory', 'transactional'].includes(label)
    ? label
    : 'advisory'  // safe default — if unclear, treat as advisory and rewrite
}
```

### 10.3 Response routing

```js
// src/lib/money/responseRouter.js

const STANDARD_DISCLAIMER = `
Flow Money provides educational information only.
Not investment, tax, legal, or financial advice.
For decisions specific to your situation, consult a licensed professional.
`

export async function routeMoneyResponse(userQuestion, draftResponse) {
  const label = await classifyResponse(draftResponse)
  await auditLog({ userQuestion, draftResponse, label })

  switch (label) {
    case 'educational':
    case 'observational':
      return {
        text: draftResponse,
        disclaimer: STANDARD_DISCLAIMER,
        classification: label,
      }

    case 'advisory':
      const rewrite = await ollama.generate({
        prompt: `Rewrite as educational content only. Do not tell the user what
                 to do. Explain the concepts and considerations. End with:
                 "The choice is yours."

                 Original: ${draftResponse}`,
      })
      await auditLog({ userQuestion, draftResponse, label, rewritten: rewrite.response })
      return {
        text: rewrite.response,
        disclaimer: STANDARD_DISCLAIMER + '\n\nRewritten from initial draft for educational framing.',
        classification: label,
        wasRewritten: true,
      }

    case 'transactional':
      const referOut = await generateReferOut(userQuestion)
      await auditLog({ userQuestion, draftResponse, label, blocked: true })
      return {
        text: referOut,
        disclaimer: STANDARD_DISCLAIMER,
        classification: label,
        wasBlocked: true,
      }
  }
}

async function generateReferOut(userQuestion) {
  return `That's a specific decision I can't make for you. Here's general info
on the concept, and 3 professionals near you who can advise on your situation:

[lookup AICPA find-a-CPA by ZIP]
[lookup IRS EA search by ZIP]
[lookup state-specific financial advisor directory]`
}
```

### 10.4 Audit log schema

```sql
-- ~/.flowagent/money/audit.db (SQLite, local only, NEVER synced)
CREATE TABLE money_audit_log (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  module TEXT NOT NULL,                  -- 'cash' | 'invest' | 'plan' | 'tax' | 'property' | 'umbrella'
  user_question TEXT NOT NULL,
  ai_response_draft TEXT NOT NULL,
  classification TEXT NOT NULL,
  ai_response_final TEXT NOT NULL,
  was_rewritten INTEGER NOT NULL DEFAULT 0,
  was_blocked INTEGER NOT NULL DEFAULT 0,
  user_action TEXT                       -- 'viewed' | 'dismissed' | 'acted-on' | 'referred-out'
);
CREATE INDEX idx_audit_timestamp ON money_audit_log(timestamp);
CREATE INDEX idx_audit_classification ON money_audit_log(classification);
```

Audit log is local only, never synced anywhere. Provides evidence the classifier ran on every response if ever needed.

### 10.5 Disclaimer component

```jsx
// src/components/money/MoneyDisclaimer.jsx

const FIRST_30_DAYS_KEY = 'flow_money_first_use'

export function MoneyDisclaimer() {
  const firstUse = localStorage.getItem(FIRST_30_DAYS_KEY) || (() => {
    const now = Date.now()
    localStorage.setItem(FIRST_30_DAYS_KEY, String(now))
    return String(now)
  })()
  const within30Days = (Date.now() - Number(firstUse)) < 30 * 86400_000

  return (
    <div className={`
      ${within30Days
        ? 'sticky bottom-0 p-3 bg-amber-950/40 border-t border-amber-700/30'
        : 'mt-8 px-3 py-2 text-[10px] text-white/40 text-center'}
    `}>
      ⓘ Flow Money provides educational information and tools only.
      It is not investment, tax, legal, or financial advice. For decisions
      specific to your situation, consult a licensed professional.
      Past performance does not guarantee future results.
    </div>
  )
}
```

### 10.6 Refer-out directory integrations

Free directories integrated for refer-outs:

| Need | Directory | URL pattern |
|---|---|---|
| CPA | AICPA Find-a-CPA | `https://www.aicpa-cima.com/forms/findacpa?zip={zip}` |
| Enrolled Agent | IRS EA Search | `https://irs.treasury.gov/rpo/rpo.jsf?zip={zip}` |
| Fee-only Advisor | NAPFA | `https://www.napfa.org/find-an-advisor?zip={zip}` |
| Fiduciary RIA | XY Planning Network | `https://www.xyplanningnetwork.com/find-an-advisor?zip={zip}` |
| Real Estate Agent | Realtor.com | `https://www.realtor.com/realestateagents/{zip}` |
| Estate Attorney | State bar association | varies by state |

Each refer-out result shows 3 nearby professionals with specialty matching the question. User clicks → opens directory page.

---

## 11. AI Workflow Catalog (consolidated)

All Flow Money workflows in one place. Pattern matches existing `workflowData.js` structure (will need `wf_money_*` IDs).

| Workflow | Module | Cadence | Trigger |
|---|---|---|---|
| Daily Cash Briefing | Cash | Daily 7:00 AM | Scheduled |
| Weekly Subscription Audit | Cash | Fridays 9:00 AM | Scheduled |
| Month-End Wrap | Cash | Last day of month | Scheduled |
| Anomaly Watch | Cash | Real-time | Transaction add |
| Quarterly Allocation Review | Invest | First Monday of quarter | Scheduled |
| Earnings Calendar Watch | Invest | Daily 9:00 AM | Scheduled |
| Contribution Window Alert | Invest | Monthly + quarterly + year-end | Scheduled |
| Concept of the Week | Invest | Weekly Monday | Scheduled |
| Allocation Drift Alert | Invest | Real-time | Drift > threshold |
| Goal Drift Check | Plan | Weekly Sunday | Scheduled |
| Annual Review | Plan | January 1st | Scheduled |
| Scenario Walk-Through | Plan | On-demand | User-initiated |
| Milestone Approach Alert | Plan | Triggered | Approaching milestone |
| Quarterly Tax Position | Tax | Mar 31, Jun 30, Sep 30, Dec 15 | Scheduled |
| Year-End Tax To-Do | Tax | Dec 1 | Scheduled |
| Estimated Payment Reminder | Tax | 5 days before quarterly | Scheduled |
| Tax-Loss Harvest Watch | Tax | Real-time | Holding loss > threshold |
| Wash Sale Watcher | Tax | Real-time | Transaction pattern |
| Monthly Rental P&L | Property | Last day of month | Scheduled |
| Quarterly Property Update | Property | Quarter end | Scheduled |
| Refi Opportunity Watch | Property | Weekly | Scheduled |
| Tax Year Prep | Property | Dec 15 | Scheduled |
| **Cross-Module Synthesis** | Umbrella | Daily 6:30 AM | Scheduled |

---

## 12. Free Data Sources Used

No new monthly spend. All APIs free for personal use:

| Data | Source | Notes |
|---|---|---|
| Stock quotes + fundamentals | Alpaca (existing) | Free tier covers needed endpoints |
| Stock fundamentals (fallback) | yfinance (Yahoo Finance) | Unofficial Python lib, free, used via daemon |
| Earnings calendar | Alpaca | Free |
| Economic indicators | FRED API | Free, unlimited |
| Mortgage rates | Freddie Mac PMMS | Free weekly survey |
| IRS contribution limits | IRS.gov public data | Annual scrape |
| Tax brackets | IRS.gov public data | Annual scrape |
| Social Security calc | SSA Quick Calculator formulas | Public |
| Property values | RentCast | Free tier 50 calls/mo |
| Property values (fallback) | ATTOM Data | Free tier |
| Property comps | RentCast | Free tier |
| CPA directory | AICPA | Free public search |
| EA directory | IRS RPO | Free public search |
| RIA directory | NAPFA, XYPN | Free public search |
| Cost of living | Numbeo | Free tier |

---

## 13. Build Order

Estimated hours assume Education-only Model A. Each phase ships independently after Phase 0.

| Phase | Deliverable | Hours | Depends on | Critical |
|---|---|---|---|---|
| **0** | Compliance classifier + disclaimer + audit log infra | 4 | None | **Required first** |
| **1** | `/money` umbrella nav + Overview landing page shell | 4 | Phase 0 | Yes |
| **2** | Flow Cash module (manual + CSV import) | 12 | Phases 0-1 | High value |
| **3** | Flow Invest module (Alpaca + manual + concepts) | 14 | Phases 0-1 | Pairs with Flow Trade |
| **4** | Flow Plan module (goals + scenarios + comparators) | 16 | Phases 0-3 | Killer feature |
| **5** | Flow Tax module (observational + IRS data + refer-out) | 10 | Phases 0-3 | Required for completeness |
| **6** | Flow Property module (manual + free APIs + calculators) | 12 | Phases 0-1 | Optional based on user need |
| **7** | Cross-Module Synthesis workflow + Overview "Worth Knowing" | 8 | Phases 2-6 | The umbrella's value |
| **8** | All AI workflows wired (24 workflows) | 12 | Phases 0-7 | Polish + automation |
| **9** | Refer-out directory integration across modules | 4 | Phase 0 | Compliance requirement |

**Total: ~96 hours** spread across releases. Phase 0 is non-negotiable.

**Recommended v1 ship:** Phases 0, 1, 2, 3, 5 (Cash + Invest + Tax) = ~44 hours. Plan + Property + Synthesis as v2.

---

## 14. State Slices Summary

All slices added to `src/store/useStore.js` EMPTY:

```js
// Flow Cash
cashAccounts: {},
cashTransactions: {},
cashBudgets: {},
cashSubscriptions: {},
cashGoals: {},

// Flow Invest
investAccounts: {},
investHoldings: {},
investTargetAlloc: {},
investContributions: {},

// Flow Plan
planGoals: {},
planScenarios: {},
planAssumptions: {},

// Flow Tax
taxYears: {},
taxOpportunities: {},
taxAssumptions: {},

// Flow Property
properties: {},
propertyMortgages: {},
propertyRentals: {},
propertyTransactions: {},
propertyWatchlist: {},

// Cross-module
moneyObservations: {},      // Synthesis output, dated
moneyConcepts: {},          // Educational library cache
moneyReferrals: {},         // Refer-out events logged
```

---

## 15. What Flow Money Does NOT Do

To prevent feature creep into regulated or risky territory:

- ❌ Generate specific allocations
- ❌ Recommend specific securities, bonds, or funds
- ❌ Auto-execute any trade based on AI output
- ❌ File taxes (TurboTax/H&R Block territory + IRS scrutiny)
- ❌ Connect AI output directly to transactions
- ❌ Personalized investment plans
- ❌ Predictions of specific returns
- ❌ Brand specific products as recommendations
- ❌ Credit score advice (FCRA territory)
- ❌ Insurance recommendations (state insurance broker regs)
- ❌ Legal advice
- ❌ Loan brokering
- ❌ Cryptocurrency trading recommendations (or really anything beyond educational concepts)
- ❌ Day-trading guidance
- ❌ Recommending specific real estate purchases or sales

---

## 16. What Flow Money DOES Do (the positive frame)

- ✅ Track every dollar across cash, invest, tax-advantaged accounts, real estate
- ✅ Explain every concept in plain English with worked examples
- ✅ Run every calculator you'd ever want to run on your money
- ✅ Surface 3-5 observations weekly grounded in your real data
- ✅ Compare decision options side-by-side without picking a winner
- ✅ Track deadlines and contribution windows
- ✅ Spot opportunities (TLH, HSA gap, Roth window) and explain them
- ✅ Refer you to nearby licensed professionals when you need real advice
- ✅ Automate the boring stuff (briefings, audits, anomaly detection)
- ✅ Keep an audit log so you can verify what AI told you and when
- ✅ Synthesize across modules — the umbrella's unique value

---

## 17. Anti-Pattern List (Flow Money additions to cumulative list)

- **#64:** Never generate specific allocations or recommendations from AI for any money question
- **#65:** Every money-related AI response must pass through the classifier before display
- **#66:** Every comparator outputs both sides with break-even points — never label a winner
- **#67:** Audit log is non-syncing, local only — legal protection, not shared data
- **#68:** Refer-out to licensed professionals is a first-class feature, not a fallback
- **#69:** Persistent disclaimer on every `/money/*` page — non-dismissable for first 30 days
- **#70:** Cross-module synthesis is the umbrella's reason for existing — don't ship modules without it
- **#71:** Never auto-execute a tax strategy via Alpaca or any connected broker
- **#72:** Default classifier behavior is "advisory" — when unclear, treat as advisory and rewrite
- **#73:** Free API tiers must be respected — never exceed RentCast 50/mo, ATTOM free tier, etc.
- **#74:** Manual entry must remain a first-class path — no feature requires an API connection

---

## 18. Brand Voice for Flow Money

Tone calibration for every AI response within Flow Money:

- **Direct, not preachy.** "Your dining is 28% above average" not "You may want to consider whether your dining spending aligns with your values."
- **Concrete, not vague.** "Roth conversion windows open when income drops" not "There may be tax planning opportunities."
- **Educational, not parental.** "Here's how this works" not "You should know that..."
- **Confident, not hedging.** "The math says X" not "It might be the case that X."
- **Refer out without apology.** "This needs a CPA" not "I'm sorry, I can't help with that — please consult a professional."
- **Acknowledge limits without disclaimers in every sentence.** Disclaimer lives in the footer; don't repeat it inline unless required by classification.

---

## 19. Success Criteria

How to know Flow Money is working at maturity:

1. **You can answer any "where do I stand?" question in <10 seconds** by glancing at the Overview
2. **You haven't googled a money concept in 6 months** because Flow Money already had the explainer
3. **You've referred out to a CPA at least once** from a Flow Tax suggestion — and the audit log proves the classifier ran first
4. **Your cross-module synthesis catches at least one annual insight** you'd have otherwise missed
5. **You've used at least 5 scenario comparators** to make real decisions (Roth vs Trad, refi, etc.)
6. **The audit log has 1,000+ entries with zero advisory-classified responses reaching the user unrewritten**

---

## 20. Open Questions

1. **Compliance classifier: local llama3.2:3b only, or also a cloud LLM (via Pollinations) for verification?** Recommend local-only for v1 — keeps everything offline, audit log is the trust anchor.
2. **Phase 0 timing: ship before any UI, or build in parallel with Phase 1?** Recommend before any UI. Building the classifier first means every subsequent phase is automatically gated.
3. **CSV import schema: build for one canonical format, or auto-detect common formats (Mint export, YNAB export, generic OFX)?** Recommend auto-detect — drops user activation cost dramatically.
4. **Manual entry vs API priority: how much engineering on manual-entry UX vs API integrations?** Recommend prioritize manual UX — APIs change, manual is forever.
5. **Multi-currency support: v1 or v2?** Recommend v2 unless you have international holdings now.
6. **Joint accounts: model as separate user or shared visibility on accounts?** Recommend v2 — solo-user assumption for v1.
7. **Tax filing-ish features: pure refer-out, or build a "tax document organizer" (collect 1099s, W-2s, generate CPA-ready summary)?** Recommend the organizer in v2 — high value, low legal risk.

Answer those and the v1 build spec (Phases 0-3 + 5) becomes a ~50-page Claude-implementation handoff.
