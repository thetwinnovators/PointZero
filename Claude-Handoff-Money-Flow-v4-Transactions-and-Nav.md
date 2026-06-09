# Claude Code Handoff. Money Flow v4. Transactions rebuild + horizontal nav + magenta primary CTA

Owner: JENO TV. Project: FlowAgent → Money Flow tab (internal, no Plaid, no Stripe, on-device only).
Mockup repo: `money-flow-v4-mockups/` (deployed at `https://www.perplexity.ai/computer/a/money-flow-v4-design-concepts-EhMLWWw9RKCb_6gKR_GOtw`).
This brief is the source of truth for production implementation. Anything in the mockups that contradicts this doc is wrong, treat this as canon.

---

## 0. Brand and global rules (non negotiable)

- Dark purple, teal accents, glassmorphic. No light mode.
- Body copy must NOT be pure white. Use the token scale:
  - `--text-bright: rgba(255,255,255,0.94)` only for $ amounts, KPIs, page/card titles
  - `--text-primary: rgba(255,255,255,0.78)` default body
  - `--text-secondary: rgba(255,255,255,0.55)` supporting
  - `--text-tertiary: rgba(255,255,255,0.36)` meta, captions
  - `--text-faint: rgba(255,255,255,0.20)` separators, dimmest
- $ amounts use a different font from the rest of the numbers. Apply class `.money` which switches font family to Space Grotesk.
- No em dashes anywhere. Use periods or commas.
- No yellow. No outer glow. No drop shadows that read as glow. Outlines must be thin gradient outlines that fade color to transparent at 45 degrees, never solid neon.
- No emojis. Only inline SVG (Lucide style, 1.75 stroke, currentColor) or brand logos.
- Universal `(i)` info icon for every term that needs explanation. Component is `.info-wrap` wrapping the term, with `.info-trigger` button and `.info-tip` popover.
- Bar graphs must be flat top, no rounded corners. Gradient should fade to transparent toward the bottom of the bar. No full width hero graphs that span the entire content column.
- Quick log button reads "+ Quick log" everywhere. Never "+ Log spend" or "+ Add a transaction".

---

## 1. Navigation. Horizontal sticky top bar

The vertical left rail sidebar is removed. Replace with a sticky horizontal nav at the top of every Money Flow page.

### 1.1 Markup contract

```html
<nav class="site-nav">
  <div class="brand"><span class="brand-dot"></span>Money Flow</div>
  <div class="tabs">
    <span class="tab-group-label">Core</span>
    <a class="tab active" href="/money-flow">Dashboard</a>
    <a class="tab" href="/money-flow/transactions">Transactions</a>
    <a class="tab" href="/money-flow/goals">Goals</a>
    <a class="tab" href="/money-flow/master-plan">Master Plan</a>
    <a class="tab" href="/money-flow/budget">Budget</a>
    <a class="tab" href="/money-flow/expenses">Expenses</a>
    <a class="tab" href="/money-flow/calendar">Calendar</a>
    <span class="tab-divider"></span>
    <span class="tab-group-label">Optional</span>
    <a class="tab optional" href="/money-flow/retirement">401k Advisor</a>
    <a class="tab optional" href="/money-flow/invest">Invest</a>
    <a class="tab optional" href="/money-flow/property">Property</a>
  </div>
</nav>
```

### 1.2 Styling contract

```css
.site-nav {
  position: sticky; top: 0; left: 0; right: 0; z-index: 50;
  background: rgba(5,7,15,0.92);
  backdrop-filter: blur(20px);
  border-bottom: 1px solid var(--card-border);
  padding: 12px 32px;
  display: flex; flex-direction: row; align-items: center; gap: 24px;
  overflow-x: auto;
}
.site-nav .brand {
  font-weight: 600; font-size: 13px; color: var(--text-bright);
  display: flex; align-items: center; gap: 8px;
  white-space: nowrap; flex-shrink: 0;
}
.site-nav .brand-dot {
  width: 10px; height: 10px; border-radius: 3px;
  background: linear-gradient(135deg, #5eead4, #c4b5d8); flex-shrink: 0;
}
.tabs {
  display: flex; flex-direction: row; align-items: center; gap: 2px;
  flex: 1; min-width: 0;
}
.tab {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 7px 12px; font-size: 13px; font-weight: 500;
  color: var(--text-secondary); position: relative;
  white-space: nowrap; border-radius: 8px; text-decoration: none;
  cursor: pointer;
}
.tab:hover { color: var(--text-bright); background: var(--glass); }

/* Active state. Core tabs use magenta. Optional tabs use teal. */
.tab.active { color: #c4b5d8; background: rgba(167,139,250,0.10); }
.tab.active::after {
  content: ''; position: absolute; left: 8px; right: 8px; bottom: -13px;
  height: 2px; background: #c4b5d8; border-radius: 2px 2px 0 0;
}
.tab.optional.active { color: #5eead4; background: rgba(45,212,191,0.10); }
.tab.optional.active::after { background: #5eead4; }

.tab-divider {
  display: inline-block; width: 1px; height: 18px;
  background: var(--card-border); margin: 0 6px; flex-shrink: 0;
}
.tab-group-label {
  display: inline-block; font-size: 9px; letter-spacing: 0.14em;
  text-transform: uppercase; color: var(--text-faint);
  padding: 0 6px 0 4px; white-space: nowrap;
}
```

