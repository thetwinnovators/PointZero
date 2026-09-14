# Prompt for POSCHI's Claude project

Paste everything below the horizontal rule into Poschi's Claude project — the one
with the Poschi repository attached. It produces `poschi-context.json`, which
FlowAgent reads when it builds the weekly intelligence report.

**Save the output to `~/.flowagent/poschi-context.json`.** FlowAgent reads that
path and nowhere else. The prompt deliberately ends with "output the JSON object
only", so what comes back is the file contents with nothing around it.

Re-run it whenever the product changes shape — a new funnel, a new surface, a
lever that no longer exists. The `changes` array is cumulative: give the project
the existing file first so it appends rather than regenerates, and FlowAgent
merges on `changeId` so a re-run cannot erase accumulated history.

## What the file drives

| Field | What it changes in the report |
|---|---|
| `coverage.repoHistoryReviewedFrom/To` | Whether "nothing changed in this window" is usable. Absence of a record is only informative where somebody looked. |
| `levers[].affects` | The entire bridge between business context and data. See the exact-match rule. |
| `levers[].status` | `deprecated` and `disabled` levers produce no recommendations. |
| `changes[].scope` | `internal_only` / `staging_only` are excluded as causes. `random_N_percent` is the only route above correlation. |
| `changes[].rolloutMechanism` | Must be able to randomise before a randomised scope lifts the causal ceiling. |
| `changes[].verification` | Only `verified` changes lift the ceiling. |
| `metricDefinitions[].knownLimitations` | Added to the report's limitations. |
| `instrumentationGaps[].surfaceId` | Links a gap to the metrics it blinds. |

---

You are producing a Poschi business-context configuration file that FlowAgent reads when it analyzes Poschi intelligence reports.

FlowAgent receives aggregate Poschi metrics such as counts, rates, trends, sample sizes, validity levels, reporting periods, and metric definitions.

FlowAgent does not have direct access to the Poschi repository, product architecture, release history, feature flags, rollout configuration, internal business constraints, or the meaning of every user journey.

This file provides the missing business and product context needed for FlowAgent to accurately interpret Poschi metrics, identify plausible product or business explanations, avoid recommending actions against nonexistent features, and propose practical next steps.

Your job is to produce one accurate JSON object only.

Do not include prose before or after the JSON.

---

# Purpose

Without this context file, FlowAgent may only say:

```text
Provider activation declined from 61% to 42%.
```

With this context file, FlowAgent can say:

```text
Provider activation declined from 61% to 42%.

A provider ID-verification requirement was released to all new providers
during the reporting window. The provider onboarding flow and service setup
surfaces are plausible areas to investigate.

However, there is no event between profile completion and service listing,
so the current data cannot identify where providers abandoned onboarding.

Recommended next action:
Add the missing onboarding instrumentation or run a controlled rollout
before concluding that the verification requirement caused the decline.
```

This file must help FlowAgent identify:

- What Poschi does
- Who Poschi serves
- What a healthy week looks like
- What product surfaces exist
- What actions are actually instrumented
- Where analytics blind spots exist
- Which controllable levers exist
- Which metrics each lever can directly affect
- Which changes were released and when
- Whether a change was global, segmented, or randomized
- What changes were measured
- What is no longer true about the product
- What FlowAgent must not recommend

Accuracy is more important than completeness.

A missing entry is safer than a plausible but incorrect entry.

---

# Absolute privacy and security constraints

Do not include any of the following:

```text
Customer names
Provider names
Customer identifiers
Provider identifiers
Email addresses
Phone numbers
Street addresses
Raw booking records
Raw message content
Raw reviews
Payment data
Payout data
Bank data
Intake-form content
Agreement content
Authentication tokens
API keys
Credentials
Secret values
Database connection strings
Private production URLs containing credentials
Raw error payloads
Raw request bodies
```

Repository paths are allowed.

Environment-variable names are allowed.

Environment-variable values are not allowed.

If you discover sensitive information while inspecting the repository, do not include it in the JSON.

FlowAgent validates this file. If any personal data, credential, or prohibited value appears anywhere in the JSON, FlowAgent may reject the entire file.

A rejected file means Poschi reports will render without business context.

---

# Accuracy rules

## Do not guess

A wrong product lever is worse than a missing lever.

If you are not sure a lever affects a metric directly, do not include the metric in `affects`.

