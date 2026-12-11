# PointZero component library, phase 1: source of truth

Status: for your approval. Nothing in the app was changed for this phase.
Date: 2026-12-09.

## How to read this

- **Defined**: taken from the repo (`src/pointzero/design/tokens.css`, `base.css`,
  `scripts/pointzero/check-design.mjs`) or from your prompt.
- **Derived**: computed by me. In this phase that is only the contrast ratios and
  the font measurements. No ramp steps or new colours are proposed yet.
- Every value your prompt lists matches the repo exactly (section 1), so there is
  no conflict on the core palette or the fonts.

## What I read

| Source | What it decides |
|---|---|
| `src/pointzero/design/tokens.css` | All 127 tokens: colour, type, weight, radius, shadow, motion, gradients. The only file allowed to hold colour values. |
| `src/pointzero/design/base.css` | Focus ring, selection colour, placeholder, tabular numerals, heading font, reduced motion. |
| `scripts/pointzero/check-design.mjs` | The design gate: colour, radius scale, weights, 14 px floor, no thick left borders, light only, 46 contrast pairs, fonts. |
| `scripts/pointzero/check-terms.mjs` and `src/pointzero/manifest/terminology.json` | One name per concept (32 terms), with words to avoid. |
| `docs/pointzero/usability/README.md` | The "understandable without asking" rule and its checks: one h1, at most one primary button, every control named, unassisted tasks. |

## 1. Your prompt's values against the repo

| Your value | Repo token | Match | Contrast on white (Derived) |
|---|---|---|---|
| Page `#FFFFFF` | `--color-page` | Yes | |
| Canvas panels `#F3F7F7` | `--color-canvas` | Yes | |
| Body text `#333E48` | `--color-ink` | Yes | 10.92:1 |
| Headings and main text `#231F20` | `--color-heading` | Yes | 16.30:1 |
| Soft text `#5C6670` | `--color-ink-soft` | Yes | 5.85:1 |
| Hairlines `#EBEBEB` | `--color-line` | Yes | 1.19:1 (decorative) |
| Primary teal `#006E74` | `--color-primary` | Yes | 6.03:1 |
| Tab tray `#E8F6F7` | `--color-primary-tint` (also `--color-validate-tint`) | Yes | |
| Active or selected `#171D2E`, white text | `--color-bar` | Yes | white on it 16.78:1 |
| Section-title teal `#0193A9` | `--color-title` | Yes | 3.65:1 (see open item 6) |
| Agent .0 accent `#881E87` on `#F4EBF4` | `--color-copilot` on `--color-copilot-soft` | Yes | 6.98:1 |
| Public Sans, Hanken Grotesk only | `--font-heading`, `--font-brand`, `--font-sans`, `--font-data` | Yes | |
| Light mode only | No dark tokens; the gate fails on any dark mode | Yes | |

## 2. Fonts (Derived from measurements on 5182)

| Check | Public Sans | Hanken Grotesk |
|---|---|---|
| Loaded locally (no network) | Yes, `@fontsource-variable/public-sans` 5.3.0 | Yes, `@fontsource-variable/hanken-grotesk` 5.3.0 |
| Tabular figures | Yes. "1111" and "8888" are 65 and 103 px wide by default, both 112 px with `tabular-nums` (also at 700). | Always. Its digits are one width by default (both 89.6 px); `tabular-nums` changes nothing and there are no proportional figures. |
| Licence | SIL OFL 1.1 (package `license` field and `LICENSE` file) | SIL OFL 1.1 |
| Embedding in PDF and PPTX | OFL 1.1 allows embedding in documents. The Reserved Font Name clause only matters if the font itself is modified. | Same |

`base.css` already turns on `tabular-nums` for `table` and `[data-numeric]`.

## 3. Open items for your decision (I follow the repo gates until you decide)

1. **Corner radius.** Your prompt says the gates allow 0 to 4 px. That changed on
   2026-12-05: the gate now allows the scale 0, 2, 3, 4, 6, 8, 10, 14, 18, 22 and
   24 px, plus `--radius-pill` for chips, badges and radio marks. In the app,
   containers use 10 px, entry cards 8 px, buttons are square (`rounded-none`), and
   pills are fully round. The `tokens.css` comment still says buttons are fully round;
   that comment is out of date. Which scale should the library follow?
