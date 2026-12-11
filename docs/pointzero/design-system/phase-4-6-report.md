# PointZero component library, phases 4 to 6: report

2026-12-09. The library is live at `/design-system`, reached from a link on the Help page
(no top-bar item, as approved). Everything is uncommitted on `claude/pointzero-first-time-fixes`.

## 1. Commands and results

| Check | Command | Result |
|---|---|---|
| Lint (anchor rule included) | `npx eslint -c eslint.pointzero.config.js src/pointzero scripts/pointzero --quiet` | Clean |
| Design rules and contrast | `npm run check:pointzero-design` | PASS |
| Reuse check (new) | `npm run check:pointzero-reuse` | PASS, 198 one-offs on the allow list |
| Manifest | `npm run check:pointzero-manifest` | PASS, every anchor described |
| Terms, words, retired names | `check:pointzero-terms`, `-words`, `-names` | PASS |
| Bundle | `npm run check:pointzero-bundle` | PASS, every module is PointZero's own |
| Build | `vite build --config vite.pointzero.config.js` | OK |
| Tests | `npx vitest run src/pointzero` | 158 files, 1,336 tests passed, 1 skipped |
| Library tests | `views/__tests__/designSystem.test.jsx` | 6 of 6: catalog complete, wording rules, page renders, search, axe |
| Token parser | `core/__tests__/designTokens.test.js` | 7 of 7 |
| Axe in the browser (5182, isolated tab, WCAG 2.0 to 2.2 AA plus best practice) | axe-core 4.14 on `main` | 0 violations except 11 colour-contrast nodes, all inside `aria-hidden` pictures of disabled or page-only states (exempt: inactive or decorative) |
| Keyboard walkthrough | Tab from the top of the page | Skip link, header, then library search; 2 px focus ring in `--color-focus` on each; typing filters and announces "24 components"; Esc clears and keeps focus |
| Widths | 1440 and 375 px (device emulation) | No sideways scroll at either width; tables scroll inside their own box |

Screenshots: `docs/pointzero/design-system/screenshots/` (1440 top, 1440 named colours, 375 Button, 375 Table).

## 2. What was built

**Tokens** (`design/tokens.css`), all approved in phase 1:
- Filled buttons, the Open link, section titles and the focus ring now pass contrast.
- The eyebrow is retired.
- New: `--color-agent-*` aliases, semantic success, warning, error and info, the four-colour
  data palette, eight 50 to 900 ramps, and the spacing, density, breakpoint, layer, motion
  and border scales.
- Each token is commented Defined or Derived.
- The theme is now `@theme static`, so every token exists as a CSS variable.
- The logo dot and Home decorations kept their colour through a new `--color-signal`.

**The page** (`views/design-system/`):
- Sticky contents with search, the three downloads (tokens as CSS, tokens as JSON, component
  CSS, made in the browser from the app's own files), Back to top, foundations, 103
  component entries, the inventory table and three example screens (Decide, Review, Your path).
- Every value on the page is read from `tokens.css`; no colour is typed in the page.
- Colour shows:
  - the eight ramps, with contrast and source under each swatch
  - the semantic colours
  - every named app colour in eight families
  - the three Agent .0 gradients
  - the text and background pairs
  - the data palette

**103 entries**:

| Group | Entries |
|---|---|
| Actions | 6 |
| Text input | 11 |
| Selection | 14 |
| Navigation | 13 |
| Overlays | 9 |
| Feedback | 9 |
| Content and data | 12 |
| Utility | 5 |
| PointZero components | 24 |

By status: 40 reused as they are, 14 merged from copies, 37 new, 12 page-only pictures.

**34 new component files** in `design/components/`:
- Text and fields: TextLink, SearchField, PasswordField, NumberStepper, ComboBox, Listbox, MultiSelect, TagInput, FieldShell, Fieldset, CheckboxGroup, RadioGroup (with RadioCards), Slider (with Range), DateField (date, time, range)
- Tables and data: Table, Matrix, KeyValueList, StatTile, Timeline, Chart
- Navigation and overlays: Menu (menu button, context menu, expandable menu), Tabs, Pagination, Popup (with Popup tip), Tooltip, SkipLink
- Feedback and content: InlineMessage (with Banner), ErrorState, Accordion, Tag (Tag, FilterChip, PickChip), Divider
- Helpers: chartScale, fieldStyles, messageTones

No existing screen was changed, except the approved token values and the Help link.

**Replicas**: 18 of the 24 PointZero components are drawn as replicas built from library
parts. Each is captioned "Replica", because the real ones read project data or carry real
anchors. The page reads no project data and changes nothing.

## 3. Reuse findings

- **One-off controls in screens: 198 in 77 files.**
  - 93 raw buttons
  - 24 raw inputs
  - 16 raw selects
  - 7 raw textareas
  - 58 hand-styled cards
  - They are on `scripts/pointzero/reuseAllowList.mjs`. `check:pointzero-reuse` fails on any new one, and on a file that drops below its count until the list is lowered (`-- --shrink`), so the list can only shrink.
- **Duplicates removed so far: 0 in screens** (moving screens is the rollout, after this task).
  Inside the library, two copies of the field message line were merged into one (`FieldMessage`).
- **Duplicates the library now replaces:**
  - 14 merged entries, each naming its copies: for example 3 menus, 2 2D matrices, the provenance pills, the review rows, and 15 hand-built tables (now Table).
- **Found while building:**
  - The real phase stepper's locked tab uses `text-ink-muted` at 2.82:1 (`views/sprint/parts.jsx:312`). The tab is not disabled (selecting it explains why), so it needs 4.5:1. The library version uses `ink-soft`; the app's stays as is until the rollout.
  - `Segmented` is a radio group without arrow keys (Tab and Space only).
  - `EmptyState` always renders an `h2`, which breaks heading order inside sections.
  - `Card` is 18 px round; the plan is 8 px for cards and 10 px for containers.

## 4. Not verified

- Screen readers were not run (NVDA, VoiceOver). Roles, names and live regions were checked with axe and the accessibility tree only.
- jsdom renders the page without its token text, so the automated axe test covers the components but not the foundations; the browser scan covered both.
- 11 colour-contrast nodes inside decorative pictures were judged exempt, not changed.
- The downloads were built and wired, but no file was saved during the check.
- The new components have no permanent tests of their own for keyboard behaviour (combo box, multi-select, tag input, listbox, stepper, password, checkbox group, radio, sliders, date range). The library tests cover rendering, wording, search and axe only. Adding per-component tests should come before or with the rollout.
- The full page has about 15,000 elements; it renders in under 3 seconds in the browser, but jsdom tests on it are slow (about a minute).

## 5. Decisions needed

1. **Start the rollout?** Group 1: buttons, links and fields onto the library, gates and a 5182
   check after it, then group 2.
2. **Small fixes to shared components before the rollout** (each changes how existing screens
   look or behave slightly):
   - arrow keys in `Segmented`
   - a `headingLevel` prop on `EmptyState`
   - exporting the field frame from `Field.jsx`, so `FieldShell` goes
   - `Card` moving to 8 px corners
   - the locked phase tab moving to `ink-soft`
3. **Commit:** the work is ready to commit on this branch when you want it. Do not stage
   `docs/pointzero/design-system/mockup/` screenshots if you prefer to keep the repo lean.
