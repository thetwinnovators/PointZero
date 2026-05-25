# FlowAgent (FM-AI) — Deep Product-Quality Code Review

**Repo:** `thetwinnovators/FM-AI` (cloned `main` at audit time)
**Stack:** Vite + React 19 + react-router 7, Tailwind 4, Node daemon (separate process), Ollama + ElevenLabs + Whisper STT + Web Speech API
**Scope:** 467 JS/JSX files in `src/` (~88k LOC), `daemon/` Node service, 65 test files
**Reviewer hat:** senior staff engineer + skeptical first-time user

---

## 1. Executive Summary

FlowAgent has a strong skeleton — a thoughtful glass UI, lazy-loaded route chunks, idle-deferred background workers, a real notifications/daemon split, MCP-style tool plumbing, and a serious attempt at conversational voice. The product *feels* like a real desktop AI cockpit. But once you press on the trust surface — schedules, capability indicators, notifications, error paths — several things are illusions: the UI claims state the system can't honor, and a handful of features advertise themselves as "Active" without any check that they work in the current browser.

The highest-impact problems cluster in three areas:

1. **Schedule and workflow lifecycle are largely fiction.** Workflows cannot be created, edited, or deleted from the UI — they are a static array in code. The "scheduled" toggle on a workflow writes to `localStorage` only; the daemon (which is a separate process and cannot read browser storage) is never told. Users will set a schedule, close the tab, and nothing will ever run.
2. **Notification copy and dedup are inconsistent.** The "Task completed:" prefix is stripped only in the tray, so toasts leak the generic prefix. Unread polling has a fetch-then-list race that can re-toast just-read alerts. Token caching never invalidates, so a daemon restart silently 401s the app until a hard reload.
3. **Capability indicators lie.** "Mic transcription" and "Hotkey transcription" are badged **Active** unconditionally in the Ask Flow AI menu. Voice responses show an emerald "on" indicator even with no ElevenLabs key. Wake-word claims "desktop shell only" in code comments but `isWakeWordSupported()` returns `true` in any browser with SpeechRecognition.

Beyond that, there are smaller but real issues: a module-scope `setInterval` in `useStore.js` that leaks on HMR; a `DaemonOfflineBanner` that emits its own offline event through the daemon proxy it's reporting offline; a `/discover` route with no navigation entry; native `alert()` calls in two views despite a perfectly good `ConfirmProvider`; a hard-coded "JenoU / researcher" identity in `TopBar.jsx`; and a "Sources tracked: 1 · YouTube · v1.1 expands" KPI that is literally a hard-coded `1`.

None of these are unfixable. The codebase is well-organized enough that a focused two-week cleanup — schedule wiring, notification correctness, capability gating, dead-route hygiene — would move FlowAgent from "promising prototype with rough edges" to "polished, trustworthy AI surface." A phased plan is at the end.

---

## 2. Severity Rubric

- **Critical** — Feature lies to the user about state, silently fails, leaks resources unboundedly, or makes the product untrustworthy. Must fix before any external release.
- **High** — Real user-visible bug, broken flow, or misleading control. Workaround may exist but normal users will hit it.
- **Medium** — Polish, robustness, or correctness issue under specific conditions. Visible to careful users; can wait one cycle.
- **Low** — Code hygiene, minor a11y, dead code, console noise. No direct user impact today.

---

## 3. Findings By Area

### 3.1 UX Issues

#### F1. "Mic transcription" and "Hotkey transcription" badged **Active** unconditionally
- **Severity:** Critical
- **Why it matters:** The Ask Flow AI menu has a Voice submenu that lists two transcription modes with a green "Active" pill, regardless of whether `MediaRecorder` / `getUserMedia` / `SpeechRecognition` are actually available. On any browser without those APIs (or where the user denied mic permission), the user sees "Active" but clicking does nothing useful. This is exactly the "misleading capability indicators" the brief flagged.
- **Evidence:** `src/components/flow/QuickChatLauncher.jsx:822` and `:836` — both rows render `<span className="...emerald...">Active</span>` with no `if (speechSupported)` guard. The hook `useMicTranscription` does expose a `supported` boolean (renamed `speechSupported` on destructure at line 165), but it's not referenced in the badge logic.
- **Repro:** Open the launcher → Voice menu in Firefox without granting mic access, or in any browser with `MediaRecorder` blocked. Both rows still say "Active."
- **Recommended fix:** Read the capability flag and render three states: `Active` (supported + currently armed), `Available` (supported but off), `Unavailable — <reason>` (not supported). Wire the badge to `speechSupported && voiceTranscriptionEnabled`. Same change for hotkey (`speechSupported && hotkeyEnabled`).

