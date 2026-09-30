# 0009 — axe-core is worth a dependency; Lighthouse is not

**Status:** accepted (M6)

## Context

Hardening needs two things §0.1 says to check the repo for first: accessibility
testing and performance measurement.

## Decision

**axe-core is added** (`devDependencies`, 4.13.0, ~1MB, no native build). It is
the tool spec §5 names, there is no substitute in the repo, and the alternative
— hand-written checks for contrast, names, roles and landmarks — would be a
worse implementation of a solved problem, maintained by us, producing results
nobody could compare against anything. It is injected into the page from
`node_modules` rather than a CDN, so verification works offline and the audited
version is the one in the lockfile.

**Lighthouse is not added.** Spec §5 asks it for LCP, CLS, INP and bundle size
"if a browser runner is available". It is ~100MB, launches its own Chrome
alongside the one Playwright already has, and of those four numbers three are
already in the page's own `PerformanceObserver` entries and the fourth from
`PerformanceResourceTiming`. `verification/runner.ts` reads them directly.

## Consequences

- LCP, CLS, DOM node count and transferred bytes are recorded. **INP is not** —
  it needs real interaction over time, and a number invented from a synthetic
  tap would be worse than the gap. The verification report leaves it out rather
  than reporting a fabricated one.
- No Lighthouse score. The report states measurements, not a grade, which is
  more useful for a regression check and less useful for a slide.
- If a Lighthouse score is ever wanted, it goes behind a flag: the cost should
  fall on the run that asked for it.
