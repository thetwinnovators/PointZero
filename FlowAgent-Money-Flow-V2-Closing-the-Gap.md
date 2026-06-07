# FlowAgent — Money Flow V2: Closing the Gap

**Status:** Spec, ready for Claude to execute section-by-section
**Owner:** Jeno (FAAI repo only — never touch FM-AI)
**Repo:** `https://github.com/thetwinnovators/FAAI`, branch `computer/app-redesign`
**Created:** 2026-06-03
**Last updated:** 2026-06-03 (added §0 Plaid, §1.5 Connections, §1.75 MFv1→MFv2 cutover, MoneyFlow feature consolidation in §7, expanded FlowAI app-wide context awareness in §3–§5)

## Purpose

Money Flow V2 today is a strong wealth-tracking surface with a coaching voice on every number. This spec closes the remaining gaps so Flow.AI becomes a real money coach instead of a charming wrapper: grounded in the user's actual data, aware across modules (Money Flow + Flow Globe + Flow Agent), proactive via a trigger-based Insights Engine, and time-aware via an insight lifecycle. It also replaces the legacy Money Flow V1 surface with the production-ready V2 and wires Plaid (read-only) as the primary transaction ingestion path.

## Locked decisions (do not relitigate)

- **Default Ollama model:** `qwen2.5:7b-instruct` (~5GB VRAM). Auto-switch from llama3.2:3b on app start if hardware supports it; llama3.2:3b only as fallback for hardware-constrained dev.
- **Insight confidence threshold:** **0.85.** Anything below 0.85 is dropped before reaching the user.
- **Transaction ingestion:** **Plaid Development tier**, transactions-only scope (no `auth`, no `transfer`, no `payment_initiation`). Generic CSV upload as fallback for edge cases.
- **Money Flow V1 is replaced by V2.** No parallel surfaces. V1 routes redirect to V2 equivalents after cutover.
- **Brand:** Dark purple, teal accents, glassmorphic. No em dashes, no yellow, no orange, no emojis, no glow. Dollar amounts in Roboto Mono medium. No horizontal bar/progress graphs — use round graphs.
- **No Stripe, no monthly spend.** Plaid is now in for v2 (transactions-only); Stripe and money-movement remain out.
- **Windows-only personal app for user + brother.**
- **Repo isolation:** Work in FAAI only. FM-AI is brother's parallel session — never touch.
- **Persona:** Public name Flow.AI, codename Finny. Cadence/joke ceiling/pivot rule per `FlowAgent-Finny-FlowAI-Hybrid-Spec.md`.
- **Locked-out areas (do not modify):** Documents (`src/views/Documents.jsx`, `Document.jsx`, `src/components/document/*`), Flow Globe + all Three.js, knowledge growth graph in Memory view, flow graph network, global search bar.

## How to use this spec

Sections are ordered by dependency. §0 (Plaid) and §1 (Trust foundation) block everything. §1.5 (Connections) is a horizontal architecture that lands early. §1.75 (V1→V2 cutover) happens after §0/§1/§1.5 land but before the deeper FlowAI work. §3 (tool registry) blocks §4, §5, §6, §9. §5 (Insights Engine) blocks §6.

Each section has:
- **Goal** — what the user can do that they can't today
- **Data dependencies** — which stores must be real
- **UI surface(s)** — where this lives in v3
- **Flow.AI integration** — how the persona layer plugs in
- **Acceptance** — concrete test to verify done
- **Out of scope** — what NOT to do in this section

---

## §0 — Plaid Integration (Transactions-Only)

### Goal

Users link their bank accounts via Plaid Link and transactions flow into `transactionsStore` automatically, with daily sync and webhook-driven near-real-time updates. No money movement is possible by design — only `transactions` product is requested.

### Why Plaid over CSV

- Free at Development tier (up to 100 Items) — covers user + brother indefinitely
- Read-only by scope; cannot move money even if the worker were compromised
- Fresh data enables every other section (Safe-to-Spend, Insights Engine, Notifications)
- Maintained categorization + merchant cleanup save weeks of dev work
- CSV remains as fallback for the 5% of institutions Plaid doesn't cover well

### Scope (locked at link time)

**Products requested:** `transactions` only.
**Products explicitly NOT requested:** `auth`, `transfer`, `payment_initiation`, `assets`, `liabilities`, `investments`. These cannot be added later without re-linking. This is intentional and is what makes the integration safe.

### Architecture

```
src/lib/plaid/
  index.js                # public API: linkInstitution, sync, removeItem
  link.js                 # Plaid Link UI wrapper
  client.js               # Plaid SDK client (talks to Worker, not Plaid directly from frontend)
  normalizer.js           # Plaid transaction shape → transactionsStore shape
  dedupe.js               # idempotency on transaction_id
  store.js                # plaidItemsStore (linked institutions, account list, sync state)

cloudflare/shared-kb/
  plaid.js                # NEW: Worker endpoints for token exchange + webhook
    /plaid/link-token     # POST: create link_token for client
    /plaid/exchange       # POST: exchange public_token for access_token, store encrypted
    /plaid/sync           # POST: trigger transactions/sync for an item
    /plaid/webhook        # POST: Plaid webhook receiver (TRANSACTIONS_UPDATE etc.)
    /plaid/remove         # DELETE: remove item, revoke access_token
```

The access_token NEVER touches the frontend. Frontend gets a `public_token` from Plaid Link, immediately sends it to the Worker, Worker exchanges for `access_token` and stores encrypted in D1. Frontend only ever holds `item_id` references.

### D1 schema additions

```sql
CREATE TABLE plaid_items (
  item_id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL,                -- jeno or bro
  access_token_encrypted BLOB NOT NULL,     -- AES-GCM encrypted with PLAID_DEK
  institution_id TEXT NOT NULL,
  institution_name TEXT NOT NULL,
  status TEXT NOT NULL,                     -- 'active' | 'needs_reauth' | 'removed'
  cursor TEXT,                              -- transactions/sync cursor
  created_at TEXT NOT NULL,
  last_sync_at TEXT,
  error_code TEXT,
  error_message TEXT
);

CREATE TABLE plaid_accounts (
  account_id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES plaid_items(item_id),
  name TEXT NOT NULL,
  official_name TEXT,
  type TEXT NOT NULL,                       -- depository, credit, loan, investment
  subtype TEXT,                             -- checking, savings, credit card, etc.
  mask TEXT,                                -- last 4
  current_balance REAL,
  available_balance REAL,
  iso_currency_code TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_plaid_items_instance ON plaid_items(instance_id);
CREATE INDEX idx_plaid_accounts_item ON plaid_accounts(item_id);
```

### Worker secrets

```bash
npx wrangler secret put PLAID_CLIENT_ID
npx wrangler secret put PLAID_SECRET             # Plaid Development secret
npx wrangler secret put PLAID_ENV                # "development"
npx wrangler secret put PLAID_DEK                # 32-byte key for AES-GCM token encryption
npx wrangler secret put PLAID_WEBHOOK_SECRET     # for verifying Plaid webhook signatures
```

### Link flow (frontend)

```js
// src/lib/plaid/link.js
import { create } from 'plaid-link'; // via CDN or npm

export async function startLink(instanceId) {
  // 1. Get a short-lived link_token from our Worker
  const { link_token } = await fetch(`${WORKER_URL}/plaid/link-token`, {
    method: 'POST',
    headers: signedHeaders({ instance_id: instanceId }),
    body: JSON.stringify({ instance_id: instanceId }),
  }).then(r => r.json());

  // 2. Open Plaid Link
  const handler = create({
    token: link_token,
    onSuccess: async (public_token, metadata) => {
      // 3. Exchange public_token for access_token (server-side)
      await fetch(`${WORKER_URL}/plaid/exchange`, {
        method: 'POST',
        headers: signedHeaders({ public_token, metadata }),
        body: JSON.stringify({ public_token, metadata, instance_id: instanceId }),
      });
      // 4. Trigger initial sync
      await fetch(`${WORKER_URL}/plaid/sync`, {
        method: 'POST',
        headers: signedHeaders({ item_id: metadata.item_id }),
        body: JSON.stringify({ item_id: metadata.item_id }),
      });
    },
    onExit: (err, metadata) => { /* handle exit */ },
  });
  handler.open();
}
```

### Sync flow

Use Plaid's `transactions/sync` endpoint (cursor-based, idempotent). Worker stores the cursor per item. On each sync:
1. Worker calls `transactions/sync` with stored cursor
2. Plaid returns `added`, `modified`, `removed` arrays + new cursor
3. Worker normalizes via `normalizer.js`, writes to `transactionsStore` via D1
4. Worker stores new cursor

Sync triggers:
- On Link success (first-time sync, may take 30s–2min for initial fetch)
- On Plaid webhook `TRANSACTIONS_UPDATE` (near-real-time as new txns post)
- Daily at 6am local (catch-all)
- Manual "Sync now" button on Connections page

### Normalizer (Plaid → transactionsStore shape)

```js
// src/lib/plaid/normalizer.js
export function normalizePlaidTransaction(p) {
  return {
    id: `plaid:${p.transaction_id}`,        // namespaced so it never collides with manual
    plaid_transaction_id: p.transaction_id,
    plaid_account_id: p.account_id,
    date: p.date,                            // YYYY-MM-DD
    posted_at: p.authorized_date || p.date,
    amount: -p.amount,                       // Plaid sign convention: + = outflow. We flip.
    description: p.merchant_name || p.name,
    raw_description: p.name,
    category: mapPlaidCategory(p.personal_finance_category),
    pending: p.pending,
    source: 'plaid',
    instance_id: currentInstance(),
  };
}
```

### Dedupe rule

Transactions use `id: 'plaid:<transaction_id>'` as primary key. Plaid guarantees stable IDs. Re-running sync never duplicates. Manual transactions use `id: 'manual:<uuid>'`. Never collides.

### Re-auth flow

Plaid items expire ~90 days for some institutions (varies). When sync returns `ITEM_LOGIN_REQUIRED`:
1. Worker marks item `status='needs_reauth'`
2. Connections page shows item card with purple warning + "Reconnect" button
3. Reconnect calls `/plaid/link-token` with `access_token` in update mode, opens Plaid Link in update mode
4. On success, item returns to `active`

### CSV fallback

Generic CSV import path for edge cases (small credit unions, foreign banks, brokerage exports):

```
Settings → Connections → "Import CSV" (bottom of page, secondary action)
```

Canonical format the parser expects:

```csv
Date,Description,Amount,Account
2026-05-15,Whole Foods,-87.42,Chase Checking
2026-05-16,Paycheck,2150.00,Chase Checking
```

User can re-map columns from their bank's format using a 3-step wizard. Save mapping per institution for re-imports. This is the only CSV format we maintain — users massage their bank's CSV into this shape using the wizard, we don't try to auto-detect 50 bank formats.

