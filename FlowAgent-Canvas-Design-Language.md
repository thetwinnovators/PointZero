# FlowAgent — Canvas Design Language (App-Wide Visual + Transitions)

**Owner:** JENO TV
**Repo:** github.com/thetwinnovators/FM-AI (master)
**Reference:** Railway's `/new` and project canvas aesthetic
**Status:** Spec — ready for implementation
**Last updated:** 2026-05-29

**Scope correction:**
This is **NOT** a Flow Map change. The 3D Flow Graph stays exactly as it is today.
This is **NOT** a draggable-everything system. Only modals are draggable.
This **IS** an app-wide visual + transition design language: dot-grid canvas backdrop, glassmorphic content, soft gradients, and seamless page transitions that feel like content loading onto the same canvas — never a jarring route switch.

---

## 0. TL;DR

The goal: make every FlowAgent page feel like content **loading onto one continuous canvas**, never a hard page swap.

Three layers achieve this:

1. **The Canvas Backdrop** — a persistent dot-grid + soft gradient background that lives **behind** the entire app shell. It never reloads on navigation, never repaints, never changes. It's always there.
2. **The Page Shell as Glass Sheet** — content surfaces become glassmorphic "sheets" floating on the canvas. Headers, cards, panels — all read as objects laid onto the canvas, not separate pages.
3. **Cross-Route Transitions** — when navigating from one route to another, content fades out → a slim progress bar slides across the top → new content fades in. The shell (rail, top bar, backdrop) never moves or repaints. Only the inner content region transitions.

The 3D Flow Graph stays untouched. Modals are the only draggable surface. Typography becomes Railway-clean. Page-switch jank is eliminated.

**Ship time:** ~14 hours total. Visual layer ~6 hrs, transitions ~5 hrs, polish ~3 hrs.

---

## 1. What's Already Right (Don't Break)

Audit of `src/index.css` reveals the design system is already well-built:

- **Canvas color token exists:** `--color-bg-canvas: #05070f` — already named "canvas"
- **Glass tokens exist:** `--color-bg-glass`, `--color-bg-glass-strong`
- **Three text levels:** primary 92%, secondary 62%, tertiary 38% — proper hierarchy
- **Three border levels:** subtle, default, strong
- **Plus Jakarta Sans loaded** — clean modern sans, already the default
- **Atkinson Hyperlegible loaded** — accessibility-grade reading font
- **Radius scale:** semantic `--radius-control` (8px), `--radius-card` (12px), `--radius-pill`
- **Teal accent family** — already established as brand
- **Node type colors** — already used consistently across views

**The tokens are good.** This spec **uses** them, doesn't add new color tokens. It adds:
- Dot-grid backdrop tokens
- Page transition timing tokens
- A handful of canvas-layer utility classes

---

## 2. The Canvas Backdrop — The Layer That Never Repaints

### Where it lives

Add a single fixed-position element **above the body, below the app shell**. It renders once, on app mount, and never re-renders across route changes.

```jsx
// src/App.jsx — at the top of the root render tree, before LeftRail/TopBar/Routes
<CanvasBackdrop />
<LeftRail />
<TopBar />
<Routes>...</Routes>
```

### Component

```jsx
// src/components/layout/CanvasBackdrop.jsx (new)
import { memo } from 'react'

function CanvasBackdrop() {
  return (
    <div className="canvas-backdrop" aria-hidden="true">
      <div className="canvas-backdrop__grid" />
      <div className="canvas-backdrop__gradient canvas-backdrop__gradient--tl" />
      <div className="canvas-backdrop__gradient canvas-backdrop__gradient--br" />
      <div className="canvas-backdrop__vignette" />
    </div>
  )
}

export default memo(CanvasBackdrop)
```

`memo()` makes it render literally zero times after mount. No props, no state, no re-render reason.

### CSS

