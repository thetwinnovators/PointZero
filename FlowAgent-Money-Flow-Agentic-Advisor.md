# Money Flow — Agentic Financial Advisor (Living Plan + Master Checklist)

**Addendum to:** `FlowAgent-Money-Flow-Spec-v2.md`
**Status:** Proposed
**Build time:** +18 hours on top of the 47-hour v2 base
**Total Money Flow:** ~65 hours

---

## 0. What this changes (one paragraph)

Money Flow becomes an **agentic financial advisor**. After onboarding, FlowAI analyzes your income, debts, and discretionary capacity, then collaborates with you to set one or more dated financial goals. It generates a **master plan checklist** — an interactive, ordered, dated list of every action you need to take across budgeting, debt payoff, saving, and investing to reach those goals on time. Every month, FlowAI asks **two numbers** (ending balance, total saved/spent/paid-toward-debt) and uses the delta against the plan to either congratulate, gently course-correct, or fully re-plan. The checklist *lives* — it updates when your income changes, when you add a goal, when a month goes off-plan, when a debt gets paid off ahead of schedule. The user always sees the same single canonical view: "what am I doing this month, why, and am I on track?"

---

## 1. Where this slots into the v2 spec

| v2 section | Status after this addendum |
|---|---|
| §3 Onboarding (6 steps) | **Extended:** new Step 6.5 — goal capture (was just one prompt, now a guided flow) |
| §4 Weekly Budget landing | **Extended:** master plan progress bar + "this week's action" tile above the chart |
| §5 Weekly Budget Planner | **Re-purposed:** weekly numbers are now derived from the plan, not free-form |
| §6 401(k) Planner | **Wired in:** 401(k) recommendations become checklist items, not standalone advice |
| §7 Debt Eliminator | **Wired in:** debt strategy becomes a sequence of checklist items, not a standalone view |
| §8 Goals | **Promoted:** Goals is now the *origin* of the plan, not a sibling tool |
| New §G | **Goal Planner** (post-onboarding wizard) |
| New §P | **Master Plan Checklist** (the new heart of Money Flow) |
| New §M | **Monthly Check-In** (two-number ritual + replan trigger) |
| New §R | **Re-Planning Engine** (rules that turn life changes into checklist diffs) |

---

## 2. Lifecycle — from onboarding to lived plan

```
Onboarding (6 steps, §v2.3)
   ↓
[NEW] Goal Planner — pick or set 1–3 dated goals (§G)
   ↓
[NEW] Plan Generator — FlowAI builds the Master Plan (§P.1)
   ↓
Money Flow landing now shows Master Plan progress (§v2.4 extended)
   ↓
User executes weekly actions against the checklist
   ↓
[NEW] Monthly Check-In — 1st of month, two-number prompt (§M)
   ↓
[NEW] Replanning Engine — diff plan vs reality, update checklist (§R)
   ↓ (back to landing)
```

The user never sees these as phases. They see one screen, one checklist, one monthly nudge. The plumbing underneath is staged.

---

## G. Goal Planner — the post-onboarding wizard

### G.1 When it runs

- First time, immediately after the 6-step onboarding completes (replaces the v2 §3.4 "Open Money Flow" terminal screen)
- Re-runnable from `Money Flow → Settings → Manage goals`
- Auto-triggered if all active goals are completed and no new ones exist

### G.2 Surface

Glass panel on the dotted canvas. Same conversational shell as onboarding — one question per turn, FlowAI chat-style with structured inputs.

### G.3 The five steps

**Step G-1 — What matters most right now?**
> "JENO, given what you told me, here's what I see:
> • $X/month discretionary
> • $Y/month going to debt minimums
> • $Z saved or invested already
>
> Before we pick a goal, what's weighing on you the most?"

Chip selector (single-select):
- 🔥 *Get out of debt*
- 🛟 *Build a safety net*
- 🏠 *Buy something big* (house / car / etc.)
- 🚀 *Retire early*
- ✈️ *Save for a specific thing* (travel / wedding / kid / etc.)
- 🪙 *Just build wealth in general*

FlowAI uses this to **bias the plan generator's defaults**, not to lock the user in. (Anti-pattern: don't force a user into a Dave-Ramsey-only path. The choice tilts priorities, doesn't define them.)

