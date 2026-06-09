# FlowAgent Post-Merge Code Review

**Date:** 2026-06-04 23:25 EDT
**Repo:** `thetwinnovators/FM-AI` master
**Diff reviewed:** `7277216..8e87e5d` — 244 files, +19,763 / −28,862 (net cleanup)
**Merge commit:** "Flow Trade SMC agent + Buffer/Higgsfield execution + Money Flow v2 polish"

## Status against the prior audit

| # | Prior finding | Status | Evidence |
|---|---|---|---|
| 1 | Alpaca paper creds in localStorage | **STILL OPEN** | `src/diagnostics/connectionHealthCheck.js:80`, `src/lib/connectionsSync.js:24`, `src/views/SystemPanel.jsx:358` (`ApiKeyCards.jsx` was removed but the key persists elsewhere) |
| 2 | Worker HMAC uses `===` compare | **STILL OPEN** | `cloudflare/shared-kb/worker.js:50` — `return sig === expected` |
| 3 | Worker CORS `*` | **STILL OPEN** | `cloudflare/shared-kb/worker.js:20` and new `cloudflare/plaid/worker.js:24` both `'*'` |
| 4 | `VITE_SHARE_SECRET` in client bundle | **STILL OPEN** | unchanged |
| 5 | Daemon `dedupeKey` null for sourceId-less events | **STILL OPEN** | `daemon/src/notifications/notificationService.ts:535` unchanged |
| 6 | `generate_video` → image model | **STILL OPEN** | `src/mcp/services/telegramAgent.ts:445` `if (task === 'generate_video') { await doGenerateImage(...) }` |
| 7 | Stale CAPABILITY LIMITS prompt | **STILL OPEN** | `src/mcp/services/telegramBotResponder.ts:117–135` — block intact, still claims you can't generate images / search flights |
| 8 | `telegramCommandRouter.ts` dead stub | **CLOSED** | File deleted |
| 9 | `usePublishFocus` zero callers | **CLOSED** | Now wired in `ContentDrafts.jsx:81`, `Document.jsx:40`, `FlowTask.jsx:37`, `Memory.jsx:56`, `Topic.jsx`, and more |
| 10 | `views: {}` hardcoded empty | **PARTIAL** | `views: {}` literal no longer present in QuickChatLauncher — but no evidence the live store value is being passed in either. Needs a deeper check next pass. |
| 11 | No model auto-switch cascade | **STILL OPEN** | `ollamaConfig.js:54` still defaults to `llama3.2:3b`; `pickBetterOllamaModel` only referenced from tests |
| 12 | No `WHATS_NEW` knowledge block | **STILL OPEN** | grep `WHATS_NEW` in `src/lib/flowAI/` returns nothing |
| 13 | Persona / Finny humanize layer | **CLOSED** | `src/lib/flowAI/finnyCatchphrases.js`, `finnyComposer.js`, `composeReply.js` all exist with 50 locked catchphrases and slot picker |
| 14 | Emoji `⚠️` in error bubble | **STILL OPEN** | `QuickChatLauncher.jsx:499` — line moved (was 389), text unchanged |
| 15 | Money Flow V1 vs V2 surface confusion | **CLOSED** | V1 lazy imports removed; `App.jsx:80` comment confirms "V1 views removed in the V1→V2 cutover — V2 is canonical"; `/money-flow/transactions` now routes to `MoneyTransactionsV2` |
| 16 | `MoneyTransactionsLanding` import button no onClick | **CLOSED** | File no longer exists; replaced by `src/views/moneyFlow/v2/MoneyTransactions.jsx` (475 lines, fully rebuilt) |
| 17 | KB context diagram labels | unverified this pass | (deferred) |
| 18 | 12+ blanket `catch {}` blocks | unverified this pass | (deferred) |
| 19 | tmpfiles.org single-point dependency | unverified this pass | (deferred) |

**Score: 4 closed, 1 partial, 8 still open, 6 deferred.**

## New surfaces shipped this merge

