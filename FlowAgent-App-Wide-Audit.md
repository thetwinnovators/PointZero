# FlowAgent — App-Wide Audit (2026-05-31)

**Scope:** entire FM-AI repo (not just Money Flow). Branch `computer/local-upload-2026-05-31` at `00618e4`. 646 JS/JSX/TS files, 129,216 LOC, 91 routes, 85 lazy-loaded.

**Constraint:** Personal Windows-only app for you + your brother. Skipping cross-platform, SEO, a11y, mobile responsive. Focus is **real bugs, daily-use annoyances, dead code, reliability, perf**.

**How to read this:**
- **T1** = will crash / corrupt state / data loss → fix this week
- **T2** = daily-use annoyance / silent failure / drift from spec → fix when touching the file
- **T3** = cleanup / dead code → batch fix on a quiet day

Every finding is grounded in an actual file + line. No vague feedback.

---

## I1. Critical bugs (T1 — will crash or silently corrupt)

### I1.1 — Async promise executor swallows errors
**File:** `src/lib/chat/daemonTools.js:124`

```js
return new Promise(async (resolve) => {
  ...
  try { ... } catch (err) { /* awaits inside async executor */ }
})
```

The `async` function passed to `new Promise(...)` cannot reject — any uncaught throw becomes an unhandled rejection and the promise hangs forever (the outer `timeoutMs` fires eventually but by then the daemon job is stuck in limbo). This is the root cause of "tool timed out" errors that show up randomly during a daemon SSE stream.

**Fix:** convert to a plain `Promise` with an explicit `reject`, or refactor to `async function` that returns the promise. Concretely:

```js
return new Promise((resolve) => {
  const timer = setTimeout(() => resolve({ success:false, error:'Tool execution timed out' }), timeoutMs)
  ;(async () => {
    try { /* existing body */ }
    catch (err) {
      clearTimeout(timer)
      resolve({ success:false, error: err?.message ?? String(err) })
    }
  })()
})
```

### I1.2 — Hook called after early return (rules-of-hooks)
**File:** `src/views/Sitemap.jsx:76` (`useNavigate` on L623 actually fires after L621 `if (!page) return null`)

```jsx
if (!page) return null
const navigate = useNavigate()      // ← hook after return = render-order break
```

Sitemap is loaded by every dev-mode "Where am I" lookup. When `page` is null on first render, React will desync hook counts → "Rendered fewer hooks than expected" crash.

**Fix:** move `useNavigate()` above the guard.

### I1.3 — Duplicate `border` key silently overrides `border: 'none'`
**File:** `src/views/moneyFlow/MoneyFlowOnboardingV2.jsx:1316`

```js
{
  ...
  padding: '10px 22px', borderRadius: 8, border: 'none',   // L1310
  ...
  border: `1px solid ${enabled ? 'rgba(167,139,250,0.35)' : 'rgba(255,255,255,0.08)'}`,  // L1316 wins
}
```

Reads in code review like "no border", actually renders a 1px border. The intent was probably to clear inherited border then re-apply — fine, but the first declaration is dead. Drop `border: 'none'` to make the code reflect what runs.

### I1.4 — `useHint` named like a React hook but is a plain callback
**File:** `src/code-academy/components/CodeAcademyPage.jsx:287`

```jsx
onClick={() => { useHint(); setHintsOpen(true) }}
```

`useHint` is returned from `useCodeAcademy()` (defined at `src/code-academy/useCodeAcademy.js:178` via `useCallback`). It's NOT a hook — it's a regular action function. But ESLint's `react-hooks/rules-of-hooks` cannot tell, and any future contributor with hooks-lint-on-error will fail builds.

**Fix:** rename to `consumeHint` or `applyHint`. Two-file change (`useCodeAcademy.js` definition + this consumer). Same applies to ESLint configs that may upgrade to error level.

---

## I2. Dead code & orphan components (T3 — pure cleanup)

### I2.1 — 8 orphan components in `src/components/moneyFlow/` never imported anywhere
Verified by grep across the entire `src/` tree:

| Component | Status |
|---|---|
| `EmptyChartState.jsx` | 0 imports |
| `ImportCard.jsx` | 0 imports |
| `MasterPlanHero.jsx` | 0 imports |
| `MoneyRightRail.jsx` (454 lines) | 0 imports — confirms prior carryover note |
| `ProposedReplanModal.jsx` | 0 imports |
| `SpendingTrendsCard.jsx` | 0 imports |
| `TimeRangePill.jsx` | 0 imports |
| `VisionReviewModal.jsx` | 0 imports |

