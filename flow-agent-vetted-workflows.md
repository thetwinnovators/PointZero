# Flow Agent Vetted Workflows Framework

Flow Agent should not present a public library of generic automations, alerts, or thin notification cards. It should expose a smaller, higher-quality set of agent-grade workflows that behave like services, produce meaningful outputs, and help the user make progress, save time, build brand, surface opportunities, or make better decisions.[cite:1840][cite:1923][file:1931]

The current workflow model is still shaped by classic automation patterns such as triggers, conditions, emails, notifications, PDFs, app pushes, and browser actions.[file:1931][file:1932] Those primitives are still useful, but they should become implementation details behind the scenes rather than the product's main value proposition.[file:1931][cite:1840]

The replacement direction is to remove the current listed workflows and replace them with vetted, service-oriented workflows that think through problems, recommend next steps, create assets, and recover gracefully when something fails.[cite:1840][cite:1922][cite:1926]

## Core product standard

A workflow is publishable only if its primary output is more valuable than the notification used to deliver it.[cite:1840][cite:1926]

Every approved workflow should meet these standards:

- Produces a real deliverable, not just a ping or label.[cite:1923][cite:1926]
- Has a clear service goal tied to time savings, revenue, opportunity, brand growth, or decision quality.[cite:1840]
- Can explain why it ran, what it produced, and what should happen next.[cite:1923][file:1934]
- Supports validation, fallback behavior, and meaningful failure reporting.[cite:1923][cite:1926]
- Uses notifications as a secondary channel, not the main product experience.[cite:1840][cite:1926]

## Publish-review pipeline

Before a workflow appears in the visible library, it should pass through a five-stage vetting pipeline.[file:1931][cite:1923]

### 1. Draft

The workflow is created in the builder with a clear objective, defined inputs, output contract, execution trigger, and approval requirement when relevant.[file:1931][cite:1923]

Required draft fields:

- Workflow title
- Problem it solves
- Primary output
- Trigger type
- Required tools and integrations
- Success criteria
- Failure conditions
- Retry policy
- Approval requirement
- Expected user benefit

### 2. Simulate

The workflow must run against sample or safe input before it can be proposed for publication. The existing builder already supports safe test runs, so that behavior should become mandatory for every publish candidate.[file:1931]

Simulation checks:

- Did every required step execute?
- Did the workflow produce non-empty output?
- Did every generated artifact contain usable content?
- Did any tool fail, timeout, or return blank data?
- Did the final output match the intended service goal?

### 3. Score

Each candidate workflow should receive a structured publish score.

| Dimension | What it measures | Pass rule |
|---|---|---|
| Service value | Whether the workflow performs meaningful work | Must be clearly useful without relying on the notification channel.[cite:1840] |
| Output quality | Whether the output is complete, specific, and usable | Blank or generic output fails automatically.[cite:1926] |
| Actionability | Whether the output leads to a next step, decision, or artifact | Pure recap-only workflows fail. |
| Reliability | Whether it handles missing data and tool issues | Needs retries or structured failure paths.[cite:1923][cite:1926] |
| Review safety | Whether public, financial, or sensitive actions require approval | Must gate risky outputs.[cite:1923] |
| Strategic fit | Whether it supports brand, opportunity, productivity, or money impact | Must map to Flow Agent's purpose.[cite:1840] |

### 4. Approve or reject

The workflow should then be assigned one of these statuses:

- Draft
- Needs revision
- Approved for private use
- Approved for library listing
- Deprecated
- Rejected

A workflow that only sends a title, empty body, or generic alert should move directly to Rejected.[cite:1926]

### 5. Monitor after launch

Publishing should not be the end of vetting. Live workflows should be re-evaluated based on actual run quality.[cite:1923]

Post-launch quality metrics:

- Successful runs vs failed runs
- Blank output rate
- Average approval edits required
- Average user acceptance rate
- Time saved or downstream actions completed
- Whether users keep the workflow enabled

## Hard rejection rules

A workflow should not be listed if any of the following are true:

- The primary output is just a notification title.[cite:1926]
- It produces empty, partial, or placeholder output.[cite:1926]
- It cannot explain why it ran or what problem it solves.[cite:1840]
- It has no defined success criteria or failure handling.[cite:1923]
- It duplicates a more useful workflow with less context or lower output quality.
- It sends public-facing content without a review gate when review is needed.[cite:1922][cite:1923]

## New default workflow library

The replacement library should be much smaller and much stronger. These workflows are designed around service outputs rather than notification outputs.[cite:1840][cite:1922]

### Personal brand

| Workflow | What it does | Primary output |
|---|---|---|
| LinkedIn Thought Leadership Writer | Turns an idea, note, or product insight into a polished tech/AI LinkedIn post in the user's tone.[cite:1922] | Draft post ready for review |
| Instagram Post Builder | Creates an Instagram caption, hook, CTA, and optional creative brief from a topic or recent insight.[cite:1922] | Draft post package |
| Weekly Brand Engine | Reviews recent work, topics, and notes, then recommends what to publish this week and drafts multiple posts.[cite:1840][cite:1922] | Weekly content packet |
| Topic-to-Carousel Creator | Turns one concept into a short educational carousel outline with slide-by-slide copy. | Carousel draft |
| Product Update to Social Thread | Converts product progress into a founder-style post thread for LinkedIn or X. | Platform-ready thread |

### Messaging and response

