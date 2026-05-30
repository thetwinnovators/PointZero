# FlowAgent · Remove Yesterday Feature

**Date:** 2026-05-29
**Trigger:** "lets update money and remove the Yesterday feature. It has no value."
**Repo:** thetwinnovators/FM-AI master @ `45c2e27`
**Scope:** Full removal of the `/yesterday` route, the global header clock-icon button, and all knowledge-base references that point Flow AI at it. Surgical, no bandaids.

## Why this is being killed

The Yesterday view at `src/views/Yesterday.jsx` is a 236-line timeline component that re-reads three local stores (`getExecutions()`, `getDrafts()`, raw `flowagent.v1`), filters them to a 24-hour window, and renders a list grouped by entry type. The intent was a daily catch-up surface. In practice it duplicates what Briefs already does (Morning news + change digest), competes with Alerts for header real estate, and adds a top-bar button most users never touch. No other view depends on it.

The header bar currently looks like this (`TopBar.jsx:449-472`):

```
[search]    [🕐 → /yesterday]    [UserBlock]    [🔔 NotificationBell]    [⚙ Settings]
```

The clock icon is the cheapest casualty. Briefs and Notifications already cover "what happened recently." Killing the clock + route reclaims a slot for something with actual value (candidate: a Money Flow This Week pill, deferred).

## Files to change

Seven files. All grounded.

| # | File | Action |
|---|---|---|
| 1 | `src/components/layout/TopBar.jsx` | Delete the Clock button block at lines 450-457. Remove `Clock` from the `lucide-react` import on line 1 if no other usage remains in this file. |
| 2 | `src/App.jsx` | Delete the `Yesterday` lazy import on line 75. Delete the `<Route path="/yesterday" ...>` on line 190. |
| 3 | `src/views/Yesterday.jsx` | Delete the file. 236 lines gone. |
| 4 | `src/lib/flowAI/viewRegistry.js` | Delete the entry at line 29 matching `^\/yesterday$`. |
| 5 | `src/lib/flowAI/flowAgentKnowledgeBase.js` | Delete the full `{ key: 'yesterday', ... }` entry at lines 396-409. Remove `'Yesterday brief (changes overnight)'` from the Briefs `capabilities` array on line 385. Remove `'yesterday'` from the Briefs `related` array on line 390. |
| 6 | `src/lib/flowAI/__tests__/viewRegistry.test.js` | Remove `'/yesterday'` from the route list on line 16. |
| 7 | `src/components/briefs/BriefsDropdown.jsx`, `BriefModal.jsx`, `src/views/Briefs.jsx` | **Leave alone.** Their `'Yesterday'` strings are relative-time labels for briefs that ran 1 day ago, not the feature. Out of scope. |

## Concrete diffs

### 1. `src/components/layout/TopBar.jsx`

Lines 1, 449-472. Remove `Clock` from the import line only if it has no other usage. Check first:

```bash
grep -n "Clock" src/components/layout/TopBar.jsx
```

If line 456 is the only usage, drop `Clock` from the import. If there are others, keep the import.

```diff
       <div className="flex items-center gap-3">
-        <button
-          onClick={() => navigate('/yesterday')}
-          className="btn p-2"
-          title="Yesterday's activity"
-          aria-label="Yesterday"
-        >
-          <Clock size={15} />
-        </button>
         <UserBlock />
           <NotificationBell
           onOpenBrief={(brief) => setActiveBrief(brief)}
           onViewAllBriefs={() => navigate('/briefs')}
         />
```

### 2. `src/App.jsx`

```diff
-const Yesterday              = lazy(() => import('./views/Yesterday.jsx'))
```

```diff
-          <Route path="/yesterday"                     element={<Yesterday />} />
```

### 3. `src/views/Yesterday.jsx`

Delete the file:

```bash
rm src/views/Yesterday.jsx
```

### 4. `src/lib/flowAI/viewRegistry.js` line 29

```diff
-  { match: /^\/yesterday$/, key: 'yesterday', name: 'Yesterday Brief', purpose: 'Daily catch-up of what changed in your knowledge graph overnight.' },
```

### 5. `src/lib/flowAI/flowAgentKnowledgeBase.js`

Two surgical edits. Lines 383-387 (Briefs capabilities array):

```diff
     capabilities: [
       'Morning news brief',
-      'Yesterday brief (changes overnight)',
       'Scheduled digest customization',
     ],
```

Line 390 (Briefs related array):

```diff
-    related: ['yesterday', 'signals', 'chat'],
+    related: ['signals', 'chat'],
```

Lines 396-409 (the entire `'yesterday'` entry):

```diff
-  {
-    key: 'yesterday',
-    name: 'Yesterday Brief',
-    category: 'intelligence',
-    status: 'production',
-    purpose: "Catch-up view of what changed in the user's knowledge graph and signals since yesterday.",
-    location: { route: '/yesterday', leftRailLabel: null },
-    capabilities: ['Diff of new signals, new topics, new saves', 'Suggested actions'],
-    inputs: ['Signal stream', 'Topic activity'],
-    outputs: ['Yesterday summary'],
-    related: ['briefs', 'signals'],
-    limitations: [],
-    cost: 'free',
-  },
```

### 6. `src/lib/flowAI/__tests__/viewRegistry.test.js` line 16

```diff
-  '/alerts', '/yesterday',
+  '/alerts',
```

## Smoke test after change

```bash
npm run build           # Should succeed. No "Cannot find module ./views/Yesterday.jsx"
npm test viewRegistry   # Should pass.
npm run dev             # Open the app. Header clock icon should be gone.
                        # Manually visit http://localhost:5173/yesterday → 404 or fallback route.
```

If the app has a 404 catch-all, `/yesterday` should land on it cleanly. If it does not, no remediation needed since the link is gone from every visible surface.

## What I'm NOT touching

- `BriefsDropdown.jsx:15`, `BriefModal.jsx:281`, `Briefs.jsx:16` keep `'Yesterday'` as a timeago label. That's not the feature, it's a string for "this brief ran 1 day ago."
- `src/lib/search/queryIntent.js:58` keeps `'yesterday'` in `FRESHNESS_TERMS`. That's a freshness keyword for search ranking, unrelated.
- `docs/superpowers/plans/2026-05-07-flow-ai-briefing-hub.md` is a planning doc. Out of scope unless you ask.

## Estimated effort

15 minutes. Two find-and-replaces, one file delete, one test edit, one build. The change is mechanical because there are no cross-cutting dependencies. Yesterday was already an island.

## Followup that becomes possible

The header bar now has an open slot where the Clock used to be. Candidates for what goes there next:

1. **Money Flow This Week pill.** Shows `$leftToSpend / $weeklyDiscretionary` with a sparkline; click → `/money-flow`. Highest information density per pixel.
2. **Active workflows badge.** Pulsing dot + count when workflows are running, click to scroll the run log.
3. **Nothing.** Empty space is fine. The right-side cluster is dense enough.

Pick when you want, not part of this removal.