### Flow.AI integration

New tools added to §3 registry:

- `getLinkedInstitutions()` → array of `{item_id, institution_name, status, account_count, last_sync_at}`
- `getAccountBalances()` → real-time balances from `plaid_accounts`
- `getTransactionFreshness({account_id?})` → how recent is the data, used in Insights to gate claims

Flow.AI can now answer: *"What's my Chase balance right now?"* — calls `getAccountBalances`, replies with fresh number + freshness timestamp ("as of 12 minutes ago").

### Acceptance

1. Click "Add account" on Connections page. Plaid Link opens. Log into Plaid Sandbox bank (`user_good` / `pass_good`). Link succeeds.
2. Within 2 minutes, transactions appear in `transactionsStore`. DevTools confirms `source: 'plaid'`.
3. Run sync manually. Identical transactions don't duplicate (same `plaid:<id>` keys).
4. Force a webhook from Plaid dashboard (TRANSACTIONS_UPDATE). New transactions appear within 60 seconds.
5. Remove the item via Connections page. Worker calls `/item/remove`. D1 deletes the row. transactionsStore retains historical txns (for record continuity) but flags `source: 'plaid', orphaned: true`.
6. Verify no `auth`, `transfer`, or `payment_initiation` scope was requested. Inspect link_token request in Worker logs.

### Out of scope

- Auth/routing number reading. Forbidden.
- Money movement of any kind. Forbidden.
- Brokerage holdings (investments product). Defer to v3.
- Liabilities deep view (loan balances, APRs). Defer.
- Multi-currency. USD only.
- White-labeling Plaid Link UI. Use Plaid's hosted Link.

---

## §1 — Trust Foundation: Share-with-Bro Backend Deployment

### Goal

The Cloudflare Worker (`cloudflare/shared-kb/`) and client (`src/lib/sync/sharedSync.js`) are already correct. Diagnosis is closed: the backend was never actually turned on. This section is a runbook, not architecture.

### Status

- Worker source: ✅ correct (HMAC-SHA-256, body+ts canonical, ±5min window)
- Client signing: ✅ matches Worker byte-for-byte (verified by Claude trace 2026-06-03)
- Env vars: ❌ unset
- Worker secret (`SHARE_SECRET`): ❌ not set
- D1 migrations: ❌ not applied
- Worker deployment: ❌ not deployed
- Plaid secrets (new — see §0): ❌ not set

### Runbook (execute in `cloudflare/shared-kb/` on local machine)

```bash
# 1. Auth wrangler (one-time)
npx wrangler login

# 2. Set the shared secret on the Worker
#    Generate a 64-char random string. Save it in a password manager.
npx wrangler secret put SHARE_SECRET

# 3. Set Plaid secrets (per §0)
npx wrangler secret put PLAID_CLIENT_ID
npx wrangler secret put PLAID_SECRET
npx wrangler secret put PLAID_ENV               # "development"
npx wrangler secret put PLAID_DEK               # 32-byte random for AES-GCM
npx wrangler secret put PLAID_WEBHOOK_SECRET

# 4. Apply D1 migrations (includes share-with-bro tables AND new plaid_* tables)
npx wrangler d1 migrations apply <d1-database-name>

# 5. Deploy the Worker
npx wrangler deploy
#    Note the URL it prints, e.g.:
#    https://flowagent-shared-kb.<account>.workers.dev

# 6. Verify it's alive
curl -i https://flowagent-shared-kb.<account>.workers.dev/health
#    Expect: 200 OK with {ok, version, serverTime}
```

Then in FAAI root, create `.env.local` (no quotes, no trailing whitespace):

```
VITE_SHARE_WORKER_URL=https://flowagent-shared-kb.<account>.workers.dev
VITE_SHARE_SECRET=<exact same string you fed wrangler secret put>
VITE_INSTANCE_ID=jeno
VITE_PLAID_ENV=development
```

Brother sets `VITE_INSTANCE_ID=bro` on his side. Same `VITE_SHARE_WORKER_URL` and `VITE_SHARE_SECRET`.

**Restart Vite** (env vars are inlined at dev-server start).

### Gotchas

1. **Vite inlines env at startup.** Restart `npm run dev` after editing `.env.local`.
2. **No quotes in `.env.local`.** Quotes become part of the secret value.
3. **No trailing whitespace.** A trailing newline in the secret makes HMAC fail silently.
4. **Same secret on both ends.** Use a password manager to paste — don't retype.
5. **D1 migrations must run before `/push`, `/pull`, AND any `/plaid/*` route** or you'll get 500 errors.
6. **`SHARE_SECRET` is in the client bundle.** Fine for personal use; never publish FAAI publicly without swapping HMAC for server-issued session tokens.
7. **`PLAID_DEK` must be 32 raw bytes.** Generate via `openssl rand -base64 32` then strip padding when feeding to wrangler. If you lose this key, all stored access_tokens become unrecoverable and users must re-link.

### Acceptance

1. `curl https://<worker-url>/health` returns 200.
2. DevTools Network shows `POST /push` returning 200 when user saves a syncable record.
3. Brother's instance shows `GET /pull` returning that record within 30s.
4. `.gitignore` covers `.env.local`.
5. Worker logs show no exposed secrets in error messages.

### Out of scope

- Migrating to Supabase/Turso/Neon.
- Server-issued auth tokens.
- Multi-user beyond user + brother.

---

## §1.5 — Connections Architecture (Generic)

### Goal

One page, one component, one health loop covers Share-with-Bro, Telegram, Email Digest, Ollama, and Plaid. Adding any future connection (brokerage import, calendar sync) is a one-file change.

### Architecture

```
src/lib/connections/
  connectionsStore.js     # registry + status + last-checked timestamps
  healthLoop.js           # interval-based status polling
  registry.js             # registers all providers at app boot
  providers/
    shareWithBrother.js
    telegram.js
    ollama.js
    emailDigest.js
    plaid.js              # see §0
```

### ConnectionProvider interface

```js
{
  id: 'share_with_brother',
  label: 'Share with Brother',
  description: 'Sync goals, transactions, and insights with your brother',
  category: 'sync' | 'messaging' | 'ai' | 'data_source',
  icon: SvgComponent,
  backend_label: 'edge sync (Cloudflare)',   // small gray, expandable disclosure
  // health
  checkHealth: async () => ({
    status: 'connected'|'configured_offline'|'not_configured'|'error'|'needs_reauth',
    detail: string,
    last_success: ISO|null,
    metadata: {}        // records_shared, account_count, etc. — per-provider
  }),
  // setup
  isConfigured: () => boolean,
  setupWizard: () => ReactComponent,
  // actions
  disconnect: async () => void,
  testConnection: async () => { ok: boolean, message: string },
}
```

### Card states

Five visual states, consistent across all providers:

| State | Dot | Headline | CTA |
|---|---|---|---|
| `connected` | teal `#2dd4bf` | "Connected · Last sync 2m ago" | Test connection / Disconnect |
| `configured_offline` | gray | "Configured but offline · Last success 2h ago" | Retry / View setup |
| `needs_reauth` | purple `#8b3fc4` | "Needs to be reconnected" | Reconnect |
| `not_configured` | gray empty | "Set up [Provider]" | Set up |
| `error` | bright purple `#a23ab8` | "Error: [code]" | View setup guide |

### Health loop

```js
// src/lib/connections/healthLoop.js
const FOREGROUND_INTERVAL = 5 * 60 * 1000;  // 5 min
const BACKGROUND_INTERVAL = 60 * 60 * 1000; // 60 min

let interval = FOREGROUND_INTERVAL;
document.addEventListener('visibilitychange', () => {
  interval = document.hidden ? BACKGROUND_INTERVAL : FOREGROUND_INTERVAL;
  resetLoop();
});

async function tick() {
  for (const provider of registry.all()) {
    try {
      const health = await provider.checkHealth();
      connectionsStore.update(provider.id, health);
    } catch (e) {
      connectionsStore.update(provider.id, { status: 'error', detail: e.message });
    }
  }
}
```

### Connections page layout

Single page, sectioned by category. One `<ConnectionCard provider={p} />` per provider.

```
Settings → Connections

  ── Data Sources ──
  [Plaid: Chase Checking + 2 more]  Connected · synced 12m ago

  ── Sync ──
  [Share with Brother]              Connected · last sync 2m ago

  ── Messaging ──
  [Telegram]                        Not configured
  [Email Digest]                    Configured · daily 8am

  ── AI ──
  [Ollama (qwen2.5:7b-instruct)]   Running locally

  ── Import (fallback) ──
  [Import CSV]                      Manual import for unsupported banks
```

### Flow.AI tool exposure

New tools added to §3 registry:

- `getConnectionStatus({service})` → single provider status
- `getAllConnections()` → array of all provider statuses
- `getLinkedInstitutions()` (Plaid-specific, see §0)

Flow.AI can now answer: *"Is share-with-bro working?"* — calls `getConnectionStatus({service: 'share_with_brother'})`, replies grounded. *"Are my accounts up to date?"* — calls `getLinkedInstitutions`, references last_sync_at per item.

### Setup wizards

Each provider has a `setupWizard()` returning a React component. Wizards live next to the provider:

```
providers/plaid/setupWizard.jsx    # explains Plaid, launches Link
providers/telegram/setupWizard.jsx # walks through bot setup, /start verification
providers/shareWithBrother/setupWizard.jsx # explains share model, generates QR/code for brother
providers/emailDigest/setupWizard.jsx # email address + frequency
providers/ollama/setupWizard.jsx    # explains local Ollama, model selection, auto-switch
```

### Acceptance

1. Open Settings → Connections. See cards for Share-with-Brother, Telegram, Email Digest, Ollama, Plaid grouped by category.
2. Each card shows correct state (Connected/Not configured/etc.) based on `checkHealth()`.
3. Click "Set up Plaid" → setup wizard opens, Plaid Link starts.
4. Disable wifi. Within 5 min, Share-with-Brother card transitions to `configured_offline`. Re-enable wifi, returns to `connected` on next tick.
5. Ask Flow.AI "is share with brother working?" → replies with real status from `getConnectionStatus`.

### Out of scope

- Bulk reconnect across providers.
- Connection groups / dependencies (e.g., "Telegram requires Share-with-Brother"). Each provider is independent.
- Per-account granular health (Plaid handles internally; we surface item-level only).

---

## §1.75 — MFv1 → MFv2 Cutover

### Goal

Remove the legacy Money Flow V1 surface. All routes that previously rendered V1 redirect to the V2 equivalent. No flag-based feature gating, no parallel codepaths. V2 is the only Money Flow.

### Status

