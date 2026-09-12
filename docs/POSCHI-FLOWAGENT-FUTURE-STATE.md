# POSCHI + FlowAgent — Future State

**Date:** 2026-09-11
**Branch:** `v2-production`
**Status:** connection blocked; everything downstream of it built and tested

---

## How to read this document

Three labels appear throughout, and the difference between them is the whole point of the document:

| Label | Means |
|---|---|
| **BUILT** | Code exists, is wired into the daemon, and has tests that fail if it breaks |
| **SPECIFIED** | The types, gates and lifecycle exist; the thing that *does the work* does not |
| **BLOCKED** | Cannot be built without information only you have, or work in the Poschi codebase |

FlowAgent is built so that absence and failure never render identically. This document holds itself to the same rule: nothing below is described as working unless it runs today.

**Current position:** Poschi is not connected. There is no `~/.flowagent/poschi.json`, so `createPoschiClient()` returns `null`, the tool registers with status `not_configured`, and the Ask panel answers any Poschi question with a refusal rather than a guess. That is the correct behaviour, and it is what you see right now.

---

## The pipeline at a glance

```
  ┌─ STAGE 1 ─────────┐   ┌─ STAGE 2 ─────────┐   ┌─ STAGE 3 ─────────┐
  │   CONNECTION      │   │    ANALYSIS       │   │     REPORT        │
  │                   │   │                   │   │                   │
  │  poschi.json      │   │  read aggregates  │   │  draft report     │
  │  connections.json │──▶│  build evidence   │──▶│  Critic review    │
  │  health check     │   │  causal ceiling   │   │  owner review     │
  │  GET-only client  │   │  Critic gates     │   │  approve → send   │
  │  redact on entry  │   │  reframe claims   │   │  PDF / markdown   │
  └───────────────────┘   └───────────────────┘   └───────────────────┘
      BUILT, unconfigured      BUILT                  SPECIFIED
```

Each stage has its own authority. The connector reads and cannot write. The analysis agents reason and cannot send. The delivery capability sends exactly what was approved and cannot read raw data or change a finding. No single compromised path can both invent a conclusion and mail it out.

---

# Stage 1 — Connection

## Future state

You write two files. Nothing else in FlowAgent changes.

**`~/.flowagent/poschi.json`** — the connection, and the complete list of what may be read:

```json
{
  "baseUrl": "https://<your-poschi-api-host>",
  "credentialName": "poschi_readonly",
  "resources": {
    "provider_activation": {
      "path": "/<your-path>",
      "description": "Providers who reached a first booking, by cohort",
      "allowedParams": ["from", "to", "cohort"]
    },
    "booking_funnel":      { "path": "/<your-path>", "allowedParams": ["from", "to"] },
    "cancellations":       { "path": "/<your-path>", "allowedParams": ["from", "to"] },
    "provider_retention":  { "path": "/<your-path>", "allowedParams": ["from", "to"] },
    "product_health":      { "path": "/<your-path>", "allowedParams": ["from", "to"] }
  }
}
```

**`~/.flowagent/connections.json`** — the secret, under `http_named`, never in `poschi.json`:

```json
{ "http_named": { "poschi_readonly": { "header": "Authorization", "value": "Bearer <scoped read-only token>" } } }
```

On daemon restart the tool moves from `not_configured` to `available`, a health check runs a **real read** of the first declared resource, and only a read that actually returned marks the tool `connected`. Three Poschi questions in the Ask panel start answering from data instead of refusing.

## What is built

**Read-only by construction — BUILT.** There is no `method` parameter and no POST/PUT/PATCH/DELETE anywhere in `client.ts`. An agent cannot write to Poschi because the verb does not exist to be reached, not because a policy check says no. A check can be mis-wired, skipped on a new code path, or bypassed by a caller that builds its own request. An absent capability cannot.

