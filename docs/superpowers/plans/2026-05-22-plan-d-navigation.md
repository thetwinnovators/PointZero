# Plan D: Navigation — URL-Persisted State + Critical Data First

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make navigating between pages and back feel instant. Active tab and filter state persists in the URL so back/forward work correctly and direct links land on the right content. Heavy pages render their shell immediately and fetch secondary data after first paint.

**Architecture:** React Router's `useSearchParams` replaces local `useState` for tab/filter state in `FlowTask`, `Alerts`, and similar views. Each view reads its initial state from the URL on mount and writes URL changes on user interaction. Route-level lazy loading is **already implemented** in `App.jsx` — no changes needed there.

**Tech Stack:** React Router 6 (`useSearchParams`), React 18

---

## File Map

| Action | File | What changes |
|--------|------|--------------|
| Modify | `src/views/FlowTask.jsx` | Active tab → URL `?tab=inbox` |
| Modify | `src/views/Alerts.jsx` | Active tab → URL `?tab=alerts` |
| Modify | `src/components/flowtask/TaskInbox.jsx` | Remove internal tab state; accept `tab` + `onTabChange` props |
| Modify | `src/views/FlowTask.jsx` | Fetch task list for default tab on mount; defer secondary panels |

---

### Task 1: Persist active tab in URL for `FlowTask` view

**Files:**
- Modify: `src/views/FlowTask.jsx`
- Modify: `src/components/flowtask/TaskInbox.jsx`

Currently the active tab in `TaskInbox` is managed with `useState('all')` inside the component. When the user navigates away and back, the tab resets to 'all'. With URL persistence, the tab survives navigation and direct links work.

- [ ] **Step 1: Read the current tab state in `FlowTask.jsx` and `TaskInbox.jsx`**

```bash
grep -n "useState\|activeTab\|setActiveTab\|tab" src/views/FlowTask.jsx src/components/flowtask/TaskInbox.jsx | head -30
```

Note where tab state lives. If it is inside `TaskInbox`, it needs to move up to `FlowTask`.

- [ ] **Step 2: Write the test (URL tab state round-trip)**

```javascript
// src/views/__tests__/FlowTask.url-state.test.jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, it, expect } from 'vitest'

// Minimal smoke test: clicking a tab changes the URL search param
// This test verifies the contract, not the full component tree.
describe('FlowTask URL tab persistence', () => {
  it('reads initial tab from URL search param', () => {
    // We test the hook directly since the full view needs daemon data.
    // Use a simple harness component.
    function Harness() {
      const [params] = useSearchParams()
      return <div data-testid="tab">{params.get('tab') ?? 'all'}</div>
    }
    const { getByTestId } = render(
      <MemoryRouter initialEntries={['/flow-task?tab=completed']}>
        <Routes>
          <Route path="/flow-task" element={<Harness />} />
        </Routes>
      </MemoryRouter>
    )
    expect(getByTestId('tab').textContent).toBe('completed')
  })
})
```

Add import at the top: `import { useSearchParams } from 'react-router-dom'`

- [ ] **Step 3: Run the test to verify it passes (it tests `useSearchParams`, not our code yet)**

```bash
npx vitest run src/views/__tests__/FlowTask.url-state.test.jsx --reporter=verbose
```

Expected: PASS — this confirms the test harness works. The real work is in Step 4.

- [ ] **Step 4: Move tab state to URL in `FlowTask.jsx`**

In `src/views/FlowTask.jsx`, find where the component imports React Router and add:

```javascript
import { useSearchParams } from 'react-router-dom'
```

Find the tab `useState` (likely `const [activeTab, setActiveTab] = useState('all')` or similar). Replace with:

```javascript
const [searchParams, setSearchParams] = useSearchParams()
const activeTab = searchParams.get('tab') ?? 'all'
const setActiveTab = (tab) =>
  setSearchParams((prev) => { const next = new URLSearchParams(prev); next.set('tab', tab); return next }, { replace: true })
```

Pass `tab={activeTab}` and `onTabChange={setActiveTab}` as props to `TaskInbox` (if tab state currently lives in `TaskInbox`).

- [ ] **Step 5: Update `TaskInbox.jsx` to accept controlled tab props**

If `TaskInbox` manages its own tab `useState`, change it to accept props:

```jsx
// BEFORE:
function TaskInbox({ tasks, ... }) {
  const [activeTab, setActiveTab] = useState('all')
  ...
}

// AFTER:
function TaskInbox({ tasks, tab = 'all', onTabChange, ... }) {
  // Use tab/onTabChange directly; remove the useState
  ...
}
```

Replace all `activeTab` references with `tab` and `setActiveTab(x)` calls with `onTabChange?.(x)`.

- [ ] **Step 6: Verify in the browser**

```bash
npm run dev
```

Navigate to `/flow-task`. Click the "Completed" tab. The URL should update to `/flow-task?tab=completed`. Navigate away (e.g. to `/chat`), then click Back. The tab should restore to "Completed" automatically.

- [ ] **Step 7: Commit**

