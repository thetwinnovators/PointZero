# Screen rollout, group 1: buttons, links and fields

2026-12-09. Uncommitted on `claude/pointzero-first-time-fixes`.

## Result

- One-off controls on the reuse allow list: **198 → 143**.
  - 46 controls moved onto the library.
  - 9 file and colour pickers no longer count: the library has no equivalent; file inputs stay hidden behind a Button.
  - Of the 143 left: 67 buttons, 11 inputs, 4 selects, 3 textareas, 58 cards.
- 9 hand-built links moved to `TextLink`. Five of them were copies of one external-source link, and two of those copies did not tell screen readers that the link opens a new tab.

## Library additions

- `Button variant="inline"`:
  - for an action inside or under a sentence ("Show all 12", "Open the file")
  - reads as a link (teal, semibold, always underlined, 16 px) but acts on the page
  - no height or padding; the label can wrap
- `Button variant="quiet"`:
  - for small tools: Copy, Preview, answer feedback, a toast's close
  - new sizes `xs` (24 px) and `icon-xs` (24 x 24)
- `SelectField size="sm"`: 32 px with 14 px text, for filters and dense rows.
- `TextLink`: on outside links, long titles wrap and the icon stays by the first line.
- `check-reuse.mjs` skips file and colour inputs.
- The library page shows the two new Button variants.

## What moved

| Kind | Where |
|---|---|
| Inline buttons (21) | ConflictCard (2), EntryCard, GapsPanel, QuestionCard, QuestionsToAsk, ResearchPhase, ScreenInventory, SourceDocs, FeasibilityBoard (2), ToastContainer, DoItPanel, HelpBrowser (3), PathScreen, DefinePhase, generated field preview, ReportButton, TeamBar |
| Quiet buttons (5) | Markdown code Copy and Preview, toast close, answer Copy and feedback |
| Links (9) | ClientResearch, ResearchSources, FromOtherProjects, AllSources, CopilotPanel sources, evidence source chip, DoItPanel settings, WhatsNew, missing project |
| Selects (12) | QuestionCard, QuestionsToAsk (3), PainSolutionMap (2), DoItPanel (2), image provider, context window, screenshot model, evidence kind |
| Text fields (6) | GroupResearch prompt, DraftCard (2), ImageViewer alt text, research query, feasibility score |
| Checkboxes (2) | IntentFix, research pillars |

## What looks different

- Link-style actions are always underlined. Before, about half of them were underlined only on hover. Size and weight are unchanged: base.css already made them 16 px semibold.
- The preview toggle under generated text: 16 px, semibold and underlined (it was 14 px plain).
- Fields:
  - square corners
  - the field border and inset shadow
  - 12 px side padding
  - labels in the standard 16 px semibold (several were 14 px grey)
- Text boxes with content show the library's "filled" look, a teal edge on a light teal fill. This covers the Agent .0 draft editors, so they now match every other filled field.
- The image alt text box shows the AI pill when the text is Agent .0's suggestion, in place of the old tinted background.
- Small tools:
  - icons are 16 px (were 12)
  - labels are semibold
  - the toast close is grey until hovered
- External links say "(opens in a new tab)" to screen readers, and visited ones turn the agent colour.
- Do it panel dropdowns: the words beside them ("At most", "Cursor") are no longer clickable labels. The dropdowns keep the same accessible names.

## Checks

- Lint, design, reuse, manifest, terms, words and names: all pass.
- Tests: 158 files, 1,336 passed, 1 skipped. Build and bundle: pass.
- Settings on 5182 (isolated tab): checked visually; the new dropdowns have their labels and hints. The axe scan found two problems that were there before this group and sit in files it did not touch:
  - the hidden company-logo file input has no label
  - the model radios are under the 24 px target size
- Not checked in the browser:
  - the client-project screens (Questions to ask, conflicts, reused sources): neither read-only project reaches them, so only their unit tests cover them
  - the Agent .0 panel's chat tools, which need a live answer

## Left for later groups

- **Group 2:** tabs, menus, radio chips, segmented filters.
- **Group 3:** cards, status badges with an overlaid select, filter chips, Show me chips.
- **Group 4:** accordions (BusinessSummary, Handoff tasks, pillar rows), tables.
- **Kept as they are:**
  - the inline title editor, the Agent .0 composer and the slide text editor, which are specialised editors
  - Home and sign-in, which are frozen