**Resource names, never URLs — BUILT.** Agents ask for `"provider_activation"`. Only names in your config resolve to a path. An undeclared name raises `unknown_resource` and lists what *is* declared. That is the entire SSRF story: agents do not supply URLs, so there is no URL to point somewhere else.

**Host allow-list on the assembled URL — BUILT.** Derived from `baseUrl` by default and checked against the final URL, not the base. A path that somehow escaped validation still cannot reach a host nobody declared.

**Parameter allow-list — BUILT.** Only params you named for that resource survive. Anything else is dropped *and reported* — silently ignoring a filter an agent asked for would let it believe it had narrowed a result set that it had not.

**Redaction at the boundary — BUILT.** ~50 personal field names stripped on the way *in*, before the agent layer sees anything. Once a customer's email is inside an evidence record it is in the store, in the graph, in a memory candidate, and in whatever the model summarised. There is no undo. So the agent never receives the field at all — a stronger promise than "the agent was told not to use it."

Two details that matter:

- **Keys are kept, values replaced with `[redacted]`.** A missing key reads as "Poschi has no such field". `"email": "[redacted]"` reads as "it exists and was withheld". The difference decides whether "do providers without an email convert worse" is answerable.
- **`null` stays `null`.** Replacing an absent value with `[redacted]` invents a value that was never there.
- **Every call reports what it removed.** A quiet redactor and an empty endpoint look identical from the agent's side, and an agent reasoning over an empty object will happily conclude something about it.

**Ten structured error codes — BUILT.** `unknown_resource`, `host_not_allowed`, `credential_missing`, `credential_rejected`, `not_found`, `unreachable`, `timeout`, `bad_response`, `too_large`, `upstream_error`. A 401 surfaces as "the credential was rejected", not as "no providers found". An agent cannot tell an unconfigured backend from an empty one unless it is told which it is.

**An audit entry per read — BUILT.** Resource, path, host, ok, status, record count, redacted count, duration, timestamp. Never the credential and never the rows. A read of your business data is never invisible. An audit sink that throws cannot fail the read it describes.

**The credential never reaches an agent — BUILT.** Read from `connections.json` at call time, attached to the outbound request, never returned, logged, or included in an error message.

**`null` is a normal state — BUILT.** Poschi-not-set-up and Poschi-is-down are different facts and are reported differently. A broken `poschi.json` is logged and treated as absent rather than thrown, so a typo cannot stop the daemon booting.

## What is blocked

Five things, all of which only you can supply:

1. **Base URL.** `poschi.app` serves the SPA shell for every path behind Cloudflare. `api.poschi.app` does not resolve. No OpenAPI or GraphQL endpoint is reachable from outside.
2. **Auth header name and scheme.** `Authorization: Bearer`, or something else.
3. **Paths for the five aggregate resources.**
4. **Response shape for at least one of them** — enough to know whether records arrive as a bare array, under `data`, or as a keyed object.
5. **A scoped read-only service token.** Separate from any admin credential, so revoking FlowAgent's access is one action that affects nothing else.

I have deliberately not invented any of these. A guessed path returns a 404 that reads like "no providers", which is the exact failure mode this whole design exists to prevent.

---

# Stage 2 — Analysis

## Future state

A scheduled task reads `provider_activation` for the period. The connector redacts on the way in and writes an audit entry. The reading agent turns the aggregate into **evidence records** — each with a claim, a source reference, and a kind (`application_data`). Venture Flow states a problem. Flow Critic reviews it before anything reaches you.

The Critic's verdict is not "good" or "bad". It is **a ceiling on what kind of claim the evidence can support at all.**

## The causal ladder — BUILT

```
  none  ──▶  anecdotal  ──▶  correlational  ──▶  quasi_experimental  ──▶  controlled
   │            │                  │                     │                     │
 no_claim   observation       association           association          likely_cause
```