```css
/* src/index.css — append */

.canvas-backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;                       /* behind everything */
  pointer-events: none;             /* never blocks clicks */
  background: var(--color-bg-canvas);
  overflow: hidden;
}

/* The dot grid — Railway-style, very subtle */
.canvas-backdrop__grid {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(
    rgba(255, 255, 255, 0.045) 1px,
    transparent 1px
  );
  background-size: 28px 28px;
  background-position: 0 0;
  /* Fade the dots at viewport edges so they don't fight the gradient corners */
  mask-image: radial-gradient(
    ellipse at center,
    black 30%,
    rgba(0, 0, 0, 0.6) 70%,
    transparent 100%
  );
  -webkit-mask-image: radial-gradient(
    ellipse at center,
    black 30%,
    rgba(0, 0, 0, 0.6) 70%,
    transparent 100%
  );
}

/* Soft brand gradients — top-left teal, bottom-right purple */
.canvas-backdrop__gradient {
  position: absolute;
  width: 720px;
  height: 720px;
  border-radius: 50%;
  filter: blur(120px);
  opacity: 0.18;
}

.canvas-backdrop__gradient--tl {
  top: -200px;
  left: -200px;
  background: radial-gradient(
    circle,
    rgba(20, 184, 166, 0.65) 0%,
    transparent 70%
  );
}

.canvas-backdrop__gradient--br {
  bottom: -250px;
  right: -250px;
  background: radial-gradient(
    circle,
    rgba(168, 85, 247, 0.45) 0%,
    transparent 70%
  );
}

/* Subtle vignette to deepen the corners */
.canvas-backdrop__vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse at center,
    transparent 50%,
    rgba(0, 0, 0, 0.35) 100%
  );
}

/* Reduce motion / low-power devices: drop the blur gradient layers */
@media (prefers-reduced-motion: reduce) {
  .canvas-backdrop__gradient { display: none; }
}
```

### Why this composition

| Layer | Job | Cost |
|---|---|---|
| `--color-bg-canvas` solid | The true background color | 0 |
| Dot grid | The "canvas" texture, Railway-style | Single radial-gradient repeat — cheap |
| Top-left teal blur | Brand accent + depth | One blur, painted once |
| Bottom-right purple blur | Brand balance | One blur, painted once |
| Vignette | Frames the content area | One radial gradient |

**All four layers are GPU-composited.** Total paint cost: ~0.5ms on first paint, 0ms thereafter. Resize triggers a single recomposition.

### Body must be transparent

```css
body {
  background: transparent;          /* let the canvas backdrop show through */
}

#root {
  background: transparent;
  position: relative;
  z-index: 1;                       /* shell sits above backdrop */
}
```

---

## 3. The App Shell as Glass Sheet

The LeftRail and TopBar currently sit on solid backgrounds. We promote them to **glass surfaces** so the canvas shows through subtly.

### LeftRail

Today's `src/components/layout/LeftRail.jsx` uses solid background classes. Replace with glass:

```css
/* In index.css under existing layout layer */

.app-leftrail {
  background: rgba(11, 13, 24, 0.72);
  backdrop-filter: blur(18px) saturate(1.35);
  -webkit-backdrop-filter: blur(18px) saturate(1.35);
  border-right: 1px solid var(--color-border-subtle);
  box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.02);
}
```

The subtle inset shadow on the inner edge catches highlights and makes the rail feel like an actual physical sheet, not painted-on.

### TopBar

Same treatment but with a stronger downward shadow to suggest it floats above the content:

```css
.app-topbar {
  background: rgba(11, 13, 24, 0.72);
  backdrop-filter: blur(18px) saturate(1.35);
  -webkit-backdrop-filter: blur(18px) saturate(1.35);
  border-bottom: 1px solid var(--color-border-subtle);
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.03) inset,
    0 4px 24px rgba(0, 0, 0, 0.18);
}
```

### PageShell (the main content region)

Today's `PageShell.jsx` is just a div with padding. Wrap content in an explicit **canvas content sheet**:

```jsx
// src/components/layout/PageShell.jsx — updated
export default function PageShell({ header, children, footer, maxWidth = 'wide', className = '' }) {
  const widthClass =
    maxWidth === 'narrow' ? 'max-w-3xl mx-auto' :
    maxWidth === 'reader' ? 'max-w-2xl mx-auto' :
    ''
  return (
    <div className={`canvas-content flex flex-col min-h-full ${className}`}>
      <div className={`canvas-sheet flex-1 ${widthClass}`}>
        {header}
        {children}
      </div>
      {footer && (
        <footer className="canvas-footer">
          {footer}
        </footer>
      )}
    </div>
  )
}
```