- `cloudflare/plaid/worker.js` + `cloudflare/plaid/wrangler.toml` — Plaid worker. Same HMAC scheme as shared-kb. READ-ONLY (no transfer/payment endpoints, as spec requires). Tokens stored in KV server-side, never in client. ✓ Matches §0 of the V2 spec.
- `src/views/moneyFlow/v2/*` (17 files) — full V2 surface: `MoneyShell`, `MoneyDashboardV2`, `MoneyAccounts`, `MoneyTransactions`, `MoneyExpenses`, `MoneyPayroll`, `MoneyGoals`, `MoneyGoalDetailV2`, `Money401k`, `MoneyTax`, `MoneyProperty`, `MoneySettings`, `MoneyInvestments`, `MoneyFinancePlan`, `MoneyOnboarding`, `MoneyBusinessOnboarding`, `FoundationDemo`.
- `src/flow-trade/` — Flow Trade Smart-Money-Concepts agent: `FlowTradeChat`, `SignalCard`, `SignalDetailModal`, `SignalFeed`, `RiskDashboard`, `StockChart`, `WatchlistPanel`, `useDailyStockReport`, `useFlowTradeSSE`.
- `src/lib/flowAI/finnyCatchphrases.js` + `finnyComposer.js` + `composeReply.js` — Finny persona layer.
- `src/lib/money/plaidClient.js` — Plaid client wrapper used by V2 views (`isPlaidConfigured`, `getPlaidAccounts`, `getPlaidCache`, `getPlaidTransactions`, `getNetWorthMoM`, `getNetWorthSeries`, `syncPlaid`).
- `.money` CSS class is now Roboto Mono (`src/index.css:7-8`) — closes the brand violation.

## What's still broken

### CRITICAL — do tonight

**1. Alpaca paper creds still in plaintext localStorage.**
`ApiKeyCards.jsx` was removed but the storage key wasn't. Three files still read/write it:
- `src/diagnostics/connectionHealthCheck.js:80` — `localStorage.getItem('fm_alpaca_paper_creds')`
- `src/lib/connectionsSync.js:24` — listed in sync key array
- `src/views/SystemPanel.jsx:358` — comment confirms "Alpaca lives daemon-side + localStorage"

The intent was to move it daemon-side. Half-done. Any new code reading `fm_alpaca_paper_creds` is a regression.

```
Claude Code:
1. Grep src/ for all references to 'fm_alpaca_paper_creds' and any other localStorage key that holds a secret (Higgsfield key, ElevenLabs key, OpenAI key). Treat each one as a leak.
2. Move every one to daemon-side connections.json. Add a one-time migration on app boot: if the localStorage key exists, POST it to daemon then localStorage.removeItem.
3. src/lib/connectionsSync.js:24 — remove 'fm_alpaca_paper_creds' from any sync-out list that goes to the cloud.
```

**2. Telegram `generate_video` still silently sends an image.**
`telegramAgent.ts:445`:
```ts
if (task === 'generate_video') { await doGenerateImage(slots, output, chatId); return '' }
```
User asks for a video, gets an image. No error.

```
Claude Code:
src/mcp/services/telegramAgent.ts:445 — replace with:
if (task === 'generate_video') {
  await sendTelegramText(chatId, "Video generation from Telegram isn't wired yet. I can generate an image instead, or use FlowCreate in the app.")
  return ''
}
```

**3. Stale Telegram CAPABILITY LIMITS prompt still tells the model it can't do things it CAN do.**
`telegramBotResponder.ts:117–135` still claims the bot can't generate images, search flights, or run code. The agent has been doing all three since the Telegram-Hallucination patches landed.

```
Claude Code:
src/mcp/services/telegramBotResponder.ts:117–135 — delete the CAPABILITY LIMITS enumeration. Replace with a single line:
"If I misunderstood, rephrase more explicitly (e.g. 'generate an image of a UFO' or 'find cheapest flight ATL to MCO June 1')."
```

### HIGH — this week

**4. Cloudflare Workers: HMAC `===` + CORS `*`.**
Both `shared-kb/worker.js` and the new `plaid/worker.js` use the same vulnerable pattern. Plaid carries higher stakes — institution + account metadata.

```
Claude Code:
Both workers (cloudflare/shared-kb/worker.js:20,50 and cloudflare/plaid/worker.js:24,~50):

A. Constant-time compare:
const a = hexToBytes(sig), b = hexToBytes(expected)
if (a.length !== b.length) return false
let diff = 0
for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
return diff === 0

B. Lock CORS: read an APP_ORIGINS Worker secret (comma-separated), reject anything not in the list. For Electron the packaged app sends Origin: app://flowagent or null; for dev http://localhost:5173.

Test both workers end-to-end: /health, /sync (plaid), /push+/pull (shared-kb).
```

**5. `VITE_SHARE_SECRET` still in client bundle (now also relevant for Plaid worker since same HMAC scheme).**
Move signing into the daemon. New endpoint `POST /api/share/sign` returns `{ ts, sig }` for the requested method+path+body. Client never sees the secret.

