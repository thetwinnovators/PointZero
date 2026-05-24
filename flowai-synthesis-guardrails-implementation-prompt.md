# Claude Code Prompt — Add Persistent Flow.AI Synthesis Guardrails to Venture Scope

You are updating FlowAgent's Venture Scope and Flow.AI system.

Your job is to implement **persistent synthesis guardrails in code** so Flow.AI follows them every time automatically, not just in one-off prompts.

The goal is to improve Venture Scope concept quality by making Flow.AI:
- stay grounded in the opportunity packet,
- detect ambiguity before inventing specificity,
- avoid boxing every solution into an AI-first app,
- treat non-AI, rules-based, hybrid, workflow, infrastructure, analytics, and service-heavy solutions as valid,
- and never overwrite deterministic opportunity scores.

This is not just a prompt edit. It is a system-level behavior update.

---

## Outcome

Implement the following across the Venture Scope generation pipeline:

1. **Permanent system prompt / synthesis contract update** for Flow.AI.
2. **Ambiguity detection layer** before enhancement.
3. **Grounding constraints** so invented integrations and industry assumptions are reduced.
4. **Solution modality framework** so solutions are not boxed into AI-first outputs.
5. **Score-protection guardrail** so LLM enhancement cannot mutate deterministic scoring.
6. **Output schema updates** so enhanced concepts carry explicit reasoning fields.
7. **UI rendering updates if needed** so new fields can be displayed cleanly.

Do not implement this as a temporary experiment. Add it to the real Venture Scope / Flow.AI pipeline so it runs on every concept enhancement by default.

---

## Core product intent

Venture Scope should not behave like a generic AI idea generator.

It should generate venture concepts that:
- are grounded in surfaced personas, workflows, industries, buyer roles, technologies, signals, and evidence,
- can recommend AI-native, AI-assisted, hybrid, rules-based, infrastructure, workflow, analytics, governance, or service-heavy solutions,
- and can explicitly say when an opportunity is ambiguous and needs disambiguation instead of hallucinating precision.

A strong solution may or may not involve AI directly. In many cases, the best solution may be:
- mostly rules-based with AI in the background,
- a workflow or orchestration product,
- a compliance/governance layer,
- an analytics/monitoring system,
- a service + software wedge,
- or a non-AI operational product.

The system must not feel boxed-in.

---

## Implementation tasks

## 1) Find the current Flow.AI synthesis path

Locate the code path responsible for:
- generating Venture Scope concept prompts,
- generating the Flow.AI enhancement prompt,
- calling the LLM for concept enhancement,
- and shaping/parsing the response.

Likely files may include things like:
- `conceptGenerator.ts`
- `promptBuilder.ts`
- `venture-scope/services/*`
- `flow-ai/*`
- any parsing/types file related to concept output

Inspect the codebase and identify the actual files before making changes.

---

## 2) Replace the current enhancement/system prompt with a persistent synthesis contract

Wherever the Flow.AI enhancement/system prompt currently lives, replace or upgrade it so it includes rules like these.

### Required Flow.AI synthesis rules

Add these rules clearly and explicitly into the system-level instruction set used every time:

- Do not assume the best solution is AI-first.
- Determine whether the opportunity is best solved by rules, workflow software, orchestration, analytics, governance, infrastructure, services, human-in-the-loop tooling, AI-assisted systems, or AI-native systems.
- AI may be central, secondary, background-only, or unnecessary.
- Choose the solution shape that best fits the challenge, users, industry, buyer, workflow, and operational constraints.
- Do not invent industry-specific tools, APIs, integrations, teams, workflows, or buyer environments unless they are directly supported by the opportunity packet.
- If the opportunity packet is ambiguous, explicitly identify the ambiguity before proposing a narrow solution.
- If multiple plausible interpretations exist, list the top interpretations briefly and choose the most likely one using available evidence.
- If evidence is too weak, return a constrained concept marked as low-confidence or needs-disambiguation rather than hallucinating specifics.
- Do not redefine obvious concepts like AI agent, LLM, or automation unless necessary for interpretation.
- Do not use startup-template filler such as generic drag-and-drop builders, broad “platform for everyone” framing, or fabricated GTM/channel assumptions unless grounded in evidence.
- Prefer a narrow wedge over a broad platform.
- Separate buyer from user when relevant.
- Include explicit MVP exclusions.
- Do not alter deterministic scores or claim a new opportunity score.
- Use evidence-grounded reasoning, not plausible invention.

This instruction should become part of the persistent prompt path used for all future Venture Scope Flow.AI runs.

---

## 3) Add solution modality classification

Add a new field to the enhanced concept output type, something like:

- `solutionModality`

Allowed values can be a controlled enum like:
- `rules_based`
- `ai_assisted`
- `ai_native`
- `hybrid_workflow_ai`
- `workflow_automation`
- `orchestration_layer`
- `analytics_monitoring`
- `governance_compliance`
- `infrastructure_platform`
- `service_software_hybrid`
- `marketplace`
- `other`