2. **Font weights.** Your prompt says 300 to 600. The gate allows 300 to 700 (700
   added 2026-12-04). Keep 700 or drop it?
3. **`#939192` (`--color-ink-muted`).** It is 3.13:1 on white, 2.90:1 on the canvas and
   2.83:1 on the tray. That fails 4.5:1 for text everywhere, and fails 3:1 for UI parts
   on every background but white and tray. The repo uses it for placeholders, disabled
   text and control borders. Disabled text is exempt from WCAG; placeholder text is not.
   Options: placeholders move to `--color-ink-soft` (5.85:1), or it stays as it is.
4. **Filled button colour.** `--color-action` `#0097AC` with white text is 3.49:1 (hover
   4.31:1, pressed 5.40:1). It is a known, recorded exception, below AA's 4.5:1 for
   16 px semibold text. `--color-primary` `#006E74` would give 6.03:1. Keep the
   exception or move filled buttons to primary?
5. **Error colour.** `--color-drop-accent` `#F92C1F` is 3.88:1: fine for icons and
   borders (3:1), not for error message text (4.5:1). There is no error-text token.
6. **Section titles.** `--color-title` `#0193A9` is 3.65:1 on white and 3.39:1 on the
   canvas. The gate allows 3:1 for it, but section titles are set at 16 px semibold,
   which WCAG does not count as large text (that needs 18.66 px bold or 24 px), so
   they need 4.5:1.
7. **"Open project" link colour.** `--color-open` `#038EA1` is 3.90:1, under 4.5:1 for
   its text.
8. **Focus ring.** `--color-focus` `#0097AC` is 3.49:1 on white but 2.99:1 on the
   Agent .0 pill fill (`--color-copilot-soft`), just under the 3:1 a focus indicator needs.
9. **Text field edges.** `--color-line-field` `#D3D8DC` is 1.44:1, under 3:1 for a
   control boundary. This was your choice on 2026-12-05 (hover darkens, focus adds
   the ring). Keep it?
10. **Text below the 14 px floor.** `--text-chip` (13 px, starter chips and the
    Project audit) and `--text-eyebrow` (10 px, the project card's uppercase label
    "LOCAL RESEARCH ONLY"). The eyebrow also breaks sentence case. Keep both
    exceptions in the library, or retire the eyebrow?
11. **Token names with "copilot".** The Agent .0 tokens are named `--color-copilot`,
    `--color-copilot-soft` and so on. The library page shows token names as text,
    which would put "copilot" in the UI. Options: add `--color-agent-*` aliases and
    show those, or show the names as they are.

## 4. Missing: not defined anywhere (needs your call before I derive anything)

| What | What the app does today | Proposal for phase 3 (not done) |
|---|---|---|
| Colour ramps 50 to 900 | None. Each hue has 2 to 5 hand-picked steps (for example primary, hover, pressed, tint, soft). | Derive ramps for primary, Agent .0 magenta and neutral, anchored on the defined steps, checked with the palette validator, all labelled Derived. |
| Warning colour | No token. Amber appears only as `--color-presence-6` `#8A5300` (6.33:1). | You pick, or I derive one from `#8A5300`. |
| Error text colour | No token (see open item 5). `--color-presence-3` `#B42318` is 6.57:1. | You pick, or I derive one. |
| Success and info | Not named as such. `--color-build` (success-like, 5.32:1) and `--color-validate` (info-like, 7.83:1) exist as verdict colours. | Map success to build and info to validate, or define separate tokens. |
| Spacing scale | Tailwind's 4 px steps, no named tokens. Most used: 8, 12, 4, 6 and 16 px. | Name the steps the app already uses. |
| Breakpoints | Tailwind defaults (640, 768, 1024, 1280, 1536 px) plus two one-offs (399 and 560 px). | Name the defaults; fold or keep the one-offs. |
| Z-index | 16 ad hoc values, from `z-[1]` to `z-[10001]`. | A named layer scale (base, sticky, header, dropdown, overlay, dialog, menu, toast, guide). |
| Motion durations | No tokens. 150, 200, 300 and 500 ms in classes. Two easing tokens exist. Reduced motion turns animation off in `base.css`. | Name 150, 200 and 300 ms; check that the 500 ms uses are needed. |
| Border widths | No tokens. 1 px borders; 2 px focus ring with a 2 px offset (`base.css`). | Name them. |
| Density | Not defined. | Comfortable (today) and compact (tables), if you want both. |
| Data-visualization palette | None named. Candidates: the six presence hues (white text passes 4.5:1 on each) and the eight sticky-note pastels (fills only, need labels). | Validate a categorical set with the palette script; always paired with a word, icon or shape. |
| Scrollbar styling | None in `base.css` or `app.css`. Browser default. | Leave default, or style thinly from tokens. |

