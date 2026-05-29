# Money Flow — Full Feature Specification (v2)

**Status:** Replaces `FlowAgent-Flow-Money-Full-Feature-Spec.md` as the active design.
**Rename:** Flow Money → **Money Flow** everywhere (route, label, file references, memory).
**Audience:** Just me. This is my private in-house tool inside FlowAgent. Not for outside users.
**Relationship to Sayvings:** None. Sayvings is a separate SaaS product I own. Money Flow shares the *problem space* (weekly budget, 401k, debt elimination), not code, branding, or links.
**Date:** 2026-05-29

---

## 0. The one-paragraph design brief

Money Flow is a calm, guiding money workspace. It opens with a one-time onboarding that learns my current financial standing (income, bills, debts, retirement accounts, goals), then drops me on a landing screen with **one big number** — what I have left to spend this week — a stepped-area chart with **four buckets** (Bills / Spending / Saving / Investing), and three taps to act. Every sub-tool (401k Planner, Debt Eliminator, Goals) follows the same DNA: one anchor number, one visual, minimal controls. The planners are **guiding, not lecturing** — they make direct recommendations *for me* and immediately show "if you follow this, here's what happens" with concrete dollar figures. No card grids. No 12-tile dashboards. No cognitive overload.

---

## 1. What changes vs the v1 Flow Money spec

| Area | v1 (Flow Money) | v2 (Money Flow) |
|---|---|---|
| Name | Flow Money | **Money Flow** |
| Route | `/money` | `/money-flow` (alias `/money` for redirect) |
| Landing | 6 tiles, 5 status cards, "worth knowing" section, recent workflows, weekly card, footer disclaimer | **One number + one stepped chart + three actions.** Everything else moves behind the chart's bucket taps. |
| Onboarding | None — user dropped into empty dashboard | **Guided intake first.** 6-step conversational flow with FlowAI. No planner opens until onboarding completes. |
| Tone | Education-only, refers-out compliance theater | **Guiding for me personally.** Real recommendations with computed outcomes. (Disclaimers stay — but they sit at the bottom, not in front of every action.) |
| Chart language | Mixed — some bars, some donuts, some lists | **One canonical chart family** based on the stepped-area reference. All charts inherit the same rhythm. |
| 401(k) | Education-only calculators that refuse to recommend | **Guiding 401(k) planner** that says "contribute X% to capture full match, then redirect to Roth IRA" with computed lifetime impact |
| Debt | Lived inside Flow Cash as a sub-tab | **Debt Eliminator** is a first-class top-level tool with its own landing |
| Weekly budget | Lived in Flow Cash > Budgets | **Weekly Budget** is the anchor of the entire app — not a sub-page |
| Card density on landing | ~12 distinct UI surfaces | **3 visible surfaces** (anchor number, chart, action row) |

**What stays from v1:** the underlying modules (Cash / Invest / Plan / Tax / Property), the 401(k) calculator math, the IRS limits file, the compliance disclaimer component, the AI workflow catalog, the no-Plaid / no-Stripe rule.

---

## 2. The chart language — the screenshot, translated to FlowAgent

The reference: a stepped-area breakdown chart with one big anchor number (`$20,671`), a single time selector (`This week ▾`), four labeled buckets, the selected bucket highlighted in accent color, a floating tooltip showing the bucket value + share + delta, and generous whitespace.

### 2.1 Money Flow's adapted version

```
┌─────────────────────────────────────────────────────────────┐
│  This Week                                    This week ▾   │
│  ────────────────                                            │
│  $312 left to spend                                          │
│  of $480 weekly                                              │
│                                                              │
│   ┌──┐                                                       │
│   │  │┌──┐                       ┌──┐                        │
│   │  ││  │  ┌──┐                 │  │                        │
│   │  ││  │  │  │  ┌────┐         │  │                        │
│   │  ││  │  │  │  │ ◆◆ │  ┌──┐   │  │                        │
│   │  ││  │  │  │  │ ◆◆ │  │  │   │  │                        │
│   └──┘└──┘  └──┘  └────┘  └──┘   └──┘                       │
│   Bills   Groceries Gas   Fun   Saved  Invested              │
│                            ╰────────╯                        │
│                            $76 spent on Fun                  │
│                            16% of week · +$12 vs last week  │
└─────────────────────────────────────────────────────────────┘
   [ Log spend ]   [ Plan next week ]   [ Ask FlowAI ]
```

Specifically:

**Top-left anchor (the only number that matters on landing):**
- Label: `This Week` in `text-xs`, `text-secondary`
- Number: `$312 left to spend` in `text-4xl`, `font-display`, `font-semibold`. Color: brand teal (`#14b8a6`) if positive, purple-dim if zero, soft red if negative.
- Subline: `of $480 weekly` in `text-sm`, `text-tertiary`

