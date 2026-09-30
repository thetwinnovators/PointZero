# 0006 — Model capabilities are reported, never assumed

**Status:** accepted (M2)

## Context

Spec §3 requires a capability check before a run starts: tool calling for the
`coder`, image input for the `critic`. The tempting implementation is a table of
known model names. It is wrong within a month — models are renamed, quantised,
re-tagged, and a user can `ollama cp` anything to any name.

Assuming *in favour* is worse than being wrong. A critic assumed to have vision
produces a critique loop that silently never runs, which removes most of what
stops a build looking generic, and nothing anywhere says so.

## Decision

Capabilities come from the provider. Ollama's `/api/show` returns a
`capabilities` array; measured on this machine at Ollama 0.22:

```
qwen2.5:7b-instruct  ["completion","tools"]
llava:latest         ["completion","vision"]
```

Three outcomes, kept distinct:

- **reported, has it** — fine.
- **reported, lacks it** — a problem, in the words §3 asks for: *"Visual
  critique unavailable: the selected critic model doesn't accept images. Design
  quality will be significantly lower."*
- **could not ask** — `source: 'unknown'`, both capabilities false, and a
  different message saying we could not confirm. Not a pass, not a failure.

The distinction between "it said no" and "we could not ask" is the point. They
need different words in front of a user: one is a model choice to change, the
other is Ollama being down.

## Consequences

- A provider that does not report capabilities degrades to `unknown` and warns,
  rather than being assumed capable.
- Adding a hosted provider means implementing `capabilities()` for it. That is
  the right amount of work for the guarantee.
- The warning wording is asserted in tests, not just its existence — a warning
  that said "capability mismatch" would pass a weaker test and help nobody.