## 5. Already defined in `base.css` (Defined)

- Focus: `:focus-visible` gets a 2 px `--color-focus` outline, offset 2 px.
- Selection: `--color-primary-soft` background with `--color-ink` text.
- Placeholder: `--color-ink-muted`.
- Headings h1 to h6 use `--font-heading`; the page uses `--font-sans`.
- `table` and `[data-numeric]` use tabular numerals.
- Reduced motion turns off every named animation.

## 6. The full token list (Defined, read from tokens.css)

Contrast on white is Derived. Line numbers point into `src/pointzero/design/tokens.css`.
`--pz-shadow-card` is set at `:root` and softened under `.pz-classic` (home and sign-in).

### Colour (61)

| Token | Value | Contrast on white | What tokens.css says | Line |
|---|---|---|---|---|
| `--color-page` | `#FFFFFF` | 1.00:1 |  | 85 |
| `--color-ink` | `#333E48` | 10.92:1 | body text and icons (user, 2026-12-03) | 86 |
| `--color-heading` | `#231F20` | 16.30:1 | headings: darker than body, for hierarchy | 87 |
| `--color-ink-soft` | `#5C6670` | 5.85:1 |  | 90 |
| `--color-ink-muted` | `#939192` | 3.13:1 | placeholder and disabled only, never essential text | 91 |
| `--color-line` | `#EBEBEB` | 1.19:1 | borders and dividers | 92 |
| `--color-line-field` | `#D3D8DC` | 1.44:1 |  | 97 |
| `--color-subtle` | `#F3F2F4` | 1.12:1 | subtle panels, table stripes | 98 |
| `--color-canvas` | `#F3F7F7` | 1.08:1 | the page behind the white cards: a light teal-grey | 99 |
| `--color-bar` | `#171D2E` | 16.78:1 | the app bar (user, 2026-12-05, mockup) | 100 |
| `--color-bar-control` | `#2E3341` | 12.60:1 | square buttons and search on the bar | 101 |
| `--color-open` | `#038EA1` | 3.90:1 | "Open project" on the project cards (user, 2026-12-05); 3.9:1 on white | 102 |
| `--color-tray` | `#F9FBFB` | 1.04:1 | a soft hover and inset fill, lighter than the canvas (user, 2026-12-05) | 103 |
| `--color-primary` | `#006E74` | 6.03:1 |  | 105 |
| `--color-title` | `#0193A9` | 3.65:1 | headings and titles (user, 2026-12-06); 3.6:1 on white, so headings only, never body text | 106 |
| `--color-primary-hover` | `#005974` | 7.83:1 |  | 107 |
| `--color-primary-pressed` | `#002F35` | 14.40:1 |  | 108 |
| `--color-primary-tint` | `#E8F6F7` | 1.11:1 | selected rows, active step | 109 |
| `--color-primary-soft` | `#BFDBDC` | 1.46:1 |  | 110 |
| `--color-focus` | `#0097AC` | 3.49:1 | links and the focus ring | 111 |
| `--color-action` | `#0097AC` | 3.49:1 |  | 116 |
| `--color-action-hover` | `#00869A` | 4.31:1 |  | 117 |
| `--color-action-pressed` | `#007586` | 5.40:1 |  | 118 |
| `--color-copilot` | `#881E87` | 8.13:1 |  | 121 |
| `--color-copilot-tint` | `#FBF7FB` | 1.06:1 |  | 122 |
| `--color-copilot-soft` | `#F4EBF4` | 1.16:1 |  | 124 |
| `--color-copilot-line` | `#C591C4` | 2.55:1 |  | 126 |
| `--color-copilot-dark` | `#490447` | 15.09:1 |  | 127 |
| `--color-build` | `#007C3C` | 5.32:1 |  | 130 |
| `--color-build-tint` | `#E8F8F3` | 1.10:1 |  | 131 |
| `--color-build-accent` | `#01B27C` | 2.74:1 |  | 132 |
| `--color-validate` | `#005974` | 7.83:1 |  | 133 |
| `--color-validate-tint` | `#E8F6F7` | 1.11:1 |  | 134 |
| `--color-validate-accent` | `#0097AC` | 3.49:1 |  | 135 |
| `--color-park-tint` | `#F7F5EF` | 1.09:1 |  | 136 |
| `--color-park-accent` | `#BCAF8C` | 2.18:1 |  | 137 |
| `--color-drop-tint` | `#FFF2F0` | 1.09:1 |  | 138 |
| `--color-drop-accent` | `#F92C1F` | 3.88:1 | also errors and the destructive action | 139 |
| `--color-note-teal` | `#CEFFF1` | 1.09:1 | mint | 142 |
| `--color-note-yellow` | `#FFF1D0` | 1.12:1 | sand | 143 |
| `--color-note-magenta` | `#FFD0EC` | 1.36:1 | pink | 144 |
| `--color-note-blush` | `#FFD8CA` | 1.32:1 | peach | 145 |
| `--color-note-aqua` | `#CDFDFE` | 1.10:1 |  | 146 |
| `--color-note-lilac` | `#E7D5FF` | 1.37:1 |  | 147 |
| `--color-note-sky` | `#CBEDFE` | 1.23:1 |  | 148 |
| `--color-note-coral` | `#FECACB` | 1.45:1 |  | 149 |
| `--color-note-yellow-light` | `#FFF9EB` | 1.05:1 |  | 151 |
| `--color-note-sky-light` | `#EDF8FF` | 1.08:1 |  | 152 |
| `--color-note-magenta-light` | `#FFF0F8` | 1.10:1 |  | 153 |
| `--color-note-aqua-light` | `#EEFEFE` | 1.04:1 |  | 154 |
| `--color-note-coral-light` | `#FFF0F0` | 1.11:1 |  | 155 |
| `--color-note-teal-light` | `#EEFFF8` | 1.03:1 |  | 156 |
| `--color-note-lilac-light` | `#F6F0FF` | 1.12:1 |  | 157 |
| `--color-presence-1` | `#006E74` | 6.03:1 | teal | 161 |
| `--color-presence-2` | `#881E87` | 8.13:1 | magenta | 162 |
| `--color-presence-3` | `#B42318` | 6.57:1 | red | 163 |
| `--color-presence-4` | `#3B4CC0` | 7.04:1 | indigo | 164 |
| `--color-presence-5` | `#007C3C` | 5.32:1 | green | 165 |
| `--color-presence-6` | `#8A5300` | 6.33:1 | amber | 166 |
| `--color-claude` | `#B4532F` | 4.98:1 | the Claude mark (user, 2026-12-04) | 167 |
| `--color-provisional-tint` | `#F7F5EF` | 1.09:1 |  | 170 |