**Top-right time selector (the only top-right control):**
- Single dropdown: `This week ▾` · Options: This week / Last week / This month / Custom range
- No filter chips. No "+ Add widget". No layout toggle.

**The chart (stepped-area, brand-adapted):**
- Background: glass surface (`--color-bg-glass`) with a faint dotted pattern at `0.03` opacity
- Bars: vertical bars per category, color = teal gradient (`#14b8a6` → `#0d9488`) for "money flowing in/out as planned", purple (`#a855f7` → `#7c3aed`) for the **selected** bucket, plus a subtle highlight ring around the selected bucket
- Selected state uses a **filled diagonal pattern** inside the bar (the `◆◆` in the ASCII) — recalls the screenshot's textured highlight
- Bucket count cap: **6 max**, **4 default**. Never more.
- X-axis labels in `text-xs`, `text-tertiary`. No Y-axis labels (the tooltip replaces them).
- No legend. The labels under the bars *are* the legend.

**Floating tooltip (matches the screenshot's pill):**
- Appears centered under the selected bucket
- Three lines:
  - Line 1: `$76 spent on Fun` (heavy, `text-base`)
  - Line 2: `16% of week · +$12 vs last week` (`text-xs`, with `↑` arrow tinted teal/red based on whether the delta is good or bad for this bucket — `up` is good for Saved, bad for Fun)
  - Line 3 (only if relevant): `Cap: $80` (`text-xs`, `text-tertiary`) so I see how close I am to the budget for that bucket
- Glass background, `1px` purple border at `30%` opacity, soft drop shadow

**The action row (only 3 buttons, full-width on mobile, right-aligned on desktop):**
- `Log spend` — primary teal button, opens a 4-field quick form
- `Plan next week` — secondary glass button, opens the Weekly Budget Planner
- `Ask FlowAI` — tertiary glass button with a small ✨ icon, opens QuickChat scoped to Money Flow context

**Nothing else on the landing.** No "Net worth" card. No "5 status cards." No "Educational card of the week." No disclaimer banner. If I want any of that, it's one tap into a bucket or one of the three actions.

### 2.2 Where this chart language repeats

Same DNA across every sub-tool's landing:

| Sub-tool | Anchor number | Buckets / segments | Time selector |
|---|---|---|---|
| Weekly Budget (the app landing) | `$X left to spend this week` | Bills / Groceries / Gas / Fun / Saved / Invested | This week / Last week / Month / Custom |
| 401(k) Planner | `$X projected at retirement (age 65)` | Your contributions / Employer match / Growth / Tax savings | Year / 5yr / 10yr / Full horizon |
| Debt Eliminator | `$X total debt remaining` | Per debt account (max 6, rest aggregated to "Other") | Today / 6mo / 1yr / Payoff date |
| Goals | `$X to your goal` | Saved so far / Auto-saving / Manual / Remaining | This month / 3mo / 6mo / Full timeline |
| Net Worth (deep nav, not landing) | `$X net worth` | Assets / Investments / Property / Cash / minus Debt | Year over year |

One chart family. Inherited rhythm. The whole app feels like one product, not five.

### 2.3 Implementation note

- Use **Recharts** (already in the FlowAgent stack — check `package.json`)
- Build one component: `<MoneyFlowChart anchor={...} buckets={...} timeRange={...} onBucketSelect={...} />`
- Lives at `src/components/moneyFlow/MoneyFlowChart.jsx`
- All landings render `<MoneyFlowChart />` with different props. **One chart, infinite reuse.**
- Stepped-area is a `<BarChart>` with `radius={[8, 8, 0, 0]}` on bars + spacing between bars + custom tooltip — not an actual stepped path, the bars *give* the stepped feeling.

---

## 3. Onboarding — the part v1 was missing

Without this, the landing is just a beautiful chart of zeros. With this, the landing is *useful* the first time it loads.

### 3.1 Trigger

First time `/money-flow` is opened, or any time `onboardingCompletedAt === null` in state. A "Restart onboarding" link sits in Money Flow settings for the rare re-do.

### 3.2 Surface — a 6-step conversational intake, not a form

Looks like a FlowAI chat thread, but with one question per "turn" and structured inputs (number fields, toggles, sliders, multi-select chips). Glass panel centered on a dotted canvas — same backdrop the rest of FlowAgent uses (Canvas Design Language spec). Progress dots at the top: `● ○ ○ ○ ○ ○`.

**No skipping.** Each step is required. (I can mark "I don't know" on any field and FlowAI uses a reasonable default — see §3.5.)

### 3.3 The six steps

**Step 1 — Income (the easy starter)**
> "Hey JENO — let's set this up. What's your take-home pay?"
- Field: `$ ___ per [paycheck / week / 2 weeks / month / year]`
- Frequency dropdown — defaults to "every 2 weeks"
- Optional second income source (toggle: "I have another source")
- Optional bonus/variable income (toggle: "I get occasional bonuses or 1099 income")
- FlowAI computes annualized net and shows: `That's about $X/month after taxes already withheld. Sound right? ✓`

**Step 2 — Fixed bills (the slowest step — but worth it)**
> "What do you pay every month, no matter what?"
- Chip selector (multi-select) with common categories: Rent / Mortgage / Car payment / Insurance / Phone / Internet / Streaming / Utilities / Gym / Other
- Tap a chip → inline `$___` field + due-day dropdown (1–31 or "varies")
- Empty state shows a faint placeholder list with `$—` so I can see what I'm building toward
- FlowAI computes total and shows: `That's $X/month in fixed bills. Leaves $Y/month for everything else.`
- Power feature: tap "I'll connect my email later" → FlowAI offers to scan Gmail for subscriptions (uses existing Gmail connector — no Plaid needed). Saved to a list I review.

**Step 3 — Debt (the eye-opener)**
> "Any debt? Be honest — this is just for you."
- Toggle row: `Credit cards / Student loans / Auto loan / Personal loan / Medical / Other / None of the above`
- Per debt: balance, interest rate (APR), minimum payment, type
- If "None": skip to step 4
- If "I don't know my APR": FlowAI accepts `9%`, `15%`, `22%` quick-pick buttons with explainers ("Most cards are 18–24%")
- FlowAI shows: `Total: $X across N accounts. Combined minimums: $Y/month.` Then a soft, non-judgmental nudge: `We'll come back to this in Debt Eliminator after you finish setup.`

**Step 4 — Retirement & investments (the future-self step)**
> "What's set up for the long term?"
- 401(k) / 403(b) / TSP toggle
  - If yes: current balance, current contribution %, employer match formula (preset list: "100% up to 3%", "50% up to 6%", "100% up to 4%, then 50% up to 6%", "Other / I don't know"), vesting (immediate / cliff / graded)
- Roth IRA toggle
  - If yes: current year contributions to date
- Traditional IRA toggle
- Taxable brokerage toggle
- HSA toggle (if I have HDHP — FlowAI explains: "An HSA is the only triple-tax-advantaged account. If you have a high-deductible health plan, this matters.")
- FlowAI computes a "future you at 65" rough projection and shows it as a teaser. The full guidance comes from the 401(k) Planner in §6.

**Step 5 — Goals (the why)**
> "What's the money for, beyond bills?"
- Prompt with 4 quick-pick chips: `Emergency fund · Big purchase · Travel · Down payment` + `Other (custom)`
- Per goal: target amount, target date (or "no date"), priority (high / medium / low)
- Max 3 goals at onboarding (more can be added later — limiting forces clarity)
- FlowAI computes monthly contribution needed per goal and flags conflicts: `Your three goals need $X/month combined, but you have $Y/month available. We'll prioritize in Goals.`

**Step 6 — Money personality (the soft step that makes guidance personal)**
> "Last thing — how do you like to handle money decisions?"
- Three quick toggles, each on a soft slider 1–5:
  - **Risk comfort** — `Very safe ←→ Very aggressive` (defaults to 3, used by 401k allocation suggestions)
  - **Frugality** — `I like to spend ←→ I like to save` (defaults to 3, used by weekly budget allocation between Fun and Saved)
  - **Detail level** — `Just tell me what to do ←→ Show me all the math` (defaults to 2, used by FlowAI response verbosity in Money Flow context)
- Optional: "Anything else FlowAI should know about your money?" (free text, max 500 chars, fed into the Money Flow system prompt)

### 3.4 Completion

Final screen:
> "All set, JENO.
> Here's what we know:
> • $X net take-home / month
> • $Y fixed bills
> • $Z left for spending, saving, investing each month
> • N debts totaling $W
> • R retirement accounts
> • G goals
>
> Tap **Open Money Flow** to see your week."

The "Open Money Flow" button loads the weekly landing — and the chart is no longer zeros. Every bucket is populated from the onboarding inputs. FlowAI's first auto-message in the QuickChat side panel (silent until I open it): `Here's a starting weekly budget based on what you told me: $X for bills (pro-rated), $Y for groceries, $Z for gas, $A for fun, $B straight to savings, $C straight to investing. Tap "Plan next week" to adjust anything.`

### 3.5 "I don't know" handling

Every field has a "skip / I don't know" option. FlowAI uses defaults grounded in the data we *do* have:

- Unknown APR → 22% for credit cards, 7% for student loans, 7% for auto, 12% for personal
- Unknown match formula → `100% up to 3%` (most common per BLS data, cited)
- Unknown contribution % → 0% with a flag
- Unknown bill amount → US median by category (e.g., internet = $80, phone = $90, electricity = $130) with a "verify next week" reminder

All defaults are flagged with a small `~` icon in the bucket so I know which numbers are guessed vs known.

### 3.6 Onboarding state

```js
// src/lib/moneyFlow/state.js
moneyFlow: {
  onboarding: {
    startedAt: ISO,
    completedAt: ISO | null,
    currentStep: 1-6,
    income: { net: number, frequency: enum, additional: [], bonusAnnualEstimate: number },
    bills: [{ id, label, amount, dueDay, category, isAssumed: bool }],
    debts: [{ id, type, balance, apr, minPayment, isAssumed: bool }],
    retirement: { fourOhOneK: {...}, rothIra: {...}, tradIra: {...}, taxable: {...}, hsa: {...} },
    goals: [{ id, label, target, dueDate?, priority, monthlyNeeded }],
    personality: { riskComfort: 1-5, frugality: 1-5, detailLevel: 1-5, freeNote: string },
  },
  // ... rest of v1 state slices stay
}
```

### 3.7 Re-onboarding

Settings → "Restart Money Flow setup" — a confirm dialog explains: "This won't delete your transaction history or planner outputs, but it will overwrite your baseline numbers." Then the 6-step flow runs again, pre-filled with current values.

---

## 4. The landing — Weekly Budget anchor

Lives at `/money-flow`. The only screen in the app that loads when I tap "Money Flow" in the left rail. Description above in §2.1 covers the visual.

### 4.1 What it computes — the "$X left to spend this week" number

```
weeklyBudget       = (monthlyNetIncome × 12) / 52
weeklyFixedShare   = (sum(fixedBills) × 12) / 52
weeklyDiscretionary= weeklyBudget − weeklyFixedShare − weeklyAutoSavings − weeklyAutoInvesting

spentThisWeek      = sum(transactions where week == currentWeek and category != 'income')
leftToSpend        = weeklyDiscretionary − spentThisWeek
```

Crucially: **fixed bills are pro-rated**, not subtracted in lump on the week they're due. This means I see a smooth weekly number, not a "we're broke the week rent is due" spike. The chart still shows real bucket usage per week, but the headline number is steady.

### 4.2 Bucket tap behavior

Tap a bar → drills into that bucket's detail:
- `Bills` → list of upcoming + paid bills this week, with per-bill payment status
- `Groceries / Gas / Fun / Other discretionary` → transactions list filtered to that category, with "log spend" prefilled
- `Saved` → Goals view filtered to this month
- `Invested` → 401(k) / Roth / brokerage activity this month, with a single "see retirement planner" tap

Each drill page is itself a `<MoneyFlowChart />` with different `buckets` and an anchor number scoped to that bucket.

### 4.3 The QuickChat side panel — silent until needed

QuickChat is anchored to the right but **closed by default** on Money Flow landings. A small `Ask` button in the top-right (next to the time selector) opens it. When opened, FlowAI's first message is context-aware:

> "You've spent $X of $Y this week. Fun is 16% over last week's pace. Want me to suggest a way to bring it back in line, or are you good?"

(The context-aware behavior comes from the `RouteContextProvider` + `FEATURES` manifest in the [FlowAI Context Awareness spec](FlowAgent-FlowAI-Context-Awareness.md).)

### 4.4 What's NOT on landing (anti-overload list)

| v1 had it | v2 deletes it |
|---|---|
| Net worth card | Moved to deep nav `/money-flow/net-worth` (1 tap from settings) |
| Recent workflows | Moved to FlowAI side panel's history |
| Educational card of the week | Moved into FlowAI's proactive prompts when I open Ask |
| 5 status cards | Replaced by the 4 chart buckets |
| Persistent disclaimer footer | Moved to settings + a one-line link below the action row: `How Money Flow guides you →` |
| "Worth knowing this week" widget | Moved into FlowAI's proactive prompts |

---

## 5. Weekly Budget Planner — `/money-flow/plan-week`

Opened from the `Plan next week` action button. This is where the weekly budget actually gets *set*, not just displayed.

### 5.1 Surface

Same chart language. Anchor number = `$480 weekly budget` (the target). Below the chart, a single column of bucket rows:

```
┌──────────────────────────────────────────────┐
│ Bills (pro-rated)               $185   🔒    │
│ ────────────────────────────────────────     │
│ Groceries                       $90   ●━━━━  │
│ Gas                             $30   ●━━    │
│ Fun                             $80   ●━━━━  │
│ Saved                           $60   ●━━━   │
│ Invested                        $35   ●━━    │
│ ────────────────────────────────────────     │
│ Total                          $480   ✓      │
└──────────────────────────────────────────────┘
[ Apply for next week ]   [ Ask FlowAI to plan ]
```

- Bills row is **locked** (🔒) — it's the pro-rated fixed bills total, derived not editable. Tap to see what's underneath.
- Other rows are sliders. Total must equal weekly budget (a soft constraint — if I overshoot, FlowAI flags `$X over — pull from where?`).
- `Ask FlowAI to plan` opens QuickChat with a prebuilt prompt: `Plan my next week given $480 budget, my recent spending patterns, and my goals.` FlowAI returns suggested numbers per row that I can accept with one tap.

### 5.2 The "if you do this, here's what happens" guidance

When I adjust a slider, two small text lines update live below the row:
- For Saved: `+$5/week = +$260/year = ~$8,400 in 10 years at 5%`
- For Invested: `+$5/week = +$260/year = ~$31,500 by 65 at 7%`
- For Fun: `−$5/week = +$260 toward Emergency Fund in a year`

The numbers are computed, not lectured. I see the consequence in the same breath as the choice.

### 5.3 Applying the plan

`Apply for next week` saves the new bucket targets. They take effect Monday at 12:01 AM local. A confirmation toast: `Plan saved. New week starts Monday.`

---

## 6. 401(k) Planner — `/money-flow/401k` — *guiding*, not education-only

This is the biggest tonal shift from v1's §5.7.1. The math stays; the voice changes.

### 6.1 Landing

```
┌─────────────────────────────────────────────────────────────┐
│  At 65                                          Full ▾      │
│  ────────────────                                            │
│  ~$1,240,000 projected                                       │
│  at current 5% contribution                                  │
│                                                              │
│   ┌──┐                                                       │
│   │  │┌──┐                                                   │
│   │  ││  │┌──┐                                               │
│   │  ││  ││  │┌──┐                                           │
│   │  ││  ││  ││  │                                           │
│   └──┘└──┘└──┘└──┘                                          │
│   Yours  Match  Growth  Tax saved                            │
│                                                              │
│  ⚡ FlowAI says: You're leaving $1,800/year on the table.    │
│     Bump from 5% to 6% to capture full match.                │
│     [ Apply: bump to 6% ]   [ Show me the math ]             │
└─────────────────────────────────────────────────────────────┘
```

Note the new element: the **proactive guidance card** under the chart. FlowAI examines my profile and surfaces the single highest-leverage move, with a one-tap action to apply (which deep-links to my actual 401(k) provider if connected, otherwise generates a payroll-change reminder).

### 6.2 The guiding rules engine

FlowAI runs a rules pass on every load. Rules are ordered by impact (annual dollar value), and the top one shows in the landing card. The rest sit in `/money-flow/401k/recommendations`.

| Rule | Trigger | Recommendation |
|---|---|---|
| Capture full match | `currentContribPct < matchCapPct` | "Bump from X% to Y% — that's $Z/year in free money" |
| Roth vs Traditional | `marginalTaxRate < expectedRetirementTaxRate` | "At your bracket, Roth 401(k) beats Traditional by ~$X over 30 years. Switch?" |
| Max Roth IRA first | `rothIraYtd < rothIraLimit && contribAbovMatchExists` | "After capturing match, your next $X belongs in a Roth IRA, not more 401(k). Why?" |
| Mega Backdoor available | `planAllowsAfterTax && currentMegaBackdoor === 0` | "Your plan allows after-tax + in-service rollover. You can stash an extra $X tax-free." |
| Catch-up active | `age >= 50` | "You qualify for catch-up. Bump by $X to max it." |
| Super catch-up 60–63 | `age >= 60 && age <= 63` | "Special window — you can add up to $X extra (SECURE 2.0). Roth-only if income > $145k." |
| Vesting cliff approaching | `monthsToFullyVested < 12 && jobChangeRisk` | "$X is unvested. Staying N more months locks it in." |

Each recommendation has:
- **The ask** (one sentence)
- **The math** (collapsed by default, tap to expand — shows the actual computation)
- **The action** (one button: `Apply`, `Save for later`, or `Not for me — hide`)
- **The "if you do this" projection** — re-runs the chart with the new contribution, side-by-side

### 6.3 The six v1 calculators — kept, but folded behind one button

`Show me all 6 calculators →` link below the recommendations. Loads:
- Match Optimizer
- Contribution Pacing
- Roth vs Traditional
- Mega Backdoor Capacity
- Catch-Up / Super Catch-Up
- Vesting / Job-Change Cost

Each calculator is now wrapped in the same chart language. Inputs collapse into a single inline form. Output is a chart, not a table.

### 6.4 Compliance posture (loosened, not removed)

- Disclaimer text moves from "every page" to a single footer link: `How Money Flow advises →`. The link opens a modal that explains: "Money Flow gives direct recommendations for you personally because this is your private tool. It's grounded in IRS limits and your inputs. For tax-specific or legal questions, see a CPA/EA at [aicpa.org] or [naea.org]."
- Refer-out directory stays for tax/legal/major life events.
- Audit log (`src/lib/moneyFlow/auditLog.js`) still logs every FlowAI recommendation with the inputs used, so I can replay why FlowAI said what it said.

---

## 7. Debt Eliminator — `/money-flow/debt`

First-class top-level tool. Promoted from v1's "tab inside Flow Cash."

### 7.1 Landing

```
┌─────────────────────────────────────────────────────────────┐
│  Total debt                                  Today ▾        │
│  ────────────────                                            │
│  $18,420 across 3 accounts                                   │
│  payoff in 27 months at current rate                         │
│                                                              │
│   ┌──┐                                                       │
│   │  │                                                       │
│   │  │┌──┐                                                   │
│   │  ││  │┌──┐                                               │
│   │  ││  ││  │                                               │
│   └──┘└──┘└──┘                                              │
│   Chase  Discover  SallieMae                                 │
│   $11.2k $4.8k    $2.4k                                      │
│                                                              │
│  ⚡ FlowAI says: Avalanche cuts payoff to 19 months          │
│     and saves $1,640 in interest. Switch from snowball?      │
│     [ Apply: Avalanche ]   [ Show me both side-by-side ]     │
└─────────────────────────────────────────────────────────────┘
```

### 7.2 The two strategies, computed not lectured

- **Avalanche** (highest APR first) — usually wins on dollars
- **Snowball** (smallest balance first) — usually wins on motivation
- **Hybrid** (FlowAI's blend) — pay off the smallest balance for the psychological win, then switch to Avalanche

Tap `Show me both side-by-side` → two stepped charts overlaid (one teal, one purple), with `months to debt-free` and `total interest paid` callouts below each.

### 7.3 What-if controls

A single slider: **`Extra payment per month: $0 ←→ $500`**. As I drag:
- Payoff timeline shifts left
- Interest saved updates
- The "freed-up" date appears: `On [date], you'll have $X/month back in your budget`

This is the *guidance* — not just a payoff schedule, but a forecast of when my budget breathes again.

### 7.4 Auto-execution

`Apply` on a strategy:
1. Updates Money Flow's monthly bill list (replaces previous minimum payments with strategy amounts)
2. Creates a recurring weekly reminder via the existing FlowAgent scheduler: `Pay $X to [account]`
3. Adds a milestone marker in the chart: `Chase paid off — [date]`

No payments are sent. (No Plaid, no Stripe — I make the payment manually, FlowAi just reminds me and tracks.) Once I mark a payment as `done`, the balance updates and the chart re-flows.

---

## 8. Goals — `/money-flow/goals`

Same chart family. Anchor = total saved across all goals. Buckets = each active goal (max 6 visible, rest aggregated).

Each goal card on the goal-detail page (`/money-flow/goals/:id`) shows:
- Progress bar to target
- "If you keep going at this pace, you'll hit the goal on [date]"
- "If you bump weekly by $X, you'll hit it on [earlier date]"
- One action: `Adjust auto-save`

No new design beyond the chart language. Goals were already strong in v1.

---

## 9. The deep nav (everything that isn't on landing)

The five v1 modules don't disappear — they just live behind one tap from a left-side **nav drawer**, not on the landing screen.

```
Money Flow ▾
├── This week (landing)
├── 401(k) planner
├── Debt eliminator
├── Goals
├── Weekly plan history
├── ───
├── Net worth
├── Tax check-in
├── Property
├── Concepts library
└── Settings
```

The drawer opens from a small `≡` icon in the top-left. Closed by default. Discoverable, not in the way.

**Why this works:** the planner-grade tools (401k, Debt, Goals, Weekly Plan) live one tap from the landing — these are where I'll spend 95% of my time. Reference modules (Net worth, Tax, Property, Concepts) live two taps deep — I'll visit them once a quarter.

---

## 10. FlowAI integration — the guiding voice

Money Flow is the most agent-heavy surface in FlowAgent. The agent must feel like a calm money coach who knows my situation.

### 10.1 System prompt additions for Money Flow context

When the route is `/money-flow/*`, the system prompt (via the Context Awareness spec's `routeContext` injection) gets these extras:

```
You are inside Money Flow, JENO's private money tool.

Tone: calm, direct, never lecturing. Give real recommendations
with computed outcomes. Show your math when asked, hide it by
default. Use the JENO money profile below to personalize.

JENO's money profile:
- Net take-home: $X/month
- Fixed bills: $Y/month
- Discretionary: $Z/month
- Debts: [list with balances and APRs]
- Retirement: 401(k) at X% contribution, Roth IRA $Y YTD
- Goals: [list with targets and dates]
- Risk comfort: N/5
- Frugality: N/5
- Detail level: N/5  ← use this to set verbosity

What you can do:
- Recommend specific contribution %, payoff strategies, bucket
  reallocations. Show the dollar impact.
- Reference IRS limits, employer match formulas, marginal tax
  brackets. Cite the source line.
- Refer out to CPA/EA/NAPFA/XYPN only for tax-specific or legal
  questions, not for general planning.

What you don't do:
- Lecture about disclaimers — those live in the footer.
- Recommend specific investments (individual stocks, specific
  funds). Stick to allocation categories ("a low-cost target-date
  fund").
- Reference Sayvings. Money Flow is separate.
- Touch payment APIs. There are none. You can remind me to pay,
  not pay for me.
```

### 10.2 FlowAI's proactive prompts in Money Flow

Once a day on first Money Flow open, FlowAI runs a `dailyCheckin` pass. Surfaces the single most useful insight as a small chip below the chart:

- "Fun is on pace for $96 this week — $16 over budget. Want to dial it back?"
- "You haven't logged groceries since Sunday. Forgot? Or eating out more?"
- "Chase APR went from 22% to 24.99% — that change came in your last statement."
- "Roth IRA YTD: $4,200 of $7,000. You'd need $466/month for the rest of the year to max it."

One chip. Dismissable. No nag. (Anti-pattern: don't stack chips. Surface one. Tomorrow show another.)

### 10.3 The "Explain this feature" right-click integration

Money Flow gets `data-fm-feature` attributes on every section. Right-click → "Explain this feature" → FlowAI grounds the answer in the FEATURES manifest entry for `money-flow-*`. (See [Explain This Feature spec](FlowAgent-FlowAI-Explain-This-Feature.md).)

---

## 11. State, persistence, sync

### 11.1 Storage

- Onboarding profile + planner outputs → IndexedDB via Dexie (already in FlowAgent stack)
- Weekly transactions → IndexedDB with a 13-month retention window (older months archive)
- 401(k) projections, debt schedules → computed on demand, not stored
- IRS limits, default APRs, median bill data → bundled JSON in `src/lib/moneyFlow/refData/`

### 11.2 No external sync

- No Plaid
- No Stripe
- No external sync service
- Email-based bill detection (via Gmail connector, opt-in only, read-only)

### 11.3 Export

Settings → `Export Money Flow data` → downloads a single JSON file with all onboarding, transactions, planner outputs. Re-importable. For me to keep a copy on my laptop or move to a new device.

---

## 12. Visual identity — Money Flow's specific tokens

Inherits all FlowAgent tokens (`src/index.css`). Adds three:

```css
:root {
  /* Money Flow accents */
  --money-flow-positive: #14b8a6;   /* teal — money flowing toward goals */
  --money-flow-neutral:  #a855f7;   /* purple — selected/focus state */
  --money-flow-negative: #ef4444;   /* soft red — over budget, late, etc. */

  /* Chart bar gradient */
  --money-flow-bar-from: rgba(20, 184, 166, 0.9);
  --money-flow-bar-to:   rgba(13, 148, 136, 0.5);
}
```

Typography: Plus Jakarta Sans for numbers (it's a great display face), Atkinson Hyperlegible for any longer copy in modals or QuickChat. Both already in the FlowAgent font stack.

---

## 13. Build order

| Phase | Deliverable | Time |
|---|---|---|
| **M1** | Rename Flow Money → Money Flow across spec, routes, registry, memory | 30 min |
| **M2** | Onboarding flow (6 steps, conversational shell, state slice, defaults engine) | 8 hrs |
| **M3** | `<MoneyFlowChart />` reusable component with brand-adapted stepped-area + tooltip + selected state | 6 hrs |
| **M4** | Weekly Budget landing (`/money-flow`) consuming `<MoneyFlowChart />` + 3 action buttons + drill behavior | 4 hrs |
| **M5** | Weekly Plan Planner (`/money-flow/plan-week`) with sliders + live "if you do this" math | 4 hrs |
| **M6** | 401(k) Planner landing + rules engine + 6 calculators wrapped in chart | 10 hrs |
| **M7** | Debt Eliminator landing + Avalanche/Snowball/Hybrid + what-if slider + auto-reminders integration | 6 hrs |
| **M8** | Goals (chart-language polish on v1 design) | 2 hrs |
| **M9** | Money Flow system prompt augmentation, daily check-in, `data-fm-feature` annotations | 3 hrs |
| **M10** | Settings: re-onboarding, export, audit log viewer | 2 hrs |
| **M11** | Acceptance test pass against §15 criteria | 2 hrs |

**Total: ~47 hours.** Roughly half the v1 estimate, because v2 has fewer surfaces.

---

## 14. Anti-pattern additions (continuing the cumulative list)

- **#114** — No card grid on the Money Flow landing. Ever. One chart + three buttons.
- **#115** — No more than 6 buckets in any Money Flow chart. Four is the target.
- **#116** — No disclaimer banners above the fold. Footer link only.
- **#117** — No card for "Educational content of the week" on the landing. Move to FlowAI's daily chip.
- **#118** — No skipping onboarding. The 6-step intake is required before the planner unlocks.
- **#119** — No mention of Sayvings inside Money Flow surfaces, copy, or FEATURES manifest. Separate products.
- **#120** — No reading-out-loud of recommendations by FlowAI in Money Flow unless I open voice mode first. The chip + chart are quiet.
- **#121** — No data-source icons on the landing. Provenance is in settings, not in my face.
- **#122** — No more than one proactive FlowAI chip on screen at a time. Stack = noise = ignored.
- **#123** — No layout/positioning property animations on the chart bars. Width and color only. (Performance + Canvas Design Language rule.)

---

## 15. Success criteria

1. **Cognitive load test:** A teenager (or me on a tired Friday) can land on Money Flow and answer "How much do I have to spend this week?" in under 3 seconds, without scrolling.
2. **Onboarding completion:** First-time setup finishes in under 8 minutes when most fields are known.
3. **Guidance accuracy:** FlowAI's top recommendation on the 401(k) and Debt landings is computed from the user profile and IRS limits, never from generic templates. I can ask "show me the math" and see the actual numbers.
4. **No card grids:** Visual audit of every Money Flow surface confirms zero N×M card grids on landings.
5. **Chart consistency:** All 5 sub-tools (Weekly Budget, 401k, Debt, Goals, Net Worth) use the same `<MoneyFlowChart />` primitive with different props.
6. **Direct recommendations:** 401(k) Planner shows a specific contribution % to bump to, with the dollar impact. Debt Eliminator shows a specific strategy with months saved.
7. **Sayvings isolation:** Search the codebase for "Sayvings" → zero results inside `src/views/moneyFlow/`, `src/lib/moneyFlow/`, `src/components/moneyFlow/`.
8. **No new spend:** Zero new monthly costs. All data sources are local or use already-connected free APIs.
9. **Re-onboarding works:** I can restart onboarding from settings without losing transaction history.
10. **Export works:** A single JSON export contains everything needed to rebuild Money Flow on a new device.

---

## 16. Open questions for you

1. **Bills pro-rating:** is monthly-divided-by-4.33 the right pro-ration, or should I pro-rate weekly bills as the actual weekly cost of each bill (rent ÷ 4.33 vs rent split across the 4 weeks of the month)? My recommendation: divide by `52/12` so the math is always smooth and a 5-Friday month doesn't mess up bucket sizes.
2. **Daily check-in time:** when should FlowAI's daily chip refresh — first open of the day, or always at 7:00 AM local? Recommendation: first open, so it's never stale when I look.
3. **Voice trigger:** should "Hey Flow, plan my week" be a wake-word phrase that opens the Weekly Planner directly? Recommendation: yes — leverages existing wake-word config at `src/lib/voice/wakeWordConfig.js`.
4. **Onboarding interrupt:** if I close the app mid-onboarding, do I resume on next open, or land on a blocked landing with a "finish setup" button? Recommendation: resume — friendlier and faster.

---

## 17. What this spec replaces and what it inherits

**Replaces in full:**
- §0–§3 of v1 (executive summary, module map, overview page)
- The card-grid landing
- The "education-only" 401(k) compliance posture

**Inherits with minor edits:**
- §5.7.1 401(k) math (calculators, IRS limits, vesting logic) — unchanged formulas, new wrapper
- §6 Flow Plan goals math — chart language applied
- §10 Compliance architecture — kept, moved to footer
- §11 AI workflow catalog — kept
- §14 State slices — extended for onboarding

**Promotes:**
- Debt elimination from sub-tab to top-level tool
- Weekly budget from sub-page to app anchor
- 401(k) planner from "calculator suite" to "guiding planner with rules engine"

**Demotes:**
- Net Worth from landing card to deep-nav page
- "Worth knowing this week" from landing widget to FlowAI proactive chip
- Educational card from landing widget to FlowAI proactive chip
- Disclaimer footer from above-the-fold to footer link
