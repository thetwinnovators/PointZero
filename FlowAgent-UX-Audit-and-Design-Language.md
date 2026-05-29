# FlowAgent — UX Audit, Design Language, Motion System & Rebuild Plan

**Version:** 1.0
**Date:** 2026-05-26
**Author:** Senior staff-engineer review, grounded in actual repo evidence
**Scope:** Every major view + the global shell
**Out of scope:** Backend logic, daemon behavior, data layer

> **Reading order:** Part I diagnoses what's broken with concrete file:line evidence. Part II defines the canonical design language. Part III specifies motion & micro-interactions. Part IV is UX strategy. Part V is the prioritized rebuild plan Claude can work through.

---

# PART I — Findings (the diagnosis)

## A. The example you raised, generalized

**Your report:** Documents → click folder → breadcrumb appears. Click document → breadcrumb gone, only "Back" appears. Click "Back" → you're at root, not the folder you came from.

**Root cause** — confirmed in code:

- `src/views/Documents.jsx:51` keeps `activeFolderId` as **local React state**, not in the URL. The route is just `/documents` regardless of which folder you're inside.
- `src/views/Document.jsx:71, 176` uses `navigate(-1)` for Back. This *does* return to `/documents`, but on remount the local state resets — `activeFolderId` is `null` again.
- The breadcrumb is rendered conditionally on `activeFolderId` (`Documents.jsx:517-530`) so it vanishes the moment you leave the page, taking the navigation context with it.

**Why this matters beyond Documents:** the same architectural mistake — "context lives in local state, not the URL" — exists in at least 6 other places (see §B.4 below). Fixing Documents alone won't fix the pattern. The design language has to make URL-driven context the default.

---

## B. Systemic findings, grouped by severity

### B.1 — Inconsistent type hierarchy (HIGH)

**Evidence:**
- `text-[11px]` used **396 times**, `text-xs` (12px) **211 times**, `text-[10px]` **298 times**, `text-[12px]` **206 times**, `text-[13px]` **104 times**.
- That's **five different ways to express "small text"** across the codebase. The same visual weight gets expressed as `text-[11px]`, `text-xs`, `text-[12px]` interchangeably depending on which file a developer touched last.
- `h1` is declared **21 separate times** across views — most copy-paste PageHeader's exact classes but bypass the component. Drift cases:
  - `src/views/Document.jsx:212` uses `text-3xl`
  - `src/views/Chat.jsx:1794` uses `text-4xl font-light`
  - `src/views/VentureFlowDetail.jsx:244` uses `text-[16px]`
- Only **6 out of ~30 views** actually import `<PageHeader />` (`src/components/ui/PageHeader.jsx`).

**Why it hurts:** Users subconsciously calibrate hierarchy. When the same kind of label is 10px in one place and 12px in another, the eye works harder to parse every screen. Cognitive load goes up.

### B.2 — Color token discipline collapses below the surface layer (HIGH)

**Evidence:**
- `src/index.css` defines a beautiful 40+ token system (`--color-text-primary/secondary/tertiary`, semantic `--color-success/warning/danger`, entity tokens for topic/article/creator/etc.).
- Views bypass it with **raw opacity classes 15 distinct ways**:

```
text-white/30   183 times    text-white/45    31 times
text-white/25   150 times    text-white/85    29 times
text-white/40   114 times    text-white/55    27 times
text-white/20    85 times    text-white/65    22 times
text-white/35    80 times    text-white/75     8 times
text-white/70    87 times    ... and more
```

- Surface treatments are equally sprawled: `bg-white/5` (76×), `bg-white/10` (30×), `bg-white/3`, `bg-white/4`, `bg-white/8`, `bg-white/15`, `bg-white/20`, `bg-white/25`, `bg-white/40` — each picked ad hoc.
- Borders: `border-white/10`, `/15`, `/20`, `/25`, `/30`, `/40` — all in play.

**Why it hurts:** The token system exists *as a layer of indirection that's being routed around*. The design intent (3 text levels, 3 border levels, 2 surface levels) gets lost in 15 effectively-random visual weights. Eye can't form a stable mental model of "this gray means 'this'" because the gray means six different things.

### B.3 — Reusable components defined but not adopted (HIGH)

**`src/components/ui/` already contains:**
- `PageHeader.jsx` — icon + title + subtitle + actions
- `TabBar.jsx` — tab bar
- `PillTabs.jsx` — pill-style tabs
- `GlassCard.jsx`
- `Chip.jsx`, `Pill.jsx`
- `ConfirmDialog.jsx` + `ConfirmProvider.jsx`
- `Pagination.jsx`, `HowItWorks.jsx`, `BackToTop.jsx`, `RouteLoadingBar.jsx`

**Adoption rate:**
- `<PageHeader>`: 6 of ~30 views
- `<TabBar>`: 3 views
- `<PillTabs>`: 1 view (FlowTask)
- `<ConfirmDialog>` via `useConfirm`: 5 views (Topics, Topic, Memory, Documents, Document) — the rest use ad-hoc `window.confirm()` or inline modals
- **44 `fixed inset-0` blocks** found = 44 ad-hoc modal/overlay implementations across the codebase

This is anti-pattern #6 from your audit history made visible at scale: components exist, no one reaches for them.

### B.4 — Navigation context lives in local state instead of the URL (HIGH)

**Provable instances:**

