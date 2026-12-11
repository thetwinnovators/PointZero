# PointZero component library, phase 3: plan

Status: for your approval. Nothing in the app was changed for this phase.
Date: 2026-12-09. Follows the approved phase 1 decisions and the approved phase 2
recommendations (rollout one group at a time; dark menu only for right-click; one
FileTypeIcon, Home included; the wording rules; no Switch; Tooltip only for icon-only
buttons).

Contents:

1. Where the page lives and how it stays isolated
2. Page outline
3. Token names (new and changed), each labelled Defined or Derived
4. Component list with relevance labels and build phase
5. Built-from map for every composed component
6. Phases 4 to 6 in order, and how screens move onto the library
7. Decisions needed

The mockup of the page is `mockup/library-page.html`, with screenshots beside it.

## 1. Where the page lives

- **Route:** `/design-system`, inside the PointZero router, outside any project. It needs no
  sign-in data, reads no store and makes no model calls. Every example uses fake data
  written for the page.
- **Way in:** a "Component library" link on the Help page. No new item in the top bar.
- **Loading:** the page is lazy-loaded, so it adds nothing to the size of the first screen.
  The bundle check confirms this.
- **New files:**
  - `src/pointzero/views/design-system/`: the page, one file per section, the example
    screens, and `designSystem.pz.json`, which holds every new `data-pz-id`.
  - `src/pointzero/design/components/`: the new components, next to the existing ones.
    Screens import them from here, never from the page.
- **Downloads** are built from the repo at build time, so they always match the app:
  - Tokens as CSS: `tokens.css`, the single source.
  - Tokens as JSON: generated from `tokens.css` by a small build script, with each value
    labelled Defined or Derived.
  - Component CSS: `base.css` plus the component classes.
- **Search** filters the sticky contents and the sections on the page itself. It makes no
  network call and reuses the new SearchField.
- **Back to top** is a button in the bottom right. It appears after one screen of
  scrolling and moves focus to the page heading.

## 2. Page outline

In the order a reader meets them. Each group is an anchor in the sticky contents.

1. **Overview:** why the library exists, the 8 reuse rules, and how to read "Defined",
   "Derived", "Recommended for PointZero" and "Included for completeness".
2. **Foundations:**
   - tokens and downloads
   - colour: ramps, semantic colours, text and background pairs with contrast,
     data-visualization palette
   - typography: hierarchy, and how a section starts and ends
   - spacing, grid, breakpoints and density
   - shape and depth: radius, borders, dividers, elevation
   - icons, motion with reduced motion, focus ring, selection colour, scrollbar
3. **Actions:** Button, Split button, Floating action button, Link, Anchor link, Back to top.
4. **Text input:** Textbox, Textarea, Password, Search bar, Input stepper, Form field,
   Combo box, Dropdown list, Multi-select, Listbox, Tag input.
5. **Selection:**
   - checking and choosing: Checkbox and group, Radio and group, Toggle, State switch,
     Segmented button
   - values: Slider, Range, Knob
   - pickers: Picker, Wheel picker, Date picker, Wheel date picker, Calendar, Time
     picker, Date range
   - File upload
6. **Navigation:**
   - bars and menus: Navigation bar, Navigation menu, Menu bar, Menu, Submenu,
     Expandable menu, Dropdown menu, Contextual menu, Megamenu, Pie menu, Ribbon
   - wayfinding: Tab bar with sub-tabs, Breadcrumbs, Pagination, Phase stepper,
     Tree view, Skip link
   - page frame: Sidebar, Header, Footer
7. **Overlays:** Dialog, Overlay, Popup, Popup tip, Tooltip, Drawer menu, Side sheet,
   Bottom sheet, Lightbox, Command palette.
8. **Feedback:**
   - messages: Snackbar, Banner, Alert, Inline message
   - progress: Progress bar, Step progress, Spinner, Skeleton
   - Empty state, Error state
9. **Content and data:**
   - containers: Accordion, Card, Container, Carousel
   - tables and lists: Table (all its features), Data list, Key-value list
   - small parts: Stat tile, Badge, Tag, Chip, Avatar, Divider
   - views: Timeline, 2D matrix, Charts
10. **Utility:** Scrollbar, Icon, Control, Visually hidden text, Focus trap.
11. **PointZero components:** the 24 product components (section 5).
12. **Example screens:** Decide, Review and Your path, each built only from library parts.
13. **Inventory:** one table with each component's name, what it's built from, which
    screens use it, its variants, status and relevance.