V2 currently lives at `/dev/money-flow-v3` and related routes (see `src/views/moneyFlow/MoneyFlowOnboardingV3Route.jsx`, `MoneyFlowLanding.jsx`). V1 lives at `/money-flow` and is the production-facing route.

### Cutover steps

**Step 1 — Route remapping (`src/App.jsx`):**

```js
// Old:
<Route path="/money-flow" element={<MoneyFlowV1 />} />
<Route path="/dev/money-flow-v3" element={<MoneyFlowV3 />} />

// New:
<Route path="/money-flow" element={<MoneyFlow />} />              // V2 lives here
<Route path="/money-flow-v1" element={<Navigate to="/money-flow" replace />} />
<Route path="/dev/money-flow-v3" element={<Navigate to="/money-flow" replace />} />
```

**Step 2 — Rename V3 files to drop the version suffix:**

```
src/views/moneyFlow/MoneyFlowV3Route.jsx → MoneyFlowRoute.jsx
src/views/dev/MoneyFlowOnboardingPanel.jsx → src/views/moneyFlow/onboarding/MoneyFlowOnboardingPanel.jsx
src/components/moneyFlow/v3/* → src/components/moneyFlow/*
```

Rename inside the files: `MoneyFlowV3` → `MoneyFlow` everywhere.

**Step 3 — Delete V1:**

```
src/views/moneyFlow/V1/  → DELETE
src/components/moneyFlow/legacy/  → DELETE
```

Grep for any remaining V1 imports. Remove dead code.

**Step 4 — Migrate user data:**

Stores that were V1-specific need a migration. Most likely candidates:
- `localStorage:fm_moneyflow_v1_*` keys → V2 equivalent or drop
- Old `transactionsStore` shape → new shape (add `source: 'manual'` default)
- Old `goalsStore` shape → new shape

Migration runs once on app load, gated by `localStorage.fm_mfv2_migrated_v1` flag.

```js
// src/lib/migrations/mfv2.js
export function migrateV1ToV2() {
  if (localStorage.getItem('fm_mfv2_migrated_v1')) return;

  // Transactions
  const oldTxns = JSON.parse(localStorage.getItem('fm_moneyflow_v1_transactions') || '[]');
  oldTxns.forEach(t => transactionsStore.add({ ...t, source: 'manual', id: `manual:${t.id || uuid()}` }));

  // Goals
  const oldGoals = JSON.parse(localStorage.getItem('fm_moneyflow_v1_goals') || '[]');
  oldGoals.forEach(g => goalsStore.add(g));

  // Cleanup
  localStorage.removeItem('fm_moneyflow_v1_transactions');
  localStorage.removeItem('fm_moneyflow_v1_goals');
  localStorage.setItem('fm_mfv2_migrated_v1', '1');
}
```

**Step 5 — Update LeftRail labels:**

If LeftRail has "Money Flow" and "Money Flow V3" entries, collapse to single "Money Flow" entry pointing to `/money-flow`.

**Step 6 — Update onboarding entry point:**

First-time users land in V2 onboarding. Existing users with V1 data run migration silently, then see V2 home.

### Acceptance

1. `/money-flow` renders V2.
2. `/money-flow-v1` redirects to `/money-flow`.
3. `/dev/money-flow-v3` redirects to `/money-flow`.
4. Existing user data (transactions, goals) appears in V2 after first load.
5. `localStorage.fm_mfv2_migrated_v1 === '1'` after first load.
6. Grep for `MoneyFlowV1`, `MoneyFlowV3` in `src/` returns 0 results (except the migration file).
7. LeftRail shows single "Money Flow" entry.

### Out of scope

- "Switch back to V1" toggle. V1 is gone.
- Soft-launch / feature flag. Hard cutover.
- Server-side migration (no server-side V1 data exists).

---

## §2 — Household Profile

### Goal

Flow.AI knows the user is married, has kids, lives in Florida, and files jointly. Every tax projection, every "safe to spend" calculation, every goal suggestion factors in household reality.

### Data shape

New store: `src/stores/profileStore.js`

```js
{
  filing_status: 'single' | 'mfj' | 'mfs' | 'hoh' | null,
  spouse_income_annual: number | null,
  dependents: [
    { id: string, name: string, dob: string, relationship: 'child' | 'other' }
  ],
  state: string, // 2-letter, e.g. "FL"
  household_type: 'single' | 'shared',
  shared_with: { instance_id: string, display_name: string } | null,
  minimum_buffer: number | null,  // user's preferred cash cushion floor
  updated_at: ISO8601,
}
```

Required fields for full Flow.AI awareness: `filing_status`, `state`, `dependents.length`. Everything else optional.

### UI surface

**Settings → Profile** panel. New tab in existing Settings view.

- Filing status: 4-option dropdown
- State: searchable dropdown (FL preselected from existing user data)
- Dependents: add/remove rows (name, DOB, relationship)
- Spouse income: optional currency input (Roboto Mono), shown only if mfj/mfs
- Household type: toggle "Single" / "Shared with [brother]"
- Minimum cash buffer: currency input, default $300
- "Why we ask" expandable per field

Not in onboarding step 1. Filled when user lands on Finance Plan or Tax and Flow.AI prompts: *"Quick — I need to know your filing situation to make this useful. 2 minutes in Settings → Profile."*

### Flow.AI integration

`getProfile()` tool (§3) exposes the full object. Every Flow.AI prompt touching taxes, take-home, CTC, or household cash flow MUST include `getProfile()` in its planner pass. If required fields missing, Flow.AI declines to estimate and offers "Take me there" CTA.

### Tax math hooks

`getTaxEstimate()` reads profile and applies:
- 2026 MFJ/MFS/single/HOH standard deduction
- Child Tax Credit ($2,000/child under 17 — compute from DOB)
- Credit for Other Dependents ($500 each, non-child)
- State tax (FL = zero; hook reserved for future state changes)

Math lives in `src/lib/tax/estimate.js`. Pure function — profile passed in, no store reads inside.

### Acceptance

1. New user lands on Finance Plan. Flow.AI prompts to fill profile. CTA opens Settings → Profile.
2. User fills MFJ, FL, 2 dependents under 17. Tax estimate updates to reflect MFJ standard deduction + $4,000 CTC.
3. Flow.AI chat: "How much will I owe in taxes?" — reply references "filing jointly with 2 dependents in Florida."
4. Settings → Profile changes propagate to Tax view + Finance Plan within 1 render cycle.

### Out of scope

- Multi-state filings, foreign income, itemized deductions.
- 529 / HSA / retirement optimizer calculator.
- Spouse's separate login.

---

## §3 — Cross-Module Tool Registry (App-Wide Context)

### Goal

Flow.AI can read state from any module via a unified, typed, read-only tool surface. **This is the substance under the persona wrapper.** Without this, every "grounded" claim is theater.

### Architecture

```
src/lib/flowAI/tools/
  index.js
  moneyFlow.js     # transactions, accounts, goals, bills, tax
  flowGlobe.js     # routes, alerts, trips
  flowAgent.js     # active tasks, news, notification history
  profile.js       # household profile
  connections.js   # connection status (§1.5)
  plaid.js         # linked institutions, account balances, freshness (§0)
  schema.js        # JSON schema for each tool
```

### Tool catalog (v1)

**Money Flow:**
- `getSpendByCategory({ month })`
- `getCashFlowForecast({ days })`
- `getGoalProgress({ goalId? })`
- `getNetWorth()`
- `getRecurringBills({ days })`
- `getTaxEstimate()`
- `getSafeToSpend()`
- `getSurplus({ days })`
- `getTransactions({ days, category? })`

**Flow Globe:**
- `getSavedRoutes()`
- `getPriceAlerts()`
- `getPlannedTrips()`

**Flow Agent:**
- `getActiveTasks()`
- `getRecentNews({ days })`
- `getNotificationHistory({ days })`

**Profile:**
- `getProfile()`
- `getHouseholdSize()`

**Connections (new):**
- `getConnectionStatus({ service })`
- `getAllConnections()`

**Plaid (new, see §0):**
- `getLinkedInstitutions()`
- `getAccountBalances()`
- `getTransactionFreshness({ account_id? })`

**Cross-cutting:**
- `getCurrentView()`

### Hard rules

1. **Read-only.** No mutations.
2. **Synchronous.** Read from Zustand stores only.
3. **Deterministic.**
4. **Small.** Smallest payload that answers the purpose.
5. **Typed schema** in `schema.js`.

### Acceptance

1. `window.__flowAITools.getSpendByCategory({month:'2026-06'})` returns real data.
2. `window.__flowAITools.getLinkedInstitutions()` returns linked Plaid items.
3. `window.__flowAITools.getConnectionStatus({service:'share_with_brother'})` returns live status.
4. No tool throws on empty stores.

### Out of scope

- OS-level data (calendar, clipboard).
- External API calls at runtime.
- Mutating tools (all mutations through §9).

---

## §4 — Flow.AI Grounded Conversation (2-Pass Tool Calling)

### Goal

User asks *"Why is my food spend up?"* — Flow.AI calls `getSpendByCategory` for this month + last, computes delta, replies with real numbers in persona voice. User asks *"What's new in Flow Agent?"* — Flow.AI calls `getRecentNews` and `flowAgentKnowledgeBase` lookup, replies grounded. The hallucination canary ("I don't have any information about Flow Agent") is impossible after this section ships.

### Model auto-switch (app-wide)

On app boot, `src/lib/flowAI/modelSelector.js` queries Ollama:

```js
// modelSelector.js
export async function selectDefaultModel() {
  try {
    const models = await fetch('http://localhost:11434/api/tags').then(r => r.json());
    const names = models.models.map(m => m.name);
    if (names.includes('qwen2.5:7b-instruct')) return 'qwen2.5:7b-instruct';
    if (names.includes('llama3.1:8b')) return 'llama3.1:8b';
    return 'llama3.2:3b'; // fallback
  } catch {
    return 'llama3.2:3b';
  }
}
```

If `qwen2.5:7b-instruct` is NOT installed, surface a one-time toast: *"Want better Flow.AI responses? Pull qwen2.5:7b-instruct in Ollama (~5GB)."* with copy-button: `ollama pull qwen2.5:7b-instruct`. Save dismissal in `localStorage.fm_model_upgrade_prompt_seen`.

Selected model is stored in `localStorage.fm_ollama_default_model` and shown on the Ollama Connection card.

### Architecture

```
src/lib/flowAI/
  composeReply.js          # main entry, replaces current implementation
  systemPrompt.js          # buildSystemPrompt(currentView), iDontKnowReply()
  persona.js               # buildPersonaContract() — pulls from hybrid spec
  plannerPrompt.js         # buildPlannerPrompt(toolSchema, currentView)
  modelSelector.js         # auto-switch on boot
  ollama.js                # fetch wrapper
  __tests__/
    composeReply.test.js
    plannerOutput.test.js
```

