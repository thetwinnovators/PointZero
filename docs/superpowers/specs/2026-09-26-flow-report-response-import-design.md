# Flow Report — importing a response document

**Date:** 2026-09-26
**Status:** design, awaiting review

## The problem

A Flow Report run produces dozens of findings. Someone — often a model working
in the analysed repository — answers them in a Markdown document: what was
fixed, what was a false positive, what is still open and why. Today that
document has no way into the report. Every answer has to be retyped into the
"Why is this resolved?" box one finding at a time.

This adds an import: pick the document, see exactly what it would change,
correct anything wrong, and apply the rest in one go.

## What this is not

- **Not a way to resolve a report by uploading a file.** Nothing is written
  until a preview has been confirmed. The document proposes; the person decides.
- **Not a second source of measurements.** An imported response is an account of
  work claimed, exactly like a hand-typed reason. It never touches
  `scoreAsMeasured`, and the existing note — *"Marking something resolved
  records that work was done; it is not a measurement"* — applies unchanged.
- **Not a document format.** The importer reads documents it did not write and
  cannot require a schema. See Matching.

## Matching

### The title is the only key

The resolution store already keys on `findingKey(f) = f.title.trim().toLowerCase()`,
which is what makes a resolution survive a rescan. The importer uses the same
key, so an imported response persists across scans on exactly the same terms as
a typed one.

A heading is turned into a candidate key by stripping, in order:

1. leading Markdown hashes of any depth
2. leading section numbering — `1.1`, `3.`, `14.2`, with or without a trailing
   space
3. a trailing parenthetical — `(Score 80/100)`, `(14)`
4. surrounding whitespace, then lowercased

Heading **level is ignored**. FlowAgent's own export writes `#### 3. <title>`;
the response document reviewed while designing this used `### 3.1 <title>`. The
next one will differ again. Depth carries no meaning here.

### Sections are a check, not a key

`## 1. Error log & reports (Score 80/100)` maps onto `CATEGORY_LABEL.error_log`.
All fourteen labels matched, in order, in the document reviewed — so the mapping
is used, but only to verify: if a title matches a finding in a category other
than the one its section names, that row is flagged in the preview as a
**category mismatch** rather than quietly accepted. It is still importable; it
just has to be looked at.

If a document has no recognisable section headings at all, matching proceeds on
titles alone and the preview says so.

### Ambiguity

If one candidate key matches findings in two categories and no section heading
disambiguates, the row is flagged **ambiguous** and defaults to not applying.
Guessing between two findings is the one failure a reader could not detect.

## Verdict to status

The verdict is read **only** from the response's opening claim: the bolded
`**Response — …**` lead if present, else the first sentence of the body. Reading
the whole body would let a passing mention of "resolved" three paragraphs down
decide the status.

Rules fire in this order. First match wins.

| Lead contains | Status | Closes? | Counts in score? |
|---|---|---|---|
| `not applicable` | `not_applicable` | yes | no |
| `open`, `partially resolved`, `largely resolved`, `needs_review`, `not yet`, `unstarted` | `noted` | no | yes |
| `resolved` | `resolved` | yes | no |
| `no action needed`, `informational`, `confirmed accurate` | `accepted_risk` | no | yes |
| anything else | `noted` | no | yes |

Rule order is the substance of this table. "largely resolved, filed as
`needs_review`" must land on rule 2, not rule 3 — work begun is not work
finished, and it is the more common phrasing of the two.

Every preview row shows **which rule fired and the exact text it fired on**, so
a wrong reading is visible before it is applied rather than inferred afterwards.

Against the document reviewed (32 responses) this yields approximately: 14
`resolved`, 4 `not_applicable`, 11 `noted`, 3 `accepted_risk`.

## A new status: `noted`

### Why it is needed

`saveResolution` takes `Exclude<FindingStatus, 'open'>`: an open finding has no
row, because `reopenFinding` deletes the row rather than setting a status. So
there is today **no way to attach text to a finding that is not closed**.

Eleven of the thirty-two responses in the reviewed document say, in effect,
"still open, and here is where it stands". Those are worth keeping. The existing
statuses cannot hold them:

- `resolved` / `not_applicable` would close them and move the score — false.
- `accepted_risk` means "we know, and we are living with it". That is a decision
  nobody made. Reusing it would put a claim in the user's mouth.

So `noted` is added to `FINDING_STATUSES`: **a response is on record, and the
finding is still open.**

### Why it is cheap

- `isClosedBy` gates on `CLOSED_STATUSES`, which `noted` is not in — so it does
  not close a finding and **the scoring code needs no change at all**.
- `sectionScore` already counts anything not closed. `noted` counts. Correct: a
  note is not a fix.
- `getRun` already reports `isClosedBy(r) ? r.status : 'open'`, so the finding
  reads as open while `f.resolution` still carries the text. That is the exact
  behaviour wanted.
- Cost is one entry in `FINDING_STATUSES` and one in `STATUS_LABEL`.

### What it exposes

`accepted_risk` has been in the type and in the scoring since before this work,
with **no `STATUS_LABEL` entry and no control that produces it**. Adding `noted`
means the reason panel must render a resolution that does not close its finding
— which fixes `accepted_risk`'s rendering at the same time. Both get a label.

The panel's heading, "Why is this resolved?", is wrong for a note. When the
status is `noted` it reads **"Response on record"**, and the finding keeps its
open styling.

### The alternative, rejected

Import only the statuses that already exist, and list the eleven open responses
in the preview as "left alone". Cheaper, and honest, but it throws away a third
of the document and leaves nothing behind — the user would have to keep the
Markdown file to know what was said. Rejected for that reason, not on cost.

## What gets written

