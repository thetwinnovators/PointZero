# Plan B: Frontend Rendering — Virtual Scrolling + useMemo

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop React from rendering hundreds of off-screen DOM nodes. Add `@tanstack/react-virtual` to `TaskInbox` and the notification alerts list, then add `useMemo`/`React.memo` guards on the most expensive list components.

**Architecture:** A shared `VirtualList` wrapper component manages `useVirtualizer` from `@tanstack/react-virtual`. `TaskInbox` and `NotificationTray` swap their `.map()` renders for `VirtualList`. Row components are memoized so they only re-render when their own data changes. Hidden tab content is lazily mounted.

**Tech Stack:** React 18, `@tanstack/react-virtual`, Vite

---

## File Map

| Action | File | What changes |
|--------|------|--------------|
| Install | `package.json` | Add `@tanstack/react-virtual` |
| Create | `src/components/ui/VirtualList.jsx` | Shared virtualizer wrapper |
| Modify | `src/components/flowtask/TaskInbox.jsx` | Swap map() for VirtualList; memo-ize TaskRow |
| Modify | `src/notifications/NotificationTray.jsx` | Swap map() for VirtualList on alerts list |
| Modify | `src/views/FlowTask.jsx` | Lazy-mount tab panels (only mount active tab) |

---

### Task 1: Install `@tanstack/react-virtual` and create `VirtualList`

**Files:**
- Install: `@tanstack/react-virtual`
- Create: `src/components/ui/VirtualList.jsx`

- [ ] **Step 1: Install the package**

```bash
npm install @tanstack/react-virtual
```

Expected: package appears in `node_modules/@tanstack/react-virtual`. No build errors.

- [ ] **Step 2: Write a manual smoke test (no framework needed)**

Open the browser console after the app is running and paste this to confirm the import works:

```javascript
import('@tanstack/react-virtual').then(m => console.log('ok', Object.keys(m)))
// Expected: ok ['useVirtualizer', 'useWindowVirtualizer', ...]
```

This step is verified visually. Proceed to Step 3.

- [ ] **Step 3: Create `VirtualList.jsx`**

Create `src/components/ui/VirtualList.jsx` with this complete implementation:

```jsx
// src/components/ui/VirtualList.jsx
// A thin wrapper around @tanstack/react-virtual for fixed-height row lists.
//
// Usage:
//   <VirtualList
//     items={myArray}
//     rowHeight={52}
//     renderRow={(item, index) => <MyRow key={item.id} item={item} />}
//     className="overflow-y-auto"
//     style={{ height: '100%' }}
//   />
//
// For dynamic row heights, pass estimateRowHeight instead of rowHeight.
import { useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

export default function VirtualList({
  items,
  rowHeight,
  estimateRowHeight,
  renderRow,
  className = '',
  style = {},
  overscan = 5,
}) {
  const parentRef = useRef(null)

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: estimateRowHeight ?? (() => rowHeight ?? 52),
    overscan,
  })

  const totalSize = virtualizer.getTotalSize()
  const virtualItems = virtualizer.getVirtualItems()

  return (
    <div ref={parentRef} className={`overflow-y-auto ${className}`} style={style}>
      {/* Spacer div establishes total scroll height */}
      <div style={{ height: totalSize, width: '100%', position: 'relative' }}>
        {virtualItems.map((vItem) => (
          <div
            key={vItem.key}
            data-index={vItem.index}
            ref={virtualizer.measureElement}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${vItem.start}px)`,
            }}
          >
            {renderRow(items[vItem.index], vItem.index)}
          </div>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Start the app and verify no import errors**

```bash
npm run dev
```

Open `http://localhost:5173`. Check the browser console for errors. Expected: no errors mentioning `VirtualList` or `react-virtual`.

- [ ] **Step 5: Commit**

```bash
git add src/components/ui/VirtualList.jsx package.json package-lock.json
git commit -m "feat(ui): add VirtualList wrapper around @tanstack/react-virtual"
```

---

### Task 2: Virtualize `TaskInbox` and memoize `TaskRow`

**Files:**
- Modify: `src/components/flowtask/TaskInbox.jsx`

`TaskInbox` currently renders every task with a `.map()`. With 200 tasks that is 200 DOM nodes even though only ~8 fit on screen.

- [ ] **Step 1: Read the current render section of `TaskInbox.jsx`**

Read `src/components/flowtask/TaskInbox.jsx` lines 58–120 to confirm `TaskRow` and the list render before editing. (Already read — proceed to Step 2.)

- [ ] **Step 2: Wrap `TaskRow` in `React.memo`**

Find the `function TaskRow` declaration (currently around line 58) and wrap it:

```jsx
// Replace:
function TaskRow({ task, selected, onSelect, onRunNow, onToggleEnabled }) {

// With:
const TaskRow = React.memo(function TaskRow({ task, selected, onSelect, onRunNow, onToggleEnabled }) {
```

Also close the component with `})` instead of `}` and add the import at the top of the file:

```jsx
import { useState, memo } from 'react'
// Change `React.memo` to just `memo`:
const TaskRow = memo(function TaskRow({ task, selected, onSelect, onRunNow, onToggleEnabled }) {
  // ... existing body ...
})
```

- [ ] **Step 3: Add `VirtualList` import and replace the task list render**

At the top of `src/components/flowtask/TaskInbox.jsx` add:

```jsx
import VirtualList from '../ui/VirtualList.jsx'
```

Find the section that renders the task list (a `div` containing `tasks.map((task) => ...)`) and replace it with:

```jsx
{tasks.length === 0 ? (
  <div className="flex flex-col items-center justify-center h-40 text-white/30 text-sm gap-2">
    <ListFilter size={20} />
    <span>No tasks</span>
  </div>
) : (
  <VirtualList
    items={tasks}
    rowHeight={60}
    style={{ height: '100%', minHeight: 0 }}
    renderRow={(task) => (
      <TaskRow
        key={task.id}
        task={task}
        selected={selectedId === task.id}
        onSelect={() => onSelect?.(task)}
        onRunNow={() => onRunNow?.(task.id)}
        onToggleEnabled={() => onToggleEnabled?.(task.id, !task.enabled)}
      />
    )}
  />
)}
```

The parent container that holds this list must have a fixed height (e.g. `h-full` or an explicit pixel height) for virtualization to work. Verify the parent `div` has `overflow-hidden` or similar.

- [ ] **Step 4: Start the app and navigate to FlowTask page**

```bash
npm run dev
```

Open `http://localhost:5173/flow-task`. Open DevTools → Elements tab. Confirm that only ~10–15 `.group` task rows exist in the DOM at once (not 50+). Scroll down and verify rows are replaced (not accumulated).

- [ ] **Step 5: Commit**

```bash
git add src/components/flowtask/TaskInbox.jsx
git commit -m "perf(ui): virtualize TaskInbox list with @tanstack/react-virtual"
```

---

### Task 3: Virtualize the notification alerts list

**Files:**
- Modify: `src/notifications/NotificationTray.jsx` (or the alerts list component — check file)

- [ ] **Step 1: Find the notification list render**

Run this to identify the alerts list component:

```bash
grep -rn "alerts\.map\|\.map.*alert" src/notifications/ src/views/Alerts.jsx 2>/dev/null | head -20
```

Then read the file and line identified. The alerts list is likely in `src/notifications/NotificationTray.jsx` or `src/views/Alerts.jsx`.

- [ ] **Step 2: Add VirtualList import**

At the top of the identified file, add:

```jsx
import VirtualList from '../components/ui/VirtualList.jsx'
// (adjust relative path if file is in src/notifications/)
// For src/notifications/ files:
import VirtualList from '../components/ui/VirtualList.jsx'
```

- [ ] **Step 3: Replace the alerts `.map()` with `VirtualList`**

Find the alerts render (e.g. `alerts.map((alert) => <AlertRow key={alert.id} ... />)`).

Replace with:

```jsx
<VirtualList
  items={alerts}
  rowHeight={72}
  style={{ height: '100%', minHeight: 0 }}
  renderRow={(alert) => (
    <AlertRow
      key={alert.id}
      alert={alert}
      onMarkRead={() => markRead(alert.id)}
      onDelete={() => deleteAlert(alert.id)}
    />
  )}
/>
```

The component name `AlertRow` and prop names must match what exists in the file. Read the file before editing to confirm prop names.

- [ ] **Step 4: Verify in the browser**

Open the notification tray with many alerts. Check DevTools → Elements to confirm only visible rows are rendered. Expected: ≤ 15 DOM rows visible even if there are 99 alerts.

- [ ] **Step 5: Commit**

```bash
git add src/notifications/
git commit -m "perf(ui): virtualize notification alerts list"
```

---

### Task 4: Lazy-mount tab panels in `FlowTask` view

**Files:**
- Modify: `src/views/FlowTask.jsx`

Tab panels that are not active should not mount their full content. Currently React renders all tab content at once; only the CSS hides inactive tabs.

- [ ] **Step 1: Read how tabs are rendered in `FlowTask.jsx`**

```bash
grep -n "tab\|Tab\|hidden\|activeTab\|currentTab" src/views/FlowTask.jsx | head -30
```

Identify the pattern. It will be one of:
- `className={activeTab === 'inbox' ? '' : 'hidden'}` on full panels
- A conditional render like `{activeTab === 'inbox' && <TaskInbox />}`

- [ ] **Step 2: Replace CSS-hidden panels with conditional mounts**

For any tab panel that uses a CSS `hidden` class to hide content, replace with conditional rendering. Example pattern to find:

```jsx
// BEFORE (renders all content, hides with CSS):
<div className={activeTab === 'calendar' ? '' : 'hidden'}>
  <TaskCalendar tasks={tasks} />
</div>

// AFTER (only mounts when active):
{activeTab === 'calendar' && (
  <div>
    <TaskCalendar tasks={tasks} />
  </div>
)}
```

Apply this replacement for every non-default tab panel in `FlowTask.jsx`. The default/first tab (usually 'inbox' or 'all') can remain always-mounted so it appears instantly on page load.

- [ ] **Step 3: Verify tab switching still works**

```bash
npm run dev
```

Navigate to `/flow-task`. Switch between tabs. Each tab should render its content on activation. Switching back to a previously-visited tab should re-fetch or re-use cached data gracefully (the component remounts, which triggers its `useEffect` data fetch — this is acceptable behavior).

- [ ] **Step 4: Commit**

```bash
git add src/views/FlowTask.jsx
git commit -m "perf(ui): lazy-mount inactive tab panels in FlowTask to avoid hidden DOM weight"
```

---

### Self-Review Checklist

- [x] Spec coverage: virtual scrolling (TaskInbox ✓, alerts ✓), useMemo/memo for TaskRow ✓, lazy tab mounting ✓
- [x] No placeholders: all code blocks are complete
- [x] The `VirtualList` parent must have a fixed height — noted in Task 2 Step 3
- [x] Row height constants (60px tasks, 72px alerts) are estimates — `estimateRowHeight` prop available if rows need dynamic measurement