| Location | The hidden context | What breaks |
|---|---|---|
| `Documents.jsx:51` `activeFolderId` | Which folder is open | Back from Document → returns to root, not folder |
| `VentureFlow.jsx` `tab` state | Which tab is active | Reload → wrong tab; Back arrow → all the way out |
| `Memory.jsx` tab state | Same | Same |
| `Briefs.jsx` brief modal | Which brief is open | Reload → modal closes; can't share a link to a brief |
| `Topic.jsx` `tab` state (line ~286) | Which content type filter | Reload → defaults to 'all' |
| `Alerts.jsx` tab state | Briefs vs. Alerts vs. Channels | Reload → goes back to default tab |
| `FlowCreate` (panel) | Open or closed; which sub-tab | Can't deep-link a generation result; reload loses position |

**Pattern to adopt:** URL-driven context for anything visible on screen that affects what the user sees. Local state only for transient UI (open dropdowns, hover, focus).

### B.5 — Back behavior is wildly inconsistent (HIGH)

Three distinct patterns coexist:

| File | Pattern | Behavior |
|---|---|---|
| `Document.jsx:71, 176` | `navigate(-1)` | Goes to browser-history previous page — context-aware but breaks if user landed via deep link |
| `Topic.jsx:253, 298` | `<Link to="/topics">` | Always goes to topic list — predictable but loses where you were |
| `VentureFlowDetail.jsx` | (header-only, no back link) | Only browser back works |

**No view has a breadcrumb that scales.** Documents has a 2-level breadcrumb that disappears on the detail page. Nothing else has one.

### B.6 — Spacing scale is undisciplined (MEDIUM)

Top padding values, descending: `px-3` (228×), `py-2` (152×), `px-4` (124×), `py-1.5` (103×), `px-2` (97×), `py-2.5` (83×), `px-1.5` (82×), `py-1` (72×), `py-3` (60×), `px-5` (55×), `p-1.5` (53×).

The 0.5-step values (`py-1.5`, `py-2.5`, `px-1.5`, `px-2.5`, `px-3.5`) appear hundreds of times alongside the integer values they could replace. The visual effect: button heights vary by 2-4px across the app for no semantic reason.

### B.7 — Border radius drifts (MEDIUM)

`rounded-lg` (357×), `rounded-full` (217×), `rounded-md` (76×), `rounded-xl` (55×), `rounded-2xl` (1×), `rounded-sm` (6×), `rounded-none` (3×).

The 1 lonely `rounded-2xl` is a smell. The mix of `lg`/`xl`/`md` on similar elements (cards, inputs, buttons) means cards in different views have visibly different corner radii.

### B.8 — Empty states are nearly absent (MEDIUM)

Across all of `src/views/`, exactly **one** structured empty state exists (Documents.jsx ~535: "No documents yet"). The rest of the views either render nothing on empty data or fall through to a bare `<p>No items.</p>` (Topic.jsx:501). No consistent empty-state pattern.

### B.9 — Loading states are ad hoc (MEDIUM)

- `animate-spin` used 66 times, mostly with `Loader2`
- `animate-pulse` used 29 times
- 2 actual skeleton implementations
- Inconsistent loader sizing (`w-3 h-3`, `w-3.5 h-3.5`, `w-4 h-4`, `w-5 h-5`, `w-6 h-6` all in use)
- Multiple anti-pattern #9 violations (indefinite spinners with no timeout — confirmed in Venture Flow runner from prior audit)

### B.10 — Motion timing is whimsical (MEDIUM)

Only **5 distinct duration values** used app-wide: `duration-150` (5×), `duration-200` (4×), `duration-300` (2×), `duration-500` (5×), `duration-700` (1×). With no easing-curve convention. Most transitions just use Tailwind defaults. There's no choreography — every element fades/slides at its own pace.

### B.11 — Search bar is the only global affordance and it's hidden (LOW-MEDIUM)

`TopBar.jsx` has a search bar (line 295) that handles a lot — topics, tools, creators, content, web search — but visually it competes with everything else in the bar. Placeholder switches between modes, but no visible indicator of which mode is active until you focus it. New users won't discover `Cmd+K`-style global navigation because there isn't a visible affordance for it.

### B.12 — The "container wraps everything" pattern (your callout)

`src/App.jsx:308` wraps every route in `<div className="glass-panel">`. That means every page is inside the same glass surface. Your instinct — **chrome (shell) in a container, page canvas open, sections containerized** — is correct and inverts this. Doing so:

- Gives each view full bleed for hero/cover layouts (VentureFlow Detail, Chat hero, Flow Create gallery).
- Lets sections inside the page have their own container treatment, which reads as intentional hierarchy.
- Visually separates "the app chrome" (LeftRail, TopBar, footer — always glass) from "the work surface" (the page content, which decides its own treatment per view).

### B.13 — Footer is dead weight (LOW)

`App.jsx:308-312` always renders a footer with "FlowAgent · Local-first · All data stays on your device · v1" at 10px white/18% opacity. On every single page. On a workspace view (`OperatorShell`) where vertical space is precious, this is noise.

### B.14 — Naming inconsistency in nav (LOW but corrosive)

LeftRail (`src/components/layout/LeftRail.jsx`):
- "Flow Graph" → goes to `/` which is also `/flow` — what is a Flow Graph here?
- "Ask Flow.AI" vs "Flow Create" vs "Flow Trade" vs "Flow Globe" vs "Flow Academy" vs "Flow Code" — "Flow" prefix everywhere, but it's a brand artifact, not a navigational distinction
- "My Topics" / "My Documents" — possessive "My" only on two items
- "Latest Signals" (descriptor adjective) vs "FlowTask" (camelCase product name) vs "Workflows" (plain noun) vs "Venture Flow" (two words) — no naming rule