### Type scale (26)

| Token | Value | Note | Line |
|---|---|---|---|
| `--text-display` | `40px` |  | 54 |
| `--text-display--line-height` | `48px` |  | 55 |
| `--text-display--font-weight` | `600` |  | 56 |
| `--text-h1` | `32px` |  | 57 |
| `--text-h1--line-height` | `40px` |  | 58 |
| `--text-h1--font-weight` | `600` |  | 59 |
| `--text-h2` | `24px` |  | 60 |
| `--text-h2--line-height` | `32px` |  | 61 |
| `--text-h2--font-weight` | `500` |  | 62 |
| `--text-h3` | `20px` |  | 63 |
| `--text-h3--line-height` | `28px` |  | 64 |
| `--text-h3--font-weight` | `500` |  | 65 |
| `--text-lead` | `18px` |  | 67 |
| `--text-lead--line-height` | `26px` |  | 68 |
| `--text-lead--font-weight` | `600` |  | 69 |
| `--text-body` | `16px` |  | 70 |
| `--text-body--line-height` | `24px` |  | 71 |
| `--text-caption` | `14px` |  | 72 |
| `--text-caption--line-height` | `20px` |  | 73 |
| `--text-caption--font-weight` | `500` |  | 74 |
| `--text-chip` | `13px` |  | 77 |
| `--text-chip--line-height` | `18px` |  | 78 |
| `--text-chip--font-weight` | `500` |  | 79 |
| `--text-eyebrow` | `10px` | the project card's label, e.g. LOCAL RESEARCH ONLY (user, 2026-12-05; kept 2026-12-08) | 80 |
| `--text-eyebrow--line-height` | `14px` |  | 81 |
| `--text-eyebrow--font-weight` | `600` |  | 82 |