Every component entry has the same parts, in this order:

1. Name, a one-line purpose and its relevance label.
2. Live examples showing every variant and state.
3. When to use it and when not to.
4. A do and don't pair.
5. Keyboard and screen reader notes.
6. Responsive behaviour.
7. The tokens it uses.
8. The Reuse row: built from, used by, not for.

## 3. Token names

The new tokens go in `src/pointzero/design/tokens.css` and nowhere else. Existing tokens
keep their names, so no screen breaks.

### Colour ramps (steps 50 to 900)

The method:

- Steps are spaced evenly in lightness, using OKLCH.
- Each ramp keeps the hue of its defined colour, and that colour is pinned at the step
  its lightness belongs to.
- Every other step is "Derived".

Full values with contrast are in Appendix A.

| Ramp | Token names | Defined steps (pinned) |
|---|---|---|
| Teal, primary | `--color-teal-50` to `--color-teal-900` | 50 `#E8F6F7`, 600 `#006E74`, 900 `#002F35` |
| Cyan, section titles | `--color-cyan-50` to `-900` | 500 `#0193A9` |
| Magenta, Agent .0 | `--color-magenta-50` to `-900` | 50 `#F4EBF4`, 700 `#881E87`, 900 `#490447` |
| Neutral | `--color-neutral-50` to `-900` | 800 `#333E48` |
| Red, error | `--color-red-50` to `-900` | 600 `#B42318` |
| Amber, warning | `--color-amber-50` to `-900` | 600 `#8A5300` |
| Green, success | `--color-green-50` to `-900` | 600 `#007C3C` |
| Blue, info | `--color-blue-50` to `-900` | 700 `#005974` |

### Semantic colours (new names that point at ramp steps)

| Token | Value | Source | Contrast on white |
|---|---|---|---|
| `--color-success`, `--color-success-tint` | green-600 `#007C3C`, green-50 | Defined (same as `--color-build`), Derived tint | 5.32:1 |
| `--color-warning`, `--color-warning-tint` | amber-600 `#8A5300`, amber-50 | Defined, Derived tint | 6.33:1 |
| `--color-error`, `--color-error-tint` | red-600 `#B42318`, red-50 | Defined (approved), Derived tint | 6.57:1 |
| `--color-error-accent` | `#F92C1F` | Defined (`--color-drop-accent`), icons and borders only | 3.88:1 |
| `--color-info`, `--color-info-tint` | blue-700 `#005974`, blue-50 | Defined (same as `--color-validate`), Derived tint | 7.83:1 |

### Changed values (these change existing screens, all approved in phase 1)

| Token | Today | Planned | Why |
|---|---|---|---|
| `--color-action` (filled buttons) | `#0097AC`, 3.49:1 | `#006E74`, 6.03:1 | Approved: buttons move to primary. Hover and pressed follow teal-700 and teal-800. |
| Placeholder colour in `base.css` | `--color-ink-muted` `#939192`, 3.13:1 | `--color-ink-soft` `#5C6670`, 5.85:1 | Approved. |
| `--color-title` (section titles) | `#0193A9`, 3.65:1 | cyan-600 `#027081`, 5.77:1 on white and 5.35:1 on the canvas | Approved: darker teal. Same hue, so it still reads as the section-title teal. Derived. |
| `--color-open` ("Open project" link) | `#038EA1`, 3.90:1 | `var(--color-primary)`, 6.03:1 | Fails as link text today. |
| `--color-focus` (focus ring) | `#0097AC` | `#00869A`, the current `--color-action-hover` | 4.31:1 on white, 3.70:1 on the Agent .0 pill fill, 3.90:1 on the dark bar. All pass 3:1. Defined value, new use. |
| `--text-eyebrow` (10 px) | Project card label | Retired; that label becomes the 14 px overline style | Approved. |

### Aliases (no visual change)

`--color-agent`, `--color-agent-soft`, `--color-agent-tint`, `--color-agent-dark` and
`--color-agent-hover` point at the `--color-copilot-*` tokens. The library page shows only
the agent names.

### Scales that exist only as habits today (named from what the app already uses)