```css
/* The full content region — transparent so canvas backdrop bleeds through */
.canvas-content {
  background: transparent;
  padding: 24px;
  position: relative;
  z-index: 1;
}

/* The inner "sheet" where actual content lives — optional subtle frame */
.canvas-sheet {
  position: relative;
}

.canvas-footer {
  margin-top: auto;
  padding: 16px 24px;
  border-top: 1px solid var(--color-border-subtle);
  font-size: 11px;
  color: var(--color-text-tertiary);
}
```

The point: the content region is **transparent**. Cards inside it become the glass surfaces. The whole page looks like cards floating on a dotted canvas with soft gradients glowing in the corners.

### Card / Panel base style (already established, formalize)

```css
.canvas-card {
  background: var(--color-bg-glass);              /* rgba(255,255,255,0.04) */
  backdrop-filter: blur(8px) saturate(1.2);
  -webkit-backdrop-filter: blur(8px) saturate(1.2);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-card);              /* 12px */
  box-shadow:
    0 4px 24px rgba(0, 0, 0, 0.25),
    inset 0 1px 0 rgba(255, 255, 255, 0.03);
  transition: border-color 200ms ease, box-shadow 200ms ease;
}

.canvas-card:hover {
  border-color: var(--color-border-default);
  box-shadow:
    0 8px 32px rgba(0, 0, 0, 0.32),
    inset 0 1px 0 rgba(255, 255, 255, 0.05);
}
```

Anywhere the codebase currently has ad-hoc glass styling, refactor to `.canvas-card`. Single source of truth.

---

## 4. Typography Tightening (Railway-Clean)

The fonts are already loaded (Plus Jakarta Sans, Atkinson Hyperlegible, Roboto Serif). What's missing is the **scale and rhythm** Railway uses.

### Scale tokens (add to `@theme`)

```css
@theme {
  /* Type scale — small footprint, Railway-tight */
  --text-xs: 11px;       /* metadata, footers, badges */
  --text-sm: 13px;       /* secondary text, descriptions */
  --text-base: 14px;     /* body */
  --text-md: 15px;       /* card titles, list items */
  --text-lg: 18px;       /* section headers */
  --text-xl: 22px;       /* page subheaders */
  --text-2xl: 28px;      /* page titles */
  --text-3xl: 36px;      /* hero numbers, key metrics */

  /* Line heights pegged to text size for vertical rhythm */
  --leading-tight: 1.25;
  --leading-snug: 1.4;
  --leading-normal: 1.55;
  --leading-loose: 1.7;

  /* Letter spacing — Railway uses tighter spacing for headers */
  --tracking-tight: -0.015em;
  --tracking-normal: 0;
  --tracking-wide: 0.02em;
  --tracking-caps: 0.06em;
}
```

### Heading classes

```css
.h-page {
  font-size: var(--text-2xl);
  line-height: var(--leading-tight);
  letter-spacing: var(--tracking-tight);
  font-weight: 600;
  color: var(--color-text-primary);
}

.h-section {
  font-size: var(--text-lg);
  line-height: var(--leading-tight);
  letter-spacing: var(--tracking-tight);
  font-weight: 600;
  color: var(--color-text-primary);
}

.h-card {
  font-size: var(--text-md);
  line-height: var(--leading-snug);
  font-weight: 500;
  color: var(--color-text-primary);
}

.body-text {
  font-size: var(--text-base);
  line-height: var(--leading-normal);
  color: var(--color-text-secondary);
}

.meta-text {
  font-size: var(--text-xs);
  letter-spacing: var(--tracking-wide);
  color: var(--color-text-tertiary);
}
```

### Numeric tabular feature

Headlines, stats, and money displays use `font-variant-numeric: tabular-nums`:

```css
.numeric-display {
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'cv11', 'ss01';   /* Plus Jakarta has these */
}
```

Tabular nums prevent jiggle when numbers update (Flow Trade tickers, KPI counters, etc.). Free Railway-quality polish.

---

## 5. Page Transitions — The Core of "Same Canvas" Feeling

This is the soul of the request: navigating between pages should feel like **content swapping on the canvas**, not the canvas swapping.

### Three-layer transition

