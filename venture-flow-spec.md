# Venture Flow Spec

## Overview

Venture Flow is the renamed and expanded evolution of Venture Scope. It shifts the experience from a concept-inspection surface into a problem-first venture ideation workspace where the user starts by entering a problem statement, then uses Flow AI to run that problem through a structured innovation and venture analysis process grounded in research evidence.[file:331]

The product goal is to help a user move from a raw startup or product problem into a credible app concept with evidence, strategy, product thinking, and execution guidance in a single clean workflow.[file:331]

## Product Rename

- Rename **Venture Scope** to **Venture Flow** across the app shell, routes, navigation labels, page titles, saved entities, and any visible UI copy.[file:331]
- Keep backward compatibility where needed for old stored objects, internal keys, or migration-sensitive references until a safe cleanup pass is completed.[file:331]
- Treat Venture Flow as the future-facing product name, while Venture Scope can remain only as a temporary compatibility layer in code where necessary.[file:331]

## Core Experience

### Entry State

When the user opens Venture Flow, the first screen should be intentionally simple and clean. The top of the page should present a heading that reads:

**Enter your problem statement**

Below the heading, show a large text input area where the user can enter:
- a working title for the problem or idea
- the problem statement itself

Primary CTA:
- **Run Venture Flow**

Secondary CTA:
- **Save draft**

Supporting helper text:
- “Describe the problem, friction, workflow breakdown, unmet need, or opportunity you want Flow AI to explore.”

### Post-Submission Flow

After the user submits the title and problem statement, Flow AI should run a structured ideation and venture analysis flow that:
- captures the nuances of the problem
- identifies pain points and unmet needs
- identifies likely users and personas
- maps workflows and frictions
- researches evidence using attached tools by default
- proposes a product/app concept that solves the problem
- returns a detailed Markdown document usable for validation, fundraising, and execution

The user should then see a card-based result list where each analysis appears as a clean card labeled by the problem title. Opening a card reveals the full Flow AI analysis and supporting evidence.

## Default Tool Behavior

Flow AI should use attached research tools by default when generating Venture Flow outputs. The attached tools shown by the user include Perplexity Ask, Perplexity Research, Perplexity Reason, and Sequential Thinking, which should be treated as the default research-and-reasoning stack for this workflow.[file:406][file:407]

Tool usage intent:
- **Perplexity Ask** for quick factual lookups and directional validation.[file:406]
- **Perplexity Research** for deeper market, competitive, and trend research.[file:406]
- **Perplexity Reason** for structured reasoning and synthesis across findings.[file:406]
- **Sequential Thinking** for stepwise concept refinement, problem decomposition, and decision framing.[file:407]

If a tool is unavailable, Flow AI should continue with the remaining available tools and clearly state any evidence limitations in the assumptions or research notes section.[file:406][file:407]

## Primary Output

Each Venture Flow run should generate a single Markdown document that reads like the output of a small venture studio team. The system should act like a combined:
- founder
- product manager
- UX strategist
- technical architect
- venture analyst
- growth strategist

The document should be strong enough to support:
- idea validation
- concept refinement
- fundraising preparation
- execution planning

## Required Document Rules

- Assume missing details when necessary.
- State those assumptions near the top.
- Keep the writing founder-friendly, practical, and evidence-aware.
- Use evidence and research findings to support claims where available.
- When evidence is directional rather than conclusive, say so explicitly.
- The output should end in a usable concept for an app or software product that addresses the original problem.

## Required Document Outline

Flow AI should generate the Markdown document in this order.

### 1. Venture Concept Overview

Summarize:
- product concept
- problem
- target market
- core solution
- strategic opportunity

### 2. Problem Validation

Explain:
- who experiences the problem
- how often it occurs
- what they currently use
- why current solutions are insufficient
- the impact in time, money, risk, or frustration

### 3. Market Opportunity

Describe:
- relevant industry trends
- demand indicators
- rough market size
- growth direction
- TAM and SAM with simple reasoning