| Workflow | What it does | Primary output |
|---|---|---|
| Instagram DM Reply Assistant | Reviews DMs and drafts context-aware responses for approval.[cite:1922] | Reply drafts |
| LinkedIn Message Draft Assistant | Drafts thoughtful responses to inbound messages based on context and intent. | Message drafts |
| Email Follow-up Composer | Creates follow-up emails for leads, collaborators, or partners. | Reviewable drafts |
| Outreach Reply Recommender | Suggests the best response path, not just a message, for inbound opportunities. | Decision plus draft |

### Opportunity and thinking

| Workflow | What it does | Primary output |
|---|---|---|
| Topic Opportunity Recommender | Recommends new topics based on research, notes, and topic history, then explains why they matter.[cite:1840] | Ranked topic recommendations |
| Research to Opportunity Brief | Converts source material into a structured product or business opportunity brief.[cite:1928][cite:1929] | Opportunity memo |
| Venture Angle Generator | Proposes multiple startup or feature angles from a market pain point or repeated pattern. | Ranked solution angles |
| Trend-to-Content Planner | Detects emerging themes and proposes content plus product commentary angles. | Topic and post plan |
| Weekly Opportunity Radar | Reviews accumulated topic and document intelligence and surfaces the strongest opportunities worth acting on.[cite:1928][cite:1929] | Ranked opportunity digest |

### Work automations

| Workflow | What it does | Primary output |
|---|---|---|
| Research Digest with Actions | Summarizes recent research and proposes concrete next steps rather than only recap. | Action memo |
| Topic to Deck Outline | Converts a topic into a speaking angle, slide outline, and narrative structure.[cite:1923] | Deck outline |
| Meeting Notes to Work Plan | Turns notes into tasks, owner suggestions, and priority recommendations. | Structured work plan |
| Notes to Content Queue | Extracts post-worthy ideas from recent notes and turns them into a draft queue. | Content queue |
| Workflow Builder Critic | Reviews a proposed workflow and explains whether it is worth publishing. | Vetting report |

### Reliability and debugging

| Workflow | What it does | Primary output |
|---|---|---|
| Self-Debug Workflow Analyzer | Inspects failed runs, identifies likely causes, and proposes or performs safe retries.[cite:1923][cite:1926] | Failure report plus retry recommendation |
| Blank Output Detector | Detects empty generated outputs before delivery and routes the run into recovery logic.[cite:1926] | Recovery decision |
| Integration Health Watcher | Monitors workflow-critical tools and flags degraded services before workflows fail. | Health summary |
| Output Validator | Verifies that generated posts, summaries, and documents meet minimum quality rules before delivery. | Pass/fail validation result |

## Workflow metadata model

Every workflow card and detail page should carry richer metadata than the current notification-style cards.[file:1931][cite:1926]

Required metadata:

- Title
- Category
- Service description
- Trigger
- Inputs used
- Output type
- Destination, if any
- Approval required or not
- Value type: time, money, opportunity, brand, decision support
- Last run status
- Blank-output incidents
- Reliability score
- Published status
- Vetting score
- Execution logs link

## Execution contract

Each approved workflow should define an execution contract before it goes live.

| Contract field | Meaning |
|---|---|
| Objective | The problem the workflow solves |
| Input contract | What data it expects |
| Output contract | What must exist at the end of a successful run |
| Validation rules | Checks for completeness and usefulness |
| Failure rules | What counts as a failed run |
| Retry rules | Which steps can retry safely |
| Approval rules | Which outputs require human review |
| Delivery rules | Where the final output can go |
| Logging rules | What must be recorded for inspection |

This contract prevents workflows from being vague, brittle, or misleading.[cite:1923][cite:1926]

## Agent behavior standard

Flow Agent should behave less like a scheduler and more like an operator. The question should not mainly be, "What message should be sent?" It should be, "What problem should be solved, what output should be created, and what next action should be recommended?"[cite:1840][cite:1929]

That means stronger workflow behavior should include:

- Recommending topics instead of waiting for prompts.[cite:1840]
- Suggesting better workflow designs before publication.
- Turning insights into posts, decks, briefs, and plans.[cite:1922][cite:1923]
- Detecting weak or duplicate workflow ideas and rejecting them.
- Explaining failures in plain language instead of silently breaking.[cite:1926]
- Using memory and prior context to generate more relevant outputs.[file:1934][cite:1840]

## Recommended first release set

The best v1 replacement set is not all 20 workflows at once. A tighter launch should start with the highest-value set first.

Recommended first 8:

1. LinkedIn Thought Leadership Writer.[cite:1922]
2. Instagram Post Builder.[cite:1922]
3. Instagram DM Reply Assistant.[cite:1922]
4. Topic Opportunity Recommender.[cite:1840]
5. Research to Opportunity Brief.[cite:1928][cite:1929]
6. Weekly Brand Engine.[cite:1840][cite:1922]
7. Topic to Deck Outline.[cite:1923]
8. Self-Debug Workflow Analyzer.[cite:1923][cite:1926]

This set gives immediate value across brand-building, opportunity creation, productivity, and system reliability.[cite:1840][cite:1923]

## UI recommendation

The visible workflow library should stop looking like a list of notifications and start looking like a catalog of agent services. Each card should answer four questions immediately:[cite:1926]

- What problem does this solve?
- What will it produce?
- Does it require approval?
- Why is it worth running?

A strong card layout would show:

- Workflow title
- One-sentence service promise
- Output type badge
- Approval badge
- Value badge
- Reliability score
- Last run quality summary
- Open details action

## Final principle

Flow Agent workflows should be curated, scored, and publish-controlled. The default library should represent the best examples of the agent helping the user succeed, not a dump of everything the builder can technically automate.[cite:1840][cite:1923]

The core rule is simple: if a workflow does not think, produce, recommend, or materially move work forward, it should not be listed.[cite:1840][cite:1926]