### 1.3 Behavior

- Sticky on scroll. Backdrop blur stays.
- Only one `.tab` may have `.active` per page. Server side rendered based on current route. Do not toggle via client JS.
- Active color depends on group, not on tab. Core group active = magenta, optional group active = teal. This is intentional and signals that optional features are non core.
- Horizontal overflow scrolls if the viewport is narrow. Do not collapse to hamburger. Money Flow is a desktop first experience.

---

## 2. Primary CTA. Repaint to magenta

All `.btn-primary` elements move from teal to plum. Teal remains for income, credits, positive deltas, and successful actions, but it is no longer the default CTA color.

```css
.btn-primary {
  background: #3a2a4d;                       /* var(--plum-bg) */
  border: 1px solid rgba(167,139,250,0.28);  /* var(--plum-border) */
  color: #c4b5d8;                            /* var(--plum-fg) */
}
.btn-primary:hover {
  background: #4a366a;
  border-color: rgba(167,139,250,0.55);
}
```

### Scope

Repaint these. Do not touch ghost, danger, small ghost, or segmented controls.

- Dashboard. + Quick log, Open debt plan →, Open budget →, Create goal →, Ask FlowAI
- Transactions. Yes paycheck, Yes side income, Yes rent, Yes subscription, Add (log a transaction submit)
- Retirement (401k). Start wizard →, Add manually, Use this plan, Continue →
- Any future primary action across the Money Flow surface.

Filter pills (`.pill teal`, `.pill violet`) and segmented controls (`.seg`, `.seg-btn.active`) keep their existing teal active state. They are selection state, not action.

---

## 3. Transactions page. Traditional table with search, type filter, group toggle

This replaces the previous "Imported statements" stacked layout. The page now has two parts in the main column:

1. The combined recurring container (existing card, keep as is, just verify SVG icons are not malformed).
2. A traditional transactions section with toolbar + grouped list. Replaces lines previously occupied by per import stacks.

The right rail loses the "May spend by category" mini bar card. The rail order is now Pattern detected callout → Quick actions → Privacy reminder.

### 3.1 Section header

```html
<div class="section-head-row mt-8">
  <div>
    <div class="section-eyebrow">All transactions</div>
    <div class="section-title">Search, sort, and review</div>
  </div>
  <button class="btn">+ Import statement or receipt</button>
</div>
<div class="section-sub">
  Filter by credits or debits. Group chronologically or by where the data came from (scheduled, bank, receipt). Everything stays on your device.
</div>
```

### 3.2 Toolbar

A single card with two stacked rows. Search on top, filters on bottom.

```html
<div class="txn-toolbar" data-group-mode="date">

  <!-- Search row -->
  <div class="txn-search-wrap">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="11" cy="11" r="8"/><path d="M21 21l-4-4"/>
    </svg>
    <input class="txn-search" placeholder="Search merchant, amount, category, or note">
    <span class="txn-kbd">⌘ K</span>
  </div>

  <!-- Filter / sort row -->
  <div class="txn-filter-row">

    <div class="txn-filter-group">
      <span class="txn-filter-label">Show</span>
      <div class="seg" role="tablist" aria-label="Transaction type">
        <button class="seg-btn active" data-type="all">All</button>
        <button class="seg-btn" data-type="credits"><span class="dot pos"></span>Credits</button>
        <button class="seg-btn" data-type="debits"><span class="dot neg"></span>Debits</button>
      </div>
    </div>

    <div class="txn-filter-group">
      <span class="txn-filter-label">Group by</span>
      <div class="seg" role="tablist" aria-label="Group by">
        <button class="seg-btn active" data-group="date">By date</button>
        <button class="seg-btn plum" data-group="type">By type</button>
      </div>
    </div>

    <div class="txn-filter-group">
      <span class="txn-filter-label">Range</span>
      <span class="pill teal">May 2026</span>
    </div>

    <div class="txn-filter-group">
      <span class="txn-filter-label">Category</span>
      <span class="pill violet">All</span>
    </div>

    <span class="txn-result-meta">Showing 8 of 347 · sorted newest first</span>
  </div>
</div>
```

### 3.3 Toolbar CSS