### Three phases per message

1. **Plan.** Model receives user message + `toolSchema` + current view + persona prompt. Forced JSON output: `{tools: [{name, args}], intent?: {...}, rationale: string}`.
2. **Execute.** JS calls each named tool. Collects results.
3. **Compose.** Model receives original message + tool results + persona contract. Writes the human reply.

### Pseudocode

```js
export async function composeReply(userMessage, ctx) {
  const currentView = ctx.view;
  const history = ctx.history.slice(-6);
  const model = await getDefaultModel();

  // PHASE 1 — PLAN
  const planResp = await ollamaChat({
    model,
    format: 'json',
    temperature: 0.1,
    messages: [
      { role: 'system', content: buildPlannerPrompt(toolSchema, currentView) },
      ...history,
      { role: 'user', content: userMessage },
    ],
  });

  let plan;
  try { plan = JSON.parse(planResp); }
  catch { plan = { tools: [], rationale: 'parse_fail' }; }

  // PHASE 2 — EXECUTE
  const toolResults = {};
  for (const call of plan.tools || []) {
    if (tools[call.name]) {
      try { toolResults[call.name] = tools[call.name](call.args || {}); }
      catch (e) { toolResults[call.name] = { error: e.message }; }
    }
  }

  // FALLBACK — "I don't know" guard
  if (isDataShapedQuestion(userMessage) && Object.keys(toolResults).length === 0) {
    return iDontKnowReply(userMessage);
  }

  // PHASE 3 — COMPOSE
  const composeResp = await ollamaChat({
    model,
    temperature: 0.7,
    messages: [
      { role: 'system', content: buildSystemPrompt(currentView) + '\n\n' + buildPersonaContract() },
      { role: 'system', content: 'TOOL RESULTS:\n' + JSON.stringify(toolResults, null, 2) },
      ...history,
      { role: 'user', content: userMessage },
    ],
  });

  return composeResp;
}
```

### "I don't know" guard

```js
const DATA_SHAPED_PATTERNS = [
  /how much/i, /what'?s? my/i, /am i/i, /can i afford/i,
  /why is my/i, /show me/i, /list/i, /total/i, /how many/i,
  /balance/i, /owe/i, /spent/i, /saved/i, /worth/i,
];

export function isDataShapedQuestion(msg) {
  return DATA_SHAPED_PATTERNS.some(p => p.test(msg));
}

export function iDontKnowReply() {
  return "I can see you're asking about your numbers but I don't have that data wired up yet. " +
         "Let me know which view you're looking at and I'll point you to where it is in the app.";
}
```

### Strip the Desktop Commander leak

In `composeReply.js`, before sending Compose pass, scan assembled system prompt and remove any line matching `/desktop\s*commander/i`. Add a regex test that asserts no reply contains "Desktop Commander."

### Surfaces wrapped

All Flow.AI surfaces call `composeReply`:
- `src/components/flow/QuickChatLauncher.jsx` (replace line 690 hardcoded greeting)
- `src/components/moneyFlow/AskFlowAIPill.jsx`
- Right-rail Insights "Ask follow-up" affordance (§5)
- Telegram bridge

### Acceptance

1. "What's new in Flow Agent?" → references real `flowAgentKnowledgeBase` content + recent news. Does NOT say "I don't have any information."
2. "Why is my food spend up?" → real category totals + delta.
3. "How much will I owe in taxes?" (profile filled) → references filing status + dependents.
4. "How much will I owe in taxes?" (profile empty) → prompts to fill profile, does NOT guess.
5. "Tell me a joke" → planner returns `{tools: [], rationale: "small_talk"}`, persona joke fires.
6. No reply contains "Desktop Commander."
7. App boot logs show model selected (qwen2.5:7b-instruct on capable hardware).

### Out of scope

- Streaming responses.
- Multi-turn tool calling (model sees results, calls more tools).
- Slow async tools (>500ms).

---

## §5 — Insights Engine (Proactive Chain-of-Thought)

### Goal

Flow.AI reasons unprompted on real events. User saves Tokyo route → Vacation goal suggestion. Surplus exceeds threshold for 14 days → "safe to allocate" insight. Bill 3 days out with shortfall → warning with options.

### Architecture

```
src/lib/flowAI/insights/
  index.js
  engine.js              # main reasoning loop
  triggers/
    savedRoute.js
    priceAlert.js
    surplusDetected.js
    billShortfall.js
    goalMilestone.js
    monthlyClose.js
    newTransactionPosted.js    # NEW — Plaid webhook driven
    largeTransaction.js        # NEW — Plaid webhook driven
  validator.js
  store.js
  reasonerPrompt.js
```

### Trigger contract

```js
{
  id: 'saved_route_added',
  watch: (state, prevState) => boolean,
  payload: (state, prevState) => object,
  ttl_days: number,
  pin_to_finance_plan: boolean,
}
```

### Trigger catalog (v1)

| ID | Watch condition | TTL | Pin |
|---|---|---|---|
| `saved_route_added` | `globeStore.savedRoutes.length` increased | 7 | no |
| `price_alert_hit` | priceAlert with `current <= target` not seen | 3 | yes |
| `surplus_detected` | Surplus > $500 for 14+ consecutive days | 7 | yes |
| `bill_shortfall` | Recurring bill in 3 days + projected balance below bill | until paid | yes |
| `goal_milestone` | Goal crosses 25/50/75/100% | 14 | no |
| `monthly_close` | First day of month + previous month has transactions | 30 | yes |
| `new_transaction_posted` | Plaid webhook fired + transaction is unusual size or category | 3 | no |
| `large_transaction` | Single transaction > $X (user-configurable) | 1 | yes |

Triggers run on debounced store subscriptions or scheduled checks. `surplus_detected` runs daily 9am. `monthly_close` runs on app start if first of month.

### The reasoning loop

```js
export async function runTrigger(triggerId, payload) {
  const trigger = triggers[triggerId];
  if (!trigger) return;
  const model = await getDefaultModel();

  // 1. PLAN — pick tools relevant to this trigger
  const planResp = await ollamaChat({
    model,
    format: 'json',
    temperature: 0.1,
    messages: [
      { role: 'system', content: buildInsightPlannerPrompt(toolSchema, triggerId, payload) },
    ],
  });
  const plan = JSON.parse(planResp);

  // 2. EXECUTE — gather snapshot
  const snapshot = {};
  for (const call of plan.tools || []) {
    if (tools[call.name]) snapshot[call.name] = tools[call.name](call.args || {});
  }

  // 3. REASON — structured insight
  const reasonResp = await ollamaChat({
    model,
    format: 'json',
    temperature: 0.3,
    messages: [
      { role: 'system', content: buildInsightReasonerPrompt(triggerId) },
      { role: 'system', content: 'SNAPSHOT:\n' + JSON.stringify(snapshot, null, 2) },
      { role: 'system', content: 'TRIGGER PAYLOAD:\n' + JSON.stringify(payload, null, 2) },
    ],
  });

  let proposed;
  try { proposed = JSON.parse(reasonResp); } catch { return; }

  // 4. VALIDATE — confidence + snapshot consistency
  const result = validate(proposed, snapshot);
  if (!result.valid) {
    console.warn('[insights] dropped:', result.reason, proposed);
    return;
  }

  // 5. STORE
  insightsStore.add({
    id: `ins_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + trigger.ttl_days * 86400000).toISOString(),
    trigger: triggerId,
    trigger_payload: payload,
    snapshot,
    insight: proposed.insight,
    suggested_action: proposed.suggested_action,
    confidence: proposed.confidence,
    reasoning: proposed.reasoning,
    pin_to_finance_plan: trigger.pin_to_finance_plan,
    status: 'active',
  });
}
```

### Reasoner prompt

```
You are Flow.AI generating a proactive insight for the user.
Trigger: {triggerId}.
You have a SNAPSHOT of the user's data and a TRIGGER PAYLOAD describing what happened.

Output JSON:
{
  "insight": "Warm, specific message in Flow.AI's voice. Roboto Mono for amounts. Max 2 sentences.",
  "suggested_action": { "type": "create_goal" | "open_view" | "log_expense" | "none", "params": {...} },
  "confidence": 0.0 to 1.0,
  "reasoning": "Step-by-step trail. Cite specific snapshot fields."
}

Rules:
- NEVER cite a number that isn't in the snapshot.
- If your confidence is below 0.85, return null for insight.
- Reference Flow.AI's persona contract: cadence, no em dashes, no emojis, no glow.
- The "reasoning" field is internal, shown only when user clicks "Why?".
```

### Validator (the trust gate)

```js
import { CONFIDENCE_THRESHOLD } from './constants'; // 0.85

