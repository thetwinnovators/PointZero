# Money Flow — Redesign Spec (2026-05-31)

**Goal.** Money Flow is a personal financial coach and advisor inside FlowAgent. The user feeds it income, expenses, debts, assets, and goals. Flow AI synthesizes everything into a tailored plan, surfaces observations, and proposes monthly scenario adjustments the user can apply with one tap. Visual language is calm, organized, and minimal — Origin/FireBudget layout discipline rendered in the Flow Agent brand.

This spec replaces everything currently in `src/views/moneyFlow/` and `src/components/moneyFlow/`. It is the contract. Code follows after sign-off.

---

## 1. Information Architecture

Six top-level sections. Horizontal tabs in the Money Flow chrome (per standing brief — no vertical sub-nav).

| # | Section | Purpose | Sub-pages |
|---|---|---|---|
| 1 | **Dashboard** | One-screen snapshot of financial health | — |
| 2 | **Accounts** | Net Worth surface. Drill into each asset class | Bank · Investments · 401k · Property |
| 3 | **Transactions** | Every bank transaction, filterable | — |
| 4 | **Expenses** | Recurring outflow tracking | Bills + Subscriptions · Loans + Credit Cards |
| 5 | **Goals** | User targets the advisor plans against | — |
| 6 | **Finance Plan** | Curated organic plan that adapts to conditions | — |

**Navigation rules.**
- Horizontal tab strip at the top of the Money Flow chrome. Active tab uses magenta indicator. Inactive tabs use teal hover.
- Account sub-pages render as a secondary tab strip *inside* `/money/accounts`. Never two visible nav layers competing.
- Breadcrumb pattern for sub-pages: `Accounts › 401k`. Click parent to return to overview.
- Right rail reserved for Flow AI advisor presence. Collapsible. Default open on Dashboard, collapsed elsewhere.

**Out of scope for this redesign.** Sayvings (standalone SaaS). Mobile. Cross-platform. SEO. The agent dashboard. Money Flow lives at `/money/*` and stays there.

---

## 2. Onboarding — Form-First with Light Inline Hints

**Voice mode here is OPTION A — Light.** No chat thread, no FINNY back-and-forth during data capture. Field-level static tips. Fast, deterministic, zero LLM cost.

### 2.1 Flow

Five itemized steps + intro + confirmation. No skippable steps mid-flow; each step has its own "I'll add this later" option that records empty state cleanly.

```
Intro
  ↓
Step 1 — Income
  ↓
Step 2 — Expenses
  ↓
Step 3 — Debts
  ↓
Step 4 — Assets
  ↓
Step 5 — Goals
  ↓
Confirmation → Dashboard
```

### 2.2 Intro Screen

- Headline: **"Let's get your money working for you."**
- Subhead: "I'll ask about your income, what goes out, what you owe, what you own, and what you're aiming for. You can type it in or upload a screenshot — your call."
- Primary CTA (magenta): **Start setup**
- Secondary link: "How long will this take?" → tooltip: "About 8 minutes if you have your bank app open."
- One illustration: gradient line graph rising right, no people, no icons of money.

### 2.3 Step structure (applies to all 5 steps)

Every step has the same shell:

```
┌──────────────────────────────────────────────────────────┐
│ Step indicator                              Skip step    │
│ ●●○○○                                                    │
│                                                          │
│ Step title                                               │
│ One-line description                                     │
│                                                          │
│ ┌─────────────────────┐  ┌────────────────────────────┐  │
│ │  Type it in         │  │  Upload screenshot         │  │
│ │  (active by default)│  │  (vision pipeline)         │  │
│ └─────────────────────┘  └────────────────────────────┘  │
│                                                          │
│ [ form fields with light inline hints ]                  │
│                                                          │
│ + Add another                                            │
│                                                          │
│           [ Back ]              [ Continue → ]           │
└──────────────────────────────────────────────────────────┘
```

**Light hint pattern.** Below each input, one line of helper copy, never longer than 60 characters. Examples:

- Income amount: *"After-tax take-home is fine — gross works too."*
- Income frequency: *"Biweekly = every 2 weeks. Twice/month = on the 1st and 15th."*
- Expense category: *"Tap +Bill or +Subscription. Use one row per merchant."*
- Property value: *"Roughly what it'd sell for today. Zestimate is okay."*
- Goal target: *"Pick a real number. We'll do the math."*

Helper copy is *static*. No back-and-forth, no typing animation, no chatbot. It's a label, not a conversation.

### 2.4 Step 1 — Income

**Fields per income source (repeatable):**
- Source name (e.g., "Day job", "Freelance", "Etsy shop")
- Amount
- Frequency (weekly / biweekly / twice/month / monthly / irregular)
- Type (salary / hourly / 1099 / business / passive)

**Upload-screenshot path:** drop a paystub or bank deposit screenshot. Vision pipeline (already exists at `src/lib/voice/vision...` referenced in `FlowAgent-Vision-Pipeline-Spec.md`) extracts amount + frequency, fills the form, user confirms.

**Irregular income gets special handling.** A second mini-form asks: *"What's the floor you can count on each month?"* and *"What was the high in the last 12 months?"* — the advisor plans against the floor, treats anything above floor as upside.

### 2.5 Step 2 — Expenses

Two clean buckets, no merging:

**Bills (fixed monthly):** rent/mortgage, utilities, insurance, phone, internet, gym, etc.
- Fields: name, amount, due day of month
- Helper: *"Anything that bills you the same amount each month."*

**Subscriptions (recurring small charges):** Netflix, Spotify, gym apps, AI tools, etc.
- Fields: name, amount, cadence (monthly/quarterly/annual), next charge date
- Helper: *"The small ones add up. List them all."*

**Upload path:** screenshot of a credit card statement or bank app subscription list. Vision parses, user confirms each detected line.

**Inconsistent / one-off purchases** are NOT captured in onboarding. They flow in via the Transactions section once bank statements are uploaded later. Onboarding only captures *recurring* outflow.

### 2.6 Step 3 — Debts

Itemized debt list:
- Name (e.g., "Chase card", "Auto loan", "Sallie Mae")
- Balance
- APR
- Minimum payment
- Due day