#### F2. "Voice response" toggle shows emerald "on" without an ElevenLabs key
- **Severity:** High
- **Why it matters:** Settings → Voice responses can be toggled green even when no ElevenLabs API key is configured. An amber "set an API key" link appears below, but the toggle itself reads as enabled. New users will think TTS is working and then wonder why the AI never talks.
- **Evidence:** `src/components/layout/SettingsMenu.jsx:316` — toggle bound to `VOICE_CONFIG.enabled` only; the API key presence check is rendered as a separate helper line, not gated into the toggle's enabled state.
- **Repro:** Fresh install → open Settings → flip Voice responses. The toggle goes green even before adding a key.
- **Recommended fix:** Disable the toggle and dim it when no key is configured; show a helper "Add ElevenLabs key to enable" below the disabled toggle. Or, allow the toggle to flip but render the indicator state as "Off — missing key" until the key exists.

#### F3. Ask Flow AI launcher is a mic icon — text-first contract violated
- **Severity:** High
- **Why it matters:** The brief specifies a **text-first** corner chat. The launcher's primary affordance is `<Mic />` with the tooltip "Talk to FlowAgent" — voice is presented as the headline action, not text.
- **Evidence:** `src/components/flow/QuickChatLauncher.jsx:682` (icon + title).
- **Recommended fix:** Switch the primary launcher icon to a chat/message icon (`MessageSquare` or `Sparkles`). Move the mic to an inline affordance inside the open composer.

#### F4. Hard-coded "JenoU / researcher" identity in TopBar
- **Severity:** Medium
- **Why it matters:** Anyone running the app sees "JenoU · researcher" in the top bar — your dev placeholder shipped. Trust-killer on first impression.
- **Evidence:** `src/components/layout/TopBar.jsx:35-36` (UserBlock defaults).
- **Recommended fix:** Default to "You" / no role until a real profile is set; pull from a real settings store.

#### F5. "Sources tracked" KPI is hard-coded to `1`
- **Severity:** Medium
- **Why it matters:** The FlowAgent landing's KPI strip claims "Sources tracked: 1 · YouTube · v1.1 expands." That number doesn't come from the graph or store — it's a literal `1` in the JSX. Looks like real telemetry; isn't.
- **Evidence:** `src/views/FlowAgent.jsx:141` — `{ label: 'Sources tracked', value: 1, sub: 'YouTube · v1.1 expands', ... }`.
- **Recommended fix:** Compute from the actual set of distinct content sources in `content` + `userDocs`, or remove the KPI tile until there's a real source registry.

#### F6. Native `alert()` used for save-failure paths
- **Severity:** Medium
- **Why it matters:** The app has a proper `ConfirmProvider` and toast system, but error paths in Alerts settings and FlowTask still call `window.alert()`. Jarring, blocks the page, and inconsistent with the rest of the design language.
- **Evidence:** `src/views/Alerts.jsx:400`, `:605`; `src/views/FlowTask.jsx:67`, `:88`; `src/components/document/PasteDocumentModal.jsx:73`, `:87`; `src/components/flowtask/TaskDetail.jsx:89`.
- **Recommended fix:** Replace with toast or in-context error banners. `useToast` is already wired throughout.

#### F7. Toast container has no max-height
- **Severity:** Low
- **Why it matters:** Toasts use `max-w-sm` but no `max-h-*` cap. During a burst (e.g., a daemon-restart cascade or multiple workflows finishing), toasts will overflow vertically off-screen with no scroll affordance.
- **Evidence:** Toast container in `src/components/ui/` / notifications system.
- **Recommended fix:** Add a `max-h-[80vh] overflow-y-auto` to the toast stack container, and rate-limit to N=4 visible.

#### F8. Voice menu still surfaces "Voice response" (duplicate of Settings)
- **Severity:** Low
- **Why it matters:** "Voice response" appears both in `QuickChatLauncher` voice menu and in `SettingsMenu`. Two controls for one state always means one will lag — and users get confused about where to set it.
- **Evidence:** `QuickChatLauncher.jsx:841-867` and `SettingsMenu.jsx:316`.
- **Recommended fix:** Pick one home (recommend Settings). In the launcher, link to Settings or show a read-only indicator chip.

