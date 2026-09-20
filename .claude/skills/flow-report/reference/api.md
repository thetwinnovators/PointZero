# The Flow Reports API

Base URL `http://127.0.0.1:<port>`, where `port` and `token` come from
`~/.flowagent/daemon.json`. Every request carries `Authorization: Bearer <token>`.
There is no `/api` prefix — the paths below are complete.

Loopback only. Nothing in this flow sends the repository anywhere.

## 1. Resolve the project

A project is a named folder the daemon has been told about. Reuse one before
creating another — two projects on the same folder means two histories of the
same thing.

```
GET /flow-reports/projects
→ { "projects": [ { "id", "name", "repositoryDisplayName", "settings", … } ] }
```

The payload carries **no repository path**, deliberately. Match on
`repositoryDisplayName` (the folder's basename) and confirm with the person if
more than one could be the folder they meant.

If none matches:

```
POST /flow-reports/projects
{ "repositoryPath": "C:/absolute/path/to/repo", "name": "optional" }
→ 201 { "project": { "id", … } }
→ 400 { "error": "…" }   the folder is not readable, or is not a directory
```

The path is canonicalised and bounded server-side. `name` defaults to the
folder's basename.

## 2. Start a run

```
POST /flow-reports/projects/:id/runs
{ "settings": { … } }        optional; omit to use the project's own settings
→ 202 { "run": { "id", "status", … } }
→ 409 { "error": "A run is already in progress…", "runId": "…" }
```

On 409, follow the run it names rather than starting another. One run per
project at a time, because two would write over each other's artifacts.

Settings worth knowing (all optional, all default sensibly):

| Field | Effect |
|---|---|
| `depth` | How much is analysed. Deep is the default and the slow one. |
| `tailoredWriting` | Rewrites each finding in the product's own words using the local model. On by default. Off makes a run roughly ten times faster and reads like a catalogue. |
| `includeTests`, `includeDocs` | Whether those files are scanned at all. |
| `customIgnore` | Extra ignore patterns, gitignore syntax. |

## 3. Follow it

Poll:

```
GET /flow-reports/runs/:id
→ { "run": { "id", "status", "progress", "currentStage", "sections": […], … },
    "running": true|false }
```

`status` is one of `queued`, `scanning`, `analyzing`, `exporting`,
`completed`, `completed_with_warnings`, `failed`, `cancelled`. Treat the first
four as in-flight. Poll every 10–15 seconds; a deep run is 3–5 minutes and
faster polling buys nothing.

`currentStage` is written for a person to read — use it if you report progress.

There is also an SSE stream at `GET /flow-reports/runs/:id/events` if you would
rather not poll. It needs the same bearer token, so `EventSource` cannot be used
for it; a streaming `fetch` can.

To stop one: `POST /flow-reports/runs/:id/cancel`.

## 4. Read the result

The completed run carries `sections`, each with `category`, `status`, `score`
(number or **null**), `summary`, `findings[]` and `limitations[]`.

A finding carries `id`, `title`, `severity`, `confidence`, `summary`, `impact`,
`recommendation`, `rationale`, `evidence[]`, `claudeCodePrompts[]` and
`requiresManualValidation`. Where the model rewrote it for this product there is
also `tailored` — `{ title, whatItMeans, whyItMatters, whatToDo[] }` — and the
original measured wording stays in `title`.

Three more fields appear only on the API response and are not stored: `plain`
(the finding said without jargon), `genericReading` (true when the finding is a
general observation rather than something specific to this repository), and
`steps` (the recommendation broken into an ordered list). They are computed for
the UI. Prefer `tailored` and `claudeCodePrompts` over them when acting.

`claudeCodePrompts[]` is what phase 2 acts on: `{ title, prompt,
intendedOutcome, affectedPaths[] }`. A finding with an empty array is one the
analyser judged should not be answered with code — rotating a credential,
reading a policy, asking a lawyer. Do not write a prompt for it yourself.

Evidence paths are repository-relative, always. An absolute path anywhere in a
result is a bug worth reporting, not something to work around.

## 5. Download

```
GET /flow-reports/runs/:id/download/pdf
GET /flow-reports/runs/:id/download/markdown
→ the bytes, with an appropriate Content-Type
→ 404  this run produced no artifact in that format; the run's warnings say why
→ 410  it was recorded but is no longer on disk; re-run to produce it again
```

The files also sit on disk at
`~/.flowagent/flow-reports/<runId>/<name>-flowagent-report.{pdf,md}`, which is
usually the easier thing to hand to someone.

## Errors

`401` means the token is wrong or missing. `404` on a project or run means it
was deleted between calls. A `failed` run carries `errors[]` explaining which
section threw; the other sections still completed and are still worth reading —
a failed section is reported as failed rather than as a clean result.