**Step G-2 — Set Goal #1**

Inline form on the glass panel:
- **Label** — short text, e.g. "Debt-free", "Emergency fund", "House down payment", "Roth maxed every year"
- **Target $** — number field
- **Target date** — date picker, with "no specific date" toggle. If no date, FlowAI computes an *implied* date based on current capacity and shows it as a soft suggestion.
- **Priority** — slider 1–5 (defaults from Step G-1)
- **Auto-allocate?** — toggle "Yes, let FlowAI route money toward this automatically"

Live computation below the form, updates as the user types:
> "At your current $X/month free capacity, this needs **$Y/month** to hit by [date].
> That's [P%] of your monthly free money. **Feasible.**"

Or:
> "This needs **$Y/month** but you only have **$X/month** free. **Tight.**
> Options:
> 1. Push the date out to [date+N months] — needs $W/month, feasible.
> 2. Cut discretionary spending by $V/month — see what to cut.
> 3. Increase income (side gig, etc.)."

Each option is a tap that updates the form fields.

**Step G-3 — Add a second goal? (optional, max 3)**

Same form. After each goal added, the live summary updates:
> "Two goals = $X/month combined. You have $Y/month free. $Z left over."

If the user tries to add a third infeasible goal, FlowAI shows the trade-off explicitly:
> "Adding this means the first goal slips to [later date]. OK with that?"

**Step G-4 — Money personality recap**

Quick re-confirm of the three sliders from onboarding (risk, frugality, detail). The plan generator uses these to choose, e.g., aggressive vs balanced glide path, or Avalanche vs Snowball for debt.

**Step G-5 — Review and approve**

FlowAI shows a one-page summary:
> "Here's the plan we're going to build:
> • Goal 1: Debt-free by Mar 2028 — $385/mo
> • Goal 2: 6-month emergency fund by Dec 2027 — $250/mo
> • Order: Build $1k starter EF first → Crush Chase APR → Build full EF → Pile into Roth
> • Monthly check-in: 1st of each month, two numbers
>
> Generate my checklist?"

[ Generate plan ] [ Adjust ] [ Save for later ]

### G.4 Goal data model

```js
// src/lib/moneyFlow/state.js — addition to v2 state slice
goals: [{
  id:           'goal_<uuid>',
  label:        string,
  target:       number,        // dollars
  targetDate:   ISO | null,
  priority:     1-5,
  autoAllocate: boolean,
  monthlyNeeded: number,       // computed
  feasibility:  'feasible' | 'tight' | 'infeasible',
  status:       'active' | 'paused' | 'achieved' | 'abandoned',
  createdAt:    ISO,
  achievedAt:   ISO | null,
}]
```

---

## P. Master Plan Checklist — the new heart of Money Flow

### P.1 What the plan generator does

When the user taps **Generate my checklist** at the end of Goal Planner, FlowAI runs a deterministic plan-builder against the user's profile, goals, and personality settings. The output is a flat, ordered, dated list of **plan items**. Plan generation is rule-based (not LLM-creative) so the math is reproducible and audit-able.

### P.2 Plan generation rules (the algorithm)

Input:
- Onboarding profile (income, fixed bills, debts, retirement accounts, personality)
- Goals (with target $, date, priority)

Output: a list of plan items, each with `{ id, kind, label, dollars, dueDate, recurrence, status, dependsOn[], goalId }`.

#### P.2.1 Foundation items (always created, first in the list)

| Item | Trigger | Recurrence |
|---|---|---|
| **Build $1,000 starter emergency fund** | Always (if no EF or EF < $1k) | One-time, target date = 60 days from plan start |
| **Capture full 401(k) match** | If `currentContribPct < matchCapPct` and 401(k) exists | One-time action item, then recurring "verify still capturing match" yearly |
| **Pay all minimums on all debts** | Always (if any debt) | Monthly, in perpetuity until each debt = $0 |

These three are non-negotiable per standard personal finance practice (see Bogleheads "Prioritizing investments" wiki, NerdWallet's order of operations, Ramsey's first baby steps). FlowAI's "agentic" judgment here is the **ordering and the sizing**, not the existence.

#### P.2.2 Debt items (one item per debt, ordered by strategy)