The ladder is about how data was **gathered**, not how much there is. Moving up requires a different *kind* of evidence, not more of the same. Twelve clean sources all observing the same association support an association twelve times over; they do not begin to support a cause.

**Product data can never exceed `correlational`.** `application_data` is in `OBSERVATIONAL_KINDS`, and the only way past it is an `experiment_result` where `hasControlledOutcome` is explicitly true — a fact about how the experiment was *run* that no amount of reading its result records can recover, so it is passed in rather than inferred. It defaults to `false`, because an experiment wrongly treated as observational understates a real finding, while the reverse licenses a causal claim nobody earned.

Two further gates worth knowing:

- **Ten rows from one table are one observation.** Distinct `sourceRef` count below 2 drops the ceiling to `anecdotal`, however many records there were.
- **Every assessment carries `toStrengthen`** — what would have to be true to move up one rung. A ceiling with no route past it is an obstacle.

## What this means for Poschi in practice

This is the finding this design was written for:

> Booking data will say that providers without a deposit policy have more no-shows.

Both obvious readings fit that observation perfectly:

1. Deposits prevent no-shows.
2. Providers who already have reliable clients never bother setting a deposit.

Only one survives actually changing the policy. Product decisions get made on the first reading all the time. FlowAgent will report it as **"Observed association"**, will attach *Selection — providers who already have reliable clients may never bother setting a deposit, so the policy marks out who had the problem rather than solving it*, and will name the next-best test.

## Flow Critic — seven checks, BUILT

| Check | Prevents |
|---|---|
| claims are readable | A finding nobody can argue with |
| sample size | A rate over 8 bookings rendering identically to a rate over 8,000 |
| source diversity | One table read ten times presented as ten sources |
| disagreement sought | Confirmation, dressed as research |
| source quality | Marketing copy entering as evidence |
| confidence calibration | A number attached to a feeling |
| **causal claim is earned** | "Deposits reduce no-shows" from data nobody intervened in |

Failing `causal claim is earned` routes the recommendation to **`revise`**, not `proceed`.

`containsCausalLanguage()` scans generated text for 15 patterns — *causes, causing, because of, due to, leads to, drives, driving, results in, makes …more/less/likely, improves, increases, reduces, prevents, fixes, solves* — because a recommendation is written by something that will otherwise reach for the strongest available phrasing.

`reframe()` **does not rewrite**. The original claim stays visible with the restatement beside it:

- `likely_cause` → unchanged
- `association` → `Associated, not shown to cause: <claim>`
- `observation` → `Single observation, not a pattern: <claim>`
- `no_claim` → `Not supported by evidence: <claim>`

Softening the wording silently would be worse than leaving it strong, because the reader could no longer tell the claim had been checked.

## Review detail — BUILT

Every review carries nine required fields. Each prevents a specific failure:

| Field | Without it |
|---|---|
| `observed` / `segment` | "No-shows are up" — up among whom, from what? |
| `sampleSize` (null ≠ 0) | Two different claims rendering identically |
| `baseline` | A number with nothing to compare it to is a number |
| `dataQualityLimits` | Absence of a field read as absence of the thing |
| `alternativeExplanations` | The first explanation that fits is rarely the only one |
| `confounders` | The reason product decisions go wrong on clean data |
| `causalConfidence` | What kind of claim this can support at all |
| `nextBestTest` | A criticism with no next step is an obstacle |

**Confounder prompts are candidates, not findings.** Nothing detects a confounder — a confounder is a fact about the world, and this has only the claim's wording. Five Poschi-shaped families are matched on wording and raised so they get *answered* rather than unconsidered:

- **no-shows / cancellations** → seasonality, service-type mix, booking lead time
- **deposits / pricing** → selection effect, price level
- **activation / onboarding** → acquisition channel, cohort maturity, survivorship
- **retention / churn / rebooking** → tenure mix, client type
- **marketing / campaigns** → concurrent activity