| Scale | Token names and values | Source |
|---|---|---|
| Spacing | `--space-0` 0, `--space-0-5` 2 px, `--space-1` 4, `--space-1-5` 6, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 20, `--space-6` 24, `--space-8` 32, `--space-10` 40, `--space-12` 48 | Defined (the Tailwind steps in use; 8, 12, 4, 6 and 16 px are the most used) |
| Density | `--row-comfortable` 48 px, `--row-compact` 36 px | Derived. Comfortable is today's look; compact is for tables only. |
| Breakpoints | `--breakpoint-sm` 640, `-md` 768, `-lg` 1024, `-xl` 1280, `-2xl` 1536 px | Defined (the Tailwind defaults in use). The one-offs at 399 and 560 px stay as documented exceptions. |
| Layers (z-index) | `--z-raised` 10, `--z-sticky` 20, `--z-header` 30, `--z-dropdown` 40, `--z-popover` 50, `--z-panel` 60, `--z-menu` 70, `--z-dialog` 90, `--z-splash` 100, `--z-toast` 1000 | Derived order, mapped from the 16 values in use. Toast drops from 10001 to 1000 and still sits on top. |
| Motion | `--duration-fast` 150 ms, `--duration-base` 200 ms, `--duration-slow` 300 ms, `--duration-progress` 500 ms (progress bars only) | Defined (values in use) |
| Borders | `--border-hairline` 1 px, `--border-focus` 2 px, `--focus-offset` 2 px | Defined (`base.css`) |

### Typography (adds the levels the hierarchy is missing)

| Style | Size, line height, weight | Font | Source |
|---|---|---|---|
| Display, h1, h2, h3 | as today | Public Sans | Defined |
| h4 | 18, 26, 600 | Public Sans | Derived |
| h5 | 16, 24, 600 | Public Sans | Derived |
| h6 | 14, 20, 600 | Public Sans | Derived |
| Body large (`--text-lead`) | 18, 26, 600 | Hanken Grotesk | Defined |
| Body | 16, 24, 400 | Hanken Grotesk | Defined |
| Small and caption (`--text-caption`) | 14, 20, 500 | Hanken Grotesk | Defined |
| Label | 14, 20, 600 | Hanken Grotesk | Derived (the semibold button and field label rule) |
| Overline | 14, 20, 600, sentence case, soft text | Hanken Grotesk | Derived (replaces the 10 px eyebrow) |
| Code | 14, 20, on the subtle chip | Hanken Grotesk | Defined (`base.css`) |
| Numeric | any size, tabular figures | Hanken Grotesk, or Public Sans for the score | Defined |

### Data-visualization palette

Checked with the palette validator: lightness band, chroma, colour-blind separation,
normal-vision separation and contrast all pass.

| Token | Value | Source |
|---|---|---|
| `--color-data-1` | `#0193A9` | Defined (section-title teal) |
| `--color-data-2` | `#881E87` | Defined (Agent .0) |
| `--color-data-3` | `#5B6BD6` | Derived (indigo) |
| `--color-data-4` | `#B5791A` | Derived (ochre) |
| `--color-data-other` | neutral-500 `#7A858E` | Derived (for a fifth series and beyond, grouped as "Other") |

- **Worst neighbouring pair** for colour-blind readers: indigo and magenta, ΔE 13.5
  (deutan). The target is 8.
- **Every chart** also labels its series and offers a table, so no series depends on
  colour alone.
- **Status colours** (red, amber, green) are never used as series colours.

## 4. Component list

Status:

- **Reuse:** exists today.
- **Merge:** several pieces become one.
- **New:** nothing exists yet.
- **Page only:** documented and demonstrated on the page, but not exported for screens,
  because no PointZero screen needs it.

Relevance:

- **R:** Recommended for PointZero.
- **C:** Included for completeness.

Build phase: **4** (foundations and the first set) or **5** (the rest).

### Actions

| Component | Status | Relevance | Phase | Notes |
|---|---|---|---|---|
| Button | Reuse | R | 4 | Primary, secondary, tertiary, destructive, Agent .0, with icon, icon only, loading, full width. |
| Split button | Page only | C | 5 | No screen has a default action with alternatives. |
| Floating action button | Page only | C | 5 | Desktop tool; screens use the Next best action button instead. |
| Link | New | R | 4 | Inline, standalone, external, visited. |
| Anchor link | New | R | 5 | Jump links in long pages such as the proposal and this page. |
| Back to top | New | R | 4 | Built from Button (icon) and Anchor link. |

