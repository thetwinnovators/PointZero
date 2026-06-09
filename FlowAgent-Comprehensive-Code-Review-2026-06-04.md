# FlowAgent (FM-AI) Comprehensive Code Review

**Date:** 2026-06-04
**Repo:** `thetwinnovators/FM-AI` (master)
**Scope:** Flow.AI context + humanize, Telegram task execution, duplicate notifications, Money Flow production readiness, app-wide UX/UI, video generation, KB context diagram, error logs, security
**Method:** Four parallel automated audits over the full source tree (`~103k LOC`), cross-checked against prior fix docs in the repo root.

## TL;DR

**Production ready: NO** — across every audited surface.

The architecture is sound. The tool-calling loop, retrieval pipeline, Telegram polling, and Cloudflare worker are well-built. Most blockers are wiring gaps rather than rewrites:

| Surface | Verdict | Critical blockers |
|---|---|---|
| Flow.AI context | PARTIAL | `Chat.jsx` missing Money Flow context injection; `usePublishFocus` never called |
| Humanize / Finny persona | BROKEN | Spec exists, implementation does not |
| Telegram task execution | PARTIAL | `generate_video` silently dispatches image model |
| Duplicate notifications | FIXED (mostly) | Daemon dedupe gap for `sourceId`-less events |
| Money Flow | NOT READY | V2 import button has no `onClick`; 5 nav tabs are placeholders; goal progress hardcoded `0%` |
| Video generation | PARTIAL | Working, but single-point dependency on `tmpfiles.org` |
| KB context diagram | PARTIAL | Tool Agents node still labeled "Phase 3" though MCP is shipped |
| Error handling | NOT READY | 12+ blanket `catch {}` blocks; heartbeat warn flood |
| Security | NOT READY | CRITICAL: Alpaca creds plaintext in `localStorage`; HMAC secret in client bundle |

Detail and exact file:line locations for each finding follow. Each section ends with a **Claude Code execution block** that can be copy-pasted as a task.

---

## 1. Flow.AI Context Awareness — PARTIAL

### What works
- `RouteContextProvider` (`src/context/RouteContextProvider.jsx`) is fully wired into both `Chat.jsx:1568` and `QuickChatLauncher.jsx:343` via `getCurrentRouteContext()`.
- `buildRouteContextBlock()` (`src/lib/chat/retrieve.js:626`) injects page name, focus, view state, and dwell time into every prompt.
- `QuickChatLauncher.jsx:345–350` correctly injects Money Flow profile and plan when on a money route.
- Tool calling loop (`src/flow-ai/services/agentLoopService.ts`) is a clean ReAct with 15-step cap, 2-attempt JSON retry, approval gate (`mcpExecutionService.ts:73`), pinned-tool fast path, Docker pre-flight, and memory write-back.

### What's broken
1. **`Chat.jsx` does not inject Money Flow context.** The full-screen `/chat` view never reads `moneyFlowOnboarding`, `moneyFlowGoals`, `moneyFlowAdvisorPlan`, or `moneyFlowCheckIns`. Only the floating `QuickChatLauncher` pill does. Users chatting from `/chat` on a money page get generic answers.
2. **`usePublishFocus` / `usePublishViewState` are never called.** The hooks exist in `RouteContextProvider.jsx:170–193` but no view in `src/views/` calls them. Every chat turn has `focus: { type: null, id: null }`. "Explain this" falls back to generic descriptions.
3. **`views: {}` hardcoded empty.** `Chat.jsx:1523` passes `views: {}` to the retriever with a TODO comment. The view-count recency signal in `rerankingService.ts` always scores zero.
4. **No amount validation.** `buildMoneyFlowProfileBlock()` builds numbers client-side, but the LLM can restate or alter them without any validator catching it. No `validateInsight()` function exists.
5. **No model auto-switch cascade.** `pickBetterOllamaModel()` exists in `errorFixer.js:228` but is wired only as a manual repair action, never automatic on JSON parse failure. Default remains `llama3.2:3b`. The `qwen2.5:7b-instruct → llama3.1 → llama3.2` chain from the spec is not implemented.

### Claude Code execution — Flow.AI context

```
Fix Flow.AI context wiring in FM-AI:

1. src/views/Chat.jsx: Add Money Flow context injection mirroring QuickChatLauncher.jsx:345-350.
   - Import: buildMoneyFlowProfileBlock, buildMoneyFlowPlanBlock, isMoneyFlowRoute from src/lib/moneyFlow/moneyFlowSystemPrompt.js
   - Read moneyFlowOnboarding, moneyFlowAdvisorPlan, moneyFlowGoals, moneyFlowCheckIns from useStore
   - In the send handler near getCurrentRouteContext, when isMoneyFlowRoute(rc.pathname) prepend the moneyFlow profile+plan block to productKnowledge.

2. src/views/Chat.jsx:1523: Replace `views: {}` with `views: useStoreSelector(s => s.views) ?? {}`.

3. Wire usePublishFocus in views that have a selected entity:
   - src/views/Topics.jsx — when a topic is open
   - src/views/Document.jsx — when a document is open
   - src/views/FlowTask.jsx — when a task is selected
   - src/views/VentureFlow.jsx — when a venture is selected
   - src/views/Memory.jsx — when a memory entry is focused
   Use: usePublishFocus({ type, id, label, snippet }, [id]).

4. src/flow-ai/services/agentLoopService.ts:194-216: On parsed === null at step 0, call pickBetterOllamaModel() from src/diagnostics/errorFixer.js; if it returns a model different from OLLAMA_CONFIG.model, retry chatJson with that model once. Requires adding an optional `model` override parameter to chatJson() in src/lib/llm/ollama.js (currently ignores it).

5. Set default Ollama model to qwen2.5:7b-instruct in src/lib/llm/ollamaConfig.js:54 with llama3.2:3b as fallback. On app boot, query /api/tags and switch if qwen2.5:7b-instruct is installed. Persist selection in localStorage.fm_ollama_default_model.

Do not touch the persona/Finny layer in this pass — see separate Humanize task.
```