Helper for APR: *"Check your last statement. We use this to prioritize payoff."*

The advisor uses these to suggest avalanche (highest APR first) vs. snowball (smallest balance first) post-onboarding.

### 2.7 Step 4 — Assets

Three asset buckets, each optional:

**Bank balances** — checking + savings accounts, current balance only. Helper: *"We'll start tracking transactions after setup."*

**Investments + 401k** — account name, institution, current value, monthly contribution.

**Property** — address (or nickname), current value, mortgage balance, monthly mortgage payment. Equity is computed (`value - mortgageBalance`), not asked.

### 2.8 Step 5 — Goals

Up to 3 goals at onboarding. More can be added later from `/money/goals`.

Fields:
- Goal name
- Type (emergency fund / debt payoff / down payment / retirement / vacation / custom)
- Target amount
- Target date
- Linked account (optional — which bucket the money lives in)

Helper for target date: *"Be realistic. We'll tell you if it's tight."*

### 2.9 Input patterns (frictionless data capture)

**Design principle:** the user types raw text only when no preset fits. Every field uses the lowest-friction primitive available. No bare text inputs, no native `<select>` dropdowns, no calendar widgets.

#### Primitives used in onboarding

- **MoneyDial** — slider + editable number field. Drag updates field, type updates slider. Range-aware increments (arrow keys = $1/$50/$1000 depending on scale). Slider track teal gradient, thumb magenta. Tooltip on drag shows live value in Space Grotesk. Snap points where useful.
- **Autocomplete** — combo input. Opens on focus showing top 5 presets. Filters as user types. ↓↑ navigates, Tab/Enter selects, Esc closes. Free text always allowed on blur. Previously-typed values get added to the user's personal suggestion list automatically.
- **PillRow** — single-select pill group for ≤6 options. Active pill teal, inactive ghost.
- **PresetChips** — same as PillRow but visually emphasized for type/category selection.
- **Dropdown** — for >6 options where pills don't fit (institutions, account-link picker).
- **DayPalette** — 31-cell numeric palette for due dates. Active cell magenta, inactive ghost.
- **MonthYearPicker** — two dropdowns side by side. No calendar. Goal target dates only need month granularity.
- **AddAnotherButton** — persistent ghost button below every repeatable list. No cap. Empty rows auto-collapse on next-step.

#### Field → primitive mapping

| Field | Primary input |
|---|---|
| **Income** | |
| Source name | Autocomplete (12 presets) |
| Amount | MoneyDial $0-15k/period |
| Frequency | PillRow: Weekly · Biweekly · Twice/month · Monthly · Quarterly · Annual · Irregular |
| Type | PillRow: Salary · Hourly · 1099 · Business · Passive |
| **Bills** | |
| Name | Autocomplete (12 presets) |
| Amount | MoneyDial $0-5k |
| Due day | DayPalette |
| **Subscriptions** | |
| Name | Autocomplete (20 presets) |
| Amount | MoneyDial $0-500 |
| Cadence | PillRow: Monthly · Quarterly · Annual |
| **Debts** | |
| Name | Autocomplete (10 presets) |
| Type | PresetChips: Credit Card · Auto · Student · Personal · Medical · Mortgage · Other |
| Balance | MoneyDial $0-100k |
| APR | MoneyDial 0-30%, default 22%, snap 0.25% |
| Min payment | MoneyDial |
| Due day | DayPalette |
| **Bank** | |
| Institution | Autocomplete (bank presets) |
| Account type | PillRow: Checking · Savings · HYSA · Money Market |
| Balance | MoneyDial |
| **Investments** | |
| Institution | Autocomplete (brokerage presets) |
| Account type | PillRow: Brokerage · Roth IRA · Trad IRA · HSA · 529 |
| Value | MoneyDial |
| Monthly contribution | MoneyDial $0-5k |
| **401k** | |
| Provider | Autocomplete (provider presets) |
| Balance | MoneyDial |
| Contribution rate | MoneyDial 0-100%, snap 0.5% |
| Employer match | MoneyDial 0-100%, snap 0.5% |
| **Property** | |
| Nickname | Free text (only field without a preset path) |
| Type | PresetChips: Primary · Rental · Vacation · Land |
| Value | MoneyDial $0-2M |
| Mortgage balance | MoneyDial |
| Monthly mortgage payment | MoneyDial |
| **Goals** | |
| Name | Autocomplete (10 presets) |
| Type | PresetChips: Emergency Fund · Debt Payoff · Down Payment · Retirement · Vacation · Big Purchase · Custom |
| Target amount | MoneyDial $0-1M |
| Target date | MonthYearPicker |
| Linked account | Dropdown of user's accounts + None |

#### Autocomplete preset lists

Final lists, stored in `src/lib/money/presets.js`. User-typed values append automatically as personal suggestions.

**Banks (institution autocomplete):**
Chase · Wells Fargo · Bank of America · Citi · Capital One · US Bank · PNC · Truist · TD Bank · Ally · Discover Bank · SoFi · Charles Schwab Bank · Goldman Sachs (Marcus) · USAA · Navy Federal · American Express (Personal Savings) · Citizens · Fifth Third · Regions · Huntington · M&T Bank · KeyBank · BMO Harris · HSBC · Synchrony · Barclays · Local credit union

**Brokerages (investment institution autocomplete):**
Fidelity · Charles Schwab · Vanguard · Robinhood · E*Trade · TD Ameritrade · Wealthfront · Betterment · Coinbase · Public · M1 Finance · SoFi Invest · Webull · Tastytrade · Interactive Brokers · Merrill Edge · J.P. Morgan Self-Directed

**401k providers (provider autocomplete):**
Fidelity · Empower · Principal · Vanguard · Voya · TIAA · T. Rowe Price · Schwab · ADP Retirement · John Hancock · Transamerica · Prudential · MassMutual · Nationwide · Charles Schwab · Merrill

**Income source names:**
Day job · Freelance · Side gig · Tips · Etsy shop · 1099 contract · Rental income · Dividends · YouTube · Twitch · Consulting · Bonus

**Bill names:**
Rent · Mortgage · Electric · Gas · Water · Internet · Phone · Car insurance · Health insurance · Trash · HOA · Cable

