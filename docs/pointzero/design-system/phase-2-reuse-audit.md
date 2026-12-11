# PointZero component library, phase 2: reuse audit

Status: for your approval. Nothing in the app was changed for this phase.
Date: 2026-12-09. Builds on the approved phase 1 decisions (`phase-1-source-of-truth.md`).

## How this was measured

- Read-only scripts over the 142 `.jsx` files in `src/pointzero` (tests skipped).
- "Uses" counts JSX tags such as `<Button`, not imports.
- "Raw" means a plain HTML element written in a view instead of a design component.
- "Hand-styled look-alike" means an element whose classes copy a card, pill or popover look
  without using the component. Spacing and width classes are ignored, so two cards that
  differ only in margin count as one class set.

## 1. The short version

- **Buttons and text fields are well reused.** `Button` is in 91 files (564 uses), `TextField`
  in 27. Five button variants cover everything: tertiary 261, secondary 174, primary 66,
  agent 41, destructive 11.
- **Tabs, menus, radio groups, tables, disclosures and inline messages have no component.**
  Each screen builds its own: 5 tab bars, 3 menus, 9 radio groups, 15 tables,
  15 disclosures and 80 status or alert messages.
- **Cards and pills drift.** 33 hand-styled cards use 19 different class sets with four
  different corner radii (4, 8, 10 and 18 px) for the same white card. 23 hand-styled pills
  use 22 class sets.
- **One true duplicate:** two `FileTypeIcon` components with different looks. Home uses one
  (`ui/`), Sources and Attachments use the other (`design/components/`).
- **Wording drifts for the same action:** five words for removing something, three for
  backing out, four for trying again, six for going somewhere (section 4).

## 2. What exists today

### Design components (`src/pointzero/design/components`)

| Component | Files using it | Uses | Verdict |
|---|---|---|---|
| Button | 91 | 564 | Keep. Add an icon-only size (section 3). |
| TextField, TextArea, SelectField, Checkbox | 27, 18, 8, 8 | 70, 30, 20, 15 | Keep. Move the raw fields onto them. |
| Dialog | 19 | 22 | Keep for modals. |
| EmptyState (uses EmptyPictogram inside) | 10 | 20 | Keep. It enforces "no dead ends" through its `action`. |
| TrayCard, TrayPanel | 7, 4 | 19, 5 | Keep. Fold into Card as a variant. |
| Card | 3 | 8 | Keep, and make it the one card (section 3). |
| Chip, StatusChip, VerdictBadge, PendingReview | 10, 3, 3, 6 | 18, 4, 3, 6 | Merge into Badge and Chip. |
| OriginChip, AiPill, AIContent | 8, 5, 4 | 11, 7, 5 | Keep. These are the "where it came from" markers; their meaning is a product rule. |
| Segmented | 12 | 13 | Keep for in-content view switches. |
| Generating, Skeleton | 16, 6 | 18, 14 | Keep (loading). |
| Meter, UnitMeter, UnitMark | 3, 3, 1 | 3, 3, 1 | Keep (data). |
| Term | 2 | 10 | Keep. |
| FileTypeIcon | 2 (+1 for the `ui/` copy) | 5 | Merge the two copies into one. |
| Logo parts, TechFrame, DataChip, CardBanner, waves, Splash | 1 to 7 | 1 to 7 | Brand and landing pieces. Show them on the page, don't extend them. |

### Shared pieces in `src/pointzero/ui`

`CopyButton`, `DictateButton`, `EditableTitle`, `FileDropZone`, `GlobalSearch`,
`StickyActionBar`, `ToastContainer`, `PracticeBanner`, `AppFooter`, `Markdown`. These are
reusable already and should appear on the library page. `Markdown` (chat replies) belongs to
the separate chat-formatting session; the library will show it but this task won't change it.

## 3. The merged component list

Each row is one component for the library. **Reuse** means it exists and only needs
documenting. **Merge** means several existing pieces become one. **New** means nothing
exists, and the "Replaces" column lists the hand-built copies it would retire.

