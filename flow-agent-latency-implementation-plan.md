# Flow Agent Latency Improvement Plan for Claude Code

## Goal

Improve Flow Agent responsiveness across navigation, page loading, large datasets, transcription, and voice response. The system is local and daemon-backed, using a Vite + React frontend with a local Fastify daemon, SQLite persistence, SSE support, and local model services such as Whisper and Ollama.[cite:2096][cite:2097]

This plan is for Claude Code to implement proven performance methodologies in a phased way, with measurable targets and minimal architectural regression.[cite:2044][cite:2075]

## Core Diagnosis

The current latency problem is likely a combination of four issues:

1. Pages load too much data at once.
2. The frontend renders too many items at once.
3. Navigation waits for non-critical data before becoming interactive.
4. Voice interaction behaves like a blocking batch pipeline instead of a fast staged pipeline.[web:2110][web:2113][web:2106]

The solution is not a single optimization. It is a coordinated latency program across frontend rendering, API design, SQLite query shape, and voice interaction design.[web:2110][cite:2049]

## Performance Targets

Claude should implement toward these targets:

| Surface | Target |
|---|---|
| Route navigation to interactive | Under 500 ms for common pages |
| First list render | Under 1 second for first 20 to 30 rows |
| Additional page fetch | Under 300 ms locally |
| Transcript visible after speech end | Under 1 second |
| Text response start | Under 1.5 to 2 seconds for simple prompts |
| TTS playback start after text is ready | Under 1 second |

These targets should be instrumented in code so improvements can be verified instead of judged by feel alone.[cite:2044][web:2106]

## Phase 1: Stop Overloading Pages

### 1. Add paginated daemon endpoints

Do not return full datasets for logs, tasks, runs, workflows, alerts, messages, transcripts, or histories.[cite:1923][cite:2075]

Claude should replace broad list endpoints with paginated endpoints such as:

- `GET /api/tasks?limit=25&cursor=...`
- `GET /api/workflows?limit=25&cursor=...`
- `GET /api/runs?limit=25&cursor=...`
- `GET /api/transcripts?limit=20&cursor=...`
- `GET /api/messages?conversationId=...&limit=30&cursor=...`

Recommended API rules:

- Use cursor-based pagination where possible instead of offset pagination.
- Support `limit`, `cursor`, `sort`, and common filters.
- Return list summaries only, not full detail payloads.
- Return `nextCursor` and `hasMore`.
- Create separate detail routes for row expansion or drill-in views.[web:2102][web:2108][cite:2075]

### 2. Split list and detail payloads

Every list page should have two response tiers:

- lightweight list response for visible rows
- detail response for the selected item

Example:

- `GET /api/runs?limit=25`
- `GET /api/runs/:id`
- `GET /api/runs/:id/logs?limit=100`

Do not embed logs, raw tool results, or full structured metadata inside list rows.[cite:1923][cite:2075]

### 3. Add load-more or next-page patterns

For operator-style workflow screens, prefer explicit **Load more** or page controls over endless loading of the full dataset.[web:2101][web:2108] This is usually better for review, triage, and audit-oriented surfaces where users want location awareness and control.[web:2102]

Claude should implement:

- first batch of 20 to 30 records
- visible total count if cheap to compute
- `Load more` button or cursor pagination controls
- empty state and end-of-list state

## Phase 2: Fix Frontend Rendering Cost

### 4. Virtualize long lists and tables

For any page that may show dozens or hundreds of rows, use virtualization so React only renders the visible rows plus a small buffer.[web:2113][web:2107]

Candidate surfaces:

- task inbox
n- workflow runs
- alerts history
- transcript history
- conversation messages
- logs and audit tables

Recommended libraries and patterns:

- `@tanstack/react-virtual` or similar
- fixed row height where possible
- fallback to measured dynamic height only when necessary
- avoid nested virtualization unless necessary

### 5. Reduce unnecessary rerenders

Claude should audit and refactor these patterns:

- row components rerendering when unrelated page state changes
- expensive `.filter()`, `.map()`, `.sort()` work inside render
- global stores causing whole-page rerenders
- hidden panels rendering full content before being opened

Implementation guidance:

- use `React.memo` for row and card components
- use `useMemo` for derived collections
- stabilize callback props with `useCallback` only where it prevents real rerenders
- move expensive transforms to selectors or daemon responses where practical
- mount tab panels lazily instead of rendering all tabs at once[web:2110][web:2113]

### 6. Route-level code splitting

Heavy views should be lazy-loaded so the app does not block route transitions on code the user may not visit immediately.[web:2110]

Claude should:

- use route-level lazy loading for dashboard subpages and heavy operator pages
- split transcript, charts, logs, and settings-heavy modules
- preload likely next routes only when beneficial

## Phase 3: Make Navigation Feel Fast

### 7. Load critical data first

Pages should become interactive before every secondary metric is ready.[web:2110]

Claude should structure every heavy page into:

- critical shell: header, tabs, filters, first visible rows
- secondary data: totals, charts, related panels, metadata summaries
- tertiary data: archived items, audit detail, long history expansions

This means:

- render the shell immediately
- fetch the first page first
- fetch secondary panels after interactive paint
- show skeletons only for areas that are actually pending

### 8. Use optimistic or retained navigation state

When moving between pages or returning to a previous page:

- preserve filters and cursor state in the URL
- reuse cached first-page data where valid
- do not blank the full screen before next content arrives

Claude should avoid hard resets that make the app feel heavier than it is.[cite:2046]

## Phase 4: Optimize Daemon and SQLite

### 9. Index common query paths