Plus two raised universally for any observational claim: *instrumentation change* ("a metric that moved when the tracking changed did not move in the world") and *anything else shipped in the same window*.

They are labelled as prompts throughout. A list of suspicions presented as findings would be its own fabrication. They are **not** raised for a controlled comparison — that is what rules them out, and raising them anyway teaches the reader to skip the list.

---

# Stage 3 — Report

## Future state

The report moves through a lifecycle. It cannot skip the Critic, and it cannot be sent as a draft.

```
  draft ──▶ generated ──▶ under_critic_review ──▶ ready_for_owner_review ──▶ archived
              │                    │                        │                    │
              └──────────────┬─────┴────────────────────────┴────────────────────┘
                             ▼
                        superseded  (terminal — no transitions out)
```

`under_critic_review` can go back to `generated` (revision). **There is no edge from `generated` to `ready_for_owner_review`** — a report cannot reach you without having been through the Critic. That is the point of the sequence.

**Deliverable states: `ready_for_owner_review` and `archived` only.** Delivering a draft sends a finding nobody reviewed.

**Delivery states are deliberately absent from this lifecycle.** A report is delivered by zero, one, or several channels, each on its own record. Collapsing that into report status would make "emailed" and "published" mutually exclusive, and would leave a report that was emailed but not published with no honest state to be in.

## The one rule of delivery — BUILT

> Send exactly what was approved, to exactly whom was approved, or send nothing.

The failure this guards is specific and quiet: a draft is shown, you approve it, and something downstream regenerates the body, re-resolves the recipient, or attaches a file. Nothing errors. Your consent was to a message you can no longer see, and no artefact anywhere records the difference.

**Fingerprint binding — BUILT.** The approval binds to a hash over ten named fields: report id, report **version**, channel, recipient id, recipient email, subject, body, attachments, classification, privacy level. The hash is **recomputed from the draft as it now stands** immediately before sending — never read off the draft's own stored field, which would be comparing a hash against itself.

Leaving one field out is the whole vulnerability. Omit `attachments` and a file can be added after approval. Omit `reportVersion` and a regenerated report ships under consent given for the old one. Attachments are sorted before hashing so order cannot change what is sent without changing the hash — and so adding one always does.

Field names are spelled out rather than spread from the draft, so a new draft field cannot silently drop out of the binding. It has to be added deliberately, and a test checks the list.

**The recipient is an id, not an address — BUILT.** Delivery takes a recipient *id* resolved against a config allow-list. **An address cannot be passed in at all** — there is no argument anywhere in this path that could carry one. A caller wanting to mail somewhere else would have to edit your config file, which is a different kind of act with a different audit trail.

Four separate refusals, because "we will not send there" and "we cannot send there yet" are different facts:

| Code | Means |
|---|---|
| `unknown_recipient` | Not in the allow-list (and it names what is) |
| `recipient_inactive` | Present but switched off |
| `channel_not_allowed` | Allow-listed for email, not for admin publish |
| `external_recipient_refused` | `allowExternalRecipients` is set — **and no code path honours it** |

That last one is read *only* so a config that sets it fails loudly rather than quietly widening what can be reached.

**The draft does not compose a message — BUILT.** Subject and body arrive fully formed; an empty one is refused rather than filled in. A delivery path that can write a message is a delivery path that can write a *different* message.

**You see the whole message — BUILT.** `renderDraftForApproval()` shows the entire resolved body, the full recipient address, every attachment with size, and the classification. A prompt that summarises what it is about to send is asking consent for the summary.

**24-hour draft TTL — BUILT.** A message approved last week describes a report that may have been regenerated since.

**Refusal returns a result, never throws — BUILT.** A blocked send is a normal outcome that has to be *recorded* as a delivery outcome, not an exception that unwinds the stack and leaves nothing behind.

## The publication gate — BUILT

Before anything leaves FlowAgent, `checkPublicationPayload()` runs. It **rejects rather than redacts**: silently stripping a field would mean the report that was reviewed and the report that was published are different documents.