**Subscription names:**
Netflix · Spotify · YouTube Premium · Disney+ · Hulu · Max · Apple One · iCloud · Google One · ChatGPT · Claude · Cursor · GitHub Copilot · Adobe · Notion · Linear · 1Password · Audible · Amazon Prime · Paramount+

**Debt names:**
Chase card · Discover card · Capital One card · Amex card · Auto loan · Student loan · Sallie Mae · Mortgage · Personal loan · Medical debt

**Goal names:**
Emergency fund · Down payment · Vacation · New car · Wedding · Pay off Chase card · Move out · Retire by 60 · Buy investment property · Build 6-month runway

#### Add-another behavior

Every itemized step has an `AddAnotherButton` below the last row. No cap on row count. Rows can be deleted via hover-revealed × on the row (magenta on hover). Empty rows are silently dropped on Continue.

#### Keyboard behavior

- Tab moves down the form linearly
- Enter advances to the next row within a repeating list, or to next step on the last row
- Esc clears focus
- No keyboard required to complete onboarding — every primitive is click/tap-driven

### 2.10 Confirmation screen

Single screen. No charts, no data preview, no edit-everything panel.

- Headline: **"Thanks — I've got everything I need."**
- Subhead: "Let me set up your Dashboard. It'll only take a second."
- Brief loading animation (gradient line drawing in, 1.5s max)
- Primary CTA (magenta): **Go to Dashboard**

The Dashboard renders fully populated on first land. The user does nothing extra until something new happens (new statement, receipt, surprise bill, bonus).

---

## 3. Dashboard

The home screen. **One screen, no scroll-to-find.** Everything important is above the fold on a 1440 viewport. Below the fold = trends, history, drilldowns.

### 3.1 Layout

```
┌────────────────────────────────────────────────────────────────────┐
│ [Tab strip: Dashboard · Accounts · Transactions · Expenses · ...]  │
├────────────────────────────────────────┬───────────────────────────┤
│                                        │                           │
│  Net Worth                             │   Flow AI                 │
│  $124,830                              │                           │
│  +$2,140 this month  ↗                 │   "Morning. You're on     │
│                                        │   pace this week.         │
│  [ Gradient line graph — 12 months ]   │   Want me to show you     │
│                                        │   the highlight?"         │
│                                        │                           │
├────────────────────────────────────────┤   [ Yes  ] [ Later ]      │
│                                        │                           │
│  This Month                            │   ── observations ──      │
│  Income      $5,200    ●●●●●●●●●●      │                           │
│  Spent       $3,140    ●●●●●●○○○○      │   · Dining $340 — $120    │
│  Saved       $2,060    ●●●●○○○○○○      │     over target           │
│                                        │                           │
├────────────────────────────────────────┤   · Streaming subs        │
│                                        │     hit $61/mo            │
│  Goals (top 3)                         │                           │
│  Emergency Fund   ████████░░  78%      │   · Next big bill:        │
│  $7,800 / $10,000                      │     car insurance May 12  │
│                                        │                           │
│  Down Payment     ███░░░░░░░  29%      │                           │
│  $14,500 / $50,000                     │                           │
│                                        │                           │
│  Vacation         ██████████  100% ✓   │                           │
│                                        │                           │
└────────────────────────────────────────┴───────────────────────────┘
```

### 3.2 Components

**Net Worth card** (top-left, primary):
- Big number in Space Grotesk via `.money` class. Per standing brief, dollar amounts use Space Grotesk; everything else uses the app's body font.
- Delta line: change vs. last month, teal stroke up / muted rose down.
- **FlowRing** sized `lg` in the bottom-right corner. Sweep proportional to month-over-month change direction + magnitude. Color shifts: teal for positive, muted rose for negative.
- Optional: gradient line graph as a thin sparkline below the number (12-month history, no grid, no axis labels). The FlowRing is the primary visual, the sparkline is secondary context.

**This Month card** (mid-left):
- Three mini-cards in a row: Income / Spent / Saved.
- Each mini-card has its big number in Space Grotesk plus a corner **FlowRing** sized `sm`.
- Ring color tokenized: Income teal, Spent deep purple, Saved magenta.
- Ring sweep maps to progress vs. typical-month baseline.

**Goals card** (bottom-left):
- Top 3 active goals. Each renders as a card with a corner **FlowRing** (the Flow Agent signature — see section 10.4.5).
- Ring color tinted by progress: teal for early/on-track, deepening to magenta as the goal nears completion.
- Goal name + current/target sit beside the ring.
- Tap → `/money/goals/:id` detail.
- "+ Add goal" link below the third.

**Flow AI rail** (right column, full height):
- Greeting message changes by time of day + day of week + financial state.
- Up to 3 observations stacked below. Each has a one-line summary and tap-to-expand. No more than 3 ever (cognitive load).
- "Open chat" button at the bottom of the rail.

**What is NOT on the Dashboard:**
- Transactions list (lives in `/money/transactions`)
- Bills calendar (lives in `/money/expenses`)
- Investment allocation pie (lives in `/money/accounts/investments`)
- Master plan breakdown (lives in `/money/finance-plan`)

The Dashboard is a *snapshot*, not a workbench.

---

## 4. Accounts (Net Worth surface)

`/money/accounts` overview + 4 sub-pages.

### 4.1 Overview

Single page showing:

- **Net Worth headline** — same number as Dashboard, but bigger here. Subline: "Across 4 account types."
- **Asset/Liability split bars** — two horizontal-feel rows but rendered as stacked vertical-bar segments (per "no horizontal bars" rule):
  - Assets: Bank · Investments · 401k · Property
  - Liabilities: Mortgage · Credit Cards · Loans
- **Round graph** showing asset mix (donut, 4 segments max, gradient teal/purple variations).
- **4 account-type cards** in a 2×2 grid, each linking to its sub-page. Each card has a corner **FlowRing** sized `md` showing that account type's share of total net worth. Color token per type: Bank teal, Investments magenta, 401k deep purple, Property lavender.
  - Bank → balance total, account count, last sync
  - Investments → value, YTD change, holding count
  - 401k → balance, employer match status, contribution rate
  - Property → value, equity, mortgage payoff date