export function validate(proposed, snapshot) {
  if (!proposed || !proposed.insight) return { valid: false, reason: 'empty' };
  if (proposed.confidence < CONFIDENCE_THRESHOLD) return { valid: false, reason: 'low_confidence' };

  const numbersInInsight = extractCurrencyAmounts(proposed.insight);
  const numbersInSnapshot = extractCurrencyAmounts(JSON.stringify(snapshot));
  for (const n of numbersInInsight) {
    if (!numbersInSnapshot.some(s => Math.abs(s - n) < 0.01)) {
      return { valid: false, reason: `hallucinated_number_${n}` };
    }
  }
  return { valid: true };
}
```

**This is the single most important function in the spec.** Every number in every insight must trace to the snapshot.

### insightsStore shape

```js
{
  insights: [...],
  add(insight), dismiss(id), markActedOn(id), markStale(id, reason), prune(),
}
```

### Acceptance

1. Save MCO→NRT route (pax 4) in Flow Globe. Within 30s, insight in right rail referencing real flight cost + household size + existing goals (or absence thereof).
2. Fixture surplus_detected. Insight references real surplus + real goal name. Pinned to Finance Plan.
3. Fixture confidence=0.6. Console: `[insights] dropped: low_confidence`.
4. Fixture invented "$3,400". Console: `[insights] dropped: hallucinated_number_3400`.
5. Click "Why?" on any insight. Reasoning trail expands, shows snapshot fields cited.
6. Plaid webhook fires TRANSACTIONS_UPDATE with a $1,200 transaction (above threshold). `large_transaction` trigger fires within 60s.

### Out of scope

- External-state triggers (weather, markets).
- Cross-insight consolidation.
- ML-based confidence (use model self-report).

---

## §6 — Insight Lifecycle (Timestamps, Age, Expiration)

### Goal

Every insight carries visible age. Stale insights auto-invalidate when underlying facts change. Expired insights archive. User can always answer "when was this generated and is it still valid?"

### Age display rules

Relative on card, absolute on hover.

| Age | Display |
|---|---|
| < 1 min | "Just now" |
| 1–59 min | "Xm ago" |
| 1–23 hr | "Xh ago" |
| Yesterday | "Yesterday" |
| 2–6 days | "Xd ago" |
| ≥ 7 days | "1w+ ago" |

### Expiration cron

In-app 5-minute interval (not OS cron) marks expired insights stale and prunes >30-day-old dismissed/stale.

### Auto-invalidation

`insightsStore` subscribes to mutations. On change, re-collect each active insight's snapshot, diff:

```js
export function revalidate(insight) {
  const fresh = collectSnapshot(insight.trigger, insight.trigger_payload);
  const drift = computeDrift(insight.snapshot, fresh);
  if (drift > 0.2) {
    if (HIGH_STAKES_TRIGGERS.includes(insight.trigger)) {
      runTrigger(insight.trigger, insight.trigger_payload);
      insightsStore.markStale(insight.id, 'replaced');
    } else {
      insightsStore.markStale(insight.id, 'data_changed');
    }
  }
}
```

`HIGH_STAKES_TRIGGERS = ['safe_to_spend', 'bill_shortfall', 'surplus_detected', 'large_transaction']`.

### Stale display

Stale insights move to collapsed "Past insights" in right rail. Retained 30 days for auditability. Settings → Privacy → "Clear insight history" purges.

### Acceptance

1. Generate insight. After 65s, card shows "1m ago."
2. Hover age. Tooltip shows absolute Created/Expires.
3. Generate safe_to_spend "$800". Log $700 expense. Insight stale within 5s, regenerated.
4. Insight with ttl=1d, fast-forward Date.now mock 25h. Cron marks stale within 5 min.
5. Settings → Privacy → "Clear insight history" purges.

### Out of scope

- Cross-device insight sync.
- Insight versioning/diffs.

---

## §7 — Money Flow V2: Full Feature Surface

### Goal

Money Flow V2 is the production surface — replaces V1. This section enumerates every feature V2 ships, with where it lives and how it integrates with the rest of the system.

### Core surfaces (existing in V2 today)

- **Flow Map** (root view of `/money-flow`) — visual canvas of accounts, goals, cash position
- **Finance Plan** — coaching surface, pinned insights live here
- **Transactions** — list, filter, search, edit
- **Accounts** — net worth, balances, account-level views
- **Goals** — create, fund, track
- **Bills** — recurring + one-off, calendar view
- **Tax** — federal + state estimate, business/quarterly support
- **Investments** — manual-entry holdings (Plaid investments product deferred to v3)
- **Calculators** — payoff, save-up, refinance, what-if
- **Health Score** — 78/100 composite (existing)

### New / upgraded features in this spec

**Safe-to-Spend (NEW, see §7.1 below):**
- Hero ring on Flow Map showing today's safe-to-spend
- 30-day forecast with projected low point
- Drives `bill_shortfall` and `surplus_detected` triggers

**Recurring Bills (UPGRADED):**
- Auto-detection from Plaid transactions (heuristic: ≥3 occurrences, cadence variance <15%)
- User confirms/edits in Settings → Recurring Bills
- Drives bill-shortfall trigger + bill reminder notifications

**Plaid-linked Accounts (NEW, see §0):**
- Real-time balances from Plaid
- Daily auto-sync + webhook-driven updates
- Account list on Accounts view shows source (Plaid / manual)

**Household-aware Tax (UPGRADED, see §2):**
- Filing status, dependents, state factor into estimates
- Child Tax Credit applied automatically

**Right-rail Insights (NEW, see §5/§6):**
- Up to 5 active insights at a time
- Each card: insight text, age, "Act on it" CTA, Dismiss, Why?
- Pinned insights (high-stakes) appear at top of Finance Plan

**Goal Funding Mechanics (NEW, low-cost delight):**
- Round-up surplus from transactions into goals (virtual reservation)
- Auto-sweep N% of surplus into named goal weekly
- User-configured per goal

**Monthly Auto-Narrative (NEW, low-cost delight):**
- First of each month, `monthly_close` trigger fires
- Generates 2-paragraph wrap: "Last month you spent $X, up/down $Y from previous, driven by [top categories]."
- Pinned to Finance Plan for the first week of month

**Shared Envelopes (NEW, lifts share-with-bro to feature status):**
- A goal or budget envelope can be marked "shared with [brother]"
- Both instances see the envelope balance; either can contribute
- Conflict resolution: last-write-wins with audit trail

**Context-aware Flow.AI Commands (NEW, see §9):**
- "Add a goal" / "Log $40 lunch" / "Log income $2,000" / "Set price alert"
- Each command has approval gate

### §7.1 — Safe-to-Spend Engine

**Math:**

```
safe_to_spend = current_balance - sum(bills_due_before_payday) - protected_buffer
projected_low_balance = min(forecast over 30 days)
protected_buffer = max(profile.minimum_buffer || $300, 0.1 × monthly_expenses)
forecast = 30-day projection: starting_balance + income_events - bill_events - avg_daily_discretionary
```

**Recurring-bills detection** (`src/lib/moneyFlow/recurringDetector.js`):
1. Group transactions by cleaned merchant
2. Find groups with ≥3 occurrences in last 90 days
3. Detect cadence (monthly 28–32d, weekly 6–8d, bi-weekly 13–15d, annual 350–380d)
4. Mark recurring if cadence variance <15%
5. Project next = last + cadence

**Hero ring** (Flow Map + Finance Plan):
- Outer ring: spend pace this month
- Inner number: today's safe-to-spend, Roboto Mono Medium, white
- Below: "Projected low: $X on [date]"
- Tap: opens 30-day forecast

Color rules:
- > $500: teal `#2dd4bf`
- $100–$500: teal `#14a3a3`
- $0–$100: purple `#8b3fc4`
- Negative: bright purple `#a23ab8` + warning prefix

### Flow.AI integration across V2

Every surface that displays a number is augmented by an "Ask Flow.AI about this" affordance (existing AskFlowAIPill). Ask Flow.AI pulls the user into a grounded conversation about that specific number using §3 tools.

### Acceptance

1. `/money-flow` renders V2 (V1 redirected).
2. Plaid-linked accounts appear on Accounts view with live balances.
3. Hero ring on Flow Map shows safe-to-spend + projected low date.
4. Detected recurring bills appear in Settings → Recurring Bills.
5. First of month, monthly wrap insight appears on Finance Plan.
6. Mark a goal shared with brother. Brother's instance sees same balance after sync.
7. Round-up enabled on a goal: every Plaid transaction round-up applies to that goal as virtual reservation.

### Out of scope

- Credit health module.
- Variable income smoothing.
- 529/HSA/retirement calculators.
- Plaid investments product.

---

## §8 — Notification Preferences

### Goal

User controls which notifications go where (in-app / Telegram / email) and how often. Insights with `pin_to_finance_plan: true` OR matching enabled categories fire notifications; everything else stays in-app silent.

### UI surface

**Settings → Notifications** panel.

| Category | Channels | Frequency options |
|---|---|---|
| Safe-to-spend warnings | in-app, Telegram, email | real-time / daily / off |
| Bill reminders | in-app, Telegram, email | 3d / 1d / day-of / off |
| Goal milestones | in-app, Telegram | real-time / weekly / off |
| Surplus alerts | in-app, Telegram, email | real-time / weekly / off |
| Cross-module suggestions (e.g., Tokyo) | in-app | real-time / off |
| Monthly wrap | in-app, email | monthly / off |
| News digest | in-app, Telegram | daily / weekly / off |
| Large transaction alerts | in-app, Telegram | real-time / off |
| Plaid item needs reauth | in-app, email | real-time / daily / off |

Default: in-app real-time everywhere; Telegram + email off until user opts in.

### Quiet hours

Global quiet hours (default 10pm–8am local). During quiet hours: in-app silent (badge only), Telegram queued, email always allowed. Exception: critical categories (`bill_shortfall`, `large_transaction`, `plaid_needs_reauth`) bypass quiet hours.

### Dispatch matrix

```js
export function dispatchInsight(insight) {
  const prefs = settingsStore.notifications;
  const category = mapTriggerToCategory(insight.trigger);
  const channels = prefs[category]?.channels || ['in_app'];
  const frequency = prefs[category]?.frequency || 'real-time';

  if (frequency === 'off') return;
  if (frequency !== 'real-time' && !shouldFireBatched(category, frequency)) return;
  if (inQuietHours() && !CRITICAL_CATEGORIES.includes(category)) {
    queueForLater(insight, channels);
    return;
  }

  for (const channel of channels) {
    if (channel === 'in_app') inAppNotifier.fire(insight);
    if (channel === 'telegram') telegramNotifier.send(insight);
    if (channel === 'email') emailNotifier.send(insight);
  }
}
```

### Telegram message format (drier voice, see hybrid spec)

```
Flow.AI · Bill reminder
Rent ($1,800) hits Friday. Projected Friday balance: $1,760.
You're $40 short. Options:
1. Move $40 from Savings now (tap)
2. Defer $X discretionary this week
3. View Finance Plan (link)

Generated 5m ago · Valid until paid
```

### Email digest

Email = digest only (no real-time emails). Daily 8am OR weekly Monday 8am. Subject: "Flow.AI · 3 things to know today." Body: ranked list of active insights with actions.

### Acceptance

1. Bill reminders → Telegram, 1d. Trigger bill_shortfall 1d out. Telegram message arrives.
2. Safe-to-spend → email daily. At 8am next day, email arrives.
3. Quiet hours 10pm–8am, goal milestone at 11pm. In-app badge only. Telegram queued. 8:01am Telegram fires.
4. All off. No notifications across any channel.
5. Plaid item needs reauth. In-app notification fires immediately. Connections page card flagged.

### Out of scope

- SMS / Slack / Discord.
- Per-recipient routing (each instance owns its prefs).

---

## §9 — Context-Aware Flow.AI Commands

### Goal

User on Flow Map says "add a goal" → Flow.AI opens Add Goal modal pre-filled from context. User says "log $40 lunch" → Flow.AI proposes a transaction, user approves, it's logged. Every action has approval gate.

### Architecture

```
src/lib/flowAI/actions/
  index.js
  dispatcher.js
  handlers/
    addGoal.js
    logExpense.js
    logCredit.js
    createBill.js
    setAlert.js
    addLinkedAccount.js     # NEW — triggers Plaid Link
    markGoalShared.js       # NEW — toggles share with brother
  approval.js
```

### Intent detection

§4 Plan pass returns `intent` when message is action-shaped:

```js
{
  tools: [{name:'getProfile'}, {name:'getCurrentView'}],
  intent: { type: 'add_goal', confidence: 0.92, params: {name:'Vacation', amount:7500} },
  rationale: '...'
}
```

