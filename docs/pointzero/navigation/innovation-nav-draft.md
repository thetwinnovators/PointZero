# Project navigation: draft aligned to the discovery and ideation process

Status: draft for review, 2026-12-08. Nothing in the app has changed.

## 1. The process the navigation should follow

PointZero follows a double diamond, with validation before the build decision:

| Step | Diamond | Thinking | What the user does |
|---|---|---|---|
| Brief | Before the first diamond | Set up | Says what they want to do and adds files |
| Discover | Problem, first half | Diverge | Learns from people, the business and the market |
| Define | Problem, second half | Converge | Frames the problem, finds the pains that matter and states the intent |
| Ideate | Solution, first half | Diverge | Generates solution concepts and the value proposition |
| Validate | Solution, second half | Converge | Turns concepts into hypotheses and plans how to test them |
| Decide | Gate | Converge | Scores the idea, checks the evidence and makes the call |
| Deliver | After the gate | Build | Writes the PRD, readiness tasks and the report |

Each main tab should be one step. Each sub-tab should be one piece of work in that step.

## 2. Where today's navigation departs from it

**Idea project:** Define, Problem definition, Research, Analyze, Hypotheses & validation plan, Decide, Build.

**Client project (curated):** Define, Problem definition, Business & users, Analyze, Intent discovery, CX & UX research, Hypotheses & validation plan, Decide, Build.

| # | What is out of line | Where | Process step it belongs to |
|---|---|---|---|
| 1 | Problem definition comes before Research. It frames the problem before anyone has been interviewed. | Both | Discover comes before Define |
| 2 | Analyze holds work from four steps: Problem deconstruction and Pain points (Define), Solution concepts (Ideate), Feasibility and Scorecard (Decide), Report (Deliver). | Both | Split across Define, Ideate, Decide and Deliver |
| 3 | Competitors sits in Analyze, after the problem is framed. | Both | Discover |
| 4 | There is no Ideate tab. Solution concepts are a sub-tab called "Pain points & solutions" inside Analyze. | Both | Ideate |
| 5 | "Intent discovery" names two different things. In ideas it is the intent ladder, anti-goals, futures wheel and verdict on the request. In clients it is the user intent map and screen inventory. | Both | Ideas: Define. Clients: Discover (Intent map) |
| 6 | Analyze sits between Business & users and Intent discovery, so user research continues after the analysis. | Client | Discover should be finished first |
| 7 | CX & UX research mixes four steps: User interview and Heuristic review (Discover), Journey maps and Pain points (Define), Value proposition (Ideate), Research plan (Validate). | Client | Split by step |
| 8 | Personas sit in Business & users, away from the interview and empathy maps. | Client | Discover, with the interview |
| 9 | The Research tab shows "Done: Problem stated" when the questions are unanswered but any analysis output exists. The status falls back to the problem statement. | Idea | Status should be about answers. Seen in the Enhanced Telehealth project. |

What already fits:
- Define first, as the brief.
- Hypotheses & validation plan before Decide.
- Build locked until Decide gives a verdict.

## 3. Proposed navigation

The same seven-step spine is used for both project types. Tabs and sub-tabs stay curated to the project's path, as they are today. A tab or sub-tab with no output on the path is hidden, unless it already holds work.

### Idea project

```
1 Define                         Brief
    What you want to do
    Files
2 Research                       Discover
    User interview               questions, answers (live or simulated)
    Personas & empathy maps
    Intent map                   what each persona is trying to do; moved from Intent discovery's Intents
    Competitors & market         moved from Analyze
3 Problem definition             Define
    Problem framing              includes Problem deconstruction (stage 1)
    Pain points                  Pain point map (stage 2), moved from Analyze
    Intent discovery             intent ladder, anti-goals, futures wheel, verdict
4 Ideate                         Ideate (new main tab)
    Solution concepts            stage 3, moved from Analyze
    Value proposition            when on the path
5 Hypotheses & validation plan   Validate
    Hypotheses
    Questions to ask
    Research sources
6 Decide                         Decide
    Score and verdict
    Pillars and evidence
    Feasibility                  stage 4, moved from Analyze
    Assumptions
    Leadership decision
7 Build                          Deliver
    Launch readiness tasks
    Complete PRD
    Report                       stage 6, moved from Analyze
    Export
```

### Client project

The client project uses the same spine, plus Business context as a second Discover tab. Client sub-tabs are marked "client".

```
1 Define                         Brief
    Client intake                About the client, The problem, Goals and limits, People and channels
    Files
2 Business context               Discover: the business (was Business & users)
    Business model
    Operations
    Stakeholders
3 Research                       Discover: the people
    User interview
    Personas & empathy maps      moved from Business & users
    Intent map                   intent map and screen inventory (was the Intent discovery tab)
    Experience review            Heuristic review (client)
    Competitors & market
4 Problem definition             Define
    Problem framing
    Pain points                  journey maps with their pains, plus the Pain point map
    Intent discovery             the request's intent ladder, when on the path
5 Ideate                         Ideate
    Solution concepts
    Value proposition            moved from CX & UX research
6 Hypotheses & validation plan   Validate
    Hypotheses
    Questions to ask
    Research plan                moved from CX & UX research
    Research sources
7 Decide                         as in the idea project
8 Build                          as in the idea project
```

Naming rule for tab 3: it stays "Research". The CX & UX sub-tabs appear under it only when they are on the path, so the earlier rule (call it Research when only the interview is there) is met in every case.

### What the user sees per path (examples)

| Path chosen on Home | Main tabs |
|---|---|
| Evaluate an idea | Define, Research, Problem definition, Ideate, Hypotheses & validation plan, Decide, Build |
| Understand a client (no analysis) | Define, Business context, Research, Problem definition, Hypotheses & validation plan |
| Understand a client + Solve a problem | Define, Business context, Research, Problem definition, Ideate, Hypotheses & validation plan, Build |
| Understand a client + Validate an idea | Define, Business context, Research, Problem definition, Ideate, Hypotheses & validation plan, Decide |

## 4. What has to change for this to work (not done)

1. **Analyze is retired as a tab.** The six stages still run as one pipeline, because each stage reads the one before. Running and progress move to the header's Outputs menu, which already counts outputs ("1/10 done"). Each stage's result shows in the tab of its step. A stage that is running or has failed shows its status in that tab, with Retry.
2. **Order of work.**
   - Research moves before Problem definition. This is safe: the interview questions need only the problem statement from Define.
   - Problem deconstruction (stage 1) would run after the answers instead of before. Today the analysis already waits for at least one answer, so the order of the runs does not change.
3. **Status notes.** Each tab's done or to-do note describes its own work. For example, Research says "3 of 8 answered", never "Problem stated" (finding 9).
4. **Links and Agent .0.** The phase keys change for Ideate and Business context, and stage outputs get new homes. Every link, report section, Show me target and help entry that points at Analyze needs a new address.
5. **Old links.** `?phase=analyse` opens the tab that holds the stage asked for, or Problem definition by default.

## 5. Open questions

1. Is Ideate the right name for the new tab, or would you prefer "Solutions"?
2. Should Feasibility sit in Decide (as drafted, as evidence for the verdict), or in Ideate next to the concepts it rates?
3. For clients, keep Business context as its own tab (drafted), or fold it into Research as one more sub-tab?
