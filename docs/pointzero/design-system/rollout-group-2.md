# Screen rollout, group 2: radio groups, tabs and menus

2026-12-09. Uncommitted on `claude/pointzero-first-time-fixes`.

## Result

- One-off controls on the reuse allow list: **143 → 119**.
- 4 tab rows, 3 menus, 10 radio groups and 3 switches moved onto the library.
- Two radio groups were left as they were, with reasons below.
- The axe target-size finding on the Settings model radios is gone. Each model is now a 79 px card, and the whole card is the click target.

## Library additions

- **`TabList`:** a tab row that a screen places itself, keeping its own panels.
  - `look`: "tray", "underline" or "bar"
  - `tone="agent"` underlines in the Agent .0 colour
  - `idFor` and `panelFor` keep each screen's own ids
  - `onChange(id, how)` says whether a tab was clicked or chosen with the keyboard, so a section's parts scroll to the top on a click but not on the arrow keys
- **The "bar" look:** the dark bar of a section's parts. Its selected tab uses the dot colour, #008AAF.
- **Menus:**
  - `MenuButton trigger` takes a custom button: the account photo or a source chip
  - `MenuButton header` adds content above the items, in the same box, that is not part of the menu: who you are signed in as
  - Each menu item can carry its own `pzId`, `entityId` and `title`
  - `ContextMenu backdropPzId` names the backdrop
- **`Segmented`:** the arrow keys, Home and End move and choose, and only the chosen option is a Tab stop. This applies to every segmented control in the app.
- **`RadioCards`:**
  - `columns={1}` gives one option a line
  - the compact look still gives screen readers each option's description
- **The anchor check:** `anchorsIn` now reads `pzId: '…'` on menu items and `backdropPzId="…"`. It found four Build Generate buttons with no manifest entry, and those entries are now written.

## What moved

| Kind | Where |
|---|---|
| Tab rows | Agent .0 window (underline, Agent .0 tone), Help, discovery results, a section's parts (bar) |
| Menus | Account menu (photo trigger, header), "where this came from" picker, the guide's right-click menu (dark) |
| Radio groups | Settings model list and Ask before acting (cards, one a line), Do it "How to run it", file upload choice, evidence "Why it still holds", decision on Decide, coding tool on Build (compact cards), Your path timebox (compact cards) and depth (cards) |
| Switches (Segmented) | Evidence filter, benchmark on Pillars, Review "From" filter |

## Left as they were

- **File permission per row (`define.files.permission`):**
  - Both options carry the file id as their anchor, and the library would add a prefix.
  - The disabled option explains itself in a tooltip.
  - Needs: an entity-id override and per-option titles on `RadioGroup`.
- **What-if score picker (`decide.whatif.pillar`):**
  - 11 options from 0 to 10, with the real score underlined.
  - Segmented is for 2 to 4 options, and radio marks would make 11 per row.

## What looks different

- Tab rows are 40 px with a 2 px underline. Before, the Agent .0 window tabs were 48 px with a 4 px underline.
- The Agent .0 window, Help and discovery tabs now support the arrow keys, Home and End.
- **Decide's decision and Do it's mode:** round radio marks instead of chips.
- **Settings model list:** size, Recommended and Thinking model move to a line under the name.
- **The coding tool's explanation:** a caption under the row instead of a tooltip on each button.
- **Review's "From" filter and the evidence filter:** the grey segmented track.
- **The guide's right-click menu:**
  - Tab closes it.
  - Typing a letter jumps to an item.
  - A fix is a plain item.
  - "Unavailable" is no longer written next to disabled items; the reason still shows once under the run.
- **The "where this came from" picker:** focus starts on the first item, and the labels are body size.

## Colour changes asked for during the rollout

- The dot colour (`--color-signal`) is now **#008AAF**. It is used for:
  - the logo dot, the splash and empty-state points
  - the Home corner square
  - the nav underline
  - exported logos
- Filled buttons (`--color-action`) are **#008AAF**, hover #007A9B and pressed #006A87.
- The selected part tab, the selected bar segment and the selected project filter chip use #008AAF.
- **Contrast:** white text on #008AAF is **4.0:1**, under the 4.5:1 AA minimum for 16 px semibold text. The design check records it as a user exception. Hover and pressed still pass. #007A9B (4.9:1) is the nearest shade that passes.

## Project card labels (asked for during the rollout)

- The project cards' metric labels are now 13 px, bold, uppercase with 0.04em letter spacing, in a new lighter grey `--color-ink-faint` (#6B7580, 4.7:1 on the white card).
  - This covers Verdict score and What you know, and on idea cards Score, Pillars and Evidence, so the row matches on every card.
- 13 px uses the existing small-text exception, now noted in `tokens.css`.
- Screenshot: [rollout-group-2-cards.png](rollout-group-2-cards.png).

## Checks

- **Gates:** lint, design, reuse (119), manifest, terms, words, names, build and bundle all pass.
- **Tests:** 158 files, 1,336 tests passed and 1 skipped.
- **Browser, on 5182 in a temporary tab:**
  - Settings radios and axe. The only finding left is the existing logo file input with no label.
  - The account menu: its header, arrow keys, Escape, and focus returning to the photo.
  - A section's parts on a read-only project: the arrow keys move without scrolling, the address updates, and the panel shows.
  - The Agent .0 window tabs and the Help tabs.
- **Not checked in a browser:** the "where this came from" picker and the right-click menu. The read-only projects don't reach the client screens. Their tests pass.