---

## 2. Humanize / Finny Persona — BROKEN

### Finding
The persona system referenced in the spec is **entirely absent from code**:
- No file matching `Finny`, `finny`, `Joke`, or `Hybrid-Spec` exists in the repo.
- No `opener`, `closer`, `catchphrase`, `joke_cap`, `humanize`, `warmth cadence` references in code.
- Only a plain-text `PERSONALITY` constant in `src/lib/chat/retrieve.js:447`:
  > "Personality: warm, sharp, calm, and slightly witty. Like a smart teammate, not a robotic search box. Conversational in casual chat, precise in task mode. Occasionally playful with dry humor — never corny, never forced."

### Claude Code execution — Humanize layer

```
Implement the Finny humanize layer in FM-AI:

1. Create src/lib/chat/persona.js with:
   - PERSONA = { name: 'Flow.AI', codename: 'Finny', publicName: 'Flow.AI' }
   - OPENERS = ['Sure.', 'Got it.', 'On it.', 'Right.', '']  // 5 short, no emojis
   - CLOSERS = ['Anything else?', 'Want me to keep going?', 'Let me know.', '']
   - CATCHPHRASES = ['Let's flow.', 'On the rails.']  // max 1 per 3 turns
   - JOKE_CEILING = 1 per session in production builds

2. Create humanizeResponse(text, ctx) where ctx = { turnCount, jokesUsedThisSession, isFinalAnswer, isToolCall }.
   Rules:
   - Pivot rule: acknowledge → bridge → re-anchor when ctx detects user frustration ("not working", "broken"). Detect via short regex on the user message.
   - Joke cap: hard-suppress jokes once jokesUsedThisSession >= 1.
   - Catchphrase cadence: only when turnCount % 3 === 0 and the line fits.
   - Opener: prepend an opener at turnCount % OPENERS.length on isFinalAnswer.
   - Closer: append a closer only when isFinalAnswer && !isToolCall.

3. Wire humanizeResponse into:
   - agentLoopService.ts after the final answer is parsed, before emitting to UI
   - Chat.jsx message render path
   - QuickChatLauncher reply handler
   - Telegram free-text path (telegramBotResponder.ts) — but skip openers/closers there since the bot does not maintain a per-session turn count yet; just enforce the joke cap and pivot rule.

4. Add lightweight session counters to useStore:
   sessionTurnCount, sessionJokesUsed — reset on app boot.

Constraints:
- No emojis anywhere in the persona library
- No em dashes in OPENERS/CLOSERS/CATCHPHRASES strings (use commas or short sentences)
- Strings must be safe to render verbatim with no markdown side effects
```

---

## 3. Telegram In-App Task Execution — PARTIAL

### What works (verified)
- Polling: `telegramPollingService.ts:140` with 10s long-poll. Cross-tab leader election via `navigator.locks:63-92` (Fix A from `Telegram-Double-Reply-Fix` is merged).
- NLU: `telegramAgent.ts:88-125` Ollama JSON-schema classifier (6 intents). Fallback to `chat` on JSON drift.
- Real tool dispatch verified for:
  - flight search → `src/flow-globe/flightUtils.js:85,154`
  - image gen → `src/lib/mediaGeneration.js:15,56`
  - PPTX → `/api/daemon-proxy/tools/generate-pptx`
  - web search → SearXNG + Ollama fallback
- All documented patches from `Telegram-Hallucinated-Tools`, `Telegram-Hallucination-L1-Patch`, `Telegram-Agent-Audit`, and `Telegram-Double-Reply-Fix` are merged.

### What's broken
1. **`generate_video` dispatches the image model.** `telegramAgent.ts:dispatchTask`:
   ```ts
   if (task === 'generate_video') { await doGenerateImage(slots, output, chatId); return '' }
   ```
   `doGenerateImage` hardcodes `model: SOUL_MODEL_ID` (`higgsfield-ai/soul/standard`), which is an image model. Video requests silently produce an image with no user feedback.
2. **Stale CAPABILITY LIMITS prompt** (`telegramBotResponder.ts:117-135`). Still claims "you CANNOT generate images / search flights from Telegram" but the agent now CAN. Fires on classifier misclassification → contradictory message immediately followed by the actual generation ack.
3. **`doFlightSearch` ack fires unconditionally** even when `output_channel='link'`. Produces 2 messages instead of 1.
4. **`telegramCommandRouter.ts` is a misleading stub**:
   ```ts
   export async function routeIncomingCommand(_payload) { return null }
   ```
   Not wired to anything. A future contributor wiring a webhook to this would silently drop all events.

### Claude Code execution — Telegram task execution