```css
.txn-toolbar {
  display: flex; flex-direction: column; gap: 10px;
  padding: 14px; background: var(--glass);
  border: 1px solid var(--card-border);
  border-radius: var(--r-md); margin-bottom: 14px;
}
.txn-search-wrap {
  display: flex; align-items: center; gap: 10px;
  background: rgba(0,0,0,0.18);
  border: 1px solid var(--card-border);
  border-radius: var(--r-sm); padding: 10px 12px;
}
.txn-search-wrap svg { color: var(--text-tertiary); flex-shrink: 0; }
.txn-search {
  flex: 1; background: transparent; border: none; outline: none;
  color: var(--text-primary); font-family: inherit; font-size: 13.5px;
}
.txn-search::placeholder { color: var(--text-tertiary); }
.txn-kbd {
  font-size: 10.5px; color: var(--text-tertiary);
  padding: 2px 6px; border: 1px solid var(--card-border);
  border-radius: 4px; background: rgba(255,255,255,0.03);
  font-family: ui-monospace, monospace;
}

.txn-filter-row { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.txn-filter-group { display: flex; align-items: center; gap: 8px; }
.txn-filter-label {
  font-size: 10.5px; color: var(--text-tertiary);
  text-transform: uppercase; letter-spacing: 0.12em; font-weight: 600;
}

.seg {
  display: inline-flex; padding: 3px;
  background: rgba(0,0,0,0.22);
  border: 1px solid var(--card-border);
  border-radius: var(--r-sm);
}
.seg-btn {
  padding: 6px 12px; font-size: 12.5px; color: var(--text-secondary);
  border-radius: 6px; cursor: pointer; background: transparent; border: none;
  font-family: inherit; display: inline-flex; align-items: center; gap: 6px;
  transition: color 0.15s, background 0.15s;
}
.seg-btn:hover { color: var(--text-primary); }
.seg-btn.active {
  background: rgba(45,212,191,0.12); color: #5eead4;
  box-shadow: inset 0 0 0 1px rgba(45,212,191,0.30);
}
.seg-btn.active.plum {
  background: rgba(167,139,250,0.12); color: #c4b5d8;
  box-shadow: inset 0 0 0 1px rgba(167,139,250,0.30);
}
.seg-btn .dot { width: 6px; height: 6px; border-radius: 50%; }
.seg-btn .dot.pos { background: #5eead4; }
.seg-btn .dot.neg { background: var(--rose); }

.txn-result-meta {
  margin-left: auto; font-size: 11.5px; color: var(--text-tertiary);
}
```

### 3.4 List container

```html
<div class="txn-list" data-group-mode="date">

  <!-- Column header. Sortable on Merchant, Category, Date, Amount -->
  <div class="txn-list-head">
    <span></span>
    <span class="sortable" data-sort="merchant">Merchant</span>
    <span class="sortable" data-sort="category">Category</span>
    <span class="sortable sort-active" data-sort="date">Date ▾</span>
    <span class="sortable" data-sort="amount" style="text-align: right">Amount</span>
  </div>

  <!-- Group header. One per date or per type. -->
  <div class="txn-group-header">
    <span class="left">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2"/>
        <path d="M16 2v4M8 2v4M3 10h18"/>
      </svg>
      May 28, 2026 · Thursday
    </span>
    <span class="right">−$32.18 today</span>
  </div>

  <!-- Row. Repeats. -->
  <div class="txn-row-trad">
    <div class="av"><!-- inline SVG merchant icon --></div>
    <div>
      <div class="merchant">Starbucks #4421</div>
      <div class="meta">Coffee <span class="sep">·</span> auto tagged <span class="sep">·</span> chase_sapphire_may.pdf</div>
    </div>
    <span class="source-pill bank">Bank transaction</span>
    <span class="date">May 28</span>
    <span class="amount neg money">−$6.85</span>
  </div>

</div>
```

### 3.5 List CSS

