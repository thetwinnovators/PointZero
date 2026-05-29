# FlowAgent — Flow Map Interactive Canvas

**Owner:** JENO TV
**Repo:** github.com/thetwinnovators/FM-AI (master)
**Reference:** [railway.com/new](https://railway.com/new) + Railway docs canvas screenshots
**Status:** Spec — ready for implementation
**Last updated:** 2026-05-28
**Companion to:** `FlowAgent-Flow-Map-Railway-Snap-UX.md` (the palette-first landing spec)
**Affected files:** `src/views/FlowAgent.jsx`, `src/components/flow/FlowGraph.jsx`, plus new components

---

## 0. TL;DR

Today's Flow Map is a **3D autonomous animation** — nodes float on springs in 3D space. It looks great as a screensaver but the user can't *do* anything with it: no drag-to-arrange, no manual grouping, no "place this node here," no persistence of layout.

Railway's canvas is the opposite philosophy:
- **2D infinite canvas** with dot-grid background
- Cards **load into the canvas** via Cmd+K or `+ Create`
- Cards are **freely draggable** and positions persist
- **Animated connections** between cards (thickness scaled to throughput)
- **Groups** (bounding containers) hold related cards
- Pan, zoom, undo/redo all keyboard-driven

This spec adds **"Canvas Mode"** to Flow Map — a draggable, persistent, infinite 2D canvas as a *peer view* to the existing 3D mode. Both modes share the same nodes/edges data; users toggle between them.

**Ship time:** ~22 hours for the full canvas mode. v1 minimum viable (~12 hours) covers pan/zoom/drag/persistence without groups or live animated connections.

---

## 1. The Mode Toggle (Canvas vs Orbit)

Flow Map gets two top-level view modes, both rendering the same data:

| Mode | What it is | When to use it |
|---|---|---|
| **Orbit** (today's mode) | The 3D animated graph from `FlowGraph.jsx` | Exploring, ambient browsing, "what's connected to what at a glance" |
| **Canvas** (new) | 2D infinite canvas with dragged-to-place cards | Arranging your mental model, focused work sessions, persistent layouts |

**Toggle UI:** Two-button segmented control in the network frame top-right corner.

```
[ Orbit | Canvas ]   ⌘ K   ⛶
```

The current mode persists per user (`localStorage.flowMapMode = 'orbit' | 'canvas'`). Default = `orbit` so existing users see no change on first open after deploy.

Keyboard shortcut: `Cmd+Shift+M` toggles modes.

---

## 2. Canvas Surface Spec

### Background

```css
background: #060a16;                          /* same dark navy as the rest of the app */
background-image:
  radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px);
background-size: 24px 24px;
background-position: 0 0;
```

Dot grid translates with the pan transform so it feels infinite. At zoom > 1.5, dots remain 1px; below 0.5, dots fade out to avoid moiré.

### Pan

- **Click-drag** on empty canvas pans
- **Space + drag** anywhere (even on cards) pans
- **Middle-mouse drag** pans (laptop trackpad users get space+drag instead)
- **Two-finger swipe** on trackpad pans (use native wheel events with `ctrlKey === false`)

Pan state lives in `useStore.flowMapCanvas.viewport`:

```js
viewport: { x: 0, y: 0, zoom: 1 }
```

### Zoom

- **Scroll wheel** + cursor anchor zooms in/out toward cursor
- **Cmd/Ctrl + `+` / `-`** zoom around viewport center
- **Cmd/Ctrl + `0`** fit-to-content (smart-fit all cards in view)
- **Cmd/Ctrl + `1`** zoom to 1.0

Zoom range: **0.25 to 3.0**. Below 0.25 cards lose readability; above 3.0 the grid looks silly.

### Zoom indicator (bottom-left chip)

Matches Railway's left-edge zoom control style but as a horizontal chip:

```
┌────────────────────┐
│  −   100%   +   ⛶ │   ← "fit" button on far right
└────────────────────┘
```

Position: `bottom: 16px; left: 16px; z-index: 30`. Glassmorphic background (`rgba(6,10,22,0.78)` + `backdrop-blur(10px)`).

---

## 3. The Card Spec (replaces "node" in canvas mode)

**Same data, different render.** The same `nodes` array that feeds the 3D graph feeds canvas cards. Each card is rendered from `nodeTaxonomy.js` type metadata.

### Visual

Cards are **glassmorphic dark** (unlike Railway's light cards) to stay on-brand:

```
┌──────────────────────────────────┐
│ ◉ Topic                        ⋯ │  ← type label + ⋯ overflow menu
│                                  │
│  Three.js performance            │  ← node label (semibold, 14px)
│                                  │
│  ─────────                       │  ← divider
│  3 articles · 2 videos           │  ← summary stat (12px, 60% white)
│  Last updated 2h ago             │
└──────────────────────────────────┘
```

Dimensions: **220px × 96px** at zoom 1.0. Rounded corners 12px.

```css
.flow-card {
  width: 220px;
  min-height: 96px;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(6, 10, 22, 0.85);
  backdrop-filter: blur(8px) saturate(1.3);
  border: 1px solid rgba(255, 255, 255, 0.10);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.35);
  color: white;
}
```

### Type-specific accent

Top-left 4px-wide vertical strip in the type color (from `nodeTaxonomy.js`):

| Type | Accent |
|---|---|
| Topic | Teal `#14b8a6` |
| Article | Blue `#60a5fa` |
| Video | Red `#ef4444` |
| Social post | Amber `#fbbf24` |
| Memory | Purple `#a78bfa` |
| Signal | Lime `#a3e635` |

The accent strip is the visual handshake between Canvas mode and Orbit mode — same colors as the 3D nodes use today.

### States

| State | Visual |
|---|---|
| Default | As above |
| Hover | Border `rgba(255,255,255,0.20)`, shadow lifts to `0 8px 30px rgba(0,0,0,0.45)`, 150ms ease |
| Selected | Teal `#14b8a6` 1.5px border, plus glow `0 0 0 3px rgba(20,184,166,0.18)` |
| Dragging | Slight scale 1.02, shadow expands to `0 12px 40px rgba(0,0,0,0.55)`, cursor `grabbing` |
| Dimmed (filtered out by palette) | opacity 0.22, no pointer events |

### Drag handle

**Entire card is draggable**, except the ⋯ overflow menu button and any explicit action buttons. This matches Railway.

`mouseDown` on a card → record `dragStart = { x, y, cardId }`. `mouseMove` updates `card.position`. `mouseUp` commits to store and triggers persistence.

**Throttle persistence:** Only write to localStorage every 200ms during a drag, with a final write on `mouseUp`. Otherwise lag is noticeable on large canvases.

### Spawn animation

New cards fade + scale in:

```css
@keyframes flow-card-spawn {
  from { opacity: 0; transform: scale(0.9); }
  to   { opacity: 1; transform: scale(1.0); }
}
.flow-card.spawning { animation: flow-card-spawn 220ms cubic-bezier(0.16, 1, 0.3, 1); }
```

Drop position: see §6.

---

## 4. Connections (Edges)

### Visual style

**Curved bezier paths**, drawn as SVG inside the same transformed coordinate space as the cards.

```
       ╭────────────╮
       │  Card A    │ ◯ ─────────╮
       ╰────────────╯              ╲
                                    ╲
                                     ╲      ╭────────────╮
                                      ╰─◯ │  Card B    │
                                          ╰────────────╯
```

```jsx
<path
  d={bezier(fromAnchor, toAnchor)}
  stroke="rgba(20, 184, 166, 0.45)"
  strokeWidth={1.5}
  fill="none"
/>
```

### Anchor selection

Each card has 4 anchor points: `top`, `right`, `bottom`, `left` (midpoints of each edge). The connection auto-picks the pair of anchors with the shortest path. Recomputed on every drag-move (cheap).

### Activity animation (Railway's signature move)

For **active edges** (edges where the source or destination has had a state change in the last 30s), animate a flowing dot along the path:

```jsx
<circle r={2.5} fill="#14b8a6">
  <animateMotion dur="2.5s" repeatCount="indefinite">
    <mpath href="#edge-{id}" />
  </animateMotion>
</circle>
```

**Pulse rule:** Same way Railway scales line thickness to throughput, we scale dot speed to recency:
- Edge with activity in last 5 min → dot speed 1.5s
- Edge with activity in last 30 min → dot speed 2.5s
- Edge with no recent activity → static line, no dot

This makes the canvas feel *alive* without needing live data — node updates already happen via the existing ingest pipeline.

### Click on a connection

Opens a side panel listing the items that flow through it (e.g. "Topic 'Three.js' → Memory: 4 items linking these nodes"). Reuses `NodeVoicePanel` shell but with edge-specific content.

### How connections are created

In Flow Map, connections are **derived from data**, not drawn by the user. The `edges` array comes from `nodeTaxonomy` relationships. There's no "drag from a port" gesture — users don't author edges, the system does.

**Exception:** future `/link <node>` slash command could let a user manually link two nodes. Out of scope for v1.

---

## 5. Pan / Zoom Implementation

Two approaches considered:

| Approach | Pros | Cons | Pick |
|---|---|---|---|
| CSS transform on a wrapper div | Simple, GPU-accelerated, free hit-testing on cards | Re-rendering many cards costs DOM work; SVG edges need same transform | ✅ |
| Single canvas2d render of everything | Fast, scales to 1000+ cards | Loses native click handlers on cards; have to reimplement hit-testing, text rendering, focus | ❌ |

**Going with CSS transform.** The transformed parent looks like:

```jsx
<div className="canvas-viewport" onMouseDown={onPanStart} onWheel={onWheel}>
  <div
    className="canvas-world"
    style={{
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
      transformOrigin: '0 0',
    }}
  >
    {cards.map(c => <FlowCard key={c.id} card={c} />)}
    <svg className="edges-layer">{edges.map(e => <Edge key={e.id} edge={e} />)}</svg>
  </div>
</div>
```

The dot-grid background is a CSS pattern on `.canvas-viewport`, and it shifts with the same x/y translation via a background-position calc:

```jsx
style={{
  backgroundPosition: `${viewport.x % 24}px ${viewport.y % 24}px`,
  backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
}}
```

This gives the infinite-pan illusion at near-zero cost.

### Pan math

```js
function onPanStart(e) {
  if (e.target.closest('.flow-card')) return  // dragging a card, not panning
  if (!isPanModifier(e)) return                // space held, or empty canvas
  const start = { x: e.clientX, y: e.clientY, vx: viewport.x, vy: viewport.y }
  const onMove = (ev) => {
    setViewport(v => ({ ...v, x: start.vx + ev.clientX - start.x, y: start.vy + ev.clientY - start.y }))
  }
  const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}
```

### Zoom math (anchor-around-cursor)

```js
function onWheel(e) {
  if (!e.ctrlKey && !e.metaKey && e.deltaMode !== 0) return  // ignore native page-scroll
  e.preventDefault()
  const rect = e.currentTarget.getBoundingClientRect()
  const cx = e.clientX - rect.left
  const cy = e.clientY - rect.top
  const factor = Math.pow(1.0015, -e.deltaY)
  setViewport(v => {
    const newZoom = clamp(v.zoom * factor, 0.25, 3.0)
    const ratio = newZoom / v.zoom
    return {
      zoom: newZoom,
      x: cx - (cx - v.x) * ratio,
      y: cy - (cy - v.y) * ratio,
    }
  })
}
```

This keeps the point under the cursor stationary while zoom changes — the right feel.

---

## 6. Adding Cards to the Canvas

Three entry points, all converge on the same `addNodeToCanvas(node, position)` action:

### 1. Palette → activate

If the palette (from `FlowAgent-Flow-Map-Railway-Snap-UX.md`) is open in Canvas mode, hitting Enter on a result drops that card at the **viewport center** with a 220ms spawn animation.

```js
function activateFromPalette(node) {
  const center = viewportCenter()  // current viewport center in world coords
  addNodeToCanvas(node, center)
  selectCard(node.id)
  closePalette()
}
```

### 2. Right-click on empty canvas → "Add node…"

Custom context menu with options:
- Add node…  (opens palette pre-positioned)
- Paste here
- Reset view (Cmd+0)
- Auto-arrange visible

When user picks "Add node…" the palette opens, and the drop position is the right-click location, not viewport center.

### 3. `.` (period) keyboard shortcut

Matches Railway's `.` to spawn. Opens the palette in "spawn at center" mode.

### Smart auto-placement

Don't drop the card on top of an existing one. If `targetPosition` overlaps with any existing card, shift by `(36, 36)` until clear. After 8 attempts, just place at the position with a slight randomization.

```js
function findClearPosition(target, existing, cardSize = { w: 220, h: 96 }) {
  let pos = { ...target }
  for (let i = 0; i < 8; i++) {
    if (!existing.some(c => overlaps(pos, c, cardSize))) return pos
    pos = { x: pos.x + 36, y: pos.y + 36 }
  }
  return { x: pos.x + (Math.random() * 20 - 10), y: pos.y + (Math.random() * 20 - 10) }
}
```

---

## 7. Selection & Multi-Select

### Single select

Click a card → `selectedCardIds = [id]`. Selection ring appears (teal 1.5px + glow). Side panel opens with node details (reusing existing `GlassSidebar` selected-node view).

### Multi-select

- **Shift+click** adds/removes from selection
- **Drag on empty canvas** while holding Shift draws a marquee; cards intersecting the marquee join the selection
- **Cmd+A** selects all cards in viewport

### What you can do with multi-selection

- **Drag together** — moving one card moves all selected by the same delta
- **Delete together** — Delete or Backspace
- **Group** — Cmd+G creates a group container (§9)
- **Auto-arrange** — Cmd+Shift+A runs a force-directed pass on just the selected cards

### Visual

Marquee:
```css
.marquee {
  position: absolute;
  border: 1.5px dashed rgba(20, 184, 166, 0.7);
  background: rgba(20, 184, 166, 0.08);
  pointer-events: none;
}
```

---

## 8. Right-Click Context Menus

Three menu variants based on what's under the cursor:

### Empty canvas

```
Add node…              .
─────────────────
Paste                  ⌘V
Auto-arrange visible   ⌘⇧A
Fit to content         ⌘0
Reset view             ⌘1
```

### Card

```
Open                   ↵
Inspect details
Add note…
Copy link
─────────────────
Share with Bro         (if Flow Share configured)
─────────────────
Group with selection   ⌘G
Duplicate              ⌘D
Remove from canvas     ⌫
```

### Connection (edge)

```
Inspect flow
View flowing items
─────────────────
Hide this edge
```

Custom context menu component already covered in `FlowAgent-Right-Click-Shared-KB-Connections-Gmail.md`. Reuse it here with canvas-specific item arrays.

---

## 9. Groups (Bounding Containers)

Like Railway's service groups. A group is a colored translucent rectangle that holds member cards.

### Create

- Multi-select cards → Cmd+G → group created around them
- Right-click empty canvas → "New group here"

### Visual

```
╭─────────────────────────────────────────╮
│  Three.js Research                      │  ← group header (label + collapse chevron)
│                                          │
│   ╭──────────╮   ╭──────────╮            │
│   │ Card A   │   │ Card B   │            │
│   ╰──────────╯   ╰──────────╯            │
│                                          │
│           ╭──────────╮                   │
│           │ Card C   │                   │
│           ╰──────────╯                   │
╰─────────────────────────────────────────╯
```

```css
.flow-group {
  border: 1.5px dashed rgba(20, 184, 166, 0.4);
  background: rgba(20, 184, 166, 0.04);
  border-radius: 16px;
  padding: 40px 16px 16px;  /* top space for header */
}
```

Group label sits at top-left of the group rect, editable on double-click.

### Behavior

- Dragging the **group header** moves all member cards together
- Dragging a **card out** of the group removes it from the group's `members` array
- Dragging a card **into** a group adds it
- Collapse chevron hides member cards and shows aggregate ("Three.js Research · 3 nodes")

Groups are persisted as part of canvas state (§10).

---

## 10. Canvas State Persistence

### Storage

Canvas layout lives in Zustand under `flowMapCanvas`:

```js
flowMapCanvas: {
  viewport: { x: 0, y: 0, zoom: 1 },
  cards: {
    [nodeId]: { id, position: { x, y }, groupId: null | string }
  },
  groups: {
    [groupId]: { id, label, color, memberIds: [], collapsed: false }
  },
  hiddenEdgeIds: [],
}
```

Persisted to `localStorage.flowMapCanvasV1` (versioned key so we can migrate). Debounced 500ms write after any change.

### Loading

On first open in Canvas mode, if no saved state exists, run a one-time **auto-arrange** pass:

1. Topics in a horizontal row at y=0
2. Articles/videos/social posts in a row below each topic, with edges drawn
3. Memory + signals to the far right
4. Apply a single pass of force-directed layout to spread them out

After this, the user owns the layout — never auto-arrange again unless explicitly requested via Cmd+Shift+A.

### Sync with node data changes

When new nodes appear in the `nodes` array (from ingest), they **don't auto-spawn** on the canvas. They're available via the palette. This is the right default: the canvas is *your curated workspace*, not a firehose.

Exception: if the user enables "Auto-add new nodes" in canvas settings (off by default), new nodes spawn at the bottom-right of existing content with the spawn animation.

When a node is **deleted** from the source data, the card fades out of the canvas with `opacity 1 → 0` over 300ms then removed from `cards`.

---

## 11. Keyboard Shortcuts (canvas mode)

| Shortcut | Action |
|---|---|
| `Space + drag` | Pan |
| `Cmd/Ctrl + scroll` | Zoom |
| `Cmd + 0` | Fit to content |
| `Cmd + 1` | Zoom to 100% |
| `Cmd + +` / `-` | Zoom in / out |
| `.` (period) | Open palette to add a node at viewport center |
| `Cmd + K` | Open palette (global) |
| `Cmd + Z` / `Cmd + Shift + Z` | Undo / redo layout changes |
| `Cmd + A` | Select all visible cards |
| `Shift + drag` | Marquee select |
| `Shift + click` | Toggle card in selection |
| `Cmd + G` | Group selection |
| `Cmd + Shift + G` | Ungroup |
| `Cmd + D` | Duplicate selection |
| `Delete` / `Backspace` | Remove from canvas (does NOT delete the underlying node) |
| `Arrow keys` | Nudge selected cards by 8px (32px with Shift) |
| `Cmd + Shift + M` | Toggle Orbit / Canvas mode |
| `Esc` | Deselect / close palette / close context menu |

### Undo / redo

`useStore` already has nothing for canvas undo. Add an `undoStack` and `redoStack` keyed to canvas operations:

```js
canvasUndo: [],  // [{ type: 'move', cardId, from, to }, ...]
canvasRedo: [],
```

Push on every committed layout change (debounced batch on drag end). Max depth 50. Persists for the session only — not across reloads.

---

## 12. Layout Changes to `FlowAgent.jsx`

```jsx
// FlowAgent.jsx (replacing lines 183-228)

<div className="relative" style={{ height: '70vh', minHeight: 480 }}>
  <div ref={networkRef} className="flex flex-col overflow-hidden border" style={networkStyle}>

    {/* Network frame header — slimmer than today */}
    <div className="px-4 h-10 border-b flex items-center justify-between flex-shrink-0">
      <ModeToggle mode={mode} onChange={setMode} />
      <div className="flex items-center gap-3">
        <span className="text-[10px] text-white/35">
          {mode === 'orbit' ? 'Drag to rotate · Click a node' : '⌘K to add · Drag to arrange'}
        </span>
        <button onClick={toggleFullscreen} className="...">⛶</button>
      </div>
    </div>

    {/* Mode switch */}
    <div className="flex-1 min-h-0 relative">
      {mode === 'orbit' && (
        <FlowGraph
          nodes={nodes}
          edges={edges}
          activeNodeIds={matchedIds}
          selectedNodeId={selectedNodeId}
          onNodeClick={onNodeClick}
          voiceActive={voiceActive}
        />
      )}
      {mode === 'canvas' && (
        <FlowCanvas
          nodes={nodes}
          edges={edges}
          onNodeClick={onNodeClick}
        />
      )}

      {/* Palette overlays both modes */}
      <FlowMapPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onActivate={(node) => mode === 'canvas' ? spawnOnCanvas(node) : selectInOrbit(node)}
      />

      {/* Voice panel overlays both modes */}
      <NodeVoicePanel
        node={selectedNodeId ? nodes.find(n => n.id === selectedNodeId) : null}
        autoplay
        onClose={() => setSelectedNodeId(null)}
      />

      {/* Zoom chip — only in canvas mode */}
      {mode === 'canvas' && <CanvasZoomChip viewport={viewport} onChange={setViewport} />}
    </div>
  </div>
</div>
```

The Pipeline Strip, KPI Row, and Interest Memory Panel below remain unchanged. They serve both modes.

---

## 13. New Components Inventory

| Component | Path | Purpose |
|---|---|---|
| `FlowCanvas` | `src/components/flow/FlowCanvas.jsx` | The main canvas surface — pan/zoom/grid |
| `FlowCard` | `src/components/flow/FlowCard.jsx` | Individual node card on canvas |
| `FlowGroup` | `src/components/flow/FlowGroup.jsx` | Group bounding container |
| `FlowEdge` | `src/components/flow/FlowEdge.jsx` | SVG bezier edge between two cards |
| `CanvasZoomChip` | `src/components/flow/CanvasZoomChip.jsx` | Bottom-left zoom indicator + buttons |
| `CanvasContextMenu` | `src/components/flow/CanvasContextMenu.jsx` | Right-click menus (uses shared menu component) |
| `ModeToggle` | `src/components/flow/ModeToggle.jsx` | Orbit ⇄ Canvas segmented control |

### New store slice

`src/store/flowMapCanvasSlice.js`:

```js
export const createFlowMapCanvasSlice = (set, get) => ({
  flowMapCanvas: {
    viewport: { x: 0, y: 0, zoom: 1 },
    cards: {},
    groups: {},
    hiddenEdgeIds: [],
    selectedCardIds: [],
    canvasUndo: [],
    canvasRedo: [],
  },

  setViewport: (updater) => set(state => ({ flowMapCanvas: { ...state.flowMapCanvas, viewport: updater(state.flowMapCanvas.viewport) } })),
  addCardToCanvas: (nodeId, position) => { ... },
  moveCard: (cardId, position) => { ... },
  removeCardFromCanvas: (cardId) => { ... },
  selectCards: (ids) => { ... },
  createGroup: (cardIds, label) => { ... },
  pushUndo: (op) => { ... },
  undo: () => { ... },
  redo: () => { ... },
})
```

---

## 14. Performance

### Card count budget

Target: smooth 60fps at **150 cards** + **300 edges** at zoom 1.0. This is well above realistic Flow Map sizes (~50-100 nodes typical).

### What costs frames

- **DOM nodes per card:** ~6 elements per card → 900 total at 150 cards. Browser handles this fine.
- **SVG edges:** 300 paths in one SVG. Also fine. If lag appears, drop to a single `<canvas>` for edges (no hit-testing needed since edge click is rare).
- **Drag rerenders:** Throttle position updates to `requestAnimationFrame`. One write per frame max. Persisted state writes throttled to 200ms.
- **Edge recompute on drag:** Only recompute edges where one of the endpoints is moving. O(degree) not O(total edges).

### Auto-arrange algorithm

For the one-time first-open arrange, use a **simple grid + jitter** rather than force-directed:

```js
function autoArrange(nodes) {
  const topics = nodes.filter(n => n.type === 'topic')
  const others = nodes.filter(n => n.type !== 'topic')

  const positions = {}
  topics.forEach((t, i) => positions[t.id] = { x: i * 280, y: 0 })

  const byTopic = {}
  others.forEach(n => {
    const topicId = n.relatedTopicId || topics[0]?.id
    byTopic[topicId] = byTopic[topicId] || []
    byTopic[topicId].push(n)
  })

  Object.entries(byTopic).forEach(([topicId, items]) => {
    const topicPos = positions[topicId]
    items.forEach((n, i) => {
      positions[n.id] = {
        x: topicPos.x + (i % 2 === 0 ? -130 : 130),
        y: topicPos.y + 150 + Math.floor(i / 2) * 130
      }
    })
  })

  return positions
}
```

Force-directed is pretty but expensive and the user wants control, not a wiggle. Grid + jitter ships in 30 minutes.

---

## 15. Accessibility

- All cards are focusable via Tab (in z-order)
- Selected card announced via `aria-live`
- Arrow keys move focus between cards while a card is focused (use spatial nearest-neighbor)
- Pan/zoom announced via screen reader: "Panned to coordinates X Y, zoom Z%"
- High-contrast: drop the backdrop-filter blur on cards, raise border opacity to 0.30
- `prefers-reduced-motion`: disable spawn animation, disable edge dot motion, keep transitions ≤80ms

---

## 16. Build Plan (22 hours)

### Phase 1 — Canvas foundation (8 hrs)
- `FlowCanvas` shell with pan/zoom/grid background
- `FlowCard` with drag handler, position state, type accent
- `flowMapCanvasSlice` in Zustand with viewport + cards
- Mode toggle in network frame header
- Persistence to localStorage

### Phase 2 — Edges + state changes (4 hrs)
- `FlowEdge` SVG bezier with anchor selection
- Active edge dot animation
- Edge click → side panel listing items
- Hidden-edges array

### Phase 3 — Selection, multi-select, keyboard (4 hrs)
- Selection ring + glow on selected card
- Shift+click and marquee select
- Cmd+A, Delete, arrow nudge
- Cmd+Z / Cmd+Shift+Z undo/redo with op stack

### Phase 4 — Adding cards + palette wiring (3 hrs)
- `.` keyboard shortcut → palette in spawn mode
- Palette Enter → spawn at viewport center (or right-click position)
- Smart non-overlap placement
- Spawn animation

### Phase 5 — Groups + context menus (3 hrs)
- `FlowGroup` container, drag header to move all members
- Cmd+G to group selection
- Right-click menus (empty / card / edge)
- Collapse / expand groups

### Minimum viable slice (12 hrs)
Phases 1 + 2 + 4. Gives you: pan, zoom, drag, persistence, edges, add via palette. Skips selection beyond single-click and skips groups. Solid v1.

---

## 17. Acceptance Criteria

Ship gate for full canvas mode:

1. ✅ Mode toggle switches between Orbit and Canvas without page reload
2. ✅ Mode preference persists across reloads
3. ✅ Pan via space+drag, click-drag empty, scroll-wheel zoom around cursor
4. ✅ Cards drag freely and positions persist to localStorage
5. ✅ Cmd+K palette → Enter spawns a card at viewport center with spawn animation
6. ✅ `.` key opens palette in spawn mode
7. ✅ Edges drawn as bezier curves between cards, auto-anchored
8. ✅ Active edges show flowing teal dot animation
9. ✅ Cmd+Z undoes last layout change; Cmd+Shift+Z redoes
10. ✅ Marquee select with Shift+drag captures multiple cards
11. ✅ Cmd+G groups selection; group can be dragged as a unit
12. ✅ Right-click empty canvas / card / edge shows correct context menu
13. ✅ Cmd+0 fits all content; Cmd+1 zooms to 100%
14. ✅ Removing a card from canvas does NOT delete the underlying node data
15. ✅ Lighthouse perf score unchanged; 60fps at 100+ cards
16. ✅ Existing Orbit mode unchanged — no regressions

---

## 18. Open Questions

1. **Should Canvas mode share its layout between this user and Bro** (via Flow Share infrastructure)? Or always private? Suggest: **private by default**, with an explicit "Share this canvas snapshot" action that exports a JSON of positions+groups for Bro to import as a snapshot. The canvas is your workspace, not a shared whiteboard.

2. **Auto-add new ingested nodes?** Off by default in v1 (palette only). Could be a toggle in canvas settings later.

3. **Should groups have colors beyond teal?** Useful for visual separation when you have 5+ groups. Could let user pick from the 6 type colors. Suggest add in v1.5.

4. **What happens to canvas state when the user's `nodes` data changes substantially** (e.g. a topic is deleted)? Suggest: orphaned card stays on canvas with a "Source removed" state, can be removed manually. Don't aggressively clean up.

5. **Cmd+Shift+M conflict?** Many apps use Cmd+M to minimize. Cmd+Shift+M should be safe but verify on Electron wrapper.

6. **Should Orbit-mode selection sync to Canvas-mode selection?** I.e., if I select a node in Orbit then switch to Canvas, is that card auto-selected and centered? Suggest yes — `selectedNodeId` is shared store state already.

7. **Touch / mobile?** Out of scope for v1. Pan + drag would work with hammer.js or react-use-gesture if mobile becomes a priority. Right-click menus need a long-press alternative.

---

## 19. Anti-Patterns (Hard "No"s)

| # | Anti-pattern | Why no |
|---|---|---|
| #82 | Forcing canvas mode as the default | Existing users have built mental models around Orbit; preserve their experience |
| #83 | Force-directed layout that "wiggles" on every change | The user owns the layout — system should not move cards without explicit Cmd+Shift+A |
| #84 | Auto-spawning every new ingested node | Floods the canvas; palette is the curated entry point |
| #85 | Drawing edges manually via port-drag | Edges are derived from data; user-authored edges would create stale data drift |
| #86 | Animating edge dots on every edge always | Visual noise. Only active edges (recent state change) get the dot |
| #87 | Persisting canvas state to D1 / Cloud by default | localStorage is enough; cloud sync is an opt-in via Flow Share snapshot export |
| #88 | Light-bg cards (Railway's style) | Off-brand. We're dark + glassmorphic everywhere else |
| #89 | Removing the Orbit mode | The 3D graph is brand-defining. Canvas is *additive* |

---

## 20. Cross-References

- `FlowAgent-Flow-Map-Railway-Snap-UX.md` — palette spec (this canvas spec extends it)
- `FlowAgent-UX-Audit-and-Design-Language.md` — overall design language
- `FlowAgent-Right-Click-Shared-KB-Connections-Gmail.md` — custom context menu component (reused here)
- `FlowAgent-Shared-Knowledge-Base.md` — for future "share canvas snapshot" via Flow Share
- Railway canvas reference screenshots: `railway_canvas_multi_service_docs.jpg`, `railway_canvas_service_cards_before_after.jpg`

---

**End of spec.**