```
T+0ms      User clicks nav link
T+0ms      Route changes (React Router pushes new URL)
T+0ms      ┌─ Progress bar starts sliding across top of content area
           ├─ Current page content begins opacity 1 → 0 + translateY(0 → -6px)
           │   (140ms ease-out)
T+140ms    ├─ Current content removed from DOM
           ├─ Suspense fallback / lazy chunk loads
T+ms       ├─ New content mounts, starts opacity 0 → 1 + translateY(6px → 0)
           │   (180ms ease-out, staggered children)
T+~340ms   └─ Progress bar finishes its slide, fades out

[Throughout]  CanvasBackdrop, LeftRail, TopBar  never repaint
```

The shell stays **rock solid**. Only the inner content region transitions.

### Implementation: `<PageTransition>` wrapper

Today `App.jsx` has `<RouteLoadingBar />` already (line 26 import). We extend the pattern:

```jsx
// src/components/layout/PageTransition.jsx (new)
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

const FADE_OUT_MS = 140
const FADE_IN_MS = 180

export default function PageTransition({ children }) {
  const location = useLocation()
  const [displayChildren, setDisplayChildren] = useState(children)
  const [phase, setPhase] = useState('idle')  // 'idle' | 'out' | 'in'

  useEffect(() => {
    if (children === displayChildren) return

    // Start fade-out
    setPhase('out')

    const t1 = setTimeout(() => {
      // Swap content
      setDisplayChildren(children)
      // Start fade-in
      setPhase('in')

      const t2 = setTimeout(() => setPhase('idle'), FADE_IN_MS)
      return () => clearTimeout(t2)
    }, FADE_OUT_MS)

    return () => clearTimeout(t1)
  }, [children, displayChildren, location.pathname])

  return (
    <div
      className={`page-transition page-transition--${phase}`}
      style={{ '--fade-out': `${FADE_OUT_MS}ms`, '--fade-in': `${FADE_IN_MS}ms` }}
    >
      {displayChildren}
    </div>
  )
}
```

Wrap the `<Routes>` block in `App.jsx`:

```jsx
<PageTransition>
  <Routes>
    <Route path="/" element={<FlowAgent />} />
    {/* ...all other routes... */}
  </Routes>
</PageTransition>
```

### CSS for the phases

```css
.page-transition {
  position: relative;
  height: 100%;
}

.page-transition--idle {
  opacity: 1;
  transform: translateY(0);
}

.page-transition--out {
  animation: page-fade-out var(--fade-out) ease-out forwards;
}

.page-transition--in {
  animation: page-fade-in var(--fade-in) ease-out;
}

@keyframes page-fade-out {
  from { opacity: 1; transform: translateY(0); }
  to   { opacity: 0; transform: translateY(-6px); }
}

@keyframes page-fade-in {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: translateY(0); }
}

@media (prefers-reduced-motion: reduce) {
  .page-transition--out,
  .page-transition--in { animation: none; }
}
```

**Why translateY 6px and not slide-from-side?** Railway-style isn't side-slide — it's a *subtle settle*. Side-slides feel like Material Design app drawer. Vertical 6px ease feels like an object landing.

### Staggered card-in (optional polish)

For pages with grids of cards (Topics, Documents, Memory), stagger their fade-in:

```css
.page-transition--in .canvas-card {
  animation: card-stagger-in 240ms ease-out backwards;
}
.page-transition--in .canvas-card:nth-child(1) { animation-delay: 0ms; }
.page-transition--in .canvas-card:nth-child(2) { animation-delay: 25ms; }
.page-transition--in .canvas-card:nth-child(3) { animation-delay: 50ms; }
.page-transition--in .canvas-card:nth-child(4) { animation-delay: 75ms; }
.page-transition--in .canvas-card:nth-child(5) { animation-delay: 100ms; }
.page-transition--in .canvas-card:nth-child(n+6) { animation-delay: 120ms; }

@keyframes card-stagger-in {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}
```

Cap delays at 120ms so a page with 50 cards doesn't take 1.25s to settle. Anything past the 5th card lands at 120ms together.

### Route progress bar

`RouteLoadingBar.jsx` already exists in the repo. Update its style to a 2px **gradient bar** matching the brand:

```css
.route-loading-bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 9999;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(20, 184, 166, 0.9) 30%,
    rgba(168, 85, 247, 0.9) 70%,
    transparent 100%
  );
  transform-origin: left;
  animation: route-bar-slide 380ms cubic-bezier(0.4, 0, 0.2, 1);
  box-shadow: 0 0 8px rgba(20, 184, 166, 0.5);
}

@keyframes route-bar-slide {
  from { transform: scaleX(0); }
  to   { transform: scaleX(1); }
}
```