It collects **every** rejection, not the first — the person fixing a report wants the whole list — and names a dotted path for each so it can be acted on without searching the document.

Seven rejection codes: `personal_field`, `personal_value`, `credential`, `wrong_scope`, `unknown_field`, `missing_field`, `too_large`.

This duplicates the inbound redactor deliberately. **The two guards fail for different reasons.** The inbound redactor is bypassed by anything that did not come through the connector — a figure pasted into a summary, a hand-written paragraph, a code path nobody has written yet. This one sits where data actually leaves and does not care how it arrived.

It catches, at any depth: ~60 personal field names; raw record collections (`bookings`, `payments`, `payouts`, `messages`, `rows`, `records`); intake and agreement content; email addresses, phone numbers, card numbers, IBANs and bearer tokens **written into prose**; a non-Poschi scope; a classification other than internal business intelligence; and a payload large enough to be carrying rows.

**`buildPublication()` copies named fields only — no spread.** A new field added to the report type cannot leak into a publication by accident; it has to be added here on purpose.

Limitations and confounders travel *on the payload*, so they cannot be lost between the review and the thing the reader is handed.

### The phone-number predicate

A worked example of the standard the whole guard is held to. A phone number and a date are both punctuated digit runs, and a regex loose enough for one catches the other. So the predicate finds digit runs, strips punctuation, and judges what is left.

- **Punctuated**: any separator or `+` prefix → a number. Catches `(555) 123-4567`, `555.123.4567`, `+1-555-123-4567`, `+44 7700 900123`.
- **Unformatted**: shape alone. **North American area codes never begin with 0 or 1** — that is the whole rule, and it earns a bonus: a Unix timestamp in seconds begins with `1` for the next two centuries, so `1789121470` falls out without being special-cased.

One judgement call: NANP also says the *exchange* cannot begin with 0 or 1, which would reject `555-123-4567` — the number everyone writes when they mean "a phone number". Left out deliberately. The asymmetry decides it: over-reaching costs an edit, missing publishes a customer's number.

Verified in both directions. Ignored: `$1,250,000`, `318 providers over 90 days`, `2026 Q3 saw 4500 bookings`, ISO date ranges, `1,240 bookings in the period`. A guard that rejects ordinary reporting is a guard that gets removed.

## Scope isolation — BUILT

Every record carries `domainScope: 'business:poschi'`, and the delivery path writes nowhere else.

**Writable (5):** delivery drafts, delivery events, delivery outcomes, audit events, report exports.

**Forbidden (10), stated rather than implied.** Three groups, all three matter:

- *Poschi writes* — a thing that mails a report has no business changing a payout, a payment, a booking, a customer, a provider or a setting.
- *Poschi reads* — `business:poschi.metrics.read` and `business:poschi.raw_records.read`. The delivery capability cannot see the underlying data at all. It sends what was approved; it cannot check a figure, and therefore cannot change one.
- *FlowAgent writes — the subtler and more important pair* — `personal.memory.write` and `flowagent.general_context_graph.write`. **A report about your client's booking funnel is not a FlowAgent lesson.** Letting either drift into general outcomes or the shared Context Graph would mix your customer's business data into your own memory with no way to separate them again afterwards.

## What is specified but not built

| Piece | State | Needs |
|---|---|---|
| **The agent that writes a report** | **SPECIFIED** | The connection. No `poschi-intelligence` agent is registered — the report *shape* and *gates* exist; the thing that produces one does not. |
| Email transport | SPECIFIED | An SMTP or provider credential |
| Admin publish transport | SPECIFIED | `POST /api/internal/flowagent/admin-reports` — **work in your Poschi codebase, not this one** |
| PDF renderer | SPECIFIED | A real report to render |
| Markdown export | SPECIFIED | Buildable now — needs no renderer |
| Export record store | SPECIFIED | Types exist (`PoschiReportExport`, 2 formats, 5 statuses, server-generated filename); no table |

