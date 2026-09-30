# 0008 — Chromium is the HTML parser, not parse5

**Status:** accepted (M5)

## Context

Spec §5.1 requires a real HTML parser for the refactor inventory, "e.g. parse5,
not regex", and it is right to: the inventory's whole value is that it is
exhaustive. A regex that misses one `<a>` inside a comment, or one input with an
unquoted attribute, produces a parity check that passes while content is gone —
which is worse than no parity check, because it is believed.

The named option is a new dependency. §0.1 says to add one only when nothing in
the repo covers the need.

## Decision

Playwright is already a daemon dependency, for PDF rendering and now for
screenshots. `page.setContent(html)` runs Chromium's own parser.

That is not a substitute for a real parser — it *is* one, and a stricter test
than parse5 in the way that matters here: it parses with the same error recovery
the browser will use on the real page, so malformed markup is inventoried as the
user's browser actually sees it rather than as a spec-compliant parser wishes it
were. The same page object then measures the baseline, so the inventory and the
baseline screenshots come from one load.

## Consequences

- No new dependency, and one fewer parser whose behaviour has to be reconciled
  with the browser's.
- The inventory needs a browser launch, which is slower than parse5 and only
  happens when HTML is supplied.
- `readRebuilt` in the verification runner extracts the same shape from the
  rebuilt page, so the parity diff compares like with like — both sides read by
  the same engine, through the same selectors.