Trigger on every route change. It shows for the duration of the fade-out + chunk load + fade-in window. If the chunk is already cached (most of the time after first visit), the bar finishes its slide before the user notices.

### Suspense fallback — match the design

`Suspense` is already used for lazy routes in `App.jsx`. The default fallback is probably bare. Replace with a **canvas-aware skeleton**:

```jsx
// src/components/layout/RouteSuspenseFallback.jsx
export default function RouteSuspenseFallback() {
  return (
    <div className="canvas-content" aria-hidden="true">
      <div className="canvas-sheet">
        <div className="skeleton-bar skeleton-bar--lg" />
        <div className="skeleton-bar skeleton-bar--sm" />
        <div className="grid gap-3 mt-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    </div>
  )
}

function SkeletonCard() {
  return (
    <div className="canvas-card" style={{ height: 120 }}>
      <div className="skeleton-bar skeleton-bar--md" style={{ marginBottom: 12 }} />
      <div className="skeleton-bar skeleton-bar--sm" />
      <div className="skeleton-bar skeleton-bar--sm" style={{ width: '60%' }} />
    </div>
  )
}
```

```css
.skeleton-bar {
  height: 12px;
  border-radius: 4px;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0.04) 0%,
    rgba(255, 255, 255, 0.08) 50%,
    rgba(255, 255, 255, 0.04) 100%
  );
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.4s ease-in-out infinite;
}
.skeleton-bar--lg { height: 22px; width: 240px; margin-bottom: 8px; }
.skeleton-bar--md { height: 16px; width: 180px; }
.skeleton-bar--sm { height: 12px; width: 120px; }

@keyframes skeleton-shimmer {
  from { background-position: 200% 0; }
  to   { background-position: -200% 0; }
}
```

Most lazy chunks load in <80ms after first visit. The skeleton may flash for one frame. That's fine — it tells the user "loading," and the design language is consistent.

### Wire in `App.jsx`

```jsx
<Suspense fallback={<RouteSuspenseFallback />}>
  <PageTransition>
    <Routes>...</Routes>
  </PageTransition>
</Suspense>
```

---

## 6. Modals — The Only Draggable Surface

Per your direction: "The only thing that would be draggable would be modals."

### Existing modal infrastructure

The repo has `ConfirmProvider`, `ApprovalDialog`, `BriefModal`, `WorkflowRunModal`, etc. They render as portals on top of the page.

### What "draggable modal" means

A modal can be **picked up by its header** and dropped anywhere on the screen. Position persists for the duration of the modal session (not across reloads). The modal stays draggable; users can move it aside to see content behind it.

### Implementation: `<DraggableModal>` wrapper

```jsx
// src/components/ui/DraggableModal.jsx (new)
import { useRef, useState, useEffect } from 'react'

export default function DraggableModal({ children, title, onClose, initialPosition }) {
  const [pos, setPos] = useState(initialPosition || { x: null, y: null })
  const dragRef = useRef(null)

  function onMouseDown(e) {
    if (!e.target.closest('.modal-drag-handle')) return
    e.preventDefault()
    const start = { mx: e.clientX, my: e.clientY }
    const rect = dragRef.current.getBoundingClientRect()
    const offset = { x: e.clientX - rect.left, y: e.clientY - rect.top }

    function onMove(ev) {
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 8 - rect.width, ev.clientX - offset.x)),
        y: Math.max(8, Math.min(window.innerHeight - 8 - rect.height, ev.clientY - offset.y)),
      })
    }
    function onUp() {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // Center on first mount
  useEffect(() => {
    if (pos.x === null && dragRef.current) {
      const rect = dragRef.current.getBoundingClientRect()
      setPos({
        x: (window.innerWidth - rect.width) / 2,
        y: (window.innerHeight - rect.height) / 2,
      })
    }
  }, [])

  const style = pos.x !== null
    ? { position: 'fixed', left: pos.x, top: pos.y, transform: 'none' }
    : { position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }

  return (
    <div className="modal-overlay">
      <div ref={dragRef} className="draggable-modal canvas-card" style={style} onMouseDown={onMouseDown}>
        <header className="modal-drag-handle">
          <span className="modal-title h-card">{title}</span>
          <button onClick={onClose} className="modal-close" aria-label="Close">×</button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}
```

