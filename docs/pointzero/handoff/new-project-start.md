# Handoff: starting a new project

**Date:** 3 December 2026
**Branch:** `claude/pointzero-first-time-fixes`
**Scope:** The **New project** page (`/`), from the first words to the opened project. There are three steps: **Start**, **Questions** and **Your path**.

Everything in this flow runs on the user's computer. Questions, type inference and the path are worked out by rules in code, not by a model. The one exception is the optional **Improve** button, which asks Copilot.

---

## 1. User and system flow

Each lane shows who acts. **You** is the person starting a project. **PointZero** is the app, and every rule in its lane is deterministic code.

```mermaid
flowchart TB
  subgraph U[You]
    direction TB
    U1[Open New project]
    U2[Type a project name<br/>and describe the problem<br/>or pick a starter chip]
    U3[Optional: Improve with Copilot]
    U4[Continue]
    U5[Answer, Skip, or<br/>Let Copilot decide<br/>for each question]
    U6[Optional: Change the type<br/>under Looks like]
    U7[Optional: Edit the description]
    U8[Continue to your path]
    U9[Adjust the path:<br/>add or remove outputs,<br/>change a step in its dialog]
    U10{Start, Do it for me,<br/>or Save as draft?}
  end

  subgraph S[PointZero]
    direction TB
    S1[Show the start panel,<br/>name first]
    S2[Check the name and description<br/>validateNewSprint]
    S3[Read what the description already answers<br/>readStart: situation, no web search]
    S4[Pick questions not yet answered<br/>questionsToAsk, at most 7]
    S5[Record each answer as<br/>yours, skipped, or assumed<br/>decideFor]
    S6[Infer the project type<br/>and explain why<br/>inferProjectType + explainProjectType]
    S7[Add the client question<br/>if it is client discovery]
    S8[Recommend outputs<br/>recommend, fit to the time box]
    S9[Build the ordered path<br/>buildPath]
    S10[Save the project on this computer<br/>saveItem]
    S11[Open step 1 of the project]
    S12[Copilot fills Frame,<br/>each guess marked to check]
    S13[Show it in Your projects<br/>as a draft]
  end

  U1 --> S1 --> U2
  U2 -.-> U3 -.-> U2
  U2 --> U4 --> S2
  S2 -- missing or too short --> U2
  S2 -- ok --> S3 --> S4 --> U5
  U5 --> S5 --> S6
  S6 --> U6 -.-> S6
  S6 --> S7 --> U8
  U7 -.-> U2
  U8 --> S8 --> S9 --> U9 --> U10
  U10 -- Start --> S10 --> S11
  U10 -- Do it for me, client only --> S10 --> S12
  U10 -- Save as draft --> S10 --> S13
```

### The same flow, step by step

```mermaid
sequenceDiagram
  actor You
  participant UI as PointZero (screens)
  participant Rules as PointZero (rules in code)
  participant Store as Local server and database

  You->>UI: Project name and description
  UI->>Rules: validateNewSprint(title, statement)
  Rules-->>UI: ok, or the reason under the button
  You->>UI: Continue
  UI->>Rules: readStart(description)
  Rules-->>UI: answers already given (situation, research)
  UI->>Rules: questionsToAsk(answers, round 1)
  Rules-->>UI: the numbered questions
  loop each question
    You->>UI: answer, Skip, or Let Copilot decide
    UI->>Rules: decideFor(key) when Copilot decides
    UI->>Rules: inferProjectType + explainProjectType
    Rules-->>UI: "Looks like: …" with the reasons, changeable
  end
  You->>UI: Continue to your path
  UI->>Rules: recommend(answers), timeBox(minutes)
  Rules-->>UI: outputs and the path
  You->>UI: Start / Do it for me / Save as draft
  UI->>Store: saveItem(project, answers, path)
  Store-->>UI: saved
  UI-->>You: opens step 1, Frame, or Your projects
```

---

## 2. Screens

| Step | What you see | What you do | What PointZero does |
|---|---|---|---|
| **Start** | A **Project name** field, then **In your own words**, the starter chips and the intro line | Name the project, describe the problem, then **Continue** | Checks the name and the description. If either is missing, the reason shows under **Continue**. |
| **Questions** | A **Your project description** panel (name, text and **Edit**), then numbered glass panels, one per question. A sticky bottom bar holds **Back**, **Save as draft** and **Continue to your path**. | Answer, **Skip**, or **Let Copilot decide**. **Change** the type if it is wrong. | Asks only what the description did not answer. Explains the type from your intent and your words. The bar's caption shows the outputs the answers point to. |
| **Your path** | The recommended outputs in order, with the time box note | Add or remove outputs; **Change** opens a step in a dialog (depth, Skip for now, Remove); then start from the fixed bottom bar | Builds the path by rule and saves the project with the answers and the plan. |

