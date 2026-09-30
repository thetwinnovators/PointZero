# 0010 — Build's own interface holds to the bar it enforces

**Status:** accepted (M4)

## Context

Spec §13: *"Build's own interface meets the same design and accessibility bar it
enforces."* That reads like a nicety. It is not — a feature that rejects a raw
hex in a generated component and ships one in its own is not enforcing a
standard, it is enforcing a standard on other people, and the first person to
notice stops believing the linter.

So the acceptance was run for real: Build's own source through Build's own
anti-slop linter, and axe over its rendered views.

## What it found

The first pass produced **25 blocking errors** in my own UI.

- **T3 (19)** — `text-[11px]` and `text-[10px]`, an idiom copied from the rest of
  FlowAgent, where it is everywhere. Fixed by using `text-xs`. The linter's own
  message applies: a value the scale does not have is a gap in the scale.
- **T4 (6)** — the direction specimen set `background`, `color` and `font-family`
  inline. Those *are* runtime values, but the rule allows only setting custom
  properties inline, not consuming them. Fixed by splitting it the way the rule
  intends: the component sets `--sp-*`, `specimen.css` consumes them.

Then **15 more**, all T2, in the stylesheet that fix produced. Which surfaced
the real finding: **FlowAgent has no spacing scale.** It has colour, radius,
type and font tokens; every component spaces itself with Tailwind's numeric
utilities, which is a scale the app does not own or name. That works until
something needs spacing in CSS.

Per §8.3, the remedy is an extensions file marked as proposed and derived from
the existing scale, not invented: `src/flow-code-build/tokens.extensions.css`
names `--space-1` … `--space-6` on Tailwind's own 4px base, so `--space-3` and
`p-3` are the same distance.

Finally **5 G5 warnings** — my own section labels were the all-caps tracked
eyebrow the rule describes. Whitelisting my own UI would have been the wrong
answer; they are field labels and now read as labels.

## Result

- anti-slop: **0 errors, 0 warnings** across 7 files.
- axe (WCAG 2.1/2.2 AA) at 360, 768 and 1440px on the projects and intake
  views: **0 violations**.

Both are scoped to `#flow-code-build`. Running axe over the whole document
reported contrast violations in FlowAgent's surrounding chrome — real, but not
Build's, and not something to fix silently under M4's heading.

## Consequences

- `--space-*` is proposed for promotion into `src/index.css`. Until somebody
  decides, it is scoped to Build.
- The lint and axe checks are scripts, not tests: both need a running dev
  server. They belong in the M4 acceptance record rather than the unit suite.