Put possible second-order relationships in `note`, clearly labeled as uncertain.

## Do not estimate dates

If a release/change date cannot be verified:

```json
"date": "unknown"
```

Do not infer dates from nearby commits.

## Do not invent analytics events

A UI step is not instrumented unless an event actually fires and is persisted.

If the UI contains a step but there is no verified event emission:

```json
"instrumented": false,
"event": null
```

## Do not invent historical outcomes

If a change shipped but no outcome was measured:

```json
"outcome": null
```

Do not write an inferred outcome.

## Explain repository inference

If something is inferred from naming, file structure, route names, or partial code rather than directly confirmed in implementation, state that in `note`.

Example:

```json
"note": "Inferred from route and component naming; no explicit analytics event found."
```

## Changes history must accumulate

Do not replace or regenerate existing verified history entries.

Preserve prior `changes` entries.

Append newly discovered verified entries.

If a previous entry is found to be inaccurate, do not silently rewrite history. Append a correction entry that references the original `changeId`.

---

# How to gather the information

Perform the following review before generating JSON.

## Step 1: Review product surfaces

Read:

- Application route structure
- Page structure
- Primary components
- Provider journey
- Client journey
- Booking journey
- Onboarding flows
- Checkout/payment-adjacent flows
- Profile/service/availability setup
- Admin and support surfaces
- Feature-flag configuration
- Workflow definitions
- Background jobs and scheduled tasks

Use this review to populate `surfaces`.

## Step 2: Verify instrumentation

Search the repository for actual instrumentation and event emission calls.

Look for:

```text
track(
analytics.track(
capture(
event(
logEvent(
posthog.capture(
mixpanel.track(
amplitude.track(
segment.track(
supabase event logging
database event inserts
server-side audit events
telemetry calls
```

For every important surface step, verify:

- Whether an event actually fires
- The exact event name
- Where it is emitted
- Whether it is persisted
- Which platform it covers
- Whether it has useful aggregate properties
- Whether it can support funnel analysis

Do not assume analytics exists because a tracking package is installed.

## Step 3: Inspect release/change history

Read Git history for at least the prior six months.

Prioritize:

- Release tags
- Merge commits
- Pull-request merge messages
- Feature-flag additions/removals
- Production configuration changes
- Database migrations
- Major UX-flow changes
- Changes to onboarding
- Changes to provider setup
- Changes to booking
- Changes to payment-related flows
- Changes to reminders/cancellation policies
- Changes to notifications
- Changes to analytics instrumentation
- Changes to error handling
- Changes to feature flags
- Changes to traffic acquisition or referral flows, when present in repository documentation

For every meaningful change, verify:

- What changed
- Which lever changed
- Which product surface changed
- Date
- Rollout scope
- Whether it was randomized
- Whether it was controlled by a feature flag
- Intended outcome
- Measured outcome, if any
- Source of verification

Do not treat every commit as a product change.

Use only changes relevant to interpreting current or historical business metrics.

## Step 4: Identify actual controllable levers

A lever is something Poschi can actually change.

Examples may include:

```text
Provider onboarding flow
Profile-completion requirements
Service setup workflow
Availability setup workflow
Verification requirements
Cancellation-policy guidance
Deposit-policy guidance
Booking reminders
Booking checkout UX
Provider listing visibility
Client rebooking prompts
Referral incentives
Provider acquisition channels
Provider education
Support workflow
Manual review process
Feature-flag rollout configuration
```

A lever is not:

```text
Increase revenue
Improve retention
Make onboarding better
Get more providers
Use AI
Improve the product
```

Only include levers that are present in the repository, documented operating process, or confirmed business configuration.

## Step 5: List instrumentation gaps

Derive gaps from real product steps that are not instrumented.

Good example:

```text
No event exists between provider registration and first service creation,
so onboarding drop-off inside this stage is not measurable.
```

Bad example:

```text
Analytics could be better.
```

## Step 6: List constraints

Include real constraints that FlowAgent must respect, including:

```text
Team capacity
Developer capacity
Frozen product areas
Migration in progress
Compliance restrictions
Payment-provider restrictions
Release freeze
Platform limitations
Known technical debt
No database migration window
No new vendor budget
Feature flag limitations
Operational support capacity
```

Do not invent constraints.

---

# Output requirements

Output one valid JSON object only.

No Markdown fence.

No explanation.

No comments.

Use this exact high-level shape:

{
  "schemaVersion": "1.1",
  "contextId": "poschi_product_context",
  "contextVersion": "<increment when meaningfully updated>",
  "generatedAt": "<ISO-8601 timestamp>",
  "lastVerifiedAt": "<ISO-8601 timestamp>",
  "coverage": {
    "repoHistoryReviewedFrom": "<YYYY-MM-DD or unknown>",
    "repoHistoryReviewedTo": "<YYYY-MM-DD or unknown>",
    "notes": []
  },

  "business": {
    "summary": "One concise paragraph describing what Poschi does, the marketplace sides, core value exchange, and what a healthy week looks like.",
    "sides": [
      {
        "id": "providers",
        "name": "Providers",
        "description": ""
      },
      {
        "id": "clients",
        "name": "Clients",
        "description": ""
      }
    ],
    "healthyWeekDefinition": [
      "Describe measurable healthy conditions only when known."
    ],
    "note": "Anything FlowAgent could misinterpret without this business context."
  },

  "metricDefinitions": [
    {
      "id": "provider_activation",
      "name": "Provider activation",
      "definition": "",
      "numerator": "",
      "denominator": "",
      "primarySide": "providers",
      "knownLimitations": [],
      "note": ""
    }
  ],

  "surfaces": [
    {
      "id": "provider_signup",
      "name": "Provider signup and onboarding",
      "side": "providers",
      "status": "active",
      "description": "",
      "steps": [
        {
          "id": "provider_account_created",
          "name": "Account created",
          "instrumented": true,
          "event": "provider_registered",
          "eventLocation": "relative/repository/path",
          "platformCoverage": ["web"],
          "note": ""
        },
        {
          "id": "provider_profile_completed",
          "name": "Profile completed",
          "instrumented": false,
          "event": null,
          "eventLocation": null,
          "platformCoverage": ["web"],
          "note": "UI step verified; no analytics event found."
        }
      ],
      "repoPaths": [
        "relative/repository/path/**"
      ],
      "note": ""
    }
  ],

  "levers": [
    {
      "id": "provider_onboarding_flow",
      "name": "Provider onboarding flow",
      "status": "active",
      "what": "One sentence explaining what changing this lever means in the actual product.",
      "kind": "code",
      "affects": [
        "provider_activation"
      ],
      "surfaces": [
        "provider_signup"
      ],
      "repoPaths": [
        "relative/repository/path/**"
      ],
      "effort": "days",
      "reversible": true,
      "canStageRollout": true,
      "featureFlagOrConfig": "flag_name_or_null",
      "verification": "verified",
      "note": ""
    }
  ],

  "changes": [
    {
      "changeId": "release_2026_09_02_provider_verification",
      "date": "2026-09-02",
      "what": "Describe only the verified product or operating change.",
      "levers": [
        "provider_onboarding_flow"
      ],
      "surfaces": [
        "provider_signup"
      ],
      "scope": "all_new_providers",
      "rolloutMechanism": "feature_flag_or_direct_release_or_unknown",
      "source": {
        "type": "release_tag_or_merge_commit_or_feature_flag_or_manual_confirmation",
        "reference": "relative/repository/path_or_commit_reference"
      },
      "intended": "Describe intended outcome only if documented.",
      "outcome": null,
      "verification": "verified",
      "correctsChangeId": null,
      "note": ""
    }
  ],

  "instrumentationGaps": [
    {
      "id": "provider_onboarding_profile_to_service_gap",
      "surfaceId": "provider_signup",
      "description": "No event exists between profile completion and first service listing, so drop-off in this onboarding segment cannot be measured.",
      "impact": "medium",
      "recommendedMeasurement": "Add aggregate event tracking for service creation completion.",
      "note": ""
    }
  ],

  "constraints": [
    {
      "id": "team_capacity",
      "description": "One developer is currently available for Poschi implementation work.",
      "source": "repository documentation or confirmed configuration",
      "note": ""
    }
  ]
}

---

# Field rules

## `schemaVersion`

Use:

```json
"schemaVersion": "1.1"
```

Do not change it unless the file structure changes.

## `contextId`

Use a stable identifier:

```json
"contextId": "poschi_product_context"
```

Do not change it between updates.

## `contextVersion`

Increment this only when the meaning of the context file changes.

Examples:

```text
1.0 → initial verified context
1.1 → added verified booking-funnel instrumentation
1.2 → added a verified historical rollout
1.3 → corrected an inaccurate lever association
```

## `generatedAt`

Use the time this JSON file was generated.

## `lastVerifiedAt`

Use the time the relevant repository inspection was completed.

## `coverage.repoHistoryReviewedFrom`

Use the oldest date actually reviewed.

If unknown:

```json
"repoHistoryReviewedFrom": "unknown"
```

## `business.summary`

Include:

- What Poschi does
- Who providers are
- Who clients are
- The core exchange
- What healthy product operation means

Do not include private data or unsupported business claims.

## `metricDefinitions`

Include only metrics that FlowAgent receives in Poschi reports.

Do not define a metric from its name alone if the implementation or report schema is ambiguous.

If a metric definition is inferred, say so in `note`.

## `surfaces[].status`

Use one of:

```text
active
experimental
deprecated
disabled
unknown
```

Use `unknown` if the repository does not establish current status.

## `surfaces[].steps[].instrumented`

Use `true` only when:

```text
An event is emitted and persisted or sent to the active analytics system.
```

Use `false` when:

```text
The step exists but no verified event exists.
```

Use `event: null` if not instrumented.

## `surfaces[].steps[].eventLocation`

Use a relative repository path only.

Do not include absolute local paths.

Do not include secrets.

## `levers[].kind`

Use:

```text
code
business
ops
```

Definitions:

```text
code:
A change Claude Code can implement in the Poschi repository.

business:
A decision an owner/operator makes outside the repository,
such as pricing, acquisition channel, partnership, or policy.

ops:
A repeatable operational or support-process change,
such as manual review, provider education, support workflow, or vetting.
```

## `levers[].status`

Use one of:

```text
active
experimental
deprecated
disabled
unknown
```

Do not recommend changes against `deprecated` or `disabled` levers unless the report explicitly identifies restoration or removal as the goal.

## `levers[].affects`

Use only metric identifiers that this lever can directly affect.

Do not list indirect downstream effects as direct effects.

Put indirect possibilities in `note`.

Example:

```json
"affects": ["provider_activation"],
"note": "May indirectly affect provider retention through time to first value; this relationship is not established."
```

### Identifiers must match the report payload exactly

This is the single highest-risk field in the file.

`affects` entries must match the `resource` value exactly as it appears in the Poschi report JSON that FlowAgent receives — character for character.

```text
Correct:   "provider_activation"
Wrong:     "provider-activation"
Wrong:     "providerActivation"
Wrong:     "Provider Activation"
Wrong:     "provider_activations"
```

Do not reformat, pluralize, rename, or tidy these identifiers. They are join keys, not labels.

A mismatch does not produce an error. The file loads, validates, warns about nothing, and silently yields no recommendations for that metric — the report simply appears to have nothing to suggest.

If you cannot confirm the exact identifier a metric is sent under, leave it out of `affects` and say so in `note`:

```json
"affects": [],
"note": "Believed to affect provider activation, but the exact metric identifier used in the report payload could not be confirmed."
```

The same rule applies to `metricDefinitions[].id`.

## `levers[].effort`

Use only:

```text
hours
days
weeks
months
unknown
```

Use `unknown` rather than estimating.

## `levers[].canStageRollout`

Use `true` only when the repository/configuration confirms a staged rollout is technically possible.

A staged rollout means the change can be released to:

```text
A randomized percentage
A defined test cohort
A controlled feature-flag group
```

Do not mark `true` because a developer could theoretically add a feature flag later.

## `levers[].featureFlagOrConfig`

Use:

```text
Actual feature flag name
Actual configuration key
null
```

Do not invent a flag name.

## `levers[].verification`

Use one of:

```text
verified
inferred
unknown
```

## `changes[].changeId`

Must be stable and unique.

Use a readable convention:

```text
release_YYYY_MM_DD_short_change_name
merge_short_identifier
flag_short_identifier
manual_confirmation_short_identifier
```

## `changes[].date`

Use:

```text
YYYY-MM-DD
```

or:

```text
unknown
```

Do not estimate.

## `changes[].scope`

Use exactly one of:

```text
all
all_new_providers
all_clients
random_N_percent
segment:<name>
internal_only
staging_only
unknown
```

Examples:

```text
all
all_new_providers
all_clients
random_10_percent
random_25_percent
segment:provider_category_wellness
segment:internal_testers
internal_only
staging_only
unknown
```