---

### 3.2 Functionality Bugs

#### F9. Workflow schedule toggle writes to localStorage only — daemon never knows
- **Severity:** Critical
- **Why it matters:** Toggling a workflow's schedule on flips a UI badge but doesn't enroll the job anywhere. The daemon is a separate Node process — it cannot read browser localStorage. The user will think they scheduled a recurring task; nothing will ever run.
- **Evidence:** `src/views/workflows/workflowStorage.js:50` — `toggleScheduleEnabled` writes `flowagent.workflows.schedule` to `localStorage` and returns. Nowhere is the daemon's schedule API (`/api/scheduler/*` or similar) called.
- **Repro:** Open Workflows → pick any → toggle schedule → close tab. No daemon registration occurs; no execution will fire.
- **Recommended fix:** Post the schedule (cron + workflowId + payload) to the daemon's scheduler endpoint on toggle-on, capture the returned `scheduleId`, and persist that ID locally so the toggle reflects daemon truth. On toggle-off, DELETE the daemon schedule. On app boot, reconcile localStorage against daemon's `GET /schedules` list to clean up zombies.

#### F10. "Task completed:" prefix leaks into toasts
- **Severity:** Critical
- **Why it matters:** The brief explicitly calls out the generic "Task completed" copy. The tray strips the prefix; toasts don't.
- **Evidence:** Stripping happens in `src/notifications/NotificationTray.jsx:63-67` (an `entityTitle` derivation). But `src/notifications/useNotifications.js:50` calls `showToast({ title: a.title })` using the raw daemon-supplied title, so toasts render "Task completed: My weekly digest" verbatim.
- **Repro:** Trigger any task that emits a completion alert with a non-empty entity title → toast appears with the prefix; tray shows the clean title. Inconsistent.
- **Recommended fix:** Lift the `entityTitle` helper to `src/notifications/format.js` and use it in **both** the tray and `useNotifications.showToast` call. Better: have the daemon emit the structured `{ verb, entityTitle, message }` and let the client format once.

#### F11. `_tokenCache` never invalidated on daemon 401
- **Severity:** Critical
- **Why it matters:** `notificationsApi.js` caches the daemon API token in a module-scope variable on first fetch. If the daemon restarts (issuing a new token), every subsequent request 401s silently and unread polling stops working — but the UI keeps polling at 5s intervals, and the user has no idea anything's wrong.
- **Evidence:** `src/notifications/notificationsApi.js:6` declares `_tokenCache` at module scope. No reset on 401.
- **Repro:** Boot app → restart daemon → notifications stop updating with no UI signal. Hard refresh restores.
- **Recommended fix:** On any 401 response, clear `_tokenCache` and retry once. If that retry also 401s, surface a "daemon authentication failed — please reload" banner via the existing `DaemonOfflineBanner` slot.

#### F12. `useStore.js:276` `setInterval` leaks across HMR
- **Severity:** High
- **Why it matters:** A module-scope `setInterval` runs forever and is never cleared. With Vite HMR, every store update creates a new interval while the old one keeps running, multiplying side effects (re-reads, re-renders) and slowly degrading dev experience. In prod it's one leak; in dev it's N leaks.
- **Evidence:** `src/store/useStore.js:276` — `setInterval(...)` at module top level with no `clearInterval` and no `import.meta.hot.dispose()` cleanup.
- **Recommended fix:** Move the timer into a `useEffect` inside a top-level provider, OR guard with `if (import.meta.hot) import.meta.hot.dispose(() => clearInterval(handle))`.

#### F13. `streamChat` errors swallowed silently in launcher
- **Severity:** High
- **Why it matters:** When the LLM stream fails (Ollama down, model not pulled, network blip), `QuickChatLauncher` catches the error and the user sees… nothing. No toast, no inline error, no retry affordance. The conversation just stops.
- **Evidence:** `src/components/flow/QuickChatLauncher.jsx:346` — `try { ... streamChat ... } catch (e) { /* nothing user-visible */ }`.
- **Recommended fix:** On catch, append an assistant-side error bubble: "I couldn't reach the model (Ollama unreachable). Check Settings → Models or try again." Add a Retry button on the bubble.

