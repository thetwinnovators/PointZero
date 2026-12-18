# PointZero single-file prototype

`PointZero prototype.html` is the real PointZero app (`src/pointzero`) packed
into one HTML file that opens by double-click, with no server and no model.
Projects are kept in the browser's storage for that file.

## What is real and what is simulated

| Part | In the prototype |
| --- | --- |
| Every screen, the questions, scoring, verdicts, review, exports in the browser | The real app code |
| The server (`/api`) | Answered inside the page by `fakeServer.js`, in the real server's shapes |
| The model (.0, the analysis) | Played back by `playback.js`: answers recorded from a real run of PointZero on the local model (qwen2.5:7b), for two sample requests. A question typed to .0 that was not recorded gets a note saying so |
| Project creation | Real (the app's own flow), with the recorded model answers |
| Web research | Sample results on reserved `.example` addresses (`samples.js`); each run says so in its warnings |
| The PDF report | A "generating" pause, then a premade report made by the real server for the sample project (or the bike-shop sample, for a project about bikes) |
| The admin role and the admin portal draft | Removed by the build: no role choice on sign-in, no admin menu item, no /admin page, nothing about admin in the app guide |
| Dictation, file uploads, Idea Scout, image generation, card photos, restoring backups | Not in the prototype; each says so |

The sample requests (both invented):

- **Clinic no-shows**, the finished sample project the prototype starts with.
- **Bike shop bookings**, for creating a project: the prototype's note fills it in on Home.

## Build

```
node --use-system-ca prototype/pointzero/build.mjs
```

Writes `prototype/pointzero/PointZero prototype.html` from the current app code
and the data in `data/`.

## Record new data

1. Run a recorder between a PointZero server and Ollama that appends each
   model request and answer to a JSONL file, and start a sandbox server on empty
   data with `OLLAMA_BASE_URL` pointing at the recorder (web research off).
2. In that server, run the sample requests through the app (Do it for me, the
   analysis, the PDF, the suggested .0 questions). Use invented requests only.
3. `node prototype/pointzero/capture.mjs <recording.jsonl> <server url> <seed project id>`
   writes `data/recording.json` and `data/seed.json`.
4. Save each report from `GET /api/sprints/<id>/export-pdf` as base64 in
   `data/report-clinic.pdf.b64` and `data/report-bike.pdf.b64`.
5. Build.