### 4. Competitive Landscape

Include:
- direct competitors
- indirect competitors
- DIY or substitute solutions
- comparison table with features, business model, strengths, weaknesses
- underserved or unserved gaps

### 5. Unique Value Proposition

Define:
- the differentiator
- the strategic advantage
- why customers would adopt now
- how the product stands apart from alternatives

### 6. Business Model

Recommend:
- subscription options
- usage-based pricing
- commissions if relevant
- enterprise licensing if relevant
- ads or data monetization only if truly credible
- a simple example pricing table

### 7. Product Vision

Describe:
- long-term product direction
- platform evolution
- ecosystem opportunities
- APIs, integrations, partnerships, or marketplace potential

### 8. Product Feature Strategy

Break features into:
- core capabilities
- supporting features
- advanced features

Then map them into:
- MVP
- Phase 2
- Future roadmap

Include prioritization rationale.

### 9. UX Strategy

Define:
- key UX principles
- interaction model
- accessibility considerations
- user experience goals

### 10. User Personas

Create 2 to 4 primary personas with:
- goals
- motivations
- pain points
- common workflows or behavior

### 11. User Journey Mapping

Outline journeys for:
- onboarding
- primary workflow
- admin or management flow
- automation flow if applicable

### 12. UX Wireframe Concepts

Describe major screens in text-only wireframe language, including:
- landing page
- dashboard
- workflow screens
- analytics or reporting views

### 13. Technical Architecture

Propose:
- frontend framework
- backend approach
- database choice
- cloud or infra direction
- core services
- APIs and integrations
- AI/ML components
- notes on scalability, security, performance

### 14. Data and Intelligence Strategy

Specify:
- data collected
- data model direction
- analytics needs
- reporting needs
- AI opportunities such as recommendation, summarization, scoring, routing, or prioritization

### 15. Security and Compliance

Identify:
- privacy needs
- auth and authz model
- role-based access
- compliance or regulatory concerns
- mitigations

### 16. Development Plan

Outline:
- MVP stages
- expansion phases
- milestones and rough timeboxes

### 17. Engineering Backlog

Generate a starter backlog grouped by epics, using user stories in this format:
- “As a [user], I want [action] so that [value].”

Include:
- acceptance criteria bullets
- optional tags or priorities

### 18. System Architecture Diagram Description

Describe a diagram in words or simple ASCII that shows:
- UI layer
- application services
- data storage
- integrations

### 19. Go-To-Market Strategy

Recommend:
- initial target customer
- entry strategy
- acquisition channels
- partnerships
- launch concept

### 20. Growth Strategy

Describe:
- scaling paths
- segment expansion
- geographic expansion if relevant
- feature-led growth
- ecosystem development

### 21. Success Metrics

Define early KPIs across:
- acquisition
- retention
- engagement
- revenue growth

### 22. Risk Analysis

List:
- technical risks
- market risks
- operational risks
- adoption risks
- mitigation actions or experiments

### 23. Pros and Cons Analysis

Provide:
- balanced pros
- balanced cons
- short risk-reward assessment

### 24. Investor Pitch Summary

Write a concise pitch covering:
- problem
- solution
- market
- business model
- differentiation
- near-term focus

## UX and UI Requirements

### Main Screen

The Venture Flow landing screen should be clean, minimal, and focused. It should feel like a thoughtful strategic workspace, not a cluttered dashboard.[file:331]

Suggested layout:
- Top header with page title: **Venture Flow**
- Intro text explaining that Flow AI can turn a problem into a validated app concept
- Large input card for title + problem statement
- Primary action button to run analysis
- Section below for previously generated venture cards

### Input Form

Fields:
- **Problem Title** — short title input
- **Problem Statement** — larger multiline text area

Optional future fields:
- industry
- target user
- geography
- constraints
- urgency level

These optional fields should not be required for v1.

### Results Cards