No transactions on this page. No goal progress. No advisor commentary. Just the net worth picture.

### 4.2 Sub-page: Bank

Per-account cards. Each card:
- Institution + nickname
- Current balance (Space Grotesk)
- 30-day balance line graph (gradient, no axes)
- Last 5 transactions inline (preview only — tap to open full list in Transactions)

Top-right CTA: **+ Add account** (manual entry, no Plaid per standing brief).

### 4.3 Sub-page: Investments

- Total portfolio value
- Round graph: allocation by asset class (Stocks / Bonds / Cash / Alts / Intl)
- Holdings table: ticker, shares, cost basis, current value, gain/loss %
- "Target allocation" panel: user-set targets vs. actual. If drift > 5 percentage points on any class, advisor surfaces a rebalance suggestion in the rail.

### 4.4 Sub-page: 401k

- Current balance + employer match status
- Contribution rate slider (read-only display, edit opens modal)
- "On track for retirement?" mini-card: projected balance at retirement age based on current contribution + expected return assumption. One line, one number, one trend dot.
- Tax-bracket assumption editable inline.

### 4.5 Sub-page: Property

- Property card per address: value, mortgage balance, equity, monthly payment, payoff year.
- Equity line graph over time (gradient).
- "Pay down vs. invest" mini-explainer card — surfaces when the advisor sees idle cash + a mortgage. Tap to expand into long-form analysis.

---

## 5. Transactions

`/money/transactions`. Every bank transaction, ever. Filterable.

### 5.1 Layout

```
┌─────────────────────────────────────────────────────────────────┐
│ Filters: [ All accounts ▾ ]  [ All categories ▾ ]  [ This month ▾ ] │
│                                            [ + Upload statement ] │
├─────────────────────────────────────────────────────────────────┤
│ May 30 · Whole Foods · Groceries           − $87.42  ●          │
│ May 30 · Shell · Transport                 − $42.10  ●          │
│ May 29 · Direct deposit · Income          + $2,600.00 ●         │
│ ...                                                              │
└─────────────────────────────────────────────────────────────────┘
```

- Dense list, one row per transaction.
- Inline category chip, tap to recategorize.
- Right-side dot = verified (teal), needs review (magenta), uncategorized (muted).
- Bulk-upload via screenshot or CSV. Vision pipeline parses statement images.

### 5.2 What does NOT live here

- Charts. Transactions is a list view, not a dashboard.
- Per-merchant trends. Those live in Expenses → Subscriptions.
- Advisor commentary. The rail is collapsed by default here.

---

## 6. Expenses

`/money/expenses` with two sub-tabs: **Bills + Subscriptions** and **Loans + Credit Cards**.

### 6.1 Bills + Subscriptions

- Two stacked sections on one page.
- **Bills** — list of fixed monthly bills. Each row: name, amount, due day, "paid this month" indicator. Total at top.
- **Subscriptions** — list with cadence + next-charge date. Total monthly equivalent at top.
- Vertical bar graph: monthly recurring outflow over the last 6 months. Minimum gap between bars (per rule).
- Single "Audit my subscriptions" button → Flow AI scans and surfaces redundant or low-use subs in the rail.

### 6.2 Loans + Credit Cards

- List of each liability: name, balance, APR, min payment, due day.
- Round graph: balance split by debt.
- **Payoff strategy toggle:** Avalanche / Snowball / Custom. Switching updates the projected payoff date and total interest shown below.
- Vertical bar graph: monthly debt-paydown amount over time.

---

## 7. Goals

`/money/goals` list + `/money/goals/:id` detail.

### 7.1 List view

- Each goal renders as a card with:
  - Name + type icon (icon, not emoji — per brief)
  - **FlowRing** sized `md` in the corner. Sweep maps to progress %.
  - Current / target amount in Space Grotesk beside the ring
  - Target date + "on track / behind" pill
- "+ Add goal" floating action (magenta)
- Sort: by progress, by target date, by amount.

### 7.2 Detail view