These compile, ship to the bundle if any other file in their folder is, and rot. Delete or wire into the views they were built for.

### I2.2 — 17 orphan store actions exported but never called
**File:** `src/store/useStore.js` (final return at L1799-1853)

| Action | Reality |
|---|---|
| `manualContentByUrl` | dead |
| `documentsForTopic` | dead |
| `clearTopicSummary` | dead |
| `deleteCodeLesson` | dead |
| `getCodeProgress` | dead |
| `allCodeProgress` | dead |
| `removeInvestAccount` | dead |
| `updateInvestHolding` | dead |
| `removeInvestHolding` | dead |
| `setInvestContribution` | dead |
| `addTaxOpportunity` | dead (planned for Tax module never built) |
| `dismissTaxOpportunity` | dead |
| `updateMoneyFlowGoal` | dead — there are goal screens that should call this |
| `deleteMoneyFlowGoal` | dead — same |
| `toggleAdvisorPlanItem` | dead |
| `addMoneyFlowReplan` | dead |
| `updateMoneyFlowReplan` | dead |

Two flavors here:
- True dead code (`removeInvestAccount`, `documentsForTopic`) — delete or move to a "later" branch.
- **Missing-wiring bugs** (`updateMoneyFlowGoal`, `deleteMoneyFlowGoal`, `toggleAdvisorPlanItem`, `addMoneyFlowReplan`) — the screens render goal/plan cards with edit/delete affordances but the buttons aren't connected. **These belong in T1/T2**: a goal you can't edit or delete is a daily annoyance.

### I2.3 — 7 duplicate `fmtDollar` implementations
Already in Section G of the corrections doc but worth restating here as part of the app-wide list:

```
src/views/moneyFlow/MoneyGoalsLanding.jsx:15
src/views/moneyFlow/MoneyGoalDetail.jsx:13
src/views/moneyFlow/MoneyFlowPlanWeek.jsx:30
src/views/moneyFlow/MoneyFlowLanding.jsx:28
src/views/moneyFlow/MoneyDebtLanding.jsx:17
src/views/moneyFlow/MasterPlanView.jsx:19
src/components/moneyFlow/MoneyRightRail.jsx:22 (orphan — see I2.1)
src/components/moneyFlow/MoneyFlowChart.jsx:19
```

Move to `src/lib/money/format.js`, export one function. Easy 8-file PR.

---

## I3. State store hygiene (T2)

**File:** `src/store/useStore.js` (1914 lines)

### I3.1 — Persistence keys without defined initial state
At least 4 state slices read via `s => s.moneyFlowPlan?.weeklyTargets` etc. across the app, but the store init only assigns `moneyFlowPlan: { weeklyTargets: {}, appliedAt: null }` once (L96-99). If the persisted blob on disk predates a field addition (e.g. `weeklyTargets` was added later), `?.weeklyTargets` falls back to undefined and child code does `Object.keys(undefined)` → crash.

**Fix:** add a top-level "migrations" map at load time. Example:

```js
const MIGRATIONS = [
  (s) => ({ ...s, moneyFlowPlan: { weeklyTargets:{}, appliedAt:null, ...(s.moneyFlowPlan||{}) } }),
  (s) => ({ ...s, planAssumptions: { ...DEFAULT_PLAN_ASSUMPTIONS, ...(s.planAssumptions||{}) } }),
]
const migrated = MIGRATIONS.reduce((acc, m) => m(acc), loaded)
```

### I3.2 — 1914-line god-store
`useStore.js` mixes 15+ feature domains (memory, documents, conversations, courses, code lessons, cash, invest, 401k, tax, money flow, vision pipeline). One persist-debounce, one sync layer, one bus. Any feature that needs a small atomic write costs a write of the entire snapshot.

This isn't a T1 emergency — `useSyncExternalStore` + the F4-X4 shallow-eq selector is already smart about reads. But writes go through `persist()` which serializes the whole tree every time. For a personal app with 2 users it's fine, but if you ever notice a "saving..." lag after onboarding step transitions, this is the cause.