Each completed run should appear as a card that contains:
- problem title
- short one-line summary
- created date
- status badge such as Draft, Running, Complete, or Failed
- quick action to open the detailed analysis

### Detail View

Opening a Venture Flow card should show:
- the original problem statement
- assumptions used by Flow AI
- the full generated Markdown analysis
- evidence sources / research references
- optional sections for concept revisions or reruns later

## Workflow States

### Empty State
- no venture cards yet
- strong prompt to enter the first problem statement

### Running State
- show progress status such as: understanding problem, researching market, analyzing competitors, shaping concept, generating plan
- let the user know Flow AI is using research tools and reasoning tools

### Completed State
- show card in the list
- allow open, rerun, duplicate, export markdown

### Failed State
- preserve the user input
- show which part failed if known, such as research tool timeout or generation failure
- allow retry

## System Behavior

### Input to Analysis Pipeline

When the user clicks Run Venture Flow, the system should:
1. save the problem title and statement
2. create a new venture analysis job
3. invoke Flow AI with the default Venture Flow system prompt and outline
4. run attached tools by default for research and reasoning where appropriate
5. collect evidence and assumptions
6. generate the final Markdown document
7. persist the output and metadata
8. surface the completed result in the card list and detail page

### Suggested Stored Fields

For each venture item, store at minimum:
- id
- title
- problemStatement
- assumptions
- status
- createdAt
- updatedAt
- markdownOutput
- evidenceSummary
- toolsUsed
- runLogs
- conceptTitle
- shortSummary

## Recommended View Model

```ts
interface VentureFlowItem {
  id: string
  title: string
  problemStatement: string
  status: 'draft' | 'running' | 'complete' | 'failed'
  assumptions?: string[]
  shortSummary?: string
  conceptTitle?: string
  markdownOutput?: string
  evidenceSummary?: string[]
  toolsUsed?: string[]
  runLogs?: string[]
  createdAt: string
  updatedAt: string
}
```

## Suggested Routes

- `/venture-flow` — main Venture Flow workspace
- `/venture-flow/:id` — venture analysis detail page

If old Venture Scope routes still exist, redirect them to Venture Flow until cleanup is complete.[file:331]

## Prompting Strategy

Flow AI should use a dedicated Venture Flow system prompt that:
- frames the model as a venture studio team
- enforces the required output outline
- instructs it to state assumptions near the top
- tells it to use attached tools by default for research and reasoning
- tells it to synthesize toward an app concept with evidence
- keeps the final document founder-usable, not academic

## Recommended v1 Build Scope

### In scope
- Rename Venture Scope to Venture Flow
- New input-first landing experience
- Problem title + problem statement form
- Run analysis action
- Saved result cards
- Detail view with Markdown output
- Tool-aware Flow AI prompt for venture ideation
- Evidence-aware output structure
- Export Markdown action

### Out of scope for v1
- collaborative editing
- multi-version diffing
- automatic pitch deck generation
- automatic financial model generation
- real-time multi-agent orchestration UI
- advanced citation graph visualizations

## Acceptance Criteria

- The app uses **Venture Flow** instead of Venture Scope in visible UI labels.[file:331]
- The first Venture Flow screen includes a heading that reads **Enter your problem statement**.
- The user can enter a title and problem statement and submit them.
- Submission creates a saved venture item with a visible card in the main view.
- Opening a card reveals the full Flow AI analysis.
- The generated analysis follows the required 24-section outline.
- Flow AI uses attached tools by default when available for research and reasoning.[file:406][file:407]
- The generated output aims to produce a credible app concept and supporting evidence.
- Old Venture Scope entry points can redirect safely to Venture Flow during migration.[file:331]

## Implementation Notes

- Reuse the inspectability mindset already present in Venture Scope where it improves evidence traceability and source transparency.[file:331]
- Keep the UI visually restrained and founder-friendly rather than overdesigned.[file:331]
- Design the result cards and detail page so the workflow feels like an ongoing venture workspace, not a one-off prompt output.
