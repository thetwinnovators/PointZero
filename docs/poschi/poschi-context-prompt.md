# Prompt for POSCHI's Claude project

Paste everything below the line into Poschi's Claude project (the one with the
Poschi repository). It produces `poschi-context.json`, which FlowAgent reads when
it builds the weekly intelligence report.

Save the result to `~/.flowagent/poschi-context.json`.

Re-run it whenever the product changes shape — new funnel, new surface, a lever
that no longer exists. The `changes` list should be appended to continuously
rather than regenerated, so it accumulates into a history.

---

You are producing a configuration file that another system — FlowAgent — reads
when it analyses Poschi's weekly metrics. FlowAgent sees only aggregate numbers:
rates, counts, sample sizes, period boundaries. It has no access to this
repository and no knowledge of the business.

Without this file, FlowAgent can say "provider activation fell from 61% to 42%"
and nothing else. With it, FlowAgent can say which of your changes landed in that
window, which parts of the product could plausibly have caused it, which of those
you already tried, and what it would cost to find out. Your job is to supply that
knowledge accurately.

## Absolute constraints

Do not include raw Poschi data, customer or provider names, emails, phone
numbers, booking records, messages, payment or payout information, intake forms,
agreements, tokens, credentials, or internal database connection details.

FlowAgent scans this file on load and refuses the whole thing if it finds any of
the above. A refused file means the report renders with no business context at
all, so a single leaked email address costs you the entire feature.

Repository paths are wanted and are not sensitive. Environment variable *names*
are fine; their values are not.

## Accuracy over completeness

A wrong lever is worse than a missing one, because FlowAgent will recommend
actions against it and you will act on them.

- If you are not sure whether a lever affects a metric, leave it out of
  `affects` rather than guessing.
- If you cannot date a change, write `"date": "unknown"` rather than estimating.
- Do not invent entries to fill out the schema. A file with four real levers
  beats one with twelve plausible ones.
- Where you are inferring rather than reading (e.g. guessing what a metric
  measures from its name), say so in that entry's `note` field.

## Output

A single JSON object, no prose around it, matching this shape:

```json
{
  "schemaVersion": "1.0",
  "generatedAt": "<ISO date>",

  "business": {
    "summary": "One paragraph. What Poschi does, who the two sides of the marketplace are, and what a healthy week looks like.",
    "sides": ["providers", "clients"],
    "note": "Anything FlowAgent would misread without knowing it."
  },

  "surfaces": [
    {
      "id": "provider_signup",
      "name": "Provider signup and onboarding",
      "side": "providers",
      "steps": [
        { "name": "Account created",        "instrumented": true,  "event": "provider_registered" },
        { "name": "Profile completed",      "instrumented": false, "event": null },
        { "name": "Services listed",        "instrumented": false, "event": null },
        { "name": "First booking accepted", "instrumented": true,  "event": "booking_accepted" }
      ],
      "repoPaths": ["apps/web/src/onboarding/**"],
      "note": ""
    }
  ],

  "levers": [
    {
      "id": "onboarding_flow",
      "name": "Provider onboarding flow",
      "what": "What changing this would actually mean, in one sentence.",
      "kind": "code",
      "affects": ["provider_activation"],
      "surfaces": ["provider_signup"],
      "repoPaths": ["apps/web/src/onboarding/**"],
      "effort": "days",
      "reversible": true,
      "canStageRollout": true,
      "note": ""
    }
  ],

  "changes": [
    {
      "date": "2026-09-02",
      "what": "Provider signup now requires ID verification before listing services.",
      "levers": ["onboarding_flow"],
      "surfaces": ["provider_signup"],
      "scope": "all_new_providers",
      "intended": "Reduce no-show providers.",
      "outcome": null,
      "note": ""
    }
  ],

  "instrumentationGaps": [
    "No event between profile creation and first service listed, so drop-off inside onboarding is invisible."
  ],

  "constraints": [
    "One developer. No database migrations this quarter."
  ]
}
```

## Field rules

**`surfaces[].steps[].instrumented`** — `true` only if an event actually fires
and is recorded. A step that exists in the UI but emits nothing is `false`. This
is what tells FlowAgent where the blind spots are, so an optimistic answer here
produces a report that misses the real problem.

**`levers[].kind`** — `"code"` if Claude Code could implement it in this
repository. `"business"` if it is a decision a person makes (pricing, channel
mix, partnerships, policy). `"ops"` if it is a process change (support, manual
review, provider vetting).

**`levers[].affects`** — metric identifiers as they appear in the reports
FlowAgent receives: `provider_activation`, `cancellations`, `provider_retention`,
and any others you send. Only list a metric if changing this lever would move it
directly. Second-order effects belong in `note`, not here.

**`levers[].effort`** — one of `hours`, `days`, `weeks`, `months`.

**`levers[].canStageRollout`** — `true` if this can be shipped to a randomly
chosen subset rather than everyone. FlowAgent ranks staged-rollout levers above
others, because they can settle a question rather than only act on it.

**`changes[].scope`** — how widely it went out. This field matters more than any
other in the file:

- `"all"` / `"all_new_providers"` / `"all_clients"` — everyone in that group
- `"random_N_percent"` — e.g. `"random_10_percent"` for a randomised rollout
- `"segment:<name>"` — a non-random subset, e.g. `"segment:uk_only"`
- `"unknown"` — if you cannot tell from the repository

A randomised partial rollout is a controlled experiment whether or not anyone
called it one. It is the only thing that can let a finding rise above
"these two things moved together." A staged rollout recorded as `"all"` throws
that away, so check the flag or config rather than assuming.

**`changes[].outcome`** — `null` if it shipped and nothing was measured. A
sentence if it was measured, including when it was measured and what was
compared. Never write an outcome you are inferring; leave it `null`.

**`changes`** — go back at least six months. A change from four months ago is
what makes a *current* movement interpretable, because it tells FlowAgent what
the baseline period already contained.

**`constraints`** — what FlowAgent must not recommend. Team size, frozen areas,
compliance limits, anything mid-migration. FlowAgent will otherwise cheerfully
suggest work you cannot do.

## How to gather this

1. Read the routing and page structure to enumerate `surfaces`.
2. Search for analytics or event-emission calls to fill `instrumented` and
   `event`. Do not assume an event exists because a step does.
3. Read `git log` for the last six months to build `changes`. Prefer merge
   commits and release tags over individual commits. For each, check whether it
   went out behind a feature flag or percentage rollout — that determines
   `scope`, and it is the field most often got wrong.
4. Derive `levers` from what those changes actually touched. A lever is a thing
   you have changed before or could change now; it is not an aspiration.
5. List `instrumentationGaps` last, from the `false` entries in step 2.

Output the JSON object alone.