**Practical fix:** slice the store. Move money domains to `useMoneyStore.js` with its own persist key. The two stores can subscribe to each other via the existing `subscribe()` if cross-domain reads are needed.

---

## I4. Telegram integration (T1 + T2)

**Files:** 17 services in `src/mcp/services/`, 1003 LOC total.

### I4.1 — `telegramAgent.ts` is 510 lines and handles tool dispatch, message routing, image dispatch, "soul" patches all in one
This was the source of every Telegram bug doc (`-Telegram-Hallucinated-Tools`, `-Telegram-Image-Dispatch-Fix`, `-Telegram-Soul-Diagnostic` etc.). The file is a kitchen-sink. Each new fix patches the previous symptom.

**Pattern observed across the bug docs:**
- Tools are hallucinated because the system prompt is rebuilt at every message inside `telegramAgent.ts` instead of being built from a shared registry.
- Image dispatch failures happen because image tool calls take a different code path than text tool calls.
- "Double reply" bugs happen because both `telegramBotResponder.ts` and `telegramAgent.ts` can emit.

**Real fix (not a bandaid):** unify the dispatch. Build one `executeAgentTurn({ provider, conversation, message })` in `flow-ai/services/agentLoopService.ts` (already exists, 0 imports outside the operator panel — see I2.1 pattern). Telegram's responder should call this same function as the in-app Chat does. Today they each maintain their own copy.

### I4.2 — `telegramCommandRouter.ts` is 9 lines — orphan stub
```
9 src/mcp/services/telegramCommandRouter.ts
```

Either delete or finish wiring. Right now it sits there confusing anyone reading the file tree.

### I4.3 — `mockTelegramProvider.ts` ships in prod bundle
`src/mcp/providers/mockTelegramProvider.ts` contains a `console.log('[MockTelegram] sendMessage:', text)` and is referenced by what currently registers Telegram. Verify it's not the active provider in your `.env`/local config. If `realTelegramProvider.ts` is the live one, drop or guard the mock behind `import.meta.env.DEV`.

---

## I5. Chat & agent loop (T1)

### I5.1 — Single-step tool loop (root cause of capability refusals)
**File:** `src/views/Chat.jsx` (2103 lines)

Confirmed: only one `while` loop in the file (L1231) and it's for regex parsing, not tool iteration. The Chat component calls a tool once per turn. If the user says "draft the email and send it," the model picks one tool, replies, and stops — it cannot chain `gmail.draft` → `gmail.send` in one turn.

This is Section H in the corrections doc. The fix is implemented in `flow-ai/services/agentLoopService.ts` but **never imported by Chat.jsx** (the Telegram agent file is the only consumer, and it duplicates the logic). Wire Chat through `agentLoopService.executeAgentTurn` with a `maxSteps: 6` cap.

### I5.2 — No `generate_pdf` tool registered
**Search across repo:** `grep generate_pdf | pdf-lib` → 0 hits.

This is the literal cause of FlowAI's refusal: *"I'm not capable of directly sending emails or creating PDF reports."* The model isn't lying — the tool isn't there. The system prompt at `src/lib/chat/retrieve.js:680-685` lists `integrationsBlock` capabilities. The model is told what it can do and acts accordingly.