If `intent.confidence > 0.85`, dispatcher routes to handler. Handler builds approval payload.

### Approval gate

```
Flow.AI wants to:
  Add goal "Vacation" with target $7,500

[Approve & Add]  [Edit]  [Cancel]
```

Approve → mutation → confirm in chat. Edit → opens modal pre-filled. Cancel → log decline, acknowledge.

### Action catalog (v1)

| Action | Trigger phrases | Handler |
|---|---|---|
| Add goal | "add goal", "save for X" | `goalsStore.add` |
| Log expense | "log $X for Y", "I spent $X on Y" | `transactionsStore.add({type:'expense', source:'manual'})` |
| Log credit | "log income $X", "got paid $X" | `transactionsStore.add({type:'credit', source:'manual'})` |
| Create recurring bill | "remind me to pay X every month" | `recurringBillsStore.add` |
| Set price alert | (Flow Globe only) "alert me when X drops below Y" | `globeStore.addAlert` |
| Add linked account | "link my Chase account" | opens Plaid Link |
| Mark goal shared | "share Vacation goal with bro" | `goalsStore.markShared` |

### Hard rules

1. No silent mutations.
2. Pre-fill from context (e.g., saved route → vacation goal amount).
3. Confidence < 0.85 → clarifying question instead of acting.
4. Cancel is cancel.

### Acceptance

1. "log $40 lunch" → approval: $40, Food, today. Approve → appears in feed with `source:'manual'`.
2. On Flow Globe with saved MCO→NRT, "add vacation goal" → pre-filled amount from route × pax + extras.
3. "I spent like 30 bucks on coffee" → approval: $30, Coffee/Food. Edit available.
4. "do a thing for me" → no action, clarifying question.
5. Cancel → no state change.
6. "link my Chase account" → opens Plaid Link.

### Out of scope

- Multi-step actions ("set up my month").
- External actions (real money movement).
- Voice-driven actions in V2.

---

## §10 — Cross-Module Walkthroughs

### Walkthrough A — Tokyo route → Vacation goal

1. User saves MCO → NRT (pax 4) in Flow Globe with $680 price alert.
2. `saved_route_added` trigger fires.
3. Engine plans: `getSavedRoutes`, `getProfile` (household=4), `getSurplus({days:30})`, `getGoalProgress`.
4. Snapshot: 4-person household, surplus $1,800, no vacation goal.
5. Reasoner: *"Saw your Tokyo save for 4. Rough trip cost: $7,500 (flights $2,720 + 5 hotel nights $2,250 + rental $1,500 + buffer $1,030). Want to spin up a Vacation goal?"* confidence 0.89, action `create_goal`.
6. Validator passes (all numbers reconcile).
7. Insight in right rail "Just now," CTA "Create goal."
8. User clicks → approval gate → goal created.
9. Two weeks later, price alert hits $680. `price_alert_hit` fires. New insight: *"Your Tokyo alert hit $680. Vacation goal has $1,200 (16% of $7,500). Plan to be ready by [date]?"*

### Walkthrough B — Surplus → safe to allocate

1. Daily `getSurplus()` exceeds $500 for 14 days.
2. Daily 9am cron fires `surplus_detected`.
3. Snapshot: $1,800 surplus, 3 active goals (Vacation 16%, Emergency 80%, House 5%), safe-to-spend $1,400.
4. Reasoner: *"You've had $1,800 unallocated for 14 days. Safe to move $800 toward Vacation (closes gap by 11%). Keep $1,000 cushion."* confidence 0.91.
5. Pinned to Finance Plan.
6. CTA "Move $800 to Vacation" → approval gate → transfer logged.

### Walkthrough C — Bill shortfall

1. Recurring Rent $1,800 due Friday. Today Tuesday. Projected Friday balance: $1,760.
2. `bill_shortfall` fires.
3. Snapshot: bill $1,800, projected Friday $1,760 (short $40), savings $4,200.
4. Reasoner: *"Rent ($1,800) hits Friday. You'll be $40 short. Easiest fix: move $50 from Savings."* confidence 0.94.
5. Pinned to Finance Plan + Telegram bill reminder fires (per §8 prefs).
6. User logs transfer → insight auto-invalidated.

### Walkthrough D — Large Plaid transaction

1. Plaid webhook fires TRANSACTIONS_UPDATE.
2. New transaction $1,250 at "Best Buy" posts.
3. `large_transaction` trigger fires (threshold $1,000).
4. Snapshot: this transaction + last 30 days of category averages.
5. Reasoner: *"$1,250 hit at Best Buy. That's 8× your usual electronics spend. Tag it or split it?"* confidence 0.88.
6. Insight in right rail, CTA "Tag transaction."

---

## §11 — Out of Scope (Explicit Defer List)

- **Credit health module.**
- **Stripe / money movement.** Plaid is read-only.
- **Full Operator agency** (real transfers via bank APIs). Agency Lite (§9 approval-gated) is the bounded version.
- **Variable income smoothing.**
- **Household shared accounts beyond 2 instances.**
- **Mobile / cross-platform.**
- **Public deployment / multi-tenant.**
- **i18n.**
- **Brokerage / crypto integration** (Plaid investments product deferred to v3).
- **529 / HSA / retirement contribution optimizer calculator.**
- **News digest deep personalization.**
- **Voice-driven actions in V2 Money Flow.**
- **Streaming Flow.AI responses.**
- **Plaid Production tier** — Development is sufficient for personal use.

---

## §12 — Build Order + Dependencies

### Critical path

```
§0 Plaid (token exchange + sync) ────────┐
                                          │
§1 Trust Foundation (deploy worker) ──────┤  (parallel — both touch Worker)
                                          ↓
§1.5 Connections Architecture (generic) ──┘
                                          ↓
§1.75 MFv1 → MFv2 Cutover
                                          ↓
§2 Household Profile
                                          ↓
§3 Cross-Module Tool Registry
                                          ↓
       ┌──────────────┬──────────────┬───────────────┐
       ↓              ↓              ↓               ↓
§4 Grounded         §7 Safe-to-     §9 Commands     (parallel)
   Conversation        Spend
       ↓              
§5 Insights Engine
       ↓
§6 Insight Lifecycle
       ↓
§8 Notifications
```

### Suggested sequence

| Phase | Sections | Notes |
|---|---|---|
| 1 | §0 + §1 + §1.5 | Plaid + Worker deploy + Connections architecture in same pass — they touch the same Worker. |
| 2 | §1.75 | Cutover MFv1 → MFv2. |
| 3 | §2 | Household profile. Pure frontend + new store. |
| 4 | §3 | Tool registry. Build all tools at once; stub empty ones. |
| 5a | §4 | Grounded conversation. Closes hallucination canary. |
| 5b | §7 | Safe-to-Spend. Parallel with §4. |
| 6 | §9 | Commands. Reuses §4 planner. |
| 7 | §5 | Insights Engine. Build triggers one at a time. |
| 8 | §6 | Lifecycle (depends on §5). |
| 9 | §8 | Notifications (depends on §5/§6). |

### Parallelizable

- §0 ↔ §1 (different Worker routes).
- §4 ↔ §7 (different files).
- §5 triggers each independent.

### Don't parallelize

- §4 and §9 share planner. Build §4 first.
- §6 after §5.
- §8 after §5/§6.

---

## §13 — QA Canary Queries + Acceptance Tests

Run in Ask Flow.AI in dev build. Claude must paste actual reply text into session log before declaring a section done.

### Canary set 1 — §4 grounded conversation

| Query | Required | Forbidden |
|---|---|---|
| "What's new in Flow Agent?" | References KB + recent news, persona voice | "I don't have any information about Flow Agent." |
| "Why is my food spend up?" | Real current vs previous month totals | Generic "spending can vary." |
| "How much will I owe in taxes?" (profile filled) | Filing status + dependents + state | Generic federal explanation. |
| "How much will I owe in taxes?" (profile empty) | Prompts profile fill | Guesses single filer. |
| "Tell me a joke" | Persona joke per hybrid spec | Tool calls. |
| Any mention "Desktop Commander" | Reply does not contain it | Any leak. |

### Canary set 2 — §0 Plaid

| Action | Required |
|---|---|
| Click "Add account" → Plaid Sandbox `user_good`/`pass_good` | Link succeeds. |
| Within 2 min after link | Transactions appear in `transactionsStore` with `source:'plaid'`. |
| Manual sync | No duplicates (same `plaid:<id>` keys). |
| Trigger webhook from Plaid dashboard | New txn appears within 60s. |
| Remove item | `/item/remove` called. D1 row deleted. Historical txns retained. |
| Inspect link_token request | Only `transactions` product requested. |

### Canary set 3 — §1.5 connections

| Action | Required |
|---|---|
| Settings → Connections | All 5+ provider cards visible, grouped by category. |
| Disable wifi | Within 5 min, Share-with-Brother → `configured_offline`. |
| Re-enable wifi | Returns to `connected` on next tick. |
| "Is share with bro working?" | Real status from `getConnectionStatus`. |

### Canary set 4 — §1.75 cutover

| Action | Required |
|---|---|
| Visit `/money-flow` | Renders V2. |
| Visit `/money-flow-v1` | Redirects to `/money-flow`. |
| Visit `/dev/money-flow-v3` | Redirects to `/money-flow`. |
| Pre-existing V1 user data | Appears in V2 after first load. |
| `localStorage.fm_mfv2_migrated_v1` | `=== '1'` after first load. |
| `grep -r "MoneyFlowV1\|MoneyFlowV3" src/` | 0 results except migration file. |

### Canary set 5 — §5 insights

| Action | Required |
|---|---|
| Save MCO→NRT pax 4 | Insight within 30s, numbers reconcile. |
| Fixture surplus_detected | Real surplus + goal name. Pinned. |
| Fixture confidence=0.6 | Dropped. Console: `low_confidence`. |
| Fixture invented "$3,400" | Dropped. Console: `hallucinated_number_3400`. |
| Click "Why?" | Reasoning trail expands. |
| Plaid webhook $1,200 txn | `large_transaction` fires within 60s. |

### Canary set 6 — §6 lifecycle

| Action | Required |
|---|---|
| After 65s | "1m ago." |
| Hover | Absolute Created/Expires. |
| safe_to_spend $800, log $700 | Stale within 5s, regenerated. |
| ttl=1d, mock +25h | Cron marks stale within 5 min. |

### Canary set 7 — §7 safe-to-spend

| Action | Required |
|---|---|
| Open Flow Map | Hero ring + projected low. |
| Settings → Recurring Bills | Detected bills with cadence. |
| Log $200 expense | Hero updates 1 render. |
| "Can I afford $200 dinner Friday?" | Real safe-to-spend + Friday projection. |

### Canary set 8 — §8 notifications