```
Telegram task execution fixes in FM-AI:

1. src/mcp/services/telegramAgent.ts (dispatchTask, generate_video branch):
   Replace `await doGenerateImage(...)` with a clear unsupported message:
   ```ts
   if (task === 'generate_video') {
     void sendTelegramText(chatId, 'Video generation from Telegram isn't wired yet. I can generate an image instead, or you can use the in-app FlowCreate page for video.')
     return ''
   }
   ```
   Do not silently call the image model.

2. src/mcp/services/telegramBotResponder.ts:117-135:
   Delete the enumerated CAPABILITY LIMITS list. Replace with:
   ```
   If I misunderstood, try rephrasing more explicitly. For example:
   "generate an image of a ufo" or "find cheapest flight ATL to MCO June 1".
   ```

3. src/mcp/services/telegramAgent.ts (doFlightSearch, first line):
   Wrap the ack in an output-channel check:
   ```ts
   if (_output !== 'link') {
     void sendTelegramText(chatId, `Looking for ${slots.origin} -> ${slots.destination}...`)
   }
   ```
   Remove the magnifying-glass emoji from the string.

4. src/mcp/services/telegramCommandRouter.ts:
   Either delete the file or add a one-line comment:
   `// Not wired to any endpoint. All inbound Telegram processing uses telegramPollingService.ts. Delete this file if no webhook is planned.`
```

---

## 4. Duplicate Telegram Notifications — MOSTLY FIXED

### Root cause analysis
The original brief-duplicate bug was `useDailyDigestCheck.js`'s `useEffect([])` firing on every `TopBar` remount before the async digest write completed, producing multiple concurrent `tryTelegramBrief()` calls with no dedupe.

**Fixed by:** module-scoped `inflight.newsDigest` guard + persistent `claimTelegramDelivery(brief.id)` ledger in `src/lib/briefs/telegramDeliveryLedger.js`.

The original bot-reply duplicate was multiple browser tabs each running `getUpdates`. **Fixed by:** `navigator.locks` leader election.

Daemon's `digest_ready` event has `telegram: 0` (`daemon/src/notifications/db.ts:92`) — no double-producer.

### Residual gap
`daemon/src/notifications/notificationService.ts:535`:
```ts
const dedupeKey = payload.sourceId
  ? `${payload.eventType}:${payload.sourceType ?? 'unknown'}:${payload.sourceId}`
  : null
```
When `sourceId` is absent, `dedupeKey` is `null`. The DB unique index (`db.ts:126-128`) only guards `WHERE dedupe_key IS NOT NULL`. Events like `daemon_offline`, `daemon_degraded`, and `billing_alert` carry no `sourceId` → can duplicate to Telegram if `emit()` is called twice in close succession.

### Claude Code execution — Notification dedupe

```
daemon/src/notifications/notificationService.ts:535 — patch dedupeKey to never be null:

const dedupeKey = payload.sourceId
  ? `${payload.eventType}:${payload.sourceType ?? 'unknown'}:${payload.sourceId}`
  : `${payload.eventType}:${Math.floor((payload.occurredAt ?? Date.now()) / 60_000)}`

The 60-second time-bucket fallback means two emits of the same eventType (no sourceId) within 1 minute collapse to one DB row → one Telegram send.

Add a brief comment above explaining the bucket.

No DB migration needed — the existing unique index `WHERE dedupe_key IS NOT NULL` will now match all events.
```

---

## 5. Money Flow Production Readiness — NOT READY

### Surface map (also itself a finding)
Two parallel route trees exist and both ship to users:

| Surface | Path | Entry | Nav | Status |
|---|---|---|---|---|
| V2 "moneyFlow" | `/money-flow/*` | `src/views/moneyFlow/` | LeftRail + MoneyLayout tabs | **CANONICAL** |
| V3 "money" | `/money/*` | `src/views/money/` | Deep links only from V2 wallet rail | **ORPHAN PARALLEL** |

`/money` redirects to `/money-flow` (`App.jsx:199`). V3 cash/invest/tax are **more feature-complete** than their V2 counterparts but not linked from primary nav. V3 `/money/plan/*` and `/money/property` are stubs.

### Critical bugs (file:line)

1. **V2 Import button has no `onClick`** — `src/views/moneyFlow/MoneyTransactionsLanding.jsx:814`. Three buttons total are dead (`:622`, `:630`, `:814`). This is *the* reason transaction upload "was never working" — the upload flow on the primary surface is completely absent. The working code path is V3 `CashTransactions` (`/money/cash/transactions`) which correctly uses `ImportPanel` + `cashImport.js` + `addCashTransaction`, but it is not reachable from primary nav.

2. **SAMPLE_TRANSACTIONS dates hardcoded to May 2026** — `MoneyTransactionsLanding.jsx:22-91`. Default filter is `currentMonthRange()`. After May 2026 passes the page silently goes blank.

3. **MoneyGoalDetail progress permanently `0%`** — `MoneyGoalDetail.jsx:145-162` hardcodes `width:'0%'` and `$0 saved`. No contribution tracking link to `cashGoals`.

4. **5 primary nav tabs are `ComingSoonCard` stubs**: `MoneyBudgetLanding`, `MoneyExpensesLanding`, `MoneyCalendarLanding`, `MoneyInvestLanding`, `MoneyPropertyLanding`. Visible in production nav, no functionality.

5. **`planGoals` store key has no CRUD actions** — `useStore.js:68`. State exists but no `addPlanGoal/updatePlanGoal/removePlanGoal`. V3 `PlanGoals` page is a stub anyway.

6. **`cashImport.js` parseAmount silently drops parenthetical negatives** — `(123.45)` is a common US bank CSV format. `Number("(123.45)")` is `NaN`, row skipped silently.

7. **`InvestEarnings` always shows `SAMPLE_EARNINGS`** — `InvestEarnings.jsx:187-193`. Both branches return demo data regardless of `hasHoldings`.

8. **V3 `/money/plan/*` all 5 pages render "Coming in v2" placeholder text** — visible in production.

9. **No household / filing-status step in onboarding** — `MoneyFlowOnboardingV2.jsx`. `taxAssumptions.filingStatus` defaults to `'single'`, `numDependents` to `0`. Tax calculations are wrong for joint filers.

### Claude Code execution — Money Flow production ship

```
Money Flow minimum-to-ship in FM-AI. Order matters.

STEP 1 — Wire the V2 import button (critical):
- src/views/moneyFlow/MoneyTransactionsLanding.jsx
- Extract ImportPanel from src/views/money/cash/CashTransactions.jsx into src/components/money/ImportPanel.jsx (shared).
- In MoneyTransactionsLanding:
  - Add `const [showImport, setShowImport] = useState(false)`
  - Add `const actions = useStoreActions()`
  - Line 814: add `onClick={() => setShowImport(v => !v)}`
  - Render `{showImport && <ImportPanel onClose={() => setShowImport(false)} onImport={(txns) => txns.forEach(t => actions.addCashTransaction(t))} />}` above StatsStrip
  - Lines 622, 630: wire "Log a spend" to open the spend modal; "Import statement" to setShowImport(true).
  - Also read `cashTransactions` from store and merge with `moneyFlowSpendLog` for the displayed list.

STEP 2 — Fix stale SAMPLE_TRANSACTIONS dates:
- MoneyTransactionsLanding.jsx:22-91
- Replace hardcoded '2026-05-XX' with relDate(N) helper computing dates relative to new Date().

STEP 3 — Fix parseAmount parenthetical negatives:
- src/lib/money/cashImport.js parseAmount
- Add: const unwrapped = clean.replace(/^\((.+)\)$/, '-$1') before Number()

STEP 4 — Replace V2 ComingSoon stubs:
- src/views/moneyFlow/MoneyBudgetLanding.jsx → <Navigate to="/money/cash/budgets" replace />
- src/views/moneyFlow/MoneyInvestLanding.jsx → <Navigate to="/money/invest" replace />
- src/views/moneyFlow/MoneyExpensesLanding.jsx, MoneyCalendarLanding.jsx, MoneyPropertyLanding.jsx — keep placeholder but replace "Coming soon" copy with "In development. Use Cash > Subscriptions / Budgets in the meantime." Add a real link.

STEP 5 — Wire goal progress to cashGoals:
- src/views/moneyFlow/MoneyGoalDetail.jsx:145-162
- Read cashGoals from store, find by name match (or add linkedGoalId field to onboarding goals).
- Compute pct from cashGoal.currentAmount / cashGoal.targetAmount.

STEP 6 — Hide V3 plan stubs:
- src/views/money/plan/*.jsx — wrap each with a Navigate to /money-flow/plan, OR add a clear "In development" card matching the V2 style. Do not show "Coming in v2" raw text in production.

STEP 7 — Add household step to onboarding (lightweight):
- src/views/moneyFlow/MoneyFlowOnboardingV2.jsx
- Extend Step 4 (income) with two fields: filing status (single | married_joint | married_separate | head_of_household) and number of dependents.
- On save call setTaxAssumptions({ filingStatus, numDependents }).

STEP 8 — InvestEarnings: filter SAMPLE_EARNINGS by user tickers when holdings exist:
- src/views/money/invest/InvestEarnings.jsx:187-193
- If hasHoldings, intersect SAMPLE_EARNINGS with the user's investHoldings ticker set; otherwise show "Demo data shown — add holdings to see your earnings calendar" banner above.

STEP 9 — Clean up useStore.js:68:
- Either remove planGoals key entirely or add addPlanGoal/updatePlanGoal/removePlanGoal actions modeled on cashGoals actions.

Do not attempt a V2→V3 surface unification in this pass. Ship V2 as canonical with V3 routes used selectively where they are more capable (cash/invest/tax via Step 4 redirects).
```

---

## 6. App-Wide UX / UI Gaps — NOT READY

### Brand-rule violations

1. **Amber/yellow tint pervasive** across 8+ views:
   - `Alerts.jsx:45`, `Chat.jsx:375,825,1921,1936`, `ContentDrafts.jsx:39,241,276`, `Discover.jsx:266-275`, `Document.jsx:368,398,409`, `FlowCreate.jsx:213-217,944,961,970,1046,1054-1056`, `SystemPanel.jsx:21,23,25,145,416,418-419,462,468,475`, `Sitemap.jsx:53,731`.
   - Replace with teal (`#2dd4bf`) or rose (`#f87171`) for warnings/errors.

2. **Emojis in production UI**:
   - `Alerts.jsx:385` — `📰 / 🧠` news/brain icons
   - `Briefs.jsx:54` — same pattern
   - `CashAccounts.jsx:18-22` — `🏦 💰 📈 💳 🏧`
   - `CashGoals.jsx:20-23` — `🛡 ✈ 🛒 💳`
   - `Chat.jsx:1924` — `⚙` in Ollama error
   - Replace all with Lucide React icons.

3. **Horizontal progress bars** (brand rule: use round rings):
   - `CashBudgets.jsx:153-157`, `InvestAccounts.jsx:470-481`, `TaxYearEnd.jsx:170-183`, `MasterPlanView.jsx:275-304`, `MoneyFlowOnboardingV2.jsx:119` + `index.css:1149-1157` (`.rail-track/.rail-fill`).
   - The 2px `PageProgressBar` top loader is acceptable.
   - Convert content-level progress to `ScoreRing` (`src/views/components/ScoreRing.jsx`).

4. **`.money` class uses Space Grotesk, not Roboto Mono** — `src/index.css:6-11`. Brand rule is Roboto Mono medium for `$amounts`. Roboto Mono is not imported anywhere.

5. **En-dash in rendered output** — `Alerts.jsx:991` renders `{policy.quietHoursStart} – {policy.quietHoursEnd}`. Replace with hyphen `-` or "to".

6. **Glow effect on Chat input** — `Chat.jsx:837-845` applies `blur-2xl` radial gradient. Brand rules prohibit glow.

7. **Orange for `stopping` state** — `SystemPanel.jsx:25`. Brand rule prohibits orange.

### Top UX gaps (beyond brand)
- `MoneyDebtLanding.jsx:17-21,86,190,260,324,352-354` — `fmtDollar()` output rendered without `.money` font class.
- `MasterPlanView.jsx:84,172` — same.
- `InvestAccounts.jsx:159,162,165,168,387,478` — same.
- `FlowTask.jsx` — `loading` state tracked but no skeleton UI; shows empty white area.
- `Workflows.jsx:60` — static data, no empty state for users with zero workflows.
- `VentureFlow.jsx:573` — no loading state during the 10-30s LLM scan.
- `CashBudgets.jsx:176-183` — 12-month trend chart is a static placeholder div.
- `CodeAcademy.jsx` — Ollama error message is generic, no actionable Docker command link.

### Claude Code execution — UX / Brand sweep

```
Brand and UX sweep in FM-AI. Order:

STEP 1 — Centralize the brand palette so violations cannot recur:
- Edit src/index.css. Add CSS custom properties:
  --color-warn: #f87171  (rose, replacing amber)
  --color-attn: #2dd4bf  (teal, replacing yellow status)
  --color-error: #ef4444 (rose darker)
- Add a lint rule or grep guard in CI / pre-commit:
  Forbidden in src/**/*.{jsx,tsx,css}: text-amber-, bg-amber-, border-amber-, text-yellow-, bg-yellow-, border-yellow-, text-orange-, bg-orange-, border-orange-

STEP 2 — Replace amber/yellow/orange Tailwind classes in:
src/views/Alerts.jsx (45, 385, 991)
src/views/Briefs.jsx (54)
src/views/Chat.jsx (375, 825, 837-845 remove glow, 1921, 1924 remove emoji, 1936)
src/views/ContentDrafts.jsx (39, 241, 276)
src/views/Discover.jsx (266-275)
src/views/Document.jsx (368, 398, 409)
src/views/FlowCreate.jsx (213-217, 944, 961, 970, 1046, 1054-1056)
src/views/SystemPanel.jsx (21, 23, 25, 145, 416, 418-419, 462, 468, 475)
src/views/Sitemap.jsx (53, 731)

STEP 3 — Replace emojis with Lucide icons:
src/views/Alerts.jsx:385 (Newspaper / Brain)
src/views/Briefs.jsx:54
src/views/money/cash/CashAccounts.jsx:18-22 (Landmark, Wallet, TrendingUp, CreditCard, Banknote)
src/views/money/cash/CashGoals.jsx:20-23 (Shield, Plane, ShoppingCart, CreditCard)
src/views/Chat.jsx:1924 (Settings)

STEP 4 — Replace horizontal progress with ScoreRing:
src/views/money/cash/CashBudgets.jsx:153-157
src/views/money/invest/InvestAccounts.jsx:470-481
src/views/money/tax/TaxYearEnd.jsx:170-183
src/views/moneyFlow/MasterPlanView.jsx:275-304
src/views/moneyFlow/MoneyFlowOnboardingV2.jsx:119 (and delete .rail-track / .rail-fill from index.css:1149-1157)

STEP 5 — Fix .money font:
src/index.css:6-11 — change font-family to 'Roboto Mono', monospace with weight 500 (medium).
Add <link> for Roboto Mono in src/index.html.

STEP 6 — Add .money class to dollar spans:
src/views/moneyFlow/MoneyDebtLanding.jsx (17-21, 86, 190, 260, 324, 352-354)
src/views/moneyFlow/MasterPlanView.jsx (84, 172)
src/views/money/invest/InvestAccounts.jsx (159, 162, 165, 168, 387, 478)

STEP 7 — Remove glow:
src/views/Chat.jsx:837-845 — delete the blur-2xl radial gradient div.

STEP 8 — Replace en-dash:
src/views/Alerts.jsx:991 — `–` to `-` or " to ".

STEP 9 — UX skeletons and empty states:
- src/views/FlowTask.jsx — add a skeleton list when loading && tasks.length === 0.
- src/views/Workflows.jsx — add an empty state CTA when workflows.length === 0.
- src/views/VentureFlow.jsx:573 — add a loading ring in the canvas area while running=true.
- src/views/CodeAcademy.jsx — on Ollama failure, render the same Docker run command snippet the Chat view shows.
```

---

## 7. Video Generation — PARTIAL

### Architecture (verified end-to-end)
```
FlowCreatePanel VideoTab :431 handleGenerate
  → svcGenerateVideo
    → mediaGeneration.js generateVideo
      → daemonGenerateVideo  (mediaApi.js)
        → POST /api/daemon-proxy/media/generate-video
          → daemon mediaService.generateVideo  (mediaService.ts:95)
            ├─ T2V: higgsfield.startTextToVideoJob   (robust)
            └─ I2V: higgsfield.startVideoJob
                 → ensurePublicImageUrl(sourceImageUrl)
                   → tmpfiles.org upload  ← single point of failure
                     → image_url to Higgsfield
SSE → subscribeJobEvents → job.resultUrl → <video src=...>
```

### Findings
- **`url_too_long` fix is applied** — `daemon/src/media/providers/higgsfield.ts:3,103-107` correctly calls `ensurePublicImageUrl` before passing `image_url`.
- **Single-point dependency on `tmpfiles.org`** for I2V. Free anonymous host, ~1-hour retention. An outage silently breaks all Image-to-Video jobs and the `humaniseProviderError` in `FlowCreate.jsx:13-36` won't recognize the new error shape.

### Claude Code execution — Video robustness

```
daemon/src/media/imageUpload.ts — harden ensurePublicImageUrl:

1. Add a tiered upload strategy:
   Tier 1: Higgsfield's own /v1/assets/upload endpoint (if Higgsfield exposes one — check higgsfield docs in repo or via API explorer; if it does not, skip).
   Tier 2: A Cloudflare R2 bucket if HIGGSFIELD_R2_UPLOAD_URL secret is set in the daemon's connections.json.
   Tier 3: tmpfiles.org (current behavior, fallback only).

2. On tmpfiles.org error or rate limit:
   - Throw a typed error: ImageUploadError with code 'upload_failed' and provider 'tmpfiles'.
   - daemon/src/media/providers/higgsfield.ts catches this and returns a structured error to the SSE channel.
   - src/views/FlowCreate.jsx:13-36 humaniseProviderError — add a branch for 'upload_failed' rendering: "Couldn't upload your source image. Try again, or use Text-to-Video without a source image."

3. Disclose tmpfiles.org usage:
   - src/views/FlowCreate.jsx VideoTab — when source image is set and provider falls through to tmpfiles, show an inline notice once per session: "Your source image will be temporarily relayed via tmpfiles.org (1-hour retention)."

Do not block I2V on Tier 1 / Tier 2 if those aren't configured — fall through to Tier 3 with the disclosure.
```

---

## 8. Knowledge Base Context Diagram — PARTIAL

### What's correct
`Memory.jsx:354-365` passes all live counts to `ContextMap`:
```
identityMemory, workingMemory, followedTotal, savedCount, addedCount,
documentCount, searchCount, noteCount
```
All flow from the real store. Counts are accurate.

### Mismatches
1. **Tool Agents node mislabeled "Phase 3 / planned"** — `ContextMap.jsx:98-99`. MCP integration is already shipped (`src/mcp/`, `MCPIntegrationsPage`, Telegram polling). The diagram tells users tool agents are future-phase when they are active.
2. **Web Search description understates context injection** — `ContextMap.jsx:58` says "Not injected into chat unless you explicitly attach a URL." `src/lib/chat/retrieve.js` performs automatic SearXNG retrieval that can surface web results without an attached URL.
3. **Behaviour Log overstates what is logged** — `ContextMap.jsx:68` lists "document views" and "dismissals" but these are not confirmed as persisted signal events backing the badge count.

### Claude Code execution — KB diagram

```
src/components/memory/ContextMap.jsx — accuracy pass:

1. Tool Agents node (lines ~98-99):
   - Remove "Phase 3 / planned" label.
   - Update description: "MCP server integrations and Telegram task bot are active. Add or manage servers in Connections."
   - Remove the muted/disabled styling. Add active indicator showing count of configured MCP servers (read from useStore.mcpServers).

2. Web Search node (line ~58):
   - Description: "Used automatically during chat when your KB doesn't cover the question. Routes via SearXNG with Jina Reader extraction. You can also attach a URL to force a fetch."

3. Behaviour Log node (line ~68):
   - Description: "Logs your searches and notes. Used for personalization and recency-weighted retrieval."
   - Drop the unsupported "document views", "dismissals", "topic browsing patterns" claims unless those signals are actually persisted — confirm by grep over src/store for the signal write paths.

No prop changes needed in Memory.jsx — only the static labels/descriptions inside ContextMap.jsx.
```

---

## 9. Error Logs & Console Errors — NOT READY

### Patterns
- **P1: Blanket `catch {}` swallowing failures** — 12+ locations including:
  - `src/code-academy/lessonGenerator.js:185` — all lesson-gen failures return null silently
  - `src/code-academy/useCodeAcademy.js:122,169,173`
  - `src/components/memory/KnowledgeOverview.jsx:1427,1635-1636,1672`
  - `src/components/settings/ApiKeyCards.jsx:405,521`
  - `src/components/opportunity/CategoryChartsPanel.jsx:64`
- **P2: Heartbeat warn flood** — `src/lib/sync/sharedSync.js:49,157-164` warns every 30s on every failed tick. ~120 warnings/hour when worker is down.
- **P3: Telegram delivery failures invisible** — `src/mcp/services/telegramPollingService.ts:172` logs errors but no UI surface. The brief delivery ledger tracks state but Alerts UI does not surface failures.
- **P4: Memory-index sync silently warns** — `src/memory-index/syncQueue.ts:30`, `useMemoryIndex.ts:26`. Affects chat KB context but no user-visible indicator.
- **P5: localStorage quota exceeded swallowed** — `src/mcp/storage/localMCPStorage.ts:67`. MCP server configs lost on reload, no user notification.

### Claude Code execution — Error handling

```
Error visibility pass in FM-AI:

1. Replace catch {} with catch (err) { logError('label', err) }:
   - src/code-academy/lessonGenerator.js:185
   - src/code-academy/useCodeAcademy.js:122,169,173
   - src/components/memory/KnowledgeOverview.jsx:1427,1635-1636,1672
   - src/components/settings/ApiKeyCards.jsx:405,521
   - src/components/opportunity/CategoryChartsPanel.jsx:64
   Create src/lib/diagnostics/logError.js that:
   - console.error with prefix [label]
   - pushes to useStore.errorLog (cap 100 entries, ring buffer)
   - shows a non-blocking toast for severity:'high'

2. Exponential backoff in sharedSync.js:49,157-164:
   - Track consecutive failure count.
   - After 3 failures, double the interval up to 5 minutes.
   - Reset to 30s on first success.
   - Drop the per-tick console.warn; emit one console.warn per backoff escalation.

3. Surface Telegram delivery failures:
   - telegramDeliveryLedger.js — add a 'failures' record alongside 'telegram'.
   - On failure in telegramPollingService.ts:172, write to ledger.failures[briefId] = { ts, error }.
   - In src/views/Alerts.jsx BriefDeliveryPrefsPanel, show a "Delivery issues" section listing recent failures.

4. localStorage quota in localMCPStorage.ts:67:
   - Surface a toast: "Browser storage is full. MCP server config not saved permanently. Free up storage or remove unused servers."

5. Memory-index sync surface:
   - syncQueue.ts:30 — when sync fails > 3 times in a row, set useStore.memoryIndexStatus = 'degraded'. Show a small indicator in Memory.jsx topbar.
```

---

## 10. Security — NOT READY

### CRITICAL
- **SEC-1: Alpaca paper-trading credentials in plaintext localStorage** — `src/components/settings/ApiKeyCards.jsx:413`. `localStorage.setItem('fm_alpaca_paper_creds', JSON.stringify({ key, secret }))`. Any injected script or extension reads live trading credentials. Alpaca paper creds give order-placement access.

### HIGH
- **SEC-2: Cloudflare Worker CORS is `*`** — `cloudflare/shared-kb/worker.js:20`. With the HMAC secret in the client bundle (SEC-4), any origin can replay requests.
- **SEC-3: HMAC comparison uses `===`** — `cloudflare/shared-kb/worker.js:56`. Not constant-time. Timing side channel.
- **SEC-4: `VITE_SHARE_SECRET` in client bundle** — `src/lib/sync/sharedSync.js:12`. `VITE_*` vars are inlined at build time, readable from the packaged Electron app's JS. Anyone who opens the bundle can forge requests.

### MEDIUM
- **SEC-5: Electron IPC origin checks** — not verifiable from this repo; needs review in the Electron main process.
- **SEC-6: `.env.local` file present in repo directory** — confirm `.gitignore` excludes it and git history is clean.
- **SEC-7: `tmpfiles.org` relays user images without disclosure** — `daemon/src/media/imageUpload.ts`. See Video section.

### LOW
- **SEC-8: Worker rate-limit fails open** — `worker.js:78-80`. If `rate_buckets` table is missing, all requests pass.
- **SEC-9: No `dangerouslySetInnerHTML` usage** — XSS surface is low. Confirmed.

### Claude Code execution — Security

```
Security hardening in FM-AI. Order:

STEP 1 (CRITICAL) — Move Alpaca creds out of localStorage:
- src/components/settings/ApiKeyCards.jsx:413
- Replace localStorage.setItem('fm_alpaca_paper_creds', ...) with a daemon POST to /api/connections/alpaca-paper that writes to ~/.flowagent/connections.json (same pattern Higgsfield/ElevenLabs already use).
- src/lib/connectionsSync.js — add alpaca-paper sync.
- Migration: on app boot, if fm_alpaca_paper_creds exists in localStorage, POST it to the daemon then localStorage.removeItem.

STEP 2 (HIGH) — Move HMAC signing to the daemon:
- New daemon endpoint POST /api/share/sign: takes { method, path, body }, returns { ts, sig }.
- src/lib/sync/sharedSync.js — replace local HMAC sign with fetch('/api/daemon-proxy/share/sign', { ... }).
- Move VITE_SHARE_SECRET out of the Vite env; set SHARE_SECRET in daemon connections.json.

STEP 3 (HIGH) — Constant-time HMAC compare in Worker:
- cloudflare/shared-kb/worker.js:56
- Replace `return sig === expected` with crypto.subtle.verify or a manual constant-time byte compare. In Workers runtime, use:
  ```
  const a = hexToBytes(sig); const b = hexToBytes(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
  ```

STEP 4 (HIGH) — Lock Worker CORS:
- cloudflare/shared-kb/worker.js:20
- Replace `'Access-Control-Allow-Origin': '*'` with a hardcoded list of allowed origins read from a Worker secret APP_ORIGINS (comma-separated). For the Electron packaged app this is `'app://flowagent'` or similar; for dev `'http://localhost:5173'`.

STEP 5 (LOW) — Fail closed on rate-limit table missing:
- cloudflare/shared-kb/worker.js:78-80
- Replace `} catch { return true }` with `} catch (err) { console.error('[ratelimit] table missing or D1 error', err); return false }`.
- Run wrangler d1 migrations apply before deploying.

STEP 6 (MEDIUM) — Audit Electron main process IPC:
- Outside this repo; flag for review. Confirm every ipcMain.handle registers an origin check on event.senderFrame.url.

STEP 7 (MEDIUM) — .gitignore audit:
- Ensure .env.local, .env.*, connections.json, *.creds are gitignored.
- git log -- .env.local to confirm no historical commits leaked secrets. If they did, rotate.

STEP 8 (MEDIUM) — tmpfiles.org disclosure:
- See Video section step "Disclose tmpfiles.org usage".
```

---

## 11. Execution Order for Claude Code

Run sections in this order. Each block above can be copy-pasted as a separate Claude Code task.

| Order | Section | Why first |
|---|---|---|
| 1 | §10 Step 1 (Alpaca creds critical) | Active credentials in plaintext |
| 2 | §10 Step 3 + 4 (HMAC + CORS) | Network-facing hardening |
| 3 | §4 Notification dedupe | 1-line backend fix |
| 4 | §3 Telegram fixes (5 small) | 15-min total, fixes user-facing contradictions |
| 5 | §5 Money Flow ship | Largest user-facing fix; depends on nothing else |
| 6 | §6 Brand + UX sweep | Long-running but parallelizable; mechanical edits |
| 7 | §1 Flow.AI context wiring | Touches Chat.jsx; do after brand sweep settles |
| 8 | §9 Error handling | Wraps existing surfaces; safer late |
| 9 | §10 Step 2 (HMAC signing move) | Bigger refactor; needs daemon endpoint |
| 10 | §2 Humanize layer | New code; lowest risk to existing flows |
| 11 | §7 Video robustness | Requires R2 / Higgsfield asset upload research |
| 12 | §8 KB diagram labels | Cosmetic; do at the end |

---

## 12. Files referenced (one place)

```
src/App.jsx
src/views/Chat.jsx
src/views/FlowCreate.jsx
src/views/Alerts.jsx
src/views/Briefs.jsx
src/views/ContentDrafts.jsx
src/views/Discover.jsx
src/views/Document.jsx
src/views/SystemPanel.jsx
src/views/Sitemap.jsx
src/views/Workflows.jsx
src/views/VentureFlow.jsx
src/views/FlowTask.jsx
src/views/CodeAcademy.jsx
src/views/moneyFlow/MoneyTransactionsLanding.jsx
src/views/moneyFlow/MoneyGoalDetail.jsx
src/views/moneyFlow/MoneyFlowOnboardingV2.jsx
src/views/moneyFlow/MasterPlanView.jsx
src/views/moneyFlow/MoneyDebtLanding.jsx
src/views/moneyFlow/MoneyBudgetLanding.jsx
src/views/moneyFlow/MoneyInvestLanding.jsx
src/views/moneyFlow/MoneyExpensesLanding.jsx
src/views/moneyFlow/MoneyCalendarLanding.jsx
src/views/moneyFlow/MoneyPropertyLanding.jsx
src/views/money/cash/CashTransactions.jsx
src/views/money/cash/CashBudgets.jsx
src/views/money/cash/CashAccounts.jsx
src/views/money/cash/CashGoals.jsx
src/views/money/invest/InvestAccounts.jsx
src/views/money/invest/InvestEarnings.jsx
src/views/money/tax/TaxYearEnd.jsx
src/views/money/plan/*.jsx
src/views/money/property/FlowProperty.jsx
src/context/RouteContextProvider.jsx
src/components/flow/QuickChatLauncher.jsx
src/components/memory/ContextMap.jsx
src/components/memory/KnowledgeOverview.jsx
src/components/settings/ApiKeyCards.jsx
src/components/opportunity/CategoryChartsPanel.jsx
src/components/layout/LeftRail.jsx
src/components/ui/PageProgressBar.jsx
src/lib/chat/retrieve.js
src/lib/llm/ollama.js
src/lib/llm/ollamaConfig.js
src/lib/moneyFlow/moneyFlowSystemPrompt.js
src/lib/money/cashImport.js
src/lib/sync/sharedSync.js
src/lib/briefs/telegramDeliveryLedger.js
src/lib/briefs/briefTrigger.js
src/lib/mediaGeneration.js
src/lib/flowAI/flowAgentKnowledgeBase.js
src/flow-ai/services/agentLoopService.ts
src/flow-ai/services/retrievalService.ts
src/mcp/services/telegramAgent.ts
src/mcp/services/telegramBotResponder.ts
src/mcp/services/telegramPollingService.ts
src/mcp/services/telegramCommandRouter.ts
src/mcp/services/mcpExecutionService.ts
src/mcp/services/mcpToolRegistry.ts
src/mcp/storage/localMCPStorage.ts
src/memory-index/syncQueue.ts
src/memory-index/useMemoryIndex.ts
src/diagnostics/errorFixer.js
src/code-academy/lessonGenerator.js
src/code-academy/useCodeAcademy.js
src/notifications/...
src/store/useStore.js
src/index.css
daemon/src/notifications/notificationService.ts
daemon/src/notifications/db.ts
daemon/src/media/imageUpload.ts
daemon/src/media/providers/higgsfield.ts
daemon/src/media/mediaService.ts
cloudflare/shared-kb/worker.js
```

---

## 13. What NOT to do in this pass

- Do not attempt a V2→V3 Money Flow surface unification. Ship V2 as canonical with selective V3 redirects (Step 4 in §5).
- Do not touch the persona/Finny layer in the same PR as the context wiring; do them sequentially.
- Do not migrate Plaid in this pass; it is on a separate spec.
- Do not touch any FAAI branch; this entire review applies to FM-AI only.
- Do not override user's local files — Claude works in its own worktree as agreed.