### B.15 — Accessibility gaps (MEDIUM)

- 44 ad-hoc modal overlays, only some with `aria-modal`/`role="dialog"`
- Many icon-only buttons lack `aria-label` (spot check: TopBar bell icon, several FlowCreate controls)
- No visible focus-ring system — Tailwind's default is being inherited where it's been left alone, replaced when not
- Skip-to-content link absent
- Colors at `text-white/20` and `text-white/25` against `bg-white/5` fall below WCAG AA contrast minimums

### B.16 — Surface-level evidence of broken IA

The user flow you described — Documents → folder → doc → Back — is one of three places I'd consider blocking:

1. **Documents → Document** (described)
2. **VentureFlow → VentureFlowDetail** — works (uses route param `:id`) but the detail page has no breadcrumb at all (`VentureFlowDetail.jsx:244` h1 is just the title). No way to know you're "inside" Venture Flow without looking at the URL or LeftRail.
3. **Topic → Topic detail** — works with a `<Link to="/topics">` back link, but you lose your tab/filter state from the list page.

---

# PART II — Design Language

A canonical system the whole app references. Backend untouched; this is presentation-only.

## 1. Brand foundations (preserved)

- **Identity:** dark, glassy, AI-product native.
- **Primary brand color:** Topic Fuchsia `#d946ef` (the `--color-topic` already in use).
- **Secondary brand color:** Teal `#2dd4bf` (already `--color-success` / `--color-accent-soft`).
- **Tertiary/Memory accent:** Purple `#a855f7`.
- **Canvas:** Near-black with a hint of cool `#05070f`.
- **Surface:** White-on-glass at controlled opacities.

These are correct already. Lock them. Don't introduce more accent colors.

## 2. The four-layer surface system

The user's instinct — **chrome in container, page canvas open, sections containerized** — formalized:

| Layer | Purpose | Treatment |
|---|---|---|
| **L0 — Canvas** | Page background behind everything | `--color-bg-canvas` `#05070f`, no border, no blur |
| **L1 — Chrome** | LeftRail, TopBar, footer | `glass-panel` (existing): `bg-white/4` + `border-white/8` + `backdrop-blur-md`, rounded `xl`, margin from edges |
| **L2 — Section** | Top-level content blocks inside a view (cards, panels, regions) | `glass-section`: `bg-white/[0.03]` + `border-white/[0.06]` + radius `xl`, **no blur**, no margin from page edge |
| **L3 — Inset** | Sub-cards, list items, table rows, secondary controls inside L2 | `glass-inset`: `bg-white/[0.02]` + `border-white/[0.04]`, radius `lg` |

**Rule:** A page's main `<main>` is L0 (open canvas). Anything that needs to feel like "a thing" is L2. L2 may contain L3. L1 is reserved for app shell. Never nest L1 inside L1. Never put L2 directly inside L2 — use L3 instead.

This is the change you described: the page itself doesn't have to live in a glass panel; sections of the page can.

## 3. Color tokens — **canonical, complete, semantic**

Add these to `src/index.css` and **deprecate raw `text-white/NN` and `bg-white/NN` everywhere in views.**

```css
:root {
  /* Surface layers */
  --surface-canvas:   #05070f;
  --surface-chrome:   rgba(255,255,255,0.04);  /* L1 */
  --surface-section:  rgba(255,255,255,0.03);  /* L2 */
  --surface-inset:    rgba(255,255,255,0.02);  /* L3 */
  --surface-hover:    rgba(255,255,255,0.06);  /* hover lift */
  --surface-active:   rgba(255,255,255,0.08);  /* pressed */

  /* Borders */
  --border-faint:     rgba(255,255,255,0.05);
  --border-subtle:    rgba(255,255,255,0.08);
  --border-default:   rgba(255,255,255,0.12);
  --border-strong:    rgba(255,255,255,0.18);

  /* Text (4 levels — no more!) */
  --text-primary:     rgba(255,255,255,0.94);  /* headings, body */
  --text-secondary:   rgba(255,255,255,0.68);  /* secondary body */
  --text-tertiary:    rgba(255,255,255,0.44);  /* labels, captions */
  --text-quaternary:  rgba(255,255,255,0.26);  /* placeholder, disabled */

  /* Brand */
  --accent-primary:   #d946ef;  /* fuchsia */
  --accent-secondary: #2dd4bf;  /* teal */
  --accent-purple:    #a855f7;

  /* Semantic */
  --success:          #2dd4bf;
  --warning:          #fbbf24;
  --danger:           #f87171;
  --info:             #a5b4fc;
}
```

**Hard rule going forward:**
- Text color: must be one of the four `--text-*` levels. No exceptions.
- Surface: must be one of the four `--surface-*` levels.
- Border: must be one of the four `--border-*` levels.

Style-lint with a custom regex check in CI: `text-white/(?!94|68|44|26)` → fail (after migration). Same for `bg-white/N` and `border-white/N`. We allow the rgba-aliased CSS vars and forbid the ad-hoc Tailwind opacities.

## 4. Type ramp — **6 sizes, locked**

