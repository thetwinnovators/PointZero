# Screen rollout, group 3: cards, badges and chips

2026-12-09. Uncommitted on `claude/pointzero-first-time-fixes`.

## Result

- One-off controls on the reuse allow list: **119 → 63**.
- About 55 hand-built cards are now the library `Card`. About 30 status pills are now `Chip` or `Tag`. Three single-choice chip rows are now `ChoiceChips`, and one on/off row is now `FilterChip`.
- The Agent .0 reply-formatting work that arrived in this worktree (`MessageParts.jsx`, `ui/chat/ReplyBody.jsx`) is on the library too:
  - your message bubble is a `Card`
  - "Based on" uses the inline Button
  - the [1] source marker uses the new Button `marker` look

## Library additions

- **`Card radius`:** "xl" (18 px, the default), "md" (10 px), "card" (8 px), "xs" or "none". This replaces the `rounded-*!` overrides.
- **`Chip`:**
  - tones success, warning, error, info, build, validate, park, drop and agent
  - a hover `title`
  - `className`
- **`ChoiceChips` (new):**
  - one choice from a row of chips, built as a radio group with arrow keys, Home and End
  - optional counts; size md (36 px) or sm (28 px, 13 px text)
  - the chosen chip is filled in the dot colour
  - focus stays on the chosen chip when the screen redraws, for example when the Projects filter has no matches
- **`Button variant="marker"` (new):** a source marker inside a sentence.
- **Library page:** shows the corners, the chip tones and two ChoiceChips rows.

## What moved

| Kind | Where |
|---|---|
| Cards | Business, Frame, From other projects, Gaps, Group research, Hypothesis card, Intent fix, Intent map nodes, Known tracker, Open assumptions, Question card, Questions to ask form, Research (8), Research sources, Screen inventory, Users, Validate, Value canvas, Pain and solution map, Scorecard, Do it, Help, Projects toolbar, Review hub, Intent discovery (5), Outputs rows, Proposal cover, Files, Personas form |
| Status pills → Chip / Tag | Hypothesis status, fact basis, conflict, needs review, intent map gaps, output status, stale outputs, freshness, backed or not backed, audit tags, review kinds, review count, outside services on/off, discovery ranks, score tag, Suggested interests |
| ChoiceChips | Projects "Show projects for", Project audit "Show", Questions to ask "Audience" |
| FilterChip | Questions to ask "Type" (switch off to see all types) |

## Left as they were

- **Do it answer options:**
  - ChoiceChips would mark an answer before you give one.
  - The arrow keys would skip to the next question.
  - The long answers need full-width rows that wrap.
- **Agent .0 quick replies:** these are actions that send a message, not chips.
- **Your path:** the step and output tiles have a 35% white fill you asked for, and the template and preset boxes have no shadow. Card would add both.
- **Build handoff prompt** (shadow on hover only), **the PDF count badge** (a filled number) and **the "Add a card to…" pills** (actions).
- **The picked-link chip in a question and the screenshot chip:** PickChip would rename their Remove buttons.
- **Two counted "cards" that are not cards:** the guide's keycap and the Projects page number.
- **Avatars, presence, step and level numbers, and the focus rings around status selects.**

## What looks different

- **Badges:** most become 20 px instead of 24 px, ink text on a tint, without outlines.
  - "Not backed" is now pale red.
  - Conflict and gap chips lose their coloured edges.
  - Output status marks are 20 px instead of 28 px.
- **Project audit:** the filter's chosen chip is filled in the dot colour instead of the dark heading fill. Its tags stay 13 px, as you decided on 2026-12-08.
- **Questions to ask:** the audience chips are 36 px radios, and the "Type" chip that is on shows a tick.
- **Outside services:** "Off" is a grey fill instead of a white outline.

## Checks

- **Gates:** lint, design, reuse (63), manifest, terms, words, names, build and bundle all pass.
- **Tests:** 162 files, 1,677 tests passed and 1 skipped (the count now includes the reply-formatting tests).
- **Browser, on 5182 in a temporary tab:**
  - the Projects page: chips, cards and the arrow keys across every filter, including empty ones
  - axe on the Projects page: the only findings are the two #008AAF items, your 4.0:1 exception
- **Not checked in a browser:** the client screens (Business, Research, Users, Validate and the rest). The read-only projects don't reach them. Their tests pass.
