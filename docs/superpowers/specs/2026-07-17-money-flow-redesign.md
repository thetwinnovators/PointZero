# Money Flow — Review & Redesign

Date: 2026-07-17. Grounded in a full code audit of `src/views/moneyFlow/**`, `src/lib/money*/**`,
`src/lib/flowAI/**`, `cloudflare/plaid/worker.js`.

## 1. What exists today (short form)

Three generations coexist: dead V1 (~6,600 LOC), a legacy `/money/*` workspace (routed, unlinked), and the
canonical V2 shell. V2 is **mostly presentation**: Plaid sync (via Cloudflare Worker, read-only), Goals CRUD,
spend log, profile/assumptions/notification settings, and a rule-based insight engine are real; almost every
other edit (quick-logged transactions, manual accounts, bills, 401k/property/tax inputs, checklists) lives in
React `useState` and evaporates on unmount. Meanwhile a **substantial engine layer is built and dead**:
`planGenerator` (7-phase priority plan, avalanche/snowball), `replanEngine`, `debtStrategies`, `rules401k`
(+ 2026 IRS limits), `visionExtract` (OCR+vision statement parsing), and a full compliance pipeline
(classifier → rewrite/block → audit log) that **nothing imports**.

## 2. Critical flaws

1. **Fabricated income poisons "grounded" AI.** `EMPTY.moneyFlowOnboarding.monthlyTakeHome = 5800` /
   `takeHomePerPaycheck = 2700` are back-filled by `migrate()` into every store. Safe-to-spend, the surplus
   insight, and the tax estimate all fire on a $69,600/yr income the user never entered — and the insight
   validator can't catch it because the numbers "really are" in the store.
2. **Onboarding data is discarded.** V2 onboarding captures income/bills/goal and then only sets
   `mf2.onboarded='1'`.
3. **Ephemeral edits everywhere** (§1) — the app forgets what the user tells it, while coach copy claims
   "I'll remember it next time."
4. **Compliance gate unplugged.** Money answers reach the user without the built classifier/refer-out/audit
   path; only a static disclaimer renders.
5. **Two net worths.** The `getNetWorth` AI tool ignores Plaid while the dashboard shows Plaid net worth —
   chat and screen can disagree simultaneously.
6. **Split persistence**: synced `flowagent.v1` blob + unsynced `mf2.*` keys + `flowagent_plaid_data`,
   all per-origin/port (known risk). Demo constants (WEEKLY_BUDGET=800, fake trends, 2026-04/05 dates)
   render as if real when Plaid is unlinked.
7. Small but real: AdvisorRail navigation reads `params.route` while triggers emit `params.view` (dead
   "See details"); `getUserName()` calls a nonexistent `useStore.getState`; import UIs are theater
   (hardcoded extraction results, dropzones without handlers).

## 3. Redesign

### 3.1 Data schema — one store, provenance-tagged

Single `moneyFlow` domain object (target: daemon SQLite per the persistence-direction memory; interim:
one synced store slice — retire `mf2.*` keys into it):

```
profile        { filingStatus, state, dependents[], householdType, minimumBuffer }
income         { monthlyTakeHome, source, provenance, updatedAt }        # provenance: manual|plaid_inferred|null
accounts[]     { id, kind: checking|savings|credit|loan|invest|401k|property,
                 balance, apr?, provenance: plaid|manual, plaidAccountId? }
transactions[] { id, date, amount_cents, merchant, category, provenance: plaid|manual|chat, accountId? }
bills[]        { id, label, amount_cents, dueDay, cadence, provenance: inferred|manual, confirmed: bool }
debts[]        { id, type, balance_cents, apr, minPayment_cents, provenance }
goals[]        { id, label, target_cents, targetDate, priority, monthlyNeeded, feasibility, status }
plan           { generatedAt, items[], progress }        # planGenerator output
checkIns[]     { forMonth, endingBalance, saved, paidToDebt, spent, decisions[] }
insights[]     { ...existing shape (already good: dedupe, grounding validator, lifecycle) }
```