On that last row: the filename is server-generated by design. A filename built from user input is a path-traversal and header-injection surface for no benefit.

The absence of a `poschi-intelligence` agent is enforced, not accidental. FlowAgent's maturity gate (`assertRegistrable`) throws at boot if an agent is declared `active`, `validated`, `restricted` or `deprecated` without an implementation. There is no way to advertise a report-writing agent that cannot write reports.

---

# The one blocker

Everything above delivers reports that cannot be generated yet. To generate the first one I need:

1. **Base URL** for the Poschi API
2. **Auth header name** and scheme
3. **Paths** for the five aggregate resources
4. **Response shape** for at least one of them
5. **A scoped read-only token**, separate from any admin credential

With those, the first vertical slice runs end to end: **Provider Activation Metric → Evidence → Venture Problem → Critic Review → Experiment Proposal → Approval → Outcome → Lesson Candidate → Context Graph → Agent Watch.**

---

# Appendix

## File map

| Path | Holds |
|---|---|
| `daemon/src/integrations/poschi/config.ts` | Connection shape, validation, host derivation, private-host rules |
| `daemon/src/integrations/poschi/client.ts` | GET-only client, 10 error codes, audit entries, health check |
| `daemon/src/integrations/poschi/redact.ts` | Inbound redaction with a visible report |
| `daemon/src/integrations/poschi/reports/types.ts` | Report, lifecycle, draft, outcome, export, scope lists |
| `daemon/src/integrations/poschi/reports/delivery.ts` | Fingerprint, recipient resolution, draft, approval render, send gate |
| `daemon/src/integrations/poschi/reports/payload.ts` | Publication gate, PII detection, named-field build |
| `daemon/src/core/agents/causal.ts` | The causal ladder, framing, reframing |
| `daemon/src/core/agents/reviewDetail.ts` | Required review fields, confounder prompts |
| `daemon/src/core/agents/flowCriticAgent.ts` | Seven checks, including `causal claim is earned` |
| `daemon/src/core/bootstrap.ts` | Tool registration, health check wiring |
| `daemon/src/server.ts` | Client construction, audit sink, agent dependency injection |
| `daemon/src/core/ask.ts` | Poschi question intent, and the honest refusal when unconnected |

## Configuration locations

| File | Holds | In git? |
|---|---|---|
| `~/.flowagent/poschi.json` | Base URL, resource map, allowed params | No — outside the repo |
| `~/.flowagent/connections.json` | The credential, under `http_named` | No — outside the repo |

The secret never appears in `poschi.json`, and never reaches an agent.

## Test coverage

| Suite | Tests |
|---|---|
| Poschi (3 files: connector, delivery, payload) | **99** |
| Causal ladder | 26 |
| **Daemon total** | **1,448** |

**One known failure, unrelated to Poschi.** `src/flowtask/__tests__/taskService.test.ts:221` — a cursor-pagination test that creates five tasks with a 1 ms sleep between them and paginates by `created_at`. Under the full parallel run the sleep does not reliably advance the millisecond clock, two tasks share a timestamp, and the cursor skips one. It passes in isolation on every run. It is a timing assumption in the test, not a defect in pagination, and it predates this work. Worth fixing; not fixed here.

## Tool registration, as it stands today

| Field | Value |
|---|---|
| Tool id | `poschi` |
| Status | `not_configured` |
| Supported actions | *(none — populated only when configured)* |
| Allowed agents | *(none — would be `flow-research`, `venture-flow`, `flow-watch`)* |
| `lastError` | "No poschi.json in ~/.flowagent — the connection has not been set up yet." |

`connected` is granted only by a health check that actually ran and actually returned records. It is never self-declared.

---

*Generated from the live runtime and source on branch `v2-production` at commit `67c9ff1`.*