### Actions

| Component | Status | Replaces or covers | Notes |
|---|---|---|---|
| Button | Reuse | 95 raw `<button>` in 52 files to review | Variants stay: primary, secondary, tertiary, agent, destructive. Primary moves to `#006E74` (approved). Many raw buttons are row clicks or icon-only buttons; those move to IconButton or stay raw by rule. |
| IconButton | New (size of Button) | Icon-only raw buttons in UserMenu, CopilotPanel, HelpBrowser, TeamBar | Needs an `aria-label`, and a 40 px hit area even when the icon is 16 px. |
| CopyButton, DictateButton | Reuse | | |
| Link | New | 14 raw `<a>` in 12 files | 16 px teal semibold, per the typography rule. External links get an icon and open safely through `ui/safeUrl.js`. |

### Inputs

| Component | Status | Replaces or covers | Notes |
|---|---|---|---|
| TextField, TextArea | Reuse | 24 raw `<input>` in 17 files, 7 raw `<textarea>` in 6 | Placeholder moves to `#5C6670` (approved). |
| SelectField | Reuse | 16 raw `<select>` in 11 files (QuestionsToAsk 3, PainSolutionMap 2, DoItPanel 2, SettingsView 2) | |
| Checkbox | Reuse | | |
| RadioGroup | New | 9 hand-built radio groups: PillarsPanel, DoItPanel, StartQuestions, IdeasView, PathScreen, AttachmentsPanel, DecidePhase, EvidencePanel, Handoff | Two looks: plain radios, and **RadioCards** (selection buttons with an icon, like the coding tool picker in Launch readiness tasks). |
| Switch | New | None yet (the per-tool MCP switches are checkboxes) | Only if you want on and off settings to look different from checkboxes. Otherwise skip. |
| SearchField | New | GlobalSearch input, Info registry search, path search | A text field with a search icon, a clear button and a result count. |
| FileDropZone | Reuse | | |

### Navigation

| Component | Status | Replaces or covers | Notes |
|---|---|---|---|
| Tabs | New | 5 hand-built tab bars: PhaseParts (sub-tabs), DefinePhase, parts.jsx, CopilotPanel, HelpBrowser | One keyboard model (arrow keys, Home, End). Follows your "sub-tabs only, no sub-sub tabs" rule. |
| Segmented | Reuse | | For switching views inside one section, never as a second tab row. |
| Menu | Merge | UserMenu, SourcePicker, GuideLayer (right-click menu) | See decision B. |
| Breadcrumb or back link | Not needed | | No screen uses one today. Listed so the page can say so. |

### Containers

| Component | Status | Replaces or covers | Notes |
|---|---|---|---|
| Card | Merge | Card, TrayCard, 33 hand-styled cards in 21 files | Two paddings only: standard (16 px) and roomy (24 by 20 px). One radius: 10 px for containers, 8 px for entry cards (approved scale). Today the same white card uses 4, 8, 10 and 18 px. |
| TrayPanel | Reuse | | The tinted panel that holds cards. |
| Dialog | Reuse | | Modal only. |
| Popover | New | 6 non-modal `role="dialog"` panels: PainSolutionMap, StickyNote, FlagDialog, AttachmentsPanel, ReportButton, PresenceLayer; 10 hand-styled `shadow-pop` boxes in 8 files | Anchored, closes on Escape and outside click, returns focus. |
| Disclosure | New | 15 `<details>` in 14 files (TeamBar 2, ClientResearch, QuestionCard, ResearchSources, DraftCard, WhatsNew and others) | Keeps native `<details>` underneath; one chevron, one spacing. |
| StickyActionBar | Reuse | | |

### Data display