SQLite performance depends heavily on correct indexing for the actual list views being rendered.[cite:2050]

Claude should inspect daemon queries and add indexes for fields commonly used in:

- sort by `created_at`, `updated_at`
- filter by `status`, `type`, `user_id`, `workflow_id`, `run_id`, `conversation_id`
- lookup by `task_id`, `message_id`, `alert_id`

Typical examples:

```sql
CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_status_created_at ON tasks(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_runs_workflow_id_created_at ON workflow_runs(workflow_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_id_created_at ON messages(conversation_id, created_at DESC);
```

### 10. Precompute or cache cheap summaries

If the UI needs counts and badges for nav or dashboard summaries, do not force expensive recomputation on each route load.[cite:2049]

Claude should:

- cache summary counts for short intervals where acceptable
- maintain lightweight aggregate tables if needed
- compute detail only when the user opens the page

### 11. Stream long-running task updates instead of polling everything

The daemon already has SSE capability.[cite:2096] Claude should use SSE or targeted progress events for jobs like transcription, generation, indexing, and workflow execution instead of forcing the UI to refetch entire pages repeatedly.[cite:2096][cite:2074]

Pattern:

- create job
- return job id immediately
- stream status updates
- UI updates the relevant surface only

## Phase 5: Fix Voice Latency

### 12. Change from blocking batch voice to staged voice

Current slow voice likely behaves like:

1. record full audio
2. send full audio for transcription
3. wait for full transcript
4. send full prompt to model
5. wait for full answer
6. synthesize full voice
7. play response

This creates compounding latency and feels slow even when each step is acceptable.[web:2106][web:2109]

Claude should change voice UX to this:

1. user push-to-talk begins
2. stop speaking
3. transcript preview appears quickly
4. text response begins as soon as transcript stabilizes
5. TTS starts only after text is already visible

This improves perceived speed significantly even before model-level improvements.[web:2106]

### 13. Use smaller and faster STT for interactive mode

If Whisper is local, interactive mode should use the smallest model that still meets quality needs, while high-accuracy transcription can remain a slower background or offline path.[web:2112][web:2115]

Claude should implement two modes:

- interactive mode: fastest model or configuration
- high-accuracy mode: larger model for saved transcripts or post-call cleanup

### 14. Chunk or stream audio sooner

Do not wait unnecessarily for long complete recordings if earlier chunking or partial processing is possible.[web:2106][web:2109]

Claude should:

- keep push-to-talk utterances short
- segment audio quickly on release
- begin transcription immediately
- avoid long post-processing chains before showing text

### 15. Decouple text response from TTS

The text answer should never wait on speech synthesis. Text should appear first, then TTS should generate and play when ready.[cite:1923][web:2106]

This single change often makes voice interfaces feel dramatically faster.

## Phase 6: Add Profiling and Observability

### 16. Instrument the latency path

Claude should add measurement for:

- route enter timestamp
- first paint timestamp
- first data received timestamp
- first list rendered timestamp
- transcript request start and end
- LLM request start and first token time
- TTS request start and playback start

Store or log these measurements locally so regressions are visible over time.[cite:2044]

### 17. Profile before and after

Claude should use:

- React Profiler for rerender hotspots
- browser Performance panel for main-thread blocking
- daemon timing logs for slow endpoints
- SQLite query timing for heavy list routes

No performance work should rely only on intuition.[web:2110][cite:2044]

## Implementation Order

Claude should implement in this order for maximum impact:

1. Paginate daemon list endpoints.
2. Add load-more or cursor paging to heavy pages.
3. Split list payloads from detail payloads.
4. Add virtualization to long lists.
5. Lazy-load heavy routes and secondary panels.
6. Add SQLite indexes for visible list queries.
7. Switch long-running jobs to job-id plus SSE progress.
8. Change voice UX to transcript-first and text-first.
9. Tune Whisper mode for interactive latency.
10. Add profiling instrumentation and verify target metrics.[web:2113][cite:2096][web:2106]

## Anti-Patterns to Remove

Claude should explicitly avoid these patterns:

- loading all rows for a page before render
- rendering hidden tabs with full datasets
- bundling logs or detail metadata into list responses
- full-page spinners when only one panel is pending
- blocking text output until voice synthesis is complete
- forcing pagewide refetch after every small state change
- polling whole pages for job progress when SSE can update a single item[web:2110][cite:2074]

## Recommended Deliverables

Claude should produce the following implementation outputs:

1. Updated daemon route layer with paginated endpoints.
2. SQLite migration file for indexes.
3. Frontend list primitives supporting cursor pagination and load more.
4. Virtualized table or list component.
5. Route-level lazy loading updates.
6. Voice interaction refactor for transcript-first and text-first behavior.
7. Lightweight telemetry module for latency measurement.
8. A short benchmark report before and after optimization.

## Approval Standard

The work should be considered successful only when:

- common pages feel immediate and stop freezing on large datasets
- list pages no longer fetch entire histories upfront
- voice interactions show text quickly rather than waiting on the full voice chain
- latency metrics are visible and improved against baseline targets
- the daemon-first architecture remains intact[ cite:2096][cite:2075]

## Notes for Claude Code

Keep the current architecture direction. Do not move core persistence or job state into the browser.[cite:2075][cite:2096] Use the daemon as the source of truth, the browser as a fast and selective client, and SSE for progress-rich experiences where appropriate.[cite:2074][cite:2096]

Prioritize user-perceived latency, not only raw execution time. A page that becomes interactive quickly and fills in secondary content afterward will feel much faster than a page that waits to be complete before showing anything.[web:2110][web:2106]