### Visual style

```css
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(5, 7, 15, 0.55);
  backdrop-filter: blur(4px);
}

.draggable-modal {
  min-width: 360px;
  max-width: 720px;
  background: rgba(11, 13, 24, 0.92);
  backdrop-filter: blur(20px) saturate(1.4);
  border-radius: var(--radius-card);
  border: 1px solid var(--color-border-default);
  box-shadow:
    0 24px 80px rgba(0, 0, 0, 0.55),
    0 0 0 1px rgba(255, 255, 255, 0.04);
  overflow: hidden;
  /* tiny lift cue when dragging */
  transition: box-shadow 150ms ease;
}

.draggable-modal:has(.modal-drag-handle:active) {
  box-shadow:
    0 32px 100px rgba(0, 0, 0, 0.65),
    0 0 0 1px rgba(20, 184, 166, 0.18);
  cursor: grabbing;
}

.modal-drag-handle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--color-border-subtle);
  cursor: grab;
  user-select: none;
}
.modal-drag-handle:active { cursor: grabbing; }

.modal-close {
  background: transparent;
  border: none;
  color: var(--color-text-tertiary);
  font-size: 20px;
  line-height: 1;
  padding: 4px 8px;
  border-radius: var(--radius-control);
  cursor: pointer;
  transition: background 120ms, color 120ms;
}
.modal-close:hover {
  background: var(--color-bg-glass);
  color: var(--color-text-primary);
}

.modal-body {
  padding: 18px;
  max-height: calc(80vh - 60px);
  overflow-y: auto;
}
```

### Migration

`ConfirmProvider`, `BriefModal`, `WorkflowRunModal`, etc. — wrap their existing dialog content in `<DraggableModal>` instead of their custom shells. Most are 5-line refactors. Acceptance criteria: drag header → modal moves. Drag body → nothing happens (preserves text selection, button clicks).

### Accessibility

- Modal is keyboard-dismissable via Esc (existing patterns)
- Focus trap inside modal while open
- ARIA `role="dialog"`, `aria-labelledby` on title, `aria-modal="true"`
- Drag handle has `cursor: grab` to telegraph affordance
- For keyboard users: `Cmd/Ctrl + Arrow keys` nudge the modal 16px when modal has focus — small affordance, gives keyboard parity

---

## 7. Per-View Compliance Checklist

Each existing view needs a light pass to ensure it consumes the new design language. **No content changes.** Just classes and structure.

| View | Action |
|---|---|
| Home (FlowAgent) | Already mostly compliant. Confirm KPI row uses `.canvas-card`, page uses `<PageShell>` |
| Discover | Wrap each result row in `.canvas-card`, ensure padding rhythm matches |
| Topics | Each topic card → `.canvas-card`, apply stagger animation |
| Topic detail | Header uses `.h-page`, content cards `.canvas-card` |
| Memory | Same pattern as Topics |
| Documents | Same |
| Document detail | Use `--font-lesson` (Roboto Serif) inside the reader, `.canvas-sheet` wrapper |
| Chat | Bubbles stay as-is, but outer panel becomes `.canvas-card` |
| Signals | Already has list — ensure rows use `.canvas-card` not custom bg |
| FlowTask | Calendar uses existing FlowTask tokens — confirm they layer over canvas backdrop correctly |
| Workflows | Tabs + workflow cards → `.canvas-card` |
| Content Drafts | Card grid → `.canvas-card` |
| Venture Flow | Big stage cards → `.canvas-card`; uses heavier glass for prominence |
| Flow Trade | KPI tiles → `.canvas-card`, tabular nums on tickers |
| Globe View | Globe sits on canvas; surrounding KPI strip uses `.canvas-card` |
| Education / Code Academy | Course cards → `.canvas-card` |
| MCP pages | Existing list rows → `.canvas-card` |
| Settings / Operator | Forms inside `.canvas-card`, no per-section bg colors |
| Sitemap | Already a graph — leave the graph itself alone, wrap surrounding panels in `.canvas-card` |

Pure search/replace + small structural tweaks. No view rewrites.

---

## 8. What Stays Untouched

Explicitly out of scope, do not change:

