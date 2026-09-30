# 0001 — The execution engine lives in the daemon

**Status:** accepted (M1)

## Context

Spec §2 sketches the module layout as `src/features/flow-code/build/…`. FlowAgent
has no `src/features/` directory, and more importantly `src/` is the browser
bundle. The execution engine needs the filesystem, child processes, and a
SQLite database; none of those exist in a browser.

## Decision

The engine lives at `daemon/src/flow-code-build/`, following the daemon's own
convention of one directory per domain (`flow-trade/`, `flow-memory/`,
`flow-reports/`). The Build **UI** will live app-side under `src/` when M4
arrives, and will reach the engine over the daemon's existing HTTP API.

Workspaces live at `<dataDir>/flow-code-build/projects/<slug>/`, where `dataDir`
is the daemon's existing `~/.flowagent`. Not in the repository: a build is the
user's data, not a checkout, and writing generated projects into the FlowAgent
working tree would put them in `git status` and eventually in a commit.

## Consequences

- Spec §0.1 said to conform to what exists, and this does; nothing about the
  phase model or the tool contract changes.
- The UI cannot call the engine directly and will need the §8 API. That was
  already true of every other daemon-backed section.
- A user looking for their generated project finds it under `~/.flowagent`,
  which needs saying in the Done report rather than being left to discovery.