One appended entry on the existing single resolution row, because the earlier
resolution spec requires one record per finding that edits update rather than
duplicate. `resolvedAt`/`resolvedBy` survive; `lastEditedAt`/`lastEditedBy` move.

```
<existing reason, if any, unchanged>

── Response imported 26 Sept 2026 from flowagent-response-2026-09-26.md ──
<response body, verbatim>
```

**Verbatim.** A summary of somebody's reasoning is not their reasoning, and the
person reading this in six months is entitled to what was actually written. The
separator names the file and the date so a later reader can tell an imported
account from a typed one without being told.

If no reason exists yet, the same block is written without a leading blank line.

## Guarding against the wrong document

Finding titles are generic. "No robots.txt" matches any report that has one, so
a response document for the wrong project will match and look successful. The
preview therefore leads with:

- the document's own first heading, verbatim — the reviewed file opens
  `# Response to FlowAgent repo analysis`, which is the fastest way for a person
  to notice they picked the wrong file
- **matched**, **unmatched in the document**, and **findings in this report with
  no response**, as three separate counts

A low match rate is stated plainly. It is never described as a successful
import, and it is never auto-applied.

## Architecture

### Where the parsing happens

The browser reads the file with `FileReader` and POSTs the **text**. The daemon
parses it.

- The daemon gains no filesystem surface. Its rules say it reads only inside the
  selected repository root; a user-picked file elsewhere on disk would be an
  exception to that, and there is no reason to make one. Text posted as data is
  not a path.
- Parsing sits beside `findingKey`, `CLOSED_STATUSES` and `CATEGORY_LABEL` —
  the vocabulary it maps onto — instead of duplicating that vocabulary in the
  client where the two could drift.
- It is a pure function over (document text, run) and is unit-testable against
  the real document without a browser.

### Modules

| File | Responsibility |
|---|---|
| `daemon/src/flow-reports/responseImport.ts` | Pure. Parse the document into sections and responses; normalise headings; match against a run; apply the verdict rules. Returns a proposed change set. Knows nothing about HTTP or the database. |
| `daemon/src/flow-reports/store.ts` | Gains `applyResolutions(rows)` — the batch sibling of `saveResolution`, in one transaction. |
| `daemon/src/flow-reports/routes.ts` | Two routes, below. |
| `src/flow-reports/ResponseImport.tsx` | File picker, preview table, apply. |
| `src/flow-reports/api.ts` | `previewResponses()`, `applyResponses()`, plus `noted` in the status type and label. |

### Routes

```
POST /flow-reports/runs/:id/responses/preview
  body: { text: string, filename: string }
  →    { document: { title, sections }, rows: ProposedChange[], counts }
  Reads nothing, writes nothing.

POST /flow-reports/runs/:id/responses/apply
  body: { filename: string, rows: AcceptedChange[] }
  →    { run: FlowReportRun, applied: number }
  One transaction. Returns the recomputed run, as the status route does.
```

`preview` is deliberately separate and side-effect free, so the expensive,
irreversible half is a distinct act the user takes after seeing the cheap half.

`apply` re-validates every row against the run — category, finding id, status —
exactly as the existing status route does. The preview's output is not trusted
on the way back in; a client that sent a finding id matching nothing would
otherwise write a row that silently does nothing for ever.

### Data flow

```
file → FileReader → text
     → POST preview  → parse → match → verdict rules → ProposedChange[]
     → user edits statuses, unticks rows
     → POST apply    → re-validate → applyResolutions (one transaction)
                     → getRun (resolutions + rescore applied on read)
                     → setRun in the page, score updates
```

Nothing derived is persisted: the score continues to be computed on read, so an
import can be undone by reopening the findings it closed.

### The button

**Import responses** in the report toolbar beside `.pdf` and `Markdown`. Import
is the inverse of export and belongs with it.

## Error handling

| Case | Behaviour |
|---|---|
| File is not text / not `.md` | Rejected client-side before reading, naming what is accepted. |
| File is empty or has no headings | Preview returns zero rows and says the document had no headings it could read — not an error. |
| No title matched | Preview shows the three counts with matched at zero. Apply is disabled. The document's first heading is shown, since a wrong file is the likeliest cause. |
| Category mismatch | Row flagged, shown with both categories, **unticked by default**. |
| Ambiguous title | Row flagged, **unticked by default**. |
| Verdict unreadable | Status `noted`, flagged as "verdict not read", reason still imported. |
| Run not found / finding not in run | 404 from apply, as the status route does. |
| Partial failure mid-apply | Cannot occur: one transaction, all or nothing. |

## Testing

Unit, `daemon/src/flow-reports/__tests__/responseImport.test.ts`:

- heading normalisation: `### 1.1 Foo`, `#### 3. Foo`, `## Foo (Score 80/100)`
  all reduce to `foo`
- each verdict rule fires, **and rule order holds** — "largely resolved, filed
  as needs_review" gives `noted`, not `resolved`
- a verdict word appearing only in the body does not decide the status
- category mismatch and ambiguous titles are flagged, not applied
- a document with no headings yields zero rows and no throw
- the real reviewed document parses to the expected split (14/4/11/3)

Store, in the existing store test file:

- `applyResolutions` writes all rows or none
- appending preserves `resolvedAt`/`resolvedBy` and moves `lastEditedAt`
- a `noted` row leaves `isClosedBy` false and the section score unchanged

Route:

- `preview` writes nothing — resolutions before and after are identical
- `apply` rejects a row whose finding is not in the run

## Open questions for review

1. **`noted` as a new status** — is a non-closing "response on record" state
   wanted, or should open responses simply not be imported?
2. **Verdict rule order** — rule 2 above rule 3 puts "largely resolved" at
   `noted`. Too conservative?
3. **`accepted_risk` gaining a label and a rendering** is a side effect of this
   work. Worth doing here, or left alone?