| Token | px | rem | Tailwind | Use |
|---|---|---|---|---|
| `text-display` | 32 | 2.0 | `text-[32px]` | Hero "What would you like to research?" — Chat only |
| `text-h1` | 24 | 1.5 | `text-2xl` | Page title (PageHeader) |
| `text-h2` | 18 | 1.125 | `text-lg` | Section heading |
| `text-h3` | 15 | 0.9375 | `text-[15px]` | Subsection / card heading |
| `text-body` | 14 | 0.875 | `text-sm` | Body copy, descriptions |
| `text-meta` | 12 | 0.75 | `text-xs` | Captions, labels, timestamps, metadata |

**Banned:** `text-[10px]`, `text-[11px]`, `text-[13px]`. They become `text-xs` (12 / 0.75rem). Any element that *really* needs to be smaller than 12px is a sign of poor hierarchy and should be redesigned, not made smaller.

**Font weights:** 400 (body), 500 (medium / pill labels), 600 (h2/h3), 700 (h1 / display). No 300, no 800.

**Letter spacing:** `tracking-tight` (-0.01em) on h1 and display only. Body and meta = normal.

**Line heights:** body 1.5, meta 1.4, headings 1.2.

## 5. Spacing scale — **8-point base**

Adopt an 8-point spacing system with a 4-point half-step for fine-tuning. **Banned:** the `.5` steps (`py-1.5`, `py-2.5`, `px-1.5`, `px-3.5`) which are responsible for most of the per-pixel button-height drift.

| Step | px | Tailwind | Use |
|---|---|---|---|
| `space-0` | 0 | `p-0` | — |
| `space-1` | 4 | `p-1` | icon-to-text gap |
| `space-2` | 8 | `p-2` | tight padding inside chips |
| `space-3` | 12 | `p-3` | button padding (small) |
| `space-4` | 16 | `p-4` | card padding |
| `space-5` | 20 | `p-5` | card padding (large) |
| `space-6` | 24 | `p-6` | page padding, big card |
| `space-8` | 32 | `p-8` | section gap |
| `space-10` | 40 | `p-10` | hero |

**Migration rule:** any current `py-1.5` → `py-2`. Any `py-2.5` → `py-2` or `py-3` depending on what looks right next to siblings. Pick one per component and lock it.

## 6. Border radius — **3 sizes, locked**

| Token | px | Tailwind | Use |
|---|---|---|---|
| `r-control` | 8 | `rounded-lg` | Buttons, inputs, chips |
| `r-card` | 12 | `rounded-xl` | Cards, sections, modals |
| `r-pill` | 9999 | `rounded-full` | Pills, avatars, status dots |

**Banned:** `rounded-md`, `rounded-2xl`, `rounded-sm`. The 76 occurrences of `rounded-md` go to `rounded-lg`. The 1 `rounded-2xl` becomes `rounded-xl`.

## 7. Elevation — **4 levels via shadow + border**

In a dark glass design, "shadow" is mostly **inner border luminance** + a faint outer shadow. Codify it.

| Level | Use | Treatment |
|---|---|---|
| `elev-0` | Inline (chips, inset rows) | No shadow, `border-faint` |
| `elev-1` | Sections, cards at rest | `shadow-[0_1px_2px_rgba(0,0,0,0.2)]` + `border-subtle` |
| `elev-2` | Hover state, popovers | `shadow-[0_4px_12px_rgba(0,0,0,0.3)]` + `border-default` |
| `elev-3` | Modals, command palette | `shadow-[0_16px_48px_rgba(0,0,0,0.5)]` + `border-strong` + backdrop blur |

## 8. Component library — **canonical**

These already exist in `src/components/ui/`. The rebuild plan (Part V) makes them mandatory.

### 8.1 `<PageHeader />` — must be used by every page

Pattern locked:

```jsx
<PageHeader
  icon={IconComponent}             // optional, lucide-react
  title="Page Title"               // h1
  subtitle="Short description"     // optional, text-body, text-secondary
  breadcrumb={<Breadcrumb />}      // NEW: optional, see §8.3
  actions={<>buttons</>}           // optional, right-aligned
/>
```

`text-2xl font-semibold tracking-tight` already correct. Add a `breadcrumb` slot.

### 8.2 `<Breadcrumb />` — **new component**

```jsx
<Breadcrumb
  items={[
    { label: 'My Documents', to: '/documents' },
    { label: 'Marketing', to: '/documents?folder=fld_123' },
    { label: 'Q3 Plan',   current: true },     // no link — current page
  ]}
/>
```

Rules:
- Always present on detail/nested pages. Replaces every ad-hoc "Back" button.
- Last item is the current page, unlinked, `text-secondary` weight.
- Chevron separator: `<ChevronRight size={12} className="text-quaternary" />` (existing usage).
- Truncates middle items on mobile (`...`).

### 8.3 `<Button />` — **new canonical primitive**

Currently every view rolls its own `<button className="...lots of tw...">`. Introduce a primitive:

```jsx
<Button variant="primary | secondary | ghost | danger" size="sm | md" icon={Icon} loading>
  Label
</Button>
```

| Variant | Background | Border | Text |
|---|---|---|---|
| `primary` | `--accent-primary` | none | white |
| `secondary` | `--surface-section` | `--border-default` | `--text-primary` |
| `ghost` | transparent | none | `--text-secondary` (hover: `--text-primary`) |
| `danger` | `--danger` 12% | `--danger` 25% | `--danger` |

Sizes:
- `sm`: h-7 (28px), `px-3 text-xs`, icon 14px
- `md`: h-9 (36px), `px-4 text-sm`, icon 16px