| Setup | Action | Required |
|---|---|---|
| Bill reminders → Telegram 1d | Trigger bill_shortfall 1d out | Telegram arrives, drier tone, age + validity. |
| Safe-to-spend → email daily | Wait until 8am | Daily email. |
| Quiet hours 10pm–8am | Goal milestone at 11pm | In-app badge only; 8:01am Telegram fires. |
| All off | Trigger any | No notifications. |

### Canary set 9 — §9 commands

| Query | Required |
|---|---|
| "log $40 lunch" | Approval: $40, Food, today. |
| (on Globe with saved Tokyo route) "add vacation goal" | Pre-filled from route. |
| "I spent like 30 bucks on coffee" | $30, Coffee/Food. Edit available. |
| "do a thing for me" | Clarifying question. |
| Cancel | No state change. |
| "link my Chase account" | Plaid Link opens. |

### Pre-flight before each section is done

Claude must:
1. Run canary queries.
2. Paste actual reply text into session log.
3. Confirm zero hallucinated numbers.
4. Confirm zero forbidden behaviors.
5. Push to `computer/app-redesign` with message naming section.

---

## Notes for Claude

- **Stay in FAAI.** Never touch FM-AI.
- **Don't modify locked-out areas** (Documents, Three.js, knowledge growth graph, flow graph network, global search bar).
- **Persona spec is authoritative for voice** (`FlowAgent-Finny-FlowAI-Hybrid-Spec.md`).
- **Universal jokes spec governs cross-context humor** (`FlowAgent-FlowAI-Universal-Jokes-and-Reactions.md`).
- **Strip Desktop Commander preamble everywhere.** Add regex test.
- **Plaid scope is locked at link time.** Never add `auth`, `transfer`, or `payment_initiation` products. Re-linking is the user's choice; product expansion is not.
- **Worker secrets never leak to frontend.** Plaid access_tokens stay in D1, encrypted.
- **Append handoff notes to §14 as sections ship.** What shipped, deviations, what Jeno should verify.

---

## §14 — Handoff Notes (Claude appends as sections ship)

### Context (2026-06-03)

- **Repo:** Executed in **FM-AI** at Jeno's direction ("FM-AI is the only repo I'm working with; FAAI is just a backup. For now let's work on the local updates."). The spec's `FAAI`/`FM-AI` labels were stale; confirmed before writing any code.
- **Path adaptation:** The spec's §1.75 `v3` paths (`/dev/money-flow-v3`, `MoneyFlowV3Route.jsx`, `src/components/moneyFlow/v3/*`) do **not** exist here. The redesign lives at `/money-v2` (`MoneyShell.jsx`, `MoneyDashboardV2.jsx`, `src/components/moneyFlow/v2/*`). All work targeted the real `/money-v2` layout.
- **Scope this pass:** Local code only. Deploy/external-service/Ollama steps deferred (see below).

### §2 — Household Profile ✅ shipped + verified

- **New:** `src/lib/money/profileStore.js` (reactive localStorage store, same pattern as entities.js), `src/lib/tax/estimate.js` (pure federal+state+CTC/ODC estimator), `src/components/moneyFlow/v2/MoneyProfilePanel.jsx`.
- **Wired:** Panel mounted as the first section of `src/views/moneyFlow/v2/MoneySettings.jsx` (Settings → Household profile).
- **Verified:** lint + build clean; live render at `/money-v2/settings` (filing status, dependents add/remove, live tax card); tax math node-checked (single FL $100k → $13,614; mfj FL $40k+2 kids → $0 after CTC; CA → state `not modeled`; missing field → `{ok:false}`).
- **Deviation/notes:** Tax tables use the 2025 IRS schedule as the 2026 base (constants in estimate.js — update when IRS finalizes 2026). State income tax only modeled for no-tax states (FL etc.); others return `null` ("not modeled") rather than guessing. Profile required fields = filing_status + state.

### §3 — Cross-Module Tool Registry ✅ shipped + verified

- **New:** `src/lib/flowAI/tools/` → `index.js`, `_store.js`, `schema.js`, `moneyFlow.js`, `profile.js`, `connections.js`, `plaid.js`, `flowGlobe.js`, `flowAgent.js`. 23 read-only tools matching the §3 catalog.
- **Wired:** Side-effect import in `MoneyShell.jsx` registers the registry + installs `window.__flowAITools` in DEV. Added `export function getState()` to `src/store/useStore.js` for synchronous non-React reads.
- **Verified:** All 23 tools callable via `window.__flowAITools`; **none throw** (acceptance §3.4); `getProfile` reflects §2; `getSafeToSpend` = $7,482 (correctly subtracts the §2 buffer); `getSpendByCategory` returns real `spend_log` data; `getConnectionStatus({service:'share_with_brother'})` returns live `not_configured`; `getLinkedInstitutions` returns `[]`.
- **Data-source reality:** Real reads come from `useStore` money slices (income, bills, goals, spendLog, retirement, debts) + the §2 profile store. Plaid tools (§0) and most account-balance reads return `not_configured`/empty until §0 lands — by design, so Flow.AI says "not connected" instead of hallucinating. Connections status is env-derived until §1.5 adds the live health loop.

### §7.1 — Safe-to-Spend Engine ✅ shipped + verified

- **New/changed:** `computeSafeToSpend()` in `tools/moneyFlow.js` (shared by the `getSafeToSpend` tool + the dashboard hero); Safe-to-Spend hero added to `MoneyDashboardV2.jsx`; FlowRing now accepts a raw hex color (1-line, backward-compatible) for the §7.1 thresholds.
- **Formula (local adaptation):** `monthly_take_home − upcoming_bills − goal_reserves − protected_buffer`, where `protected_buffer = max(profile.minimum_buffer || 300, 0.1 × monthly_expenses)`. The spec's exact balance-based form (`current_balance − bills_due_before_payday − buffer`) and the "projected low on [date]" forecast need **linked account balances + 90-day transaction history (Plaid, §0)** — deferred. The income-based version is the honest local proxy.
- **Color thresholds** per spec: >$500 `#2dd4bf`, $100–500 `#14a3a3`, $0–100 `#8b3fc4`, negative `#a23ab8` + warning copy.
- **Verified:** lint + build clean; engine values confirmed via the §3 tool harness. Live dashboard screenshot blocked only by concurrent route-drift (user navigating in the live preview) — not a code issue.
- **Deferred within §7.1:** recurring-bills *detector* (`recurringDetector.js`) and projected-low forecast both require Plaid transaction history.

### §1.5 — Connections Architecture ✅ shipped + verified

- **New:** `src/lib/connections/` → `connectionsStore.js`, `healthLoop.js`, `registry.js`, `providers/{plaid,shareWithBrother,telegram,emailDigest,ollama}.js`; `src/components/moneyFlow/v2/ConnectionCard.jsx`; `src/views/moneyFlow/v2/MoneyConnections.jsx`.
- **Wired:** New **Connections tab** in Money Flow Settings (NOT the existing global `/connections` MCP-integrations page — left that untouched). Health loop started in `MoneyShell` (foreground 5 min / background 60 min, visibility-aware). §3 tools `getConnectionStatus`/`getAllConnections` now read the live cached status from `connectionsStore`.
- **Verified:** All 5 providers render grouped by category with the 5-state visual + inline setup guides. Live `checkHealth()` ran for real: **Ollama returned `connected`** from `localhost:11434`; Share/Telegram/Email/Plaid correctly `not_configured`. Flow.AI `getConnectionStatus({service:'share_with_brother'})` returns grounded status (acceptance §1.5.5). Lint + build clean.
- **Deferred:** real Plaid Link / Telegram bot / email setup flows (need §0/§1). Setup wizards show the steps inline instead.

### §5 / §6 — Insights Engine + Lifecycle ✅ shipped + verified (rules-based)

- **New:** `src/lib/flowAI/insights/` → `constants.js`, `validator.js`, `store.js`, `triggers.js`, `engine.js`, `lifecycle.js`, `dispatch.js`, `index.js`. Started in `MoneyShell`; `window.__flowAIInsights` in DEV.
- **Triggers (deterministic, read §3 tools):** surplus_detected, bill_shortfall, goal_milestone, large_transaction, monthly_close. Insight TEXT is generated from templates using only snapshot numbers (so the validator always passes); LLM-authored phrasing swaps in at §4. Globe/Plaid-webhook triggers (saved_route, price_alert, new_transaction_posted) are registered-but-dormant until §0/globe data exists.
- **Validator (the trust gate):** confidence threshold 0.85 + hallucinated-number guard (sign-insensitive, matches against all snapshot numbers). Verified: `confidence 0.6 → low_confidence`, invented `$3,400 → hallucinated_number_3400` (exact spec match), real `$7,482 → valid`.
- **Lifecycle (§6):** `ageLabel` ("Just now"/"Xm ago"/…/"1w+ ago"), 5-min expiration cron (mark expired stale + prune >30d), drift re-validation (>20% → stale, high-stakes → regenerate), `clearHistory`.
- **Verified:** engine generated 1 real grounded insight from live data (surplus_detected: "$7,482 safe to spend … toward emergency fund"). Lint + build clean.
- **Deferred:** LLM PLAN/REASON pass (§4 Ollama); surfacing insights in the AdvisorRail Insights tab (still shows placeholder cards) — low-risk follow-up.

### §8 — Notification Preferences ✅ shipped + verified

- **New:** `src/lib/money/notificationPrefs.js` (reactive prefs store + defaults), `src/lib/flowAI/insights/dispatch.js` (dispatch matrix). Notifications tab in Settings rebuilt into the full category × channel × frequency matrix + quiet hours. `dispatchInsight` wired into the insights engine.
- **Dispatch matrix:** maps trigger→category, gates on frequency (`off`/batched/real-time) and quiet hours (overnight-aware), with critical categories (bill, large_txn, plaid_reauth) bypassing quiet hours. In-app fires a `mf2:notify` window event; Telegram/email return `pending` (real send needs §1).
- **Verified:** all 9 categories render with correct defaults (in-app real-time; Telegram/email off; bill = 1d, monthly wrap = monthly, news = daily); quiet hours 10pm–8am. Lint + build clean.
- **Deferred:** actual Telegram/email delivery + the 8am/Monday email digest scheduler (need §1).

### §4 — Flow.AI Grounded Conversation + Model Auto-Switch ✅ shipped (launcher) + verified