- **Flow Graph 3D render** — `FlowGraph.jsx` and its physics, controls, animations are off-limits
- **Globe view 3D render** — same principle
- **Sitemap visualization graph** — leave alone
- **Existing route names and URLs** — pure visual layer
- **Existing component logic** — only styling and the new wrapper
- **Color tokens already in `@theme`** — used, not replaced
- **Fonts already loaded** — used, not replaced
- **Existing tab/segmented controls inside views** — they already look fine

---

## 9. Performance Budget

| Change | Cost | Notes |
|---|---|---|
| `CanvasBackdrop` (mount-once) | One-time paint ~0.5ms | `memo`'d, never re-renders |
| Glass backdrop-filter on LeftRail + TopBar | ~1ms per scroll-triggered repaint | Acceptable; modern GPUs handle this trivially |
| Glass backdrop-filter on `.canvas-card` (potentially 100s on a page) | This is the risky one | See mitigation below |
| Page transition CSS animations | GPU-accelerated, near-free | Uses `opacity` + `transform` only |
| Skeleton shimmer | One animated gradient | Stops when component unmounts |

### Glass-on-many-cards mitigation

If a page has more than ~30 visible cards (Topics with many topics, Memory with many entries), the cumulative `backdrop-filter` cost can drop frame rates on integrated GPUs.

**Mitigation:** apply backdrop-filter only on cards in the viewport, drop it on cards below the fold:

```css
.canvas-card {
  background: rgba(11, 13, 24, 0.65);     /* opaque-ish default */
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-card);
}

@supports (backdrop-filter: blur(8px)) {
  .canvas-card.in-view {
    background: var(--color-bg-glass);
    backdrop-filter: blur(8px) saturate(1.2);
  }
}
```

Use IntersectionObserver to toggle `in-view`. Cards below the fold render as solid-ish but still look correct.

For grids that will always have many cards (Topics with 200 topics), virtualize the list (existing pattern in FlowTrade per prior session). Solves the perf problem categorically.

---

## 10. Browser Support

`backdrop-filter` is supported on all modern browsers (Chrome 76+, Safari 9+ with `-webkit-`, Firefox 103+). Already in use in this codebase, so no new compatibility concerns.

For users without backdrop-filter support (very old Firefox), the `@supports` fallback above already covers it — they see solid-ish cards.

---

## 11. Implementation Order

### Phase 1 — Canvas backdrop + body transparency (1.5 hrs)
- New `CanvasBackdrop` component
- Mount in `App.jsx`
- Update body/root CSS to transparent
- Sanity-check every page renders correctly with the new backdrop

### Phase 2 — Shell glassification (1.5 hrs)
- Add `.app-leftrail` and `.app-topbar` classes
- Apply to existing LeftRail/TopBar wrappers
- Verify no z-index regressions with notifications, settings menu, brief modal

### Phase 3 — PageShell + canvas-card formalization (2 hrs)
- Update `PageShell.jsx` with new structure
- Add `.canvas-card`, `.canvas-sheet`, `.canvas-content`, `.canvas-footer` classes to index.css
- Walk every view and ensure cards use `.canvas-card` (most already do approximately — this is normalization)

### Phase 4 — Typography pass (1.5 hrs)
- Add type-scale tokens to `@theme`
- Add `.h-page`, `.h-section`, `.h-card`, `.body-text`, `.meta-text`, `.numeric-display` classes
- Apply across views (search-replace ad-hoc font sizes to semantic classes)

### Phase 5 — Page transitions (3 hrs)
- New `PageTransition` component
- Wrap routes in `App.jsx`
- New `RouteSuspenseFallback` skeleton
- Restyle `RouteLoadingBar` to gradient
- Test every route transition (especially FlowAgent → Topics → Memory chain, common path)

### Phase 6 — Stagger animation (1 hr)
- Add nth-child stagger CSS
- Apply to grid-of-cards pages: Topics, Documents, Memory, Content Drafts, Workflows

### Phase 7 — Draggable modal (2.5 hrs)
- New `DraggableModal` wrapper
- Migrate `ConfirmProvider`, `BriefModal`, `WorkflowRunModal` to use it
- Verify focus trap, Esc dismissal, ARIA still work
- Test on touchpad and mouse

### Phase 8 — Per-view compliance + perf polish (1 hr)
- Sweep each view from §7
- IntersectionObserver-based `in-view` toggle for grid-of-cards pages

**Total: 14 hours.**

---

## 12. Acceptance Criteria

Ship gate — every one of these must be true:

1. ✅ Single dot-grid + soft-gradient backdrop visible on every page
2. ✅ Backdrop does NOT repaint when navigating between routes
3. ✅ LeftRail + TopBar are glass surfaces with subtle blur of backdrop
4. ✅ Navigating from one route to another shows: current fade-out → gradient progress bar → new content fade-in
5. ✅ Shell elements (rail, top bar) do not move or repaint during transitions
6. ✅ Total transition time ~320ms (140ms out + ~0ms swap + 180ms in)
7. ✅ Suspense fallback uses canvas-aware skeleton, not a spinner
8. ✅ Card-grid pages (Topics, Memory, Workflows) stagger their cards on entry (cap 5 cards staggered, rest at 120ms)
9. ✅ Every primary heading uses `.h-page`, every section header `.h-section`, every card title `.h-card`
10. ✅ Numeric displays (Flow Trade tickers, KPIs) use tabular-nums (no jiggle on update)
11. ✅ Modals are draggable by their headers, body interactions still work
12. ✅ Modal focus trap, Esc dismissal, ARIA labels intact
13. ✅ 60fps maintained on a typical page with ~30 cards visible
14. ✅ Flow Graph rendering unchanged (binary check: diff `FlowGraph.jsx` — must be unchanged)
15. ✅ `prefers-reduced-motion` disables all transition animations
16. ✅ Lighthouse perf score unchanged or improved (animations are GPU-accelerated)

---

## 13. Open Questions

1. **Transition duration on Flow Graph view** — that page is graph-heavy and may want to skip stagger. Suggest: detect route by pathname and disable card-stagger on `/` (Flow Agent landing) and `/sitemap`.

2. **First-paint behavior** — should the backdrop fade in on first app load, or appear instantly? Suggest: instant. First paint should feel immediate; subsequent transitions handle the motion language.

3. **Modal position persistence** — should modal positions persist across sessions per modal type? Suggest: no for v1. Position resets on each open. Adds complexity, low value.

4. **Draggable side panels** — `NodeVoicePanel`, settings menu, etc. — should these be draggable too? Per your direction, only modals are draggable. Side panels stay docked.

5. **Slide direction by route hierarchy** — could detect "going deeper" (Topics → Topic detail) vs "going sideways" (Topics → Memory) and use different animation directions. Suggest: not v1. Single transition for everything is cleaner.

6. **What about the Sitemap page graph?** It's a graph visualization. Its inner graph stays untouched. The surrounding shell follows the design language. Confirmed in §8.

7. **Tabs within a view** — when switching tabs inside Workflows or VentureFlow, do we use the same fade pattern? Suggest: yes but shorter (80ms + 100ms). Tabs are a smaller mental boundary than routes.

---

## 14. Anti-Patterns (Hard "No"s)

| # | Anti-pattern | Why no |
|---|---|---|
| #90 | Re-rendering the backdrop on route change | Defeats the entire "same canvas" point |
| #91 | Solid backgrounds on cards or panels | Loses the floating-on-canvas feel; the backdrop must show through |
| #92 | Slide-from-side transitions | Feels like Material Drawer. Vertical settle is the language |
| #93 | Spinners as Suspense fallback | Inconsistent with canvas language; skeleton matches |
| #94 | More than 5 staggered cards on entry | Becomes laggy and noisy |
| #95 | Draggable non-modal surfaces | Side panels, headers, cards stay where they are |
| #96 | Per-view custom background colors | One canvas, one palette, period |
| #97 | New color tokens for this work | The token system is good; use it |
| #98 | Touching Flow Graph rendering code | Out of scope; it's untouchable |
| #99 | Animating layout properties (width, height, top, left) | Always opacity + transform for GPU acceleration |

---

## 15. Cross-References

- `FlowAgent-UX-Audit-and-Design-Language.md` — original design audit (this spec extends and concretizes)
- `FlowAgent-Flow-Map-Railway-Snap-UX.md` — palette landing UX (Flow Map view only, separate effort)
- `FlowAgent-Flow-Map-Interactive-Canvas.md` — superseded for the "everything is a canvas" interpretation; the *visual* language from that spec is folded into this one, the draggable-graph behavior is dropped
- Railway reference screenshots: `railway_initial_state.jpg`, `railway_canvas_multi_service_docs.jpg`

---

**End of spec.**