```
Claude Code:
1. daemon: add POST /api/share/sign and POST /api/plaid/sign endpoints (or one shared endpoint /api/worker/sign with a 'service' param). Reads SHARE_SECRET / PLAID_SECRET from connections.json.
2. src/lib/sync/sharedSync.js — replace local HMAC sign with fetch('/api/daemon-proxy/worker/sign', { service: 'share', method, path, body }).
3. src/lib/money/plaidClient.js — same pattern for Plaid calls.
4. Remove VITE_SHARE_SECRET / VITE_PLAID_SECRET from any .env files. Confirm Vite build does not warn about missing var.
```

**6. Daemon dedupeKey fallback still missing.**
`daemon/src/notifications/notificationService.ts:535` — when `payload.sourceId` is absent, `dedupeKey` is `null` and the DB unique index does not protect against `null`. Same one-line fix as before:

```
Claude Code:
const dedupeKey = payload.sourceId
  ? `${payload.eventType}:${payload.sourceType ?? 'unknown'}:${payload.sourceId}`
  : `${payload.eventType}:${Math.floor((payload.occurredAt ?? Date.now()) / 60_000)}`
```

**7. No `WHATS_NEW` block — the actual screenshot bug.**
The Flow.AI chat saying "I don't have any information about what's new in Flow Agent" still has no fix. Persona layer landed but the knowledge block didn't.

```
Claude Code:
1. src/lib/flowAI/flowAgentKnowledgeBase.js — add:
   export const WHATS_NEW = `RECENT FLOWAGENT UPDATES (last 30 days):
   - Money Flow V2 shipped: 17 new views including transactions, accounts, goals, tax, property
   - Plaid integration (read-only): bank balances + transactions via Cloudflare worker
   - Flow Trade SMC agent: Smart Money Concepts signals + risk dashboard
   - Buffer/Higgsfield execution path for media generation
   - Telegram hallucinated-tools patches (Hallucination-L1)
   - Daily digest dedupe via persistent ledger (navigator.locks)
   - Finny persona layer (50 locked catchphrases, opener+closer slots)
   - usePublishFocus wired in 5 views for chat context awareness
   - .money class moved to Roboto Mono (brand compliance)
   - V1 Money Flow surface removed (V2 is canonical at /money-flow)`
2. In buildProductKnowledgeBlock(rc): append `\n\n${WHATS_NEW}` before the return.
3. Keep under 800 tokens.
4. After this lands, ask Flow.AI "What's new in Flow Agent?" from the floating chat — it should now answer with dated bullets.
```

**8. Model auto-switch still manual.**
`pickBetterOllamaModel` exists but is only called from tests. Default is still `llama3.2:3b`. The qwen2.5:7b-instruct → llama3.1:8b → llama3.2:3b cascade from the spec is unimplemented.

```
Claude Code:
1. src/lib/llm/ollamaConfig.js:54 — change default model to 'qwen2.5:7b-instruct' with a fallback to 'llama3.2:3b' if the preferred model is not in /api/tags.
2. On app boot: query /api/tags, pick the highest-ranked installed model (qwen2.5:7b-instruct > llama3.1:8b > llama3.2:3b), persist to localStorage.fm_ollama_default_model, set OLLAMA_CONFIG.model.
3. src/flow-ai/services/agentLoopService.ts ~line 194-216 (JSON parse failure path): on parsed === null at step 0, call pickBetterOllamaModel(). If it returns a different model, retry chatJson with the override once.
4. src/lib/llm/ollama.js chatJson() — accept an optional `model` parameter (currently ignores it).
5. If qwen2.5:7b-instruct is missing, toast: "For higher-quality chat answers, run `ollama pull qwen2.5:7b-instruct` in your terminal."
```

**9. Emoji `⚠️` in QuickChatLauncher error bubble (brand rule).**
`QuickChatLauncher.jsx:499`. Same fix as before — replace with `[error]` prefix, render as Lucide `AlertTriangle` in ChatMessage.

### MEDIUM — backlog

**10. Live `views` object into QuickChatLauncher buildSystemMessage.** No literal `views: {}` anymore but no evidence the real store value flows through either. Need a 10-line check next pass to confirm.

**11. Emojis elsewhere in production UI** — these are brand violations:
- `src/components/briefs/BriefModal.jsx:305` — `📰 🧠`
- `src/components/briefs/BriefsDropdown.jsx:73` — `📰 🧠`
- `src/lib/telegram.js:45,115` — `📰 🧠 📊` in outbound Telegram messages
- `src/mcp/services/telegramAgent.ts:169-178` — `🎬 📊 🔍` in clarification prompts
- `src/components/flow/QuickChatLauncher.jsx:499` — `⚠️` in error bubble

Telegram outbound emojis are arguably OK if you want the bot to feel chat-native — but the Briefs UI ones are not (brand rule = no emojis in the app).

