# 0007 — An exit criterion nobody can evaluate is not an exit criterion

**Status:** accepted (M2)

## Context

Spec §5 gives Architecture this exit criterion: *"Every core flow maps to named
features, components and contracts."* As written it is a sentence, not a check.
The blueprint is prose and a component list; whether flow four is actually
carried by anything is a judgement nobody makes, so in practice the phase would
have completed whenever the model returned valid JSON.

That is the failure the whole spec is arranged against: a phase is done when a
check proves it, not when the output looks finished.

## Decision

The `Blueprint` contract carries a `flowMapping` — one entry per core flow,
naming the features, components and contracts that carry it. The prompt tells
the model this is checked. `unmappedFlows()` then compares it against the core
flows Research recorded, and Architecture returns `blocked` when anything is
missing.

A flow that is listed with nothing against it counts as unmapped. A row saying
"this flow exists" and naming nothing is a row saying the flow has nowhere to
live, which is exactly what the criterion is looking for.

Matching normalises case and punctuation. The model is copying a sentence
between two JSON documents, and failing a build over a stray full stop would
train everyone to distrust the check.

## Consequences

- Architecture can block, and does so where it is cheap — before implementation
  rather than during it.
- The evidence recorded on the node is a measurement — "all 4 core flows map to
  named features and components" — rather than a claim.
- The same shape is wanted for the other phases. Research's criterion ("every
  success criterion is testable") is still asserted rather than checked, because
  testability is not decidable from a string. It is stated here as a known gap
  rather than quietly counted as satisfied.