```bash
git add src/views/FlowTask.jsx src/components/flowtask/TaskInbox.jsx
git commit -m "ux(nav): persist active FlowTask tab in URL search param"
```

---

### Task 2: Persist active tab in URL for `Alerts` view

**Files:**
- Modify: `src/views/Alerts.jsx`

Same pattern as Task 1, applied to `Alerts.jsx`.

- [ ] **Step 1: Read `Alerts.jsx` tab state**

```bash
grep -n "useState\|activeTab\|setTab\|tab" src/views/Alerts.jsx | head -20
```

Note the tab state variable name and where tabs are rendered.

- [ ] **Step 2: Replace `useState` with `useSearchParams`**

Add `useSearchParams` import from `react-router-dom`. Apply the same replacement as Task 1 Step 4. The default tab in `Alerts` is likely `'alerts'` or `'briefs'` — keep whatever the existing default is.

```javascript
const [searchParams, setSearchParams] = useSearchParams()
const activeTab = searchParams.get('tab') ?? 'alerts'  // use the existing default
const setActiveTab = (tab) =>
  setSearchParams((prev) => { const next = new URLSearchParams(prev); next.set('tab', tab); return next }, { replace: true })
```

- [ ] **Step 3: Verify in the browser**

Click between Alerts tabs. URL should update. Back navigation should restore tab. No regressions in the notification tray.

- [ ] **Step 4: Commit**

```bash
git add src/views/Alerts.jsx
git commit -m "ux(nav): persist active Alerts tab in URL search param"
```

---

### Task 3: Critical-data-first loading in `FlowTask.jsx`

**Files:**
- Modify: `src/views/FlowTask.jsx`

Currently `FlowTask` may fetch all needed data in parallel before showing anything, causing the page to appear blank for 300–500ms while data loads. The fix: render the shell (header, tabs, filter bar) immediately, fetch the active tab's first page first, and defer any secondary panels (calendar, detail drawer, counts).

- [ ] **Step 1: Read the data-fetching logic in `FlowTask.jsx`**

```bash
grep -n "useEffect\|fetch\|api\|svc\|useState" src/views/FlowTask.jsx | head -40
```

Identify: (a) how the task list is fetched, (b) whether the shell renders before data arrives, (c) whether secondary panels (calendar, task counts) are fetched eagerly.

- [ ] **Step 2: Ensure the shell renders immediately**

If `FlowTask` returns `null` or a full-page spinner while loading, change it to render the shell immediately with a skeleton state. Example pattern:

```jsx
// BEFORE (blank until data):
if (loading && !tasks.length) return <LoadingSpinner />

// AFTER (shell always shows; list shows skeleton):
return (
  <div className="flex flex-col h-full">
    <PageHeader title="Flow Tasks" />
    <TaskTabBar tab={activeTab} onTabChange={setActiveTab} />
    {loading && !tasks.length
      ? <TaskListSkeleton />  // simple gray placeholder rows
      : <TaskInbox tasks={tasks} tab={activeTab} onTabChange={setActiveTab} ... />
    }
  </div>
)
```

If there is no `TaskListSkeleton`, create a minimal inline one:

```jsx
function TaskListSkeleton() {
  return (
    <div className="flex flex-col gap-0">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3 border-b animate-pulse"
          style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
          <div className="w-8 h-8 rounded-lg bg-white/[0.06]" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-2/3 rounded bg-white/[0.06]" />
            <div className="h-2.5 w-1/3 rounded bg-white/[0.04]" />
          </div>
        </div>
      ))}
    </div>
  )
}
```

- [ ] **Step 3: Defer secondary data fetches**

If `FlowTask` fetches calendar data, task counts, or unrelated stats on mount, wrap those in a `useEffect` that fires only when the primary task list has loaded. Example:

```javascript
// Primary fetch fires immediately on mount
useEffect(() => { fetchTasks(activeTab) }, [activeTab])

// Secondary fetch deferred until after first paint
useEffect(() => {
  if (loading) return  // wait for first load to complete
  fetchCalendarSummary()
  fetchTaskCounts()
}, [loading])
```

- [ ] **Step 4: Verify in the browser**

Hard-refresh `/flow-task`. The tab bar and header should appear immediately. A skeleton list should show briefly. Then tasks fill in. There should be no visible "blank" period.

- [ ] **Step 5: Commit**

```bash
git add src/views/FlowTask.jsx
git commit -m "perf(nav): render FlowTask shell immediately; show skeleton while task list loads"
```

---

### Self-Review Checklist

- [x] Spec coverage: URL-persisted tab state for FlowTask ✓ and Alerts ✓; critical data first (shell + skeleton) ✓; route-level lazy loading already done in App.jsx ✓
- [x] No placeholders: all code blocks show the complete replacement pattern
- [x] `replace: true` on `setSearchParams` prevents tab switches from creating browser history entries (back button navigates to the previous page, not the previous tab)
- [x] Default tab values (`'all'` for FlowTask, existing default for Alerts) are preserved to avoid breaking existing navigation links