```css
.txn-list {
  background: var(--card); border: 1px solid var(--card-border);
  border-radius: var(--r-md); overflow: hidden;
}
.txn-list-head {
  display: grid;
  grid-template-columns: 36px 1fr 140px 110px 110px;
  gap: 12px; padding: 10px 16px; align-items: center;
  background: rgba(255,255,255,0.02);
  border-bottom: 1px solid var(--card-border);
  font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.12em;
  color: var(--text-tertiary); font-weight: 600;
}
.txn-list-head .sortable { cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.txn-list-head .sortable:hover { color: var(--text-primary); }
.txn-list-head .sort-active { color: #5eead4; }

.txn-row-trad {
  display: grid;
  grid-template-columns: 36px 1fr 140px 110px 110px;
  gap: 12px; padding: 12px 16px; align-items: center;
  border-bottom: 1px solid rgba(255,255,255,0.04);
  transition: background 0.12s;
}
.txn-row-trad:last-child { border-bottom: none; }
.txn-row-trad:hover { background: rgba(255,255,255,0.02); }

.txn-row-trad .av {
  width: 36px; height: 36px; border-radius: 8px;
  background: var(--glass); border: 1px solid var(--card-border);
  display: flex; align-items: center; justify-content: center;
  color: var(--text-bright);
}
.txn-row-trad .merchant { font-size: 13.5px; color: var(--text-primary); font-weight: 500; margin-bottom: 2px; }
.txn-row-trad .meta {
  font-size: 11.5px; color: var(--text-tertiary);
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
}
.txn-row-trad .meta .sep { color: rgba(255,255,255,0.18); }
.txn-row-trad .date { font-size: 12px; color: var(--text-secondary); }

.txn-row-trad .source-pill {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 10.5px; padding: 3px 8px; border-radius: 4px;
  background: rgba(255,255,255,0.04);
  border: 1px solid var(--card-border);
  color: var(--text-tertiary); text-transform: capitalize;
}
.txn-row-trad .source-pill.scheduled {
  background: rgba(167,139,250,0.08);
  border-color: rgba(167,139,250,0.25);
  color: #c4b5d8;
}
.txn-row-trad .source-pill.bank {
  background: rgba(45,212,191,0.06);
  border-color: rgba(45,212,191,0.22);
  color: #5eead4;
}
.txn-row-trad .source-pill.receipt {
  background: rgba(255,255,255,0.04);
  color: var(--text-secondary);
}

.txn-row-trad .amount { font-size: 13.5px; font-weight: 500; text-align: right; }
.txn-row-trad .amount.pos { color: #5eead4; }
.txn-row-trad .amount.neg { color: var(--rose); }

.txn-group-header {
  padding: 10px 16px;
  background: rgba(255,255,255,0.025);
  border-bottom: 1px solid var(--card-border);
  border-top: 1px solid var(--card-border);
  display: flex; align-items: center; justify-content: space-between;
  font-size: 11px; color: var(--text-secondary); letter-spacing: 0.04em;
}
.txn-group-header:first-child { border-top: none; }
.txn-group-header .left { display: inline-flex; align-items: center; gap: 8px; font-weight: 500; }
.txn-group-header .left svg { color: var(--text-tertiary); }
.txn-group-header .right { color: var(--text-tertiary); font-size: 11px; }
```

### 3.6 State model

```ts
interface TxnFilterState {
  query: string;                                          // search input, debounced 200ms
  type: 'all' | 'credits' | 'debits';
  groupBy: 'date' | 'type';
  range: { from: ISODate; to: ISODate };                  // default current month
  category: string | 'all';
  sort: { key: 'merchant' | 'category' | 'date' | 'amount'; dir: 'asc' | 'desc' };
}

interface Transaction {
  id: string;
  merchant: string;
  category: string;
  date: ISODate;                                          // posted or scheduled date
  amount: number;                                         // signed. positive = credit, negative = debit
  source: 'scheduled' | 'bank' | 'receipt';
  sourceFile?: string;                                    // chase_sapphire_may.pdf etc.
  iconKey: string;                                        // maps to a Lucide icon component
  confirmedRecurring?: boolean;
  autoTagged?: boolean;
  needsReview?: boolean;
}
```

### 3.7 Filtering and grouping pipeline

1. Start with all transactions in the user's local store.
2. Apply `range` (inclusive).
3. Apply `type`. `credits` keeps `amount > 0`. `debits` keeps `amount < 0`.
4. Apply `category` if not `all`.
5. Apply `query`. Fuzzy match merchant, category, sourceFile, note, and amount string ($6.85, 6.85, 685 cents all match).
6. Sort by `sort.key` then `sort.dir`. Date is default `desc`.
7. Group output based on `groupBy`:
   - `date`. Bucket by ISO date. Order buckets newest first. If any bucket is in the future, label it Scheduled and append a `.pill violet` next to the date.
   - `type`. Three fixed buckets in this order. Scheduled, Bank transactions, Receipts and bills. Each bucket also internally sorted by date desc.
8. Compute per group totals shown in `.txn-group-header .right`. For mixed days show `−$X · +$Y net +$Z`. For Scheduled buckets show `N items · −$X expected`.

### 3.8 Behavior

- Search input is debounced 200ms. ⌘K / Ctrl+K focuses it.
- Segmented controls. Click swaps the `.active` class on its siblings within the same `.seg`. Update `TxnFilterState` then rerender the list.
- Sortable columns. Click a header to set sort. Same column toggles asc/desc. Visual indicator is the ▾ / ▴ arrow plus `.sort-active` color.
- Empty state. If pipeline returns zero rows, render a single `.txn-row-trad` with a centered message "No transactions match these filters. Try widening the date range or clearing the search."
- Future scheduled rows get `opacity: 0.85` to feel slightly less concrete than posted rows.

---

## 4. SVG icon fix (critical, do not skip)