Rules: **integer cents** for all money fields (kill float drift); every derived number carries
`{status: verified|derived|no_data, inputs[]}`; **no defaults that look like data** — absent income is
`null` and every consumer must render/skip a `no_data` state instead of computing on $5,800.

### 3.2 Core decision rules (the dead engines, revived and wired)

Order of operations (matches the built `planGenerator`, which encodes standard practice):

```
WHEN  plan is (re)generated
THEN  allocate monthly capacity in strict order:
  1. Starter emergency fund → $1,000            (skip when met)
  2. Employer 401k match → contribute to match  (parses "100% up to 3%")
  3. All debt minimums
  4. High-interest debt (APR ≥ 8%) → 50% of remaining capacity,
       avalanche by default; snowball WHEN personality.frugality < 3
  5. Emergency fund → 3–6 months of bills
  6. Tax-advantaged investing (Roth IRA cap/12, then 401k beyond match)
  7. Goals → remaining capacity split by priority weight
capacity = income.monthlyTakeHome − Σ bills − Σ debt minimums
```

```
WHEN income.monthlyTakeHome increases by ≥ 5%     THEN propose raising steps 4–7 allocations pro-rata (approval-gated)
WHEN a debt's APR ≥ 8% exists AND step 4 gets $0  THEN insight: payoff is being starved + why
WHEN a bill due ≤ 3 days > safe-to-spend           THEN existing bill_shortfall insight (keep)
WHEN check-in deviates > 10% from plan             THEN trigger replanEngine (scope full when > 30%)
WHEN safe-to-spend has status no_data              THEN suppress surplus/shortfall insights entirely
```

Every recommendation carries `{rule_id, inputs, formula}` so the "why" is one template away — extend the
insight grounding validator (already good) to plan items.

### 3.3 Fix list (ordered)

1. **Kill fabricated defaults**: income defaults → `null`; `computeSafeToSpend` returns `no_data`;
   migrate() stops back-filling 5800/2700. Gate insights on real income.
2. **Persist onboarding** into the schema above; persist quick-log/manual accounts/bills (they already have
   store-shaped objects — wire the writes).
3. **Plug in the compliance router**: route money-domain chat answers through
   `responseRouter.routeMoneyResponse` (classifier model already specced); audit log becomes live.
4. **One net worth**: `getNetWorth` tool reads the same Plaid+manual accounts as the dashboard.
5. **Revive engines behind V2**: planGenerator → Finance Plan tab ("Reanalyze" runs it for real);
   debtStrategies → Expenses payoff pills (real projections, custom reorder UI); rules401k → 401k tab;
   visionExtract → ImportModal (replace the fake setTimeout extraction).
6. **Demo-mode honesty**: unlinked state shows an explicit "sample data" badge on every fabricated number;
   remove fake coach claims.
7. Bug sweep: `params.view` vs `route`, `getUserName`, 30-day dueDay math → real calendar months,
   delete V1 tree + orphaned `/money/*` routes after extracting anything reused.

## 4. AI / voice / context recommendations

- **AI insight reasoner**: keep triggers deterministic (they're the safety layer); let Ollama only *phrase*
  the insight from the validated snapshot — the number-grounding validator already enforces honesty.
- **Voice**: money mutations (log expense, goal changes) get read-back confirmation; monthly check-in as a
  guided voice flow ("Ending balance? … Saved? …") writing a real check-in row.
- **Cross-app**: expose `moneyFlow.riskBudget` = f(safe-to-spend, EF status) as a read-only field Flow Trade
  reads to scale `risk_per_trade_pct` (data read, not agent-to-agent chat — see cross-app spec).
- **Web search**: allowed only for reference rates/limits (IRS numbers, APR benchmarks) with source URL
  required; user account math must come from local data only.