This field is critical.

Do not label a partial or segmented rollout as `all`.

Do not label a non-random segment as randomized.

A randomized partial rollout may support a controlled comparison if outcome measurement exists.

## `changes[].rolloutMechanism`

Use one of:

```text
feature_flag
percentage_rollout
segment_rollout
direct_release
configuration_change
database_migration
manual_ops_change
unknown
```

### `rolloutMechanism` must agree with `scope`

If `scope` is `random_N_percent`, then `rolloutMechanism` must be one of:

```text
percentage_rollout
feature_flag
```

Those are the only mechanisms that can assign users at random.

A `scope` of `random_10_percent` paired with `direct_release`, `database_migration`, or `manual_ops_change` is a contradiction: a direct release goes to everyone it reaches, so it cannot also have gone to a randomly chosen tenth. FlowAgent resolves that contradiction by taking the reading that claims less, and the change will not be treated as randomized at all.

If the rollout genuinely was randomized but you cannot identify the mechanism from the repository, use:

```json
"scope": "random_N_percent",
"rolloutMechanism": "unknown"
```

rather than guessing at `direct_release`. Record what you could not determine in `note`.

This matters more than any other pairing in the file. A randomized partial rollout is the only thing in Poschi's history that can let a finding rise above "these two things moved together" — and only when the scope, the mechanism, and `verification: "verified"` all agree.

## `changes[].source`

The source must identify how the change was verified.

Do not include secret values.

Allowed reference examples:

```text
git:commit_short_hash
git:tag_name
relative/repository/path
feature_flag:flag_name
manual_confirmation
```

## `changes[].intended`

Include only documented intent.

Use:

```json
"intended": null
```

if intent is not documented.

## `changes[].outcome`

Use:

```json
"outcome": null
```

if outcome was not measured.

If measured, include:

- Measurement period
- Compared groups or baseline
- Metric
- Result
- Data limitation if relevant

Never infer an outcome.

## `changes[].verification`

Use:

```text
verified
inferred
corrected
unknown
```

## `changes[].correctsChangeId`

Use `null` unless this entry corrects an earlier inaccurate historical entry.

Do not overwrite historical entries silently.

## `instrumentationGaps`

List only real gaps discovered from uninstrumented steps, missing properties, missing platform coverage, or incomplete event capture.

Each gap must include:

- Stable ID
- Surface ID
- Description
- Impact
- Suggested measurement improvement
- Note

## `constraints`

Include only real constraints.

Examples:

```text
One developer.
No database migrations this quarter.
Payment flow is under active migration.
No new paid vendors.
Feature flags are unavailable in current deployment.
Provider messaging requires legal review.
```

Do not include speculative limitations.

---

# Historical change rules

Review at least six months of history.

The `changes` array is cumulative.

Do not delete verified historical change entries because they are old.

Do not regenerate the entire list from scratch if a previous valid file exists.

Use this behavior:

```text
1. Load existing poschi-context.json if present.
2. Preserve existing verified changes.
3. Inspect recent repository history.
4. Append newly verified changes not already represented by changeId.
5. If an old entry is wrong, append a correction record.
6. Update generatedAt, lastVerifiedAt, contextVersion, and coverage.
7. Output the complete updated JSON object.
```

---

# Final quality checks

Before outputting JSON, verify:

```text
- Output is valid JSON.
- Output contains one JSON object only.
- Output contains no Markdown.
- Output contains no prose outside JSON.
- Output contains no email addresses.
- Output contains no phone numbers.
- Output contains no provider/customer names.
- Output contains no IDs that could identify providers or customers.
- Output contains no raw bookings.
- Output contains no raw messages.
- Output contains no payment/payout data.
- Output contains no intake or agreement content.
- Output contains no tokens, credentials, keys, or secret values.
- All repository paths are relative.
- All dates are verified or unknown.
- All levers exist or are explicitly marked inferred/unknown.
- All instrumentation values are based on verified event emission.
- All changes have a stable unique changeId.
- All rollout scopes are accurate.
- Every random_N_percent scope has a rolloutMechanism of percentage_rollout, feature_flag, or unknown.
- Every affects entry matches a metric identifier exactly as the report payload sends it.
- All historical outcomes are measured, not inferred.
- All constraints are real.
- Existing historical change records were preserved or corrected append-only.
```

Output the JSON object only.