A prior pass on emojis-to-SVG produced malformed markup like this:

```html
<svg ...><path d="<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5..."/>"/></svg>
```

The outer `<path d="...">` wraps the inner shapes as a string, so browsers render nothing. The pattern shows up across `confirm-avatar`, `combo-icon`, `file-icon`, `btn-icon`, `txn-avatar`. Replace every instance with a clean inline SVG of the form:

```html
<svg width="18" height="18" viewBox="0 0 24 24" fill="none"
     stroke="currentColor" stroke-width="1.75"
     stroke-linecap="round" stroke-linejoin="round">
  <rect x="2" y="7" width="20" height="14" rx="2"/>
  <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>
</svg>
```

### Icon set used on Money Flow

Standardize on Lucide. Stroke 1.75. `currentColor`. Size 18px in lists, 24px in page headers, 14px inside group headers and badges. Recommended Lucide names per use case:

| Use                              | Lucide name                   |
|----------------------------------|-------------------------------|
| Paycheck / direct deposit        | `briefcase`                   |
| Side income / freelance          | `dollar-sign`                 |
| Rent / property                  | `home`                        |
| Subscription / streaming         | `layout-grid`                 |
| Groceries                        | `shopping-cart`               |
| Gas                              | `fuel`                        |
| Coffee                           | `coffee`                      |
| Dining                           | `utensils-crossed`            |
| Parking                          | `square-parking`              |
| Receipt photo                    | `receipt`                     |
| Bank statement file              | `file-text`                   |
| Building / employer              | `building-2`                  |
| Calendar / date group header     | `calendar`                    |
| Clock / scheduled group header   | `clock`                       |
| Bank group header                | `landmark`                    |
| Import (action)                  | `download` (or `upload`)      |
| Snap receipt                     | `camera`                      |
| Quick log (pencil)               | `pencil`                      |
| Categories (tag)                 | `tag`                         |
| Export CSV                       | `download`                    |
| Search                           | `search`                      |
| Settings gear                    | `settings`                    |

Implementation note. Render icons through a component (e.g. `<Icon name="briefcase" size={18} />`) backed by `lucide-react` or equivalent, not by pasting raw SVG strings. That kills the whole class of malformed SVG bugs at the source.

---

## 5. Files to touch and high level diff

Treat this as the actual implementation checklist.

### `/styles/foundation.css` (or its equivalent module)

- Remove the fixed left rail block under "Left rail vertical sidebar nav".
- Replace with the horizontal `.site-nav` rules in section 1.2.
- `.page` loses `margin-left: 220px` (and the media query override). Just centered max-width.
- `.tabs`, `.tab`, `.tab.active`, `.tab.optional.active`, `.tab-divider`, `.tab-group-label` swap to the row-direction rules in section 1.2.
- `.btn-primary` recolors to plum per section 2.
- Add the `.txn-toolbar`, `.txn-search-wrap`, `.txn-search`, `.txn-kbd`, `.txn-filter-row`, `.txn-filter-group`, `.txn-filter-label`, `.seg`, `.seg-btn`, `.txn-list`, `.txn-list-head`, `.txn-row-trad`, `.txn-group-header` rules from sections 3.3 and 3.5.

### `<MoneyFlowLayout>` component (or the Money Flow page shell)

- Replace `<Sidebar />` with `<TopNav />` rendering the markup in section 1.1.
- Pass `activeRoute` from the router, set `.active` on the matching tab.
- Keep the existing `.page-header` and `.page-utility` blocks unchanged.

### `<TransactionsPage>` component

- Keep the top stats strip (4 cells. Money in / Money out / Net kept / Needs review).
- Keep the combined recurring container intact. Just audit its SVGs against the malformed pattern from section 4.
- Replace the per import stacks with one `<TxnToolbar />` + `<TxnList />` pair driven by `TxnFilterState`.
- Right rail. Remove "May spend by category" entirely. Final order is Pattern detected callout → Quick actions → Privacy reminder.

### `<RetirementPage>` (401k)

- Fix the three malformed building SVGs in the employer combo dropdown.
- No layout changes.

### `<DashboardPage>` (Money Flow main)

- The "+ Quick log" button stays in the right rail recent activity block. Make sure it is `.btn .btn-primary` so it picks up the new magenta paint.
- "Master Plan top 3" cards stay at the bottom of the main column, just before the disclaimer. Do not move them.

---

## 6. QA checklist before you push

Run through this list page by page. Eyeball each item.