Use the user's debt strategy preference from Step G-4 (Avalanche default; Snowball if `frugality < 3`; Hybrid if explicitly chosen).

For each debt, generate:
- **Pay off [debt name]** — one item per debt
  - `dollars`: minimum payment + allocated extra (computed)
  - `dueDate`: when this debt hits $0 at this payment rate
  - `recurrence`: monthly until paid
  - `dependsOn`: previous debt in strategy order (so the user sees the cascade)

The "allocated extra" is what's left over after foundation items and goal contributions are funded.

#### P.2.3 Goal items (one or more items per goal, sized by `monthlyNeeded`)

For each `goal.status === 'active'`:
- **Save $X toward [goal label]**
  - `dollars`: `goal.monthlyNeeded`
  - `dueDate`: monthly, recurring until `goal.target` is hit or `goal.targetDate` arrives
  - `recurrence`: monthly
  - `dependsOn`: foundation items (starter EF must be done first)

#### P.2.4 Tax-advantaged investing items (after foundation + high-APR debt cleared)

- **Max Roth IRA** — if `goal includes wealth/retirement` or `personality.detailLevel > 3`
  - Computed annual amount, sliced into monthly contributions ($583/mo for $7k limit)
  - `dependsOn`: all debts with APR > 10% must be paid off first (the standard "pay off high-interest first" rule)
- **Bump 401(k) above match** — only suggested after Roth is maxed (per Bogleheads order: match → Roth → 401(k) → taxable)
- **HSA contributions** — if user has HDHP and didn't max it

#### P.2.5 Phase ordering — implicit, not visible

The user does NOT see "Phase 1, Phase 2…" labels (per their explicit choice in the design question). They see one master list. But under the hood, items are ordered by:

1. Starter EF ($1k) — always first
2. Capture 401(k) match — runs in parallel from month 1
3. Pay minimums (foreground task) — runs in parallel from month 1
4. Crush highest-APR debts (per strategy) — until APRs all < 10%
5. Build full EF (3–6 months of expenses)
6. Max Roth IRA
7. Hit named goals (house, kid, etc.)
8. Bump 401(k) above match
9. Taxable brokerage / extra retirement

When step N completes, the items it was blocking become visible/active.

### P.3 Plan item data model

```js
// src/lib/moneyFlow/state.js — addition
plan: {
  generatedAt:   ISO,
  generatorVersion: '1.0',   // for migration if rules change
  items: [{
    id:         'plan_<uuid>',
    kind:       'foundation' | 'debt' | 'goal' | 'invest' | 'review',
    label:      string,                      // "Pay $400 toward Chase"
    rationale:  string,                      // one-line why (shown in tooltip)
    dollars:    number,
    dueDate:    ISO,
    recurrence: 'once' | 'monthly' | 'yearly' | null,
    status:     'pending' | 'in_progress' | 'done' | 'skipped' | 'replanned',
    completedAt: ISO | null,
    dependsOn:  ['plan_<uuid>', ...],
    goalId:     'goal_<uuid>' | null,
    debtId:     'debt_<uuid>' | null,
  }],
  progress: {
    totalItems:     number,
    doneItems:      number,
    nextDueAt:      ISO,
    onTrackPercent: 0-100,
  }
}
```

### P.4 The checklist UI — single canonical view

Lives at `/money-flow` (the landing — same route as v2 §4, but extended).

**What's now ABOVE the chart on the landing:**

```
┌──────────────────────────────────────────────────────────────┐
│  Your plan                                                    │
│  ────────────────                                             │
│                                                               │
│  ◐  68% on track to debt-free by Mar 2028                    │
│  ◔  41% to 6-month emergency fund by Dec 2027                │
│                                                               │
│  This week                                                    │
│  ✓  Paid Chase $400  (done · 2 days ago)                     │
│  ◌  Save $250 to Roth IRA  (due Friday)                      │
│  ◌  Save $200 to Emergency Fund  (due Friday)                │
│                                                               │
│  This month                                                   │
│  ◌  Verify still capturing 401(k) match  (due Apr 30)        │
│  ⏳ Discover paid off  (projected Jun 12)                     │
│                                                               │
│  [ Open full plan ]   [ Monthly check-in due in 3 days ]     │
└──────────────────────────────────────────────────────────────┘
              [ existing weekly budget chart from v2 ]
              [ existing 3-action row from v2 ]
```