```
Claude Code:
Brand sweep — replace these emojis with Lucide icons:
- src/components/briefs/BriefModal.jsx:305 → Newspaper / Brain components
- src/components/briefs/BriefsDropdown.jsx:73 → same
- src/components/flow/QuickChatLauncher.jsx:499 → AlertTriangle in ChatMessage renderer

Leave src/lib/telegram.js and src/mcp/services/telegramAgent.ts emojis IF you want the bot to feel chat-native, otherwise sweep them too.
```

**12. Amber/yellow/orange Tailwind classes still: 166 matches across src/.**
Big mechanical sweep. Same recommendation as the prior audit's §6 — replace with teal (`#2dd4bf`) and rose (`#f87171`). Worth tackling in one PR.

**13. Horizontal progress bars still present in V2 Money Flow.**
You said "no horizontal progress bars, use round graphs instead" — but the new V2 still ships them. The good news: they're stacked allocation bars (Liquid/Locked/Debts split), not single linear progress meters, so they're closer to spec than the V1 ones. Worth deciding case-by-case:
- `MoneyAccounts.jsx:268-289` — Liquid/Locked/Debts split. Could be a ring with 3 slices.
- `MoneyBusinessOnboarding.jsx:521-530` — Income vs Expenses vs Profit. Could be a ring or 3 stat tiles.
- `MoneyOnboarding.jsx:436-445` — same pattern.

```
Claude Code:
Convert the three horizontal allocation bars in V2 Money Flow to ring (donut) charts using a small Recharts <PieChart> or your existing ScoreRing component extended to multi-segment:
- src/views/moneyFlow/v2/MoneyAccounts.jsx:268-289
- src/views/moneyFlow/v2/MoneyBusinessOnboarding.jsx:521-530
- src/views/moneyFlow/v2/MoneyOnboarding.jsx:436-445
```

### LOW — deferred to next session

- KB context diagram label accuracy (`ContextMap.jsx` Tool Agents "Phase 3" claim)
- Blanket `catch {}` audit (12+ from prior review — couldn't tell which the merge fixed)
- tmpfiles.org I2V upload single-point dependency
- Optional cleanup: delete `/chat` and `/chat/:id` routes since the canonical chat is QuickChatLauncher in floating/side mode

## What I'd actually do tonight

**Wave 1 — under 60 min, ship-ready:**
1. Telegram `generate_video` redirect (5 min)
2. Telegram CAPABILITY LIMITS rewrite (5 min)
3. Daemon dedupeKey fallback (5 min)
4. `WHATS_NEW` knowledge block (20 min — kills the screenshot bug)
5. `⚠️` emoji removal in QuickChatLauncher (5 min)

**Wave 2 — 2-3 hrs:**
6. Alpaca creds + any other localStorage secrets → daemon (refactor with migration)
7. Both Workers: constant-time HMAC + locked CORS

**Wave 3 — bigger session:**
8. Model auto-switch + qwen2.5:7b-instruct default
9. Brand sweep (amber/yellow/orange + remaining emojis)
10. Horizontal allocation bars → rings in V2 Money Flow

**Then defer or schedule:**
- HMAC signing moved daemon-side (Wave 4)
- KB diagram labels, catch{} audit, tmpfiles.org fallback (LOW backlog)
- Money Flow V2 deeper audit on the actual `/money-flow` rendering (need branch access if there are local edits beyond master)

## Files referenced

```
cloudflare/plaid/worker.js
cloudflare/plaid/wrangler.toml
cloudflare/shared-kb/worker.js
daemon/src/notifications/notificationService.ts
src/App.jsx
src/components/briefs/BriefModal.jsx
src/components/briefs/BriefsDropdown.jsx
src/components/flow/QuickChatLauncher.jsx
src/diagnostics/connectionHealthCheck.js
src/diagnostics/errorFixer.js
src/flow-ai/services/agentLoopService.ts
src/flow-trade/...
src/index.css
src/lib/connectionsSync.js
src/lib/flowAI/composeReply.js
src/lib/flowAI/finnyCatchphrases.js
src/lib/flowAI/finnyComposer.js
src/lib/flowAI/flowAgentKnowledgeBase.js
src/lib/llm/ollama.js
src/lib/llm/ollamaConfig.js
src/lib/money/plaidClient.js
src/lib/sync/sharedSync.js
src/lib/telegram.js
src/mcp/services/telegramAgent.ts
src/mcp/services/telegramBotResponder.ts
src/views/SystemPanel.jsx
src/views/moneyFlow/v2/MoneyAccounts.jsx
src/views/moneyFlow/v2/MoneyBusinessOnboarding.jsx
src/views/moneyFlow/v2/MoneyOnboarding.jsx
```
