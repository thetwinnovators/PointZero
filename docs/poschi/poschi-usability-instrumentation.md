# Capturing the usability data POSCHI Intelligence now accepts

FlowAgent's report schema accepts funnel stages, per-route page engagement, and
provider usage as of this change. POSCHI emits none of it yet — it has no
analytics of any kind — so this is what has to exist on the POSCHI side, and the
prompt to build it.

**Nothing here has been applied to the POSCHI repository.** It is read-only as
far as this work is concerned.

## The rule that shapes the whole contract

A stage nobody instrumented arrives as `"reached": null, "instrumented": false`.
It must never arrive as `0`.

Those two render identically on a chart and mean opposite things — one says
everybody dropped out here, the other says nobody looked. The schema rejects a
payload that reports a count for an uninstrumented stage, and drop-off is
derived between adjacent *instrumented* stages only, never straight across a
hole. A funnel with a gap in the middle yields drop-off either side of it plus a
named blind segment, rather than one confident number spanning all three.

That is why the exporter should ship stages it cannot yet measure, marked
`instrumented: false`, rather than omitting them. An omitted stage is invisible;
a declared-blind stage becomes the report's top recommendation.

## What each requested data point needs

| You asked for | Shape | What POSCHI must emit |
|---|---|---|
| Completed provider sign-up | `provider_signup_funnel` stages | one event per signup step |
| Drop-off during sign-up | derived | nothing extra — it falls out of the stages |
| Complete provider profile setup | `provider_profile_setup_funnel` stages | events for services added, availability published |
| Drop-off during profile setup | derived | as above |
| Completed bookings | `booking_funnel` stages | `booking_requested`, `booking_confirmed` |
| Incomplete booking flow (where) | derived | an event on the availability/calendar step |
| Page visits (which pages) | `pages[].visits` | route-level view event |
| Top 5 click-through | `pages[].click_through_rate` | primary-action click per route |
| Drop-off (which pages) | `pages[].exits` | last-route-in-session |
| Page stalls (which pages) | `pages[].stalls` + `stall_definition` | dwell without interaction past a stated threshold |
| Provider usage rates | `provider_usage` | any recorded provider action |

Two of these are blocked on product gaps rather than instrumentation: **there is
no service entity and no availability entity** in the reviewed bundle, so
"services added" and "availability published" have nothing to fire on until
those exist. Ship them as `instrumented: false` and the report will say so.

## Payload shape

```json
{
  "resource": "provider_signup_funnel",
  "metric_definition": "Stylists who began signup in the period and how far each got.",
  "sample_size": 1432,
  "validity": "usable",
  "overall": { "signup_started": 1432, "signup_completed": 604, "signup_completion_rate": 0.4218 },
  "comparison": { "previous_period_signup_completion_rate": 0.5106 },
  "stages": [
    { "id": "signup_started", "name": "Signup started", "reached": 1432, "instrumented": true, "event": "provider_signup_started" },
    { "id": "profile_basics", "name": "Name and photo entered", "reached": null, "instrumented": false, "event": null,
      "note": "No event fires on this screen." }
  ],
  "data_quality": { "missing_data_notes": [], "tracking_notes": [], "privacy_level": "aggregate_only" }
}
```

Pages, on a metric of their own:

```json
{
  "resource": "page_engagement",
  "stall_definition": "A session that stayed on the route for more than 90 seconds with no click, keypress or navigation.",
  "pages": [
    { "path": "/client/stylist/:id", "name": "Stylist profile", "visits": 52840, "exits": 12904,
      "stalls": 3180, "median_dwell_ms": 41000, "click_through_rate": 0.1723 }
  ]
}
```

`stall_definition` is required once any page reports a stall. A stall count with
no threshold behind it means whatever the reader assumes, which is the failure
`metric_definition` already exists to close.

## `path` must be a route pattern

`/client/stylist/:id` is a surface. `/client/stylist/7f3a91` is one provider's
page, and a list of those is a record list with a different column heading. The
schema refuses any segment that looks like a concrete identifier — a uuid, a
long hex string, a bare number, or anything mostly digits — because
aggregate-only is a property this pipeline has to enforce rather than request.

## Prompt for Claude Code, against the POSCHI repository

```text
Add aggregate product analytics to the House of Style (POSCHI) application.

There is currently no analytics of any kind: no tracking package, no event
emission, no error boundary, no telemetry. Do not add a third-party analytics
vendor. Write events to the existing Supabase backend.

1. One append-only event record.

Add a server endpoint and a client helper that records:
  event name, ISO timestamp, route pattern, an opaque session id,
  and aggregate properties only.

Never record: user or provider ids, email addresses, names, phone numbers,
free-text input, or any URL containing a concrete identifier. The route must be
the PATTERN (/client/stylist/:id), never the resolved path.

2. Emit at these points, which already change state.

Provider signup:      provider_signup_started, provider_email_submitted,
                      provider_otp_verified, provider_account_created
Provider setup:       provider_setup_opened, provider_profile_publishable
Booking:              stylist_profile_viewed, booking_requested,
                      booking_confirmed
Invitation:           invitation_sent, invitation_accepted
Appointment outcome:  appointment_completed, appointment_no_show

Do NOT emit an event for a step that does not exist. There is no service entity
and no availability entity in this codebase; leave those stages unemitted and
report them as instrumented:false rather than inventing a zero.

3. Route-level engagement.

Record a view per route pattern, an exit when a session's last route is this
one, a primary-action click per route, and dwell measured to the last
interaction. Define a stall explicitly and put the threshold in the exporter
output.

4. Exclude simulated records.

The admin data generator writes profiles with ids prefixed "simulated-". Mark
generated records with an explicit field instead of relying on that prefix, and
exclude them from every aggregate. Report how many were excluded.

5. Normalise appointment status first.

Two vocabularies are live: the admin metrics endpoint counts uppercase
COMPLETED/CANCELLED, the appointment lifecycle module writes lowercase
completed/client_cancelled/stylist_cancelled/no_show. Pick one, migrate the
records, and make counting code fail loudly on an unrecognised status rather
than skipping it. Any funnel built before this is counted against the wrong
denominator.

6. Weekly exporter.

Produce the JSON FlowAgent's schema accepts: metrics with stages, pages and
stall_definition as documented in docs/poschi/poschi-usability-instrumentation.md.
Every stage that emits no event must be sent with reached:null and
instrumented:false. Never send 0 for a stage nobody measured.

Constraints:
- Aggregate only. No row-level data leaves the database.
- No new paid vendor.
- Add tests for the redaction rules and the route-pattern normaliser.
- Do not deploy to production or merge into a protected branch.
```

## What the report does with it

Given the payload above, the engine produces, per funnel:

```
4 of 5 stage(s) emit an event.
Nobody can see "Name and photo entered" between "Email code verified" and
"Account created" — those stages emit nothing, so anyone lost there is counted
against the last step that does emit.
Largest measured drop: 37.5% between "Email submitted" and "Email code verified".
That is the largest drop that CAN be seen, not necessarily the largest one.
```

and ranks the instrumentation gap **above** the ordinary diagnostics, because
"plot it by day" is advice you can follow and learn nothing from while a stage
in the middle of the funnel emits nothing.