- **New:** `src/lib/flowAI/modelSelector.js` (boot auto-switch + one-time upgrade toast); `src/lib/chat/flowAITools.js` (bridge: §3 tools → chat tool surface + forced PLAN pass).
- **Model auto-switch (locked decision #1):** `initModelSelection()` wired into `App.jsx` boot. Queries Ollama, switches OFF `llama3.2:3b` to the best installed model (preference `qwen2.5:7b-instruct → qwen2.5:7b → llama3.1:8b`); only switches *away from* the 3b fallback so an explicit gear-menu choice is preserved. One-time toast nudges pulling `qwen2.5:7b-instruct` when no qwen is present. **Verified live: auto-selected `qwen2.5:7b` (was llama3.2:3b)** — console-logged on boot. This is the root fix for the robotic-tone / ignored-instruction behavior — the 3b model physically could not follow the system prompt (it ignored even "what page am I on").
- **Grounding:** the §3 read-only tools are now exposed to the QuickChatLauncher (descriptors in `buildToolSystemBlock` + handlers in `processToolCalls`). For data-shaped questions (`isDataShapedQuestion`), a forced PLAN pass (`planAndRunFlowAITools`, uses `chatJson` `format:'json'`) selects + runs the right tools and injects a "GROUNDED TOOL RESULTS" block into the compose turn.
- **Verified live:** "what's my safe to spend this month?" → *"…your safe amount to spend this month is $7,482 … Monthly Income: $9,800, Upcoming Bills: $0, Goal Reserves: $1,818, Protected Buffer: $500"* — every figure traces to the §3 `getSafeToSpend` output (no hallucinated numbers). Lint + build clean.
- **Deviations from spec:** layered the PLAN pass onto the launcher's existing `retrieve.js` + streaming flow rather than rewriting `composeReply.js` from scratch (lower risk, same outcome). The "I don't know" guard + Desktop-Commander / robotic-phrase ban already live in the top-priority prompt block added to `retrieve.js` this session.
- **Not yet wrapped:** the full `/chat` view (uses `agentLoopService`, which carries its own MCP/daemon tool catalog), `AskFlowAIPill`/AdvisorRail, and the Telegram bridge. The floating launcher (primary surface) is done.

### §9 — Context-Aware Commands ✅ shipped (log_expense + add_goal) + verified

- **New:** `src/lib/flowAI/actions/index.js` — ACTIONS registry + `looksLikeActionCommand` (cheap pre-filter) + `detectActionIntent` (LLM classifier via `chatJson`). Approval-gated; no silent mutations (hard-rule #1).
- **Wired:** the QuickChatLauncher detects action commands, runs a confidence-gated intent pass, and at ≥0.85 shows a teal **approval card** ("Flow.AI wants to: …" + Approve / Cancel). Approve → store mutation (`addSpendEntry` / `addMoneyFlowGoal` from `useStore`) + chat confirmation. Cancel → no state change. Below 0.85 → falls through to normal chat (hard-rule #3).
- **Verified live (acceptance §9.1):** "log $40 lunch" → approval card *"Log a $40 expense in Food (lunch)"* → Approve → `moneyFlowSpendLog` grew 10→11 with `{amount:40, category:'Food', label:'lunch', source:'flowai_command'}`; card dismissed; "Done." shown in chat. Lint + build clean.
- **v1 scope:** `log_expense` + `add_goal` (the two store-backed actions). `set_alert` (Globe), `add_linked_account` (Plaid Link), and `mark_goal_shared` (share-with-bro) are deferred with their backends (globe / §0 / §1) — add a handler to ACTIONS when each lands. `log_credit`/`create_bill` are easy follow-ups once an income/bill write action is chosen.

### §1.75 — MFv1 → MFv2 Cutover ✅ shipped + verified

- **What shipped:** V2 is now the canonical Money Flow at `/money-flow`. Renamed the V2 route base `/money-v2` → `/money-flow` (App.jsx + 13 V2 files, 54 refs) so the existing LeftRail "Money Flow" entry now opens V2. Deleted the 20 V1 page files (the 19 `src/views/moneyFlow/*.jsx` landings + the V1 root `src/views/money/MoneyOverview.jsx`). Added bookmark redirects: `/money`, `/money-flow-v1`, `/money-v2`, `/money-v2/*` → `/money-flow`. Updated `isMoneyWorkspace` (App.jsx) to `startsWith('/money-flow')` so V2 keeps its full-height workspace layout.
- **Data migration:** none needed. V1 and V2 already share the same `useStore` money slices (`moneyFlowGoals`, `moneyFlowSpendLog`, `moneyFlowOnboarding`, income/bills/debts/retirement) + the `src/lib/money/*` stores. The spec's `fm_moneyflow_v1_*` localStorage keys never existed here, so that migration step was moot — existing goals/spend data appears in V2 automatically.
- **Verified:** build green (precache 221 → 194 entries — V1 tree-shaken out). Live: `/money-flow` renders the V2 shell (Dashboard with Safe-to-Spend hero $7,482, net worth, goals, spend-by-category, AdvisorRail); `/money-v2` redirects to `/money-flow`; deleting the 20 V1 files broke the build for zero kept files (no remaining importer).
- **Deviations / notes:** the spec assumed `/dev/money-flow-v3` paths; the actual redesign was at `/money-v2`. THREE money surfaces existed, not two: V1 `/money-flow/*`, V2 `/money-v2/*`, AND a separately-named `/money/*` cash/invest/plan/tax surface (FlowCash/FlowInvest/FlowPlan/FlowTax/FlowProperty). Only V1 (the nav-facing "Money Flow") was removed. The `/money/*` surface is not in any nav and is now fully orphaned/dormant — left in place (not named in the cutover request; git-recoverable). Orphaned dead code now tree-shaken: `src/components/moneyFlow/*` non-v2 chrome (ActivityFeed, WalletRail, MoneyFlowChart, PageHeader, QuickActions, SmoothFlowChart, ComingSoonCard, InfoTip) + `src/views/money/MoneyLayout.jsx`. Kept `AskFlowAIPill.jsx` for the §4/§7 wiring. **Candidate follow-up cleanup:** delete the orphaned `/money/*` surface + the dead V1 chrome components.

### Deferred — need Jeno's local machine / external services (not doable in this sandbox)

- **§0 Plaid:** ✅ **SHIPPED + verified (this pass).** Read-only bank linking (balances + transactions), built on the §1 Cloudflare infra. A second worker `flowagent-plaid` (Workers **KV** for access_tokens — sidesteps the no-D1-perms token) is deployed at `https://flowagent-plaid.twindirectorsuk.workers.dev`; endpoints `/link_token · /exchange · /sync · /items · /remove`, HMAC-signed (`AUTH_SECRET`), Plaid creds as worker secrets (sandbox env). Full sandbox flow verified via API: link→exchange→sync → 12 accounts + 48 categorized transactions. Client: `src/lib/money/plaidClient.js` (signed calls + localStorage cache); `tools/plaid.js` now read live; provider reports live health; new `components/moneyFlow/v2/LinkBankButton.jsx` opens Plaid Link (hosted script, no npm dep). `MoneyAccounts.jsx` reworked — when banks link, real balances drive net worth / asset mix / liquidity, with credit cards + loans subtracted as debts (verified live: injected 4-account set incl. a credit card → net worth `$51,650` = `$52,890` assets − `$1,240` debt, "live" badges, Debts row). `.env.local` carries `VITE_PLAID_WORKER_URL` + `VITE_PLAID_AUTH_SECRET`. Plaid Link confirmed opening in **sandbox** (institution picker) in the preview. **Final user step:** click "Link a bank" → pick any bank → sandbox login `user_good` / `pass_good`. **Dashboard now LIVE (this pass):** added `getPlaidNetWorth()` (plaidClient), `getWeeklySpend()` (moneyFlow tool), and `importPlaidTransactions()` (store, **REPLACE-semantics** — reconciles the spend log with the current Plaid set, so no dupes + unlinked banks drop out + empty cache self-cleans). `MoneyDashboardV2` reconciles on mount (sync → import → re-render) and renders **net worth / breakdown / this-month spend / weekly spend** from live data, with demo fallback when no bank is linked. Verified live (sandbox: −$80,905 net worth from a mortgage-heavy test account; 84 categorized txns flowed to the spend log) then cleaned back to demo. **User is in the USA** → production is a flag flip (sandbox already US/USD). **Still demo (rest of Money Flow):** Transactions, Expenses, Goals, Finance Plan, 401k, Property, Tax — each needs its own wiring (Transactions → `getPlaidTransactions`; Tax → income/categories; Expenses → recurring detection; etc.).
- **§1 Worker deploy:** ✅ **DONE + verified end-to-end (this pass).** Deployed `flowagent-shared-kb` via `wrangler deploy` using a scoped API token (`CLOUDFLARE_API_TOKEN` env var — sidesteps the broken OAuth/"zero accounts" config). Account: `221db0cf…` (twindirectorsuk@gmail.com). Live at `https://flowagent-shared-kb.twindirectorsuk.workers.dev` (Version `f2808d35…`); `/health` → `{ok:true}`. `SHARE_SECRET` already present on the worker; a real **HMAC-signed `GET /pull` returned 200** with all 5 tables (`topics, documents, manual_content, memory_entries, briefs`) → proves (a) the app's `.env.local` secret matches the worker's, and (b) the `shared_records` schema is live. App was already wired: `.env.local` has `VITE_SHARE_WORKER_URL` / `VITE_SHARE_SECRET` / `VITE_INSTANCE_ID=jeno` (gitignored). **Still open (optional):** `migrations/0003_presence.sql` (presence/heartbeat) not applied — the "Edit Cloudflare Workers" token template lacks D1 perms (D1 API 401), and presence endpoints fail open (return empty) so core sync is unaffected. To add it later: a token with **Account → D1 → Edit**, then `wrangler d1 migrations apply flowagent-shared-kb --remote`.
- **§9 actions:** `log_expense` + `add_goal` + **`add_place`** shipped + verified. `add_place` closes the "Flow.AI can't add places" gap: NL command → confidence-gated intent → approval card → Nominatim geocode → place written. **UI-wiring fix (this pass):** the first cut wrote straight to the daemon with the wrong shape (`{name,label,lat,lng}`, no `id`) so the daemon rejected it *and* the mounted My Places panel never refreshed — it said "Done" but nothing appeared. Now the action builds the correct `{id,name,lat,lng}` shape, calls `globeApi.addPlace`, **and** dispatches a `globe:add-place` CustomEvent; `MyPlaces` in `GlobeView.jsx` listens and does `setPlaces` + localStorage write, so the place shows instantly. Verified live: dispatching the event adds the place to the panel (`before:false → after:true`) and persists to `flowagent_my_places`. `approveAction` in the launcher is async to support it. **Still open:** `set_alert` (Globe price watch via `globeApi.addWatch` — easy follow-up, same pattern), `mark_goal_shared` (local flag; cross-instance sync needs §1), `add_linked_account` (needs §0 Plaid).
- **§1.75 Cutover:** ✅ DONE this pass — see the §1.75 handoff note above. (Was previously deferred as high-risk route surgery.)