### Text input

| Component | Status | Relevance | Phase | Notes |
|---|---|---|---|---|
| Textbox | Reuse (`TextField`) | R | 4 | |
| Textarea | Reuse | R | 5 | |
| Password | New (Textbox variant) | R | 5 | API keys in Settings. Show and hide, never pre-filled. |
| Search bar | New | R | 4 | Global search, Info registry, this page. |
| Input stepper | New (Textbox variant) | C | 5 | |
| Form field | Reuse (inside Field.jsx) | R | 4 | Label, helper, counter, error. All inputs sit inside it. |
| Combo box | New | R | 5 | Model selector, source picker. |
| Dropdown list | Reuse (`SelectField`) | R | 4 | |
| Multi-select | New | R | 5 | Built from Combo box and Chip. |
| Listbox | New | R | 5 | Global search results already use the pattern. |
| Tag input | New | R | 5 | Keywords, audiences. |

### Selection

| Component | Status | Relevance | Phase | Notes |
|---|---|---|---|---|
| Checkbox, Checkbox group | Reuse | R | 5 | Includes the indeterminate state. |
| Radio, Radio group | New | R | 5 | Includes radio cards with icons, as in the coding tool picker. |
| Toggle (switch) | Page only | C | 5 | Approved: skip in screens. |
| State switch | Page only | C | 5 | |
| Segmented button | Reuse | R | 5 | |
| Slider, Range | New | R | 5 | Pain point ratings, score weights. |
| Knob | Page only | C | 5 | |
| Picker, Wheel picker, Wheel date picker | Page only | C | 5 | |
| Date picker, Calendar, Date range | New | R | 5 | Native date input underneath. No date library. |
| Time picker | New | C | 5 | |
| File upload | Reuse (`FileDropZone`) | R | 5 | |

### Navigation

| Component | Status | Relevance | Phase | Notes |
|---|---|---|---|---|
| Navigation bar, Header | Reuse (app bar) | R | 5 | The dark top bar. |
| Navigation menu, Sidebar | Reuse (left rail) | R | 5 | |
| Menu, Submenu, Dropdown menu | Merge | R | 5 | UserMenu, SourcePicker. Light. |
| Contextual menu | Merge | R | 5 | The dark right-click menu (approved: dark only here). |
| Expandable menu | New | R | 5 | Built from Accordion and Menu. |
| Menu bar, Megamenu, Pie menu, Ribbon | Page only | C | 5 | |
| Tab bar with sub-tabs | New | R | 5 | One level of sub-tabs only. |
| Breadcrumbs | Page only | C | 5 | No screen needs them yet. |
| Pagination | New | R | 5 | Long tables and the Info registry. |
| Phase stepper | Reuse | R | 5 | With Next best action. |
| Tree view | Page only | C | 5 | |
| Skip link | New | R | 4 | "Skip to content", first in tab order. |
| Footer | Reuse (`AppFooter`) | R | 5 | |

### Overlays

| Component | Status | Relevance | Phase | Notes |
|---|---|---|---|---|
| Dialog, confirmation dialog | Reuse | R | 5 | |
| Overlay | Reuse (dialog backdrop) | R | 5 | |
| Popup | New | R | 5 | Replaces 6 hand-built panels. |
| Popup tip | New | R | 5 | First-run hints. |
| Tooltip | New | R | 5 | Icon-only buttons only (approved). |
| Drawer menu | Page only | C | 5 | |
| Side sheet | Reuse (Agent .0 panel, Outputs panel) | R | 5 | |
| Bottom sheet, Lightbox | Page only | C | 5 | ImageViewer stays as is. |
| Command palette | Reuse (Ctrl+K) | R | 5 | |

### Feedback

| Component | Status | Relevance | Phase | Notes |
|---|---|---|---|---|
| Snackbar | Reuse (Toast) | R | 5 | |
| Banner | New | R | 5 | Built from Inline message. `PracticeBanner` becomes one. |
| Alert, Inline message | New | R | 5 | One component, four tones (approved). |
| Progress bar | Reuse (Meter) | R | 5 | |
| Step progress | Reuse (`UnitMeter`) | R | 5 | |
| Spinner | Reuse (`Generating`) | R | 5 | |
| Skeleton | Reuse | R | 5 | |
| Empty state | Reuse | R | 5 | Always offers the action that resolves it. |
| Error state | New (Empty state variant) | R | 5 | Says what happened and the fix. |