### Font weights (9)

| Token | Value | Note | Line |
|---|---|---|---|
| `--font-weight-thin` | `300` |  | 41 |
| `--font-weight-extralight` | `300` |  | 42 |
| `--font-weight-light` | `300` |  | 43 |
| `--font-weight-normal` | `400` |  | 44 |
| `--font-weight-medium` | `500` |  | 45 |
| `--font-weight-semibold` | `600` |  | 46 |
| `--font-weight-bold` | `700` |  | 47 |
| `--font-weight-extrabold` | `700` |  | 48 |
| `--font-weight-black` | `700` |  | 49 |

### Corner radius (10)

| Token | Value | Note | Line |
|---|---|---|---|
| `--radius-xs` | `4px` |  | 177 |
| `--radius-sm` | `6px` |  | 178 |
| `--radius-md` | `10px` |  | 179 |
| `--radius-card` | `8px` |  | 181 |
| `--radius-lg` | `14px` |  | 182 |
| `--radius-xl` | `18px` |  | 183 |
| `--radius-2xl` | `22px` |  | 184 |
| `--radius-3xl` | `24px` |  | 185 |
| `--radius-4xl` | `24px` |  | 186 |
| `--radius-pill` | `9999px` |  | 187 |

### Elevation (9)

| Token | Value | Note | Line |
|---|---|---|---|
| `--shadow-pop` | `0 2px 8px rgba(35, 31, 32, 0.08)` | popovers, menus, the Copilot panel | 193 |
| `--shadow-card` | `var(--pz-shadow-card)` |  | 197 |
| `--shadow-bar` | `0 -6px 16px -8px rgba(35, 31, 32, 0.16)` | a bar floating at the bottom of the screen | 198 |
| `--shadow-raised` | `0 8px 20px -6px rgba(35, 31, 32, 0.14), 0 2px 6px rgba(35, 31, 32, 0.06)` |  | 199 |
| `--shadow-lift` | `0 22px 40px -16px rgba(35, 31, 32, 0.30), 0 6px 14px -6px rgba(35, 31, 32, 0.12)` | a card's inner panel lifted on hover | 200 |
| `--shadow-button` | `0 1px 2px rgba(35, 31, 32, 0.12), inset 0 -1px 0 rgba(35, 31, 32, 0.12)` |  | 201 |
| `--shadow-tab` | `0 1px 2px rgba(35, 31, 32, 0.12), 0 0 0 1px rgba(35, 31, 32, 0.04)` |  | 202 |
| `--shadow-spotlight` | `0 0 0 9999px rgba(35, 31, 32, 0.32)` |  | 218 |
| `--shadow-control` | `inset 0 0 0 3px #881E87, inset 0 0 24px rgba(136, 30, 135, 0.28)` |  | 221 |

### Fonts, motion, gradients and other (12)

| Token | Value | Note | Line |
|---|---|---|---|
| `--font-sans` | `"Hanken Grotesk Variable", sans-serif` |  | 33 |
| `--font-heading` | `"Public Sans Variable", sans-serif` |  | 34 |
| `--font-brand` | `"Public Sans Variable", sans-serif` |  | 35 |
| `--font-data` | `"Hanken Grotesk Variable", sans-serif` |  | 36 |
| `--default-font-family` | `var(--font-sans)` |  | 38 |
| `--default-mono-font-family` | `var(--font-data)` |  | 39 |
| `--select-chevron` | `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16...` |  | 191 |
| `--gradient-copilot` | `linear-gradient(100deg, var(--color-primary) 0%, var(--color-copilot) 55%, var(--color-...` |  | 206 |
| `--gradient-agent` | `linear-gradient(135deg, var(--color-primary) 0%, var(--color-copilot) 100%)` |  | 209 |
| `--gradient-ai-wash` | `linear-gradient(135deg, var(--color-primary-tint) 0%, var(--color-copilot-tint) 50%, va...` |  | 212 |
| `--ease-out-soft` | `cubic-bezier(0.22, 1, 0.36, 1)` | hovers, presses, fades | 215 |
| `--ease-in-out-strong` | `cubic-bezier(0.83, 0, 0.17, 1)` | the Copilot panel: a slow start and a soft landing | 216 |