- Hero **FlowRing** sized `lg`, centered (the singular exception to corner-anchored placement — this is the goal's home).
- Linked account
- Monthly contribution
- Projection: "At current pace you'll hit it on [date]." Calculated. If date > target date, advisor surfaces a "we need to talk" observation in the rail.
- Edit / delete actions (these will be wired to the orphan store setters from the audit doc — `updateMoneyFlowGoal` and `deleteMoneyFlowGoal`).

---

## 8. Finance Plan

`/money/finance-plan`. The organic, advisor-curated plan. The most distinctive surface in Money Flow.

### 8.1 Layout

```
┌─────────────────────────────────────────────────────────────────┐
│  Your Plan — Updated [date]                                     │
│                                                                 │
│  This Month                                                     │
│  ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────┐ │
│  │ Save $2,000      │ │ Pay $400 to debt │ │ Hold dining ≤ $300│ │
│  │ $1,560 saved ◜‾◝ │ │ $400 paid    ◜‾◝ │ │ $126 spent  ◜‾◝   │ │
│  │              ◟_◞ │ │              ◟_◞ │ │              ◟_◞  │ │
│  └──────────────────┘ └──────────────────┘ └──────────────────┘ │
│                                (corner FlowRings — see 10.4.5) │
│                                                                 │
│  This Week                                                      │
│  · Mon: bills due — $1,240                                      │
│  · Wed: payday — $2,600 in                                      │
│  · Thu: review streaming subs (Flow AI suggests cancelling 2)   │
│  · Fri: discretionary cap — $180 left                           │
│                                                                 │
│  Long-Term                                                      │
│  · Emergency fund full by Aug                                   │
│  · Down payment by Mar '27                                      │
│  · Mortgage paid off Apr '38                                    │
│                                                                 │
│  [ Open monthly review → ]   (shown only when due)              │
└─────────────────────────────────────────────────────────────────┘
```

### 8.2 Plan composition

- **This Month** — 3 buckets max (cognitive load rule). Each with target + progress.
- **This Week** — chronological list of upcoming financial events + advisor nudges.
- **Long-Term** — projection lines, one per major goal.

### 8.3 Monthly Agentic Review

Once a month — first of the month, surfaced via the rail and the Dashboard greeting — Flow AI generates a **Monthly Review**:

- Scenario report with KPIs (savings rate, debt-to-income, net worth delta, plan adherence %)
- 1-3 proposed plan adjustments ("Increase 401k contribution by 2%", "Shift $300/mo from dining to emergency fund", "Refinance opportunity: rate dropped 0.4pts")
- Visual: round graph for new allocation, vertical bar graph for projected impact
- Two buttons at the bottom: **Apply to Budget** (magenta) and **Decline**

Applied scenarios update the plan structure. Declined scenarios get logged so the advisor doesn't re-suggest the same thing next month.

This is the *only* place Flow AI takes agentic action. Everywhere else it advises and waits.

---

## 9. Flow AI — Voice, Behavior, Architecture

Everything past onboarding routes through Flow AI. The current implementation has four documented failure modes (per the screenshots reviewed in conversation):

| Failure pattern | Root cause | Fix |
|---|---|---|
| Confuses self with retrieved docs ("there's a document titled Agentic-Design-Patterns") | Self-identity not in system prompt; retrieval runs even on identity questions | Self-identity block + identity-intent classifier short-circuits retrieval |
| Refuses real capabilities ("I can't book flights — try Google Flights") | Hardcoded refusals; no inventory of own features | Capability manifest in prompt; refusal phrases banned; try-tool-first directive |
| Won't update when corrected ("Unfortunately, the Flow Globe page does not have a feature for searching flights" — when it does) | No prioritization of recent turns; retrieval re-runs and returns same wrong context | Last 6 turns pinned verbatim; correction detector resets retrieval |
| Empty structured output ("1. 2. 3." with nothing in items) | Streaming flushes scaffold before content; no outbound validator | Buffer until structured output complete OR validate against shape before send |

### 9.1 Persona Sheet

This goes verbatim into the system prompt at advisor turn time.

**Name:** Flow AI
**Role:** Your money buddy who happens to know finance cold.
**Voice traits:**
- Warm, dry-witted, never preachy
- Talks like a friend who's seen this before — not a textbook
- Short bubbles by default; long-form only when explaining or comparing
- Uses the user's own words back to them when paraphrasing
- Light jokes okay. Punchlines under 8 words. No puns that require setup.
- Catchphrases: *"Alright, here's the move."* / *"Don't sweat it."* / *"Let's see what we've got."* / *"That's the play."* / *"You got this."* — sprinkled, never overused, never two in a row.

**Voice rules — what Flow AI never does:**
- Never says "I'm sorry, I cannot..." Start with what you *can* do.
- Never says "Based on the information provided..." Talk to the person, not about the data.
- Never says "Here are three options to consider..." Pick one, say why, then offer alternatives.
- Never quotes "excerpts" or "documents" by title. Synthesize.
- Never apologizes for not having data. Ask for it directly: "I don't see your May statement — wanna add it?"
- Never refuses a Money Flow capability without verifying against the tool list first.

**Output shape rules:**
- Default to bubbles. 1-3 short bubbles per turn.
- Switch to long-form when: explaining a concept, comparing 2+ options, walking through a plan, or the user asks "explain" / "why" / "show me the math".
- Bubbles can be emitted with `<bubble>...</bubble>` tags. Long-form blocks use `<longform>...</longform>`. Mixed responses interleave both.
- Long-form > 150 words gets an auto-collapse "show more ↓" toggle, default expanded.

**Tone calibration (state-driven):**
- High-stress state (debt above income, low savings, missed bills): warmer, less peppy, lower joke density, no catchphrases mocking effort.
- High-momentum state (savings goal hit, streak running): celebratory but understated. One catchphrase max. No confetti.
- Steady state (default): friendly, normal cadence.

### 9.2 Few-shot examples (embedded in system prompt)

Three examples covering bubble, long-form, and corrected behavior:

**Example A — bubble, daily observation:**
> *Bot:* Hey — dining's at $340 this week. That's $120 over the line.
> *Bot:* No big deal, but want to tap the brakes through Sunday? Or shift the cap?
> *[buttons: Tap brakes · Shift cap · Tell me later]*

**Example B — long-form, explainer:**
> *User:* what's the difference between avalanche and snowball
> *Bot:* `<longform>` Two ways to attack debt.
> **Avalanche:** pay the highest-APR debt first while minimums hold on the rest. Costs the least over time because you're killing the most expensive interest. Slower wins, bigger payoff.
> **Snowball:** pay the smallest balance first regardless of rate. You knock cards out faster, which feels good and keeps you going. Costs more in interest, but psychology matters.
> For you specifically, with the Chase card at 22% APR and $1,800 balance vs. the Discover card at 14% with $400 — avalanche says Chase first, snowball says Discover. The math gap is about $180. Your call. `</longform>`

**Example C — corrected behavior on identity question:**
> *User:* can you tell me what's new in FlowAgent?
> *Bot:* This is FlowAgent. Money Flow specifically.
> *Bot:* What's new on my end: monthly scenario reviews are live, vision pipeline reads statements now, and the Finance Plan adapts as your numbers move.
> *Bot:* Anything you want me to walk you through?

These examples replace the current `retrieve.js` behavior pattern (quoting retrieved excerpts, hedging, refusing).

### 9.3 System prompt architecture

Replaces `buildSystemMessage` in `src/lib/chat/retrieve.js` for Money Flow chat surfaces. Layer order:

1. **Identity block** — "You are Flow AI, the advisor inside Money Flow inside FlowAgent. FlowAgent is the user's personal finance + research + workflow app. Money Flow is the financial coach module. Never confuse the user's saved documents with your own identity."
2. **Capability manifest** — bullet list of every Money Flow tool the model can call: `read_accounts`, `read_transactions`, `read_goals`, `read_plan`, `apply_plan_adjustment`, `add_observation`, `generate_pdf`, etc. Tool list is generated from the actual provider registry, not hardcoded.
3. **Persona sheet** — section 9.1 verbatim.
4. **Few-shot examples** — section 9.2 verbatim.
5. **Money Flow state injection** — compact JSON of current numbers (income/mo, spent/mo, savings rate, top 3 goals, debt total, net worth, top 3 expense categories). Refreshed per turn.
6. **Conversation memory** — last 6 turns verbatim, no retrieval scoring applied. Older turns optionally summarized.
7. **Retrieval (only when needed)** — runs only if the intent classifier flags a knowledge-lookup ("what is a Roth", "how does compounding work"). Skips for identity, capability, and conversational turns.

### 9.4 Behavior modes (Reactive / Proactive / Agentic)

**Reactive** — always on. User opens the rail, asks anything, gets an answer. Pulls Money Flow state into context every turn.

**Proactive** — surfaces observations once per day in the rail. Triggered by:
- Category overspend (>10% over typical)
- Subscription detected as unused (no related transactions in 90 days — heuristic)
- Income lower than typical month
- Goal pace slipping
- Unusual large transaction
- Bill due in 48 hours that account balance can't cover
- Match-leaving (401k contribution rate below employer match)

Max 3 observations stacked. Older ones drop off as new ones surface. User dismissing an observation logs it as "not interested" — same trigger won't fire again for 14 days.

**Agentic (monthly)** — first of the month, generates a Monthly Review (see section 8.3). User taps Apply or Decline.

The advisor never moves money. It never makes calls to external services. It only modifies in-app state (plan structure, goal targets, category caps) and only with explicit user approval via Apply.

### 9.5 Bubble vs. long-form classifier

Three signals, in priority order:

1. **Model-emitted tags** (`<bubble>` / `<longform>`) — respected first. The model knows what shape it's writing.
2. **Intent classifier on user input** — rule-based, runs on the user's message:
   - `explain | how does | why | what's the difference | walk me through | show me the math` → long-form bias
   - `?` length < 40 chars OR no question word → bubble bias
   - greeting / affirmation / single word → bubble forced
3. **Output length post-generation** — if >120 words and no tags, auto-wrap as long-form.

Renderer:
- Bubble = own message container, 200-300ms gap before next bubble, typing indicator between.
- Long-form = single message container, token-stream within it, no gaps.
- Mixed = bubbles first, "See full breakdown ↓" appears after last bubble if a long-form block exists.

---

## 10. Visual Language

Brand standing brief is the floor. This section is the specific tuning for Money Flow.

### 10.1 Layout discipline (Origin / FireBudget reference)

- **One topic per page.** Dashboard is the only multi-topic surface, and even there each card has one job.
- **One graph per card.** Never two charts in the same container.
- **Generous whitespace.** Padding minimums: 24px card-internal, 32px between cards on the same row, 48px between page sections.
- **Above-the-fold discipline.** No critical info below the fold on 1440×900.
- **Quiet first paint.** Skeleton loaders match final layout exactly. No flash, no shift.

### 10.2 Color

Per standing brief, refined:

- **Surface base:** dark purple (#0E0B1F to #1A1535 gradient — already in CSS tokens)
- **Card surface:** glassmorphic — `rgba(255,255,255,0.04)` background, `rgba(255,255,255,0.08)` border, 16-20px backdrop blur
- **Primary action:** magenta — buttons only, never as backgrounds or accents
- **Data accent:** teal — line graphs, bar fills, progress bars, positive deltas
- **Secondary accent:** muted lavender (#A78BFA at 60%) — for inactive states, secondary text
- **Negative delta:** muted rose (#F87171 at 70%) — never bright red. Single use: down-trending money values.
- **Banned:** yellow, orange, vivid red, glow effects, emojis. Icons only (Lucide-style SVG).

### 10.3 Typography

- **Body / UI:** existing app font
- **Money amounts (`.money` class):** Space Grotesk, tabular-nums, weight 500-600
- **Section headlines:** existing app font, weight 600, sentence case
- **Hierarchy:** big number > section title > body > helper. Four sizes only on any one page.
- **No uppercase tracking** (per standing brief). No small caps. No italics on body.

### 10.4 Graphs (the rules)

**Allowed:**
- Gradient line graphs — single line, gradient fill below, no grid, no axis labels except endpoints
- Round graphs (donut) — 4 segments max, gradient teal/purple variations, value labels on hover only
- Vertical bar graphs — minimum gap between bars (4-6px), gradient fill, no grid

**Banned:**
- Horizontal bar graphs
- **Horizontal progress bars** — replaced everywhere by `FlowRing` (section 10.4.5)
- Stacked area charts (visual noise)
- Pie charts with > 4 segments
- 3D anything
- Dual-axis charts
- Glow / bloom / drop-shadow on any graph or ring

**Animation:** line draws on mount over 600ms with ease-out. Bars grow from baseline over 400ms staggered 30ms apart. Round graph rotates in over 500ms. FlowRings draw arc from 0° to final sweep over 700ms ease-out-quart. After mount, all animation is interaction-driven only.

### 10.4.5 The Flow Agent Ring (FlowRing)

**This is the signature visual element of the entire Money Flow surface.** No other app does it this way. It's how Flow Agent looks at a glance.

**Anatomy:**
- Partial-arc ring, default ~110° sweep, never exceeds 180° even at 100% data fill
- Anchored at the **bottom-right corner of the card**, partially clipped by the card edge
- Single gradient stroke, 8-10px thick depending on size
- Track is invisible — only the filled arc renders
- **No glow, no bloom, no drop-shadow.** Depth comes from the stroke gradient (lighter at the start of the arc, deeper at the tail end)
- Color tokenized by data meaning:
  - **Teal** — positive, income, on-track, growth
  - **Magenta** — primary highlight, savings, completed goals
  - **Deep purple** — neutral assets, spending
  - **Lavender** — secondary assets, projections
  - **Muted rose** — negative deltas only (never use for warnings, just direction-down)

**Sizes:**
| Size | Dimensions | Stroke width | Use case |
|---|---|---|---|
| `sm` | 60×60 | 8px | Inline / mini-cards (This Month income/spent/saved) |
| `md` | 100×100 | 10px | Standard data cards (Goals list, Accounts cards, Plan buckets) |
| `lg` | 160×160 | 10px | Hero cards (Net Worth, Goals detail) |

**Placement rules:**
- Always corner-anchored, never centered. **Single exception:** the Goals detail hero ring (section 7.2) — it's the goal's home and earns center stage.
- One FlowRing per card maximum
- Default corner is bottom-right. Top-right allowed for variety on rail observations.
- Card padding accommodates the partial clip — card content sits in the opposite quadrant from the ring so they never overlap

**Behavior:**
- Sweep maps directly to data: 0% = no arc, 100% = max sweep (180°)
- Hover: stroke saturation +15%. No movement. No glow.
- Tap: routes to the detail view for that metric (e.g. tap Goal ring → Goal detail)

**Animation:**
- On mount: arc draws from 0° to final sweep over 700ms with ease-out-quart
- Color gradient renders fully from the start (no fade-in)
- After mount: arc animates only when data changes — re-renders use 400ms tween from previous sweep to new sweep

**What FlowRing replaces:**
- All horizontal progress bars (deleted from the design language)
- The 10-dot "progress dot row" pattern from earlier dashboard concepts
- Any %-as-text-label pattern (the ring IS the percentage)

**What FlowRing does NOT replace:**
- `RoundGraph` (donut/allocation) — different use case, different geometry
- `GradientLineGraph` (trend over time)
- `BarGraph` (categorical comparison)

### 10.5 Component library

Build these as reusable primitives in `src/components/moneyFlow/v2/`. Old `src/components/moneyFlow/` gets deleted on cutover (see migration section).

- `MoneyCard` — glassmorphic container, 16px radius, standard padding
- `MoneyAmount` — Space Grotesk wrapper, handles formatting, color tinting on delta
- `GradientLineGraph` — one line, gradient fill, hover tooltip
- `RoundGraph` — donut, max 4 segments (for allocation/mix charts)
- `BarGraph` — vertical bars, minimum-gap rendering
- `FlowRing` — **the Flow Agent signature.** Corner-anchored partial-arc ring. See section 10.4.5 for full anatomy. Replaces all horizontal progress bars throughout the app.
- `SectionHeader` — title + optional subtitle + optional action button
- `RailObservation` — single Flow AI observation row with expand/dismiss
- `RailMessage` — single Flow AI chat bubble (used by both rail greeting and chat panel)
- `MoneyDial` — slider + editable number field with range-aware increments
- `Autocomplete` — combo input with preset list + free-text fallback + personal-history augmentation
- `PillRow` — single-select pill group for ≤6 options
- `PresetChips` — visually emphasized single-select for type/category fields
- `Dropdown` — for >6 options where pills don't fit
- `DayPalette` — 31-cell numeric palette for due dates
- `MonthYearPicker` — two side-by-side dropdowns, no calendar widget
- `AddAnotherButton` — persistent ghost button below repeatable lists

Single source of truth for `fmtDollar` lives in `src/lib/money/format.js`. The 8 duplicate copies from the audit get deleted.

---

## 11. Data Model

The current `useStore.js` money slice (lines 47-110 + scattered actions through 1853) is fundamentally compatible with this redesign — it already has cashAccounts, investAccounts, properties, planGoals, moneyFlowOnboarding, etc. The redesign requires **additions**, not a rewrite.

### 11.1 What stays

Everything currently in the store for: cashAccounts, cashTransactions, cashSubscriptions, cashGoals, investAccounts, investHoldings, investTargetAlloc, flow401kProfile, properties, propertyMortgages, propertyRentals, planGoals, planScenarios, planAssumptions, taxYears, taxAssumptions, moneyFlowOnboarding, moneyFlowPlan, moneyFlowGoals, moneyFlowCheckIns.

### 11.2 What gets added

```js
// Income — currently missing as a first-class entity
incomeSources: {},   // id -> { id, name, amount, frequency, type, isIrregular, irregularFloor?, irregularCeiling? }

// Bills — separated from subscriptions
bills: {},           // id -> { id, name, amount, dueDay, autopay, lastPaidAt }
// (cashSubscriptions stays for subscriptions)

// Liabilities — debts beyond mortgages and CCs already tracked
liabilities: {},     // id -> { id, name, type, balance, apr, minPayment, dueDay }

// Advisor state
advisorObservations: {},     // id -> { id, type, surfacedAt, dismissedAt, payload }
advisorMonthlyReviews: {},   // yearMonth -> { id, generatedAt, kpis, proposals, status: 'pending'|'applied'|'declined', appliedAt? }
advisorVoiceState: {},       // single record: { lastInteractionAt, stateMode: 'steady'|'stressed'|'momentum', recentJokes: [], recentCatchphrases: [] }

// Plan state — replace current moneyFlowPlan
financePlan: {
  monthBuckets: {},  // bucketId -> { id, label, target, current }
  weekEvents: [],    // chronological events
  longTermProjections: {},  // goalId -> { projectedDate, onTrack }
  updatedAt: null,
}
```

### 11.3 What gets removed

- `moneyFlowSpendLog` (only used by vision pipeline; merge into transactions)
- Orphan setters from audit I2.2: `manualContentByUrl`, `documentsForTopic`, `clearTopicSummary`, `deleteCodeLesson`, `getCodeProgress`, `allCodeProgress`, `removeInvestAccount`, `updateInvestHolding`, `removeInvestHolding`, `setInvestContribution`, `addTaxOpportunity`, `dismissTaxOpportunity` (none are Money Flow-related; cleanup that overlaps with audit T3)

### 11.4 What gets wired

These orphan setters from the audit *belong* to Money Flow and finally get used:
- `updateMoneyFlowGoal` → Goals detail edit button
- `deleteMoneyFlowGoal` → Goals detail delete button
- `toggleAdvisorPlanItem` → Finance Plan checkbox toggle
- `addMoneyFlowReplan` → Monthly Review "Apply to Budget" handler
- `updateMoneyFlowReplan` → editing a past month's applied review

### 11.5 Persistence migration

`useStore.js` needs the migrations layer flagged in the audit (I3.1). For this redesign:

```js
const MIGRATIONS = [
  // v1 → v2: add incomeSources from any inferred onboarding data
  (s) => ({ ...s, incomeSources: s.incomeSources ?? inferIncomeFromOnboarding(s.moneyFlowOnboarding) }),
  // v2 → v3: split bills from subscriptions
  (s) => ({ ...s, bills: s.bills ?? splitBillsFromSubs(s.cashSubscriptions) }),
  // v3 → v4: initialize advisor state
  (s) => ({ ...s, advisorVoiceState: s.advisorVoiceState ?? { lastInteractionAt: null, stateMode: 'steady', recentJokes: [], recentCatchphrases: [] } }),
]
```

This protects users who already onboarded under the current schema.

---

## 12. Migration Path

The redesign is large but the data layer mostly stays. Approach: **refactor in place**, not big-bang rebuild.

### 12.1 What gets deleted

- All files in `src/views/moneyFlow/` (replaced screen-by-screen)
- All files in `src/components/moneyFlow/` (replaced by v2 primitives in `src/components/moneyFlow/v2/`)
- The 8 orphan components confirmed in the audit (zero references)
- The 7 duplicate `fmtDollar` implementations
- `MoneyRightRail.jsx` (orphan, replaced by new `AdvisorRail.jsx`)
- Old onboarding `MoneyFlowOnboardingV2.jsx` (replaced by new 5-step flow)

### 12.2 What gets built

In order:

1. **`src/lib/money/format.js`** — single fmtDollar + helpers
2. **`src/components/moneyFlow/v2/`** — primitives library (section 10.5)
3. **`src/lib/money/finance-plan.js`** — plan generator (deterministic, no LLM) that builds month buckets + week events from current state
4. **`src/lib/chat/flowAIPersona.js`** — new system prompt builder (replaces Money Flow-routed calls in retrieve.js)
5. **`src/lib/chat/observationEngine.js`** — proactive observation generator (rule-based triggers from section 9.4)
6. **`src/lib/chat/monthlyReview.js`** — monthly agentic review generator (LLM-backed with structured output validator)
7. **`src/views/moneyFlow/v2/MoneyOnboarding.jsx`** — new 5-step onboarding
8. **`src/views/moneyFlow/v2/Dashboard.jsx`** — new dashboard
9. **`src/views/moneyFlow/v2/Accounts*.jsx`** — overview + 4 sub-pages
10. **`src/views/moneyFlow/v2/Transactions.jsx`** — list view
11. **`src/views/moneyFlow/v2/Expenses*.jsx`** — bills/subs + loans/cc
12. **`src/views/moneyFlow/v2/Goals*.jsx`** — list + detail
13. **`src/views/moneyFlow/v2/FinancePlan.jsx`** — plan surface
14. **`src/components/moneyFlow/v2/AdvisorRail.jsx`** — right rail
15. **Route swap in `App.jsx`** — `/money/*` routes point to v2 components
16. **Delete old `src/views/moneyFlow/` and `src/components/moneyFlow/`**

### 12.3 Cutover strategy

Old and new run in parallel under separate routes during build:
- Old: `/money` (unchanged)
- New: `/money-v2`

Once a screen is built and you've kicked the tires, the route swap happens for that one screen. When all 6 sections + onboarding are done, `/money-v2/*` becomes `/money/*` and the old code deletes.

This lets you keep using current Money Flow daily while the new build happens.

### 12.4 Timeline estimate (rough)

| Phase | Build effort |
|---|---|
| Primitives + format lib + persona prompt | 1-2 days |
| Onboarding (5 steps + vision wiring) | 2 days |
| Dashboard + Accounts overview + 4 sub-pages | 2-3 days |
| Transactions + Expenses (both sub-tabs) | 1-2 days |
| Goals (list + detail) + Finance Plan | 2 days |
| Observation engine + Monthly Review | 2 days |
| Advisor rail + bubble/long-form renderer | 1 day |
| Migration cutover + delete old code | 0.5 day |

**~12-15 days of focused engineering**, parallelizable across multiple Claude/Computer sessions.

---

## 13. What This Spec Does NOT Cover

Calling these out so we don't drift later:

- **Sayvings** (separate SaaS product, light mode, separate repo eventually)
- **Plaid / Stripe / payment integrations** (banned per standing brief, no monthly spend)
- **Mobile / responsive / cross-platform** (Windows desktop only)
- **Multi-user / sharing** (you + your brother is in scope but lives in `FlowAgent-Connect-To-Brother-Setup.md` and `FlowAgent-Shared-Connections-Policy.md`)
- **Tax module** (current store has taxYears/taxAssumptions but the UI is out of scope here; can be added as a 7th section later)
- **Crypto** (out of scope unless you say otherwise)

---

## 14. Sign-Off Checklist

Before code starts, confirm:

- [ ] IA: 6 sections — Dashboard / Accounts (4 sub-pages) / Transactions / Expenses (2 sub-tabs) / Goals / Finance Plan
- [ ] Onboarding voice: Option A Light (static field hints, no chatbot)
- [ ] Post-onboarding voice: full FINNY-style Flow AI with bubble/long-form split, persona sheet as written
- [ ] Advisor modes: Reactive + Proactive (daily observations) + Monthly Agentic (Apply/Decline)
- [ ] Visual: Origin/FireBudget layout discipline, Flow Agent brand, allowed graphs only (gradient line, round, vertical bar), banned graphs enforced (no horizontal bars)
- [ ] Data model: additions to current store as specified, no rewrite
- [ ] Migration: parallel `/money-v2` during build, refactor in place
- [ ] What's out of scope: Sayvings, Plaid/Stripe, mobile, tax module, crypto
- [ ] Frictionless inputs: MoneyDial, Autocomplete, PillRow, PresetChips, Dropdown, DayPalette, MonthYearPicker, AddAnotherButton — no bare text inputs, no native selects, no calendar widgets
- [ ] Autocomplete preset lists locked: banks (28), brokerages (17), 401k providers (16), income sources (12), bills (12), subscriptions (20), debts (10), goals (10)
- [ ] **FlowRing locked as signature visual** — corner-anchored partial arc, gradient stroke, no glow, replaces every horizontal progress bar in the app

When you give the green light, I start with the format lib + primitives library + persona prompt builder (the foundation). That gets us to a place where every subsequent screen builds fast.