### Content and data

| Component | Status | Relevance | Phase | Notes |
|---|---|---|---|---|
| Accordion | New | R | 5 | Over native `<details>`. |
| Card, Container | Merge | R | 5 | |
| Carousel | Page only | C | 5 | |
| Table | New | R | 4 | Sortable, selectable, sticky header, row actions, pagination, density, empty and loading. |
| Data list, Key-value list | New | R | 5 | |
| Stat tile | New | R | 5 | Built from Card, overline and a numeric value. |
| Badge, Tag, Chip | Merge | R | 5 | Badge for state, Tag for labels, Chip for filters and picks. |
| Avatar | Reuse (team presence) | R | 5 | |
| Divider | New | R | 5 | Hairline only. |
| Timeline | New | R | 5 | Activity log. |
| 2D matrix | Reuse (Pain and solution map, Feasibility board) | R | 4 | One component with labelled axes and a table view. |
| Charts | New | R | 5 | Uses the data palette above and the chart rules (one axis, labels, table view). |

### Utility

| Component | Status | Relevance | Phase |
|---|---|---|---|
| Scrollbar | New (thin, from tokens) | R | 4 |
| Icon | Reuse (lucide, 16 and 20 px, stroke 1.5) | R | 4 |
| Control (generic) | New (shared base for hit area, focus and disabled) | R | 4 |
| Visually hidden text | New (`sr-only` documented) | R | 4 |
| Focus trap | Reuse (inside Dialog) | R | 5 |

## 5. Built-from map

### General components

| Component | Built from |
|---|---|
| Back to top | Button (icon only), Anchor link |
| Password | Form field, Textbox, Button (icon only: show and hide) |
| Search bar | Form field, Textbox, Icon, Button (icon only: clear), Visually hidden text (result count) |
| Combo box | Form field, Textbox, Popup, Listbox |
| Multi-select | Combo box, Chip |
| Tag input | Form field, Textbox, Chip |
| Radio cards | Radio group, Card, Icon |
| Date range | Date picker x 2, Form field |
| Contextual menu | Menu (dark look), Divider, Icon |
| Expandable menu | Accordion, Menu |
| Tab bar | Control, Badge (counts) |
| Pagination | Button (tertiary), Dropdown list (page size) |
| Popup tip | Popup, Button |
| Banner | Inline message, Button |
| Error state | Empty state, Button, Link |
| Table | Control, Checkbox, Button (icon only), Pagination, Skeleton, Empty state |
| Stat tile | Card, overline text, numeric text |
| Timeline | Divider, Icon, Badge |
| 2D matrix | Card, Tag, Table (the accessible view) |

### PointZero components

| Component | Built from |
|---|---|
| Output chip, Pick chip | Chip, Icon |
| Start picker | Radio cards, Button |
| Your path editor | Dialog, Tab bar, Checkbox group, Output chip, Search bar |
| Phase stepper with Next best action | Tab bar, Badge, Button (primary) |
| Known, assumed and unknown tracker | Step progress, Tag, Popup tip |
| Basis and provenance label | Tag, Icon (you, AI, AI edited, from file) |
| Verdict badge | Badge |
| Provisional label | Tag |
| Freshness badge | Badge, Tooltip |
| Evidence card | Card, Provenance label, Badge, Button group |
| Hypothesis card | Card, Badge, Provenance label, Button group, Accordion |
| Pillar scorecard | Table, Badge, Stat tile |
| Why not Build? panel | Card, Data list, Link |
| Gap and exception list | Data list, Badge, Button |
| Review queue row | Table row, Badge, Provenance label, Button group |
| Draft card | Card, Badge, Provenance label, Button group (Apply, Edit, Discard, Undo) |
| Agent .0 panel | Side sheet, Tab bar, Textarea, Button (Agent .0), Draft card |
| Protection gate message | Inline message, Button |
| Health strip | Stat tile x 3, Badge |
| Activity log | Timeline |
| Report builder | Checkbox group, Card, Button |
| Model selector | Combo box, Badge |
| Anonymize indicator | Badge, Tooltip |

## 6. Phases 4 to 6

**Phase 4: foundations and the first set**

