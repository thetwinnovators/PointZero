# PointZero single-file prototype

`PointZero prototype.html` is the real PointZero app (`src/pointzero`) packed
into one HTML file that opens by double-click, with no server and no model.
Projects are kept in the browser's storage for that file.

## What is real and what is simulated

| Part | In the prototype |
| --- | --- |
| Every screen, the questions, scoring, verdicts, review, exports in the browser | The real app code |
| The server (`/api`) | Answered inside the page by `fakeServer.js`, in the real server's shapes |
| The model (.0, the analysis) | Played back by `playback.js`: answers recorded from a real run of PointZero on the local model (qwen2.5:7b), for the three sample requests. A question typed to .0 that was not recorded gets a note saying so |
| Project creation | Real (the app's own flow), with the recorded model answers |
| Web research | Sample results on reserved `.example` addresses (`samples.js`); each run says so in its warnings |
| The PDF report | A "generating" pause, then the premade report the real server made for that sample (`data/report-<sample>.pdf.b64`) |
| The admin role and the admin portal draft | Removed by the build: no role choice on sign-in, no admin menu item, no /admin page, nothing about admin in the app guide |
| File uploads | Kept in the browser as text (txt, md, csv); .0 reads them with the same keyword search shape as the server |
| A manager's approval, inviting the team | Acted out on the real screens by a labelled cursor, from the prototype guide |
| Dictation, Idea Scout, image generation, card photos, restoring backups | Not in the prototype; each says so |

The sample requests (all invented, in `scenarios.js`), each with the client's
files, validation evidence and a manager's approval:

- **Telecom towers**: repeat site visits for tower faults. Also the finished
  sample project the prototype starts with.
- **Insurance**: small-business claims intake.
- **Life sciences**: clinical trial site enrolment.

In the demo a cursor named You types a rough first draft of the sample
(`draft` in `scenarios.js`, the same facts), selects Improve with .0 and
applies .0's draft, then selects Let .0 do it for me. The improved wording is
the local model's own answer to that draft, recorded in `data/recording.json`;
both wordings count as the sample.

The model's own score for each is over 75; the evidence, once checked, takes it
to 85–99.

## Build

```
node --use-system-ca prototype/pointzero/build.mjs
```

Writes `prototype/pointzero/PointZero prototype.html` from the current app code
and the data in `data/`.

## Record new data

1. Run a recorder in front of Ollama that appends each model request and
   answer to a JSONL file, and lets the page call it.
2. Build a recording page, whose model calls go to the recorder:
   `PZ_RECORD_TO=<recorder url> PZ_RECORD_OUT=<page.html> node --use-system-ca prototype/pointzero/build.mjs`.
   Serve it on localhost and run each sample in it with Let .0 do it for me,
   approving every step. Use invented requests only.
3. Save the page's data (localStorage `pointzero.prototype.db`) to a file, then
   `node prototype/pointzero/capture.mjs <recording.jsonl> <saved.json> <seed project id>`
   writes `data/recording.json` and `data/seed.json`.
4. For each sample, import its project into a sandbox server on empty data
   (`POST /api/sprints/import`) and save `GET /api/sprints/<id>/export-pdf` as
   base64 in `data/report-<sample key>.pdf.b64`.
5. Build.
