# 0005 — Resume by re-reading, not by remembering

**Status:** accepted (M2)

## Context

Spec §5 requires runs to be resumable after an app restart. The easy shape is an
orchestrator object that holds the run in memory and a separate code path that
rebuilds it from the database on startup. Two paths, one of which is exercised
only after a crash, which is the one that will be wrong.

## Decision

There is no in-memory run. `engine.advance(runId)` reads the run and its phase
nodes from SQLite, walks to the first node that is not `done`, and executes it.
"Continue this run" and "resume this run after a restart" are the same call.

All eight phase nodes are written when the run is created, not as each phase is
reached. A resumed run can then see the whole shape of the work — including
what has not happened yet — without inferring the plan from what is missing.
The run and its nodes go in one transaction: a run without its nodes could be
restarted but not resumed.

Phases read their predecessor's output from disk (`research.json`) rather than
receiving it as an argument. A resumed run has no arguments to receive.

## Consequences

- Every phase boundary is a database round trip. At eight phases per run, that
  is not a cost worth optimising.
- The acceptance check can be honest: it closes the database, opens a new
  connection, builds a fresh store and engine, and advances. Resuming from
  objects still in memory would pass even if nothing had been persisted.
- A phase that wants to pass something forward must write it down, which is the
  behaviour the artifact model wanted anyway.
