# PointZero usability issues

The numbered usability issue list (Client Discovery update §5.5, rollout D0).
Every issue names the screen, the heuristic (§5.4) and requirement (§5.3) it
breaks, a severity, and when it is planned. Findings from the live sessions
in `test-kit.md` are added here with the same numbering.

**Baseline:** 2026-12-02, Phase D0. The heuristic review was done by
walking every screen in the running app (1440 × 900), with an automated audit
of each one (headings, primary buttons, unnamed controls, unlabelled fields,
text under 12 px, jargon without a definition), and checked again by tests:
`usabilityRules.test.jsx` (rules on every screen) and
`unassistedTasks.test.jsx` (the core tasks with no Copilot and no help).

**Severity** (Nielsen's scale): 0 not a problem · 1 cosmetic · 2 minor ·
3 major · 4 blocks the task.

**Status:** open · fixed (in D0) · planned (phase) · won't fix (with reason).

## Screens reviewed

| Screen | Main heading | Primary buttons | Unnamed controls | Undefined terms on screen | Words |
|--------|--------------|-----------------|------------------|---------------------------|-------|
| New sprint (home) | What problem do you want to solve? | 1 (Start) | 0 | verdict, stage, scorecard, discovery | 167 |
| Ideas | Ideas | 1 (New sprint) | 0 | none (pillar and evidence coverage defined) | 932 |
| Sprint: Define | the sprint's title | 1 (header action) | 0 | coverage, verdict, stage, assumption, evidence, discovery | 6,799 |
| Sprint: Analyse | the sprint's title | 1 (header action) | 0 | verdict, stage, evidence, scorecard, discovery | 416 |
| Sprint: Decide | the sprint's title | 1 (header action) | 0 | none (score, coverage, freshness, verdict defined) | 436 |
| Sprint: Build | the sprint's title | **2** | 0 | pillar, verdict, stage, assumption, evidence, scorecard | 1,093 |
| Sprint review | the sprint's title | 1 | 0 | verdict, stage, discovery | 47 |
| Review | Review | 0 | 0 | none | 18 |
| Compare | Compare sprints | 0 | 0 | verdict, backed, evidence | 196 |
| Settings | Settings | 0 | 0 | stage, provisional, evidence | 394 |
| Help | Help | 0 | 0 | coverage, verdict | 202 |
| Page not found | Page not found | 0 | 0 | none | 15 |

No screen had text under 12 px, an unnamed button or link, or an unlabelled
field (the one flagged, the hidden file input on Define, is opened by its
labelled Attach files button: not an issue).

## Issues

| ID | Screen | Heuristic | Req. | Sev. | Finding | Fix | Status |
|----|--------|-----------|------|------|---------|-----|--------|
| PZ-UX-001 | Sprint: Build | Minimal, relevant content | UX-10 | 2 | Two primary buttons: the header's next best action and Generate full kit. Checked in `usabilityRules.test.jsx` (listed as known). | One primary per view: the header's next action stays primary; page actions become secondary, or the header defers to the page's own main action. Fixed: where the screen has its own main action (Build's launch kit), the header's next step is secondary. | fixed (D1) |
| PZ-UX-002 | All sprint phases | Visibility of status | UX-1 | 2 | The one primary button is always the header's next best action (for example Retry, or Gather evidence), so the screen's own job never has the primary button. | Decide per phase which is the screen's one job, and make that the primary. Fixed: where the screen has the button for the next step (Run analysis, Gather evidence), that button is the primary and the header gives only the reason. | fixed (D1) |
| PZ-UX-003 | Sprint: Define, Build | Match with the user's language | UX-1 | 2 | Every phase's main heading is the sprint's title; Define and Build never say what to do on the screen (Analyse says "Analysis results", Decide "Score and verdict"). | A purpose line under the stepper per phase ("Define: say what the problem is and answer the questions"). | open |
| PZ-UX-004 | Sprint: Define | Minimal, relevant content | UX-6 | 3 | Each generated text is shown twice, as an editable raw box and as a formatted copy: about 6,800 words on one screen. | Formatted view by default; Edit opens the editor. Fixed for the questions and answers (2026-12-03): the answers are read first in two columns, Edit opens the text, and each question is shown once. Other generated texts still show both. | partly fixed |
| PZ-UX-005 | Sprint header, Analyse | Match with the user's language | UX-4, UX-18 | 2 | Stages were named by number ("Retry stage 2"). | The header now says "Retry Pain point map". Four uses remain in Copilot and Do it for me messages, recorded in the terminology baseline (which can only go down). | fixed (header); rest open |
| PZ-UX-006 | New sprint, Define, Analyse, Build, Compare, Settings | Match with the user's language | UX-4 | 2 | Terms are used with no inline definition on first use: stage, scorecard, discovery, assumption, provisional, backed. Only Ideas and Decide define their terms. | Inline definitions (the existing Term component) on first use on each screen; glossary entries for the missing terms. | open |
| PZ-UX-007 | Header, Ideas, cards, Compare | Consistency | UX-18 | 3 | One thing, two names: "New sprint", "Open sprint" and "Compare sprints", but the list is "Ideas" and the home link "Your ideas". | Decide the names when D1 adds projects (Evaluate an idea / Understand a client). Recorded as open in `terminology.json`. Decided 2026-12-02: "project" for both kinds; Ideas is now Projects and "sprint" left the UI (the terminology check keeps it out). | fixed (D1) |
| PZ-UX-008 | Decide, reports | Consistency | UX-18 | 2 | The verdict's reason said "Composite 58" while every screen says "Score"; the build kit, PowerPoint and PDF said "Composite score". | Now "Score 58…" and "Score" everywhere; the terminology check stops it coming back. | fixed |
| PZ-UX-009 | Copilot window | Consistency | UX-18 | 1 | "End Do It For Me" next to "Do it for me". | Now "Do it for me" everywhere; checked. | fixed |
| PZ-UX-010 | Review | Help users recognise, diagnose, recover | UX-7 | 1 | With nothing waiting, the screen says only "Nothing is waiting for you." | Say what appears here and why (Copilot's drafts and assumptions), and offer a way on (Your ideas). | open |
| PZ-UX-011 | Sprint: Analyse, Decide | Consistency | UX-8 | 2 | The header's next best action repeats a button on the screen: two "Run analysis" buttons on Analyse, two "Gather evidence" on Decide. Found by `unassistedTasks.test.jsx`. Breaks the rule "no duplicate buttons that go to the same place". | Hide the header action when the same action is on screen, or make the header point at it. Fixed: the header no longer repeats a button that is on the screen; `unassistedTasks.test.jsx` checks there is one Run analysis button. | fixed (D1) |
| PZ-UX-012 | All | Consistency | UX-2 | 2 | The three regions are not in the same place on every screen: Analyse and Decide have a fixed right column; Define, Build, New sprint and Ideas do not. | Decide the supporting panel's content per screen (status, evidence, help) and use the same column everywhere. D1: Analyse, Decide and the client Frame now share one right column, 340 px wide. Define, Build, New project and Projects still have none. | partly fixed (D1); rest open |
| PZ-UX-013 | Sprint phases | Visibility of status | UX-3 | 1 | Whether the local model is working shows only on New sprint (the model chip) or when it fails (banner); a sprint page doesn't say it is healthy. | A small health indicator in the header. | open |
| PZ-UX-014 | First run | Help and documentation | UX-14 | 2 | No first-run orientation; the practice sprint is only found inside Help. | Three skippable screens on first run, and the demo client (decided: fictional, ships). | planned (D6) |
| PZ-UX-015 | Copilot window | Flexibility without burdening novices | UX-4, UX-5 | 1 | Quick actions are shown as commands (/do, /improve, /improve title). | Plain labels ("Do it for me", "Improve the statement") with the command as a hint for experts. | open |
| PZ-UX-016 | Copilot window, Show me | Aesthetic and minimal design | §5.6 | 0 | Some motion is longer than 200 ms: the Copilot slide (0.52 s) and the guiding cursor (up to 0.9 s). | Your choice, 2026-12-02: kept. Everything else is 200 ms or less. | won't fix (decided) |
| PZ-UX-017 | Define, Analyse | Match with the user's language | UX-13 | 1 | Older content shows an "Origin not recorded" chip, which tells the reader nothing useful. | Hide the chip when the origin is unknown, or say "Written before PointZero recorded who wrote what". | open |
| PZ-UX-018 | Analyse | Recognition rather than recall | UX-5 | 1 | Re-run on each stage is an icon with a tooltip; a circular arrow is not universally understood. | Icon with the word "Re-run". | open |
| PZ-UX-019 | Copilot window | Minimal, relevant content | UX-6 | 1 | The empty Copilot window lists every command at once (/do /explain /improve …). | Three examples of what to ask; the full list behind "Commands". | open |
| PZ-UX-020 | New project: Your path | Minimal, relevant content | UX-6 | 2 | Every step repeated the same three depth descriptions; only 2 of 7 steps fitted on the first screen, so you could not see what you would get (curated path P6). | Depth explained once above the steps; one compact Depth row per step. | fixed (P6) |
| PZ-UX-021 | New project: Your path | Aesthetic and minimal design | UX-6 | 1 | Each step took about nine lines: name, why, three depth cards, then five actions on their own row. | See an example next to Why this?; depth and actions on one row. 5 of 7 steps now fit. | fixed (P6) |
| PZ-UX-022 | New project: Your path | Minimal, relevant content | UX-6 | 1 | The time choice was four cards with descriptions that said little ("Most paths fit"). | One row of four choices; the note after a choice says what changed. | fixed (P6) |
| PZ-UX-023 | New project: Your path | Minimal, relevant content | UX-6 | 1 | The project type was explained again right after the questions screen explained it. | The line stays; its explanation shows when you open Change. | fixed (P6) |
| PZ-UX-024 | New project: questions | Minimal, relevant content | UX-6 | 1 | The longest screen on the way (396 words): six questions, each with Why we ask, Skip and Let Copilot decide (as the spec asks). | Watch it in the sessions with people (curated-path-p6.md); if people stall, show Why we ask on demand. | open |

## Still to be found by people

The automated audit and this review cannot measure the targets in §5.5: the
five-second test, unassisted task completion, the System Usability Scale,
first-click accuracy, and the Copilot-off gap. They need sessions with
people, run with `test-kit.md`. Their findings are added here as PZ-UX-025
onwards.