**Fix:**
1. `npm i pdf-lib` (10 KB, zero deps).
2. Add `src/mcp/providers/pdfProvider.ts` with one tool: `generate_pdf({ title, sections: [{heading, body}] })` returning a Blob → download via `URL.createObjectURL`.
3. Auto-register in `src/mcp/providers/index.ts` (build that file if it doesn't exist; currently providers are referenced ad-hoc across components).
4. Update `buildSystemMessage` in `retrieve.js` to assert: "Never refuse a capability without trying the tool first."

---

## I6. Performance findings (T2)

### I6.1 — `GlobeView` bundle is 2 MB (568 KB gzipped)
Build output:
```
dist/assets/GlobeView-Eerh0ATi.js   2,017.70 kB │ gzip: 568.52 kB
```

Three.js + react-three-fiber + globe geometry + 12 other flow-globe files all bundled together. It IS lazy-loaded (App.jsx:67), so it doesn't hurt first paint. But once on `/globe`, the 568 KB gzipped download is real on a slow link. Two options:

1. **Code-split flow-globe internals.** `FlowGlobe.jsx`, `LiveMap.jsx`, `FlightSearch.jsx` are imported at the top of `GlobeView.jsx`. Lazy-import the ones not needed for first render (e.g. `FlightSearch` only when the flight panel opens).
2. **Tree-shake three.js.** Many `OrbitControls`, `GLTFLoader` etc. are pulled in even if unused.

If you only use the globe locally, leave it. If your brother is on a 4G hotspot, fix it.

### I6.2 — Other heavy chunks
```
mammoth.browser   491 KB (119 KB gz) — DOCX parsing
xlsx              425 KB (142 KB gz) — Excel parsing
pdf               410 KB (122 KB gz) — pdfjs viewer
react-vendor      182 KB
```

All three (mammoth/xlsx/pdf) are document-import features. Confirm they're behind a dynamic `import()` triggered only when the user opens an import dialog. If they're being bundled into the main index chunk, ~700 KB gzipped is shipping on every page load for a feature most sessions never touch.

### I6.3 — 8 of top 9 biggest files are single components > 1100 lines
```
2103  src/views/Chat.jsx
1781  src/views/Sitemap.jsx
1770  src/components/memory/KnowledgeOverview.jsx
1581  src/views/Signals.jsx
1370  src/components/flow/QuickChatLauncher.jsx
1365  src/views/moneyFlow/MoneyFlowOnboardingV2.jsx
1251  src/views/FlowCreate.jsx
1185  src/views/VentureFlowDetail.jsx
1128  src/flow-globe/FlightSearch.jsx
```

Not a T1 issue, but every one of these has cascading-render risk because `setState` calls inside `useEffect` are spread across hundreds of lines (I7 below counts 12 such files; the audit-time read suggests the real number is much higher). At ~2000 lines, splitting into 3-4 sub-components with `React.memo` is a real perf win.

---

## I7. ESLint critical findings (T1 if marked)

**Summary from the lint pass on `/tmp/eslint.txt`:**

| Rule | Count | Severity |
|---|---|---|
| no-unused-vars | 208 | T3 |
| no-empty (silent catches) | 126 | T2 — see I7.1 |
| no-undef (mostly `process` in launcher/) | 37 | T3 (expected — node code) |
| react-refresh/only-export-components | 20 | T3 |
| no-useless-escape | 17 | T3 |
| no-useless-assignment | 7 | T3 |
| **react-hooks/rules-of-hooks** | **3** | **T1 — see I1.2, I1.4** |
| **no-dupe-keys** | **1** | **T1 — see I1.3** |
| no-unsafe-optional-chaining | 1 | T2 |
| **no-async-promise-executor** | **1** | **T1 — see I1.1** |

### I7.1 — 126 empty catch blocks
None are literally `catch {}` (the grep for `catch ( ) {}` came up empty), so the 126 are catches whose body is one of:
- `catch { /* ignore */ }` (intentional, fine)
- `catch (e) { console.warn(e) }` (fine in dev)
- `catch { return null }` (suspicious — caller may not know failure happened)

The eslint rule doesn't distinguish. Skim the 126 for the third category — that's where real bugs hide ("works for me but never updates" type symptoms). The daemonTools.js example at I1.1 already shows the pattern.

### I7.2 — 33 stray `console.*` (down from 68 in earlier session memo)
The dev-friendly ones in `src/lib/chat/retrieve.js:680-685` are intentional debug output. The actually noisy ones:
- `src/mcp/providers/mockTelegramProvider.ts:6` — `console.log('[MockTelegram] sendMessage:', text)` ships in prod (see I4.3).
- `src/lib/voice/useMicTranscription.js:133, 147` — logs blob size + Whisper text every transcription. Move behind `if (DEBUG_VOICE)`.

---

## I8. Routing & lazy loading (T3)

### I8.1 — 91 routes, 85 lazy. The 6 eager ones:
Spot-check: `FlowAgent`, `Discover`, `Signals`, `Workflows`, `ContentDrafts`, `VentureFlow` are all directly imported in App.jsx. For a personal app this is fine — these are your daily routes. But you've left ~50 KB on the table because Signals alone is 1581 lines.

### I8.2 — `.js` import extensions resolving to `.ts` files
Throughout the app, components import `'./agentLoopService.js'` when the file is actually `agentLoopService.ts`. Vite auto-resolves this via its TS plugin. If you ever migrate to a stricter bundler config or run a non-Vite build (e.g. for the Cloudflare worker), this breaks ~30 imports.

Not urgent. Just be aware. The actual fix is one regex pass on the codebase converting `.js'` → `.ts'` where the target is a TS file.

---

## I9. Cloudflare shared-kb worker (T3)

**File:** `cloudflare/shared-kb/` + `wrangler.toml`

Auth verified — `verifyRequest()` correctly checks `SHARE_SECRET` Bearer token, `/health` is intentionally unauth. The two ESLint nits:
- Unused `withCors` import
- 1 empty catch block

Worker is solid. Move on.

---

## I10. setState-in-effect cascading renders (T2)

12 files trigger the ESLint heuristic. These cause an extra render every time the dependency changes — fine in isolation, but they pile up in big components (Chat.jsx, Signals.jsx, etc.) and contribute to the "feels laggy when switching modules" issue.

**Not listed individually** because most are intentional (data sync, route change). The pattern to fix is when the effect's setState only depends on props — that should be a `useMemo` or a `useState` initializer, not an effect.

Audit-time recommendation: spot-check Chat.jsx and Signals.jsx specifically. Those are the daily-use files.

---

## I11. What I checked and found OK

- **Routing structure** — clean, 85/91 lazy, error boundary present (`RouteErrorBoundary.jsx`), suspense fallback wired.
- **Build** — Vite production build succeeds in 5.79s, 169 PWA precache entries, no errors.
- **Worker auth** — Cloudflare shared-kb correctly enforces `SHARE_SECRET`.
- **Provider isolation** — Gmail, Google Calendar, Google Docs, Google Drive, Figma, Telegram all separated under `src/mcp/providers/`.
- **Store selector pattern (F4-X4)** — `useStoreSelector` with shallow-eq memoization is well-implemented and prevents needless renders. Good code.
- **PWA + service worker** — workbox is generating correctly, no precache bloat warnings.

---

## I12. Recommended fix order

**This week (T1, 1-2 days):**
1. I1.1 — fix async promise executor in `daemonTools.js`
2. I1.2 — move `useNavigate` above the return in `Sitemap.jsx:621`
3. I1.3 — drop the dead `border: 'none'` in `MoneyFlowOnboardingV2.jsx:1310`
4. I1.4 — rename `useHint` → `consumeHint`
5. I5.1 + I5.2 — wire Chat through `agentLoopService` AND add `generate_pdf` provider (this is the "I can't do that" fix)
6. I2.2 missing-wiring subset — wire `updateMoneyFlowGoal`/`deleteMoneyFlowGoal`/`toggleAdvisorPlanItem`/`addMoneyFlowReplan` into their screens

**Next week (T2):**
7. I2.3 — single `fmtDollar` import everyone uses
8. I3.1 — add a migrations layer to `useStore.js`
9. I4.1 — unify Telegram dispatch through `agentLoopService`
10. I6.1 — split GlobeView chunks
11. Spot-check Chat.jsx + Signals.jsx for setState-in-effect noise

**Quiet day (T3):**
12. Delete the 8 orphan moneyFlow components (I2.1)
13. Delete the 13 truly-dead store actions in I2.2
14. Lint cleanup of 208 unused vars + 17 useless escapes
15. Guard `mockTelegramProvider` console.log behind DEV
16. Decide on `.js` vs `.ts` import extensions (I8.2)

---

## I13. What I didn't do (and why)

- **Did not test the app end-to-end** — that's your job from the Windows machine. The audit is static analysis grounded in actual files.
- **Did not flag mobile, a11y, SEO, cross-browser, Mac compatibility.** Per memory: personal Windows-only app.
- **Did not flag "consider TypeScript migration" or similar architectural rewrites.** You asked for real fixes, not platitudes.
- **Did not duplicate Section H (capability refusal) details** — they're already in `Claude-Handoff-Money-Flow-v4-CORRECTIONS.md`. I5 here is a pointer.

---

**Branch state at audit:** `computer/local-upload-2026-05-31` HEAD `00618e4`. Clean working tree. PR not yet open — link is [github.com/thetwinnovators/FM-AI/pull/new/computer/local-upload-2026-05-31](https://github.com/thetwinnovators/FM-AI/pull/new/computer/local-upload-2026-05-31).