#### F14. Unread-count fetch and `listAlerts` race can re-toast read alerts
- **Severity:** High
- **Why it matters:** `useNotifications` fetches the unread count, compares to `prevUnreadRef`, and if higher, fetches the alert list and toasts the deltas. If the user marks all read **between** those two requests, the count is stale but the list returns the (just-read) items — they get toasted again.
- **Evidence:** `src/notifications/useNotifications.js:46-50`.
- **Recommended fix:** Single endpoint: have the daemon return `{ unreadCount, recentUnread: [...] }` in one shot. Or track the last-seen-id (max id of alerts the client has toasted) instead of count diffs; only toast items with `id > lastSeenId`.

#### F15. `DaemonOfflineBanner` emits its offline event through the daemon proxy
- **Severity:** Medium
- **Why it matters:** When the banner decides the daemon is offline, it tries to emit a `daemon_offline` notification by POSTing to `/api/daemon-proxy/notifications/emit` — i.e., through the proxy that's failing. The event is lost. Also: the banner doesn't render in the `degraded` state but does emit for it — silent UI gap.
- **Evidence:** `src/components/layout/DaemonOfflineBanner.jsx`.
- **Recommended fix:** Drop the emit-on-offline (it's a paradox). Show a non-dismissable banner for both `offline` and `degraded` states with explicit copy ("Daemon offline — local features only" vs "Daemon degraded — some background tasks delayed").

#### F16. Wake-word claims "desktop shell only" but reports supported in browsers
- **Severity:** Medium
- **Why it matters:** `voiceCapability.js` header comment says wake word is a desktop-shell-only feature, but `isWakeWordSupported()` returns true whenever `webkitSpeechRecognition` is present. In Chrome, the UI exposes a wake-word toggle that will silently fail to do the always-listening work the user expects (Web Speech recognition is one-shot/limited; not a wake-word).
- **Evidence:** `src/lib/voice/voiceCapability.js` — exported `isWakeWordSupported` does not check for desktop shell context.
- **Recommended fix:** Gate `isWakeWordSupported()` on a real platform check (e.g., `window.__FA_SHELL__ === 'desktop'` set by the Electron preload). Show "Available in desktop app" copy on the toggle when in a browser.

#### F17. `window.open(url, '_blank')` without `noopener,noreferrer`
- **Severity:** Low (security hygiene)
- **Why it matters:** External-target `_blank` without `noopener` lets the opened page reach back via `window.opener`. Most browsers default to `rel=noopener` for anchors now, but `window.open` is not always covered.
- **Evidence:** `src/components/chat/ChatMessage.jsx:212` (preview blob is fine — same origin, but the pattern is inconsistent with `views/Search.jsx` which does set `noopener,noreferrer`).
- **Recommended fix:** Standardize on `window.open(url, '_blank', 'noopener,noreferrer')` everywhere.

#### F18. `TODO` in chat context-panel wiring
- **Severity:** Low
- **Why it matters:** Chat's `MessageContextPanel` has a literal `views: {}, // TODO: wire useStore.views when available` — the "where did this answer come from" surface is missing the views dimension.
- **Evidence:** `src/views/Chat.jsx:1306`.
- **Recommended fix:** Either wire the views array or drop the key so the panel doesn't pretend to support an empty dimension.

---

### 3.3 Broken / Suspicious Flows

#### F19. Workflows have no create/edit/delete UI
- **Severity:** Critical
- **Why it matters:** The Workflows view is the centerpiece of an "agent platform" pitch — but workflows are a hard-coded `WORKFLOWS` array. Users can pin and enable; they can't *make* anything. The brief asks about "create, edit, test, publish flows" — none of those exist as user actions.
- **Evidence:** `src/views/workflows/workflowData.js` (static array); no `createWorkflow` / `updateWorkflow` / `deleteWorkflow` exports in `workflowStorage.js`; no editor view exists.
- **Repro:** Open `/workflows` → there is no "+ New workflow" affordance.
- **Recommended fix:** Either (a) be honest in copy — call the page "Built-in workflows" until an editor ships — or (b) ship a minimal editor: name, trigger (manual / cron / event), step list (tool + args), schedule, enable. Even a JSON editor is better than nothing if you want to ship fast.

#### F20. Workflow executions stored only in localStorage, capped at 50
- **Severity:** High
- **Why it matters:** Execution history (the audit trail of "what ran, when, did it succeed") is a `localStorage` array capped at 50 entries. Clearing browser data wipes the user's entire run log. Anything beyond the 50 most recent runs is gone forever. This isn't an audit log — it's a tooltip.
- **Evidence:** `src/views/workflows/executionStorage.js`.
- **Recommended fix:** Persist executions in the daemon (it's already the obvious owner of execution state). Keep localStorage as a 24h cache, source-of-truth is daemon. Expose `GET /executions?workflowId=…` with paging.

#### F21. `/discover` route exists but has no LeftRail link
- **Severity:** Medium
- **Why it matters:** `App.jsx:91` registers `/discover` → `Discover.jsx`, but `LeftRail.jsx` has no entry for it. The page is reachable only via deep-link or search — a buried route. Either it's meant to be promoted, or it's orphaned and should be removed.
- **Evidence:** `src/App.jsx:91` vs `src/components/layout/LeftRail.jsx` nav list.
- **Recommended fix:** Add to LeftRail if intentional; remove the route and `Discover.jsx` lazy import if not.

#### F22. `Briefs` lazy import is dead code
- **Severity:** Low
- **Why it matters:** `App.jsx:49` lazy-imports `Briefs` with the comment "now a tab inside Alerts." The `/briefs` route renders `<Alerts defaultTab="briefs">`, not `<Briefs>`. The `Briefs` symbol is imported but never rendered.
- **Evidence:** `src/App.jsx:49`; `src/views/Briefs.jsx` may still exist on disk.
- **Recommended fix:** Remove the unused import. If `Briefs.jsx` is unreachable, delete it (see Dead Code list).

#### F23. `views/Home.jsx` (244 LOC) has no route
- **Severity:** Low
- **Why it matters:** `Home.jsx` is a substantial component with no registration in `App.jsx`. Either dead or someone forgot to wire it.
- **Evidence:** `src/views/Home.jsx` not referenced in `App.jsx`; `/` and `/flow` both render `FlowAgent.jsx`.
- **Recommended fix:** Confirm with the team. If obsolete, delete. If intended as the landing, replace `FlowAgent` at `/`.

#### F24. `LeftRail` connection count is fetched once and never updates
- **Severity:** Medium
- **Why it matters:** The sidebar shows a connections badge based on a count fetched at mount. Adding a connection from inside `/connections` doesn't update the badge until the user reloads the app.
- **Evidence:** `src/components/layout/LeftRail.jsx:127-138`.
- **Recommended fix:** Subscribe to the connections store/selector instead of a one-shot fetch. Or listen for a `connections-changed` event the connections view dispatches on save.

---

### 3.4 Navigation / Broken Links

- **`/discover` orphaned** — see F21.
- **`/venture-scope` redirects** to `/venture-flow` (intentional from App.jsx; clean).
- **`/briefs` works** but uses the wrong import (Alerts vs unused Briefs — see F22).
- **No 404 fallback** — `App.jsx` does not register a `<Route path="*" element={<NotFound/>}>`. Mistyped or stale links land on a blank page within the layout.
- **External links in `ChatMessage`** sometimes drop `noopener,noreferrer` (F17).

**Recommended:** Add a `*` route that renders a friendly "Page not found — back to FlowAgent" view. Audit all `window.open` and `<a target="_blank">` for `rel=noopener noreferrer`.

---

### 3.5 Dead Code

| File | Status | Note |
|------|--------|------|
| `src/views/Home.jsx` | Suspicious dead | 244 LOC, no route reference. Confirm and delete. |
| `src/views/Briefs.jsx` (if present) | Dead | Replaced by `<Alerts defaultTab="briefs">`. Lazy import in App.jsx:49 also unused. |
| Lazy import of `Briefs` in `App.jsx:49` | Dead | Remove the import. |
| `pageRegistry.js` entries | Verify | Only consumed by `views/Sitemap.jsx`. Audit for entries pointing to removed routes. |
| `normalizeFlowAgentUrls` helper | Borderline | Single call site; either inline or keep — minor. |

**Recommended cleanup pass:** run `eslint-plugin-unused-imports` and a manual sweep of `views/`, `components/operator/`, `components/flow/` for leaf components with zero importers.

---

### 3.6 Accessibility

- **A1 — TopBar combobox missing `aria-controls`.** The search/topic combobox has no association between input and listbox. Severity: Medium.
- **A2 — Chat scroll container uses `onWheel={e.stopPropagation()}`.** Blocks page-level wheel forwarding; screen-magnifier and trackpad-overscroll behavior breaks. Severity: Medium. Fix: drop the stopPropagation; if the goal was preventing parent-scroll bleed, use `overscroll-behavior: contain` in CSS instead.
- **A3 — Voice / capability toggles are buttons but read as "on/off" without `aria-pressed`.** Severity: Low. Fix: add `role="switch" aria-checked={value}` (or simply `<input type="checkbox">` styled).
- **A4 — Toasts not announced.** No `role="status"` / `aria-live="polite"` on the toast container. Severity: Low.
- **A5 — `ConfirmDialog` focus trap not verified.** I didn't deep-read the dialog, but if it uses a portal it likely needs an explicit focus-trap (e.g., `focus-trap-react`) and initial-focus management. Severity: suspicious — verify.
- **A6 — Color-contrast on white-on-glass elements.** `text-white/30` and `text-white/40` are below WCAG AA for body text on the glass background in several places (`Alerts.jsx`, `TopBar.jsx`). Severity: Low.

---

### 3.7 Performance

- **P1 — Double daemon polling.** `LeftRail` polls `/api/launcher/status` every 8s; `useDaemonStatus` polls every 5s (1s when "fast"). Two consumers, two timers, duplicate traffic. Fix: one shared polling hook with subscriber fan-out.
- **P2 — Background unread poll has no `document.hidden` check.** `useNotifications.js:53` polls every 5s even when the tab is hidden. Wastes power, hits daemon. Fix: pause/resume on `visibilitychange`.
- **P3 — `useStore.js:276` interval leak** (also a Critical bug — see F12). Performance angle: every HMR cycle adds another live timer.
- **P4 — Chat.jsx is 1841 LOC.** A single component this size will rerender entire subtrees on any state change. Worth splitting into composer + message list + context panel + voice controls, each `memo`'d.
- **P5 — `VirtualList` already used in NotificationTray (good).** Apply the same treatment to `Chat` message list, `Alerts` list (currently appears non-virtualized), and `Documents`.
- **P6 — Suspense fallback is a thin loading bar.** No skeleton for the route shell, so chunks load with a blank glass panel. Fix: per-route lightweight skeleton.
- **P7 — `IngestionWorker`, `MemoryIndexUpdater`, `TelegramPollingWorker` properly deferred** with `requestIdleCallback`. Good pattern — keep it.

---

### 3.8 Architecture

**Strong points**
- Clear separation of `views/`, `components/`, `lib/`, `store/`, `notifications/`, `flow-ai/`, `mcp/`, `voice/`.
- Lazy-loaded route chunks via `React.lazy` with Suspense boundaries.
- Idle-deferred background workers (`requestIdleCallback`) — disciplined.
- Daemon is a real separate process with a token-protected API — right architecture for long-running tasks.
- `ConfirmProvider` + `ApprovalDialogProvider` pattern keeps confirmations consistent (where used).
- StrictMode enabled.

**Weak points**
- **Source-of-truth confusion between `localStorage` and daemon.** Workflows, schedules, execution history live in localStorage. The daemon is the right owner for all of these. localStorage should be a cache, not a database.
- **TypeScript devDep present, zero `.ts` files.** Pick a stance: either commit to TS for `lib/`, `notifications/`, `store/` (the high-correctness surfaces), or drop the dependency.
- **API token caching inconsistent.** `notificationsApi.js` caches; `systemApi.js` refetches per call. Pick one strategy and centralize in a `daemonClient.js`.
- **No central error boundary per route.** A single chunk-load failure or render throw will likely blank a route. Wrap each lazy route in an `ErrorBoundary` with a retry.
- **No telemetry / observability layer.** Console logs (35 instances) are the only signal. If you want to debug user reports, you need a thin client logger with ring-buffer + "copy diagnostics" affordance.

---

### 3.9 Copy / Naming

- **"Task completed" generic prefix** — flagged by the brief; see F10. Replace with verb-specific copy: "Digest delivered", "Workflow ran", "Document ingested".
- **`speechSupported` vs `supported` rename confusion** in `QuickChatLauncher` — see F1. Pick one name per concept (MediaRecorder support vs SpeechRecognition support) and stop aliasing.
- **"v1.1 expands"** in the Sources tracked sub-label — internal roadmap copy leaked into UI. Remove.
- **"Coming soon"** in `python-curriculum/LanguagePicker.jsx:36` and `PlaceholderModal.jsx:17` — fine to keep if there's a real plan; otherwise remove the surface.
- **"Talk to FlowAgent"** as the launcher tooltip — should be "Ask FlowAgent" given the text-first contract.
- **"Active" vs "Available" vs "Unavailable"** — settle on a three-state vocabulary for all capability indicators and use it consistently.

---

## 4. Top 10 Fixes (Prioritized)

| # | Fix | Severity | Effort |
|---|-----|----------|--------|
| 1 | Wire workflow schedule toggle to the daemon scheduler (create/delete schedule on toggle; reconcile on boot) — F9 | Critical | **Medium** |
| 2 | Lift "Task completed:" prefix stripping to a shared `formatAlert()` and use it in both tray and toasts — F10 | Critical | **Small** |
| 3 | Invalidate `_tokenCache` on 401 and retry once; surface auth-failed banner if retry fails — F11 | Critical | **Small** |
| 4 | Gate "Mic transcription" / "Hotkey transcription" Active badges on actual capability — F1 | Critical | **Small** |
| 5 | Move `useStore.js:276` interval into a provider effect with HMR dispose — F12 | High | **Small** |
| 6 | Ship a minimal workflow create/edit form (name + cron + steps + enable) — F19 | Critical | **Large** |
| 7 | Move workflow execution history to daemon-owned storage; localStorage as cache only — F20 | High | **Medium** |
| 8 | Surface streamChat errors with assistant-side error bubble + Retry — F13 | High | **Small** |
| 9 | Replace `prevUnreadRef` diff with `lastSeenId` to fix re-toast race — F14 | High | **Small** |
| 10 | Pause unread polling when `document.hidden`; consolidate `LeftRail` and `useDaemonStatus` polling — P1/P2 | High | **Small** |

---

## 5. Dead Code List

- `src/views/Home.jsx` — 244 LOC, no route. **Verify then delete.**
- `Briefs` lazy import in `src/App.jsx:49` — unused. **Delete the import.**
- `src/views/Briefs.jsx` (if present) — replaced by `Alerts` tab. **Delete if no other importers.**
- Helper `normalizeFlowAgentUrls` — single call-site; inline candidate. **Inline or keep — minor.**
- Verify `pageRegistry.js` entries against current `App.jsx` routes — stale entries likely.
- Audit `components/operator/` and `components/flow/` for leaf components with zero importers (suspect candidates given the breadth of UI experimentation).

---

## 6. Broken / Suspicious Flows

| Flow | State | Notes |
|------|-------|-------|
| Workflow → Schedule toggle | **Broken** | F9 — localStorage only; daemon never notified. |
| Workflow → Create new | **Missing** | F19 — no UI exists. |
| Workflow → Edit existing | **Missing** | F19. |
| Workflow → Delete | **Missing** | F19. |
| Workflow → Execution history beyond 50 | **Broken** | F20 — capped + browser-local. |
| Ask Flow AI → Voice menu → Mic transcription | **Suspicious** | F1 — Active badge doesn't reflect capability; clicking on unsupported browser may silently fail. |
| Ask Flow AI → streamChat error path | **Broken** | F13 — silently dies. |
| Settings → Voice responses (no key) | **Misleading** | F2 — toggle reads green; TTS won't work. |
| Wake-word in browser | **Misleading** | F16 — UI says available, runtime says one-shot speech recognition. |
| Notifications → toast vs tray copy | **Inconsistent** | F10 — prefix leaks to toasts. |
| Notifications → after daemon restart | **Broken silently** | F11 — token cache stale. |
| Notifications → unread polling race | **Suspicious** | F14 — race window can re-toast. |
| LeftRail → connection count after adding connection | **Broken** | F24 — count fetched once. |
| Daemon offline banner → emit-on-offline | **Broken (paradox)** | F15 — event goes through the offline proxy. |
| Daemon `degraded` state | **No UI** | F15 — banner hidden but events emit. |
| TopBar → identity ("JenoU / researcher") | **Broken (placeholder)** | F4. |
| FlowAgent KPI "Sources tracked: 1" | **Misleading** | F5 — hard-coded. |
| `/discover` link from sidebar | **Missing** | F21 — orphaned route. |
| 404 page | **Missing** | Section 3.4 — no catch-all. |
| Native `alert()` save failures | **Inconsistent** | F6. |

---

## 7. 4-Phase Cleanup Plan

### Phase 1 — Stop Lying (Week 1)
Goal: every indicator in the UI reflects reality.
- F1 — Gate transcription Active badges on `speechSupported` + arming.
- F2 — Disable Voice responses toggle without ElevenLabs key.
- F4 — Remove "JenoU / researcher" defaults.
- F5 — Compute or remove "Sources tracked" KPI.
- F10 — Centralize alert formatting; strip "Task completed:" everywhere.
- F16 — Properly gate wake-word on shell context.
- F22 — Remove dead Briefs lazy import.

**Outcome:** No more misleading capability indicators. No more placeholder data leaks. Notification copy consistent between toast and tray.

### Phase 2 — Make the Backbone Honest (Week 2)
Goal: scheduling, error paths, and daemon I/O work the way the UI promises.
- F9 — Wire workflow schedule toggle to daemon scheduler.
- F11 — Token cache invalidation on 401.
- F12 — Fix `useStore.js:276` interval leak.
- F13 — Show streamChat errors to the user.
- F14 — Replace unread-poll diff with `lastSeenId`.
- F15 — Fix daemon-offline emit paradox; render banner for `degraded`.
- F24 — Reactive connection-count badge.
- P1, P2 — Consolidate polling; pause on `document.hidden`.

**Outcome:** Schedule toggle actually schedules. Errors are visible. No stealth resource leaks. Daemon-restart recovers gracefully.

### Phase 3 — Build the Missing Surface (Weeks 3-4)
Goal: deliver the workflow lifecycle the app pretends to have.
- F19 — Workflow create/edit/delete UI (start with a JSON-ish editor if needed; iterate to a step builder).
- F20 — Move execution history to daemon storage.
- Add 404 catch-all route.
- F21 — Resolve `/discover` (promote or remove).
- F23 — Resolve `Home.jsx` (wire or delete).
- F6 — Replace remaining `alert()` calls with toast/inline errors.
- Add ErrorBoundary per lazy route.

**Outcome:** Workflows are a real product surface. No dead-end routes. No native `alert()` jolts.

### Phase 4 — Quality + Trust (Weeks 5-6)
Goal: production-grade polish, observability, and a11y.
- F3 — Reframe launcher icon and tooltip to text-first.
- F7, F8 — Toast container max-height; resolve duplicate voice toggles.
- F17 — Standardize `noopener,noreferrer` on `window.open`.
- F18 — Wire or remove the `views` TODO in chat context panel.
- A1-A6 — Accessibility pass (combobox ARIA, scroll behavior, switch roles, focus trap verification, contrast).
- P4 — Split `Chat.jsx`; memoize sub-trees.
- P5 — Virtualize Alerts and Documents lists.
- P6 — Route-shell skeletons.
- Decide on TypeScript; either migrate `lib/`, `store/`, `notifications/` or remove the devDep.
- Add a thin client logger with ring-buffer + "copy diagnostics" affordance.

**Outcome:** FlowAgent looks and behaves like a polished pro tool. Performance is metrics-grade. A11y meets a reasonable bar. You can debug user reports from telemetry, not screenshots.

---

## Appendix — Files Audited

- `src/App.jsx` (full)
- `src/components/layout/{LeftRail, TopBar, SettingsMenu, DaemonOfflineBanner}.jsx` (full)
- `src/components/flow/QuickChatLauncher.jsx` (full)
- `src/notifications/` (all)
- `src/lib/voice/` (all)
- `src/hooks/useDaemonStatus.js`, `useMicTranscription.js`, `useWakeWord.js`
- `src/views/Workflows.jsx`, `views/workflows/workflowStorage.js`, `workflowData.js`, `executionStorage.js`, `workflowExecutor.js` (head), `ScheduledTab.jsx`
- `src/lib/systemApi.js`
- `src/views/Chat.jsx` (head + key handlers)
- `src/views/Alerts.jsx` (head + channels save path)
- `src/views/FlowAgent.jsx` (full top + KPIs)
- `src/views/FlowCreate.jsx` (head)
- `src/components/ui/ConfirmProvider.jsx` (full)
- Repo-wide grep sweeps for: TODO/FIXME, console.*, alert(), window.open, hard-coded identifiers, setInterval.
