# What the POSCHI codebase says, and what it changes about the reports

Reviewed 2026-09-14, read-only, against the House of Style code bundle supplied
by the owner. The output of the review is
`~/.flowagent/poschi-context.json` — this document records what was found, why
the context file says what it says, and what would have to change to say more.

The bundle is a Figma Make export, not a version-controlled checkout. Everything
below marked **verified** was read in its source. Nothing was confirmed against a
running deployment.

## What the product actually is

House of Style is a SaaS platform for professional stylists and interior
designers to run their client relationships: appointments, lookbooks and
galleries, colour matching, client records, invitations, subscription billing,
and an admin layer with tunable rate limits and a launch-readiness checklist.

It is **relationship-led, not a marketplace.** A client normally arrives because
a named stylist invited them by email or QR code. There is also a client-side
path — browse available stylists, send a connection request, stylist accepts —
but the invitation is the main door. This matters because the report's booking
funnel begins at profile views, which describes a discovery-led product.

## The five findings that change what a report may claim

### 1. There is no product analytics of any kind

No analytics or error-reporting package is installed. No `track(`, `capture(`,
`logEvent(` or equivalent call exists anywhere in the application or server
source. No feature flags, no experiment framework, no error boundary, no
web-vitals, no performance observer.

Every reported number therefore has to come from scanning stored records, which
can only show what is true *now* — not what happened, in what order, or what
stopped being true. This single fact is behind most of the rest.

### 2. Two of the reported metrics reference product concepts that do not exist

`provider_activation` is defined as providers who "completed onboarding, have at
least one active service, and have availability configured". The stored record
types are `profile`, `appointment`, `transaction`, `subscription`, `invite`,
`notification`, `lookbook`, colour and gallery activity. **There is no service
entity and no availability entity.** Onboarding completion is a flag set when the
first-run product tour is dismissed — it records that a tour was closed, not that
a stylist finished setting up.

`product_health` reports client-side sessions, grouped errors, affected sessions
and latency. There is no client-side telemetry in the bundle at all, so this
metric cannot be traced to this artifact.

### 3. Two appointment status vocabularies are live at once

The appointment lifecycle module writes lowercase statuses — `requested`,
`pending_stylist`, `tentative`, `confirmed`, `rescheduled`, `client_cancelled`,
`stylist_cancelled`, `completed`, `no_show` — and records a cancellation
timestamp and reason.

The administrative metrics endpoint in the main server counts uppercase ones —
`COMPLETED`, `CANCELLED` — with no timestamp and no way to tell a client
cancellation from a stylist one.

A count written against one vocabulary silently excludes every record produced by
the other, and reports zero rather than failing. A miscount of that shape looks
exactly like a real change in behaviour.

### 4. A no show only exists if the stylist marks it

Only the STYLIST role may transition an appointment to `completed` or `no_show`,
and nothing marks an outcome automatically once the slot has passed. An
appointment nobody recorded keeps its previous status forever and is counted as
neither. A fall in the no-show rate and a fall in stylist recording discipline
produce the same number.

### 5. Simulated records share the live store

An administrator endpoint generates simulated stylist and client profiles into
the same store as real ones. They carry a recognisable id prefix but are
otherwise ordinary records, and nothing marks a store as having been seeded. A
population figure that does not filter them out overstates both sides, and a
period containing a seeding run can look like growth.

## What this does to the recommendations

**Exactly one lever has a confirmed direct join to a reported metric.**
Appointment lifecycle rules mechanically determine what counts as a cancellation
and what counts as a no show, so it joins `cancellations` and
`cancellations_and_no_shows`. Every other lever in the file has an empty
`affects` list on purpose — the metric it would plausibly move is either not
measured, or defined against something the product does not have. The report now
says so per metric, rather than producing a recommendation that reads confident
and points nowhere.

**No causal claim can rise above correlational.** There is no flag or rollout
mechanism, so nothing can reach a randomised subset of users. Until one exists,
every finding about a release is two things moving together. Adding a flag
mechanism is the prerequisite for controlled comparison, not a refinement of it.

**"Nothing changed in this window" is unusable.** There is no version-control
history, so `coverage` is `unknown → unknown` and `changes` is empty. The report
now states that absence of a recorded change means nobody looked.

### Four fabricated change entries were removed

The previous context file carried four `changes` marked `verification: verified`
— a provider verification step before service creation, availability validation
before publishing slots, a paid acquisition expansion, and an onboarding help
panel released to a random 20 percent of signups. None of those features exists
in the reviewed code.

The last one is why this could not be left alone: `random_20_percent` +
`percentage_rollout` + `verified` is the one combination that lifts a finding
above correlation, and it was authorising causal claims about a product with no
way to randomise anything. The removal is recorded in `coverage.notes` in the
context file rather than done silently, and the previous file is kept at
`~/.flowagent/poschi-context.json.seed-backup`.

## The shortest path to reports that can say more

In the order that unlocks the most:

1. **One append-only event record, written server-side** at the points that
   already change state — account created, invitation sent, invitation accepted,
   connection requested, appointment requested, confirmed, cancelled, completed,
   no show. Name, timestamp, aggregate properties only. One durable log makes
   every funnel and timing question answerable; a third-party vendor is not
   required.
2. **Settle what activation means for this product.** If it ends at a complete
   profile, store a completion timestamp. If it ends at a first client
   relationship or first appointment, both already exist as dateable records and
   are a better definition than the current one.
3. **Pick one appointment status vocabulary,** migrate the records, and make
   counting code fail loudly on an unrecognised status instead of skipping it.
4. **Any flag mechanism at all.** Without one, no report can ever do better than
   noting that two things moved together.
5. **Mark generated records with a field, not an id convention,** and have the
   exporter report how many it excluded so a reader can see the filter ran.

## Re-running this

The context file is append-only on `changes`, keyed on `changeId`, so a re-run
adds history rather than replacing it. Two things would make the next run
substantially better:

- Run it against the **production repository with git history**, so
  `coverage.repoHistoryReviewedFrom/To` can span a real window and "nothing
  changed" becomes usable.
- Confirm the **exact `resource` identifiers** the live exporter sends. The six
  in the file today were read from reports already uploaded to FlowAgent:
  `provider_activation`, `provider_retention`, `booking_funnel`, `cancellations`,
  `cancellations_and_no_shows`, `product_health`. A mismatch here produces no
  error — the file loads, warns about nothing, and silently yields no
  recommendations for that metric.

The prompt that regenerates the file is `docs/poschi/poschi-context-prompt.md`.
