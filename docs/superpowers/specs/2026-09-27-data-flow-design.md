# Data Flow — design

**Date:** 2026-09-27
**Status:** approved for phases 1–3

Turn data into clear, polished, exportable visual stories.

## What this is

A workspace where somebody pastes or uploads a dataset, sees what FlowAgent
made of it, picks or accepts a chart, and exports the result. The version being
built now stops at SVG export. AI assistance, animation and the other four
export formats come after, and the architecture is shaped so they bolt on
rather than cut in.

## Three decisions taken before any code

### ECharts, not D3

The brief says D3. This repository has no D3 and does have ECharts 6.1,
rendered server-side to SVG, with the reasoning written into
`daemon/src/flow-reports/report/charts.ts`: a canvas chart lands in a PDF as a
bitmap, animation breaks the byte-stable export guarantee, and SSR produces a
real text layer whose axis labels are selectable.

Every property the brief asks SVG for — vector export, accessible metadata,
reliable PDF and PowerPoint paths — is the reason ECharts was chosen there. A
second charting system would be the same drift this codebase keeps paying for:
three icon sets that disagreed, two route maps that disagreed, a product
knowledge base four features behind the product.

ECharts covers every version-one chart type except the funnel and the KPI
cards, which are small bespoke components. D3 stays available for the deferred
list — sankey, chord, ridgeline — where ECharts genuinely cannot reach.

### The dataset lives in SQLite, in the daemon

A new table beside `flow_report_*`, using the same migration machinery.
Browser storage is what the rest of the app uses and is the wrong choice here:
it is per-origin, a dataset is large, and there is a written record in this
project of data being lost when a different build was served on the same port.

### The model writes a patch, never a whole specification

`OLLAMA_CONFIG.numCtx` is a hard ceiling of 4096 tokens, and Ollama does not
refuse a prompt that exceeds it — it evicts the oldest tokens, which is the
instruction, and answers from whatever is left. A full `ChartSpec` plus a
dataset summary plus the response does not fit.

So when AI arrives in a later phase it will emit a small patch against a
deterministic base specification — a chart type, a field mapping, a title, one
transformation — and never the whole object. The deterministic recommendation
rules below produce the base. This is also what makes "render without needing
LLM access" true rather than aspirational: the LLM is an accelerator on a path
that works without it.

## Layers

Kept apart so none of them knows about the others:

```
ingest → normalize → validate → recommend → specify → validate spec → render → export
```

`render` takes a validated spec and rows. It has no idea an LLM exists.

## Files

Under `src/data-flow/`, matching `src/flow-reports/`. This repository does not
use `src/features/`, so the brief's suggested tree is adapted rather than
copied.

| File | Responsibility |
|---|---|
| `data/parseDelimited.ts` | CSV and TSV, including quoted fields and embedded newlines |
| `data/parseJson.ts` | JSON array, or an object containing one |
| `data/parseXlsx.ts` | First sheet, via the `xlsx` package already present |
| `data/inferFieldTypes.ts` | Type and role per column, from sampled values |
| `data/normalizeDataset.ts` | Original rows kept; normalized rows derived |
| `data/validateDataset.ts` | The warning list below |
| `schemas/chartSpec.ts` | Zod. The only way a spec becomes trusted |
| `charts/recommend.ts` | Deterministic rules, no model involved |
| `charts/ChartRenderer.tsx` | Registry lookup, then render |
| `state/dataFlowStore.tsx` | Context and reducer. No new state library |
| `DataFlowSetup.tsx`, `DataFlowWorkspace.tsx` | The two screens |
| `daemon/src/data-flow/` | Store, routes, and SVG rendering via ECharts SSR |

## Dataset model

As the brief specifies, with one rule above all others: **the original rows are
never modified.** `normalizedRows` is derived, every transformation is recorded
with what made it and when, and nothing is dropped without a warning saying how
many and why.

## Validation

Refusing to chart bad data is the feature, not an obstacle to it.

Checked before anything renders: empty dataset, missing headers, duplicate
headers, ragged rows, numbers stored as text, mixed currency and percentage
formats, unparseable dates, missing values, duplicate rows, categories with
cardinality too high to plot, identifier columns that must never be summed,
an aggregation that cannot apply to the chosen field, too few fields for the
chart type, and a row count too large to render synchronously.

Each produces a `DatasetWarning` with a severity and the fields it concerns.
Warnings do not block; they are shown. Errors block.

## Deterministic recommendation

| Shape of the data | Charts offered |
|---|---|
| one category + one measure | bar, horizontalBar, pie, donut |
| time + one measure | line, area |
| time + category + measure | multiLine, groupedBar, stackedArea |
| two measures | scatter |
| two measures + a magnitude | bubble |
| one measure, distribution | histogram |
| two categories + measure | heatmap |
| hierarchy + measure | treemap |
| ordered stages + measure | funnel |
| a single number | kpi |

With the quality rules the brief sets: horizontal bars when labels are long, a
warning when a pie has too many slices or slices too alike, no truncated bar
axis without an explicit override and a warning, a warning past the readable
number of lines, and colour never the only carrier of meaning.

## What phase one through three delivers

Paste or upload CSV, TSV, JSON or XLSX. See the fields FlowAgent detected, their
types, and every warning. See recommended charts with the reason each was
recommended. Pick one. Map fields. Render from a Zod-validated spec. Export SVG.

Charts built now: bar, horizontalBar, groupedBar, stackedBar, line, multiLine,
area, scatter, pie, donut, histogram, kpi, table. The remaining six of the
version-one list — stackedBar100, stackedArea, bubble, heatmap, treemap,
funnel — follow in the same registry once the shape is proven.

## Deliberately not in this phase

The AI assistant, animation, and PDF, HTML, GIF and PPTX export. Three of those
four exports already have their machinery in the daemon — Playwright for PDF,
pptxgenjs for PowerPoint — so they are wiring rather than invention. GIF needs
a new dependency (`gifenc`, MIT, no native build) and is the only one that does.

An export is not done until a generated file has been opened and checked. That
is the brief's rule and this project's, and it is why five formats are not being
claimed in one pass.