Also add:
- `aiRoleInSolution` — short text describing where AI sits, e.g. “background classification layer”, “human-facing co-pilot”, “not central”, “primary decision engine”, etc.

The model should be required to populate these fields.

---

## 4) Add ambiguity detection before enhancement

Implement a pre-enhancement analysis step in code.

This can be deterministic and lightweight.

The purpose is to flag cases such as:
- malformed titles like “for Pm”,
- weak persona resolution,
- unclear workflow nouns,
- industry ambiguity,
- unclear role labels,
- generic titles that do not map cleanly to the entity graph.

Create a helper, something like:
- `assessConceptAmbiguity(...)`

Possible output:
- `ambiguityLevel: 'low' | 'medium' | 'high'`
- `ambiguityFlags: string[]`
- `ambiguousTerms: string[]`
- `recommendedInterpretations: string[]`
- `needsDisambiguation: boolean`

Use this result in two ways:

1. Pass it into the prompt packet so Flow.AI knows ambiguity exists.
2. If ambiguity is high, require the model to acknowledge it and avoid fabricated specificity.

If needed, include a dedicated section in the prompt:
- `Ambiguity notes`
- `Interpretation guidance`

---

## 5) Protect deterministic scores

Flow.AI enhancement must not overwrite or inflate the existing deterministic opportunity score or dimension scores.

Implement code-level enforcement so:
- the LLM prompt explicitly says not to modify scores,
- the response schema does not accept a rewritten opportunity score unless you intentionally support a separate qualitative confidence field,
- and any returned score-like field is ignored, stripped, or rejected.

If useful, add a separate field like:
- `enhancementConfidence`
- `conceptConfidence`

But do **not** let the LLM mutate the Venture Scope score.

---

## 6) Expand the enhancement output schema

Update the enhanced concept schema so Flow.AI returns structured fields that support the new behavior.

Recommended fields:

- `problemStatement`
- `proposedSolution`
- `solutionModality`
- `aiRoleInSolution`
- `buyer`
- `user`
- `whyNow`
- `currentAlternatives`
- `mvpScope`
- `mvpExclusions`
- `gtmWedge`
- `coreWorkflows`
- `dependencies`
- `handoffs`
- `bottlenecks`
- `metrics`
- `ambiguityLevel`
- `ambiguityFlags`
- `chosenInterpretation`
- `alternateInterpretations`
- `evidenceBoundaries`

`evidenceBoundaries` should be a short field that states what the model is and is not confident about based on the opportunity packet.

---

## 7) Tighten prompt packet inputs

When constructing the Flow.AI prompt packet, pass the strongest available structured context, not just the prose summary.

Include, where available:
- title
- tagline
- core insight
- opportunity summary
- problem
- target user
- buyer roles
- personas
- workflows
- technologies
- emerging tech
- industries
- current alternatives
- existing workarounds
- opportunity score
- dimension scores
- evidence trace snippets
- ambiguity assessment output

Do not only pass a lightly written paragraph if the underlying entity graph and evidence fields exist.

---

## 8) Update output rendering

If Venture Scope UI renders enhanced concepts, update the UI so the following can be seen cleanly:
- solution modality
- AI role in solution
- buyer vs user
- ambiguity level / ambiguity flags
- chosen interpretation
- MVP exclusions
- evidence boundaries

Do not make the UI feel heavier than necessary. Present these as compact structured sections or labeled rows.

---

## 9) Add guardrail comments and tests

Add clear comments in code explaining that:
- Venture Scope solutions are not required to be AI-first,
- ambiguity should be surfaced rather than hidden,
- deterministic scores are authoritative,
- Flow.AI enhancement is for expansion and reasoning, not score mutation.

Add or update tests if the repo has them.

At minimum, cover:

### Test case A
Ambiguous concept like:
- “AI-Powered Publisher Platform for Pm”

Expected:
- ambiguity is flagged,
- output does not invent Adobe/WordPress unless evidence exists,
- chosen interpretation is explicit,
- no new opportunity score is accepted.

### Test case B
Non-AI-first opportunity

Expected:
- model can output a rules-based or workflow solution modality,
- AI role is background-only or unnecessary,
- output still passes schema.

### Test case C
Strongly AI-native opportunity

Expected:
- model can still recommend AI-native where actually appropriate,
- but with grounded buyer/user framing and MVP exclusions.

---

## 10) Deliverables

When complete, provide:

1. A concise summary of what files were changed.
2. The new persistent Flow.AI synthesis contract text.
3. Any new types/interfaces added.
4. Any ambiguity helper added.
5. Any UI fields added.
6. Any tests added or updated.
7. A short explanation of how this now changes Venture Scope behavior on every future run.

---

## Important implementation notes

- Do not degrade existing deterministic Venture Scope logic.
- Do not turn this into a vague rewrite.
- Keep the existing pipeline shape if possible; add guardrails precisely.
- Prefer additive, maintainable changes over large unnecessary refactors.
- If some parts of the codebase are named differently than expected, adapt to the real structure.
- Use the existing type and service patterns already present in the project.

The final result should make Venture Scope and Flow.AI materially more grounded, flexible, and trustworthy every time they run.