| Component | Status | Replaces or covers | Notes |
|---|---|---|---|
| Table | New | 15 raw `<table>` in 12 files (ResearchPhase 2, IdeaTable 2, ResearchSources, ScreenInventory, FeasibilityBoard and others) | Tabular numerals on, header style, row hover, an empty row that offers the action. |
| Badge | Merge | StatusChip, VerdictBadge, PendingReview, 23 hand-styled pills | For states. Always a word, never colour alone. |
| Chip | Reuse | | For tags and filters, removable or selectable. |
| OriginChip, AiPill, AIContent | Reuse | | Product rule: shows where a fact came from. |
| Meter, UnitMeter, UnitMark | Reuse | | |
| FileTypeIcon | Merge | The `ui/` and `design/components/` copies | Decision C. |
| Term | Reuse | | |

### Feedback

| Component | Status | Replaces or covers | Notes |
|---|---|---|---|
| InlineAlert | New | 48 `role="status"` and 32 `role="alert"` messages in about 50 files, each styled by hand | Four tones: info, success, warning, error. Error text uses the new `#B42318` token (approved). Each has an icon and a word, never colour alone. Always offers the next action when there is one. |
| Toast | Reuse | `ui/ToastContainer` | |
| EmptyState | Reuse | | |
| Generating, Skeleton | Reuse | | |
| Tooltip | New, optional | None today (no `role="tooltip"`) | Only for icon-only buttons. Never holds information that isn't available another way. |

## 4. The same action in different words

Plain-text button labels only (101 distinct labels). These are the clashes worth a rule.

| Job | Labels in use today | Proposed rule |
|---|---|---|
| Remove something | Delete (EntryCard, HypothesisCard, QuestionCard), Reject (EntryCard, HypothesisCard), Dismiss (IntentFix, Suggested), Discard (QuestionCard, DraftCard), Remove token | Keep four words, each with one meaning. **Delete** removes your own record. **Reject** turns down an Agent .0 suggestion. **Discard** throws away an unsaved draft. **Dismiss** hides a notice. "Remove" folds into Delete. |
| Back out | Cancel (15 files), Close (4), Done (1), Skip (1) | **Cancel** leaves without saving. **Close** shuts something you only read. **Done** finishes a task that saved as it went. |
| Try again | Try again (9 files), Retry (DoItPanel), Run stage 4 again, Run stage 6 again, Run discovery again | **Try again** after a failure. **Regenerate** (with the shield icon) for redoing a success. "Retry" and "Run stage N again" become one of those. |
| Add | Add a UI intent (ScreenInventory) and Add an intent (UsersPhase) for the same thing; Add evidence and Add your own evidence | One label per object: **Add an intent**, **Add evidence**. |
| Go somewhere | Go to X, Open X, Show X, Show me, See, View, Go to it, Open it in its project, Open the project | **Go to <place>** moves within the app. **Open** opens a document or record. **Show me** stays the glossary term for jumping to an output. Never a bare "Go to it". |

Approved terminology (32 terms in `terminology.json`) already covers "Show me", "Do it for
me", "Agent .0" and others; the library page will list them.

## 5. Decisions needed before phase 3

A. **How far phase 5 and 6 go.** Your prompt says "apply these reusable components to the
   project". The full sweep touches roughly 100 files. Options: every screen in one pass;
   or one family at a time (buttons and fields first, then tabs and menus, then cards and
   alerts), with gates and a check on 5182 after each.

B. **Menus.** The right-click menu is now dark, by your request. The user menu and source
   picker are light. Should Menu have a dark look only for the right-click menu, or should
   every menu go dark?

C. **FileTypeIcon.** Keep the newer one (`design/components`, 2026-12-08: shape by file
   family, colour as a cue, type written beside it) and move Home onto it? Home only changes
   when you ask, so this needs your yes.

D. **Wording rules.** Adopt the rules in section 4? Changing a label changes visible text on
   existing screens, so they would land with phase 6, not before.

E. **Optional pieces.** Switch and Tooltip are only worth building if you want them. My
   recommendation: skip Switch, build Tooltip for icon-only buttons only.