Then *under* the chart, everything from v2 §4 stays.

The "Your plan" tile is the new hero. The chart is now context, not the headline.

### P.5 Full plan view — `/money-flow/plan`

Tap "Open full plan" → dedicated full-page checklist. Same chart language elsewhere doesn't apply here — this is a list, not a chart.

Layout:

```
┌─────────────────────────────────────────────────────────────┐
│  Your Master Plan                              Last updated  │
│                                                Mar 1, 2026   │
│                                                              │
│  Goal 1 — Debt-free by Mar 2028                              │
│  ────────────────────────────────────────────                │
│  ✓  Build $1k starter emergency fund        Mar 15, 2026     │
│  ●  Pay $400/mo to Chase (22% APR)          ongoing · ◆◆◆◆◆ │
│  ○  Pay $300/mo to Discover (19% APR)       starts Jul 2026  │
│  ○  Pay $200/mo to Sallie Mae (5% APR)      starts Jan 2027  │
│                                                              │
│  Goal 2 — 6-month emergency fund by Dec 2027                 │
│  ────────────────────────────────────────────                │
│  ✓  Save $1k starter buffer                 Mar 15, 2026     │
│  ●  Save $250/mo to high-yield savings      ongoing · ◆◆◆   │
│  ○  Bump to $400/mo after Chase paid off    starts Jul 2026  │
│                                                              │
│  Always                                                      │
│  ────────────────────────────────────────────                │
│  ●  Pay all bills on time                   recurring         │
│  ●  Capture full 401(k) match (5%)          recurring         │
│  ◌  Monthly check-in                        Apr 1, 2026      │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

Icons:
- `✓` done (one-time)
- `●` active/recurring, on track
- `◌` upcoming, blocked by a dependency
- `○` future (visible but not actionable yet)
- `⏳` waiting on something
- `⚠` off-track (highlighted in soft red)

Tap any item → drawer with:
- The **rationale** ("This is here because Chase has the highest APR.")
- The **math** ("$400/mo × 22 months at 22% APR → debt-free [date], save $1,640 vs minimums.")
- The **dependency graph** (what unlocks when this is done)
- Actions: `Mark done` · `Replan around this` · `Skip with reason`

### P.6 Action affordances on each item

| Action | Effect |
|---|---|
| **Mark done** | Sets `status='done'`, `completedAt=now`. If recurring, schedules next occurrence. Plan progress recalculates. |
| **Skip this month** | One-time exception. Logged with reason. Doesn't replan unless 2+ skips in a row (then triggers replanning). |
| **Replan around this** | User explicitly says "this isn't going to happen". Plan generator re-runs with that item excluded or its dollars reduced. |
| **Move to next month** | One-tap deferral, max 2 times before forced replan. |
| **Ask FlowAI why** | Opens QuickChat with prompt: "Explain why item [label] is in my plan." |

---

## M. Monthly Check-In — the two-number ritual

### M.1 When it runs

- 1st day of every month at 9 AM local (configurable in Settings)
- Surfaces as a single chip on the Money Flow landing: `Monthly check-in due — takes 30 seconds`
- Also surfaces as an in-app notification
- Falls back to "due now" banner if not done by the 7th

### M.2 The flow — exactly two prompts

**Prompt 1 — Ending balance:**
> "What was your ending balance on March 31?"
> [number field with currency mask] [Don't know — use last month +/- average]

FlowAI explains in a `?` tooltip: "Sum of every checking + savings account as of the last day of last month. Look at your bank app's home screen."

**Prompt 2 — What moved:**
> "And how did the money move last month?"
> 
> Saved/invested:      $ ___   [Don't know]
> Paid toward debt:    $ ___   [Don't know]
> Spent (everything else): auto-computed
>
> FlowAI computes: "Last month you spent $X — that's $Y vs your $Z target."

If the user clicks "Don't know" on either, FlowAI uses the plan target as a fallback and marks the month as `unverified` so future replans weight it less.

### M.3 What happens after

FlowAI runs the **replanning engine** (§R) with the new balance + the deltas, then presents the result:

> "March check-in results:
> ✓ You're on track for both goals.
> Net worth: $14,200 → $14,890 (+$690)
> 
> One small note: you spent $40 more on Fun than budgeted. Want to adjust next month's Fun bucket up, or just hold the line?"

[ Hold the line ] [ Bump Fun by $10/wk ] [ Open the plan ]

Or:

> "March check-in results:
> ⚠ Off track on debt-free goal by about 6 weeks.
> Income held but you skipped one Chase payment.
>
> Want me to:
> 1. Push debt-free date out 6 weeks (path of least pain)
> 2. Bump next month's payment by $200 to recover (tighter month)
> 3. Replan the whole thing — show me options"

[ Push date ] [ Recover ] [ Replan ]

### M.4 Check-in data model

```js
// src/lib/moneyFlow/state.js — addition
checkIns: [{
  id:                 'checkin_<uuid>',
  forMonth:           '2026-03',
  completedAt:        ISO,
  endingBalance:      number,
  savedThisMonth:     number,
  paidToDebtThisMonth: number,
  spentThisMonth:     number,       // derived
  isUnverified:       boolean,
  decisions:          [{ kind, params }],   // what the user chose at the end
}]
```

### M.5 Streak signal (gentle, not gamified)

A tiny pill on the landing shows `4 months in a row ✓` for users on a streak. Reset silently on miss — no shame, no nag. (Anti-pattern: never make missing a check-in feel like failure; just keep showing up next month.)

---

## R. Re-Planning Engine — the agentic loop

### R.1 What triggers a replan

| Trigger | Replan scope |
|---|---|
| Monthly check-in shows >10% off-target on any goal | **Partial** — affected goal only |
| New goal added | **Partial** — recompute allocations |
| Income changes (user edits in Settings) | **Full** — rebuild all items |
| Bill added/removed (>$50/mo change) | **Full** — rebuild |
| Debt paid off (yes — even good news triggers it, to roll forward) | **Partial** — reassign that payment to next item |
| User skips an item 2 months in a row | **Surfaced for review** — FlowAI asks "Is this realistic for you? Should we remove or shrink it?" before changing anything |
| User explicitly taps "Replan around this" | **Targeted** — recompute around that item |
| 90 days elapsed without any replan | **Health check** — FlowAI runs a silent pass; if everything matches, no-op; if drift detected, surfaces a chip |

### R.2 What the replan does

Re-runs the plan generator (§P.2) with current inputs, then **diffs** the new plan against the old one. Only the diff is surfaced to the user.

Example diff message after a debt-payoff:
> "Discover is paid off — nice. Here's what changes:
> + $300/mo freed up
> + Going forward, $200/mo goes to Sallie Mae (was $0)
> + $100/mo extra to your Emergency Fund
> → New EF completion date: Sep 2027 (was Dec 2027) ✓"

[ Apply changes ] [ Show me alternatives ]

The user accepts (or asks for alternatives). The plan checklist updates. Items that no longer apply get crossed out with `replanned` status (not deleted — preserves history).

### R.3 Replan ledger

Every replan is recorded for transparency:

```js
replans: [{
  id:           'replan_<uuid>',
  at:           ISO,
  trigger:      enum,
  scope:        'partial' | 'full' | 'targeted',
  itemsAdded:   ['plan_<uuid>'],
  itemsRemoved: ['plan_<uuid>'],
  itemsModified: [{ id, before, after }],
  goalImpacts:  [{ goalId, oldDate, newDate, oldMonthly, newMonthly }],
  userDecision: 'accepted' | 'rejected' | 'alternative_chosen',
}]
```

A "Plan history" tab in `/money-flow/plan/history` shows the ledger. Useful for reflecting on how the plan has evolved.

---

## 3. FlowAI's role — explicit boundaries

### 3.1 What FlowAI does as your agentic advisor

- **Generates** the initial plan from your inputs and goals using the rules in §P.2
- **Re-evaluates** on every check-in and known life-event trigger
- **Recommends** specific allocations with dollar amounts and dates
- **Explains** why each item exists, when asked
- **Defers** to the user on every decision — replans are *proposed*, not applied silently
- **Remembers** prior decisions so it doesn't re-suggest things you've already declined

### 3.2 What FlowAI does NOT do

- ❌ Send payments. (No Plaid, no Stripe — you make the payment, FlowAI tracks.)
- ❌ Recommend individual stocks or funds. (Allocation categories only: "low-cost target-date fund," "high-yield savings.")
- ❌ Recommend tax positions that aren't clearly grounded in IRS limits / standard deductions. Refer out to CPA/EA for anything ambiguous.
- ❌ Replan silently. Every change is shown as a diff with an explicit `Apply` button.
- ❌ Read your bank account. The two-number check-in is the only signal.
- ❌ Touch Sayvings. Separate product.

### 3.3 System prompt addition (extends v2 §10.1)

When the route is `/money-flow/*` AND `plan.items.length > 0`, the system prompt gets an extra block:

```
JENO's active plan (Master Plan v<generatorVersion>):

Goals:
- [for each active goal] {label}: target ${target} by {targetDate} — {progressPct}% complete, {onTrack?'on track':'off track'}

Current plan items:
- [for each item where status in {pending, in_progress}, ordered by dueDate] {label} | ${dollars} | {dueDate} | {kind}

Recent check-ins (last 3):
- [for each] {forMonth}: ending {endingBalance}, saved {savedThisMonth}, paid debt {paidToDebtThisMonth}

When the user asks about money:
1. If their question is about a specific plan item, reference it by label and explain its rationale from the plan generator's rules.
2. If they ask "am I on track?" — reply with the goals' on-track status and the most recent check-in result.
3. If they ask for a change, show the diff before applying.
4. Never invent a new plan item out of conversation — direct them to "Adjust plan" which runs the generator.
```

---

## 4. UI integration points

### 4.1 New routes

- `/money-flow/goals/new` — Goal Planner wizard (steps G-1 through G-5)
- `/money-flow/plan` — Full Master Plan checklist view
- `/money-flow/plan/history` — Replan ledger
- `/money-flow/checkin` — Monthly check-in (deep-linked from chip and notification)

### 4.2 Existing surfaces, modified

- `/money-flow` (landing) — adds the "Your plan" tile above the v2 weekly chart
- `/money-flow/401k` — recommendations become **proposed plan items** with "Add to plan" button instead of standalone advice
- `/money-flow/debt` — strategy selection becomes a **plan generator input** rather than a one-off choice; "Apply" generates plan items
- `/money-flow/goals` — list of active goals with progress; each goal's items are derived from the master plan

### 4.3 Left-rail / nav changes

The nav drawer (v2 §9) adds two items right after "This week":
```
Money Flow
├── This week (landing)
├── Plan ⭐ NEW
├── Monthly check-in ⭐ NEW
├── 401(k) planner
├── Debt eliminator
├── Goals
├── Plan history ⭐ NEW
├── ───
├── (rest unchanged)
```

### 4.4 The Daily / Monthly Chip integration

The v2 §10.2 "FlowAI's daily check-in chip" mechanism is extended:

| Day of month | Default chip |
|---|---|
| 1st – 7th | `Monthly check-in due — takes 30 seconds` (high priority) |
| 8th – end of month | Same v2 behavior (spend pace, etc.) |
| Any day, if plan is off-track by >10% | `You're behind on [goal] — want to look?` |

Still one chip at a time. Still dismissable.

---

## 5. Build plan — 18 hours on top of v2's 47

| Phase | Work | Time |
|---|---|---|
| **A1** | Goal Planner wizard (5 steps, conversational shell reusing onboarding chrome) | 3 hrs |
| **A2** | Plan generator algorithm (`src/lib/moneyFlow/planGenerator.js`) + rules from §P.2 | 4 hrs |
| **A3** | Master Plan Checklist UI (`/money-flow/plan` page) with item drawer, dependency rendering, status icons | 3 hrs |
| **A4** | "Your plan" landing tile (above the v2 chart) with goal progress + this-week/this-month rollup | 1.5 hrs |
| **A5** | Monthly Check-In flow (two-number prompt → result panel) | 2 hrs |
| **A6** | Replanning engine (`src/lib/moneyFlow/replanEngine.js`) with diff computation + UI confirm flow | 3 hrs |
| **A7** | Plan history (`/money-flow/plan/history`) with replan ledger view | 0.5 hr |
| **A8** | System prompt augmentation (extend v2 §10.1 with plan context block) | 0.5 hr |
| **A9** | Scheduler wiring — monthly check-in trigger, off-track chip detector | 0.5 hr |
| **A10** | Acceptance test pass | 1 hr |

**Total: ~18 hours.** Sequenced after v2's M1 through M8 (so the chart language and onboarding exist first).

---

## 6. Acceptance criteria

1. **Plan exists after onboarding:** completing the 6-step onboarding + Goal Planner produces a non-empty `plan.items` array within 2 seconds.
2. **Single canonical view:** the user can answer "what am I doing this month?" by looking at the landing's "Your plan" tile alone, without navigation.
3. **Two-number check-in:** monthly check-in completes with exactly two numeric inputs, in under 60 seconds.
4. **Replan shows diff, not silent change:** any plan update is gated behind an explicit "Apply" confirmation that shows what changed.
5. **Transparency:** every plan item has a `rationale` string accessible in 1 tap.
6. **Re-runnable:** Goal Planner can be re-opened from Settings without losing prior data.
7. **Plan history:** the user can see the chronological sequence of replans with reason and impact.
8. **Off-track detection works:** if a check-in shows >10% deviation, the landing chip warns within 1 second of check-in completion.
9. **No phantom items:** every plan item must trace to a generator rule (§P.2) — never to an LLM hallucination. Validated by a `planGenerator.test.js` that runs the rules against fixture inputs and asserts deterministic output.
10. **Privacy preserved:** plan, check-ins, replans all stored locally (IndexedDB). The "Share with bro" KB never includes them by default (per the shared-connections-policy).

---

## 7. Anti-pattern additions

- **#124** — No phases visible in the UI. The plan is one ordered list. (Per your design call.)
- **#125** — No bank statement parsing. Two-number check-in is the contract. (Per your design call. Can be added later as opt-in.)
- **#126** — Never silently mutate the plan. Replans are always proposals with `Apply` buttons.
- **#127** — Never suggest specific securities. Allocation categories only.
- **#128** — Never gamify check-ins. Streak counter is a quiet pill, missed months are not "broken streaks" with red icons.
- **#129** — Never auto-generate goals from inferred behavior. Goals are explicit, user-typed.
- **#130** — Never trigger a replan based on a single skipped item — require two-in-a-row or an explicit user "this isn't realistic" signal.
- **#131** — Never include plan items, goals, or check-ins in the Share-with-Bro sync. Money is personal-tier.
- **#132** — Never store the plan only in localStorage — use IndexedDB so a browser cache wipe doesn't destroy the user's plan.
- **#133** — Never re-run the plan generator on every page render. Cache the output; only re-run on triggers in §R.1.

---

## 8. Open questions for you

1. **Default check-in day** — 1st of month at 9 AM local OK? Or do you want it tied to your actual payday cadence (e.g. 1st and 15th if you're paid bimonthly)? Recommendation: 1st of month for simplicity; configurable later.
2. **Off-track threshold** — I picked 10% deviation as the trigger for the warning chip. Higher (15%, less noisy) or lower (5%, more attentive)? Recommendation: 10%.
3. **Plan generator versioning** — when I tweak the rules in §P.2 later, do existing plans auto-migrate (re-run with new rules and show diff) or stay frozen until the user opts in? Recommendation: stay frozen by default; show a "New plan logic available — review changes?" chip when the user is ready.
4. **What does Money Flow do if you've already achieved everything?** — Default to a "Maintenance mode" with just the recurring items (capture match, bills on time, monthly check-in)? Or auto-prompt for a new goal? Recommendation: maintenance + a soft suggestion to add a new goal.
5. **Upload statement as an upgrade** — you chose two-number for now. Want me to spec the upload path as a future option (4 hours additional), or leave it out entirely? Recommendation: spec it as a future option so we have the design when you want it.

---

## 9. What this is NOT

- ❌ Not a robo-advisor that picks securities
- ❌ Not a budgeting app that imports your transactions
- ❌ Not a "credit score booster" or credit-report monitor
- ❌ Not connected to any bank (no Plaid)
- ❌ Not connected to any payment rail (no Stripe)
- ❌ Not Sayvings
- ❌ Not advice for outside users — Money Flow is your private tool, FlowAI gives you direct recommendations as a personal coach, refers out to a CPA/EA for tax-specific questions
