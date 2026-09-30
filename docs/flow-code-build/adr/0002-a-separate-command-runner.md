# 0002 — Builds do not use `adapters/shellAdapter`

**Status:** accepted (M1)

## Context

The daemon already has `adapters/shellAdapter`, which spawns without a shell,
enforces an allowlist and applies a timeout. Reusing it was the obvious move and
§0.1 asks for exactly that kind of reuse.

It spreads `process.env` into every child:

```ts
env: params.env ? { ...process.env, ...params.env } : process.env
```

For the daemon's own agents that is fine — they run fixed commands and nobody
reads their output back. A build is different in one specific way: whatever a
command prints is returned as a tool result, fed into a model's context, and
written to the run log. One `npm config list`, one crash dump, one verbose error
from a tool that echoes its environment, and the daemon's entire environment is
somewhere it cannot be withdrawn from. It also has no output cap, so a runaway
process can exhaust memory.

## Decision

Builds run through `flow-code-build/execution/commandRunner.ts`: an environment
built from nothing rather than filtered down from `process.env`, an output cap,
and a timeout that kills the process tree rather than the one process Node can
see.

`shellAdapter` is left alone. Changing its environment handling would alter
behaviour for every existing agent to fix a problem none of them has.

## Consequences

- Two command runners in the daemon, which is a real cost. They are not
  near-duplicates: the tier policy, the approval pause and the scrubbed
  environment only make sense for builds.
- If the daemon's own agents ever start returning command output to a model,
  they should move to this one rather than the other way round.