- [ ] Top nav sticks to the top while scrolling. Backdrop blur visible over content.
- [ ] Brand sits on the left. Tabs flow horizontally. Vertical divider between Core and Optional. No wrap on a 1440 viewport.
- [ ] Exactly one tab has `.active`. Core active = magenta underline. Optional active = teal underline.
- [ ] Every `+ Quick log`, Add, Yes (recurring), Continue, Start wizard, Use this plan, Open ... → button is magenta. None are teal.
- [ ] Ghost buttons stay borderless. Danger buttons stay rose. Segmented controls keep their existing teal / plum active states.
- [ ] No `<path d="<rect ...">"/>` patterns anywhere in HTML. Grep for `path d="<` and assert zero hits.
- [ ] Transactions page. Search input visible. Pressing ⌘K focuses it.
- [ ] Type segmented control toggles between All, Credits, Debits. Result count updates.
- [ ] Group by toggles between By date and By type. List rerenders with correct group headers and order.
- [ ] By date view shows a Scheduled pill next to future date headers.
- [ ] By type view shows three groups in this order. Scheduled (plum tinted header), Bank transactions (teal tinted header), Receipts and bills (neutral header).
- [ ] Source pill on each row matches the group it belongs to in By type mode.
- [ ] $ amounts use `.money` class. Body copy is not pure white. Tertiary text reads dim but not invisible.
- [ ] Right rail. Three cards in order. Pattern detected → Quick actions → Privacy reminder. No category mini bars.
- [ ] No emojis in DOM. Spot check by searching the rendered HTML for common emoji codepoints.
- [ ] No em dashes in copy.

---

## 7. Onboarding flow + data capture

First run experience for Money Flow. Gates the dashboard behind 4 required questions, then offers 5 more steps the user can fill in over time. The mockup is `money-flow-v4-mockups/onboarding.html`, mirror it for production.

### 7.1 Principles

- Frictionless. Sliders, autocomplete combos, dropdowns, preset chips. **Avoid free text whenever a slider, dropdown, or autocomplete will do.**
- Required only at the start. The user must be on a working dashboard after step 4 with a working hero chart and at least one budget bar.
- Skippable everything else. Steps 5 through 8 each render a Skip for now button next to the primary CTA. Step 9 is finish, no input.
- Front load value, defer detail. The dashboard unlocks the moment step 4 saves, with the rest of the steps surfaced as dismissible cards on the dashboard for whoever wants to keep going.
- On device. Every field persists to local storage. Nothing posts to a server. The finish screen says this in plain English.

### 7.2 Route map

```
/money-flow/onboarding              redirect to first incomplete step
/money-flow/onboarding/welcome      step 1, name
/money-flow/onboarding/snapshot     step 2, three sliders
/money-flow/onboarding/goal         step 3, goal chips
/money-flow/onboarding/income       step 4, employer combo + cadence + paycheck slider
/money-flow/onboarding/bills        step 5, multi add list (optional)
/money-flow/onboarding/debts        step 6, type dropdown + sliders (optional)
/money-flow/onboarding/retirement   step 7, account dropdown + sliders (optional)
/money-flow/onboarding/notifications step 8, toggles + dropdown (optional)
/money-flow/onboarding/finish       step 9, confirm screen
```

On first launch the app routes to `/money-flow/onboarding`. After step 4 saves, route to `/money-flow` (dashboard) with a banner card prompting the user to continue. The optional steps remain reachable from Settings.

### 7.3 Persistent state

```ts
interface OnboardingState {
  step: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  unlockedDashboard: boolean;                  // true after step 4 saves
  completedAt?: ISODateTime;                   // set when step 9 confirms
}

interface MoneyFlowProfile {
  // Step 1
  firstName: string;

  // Step 2 (sliders, all monthly values in dollars)
  monthlyTakeHome: number;       // 0 to 20000+, snap points at 0, 5k, 12k
  monthlyFixedBills: number;     // 0 to 8000+, snap points at 0, 2k, 5k
  monthlyVariableSpend: number;  // 0 to 5000+, snap points at 0, 1k, 3k

  // Step 3
  primaryGoal:
    | 'pay_off_debt'
    | 'emergency_fund'
    | 'save_house'
    | 'retire'
    | 'paycheck_to_paycheck'
    | { kind: 'custom'; label: string };

  // Step 4 (income)
  incomeSource: {
    employer: string;                            // autocomplete result OR custom string
    employerKey?: string;                        // from the built in employer list
    cadence: 'biweekly' | 'semimonthly' | 'monthly' | 'weekly' | 'irregular';
    takeHomePerPaycheck: number;                 // dollars, 500 to 10000+
  };

  // Step 5 (skippable)
  recurringBills?: Array<{
    id: string;
    merchant: string;                            // autocomplete
    amount: number;                              // signed negative for debits
    cadence: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
    dueDayOfMonth?: number;                      // 1 to 31, omit if cadence != monthly
  }>;

  // Step 6 (skippable, allow N entries)
  debts?: Array<{
    id: string;
    type: 'credit_card' | 'auto' | 'student' | 'mortgage' | 'personal' | 'medical' | 'other';
    lender: string;                              // autocomplete
    balance: number;                             // 0 to 100k+
    aprPercent: number;                          // 0 to 30+
  }>;

  // Step 7 (skippable)
  retirement?: {
    accountType: '401k' | 'roth_ira' | 'traditional_ira' | '403b' | 'sep_solo' | 'none';
    contributionRatePercent: number;             // 0 to 20
    employerMatchPercent: number;                // 0 to 10
  };

  // Step 8 (skippable)
  notifications?: {
    spendAlerts: boolean;
    billReminders: boolean;
    weeklyRecap: boolean;
    goalMilestones: boolean;
    quietHours: '10p_7a' | '9p_8a' | '11p_6a' | 'never_quiet' | 'always_quiet';
  };
}
```