### Questions (round 1, at most 7 across rounds)

| # | Key | Question | Copilot's default |
|---|---|---|---|
| 1 | `situation` | What's the situation? (validate my idea / a client's problem / improve my product / explore a domain) | explore |
| 2 | `known` | What do you already know? *(Optional)* | not applicable |
| 3 | `outputs` | What do you want to walk away with? | Not sure, recommend for me |
| 4 | `audience` | Who will see the result? | a client for client work, otherwise just me |
| 5 | `time` | How much time do you have now? | about an hour |
| 6 | `research` | Can PointZero search the web for recent sources? | No (the privacy-preserving choice) |
| R2 | `clientName` | One more, about the client *(only for client discovery)* | not applicable |

Question 3 (`outputChoices` in `core/questionnaire.js`) lists only the options that fit the situation, with **Not sure, recommend for me** last. The recommended option comes first, carries a **Recommended** label, and is pre-selected as Agent .0's choice until you pick one. Each option names what it makes.

| Situation | Options, recommended first |
|---|---|
| A client's problem | Understand a client's needs, Prep for a client meeting, Understand my users |
| My own idea, or exploring a domain | Should I build this?, Solve a problem, Understand my users |
| Improving my product | Understand my users, Solve a problem, Should I build this? |
| Not answered yet | All five |

If the description already answers a question, PointZero skips it. For example, "for a client" answers the situation, and "offline" answers the research question. The numbers follow the questions that are actually shown.

### Project type rules (`inferProjectType`)

| Answers | Type |
|---|---|
| You chose one under **Change intent** | Your choice always wins |
| Situation is a client's problem | **Client discovery** (no verdict, client name can be masked) |
| Situation is improving a product you have | **Idea and users** |
| Your own idea, and a client will see the result | **Idea and users** |
| Anything else | **Evaluating an idea** (can end in a Build / Validate / Park / Drop verdict) |

The **Looks like** text (`explainProjectType`) names what you said you want and quotes the words in your description that point to a client, a product or something to build. It then says what that means. If your words point to a different type, it tells you which one to pick under **Change intent**.

### Where each action goes

| Action | Result |
|---|---|
| **Start with step 1: answer the questions** (idea types) | `/sprints/:id?run=questions` |
| **Start with step 1: frame the client** (client) | `/sprints/:id?phase=frame` |
| **Do it for me** (client only) | `/sprints/:id?phase=frame`, with Copilot filling Frame and marking each guess |
| **Save as draft** | Saves the project, shows a toast, and opens **Your projects** (`/ideas`) |

---

## 3. Code map

| Area | File |
|---|---|
| Page, step state and saving | `src/pointzero/views/home/HomeView.jsx` |
| Question panels, option cards and the Looks like tag | `src/pointzero/views/home/StartQuestions.jsx` |
| Sticky bottom bar (solid, glass at the end of the form) | `src/pointzero/ui/StickyActionBar.jsx` |
| Questions, defaults, type inference and the explanation | `src/pointzero/core/questionnaire.js` |
| Name and description checks | `src/pointzero/core/newSprint.js` |
| Show me samples (`?sample=questions`) | `src/pointzero/core/startSample.js` |
| Help and Show me entries | `src/pointzero/views/home/home.pz.json` |
| Tests | `src/pointzero/views/__tests__/homeAndIdeas.test.jsx`, `clientDiscovery.test.jsx` |

## 4. Design decisions in this flow (user, 2026-12-03)

- Each question sits in its own glass panel. A teal square peeks out at the bottom left, and the section number sits at the top right. The description panel shows the logo's zero instead of a number.
- Question titles are teal. "(Optional)" sits beside the question.
- Answers have icons. **Not sure, recommend for me** uses the **.0 mark**, which means PointZero decides; sparkles are never used for this. Unselected cards have no outline and a 35 % white background.
- A question with three answers (time) uses three columns.
- Starter chips are 13 px, the one exception to the 14 px floor. The two lead labels are 18 px semibold.

## 5. Open items

- Unit tests for `readSignals` and `explainProjectType`. The rules are covered only through the page tests today.
- Round 2 only ever asks for the client's name. Any new round-2 question should keep the total at 7 or fewer.