1. Add the new tokens and aliases to `tokens.css`, and apply the approved value changes:
   filled buttons, placeholder, section titles, "Open project" link, focus ring, eyebrow.
   This is the one step that changes existing screens. Then run every gate and check
   5182 in a temporary tab.
2. Build the page shell: route, sticky contents, search, downloads and back to top.
3. Write the foundations sections.
4. Build Button (states), Link, Textbox, Dropdown list, Search bar, Table and 2D matrix.
5. Build the three example screens: Decide, Review and Your path, from library parts with
   fake data.
6. Check every state of each component on the page at 1440 and 375 px, then report.

**Phase 5: the rest**

1. Build every remaining component in section 4.
2. Write the 24 PointZero component entries and the inventory table.
3. Report.

**Phase 6: QA**

1. Run an automated accessibility scan of the page (axe, if you approve installing it as a
   dev dependency, otherwise the browser's accessibility tree).
2. Walk through the page by keyboard.
3. Run the contrast script over every pair the page shows.
4. Check tokens, fonts and retired names.
5. Take screenshots.
6. Add a reuse check: a test that fails when a screen adds a raw button, input, select or
   hand-styled card outside the library. The existing ones go on an allow list that can
   only shrink, the same way `legacyFiles.mjs` works today.

**After phase 6: moving screens onto the library** (approved: one group at a time). Each
group runs the gates and is checked on 5182 before the next starts:

1. Buttons, links and fields
2. Radio groups, tabs and menus
3. Cards, badges and chips
4. Popups, accordions and tables
5. Messages, plus the agreed wording changes

That way the allow list empties step by step.

## 7. Decisions needed

1. **Overall:** approve this plan to start phase 4.
2. **The help link:** the page is reached from Help, with no top-bar item. Is that right?
3. **Section-title teal:** `#027081` (same hue, darker), shown in the mockup. Approve that
   value?
4. **Accessibility scanner:** may I add `axe-core` as a dev dependency for phase 6? It is
   used only in tests and never ships in the app. If not, I check by keyboard and with the
   accessibility tree only.
5. **"Page only" items:** 15 components are demonstrated on the page but not offered to
   screens (Knob, Pie menu, Ribbon and the others above). Keep them as working demos, or
   show a picture and guidance only? Working demos cost roughly a day more.

## Appendix A: derived ramps

Contrast is shown on white (`#FFFFFF`) and on the canvas (`#F3F7F7`). Text needs 4.5:1;
icons, borders and large text need 3:1.


### teal (primary)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#E8F6F7` | Defined | 1.11 | 1.03 |
| 100 | `#D9F3F4` | Derived | 1.16 | 1.08 |
| 200 | `#C0E0E3` | Derived | 1.40 | 1.30 |
| 300 | `#9CC7CA` | Derived | 1.84 | 1.70 |
| 400 | `#76ADB1` | Derived | 2.51 | 2.32 |
| 500 | `#4A9095` | Derived | 3.67 | 3.41 |
| 600 | `#006E74` | Defined | 6.03 | 5.59 |
| 700 | `#05585D` | Derived | 8.20 | 7.60 |
| 800 | `#024347` | Derived | 11.07 | 10.26 |
| 900 | `#002F35` | Defined | 14.40 | 13.35 |


### section-title teal (hue of #0193A9)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#E9FAFE` | Derived | 1.07 | 1.01 |
| 100 | `#D4F3FB` | Derived | 1.17 | 1.08 |
| 200 | `#B9E1EB` | Derived | 1.40 | 1.29 |
| 300 | `#92C8D4` | Derived | 1.84 | 1.70 |
| 400 | `#68AEBD` | Derived | 2.51 | 2.32 |
| 500 | `#0193A9` | Defined | 3.65 | 3.39 |
| 600 | `#027081` | Derived | 5.77 | 5.35 |
| 700 | `#005765` | Derived | 8.23 | 7.63 |
| 800 | `#04424D` | Derived | 11.10 | 10.29 |
| 900 | `#022F37` | Derived | 14.34 | 13.29 |


### magenta (Agent .0)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#F4EBF4` | Defined | 1.16 | 1.08 |
| 100 | `#FFE2FD` | Derived | 1.20 | 1.11 |
| 200 | `#F6C8F2` | Derived | 1.45 | 1.35 |
| 300 | `#E2A7DE` | Derived | 1.94 | 1.80 |
| 400 | `#CC84C9` | Derived | 2.72 | 2.52 |
| 500 | `#B45CB1` | Derived | 4.11 | 3.81 |
| 600 | `#963294` | Derived | 6.60 | 6.12 |
| 700 | `#881E87` | Defined | 8.13 | 7.53 |
| 800 | `#5D165C` | Derived | 12.11 | 11.22 |
| 900 | `#490447` | Defined | 15.09 | 13.98 |


### neutral (hue of #333E48)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#F3F7FB` | Derived | 1.08 | 1.00 |
| 100 | `#E9EDF1` | Derived | 1.18 | 1.09 |
| 200 | `#D4DADF` | Derived | 1.41 | 1.31 |
| 300 | `#B7BFC5` | Derived | 1.86 | 1.73 |
| 400 | `#9AA3AB` | Derived | 2.56 | 2.37 |
| 500 | `#7A858E` | Derived | 3.77 | 3.49 |
| 600 | `#59656F` | Derived | 5.97 | 5.53 |
| 700 | `#454E57` | Derived | 8.47 | 7.84 |
| 800 | `#333E48` | Defined | 10.92 | 10.12 |
| 900 | `#232A2F` | Derived | 14.55 | 13.48 |


### red (error)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#FFF4F2` | Derived | 1.08 | 1.00 |
| 100 | `#FEE7E3` | Derived | 1.18 | 1.10 |
| 200 | `#FECBC2` | Derived | 1.44 | 1.34 |
| 300 | `#F8A598` | Derived | 1.94 | 1.80 |
| 400 | `#E68172` | Derived | 2.71 | 2.51 |
| 500 | `#D05748` | Derived | 4.09 | 3.79 |
| 600 | `#B42318` | Defined | 6.57 | 6.09 |
| 700 | `#8E1910` | Derived | 9.14 | 8.47 |
| 800 | `#700D07` | Derived | 12.00 | 11.12 |
| 900 | `#530201` | Derived | 15.25 | 14.13 |


### amber (warning)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#FEF5EC` | Derived | 1.08 | 1.00 |
| 100 | `#FDE9D5` | Derived | 1.18 | 1.09 |
| 200 | `#EED4BA` | Derived | 1.42 | 1.32 |
| 300 | `#D9B795` | Derived | 1.88 | 1.74 |
| 400 | `#C2996E` | Derived | 2.60 | 2.41 |
| 500 | `#A97842` | Derived | 3.85 | 3.57 |
| 600 | `#8A5300` | Defined | 6.33 | 5.86 |
| 700 | `#6E4102` | Derived | 8.68 | 8.04 |
| 800 | `#553100` | Derived | 11.50 | 10.66 |
| 900 | `#3D2201` | Derived | 14.71 | 13.63 |


### green (success)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#E5FFEB` | Derived | 1.06 | 1.02 |
| 100 | `#D8F6DF` | Derived | 1.16 | 1.07 |
| 200 | `#BFE4C7` | Derived | 1.39 | 1.29 |
| 300 | `#9ACCA6` | Derived | 1.82 | 1.68 |
| 400 | `#73B384` | Derived | 2.47 | 2.29 |
| 500 | `#46975F` | Derived | 3.59 | 3.32 |
| 600 | `#007C3C` | Defined | 5.32 | 4.93 |
| 700 | `#025D2C` | Derived | 8.06 | 7.47 |
| 800 | `#024720` | Derived | 10.91 | 10.11 |
| 900 | `#003315` | Derived | 14.15 | 13.11 |


### blue-teal (info)

| Step | Value | Source | On white | On canvas |
|---|---|---|---|---|
| 50 | `#EDF9FF` | Derived | 1.07 | 1.01 |
| 100 | `#DBF1FB` | Derived | 1.17 | 1.08 |
| 200 | `#C2DEEB` | Derived | 1.41 | 1.30 |
| 300 | `#9FC4D5` | Derived | 1.85 | 1.72 |
| 400 | `#7BA9BE` | Derived | 2.54 | 2.36 |
| 500 | `#528CA5` | Derived | 3.71 | 3.44 |
| 600 | `#256C87` | Derived | 5.88 | 5.45 |
| 700 | `#005974` | Defined | 7.83 | 7.26 |
| 800 | `#0D4153` | Derived | 11.06 | 10.25 |
| 900 | `#032E3C` | Derived | 14.38 | 13.33 |