Defaults on first render of each step: pull the slider/dropdown defaults from the mockup. e.g. take home defaults to $5,800/mo, contribution rate defaults to 6%, quiet hours to `10p_7a`.

### 7.4 Step by step contract

For every step, the page shell is identical. Numbered badge on the left with a lock for required or a skip arrow for optional, a card on the right with eyebrow, title, sub, input, then `.onb-actions` footer.

#### Step 1. Welcome (required)

- Single text input for first name. Prefill from the OS user profile if available, otherwise empty.
- Validation. Must be non empty and trimmed.
- Action. Save then go to step 2.

#### Step 2. Snapshot (required)

- Three vertical sliders. Take home, fixed bills, variable spend. All in dollars per month.
- Each slider must show a live updating `$N,NNN /mo` value in the header (use `.slider-value.money`).
- Below the three sliders, render the live recap card (`.snap-summary`). Updates on every slider change.
  - Money in = takeHome.
  - Fixed bills shown as `−$N,NNN`.
  - Variable spend shown as `−$N,NNN`.
  - Net = `takeHome − fixedBills − variableSpend`. Color the net plum, not teal, so it feels like the user's number rather than an income number.
- Validation. Net can be negative, do not block, but show a soft note under the total: "Looks tight. We'll surface ways to find slack on the dashboard."
- Action. Save then go to step 3.

#### Step 3. Goal (required)

- Six preset chips in a 2 column grid (`.goal-grid > .goal-chip`). Five preset goals plus a sixth "Something else" chip.
- Picking "Something else" reveals a text input below the grid for a custom label.
- Multi select is NOT allowed at this stage. Single selection only. The user adds additional goals later from the Goals page.
- Validation. Must have a selected goal. If custom, custom label must be non empty.
- Action. Save then go to step 4.

#### Step 4. Income source (required, unlocks dashboard)

- Combo with `combo-input` and `combo-dropdown` for employer. Match against a built in employer dictionary. Always include a "+ Add ... as a custom employer" option at the end of the dropdown.
- Pay cadence dropdown (5 options listed in section 7.3).
- Slider for take home per paycheck. Snap points at $500, $3k, $7k.
- On Save: write `unlockedDashboard = true`, route to `/money-flow` with a banner: "Dashboard unlocked. Add bills, debts, and retirement when you're ready. → Continue setup".

#### Step 5. Bills (skippable)

- A list area with `.add-stack` showing already added bills, each row in `.add-bill` (icon, name, cadence meta, amount, due day, X to remove).
- Below the list, a `.add-bill-input` row with merchant combo, amount, cadence dropdown, and `+ Add` button.
- Adding a bill appends to the list and clears the input row.
- Empty state. If the user lands on this step with no bills added, show only the input row plus a hint: "Don't remember any off the top of your head? Skip and we'll spot them from your imports."
- Actions. `Skip for now` (ghost button on the left of the primary CTA) AND `Save and continue` (primary, magenta).

#### Step 6. Debts (skippable)

- Type dropdown (7 options).
- Lender autocomplete combo.
- Balance slider, 0 to 100k+, snap points 0, 10k, 50k.
- APR slider, 0 to 30%+, snap points 0, 10, 25.
- Allow multiple debts. After saving one, the form clears and shows the saved debt in a stacked summary card above (same `.add-bill` row pattern).
- Actions. `No debts to add` ghost button advances to step 7 without saving anything. `+ Add debt and continue` saves the current entry and advances.

#### Step 7. Retirement (skippable)

- Account type dropdown.
- Two sliders. Contribution rate (0 to 20%) and employer match (0 to 10%).
- If the user picks `None yet`, hide both sliders and instead show a single info card: "Hop over to the 401k Advisor when you want help setting one up."
- Actions. `Skip for now` ghost, `Save and continue` magenta.

#### Step 8. Notifications (skippable)

- Four toggle rows for spend alerts, bill reminders, weekly recap, goal milestones. Defaults are spend alerts ON, bill reminders ON, weekly recap OFF, goal milestones ON.
- One dropdown for quiet hours.
- Actions. `Use defaults` ghost button saves the defaults verbatim and advances. `Save and continue` saves the current toggle state.

