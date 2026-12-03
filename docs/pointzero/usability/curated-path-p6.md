# One start, curated path: P6 usability check

Phase P6 of the one-start, curated-path update: re-run the usability tests,
compare them with the baseline, and adjust. Run on 2026-12-03.

## What could and could not be run

The tests with people (the five-second test, first-click test, unassisted task
timing, SUS) were not run at P0, and they cannot be run here either. So
there is no baseline with people to compare against. Section 3 lists what to
run with people, and the targets to check.

What was run instead:

1. The same scripted walk, on the start screen as it was before P2 (commit
   `18c2c39f`) and as it is now. The script types a problem, then presses the
   screen's one primary button until a project is saved, and counts the
   words, controls and choices on each screen it passes.
2. A review of the new screens on the 5181 check server.
3. The automated checks: `unassistedTasks.test.jsx` (task 1 now goes from the
   start, through the questions and Your path, to a saved project, with
   Copilot and help hidden), `usabilityRules.test.jsx`, and the design, terms
   and names checks.

## 1. Before P2 and now

| Measure | Before (one composer) | P5 | After the P6 changes |
|---|---|---|---|
| Clicks from typing the problem to a saved project | 1 | 3 | 3 |
| Screens on the way | 1 | 3 | 3 |
| Words on the first screen | 52 | 61 | 61 |
| Words on the questions screen | none | 396 | 396 |
| Words on Your path | none | 375 | **263** |
| Controls on Your path | none | 58 | 58 |
| Steps visible on Your path without scrolling (1374 × 936) | none | 2 of 7 | **5 of 7** |
| You can see what you will get before you start | no | yes | yes |
| The saved project has a type, chosen outputs and a path | no | yes | yes |

Reading it:

- **Two more clicks buy the path.** Before, one click started a project that
  ran everything. Now the user passes the questions and sees the path, with
  the steps, the time and whether it ends in a verdict. Every question can be
  skipped, so the fastest route is still three clicks.
- **The path screen repeated itself.** Every step showed the same three depth
  descriptions (Quick, Standard, Deep), and the project type was explained a
  second time after the questions screen had already explained it. Only two
  steps fitted on the first screen. That fails the spec's five-second target:
  "say what you will get before starting".

## 2. What changed in P6

| ID | Change |
|---|---|
| PZ-UX-020 | Your path: depth is explained once, above the steps. Each step has one row, "Depth: Quick, Standard, Deep", with the check and the word "Selected". |
| PZ-UX-021 | Your path: "See an example" moved next to "Why this?". Depth and the step's actions share one row, so a step takes three lines instead of nine. |
| PZ-UX-022 | Your path: "How much time do you have?" is one row of four choices. The note shown after a choice says what changed. |
| PZ-UX-023 | Your path: "Looks like: Evaluating an idea. Change" without the explanation, which the questions screen has just shown. The explanation comes back when you open Change. |
| PZ-UX-004 | Define (decided earlier on 2026-12-03, now recorded): the answers are read first, in two columns, and Edit opens the text. The questions are shown once: when the answers below list them, the questions block is a line with Edit. |

## 3. Still to run with people (test-kit.md)

Targets from the spec (§8):

| Test | Screen or task | Target |
|---|---|---|
| Five-second test | Your path: "What will you get, and how long will it take?" | at least 80% correct |
| Five-second test | Questions: "What is this screen for?" | at least 80% correct |
| Unassisted task, Copilot off | "Start a project on this problem and get to the first result." | at least 90% without help; under 3 minutes to a confirmed path; under 10 minutes to a first output |
| First-click test | Your path: "…make this shorter, you only have 15 minutes" | at least 85% click the time choice |
| First-click test | Your path: "…add a competitor scan" | at least 85% click Edit path or Also available |
| Watched, not asked | How many people change the proposed path | tracked; 30 to 60% expected |
| Watched, not asked | Questions answered before the path | 5 or fewer on average |

Watch the questions screen in particular. It is the longest screen on the
way (396 words: six questions, each with "Why we ask", Skip and "Let Copilot
decide", as the spec asks). If people stall there, the first thing to try is
showing the "Why we ask" lines only on demand.