There is no `lg`. If you need bigger, you're using the wrong primitive (use a hero CTA section).

### 8.4 `<Card />` — wraps `<GlassCard />`

`GlassCard.jsx` exists. Use it. New rule: every "this is a thing" container is a `<Card>`. Don't recreate it with `bg-white/5 border border-white/10 rounded-xl p-4` (currently the most common pattern, hundreds of instances).

### 8.5 `<Modal />` — **consolidate 44 ad-hoc modals**

`ConfirmDialog.jsx` exists for confirms. Add a general `<Modal />`:

```jsx
<Modal open={x} onClose={fn} title="..." size="sm | md | lg | xl" footer={<>buttons</>}>
  {children}
</Modal>
```

- Backdrop: `bg-black/70 backdrop-blur-sm`
- Container: `elev-3`, max-height 80vh, rounded `r-card`
- Esc closes (with confirmation if dirty)
- Focus trap
- `role="dialog"` + `aria-modal="true"` + `aria-labelledby` baked in

### 8.6 `<TabBar />` and `<PillTabs />`

Already exist. Standardize **when to use each**:
- `<TabBar />`: top-of-page navigation between major sub-views (e.g. Memory's tabs, Venture Flow's "Ideas/New/All")
- `<PillTabs />`: inline filter switching within a section (e.g. Topic page's article/video/saved filter)

Never use both on the same page.

### 8.7 `<EmptyState />` — **new component**

```jsx
<EmptyState
  icon={Inbox}
  title="No documents yet"
  body="Drop a PDF or paste a URL to get started."
  action={<Button>Upload</Button>}
/>
```

Pattern is already implemented inline in Documents.jsx:534-565 — extract it.

### 8.8 `<LoadingState />` — **new component**

Two variants:
- `<LoadingSpinner size="sm | md" />` for in-flight async (replaces every ad-hoc `<Loader2 className="animate-spin" />` with a sized wrapper)
- `<LoadingSkeleton lines={3} />` for content loading (text rows shimmer)

**Banned:** spinners with no timeout. Every spinner gets a 30s default; if it hasn't resolved, show an inline error with retry.

### 8.9 `<Input />`, `<Textarea />`, `<Select />`

Canonical:
- Background `--surface-inset`
- Border `--border-default`, focus `--accent-primary` + 2px outline glow
- Padding `px-3 py-2` (32-36px height)
- Placeholder `--text-quaternary`
- Label above (12px, `--text-tertiary`, mb-1.5)

### 8.10 `<Chip />` / `<Pill />`

Already exist. Make the variants explicit:
- `chip-neutral` — labels, metadata
- `chip-info` — informational
- `chip-success`, `chip-warning`, `chip-danger` — status
- `chip-brand` — accent (fuchsia tint)

All use `r-pill`, `text-meta`, `px-2 py-0.5` (sm) or `px-3 py-1` (md).

---

# PART III — Motion & Micro-interactions

Motion makes a UI feel made by humans for humans. Right now it doesn't.

## 1. The motion principles

1. **Motion has meaning.** Every animation answers a question: where did the new thing come from, what changed, what's the system doing.
2. **Brevity over flourish.** 150–300ms for most things. Above 400ms feels sluggish; below 100ms feels nervous.
3. **Choreograph entry/exit.** Things that appear together animate together. Stagger only when revealing a list.
4. **Easing is identity.** A consistent easing curve gives the app its physical feel.

## 2. Duration tokens

| Token | ms | Use |
|---|---|---|
| `motion-instant` | 0 | Pure logic state changes |
| `motion-quick` | 120 | Hover, focus, micro-tweaks |
| `motion-base` | 200 | Most transitions — opening/closing, color shifts |
| `motion-emphasis` | 300 | Modals, route transitions, drawer slides |
| `motion-deliberate` | 500 | Hero reveals, onboarding only |

**Banned:** any duration not in this set. The currently-used `duration-700` (1 instance) becomes 500ms.

## 3. Easing curves

| Token | Curve | Use |
|---|---|---|
| `ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | Default for things entering / appearing |
| `ease-in` | `cubic-bezier(0.7, 0, 0.84, 0)` | Things exiting / disappearing |
| `ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | Things changing in place (color shifts, size) |
| `ease-spring` | Framer-motion spring `{ stiffness: 400, damping: 30 }` | Drag returns, snap-to-grid |

## 4. Hover states — the canonical set

Every interactive element gets exactly **one** hover treatment from this list:

| Element | At rest | Hover (`motion-quick`) | Active/pressed |
|---|---|---|---|
| **Nav item** | `text-secondary`, transparent bg | `text-primary` + `bg-surface-hover` + 2px accent border on left | `bg-surface-active` |
| **Button (primary)** | `--accent-primary` | brightness 110%, slight scale 1.02 | scale 0.98 |
| **Button (secondary/ghost)** | `--surface-section` (or transparent) | `bg-surface-hover` | `bg-surface-active` |
| **Card (clickable)** | `elev-1` | `elev-2` + scale 1.005 + cursor pointer | scale 0.998 |
| **Card (static)** | `elev-1` | no change | no change |
| **List row** | transparent | `bg-surface-hover` | `bg-surface-active` |
| **Icon button** | `text-tertiary` | `text-primary` + `bg-surface-hover` | `bg-surface-active` |
| **Link (inline)** | `--accent-primary` | underline + brightness 110% | — |
| **Chip (clickable)** | normal | brightness 115% | scale 0.97 |

Note: **scale on hover is reserved for clickable cards and buttons** — never on text or static surfaces. Scale shouldn't exceed 1.02 (too much = candy).

## 5. Focus states — accessibility

Every focusable element: `outline: 2px solid var(--accent-primary); outline-offset: 2px;` — set globally in CSS. No `outline-none` allowed unless paired with `:focus-visible` styling that's at least as visible.

## 6. Micro-interactions to add

### 6.1 Route transition

When navigating between top-level routes:
- Old content fades out 120ms with -4px translate-up
- New content fades in 200ms with 4px translate-up
- Below the fold, the `<RouteLoadingBar />` (already exists) shows during code-split loading

### 6.2 Modal entry/exit

- Backdrop: opacity 0 → 1, 200ms, ease-out
- Container: opacity 0 + scale 0.96 → 1 + scale 1, 200ms, ease-out (same timing — choreographed together)
- Exit reverses; 150ms, ease-in

### 6.3 Toast

Already exists (`showToast`). Make sure:
- Slide-in from top-right, 200ms ease-out
- Auto-dismiss 5s for success/info, 8s for warning, manual-only for danger
- Hover pauses dismiss timer
- Vertical stacking with 8px gap

### 6.4 Tab switch

When user clicks a different tab:
- Tab indicator (the underline / pill background) slides via layout transition (use `framer-motion` `layoutId`)
- Content beneath: 120ms crossfade only; no slide. Slide-on-tab-change makes content feel like a flipbook.

### 6.5 List item hover lift

Cards in a grid: hover triggers a **1.005 scale and elevation bump**, plus the border becomes 1px more luminous. 120ms.

### 6.6 Skeleton shimmer

For loading skeletons:
```css
background: linear-gradient(90deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.04) 100%);
background-size: 200% 100%;
animation: shimmer 1.6s ease-in-out infinite;
@keyframes shimmer { 0% { background-position: 200% 0 } 100% { background-position: -200% 0 } }
```

### 6.7 Streaming-text reveal

For Ollama chat responses (already streaming): keep the inline rendering, but every newly-arrived chunk fades in over 80ms (very fast). Caret pulses at 1Hz while streaming. Stops pulsing on done.

### 6.8 Success confirmation

After a destructive action is confirmed (delete, etc.), the toast appears AND the deleted row gets a 200ms collapse animation (height to 0, opacity to 0) before being removed from the DOM. Removes the "blink and it's gone" feel.

### 6.9 Empty-state illustration breath

Static illustrations in empty states get a subtle 4s breathing animation (scale 1 → 1.02 → 1). Adds life without distraction.

### 6.10 Number-counter on score reveal

When Venture Flow returns an Idea Score, the number rolls from 0 to its value over 800ms, ease-out. Same for any KPI display.

## 7. Reduced motion

Wrap all of the above in `@media (prefers-reduced-motion: reduce)` overrides that disable scale, translate, and shimmer — keep only opacity. This is a hard accessibility requirement.

---

# PART IV — UX Strategy

The principles the IA and interactions are derived from. Carry these in your head when designing any new feature.

## 1. Learnability over cleverness

Every new user must form a working mental model of FlowAgent in their **first 90 seconds**. That means:

- Nav labels say what the thing is, not how it sounds. **Replace "Flow Graph" with "Home" or "Dashboard."** "Flow" is a brand prefix; use it for product names (Flow Create, Flow Trade) where it's the actual product, not for navigation primitives.
- Group nav by **purpose, not feature**:
  1. **Daily use:** Home, Search, Chat
  2. **Work:** Topics, Documents, Memory
  3. **Make:** Flow Create, Workflows, Venture Flow, FlowTask
  4. **Look up:** Signals, Discover, Globe, Trade
  5. **Set up:** Connections, Notifications, System
- Every primary nav item has a **one-line description** revealed on first hover for new users (dismissible "what is this?" tooltips).

## 2. Continuity of context

The Documents/folder bug is a continuity-of-context failure. State the principle:

> **If a user can see it on screen, it must be reflected in the URL.**

Apply to: open folders, active tabs, applied filters, sort order, modal IDs, selected items in a multi-pane view. URL params, not local state.

This makes Back, browser bookmarks, sharing, and reload all just work.

## 3. Disclosure, not hiding

Right now power features are buried (`Cmd+K` search, Flow Create panel, etc.). Replace "buried in keyboard shortcut" with "discoverable affordance + keyboard shortcut for power users."

- Global search: visible always in TopBar (it is — good)
- Flow Create: a sticky bottom-right FAB on every page (currently it is — good but inconsistent placement)
- Settings: in TopBar (already there)

## 4. One job per screen

Each route does **one** job. Right now:
- `Alerts.jsx` is **2,000+ lines** and contains alerts UI, briefs UI, channels config, and email setup. Split into 3 routes: `/alerts`, `/briefs`, `/notifications/channels`.
- `Topic.jsx` is filter UI + content browser + summary panel + add-content modal. Pull the modal out.

## 5. Errors and edges always rendered

A view must explicitly render:
- Loading state (skeleton, not spinner-only)
- Empty state (with action to escape)
- Error state (with retry)
- Partial-data state (some sections loaded, others failed — show what's there with inline error cards for the rest)

The Venture Flow "score hidden if null" bug we fixed in a prior session is exactly this principle violated — failure mode rendered as absence, not as a state.

## 6. Predictable interaction model

| Verb | Always means |
|---|---|
| Click a card | Open detail view at `/<resource>/<id>` |
| Click breadcrumb item | Navigate to that path |
| Right-click / `⋯` menu | Context actions (rename, move, delete, share) |
| Long-press / select mode | Multi-select for bulk ops |
| Hover a row | Show row-level action affordances inline |
| `Esc` | Close topmost layer (modal, drawer, palette) |
| `Cmd/Ctrl+K` | Open global command palette (TopBar search) |
| `Cmd/Ctrl+Enter` | Primary submit in any form |

## 7. Frictionless undo

For any destructive action that's recoverable (delete a doc, archive a brief), the success toast includes an **Undo** button for 5 seconds. Already a Gmail/Linear pattern; ship it.

## 8. Default to recall

When user comes back to a screen, restore their last state: filter, scroll, selection. URL-driven state (principle #2) gets you most of this for free.

---

# PART V — Rebuild Plan

Sequenced, dependency-aware, no backend changes. Each ticket is small enough that Claude can do it in one session.

> **Convention:** every ticket has a clear **DoD** (definition of done). After each phase, you should be able to deploy with no regressions.

## Phase 0 — Tokens & primitives (week 1, foundation)

**Goal:** lock the system so subsequent work just applies it.

| # | Title | Files touched | DoD |
|---|---|---|---|
| P0.1 | Land the new token system | `src/index.css` | All §3, §4, §5, §6, §7, motion tokens defined as CSS vars + Tailwind theme extends |
| P0.2 | Tailwind config locked to the scale | `tailwind.config.js` | Custom `fontSize`, `spacing`, `borderRadius`, `transitionDuration`, `transitionTimingFunction` matching tokens; legacy values still allowed (no breakage) |
| P0.3 | Lint rule banning raw `text-white/N` outside legacy files | `.eslintrc` custom rule | New files cannot use raw opacity; existing files allowlisted until migrated |
| P0.4 | Document the system | `src/docs/design-language.md` | A page in-app at `/sitemap` or similar that *renders the system live* — every token, every component variant |

## Phase 1 — Navigation foundation

**Goal:** fix the Documents bug class and unify navigation patterns.

| # | Title | Files | DoD |
|---|---|---|---|
| P1.1 | Move `Documents.activeFolderId` into URL | `Documents.jsx` | Folder context lives in `?folder=fld_xxx`. Back from Document returns to the correct folder. Bookmarkable. |
| P1.2 | Same for Venture Flow tabs | `VentureFlow.jsx` | Tab in URL `?tab=ideas` etc. |
| P1.3 | Same for Memory, Alerts, Topic | `Memory.jsx`, `Alerts.jsx`, `Topic.jsx` | All tab/filter state in URL |
| P1.4 | Create `<Breadcrumb />` component | `src/components/ui/Breadcrumb.jsx` | Per §8.2 |
| P1.5 | Wire breadcrumb into `<PageHeader />` | `PageHeader.jsx` | `breadcrumb` slot supported |
| P1.6 | Replace every `navigate(-1)` Back with breadcrumb | `Document.jsx`, `Topic.jsx`, `VentureFlowDetail.jsx` | Zero `navigate(-1)` calls remain in views |
| P1.7 | Add breadcrumbs to all detail pages | All `*Detail.jsx` views | Every nested route shows its trail from root |

**Specific Documents flow after P1:**
```
/documents                     → root (folders + recents grid)
/documents?folder=fld_123      → "Marketing" folder open
/documents/doc_456             → document open
   ↑ Breadcrumb shows: My Documents › Marketing › Q3 Plan
   Clicking "Marketing" returns to /documents?folder=fld_123 with state intact
```

## Phase 2 — Primitive adoption sweep

**Goal:** retrofit every view to use the canonical primitives.

| # | Title | Files | DoD |
|---|---|---|---|
| P2.1 | Build the `<Button />` primitive | `src/components/ui/Button.jsx` | Per §8.3 |
| P2.2 | Build the `<EmptyState />` primitive | `src/components/ui/EmptyState.jsx` | Per §8.7 |
| P2.3 | Build the `<Modal />` primitive | `src/components/ui/Modal.jsx` | Per §8.5, including focus-trap and a11y |
| P2.4 | Build `<LoadingSpinner />` and `<LoadingSkeleton />` | `src/components/ui/Loading.jsx` | Per §8.8; spinners have a 30s timeout slot |
| P2.5 | Build `<Input />`, `<Textarea />`, `<Select />` | `src/components/ui/Form.jsx` | Per §8.9 |
| P2.6 | Migrate Documents to primitives | `Documents.jsx`, `Document.jsx` | Buttons, inputs, modals, empty state — all primitives |
| P2.7 | Migrate Venture Flow | `VentureFlow.jsx`, `VentureFlowDetail.jsx` | Same |
| P2.8 | Migrate Topics, Topic | same | Same |
| P2.9 | Migrate Chat | `Chat.jsx` | Same |
| P2.10 | Migrate FlowCreate | `FlowCreate.jsx` + panel | Same |
| P2.11 | Migrate Alerts/Briefs (split into 3 routes per §4) | `Alerts.jsx` → `Alerts.jsx`, `Briefs.jsx`, `NotificationsChannels.jsx` | Three independent views |
| P2.12 | Migrate Memory, Search, Signals, Workflows, FlowTask, FlowTrade, Connections (and all subpages), Home, Discover, Education, CodeAcademy, GlobeView, SystemPanel, Sitemap | All remaining views | Same |
| P2.13 | Delete or refactor 44 ad-hoc `fixed inset-0` overlays into `<Modal />` | wide grep cleanup | All overlays use `<Modal />` |

## Phase 3 — Shell refinement (your container insight)

**Goal:** chrome in containers, page canvas open, sections containerized.

| # | Title | Files | DoD |
|---|---|---|---|
| P3.1 | Move `glass-panel` wrapper off `<main>` | `App.jsx` | `<main>` is L0 canvas; LeftRail, TopBar, footer each have their own L1 container with proper margin/radius |
| P3.2 | Every view audits whether its outermost block is L1 (rare hero pages) or L0 | All views | View top-level is `<div className="p-6">` (open canvas) unless it's a workspace shell |
| P3.3 | Sections within pages use `<Section>` primitive | new `src/components/ui/Section.jsx` | Section = L2 container |
| P3.4 | The footer either becomes contextual (workspace-only) or sits as a single-row strip | `App.jsx` | Footer doesn't appear on workspace routes; on others it's contained, not full-bleed |

## Phase 4 — Motion choreography

**Goal:** apply §III globally.

| # | Title | Files | DoD |
|---|---|---|---|
| P4.1 | Land motion tokens + Tailwind extensions | `index.css`, `tailwind.config.js` | All `duration-*`, `ease-*` tokens available |
| P4.2 | Global focus-ring CSS | `index.css` | All focusable elements have the canonical ring |
| P4.3 | Route transition wrapper | `App.jsx` or `AnimatedRoutes` | Per §6.1, using `framer-motion` AnimatePresence |
| P4.4 | Modal entry/exit (in primitive) | `Modal.jsx` | Per §6.2 |
| P4.5 | Tab indicator layout transition | `TabBar.jsx`, `PillTabs.jsx` | Per §6.4 |
| P4.6 | Card hover lifts | `GlassCard.jsx` / per-page card components | Per §6.5 |
| P4.7 | Skeleton shimmer | `Loading.jsx` | Per §6.6 |
| P4.8 | Streaming text caret pulse | `Chat.jsx` | Per §6.7 |
| P4.9 | Undo toast for destructive ops | `toastStore.js` + views with delete | Per IV.7; 5-second window |
| P4.10 | Reduced-motion overrides | `index.css` | All motion disabled under `prefers-reduced-motion: reduce` |
| P4.11 | Score number-roll on reveal | `Scorecard.jsx` (from VentureFlow spec) | Per §6.10 |

## Phase 5 — IA & nav cleanup

| # | Title | Files | DoD |
|---|---|---|---|
| P5.1 | Rename "Flow Graph" → "Home" | `LeftRail.jsx` | Done |
| P5.2 | Regroup LeftRail per IV.1 | `LeftRail.jsx` | Five labeled groups with subtle dividers |
| P5.3 | One-line tooltip for first-time hover | `LeftRail.jsx` + a small `seenTooltips` store | New users see what each nav item does once |
| P5.4 | Command palette (`Cmd+K`) consolidates TopBar search | `TopBar.jsx` | Search bar still visible but `Cmd+K` opens full palette |

## Phase 6 — Accessibility pass

| # | Title | DoD |
|---|---|---|
| P6.1 | All icon-only buttons get `aria-label` | Audit confirms none missing |
| P6.2 | Modal a11y baked into primitive (done in P2.3) | Done |
| P6.3 | Color contrast audit: every text/bg combination meets WCAG AA | Pass |
| P6.4 | Skip-to-content link | `App.jsx` |
| P6.5 | Keyboard-only navigation walkthrough recorded | Document any remaining traps |

## Phase 7 — The polish round

| # | Title |
|---|---|
| P7.1 | Empty states across every view, illustrated where it helps |
| P7.2 | Error states across every async path (timeout, daemon-down, network) — with retry |
| P7.3 | Hero pages where appropriate (Chat already has one; VentureFlow detail could use one) |
| P7.4 | Cross-link the routes — "you might also want…" suggestions between related views |
| P7.5 | First-run onboarding pass (tooltips + a coach-mark first time per major section) |

---

## How to give this to Claude

Hand Claude **one phase at a time, one ticket at a time.** Order: P0 → P1 → P2 → P3 → P4 → P5 → P6 → P7.

For each ticket, paste:
1. The ticket title and DoD from the table.
2. The relevant section from Parts II/III as reference.
3. The file paths it should touch.
4. A note: **"No backend changes. Presentation only."**

For tickets that span many files (P2.6 through P2.12), have Claude do **one view per session** to keep diff scope small. Trust the system: if every view migrates to the same primitives, consistency is automatic.

---

## What this fixes, summarized

- **The Documents → folder → doc → Back bug** — fixed structurally in P1.1, generalized in P1.7.
- **15 shades of gray** — collapsed to 4 text levels in P0.1.
- **5 ways to write "small text"** — locked to a 6-step type ramp.
- **44 ad-hoc modals** — one `<Modal />` primitive.
- **6 of 30 views using `<PageHeader />`** — 100% adoption in P2.
- **"Container everywhere"** — refactored in P3 to your "chrome in containers, page open, sections containerized" model.
- **Motion chaos (5 random durations, no easing convention)** — codified in P4.
- **Nav naming inconsistency** — addressed in P5.1, P5.2.
- **Anti-patterns from past audits (#6, #9)** — eliminated by enforced primitive adoption + timeout-bounded spinners.

The end state is an app that *feels* like it was made by one team with one taste. Which it was — yours — and now the code reflects it.