#### Step 9. Finish (no input)

- Centered hero with a teal check circle, a heading using the captured first name ("You're set, Jeno."), and a privacy paragraph.
- Below that, a `What happens next` info card listing three steps (dashboard opens, import refines numbers, advisor surfaces patterns).
- Single primary CTA `Open my dashboard →` routes to `/money-flow` and writes `OnboardingState.completedAt = now()`.

### 7.5 Progress rail

Sticky horizontal rail (`.onb-progress-rail`) at the top of every step page. Shows `2 of 4 required` while the user is in steps 1 to 4. Switches to `5 of 9 total` once `unlockedDashboard` is true. The fill bar uses the same teal to plum gradient as the brand dot. Calculation: `width = (currentStep / totalSteps) * 100%`, except the fill stays at 100% on the finish page.

### 7.6 Numbered badge component

A `<StepBadge>` component takes `number`, `state ('required' | 'optional' | 'done')`. Renders the circle with the number and the small status pill in the bottom right corner.

```html
<div class="num">
  4
  <span class="lock">  <!-- shown when state=required -->
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2"/>
      <path d="M8 11V7a4 4 0 0 1 8 0v4"/>
    </svg>
  </span>
  <span class="skip">→</span>   <!-- shown when state=optional -->
</div>
```

CSS is in the mockup file under `.onb-step .num`. Required state border is plum (`rgba(167,139,250,0.40)`). Optional state border is the default card border.

### 7.7 Autocomplete data sources

Shipped flat JSON files, loaded once on app start, kept in memory:

- `/data/employers-us.json`. Array of `{ key, name, industry }`. Used in steps 4 and 7.
- `/data/merchants-common.json`. Array of `{ key, name, category, iconKey }`. Used in step 5 and across the transactions page.
- `/data/lenders-us.json`. Array of `{ key, name, type, defaultApr }`. Used in step 6.

Fuzzy match on input. Score by prefix match first, then substring, then Levenshtein. Always include the `+ Add "..." as a custom X` row last. Custom adds write to a local `userCustom*.json` mirror file so the next time it autocompletes.

### 7.8 Validation rules and gating

- Steps 1 through 4. `Continue` button is disabled when validation fails. Show inline hint under the failing field.
- Steps 5 through 8. Validation only triggers if the user clicks `Save and continue`. `Skip for now` always passes.
- Step 4 save is the trigger that flips `unlockedDashboard = true`. The router middleware then allows `/money-flow` and `/money-flow/*` routes through. Before that flip, any direct nav attempt to `/money-flow/transactions` redirects to `/money-flow/onboarding`.
- The Settings page exposes a `Reset onboarding` action for testing. It clears `OnboardingState` and `MoneyFlowProfile` locally, then routes back to step 1.

### 7.9 Copy guidelines

- No em dashes anywhere.
- Address the user as "you". Use the captured first name in the finish hero only.
- Be plain. "Money you can count on" not "recurring income streams". "How loud should we be?" not "notification preferences".
- Every input has a `(i)` info icon when the term is jargon (APR, take home, vesting). Use the universal `.info-wrap` component.

### 7.10 QA additions specific to onboarding

Append to the section 6 checklist.

- [ ] Required steps (1 to 4) show a lock pip on the numbered badge.
- [ ] Optional steps (5 to 8) show a skip arrow pip on the numbered badge.
- [ ] Step 9 number badge has no pip.
- [ ] Sliders show a live `$N,NNN` value in the header that uses `.money` font.
- [ ] Snapshot recap card on step 2 recomputes on every slider drag.
- [ ] Employer combo on step 4 shows custom add option as the last row, prefixed with `+`.
- [ ] Goal chips on step 3 are single select. Clicking another chip moves the selected state.
- [ ] Pressing Save on step 4 flips `unlockedDashboard` and routes to `/money-flow` with a banner card prompting to continue.
- [ ] Routing to `/money-flow` before step 4 saves redirects back to the onboarding flow.
- [ ] Step 5 add row clears after each add. The new bill appears in the stack above.
- [ ] Skip buttons on steps 5, 6, 7, 8 do not save anything but do advance the step.
- [ ] Finish screen interpolates the captured first name into the heading.
- [ ] `Reset onboarding` from Settings clears state and routes back to step 1.

---

## 8. Out of scope for this ticket

- Plaid, Stripe, any bank linking. Money Flow stays on device.
- Recategorization UI (drag a transaction into a different category). Future ticket.
- Bulk select and bulk actions on transactions. Future ticket.
- Mobile responsive of the top nav and onboarding. Money Flow is desktop first for now. Tablet at least 1024 wide must look fine, that is the floor.
- Multi user / share with brother flows. Lives in a separate handoff brief.
- Sayvings. That is the standalone SaaS, do not pull anything from this into Sayvings code.
