# Project stages: the overview and the stage rail

Built 2026-12-09 from the approved mockup `docs/pointzero/mockups/project-stages.html`. The aim is less to take in at once. A project opens on an overview of stage cards, and inside a stage you see only that stage's work.

## The six stages

| Stage | Question | Tabs it holds |
|---|---|---|
| Brief & files | What do you already know? | Define, Business context |
| Discovery | Who has the problem, and what happens to them? | Problem definition, Research |
| Ideation | What could solve it, and why would they want it? | Ideate |
| Validation | What has to be true, and how will you check it? | Hypotheses & validation plan |
| Decision | Is it worth doing? | Decide |
| Build & hand over | What do you hand over? | Build |

A project shows only the stages its tabs are in. The tabs are still curated by the path, as before (`clientIdea.clientPhases`, `sprintFlow.PHASES`). Hypotheses & validation plan is on every path (user, 2026-12-08), so every project has Validation. When the path makes none of its outputs, the card says what it holds instead.

Assumptions and the review queue belong to the whole project. They stay in the header, not in a stage.

## Decisions

- The word is "Stage", not "Sprint": a sprint suggests a fixed block of time and dates.
- Someone invited to a stage can open the whole project. Their stage's card lists them. Someone invited from Share is on every stage, and so is the owner.
- Order is unchanged: a stage opens when one of its tabs is open, using the tabs' existing locks.

## Where it is

- `core/stages.js`: the stages, their state from the tabs' states, the current stage, each stage's outputs, and the rail's sub-tabs.
- `core/projectBrief.js`: the overview's facts, problem statement and brief lines.
- `core/team.js`: `stages` on a teammate, plus `inStage`, `stageMembers`, `inviteToStage`, `addToStage` and `removeFromStage`.
- `views/project/ProjectOverview.jsx`, `StageRail.jsx`, `StageInvite.jsx`, `project.pz.json`.
- `views/sprint/railContext.js`: with the rail on, `PhaseParts`, Validate and Business context hide their own sub-tab bars.
- `SprintWorkspace.jsx` and `ClientWorkspace.jsx`: no `?phase=` in the address means the overview. Links that name a phase still open that tab. New projects still open on Define.
