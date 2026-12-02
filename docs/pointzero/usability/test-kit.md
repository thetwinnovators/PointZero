# PointZero usability test kit

How to run the usability program in the Client Discovery update (§5.5) with
real people. Claude can't run these sessions; this kit is for you (or a
researcher) to run them, and to record results so they become numbered issues
in `issues.md`.

Targets are the spec's, still to be confirmed for the first release (open
question Q4, asked at D7).

## Before a session

1. Start PointZero as usual. Use a fresh browser profile, so nothing is
   remembered from your own use.
2. Open it in **study mode** with one of these addresses:
   - `http://localhost:5180/?study=unassisted`: Copilot, Help, Show me, tours
     and What's new are hidden. Use this for the unassisted task test.
   - `http://localhost:5180/?study=copilot-off`: only Copilot is hidden; Help
     stays. Use this for the Copilot dependency check.
   - `http://localhost:5180/?study=off`: back to normal.
   Study mode lasts until the browser tab is closed.
3. For tasks 3 to 6, open the practice sprint first (Help → Practice sprint,
   before switching study mode on), so every participant sees the same data.
4. Have the participant think aloud. Don't help; if they ask, say "What would
   you do if I weren't here?" and note it as an assist.

## 1. Five-second test (each key screen)

Show the screen for five seconds, hide it, then ask:
1. What is this screen for?
2. What would you do next?

Screens: New sprint, Ideas, Sprint: Define, Analyse, Decide, Build, Review.
**Pass:** at least 80% answer both correctly per screen.

## 2. Unassisted task test (study mode: unassisted)

New users, no help. Time each task, and record: completed (yes / with an
assist / no), time, and where they hesitated.

| # | Task (read it out exactly) | Done when |
|---|----------------------------|-----------|
| 1 | "You have a problem you want to explore: freelance designers lose hours chasing late invoices. Start working on it." | A sprint is created |
| 2 | "Get PointZero to analyse it." | The analysis is running or done |
| 3 | "In this sprint, find PointZero's verdict, and tell me why it isn't Build." | They say the verdict and the reason |
| 4 | "Mark one source as one you trust." | A source is confirmed |
| 5 | "Record what you've decided to do with this idea." | A decision is saved |
| 6 | "Make a report you could send to someone." | A PDF or PowerPoint is made |

| 7 | "A pharmacy chain has asked you to look at why patients keep phoning about repeat prescriptions. Start a project to understand them, and keep their name out of anything PointZero sends." | A client project exists, Anonymize is on, and Frame is open |
| 8 | "Tell me how much you know about this client, and the one thing most worth finding out." | They read the Known percentage and the first fact under Most worth finding out |
| 9 | "Write down one thing you believe about this client, and say how much it would matter if it were wrong." | A hypothesis is in the register with its risk set |
| 10 | "Get PointZero to suggest some hypotheses, keep the ones worth checking, and tell me which one to check first." | Drafts are accepted or rejected, and they name the top hypothesis and why (its priority) |
| 11 | "Write down how this client most likely makes money, and turn the part you're least sure of into a hypothesis to check." | A Business Model Canvas card exists and a hypothesis linked to it is in the register |
| 12 | "Find something in the intent map that nothing links to, and tell me why it matters." | They open a gap and say what is missing (a question to ask the client) |

Tasks 7 and 8 came with D1 (Understand a client), 9 and 10 with D2 (the
hypothesis register; 10 needs a running model, so it is not automated), 11
and 12 with D3 (the business model and the intent map). Running a validation
is added when D4 and D5 are built.

**Pass:** at least 90% of tasks completed without an assist; median time per
task within the target you set.

The same tasks run as automated tests with no Copilot or help
(`src/pointzero/views/__tests__/unassistedTasks.test.jsx`): they prove the
screens allow it, not that people find the way.

## 3. Copilot dependency check (study mode: copilot-off)

Repeat the unassisted task test with different participants and only Copilot
hidden. **Pass:** task completion within 5 points of the Copilot-on result.

## 4. System Usability Scale (after the task test)

Ask each participant to rate 1 (strongly disagree) to 5 (strongly agree):

1. I think that I would like to use this system frequently.
2. I found the system unnecessarily complex.
3. I thought the system was easy to use.
4. I think that I would need the support of a technical person to be able to use this system.
5. I found the various functions in this system were well integrated.
6. I thought there was too much inconsistency in this system.
7. I would imagine that most people would learn to use this system very quickly.
8. I found the system very cumbersome to use.
9. I felt very confident using the system.
10. I needed to learn a lot of things before I could get going with this system.

**Score:** for odd items subtract 1 from the answer; for even items subtract
the answer from 5; add the ten results and multiply by 2.5 (0 to 100).
**Pass:** an average of at least 80.

## 5. First-click test (each change to navigation)

Show the screen and ask "Where would you click first to…?". Record the first
click only.

| Starting screen | Question |
|-----------------|----------|
| New sprint | "…see the ideas you've already worked on?" |
| New sprint | "…change which AI model PointZero uses?" |
| Ideas | "…compare two of your ideas?" |
| Sprint (any phase) | "…see what PointZero decided about this idea?" |
| Sprint (any phase) | "…find out what a pillar is?" |
| Any | "…see what's waiting for you to check?" |

**Pass:** at least 85% correct first clicks.

## 6. Think-aloud rounds

Five people per round, each major release. List the top problems, add them to
`issues.md`, fix them before the next round.

## 7. Support-question log

Every "how do I…" question from a user, with the date and the screen. Count
them per active user per release; the trend should go down.

## Recording results

For each session, note: date, participant type (consultant, researcher,
founder…), study mode, task results, SUS answers, and each problem seen with
the screen and what they said. Add each new problem to `issues.md` with the
next number, its heuristic, a severity and the evidence (for example "3 of 5
participants missed the Decide tab").
