# PointZero: application handoff

State as of 9 December 2026, branch `claude/pointzero-first-time-fixes`. This document is for the next developer or designer picking up PointZero. It covers what the product is, how to run it, how it is built, the rules it follows, and what is open.

Other handoff notes in this folder go deeper on single features: `new-project-start.md` (the one-start flow) and `project-stages.md` (the overview and stage rail).

## 1. What PointZero is

PointZero takes a problem from a first statement to a build decision and a hand-over pack. Its line is "Start from zero. Leave with a plan."

- **Who it is for:** consultants doing discovery for a client are the primary users. Founders testing their own idea use the same flow in "your idea" mode, where the proposal step is optional.
- **Where it runs:** on the user's own computer. A small local server holds the projects and serves the app; analysis runs on a local model through Ollama. Project text stays on the machine (see section 7).
- **The assistant** is called ".0" (hover name: Interactive Research Agent). It drafts, explains and runs tasks, but it never sets the score or the verdict, never deletes, and nothing it writes changes the project until the person applies it.
- **Origin:** PointZero was extracted from the FlowAgent repo's "Venture Flow" as a standalone, white-labelled app (phases 0 to 5, December 2026). It lives in `src/pointzero` and `daemon/src/pointzero` and shares no runtime code with FlowAgent.

## 2. Running it

| What | Command or place |
|---|---|
| Build the app | `npm run build:pointzero` (vite, `vite.pointzero.config.js`) |
| Server and app together, for development | `npm run dev:pointzero` |
| Built app with the server | `npm run pointzero` |
| Sandbox server with throwaway data | `node scripts/pointzero/sandbox.mjs` (`--empty` starts with no projects, `--keep` keeps them across restarts) |
| Every quality gate | `npm run ci:pointzero` (section 9) |
| Tests only | `npm run test:pointzero` |

Ports in use on the development machine:

- **5180:** the sandbox, serving this worktree's `dist-pointzero`. Launch entry "PointZero 5180 (first-time-fixes)".
- **5182:** the audit sandbox, also serving this worktree's `dist-pointzero`. A rebuild updates 5180 and 5182 together.
- **5190:** Tailscale access for the user's other devices, with its own data folder `~/.pointzero-tailnet` and a pairing code (section 7).

Restart 5180 or 5182 only with `--keep`, or the sandbox projects are wiped. Before trusting what a port shows, compare the served bundle name with `dist-pointzero/assets`; app restarts have brought back an old worktree's server before.

PDF export uses Playwright's headless Chromium. Processes started from the desktop app's Terminal panel cannot see `AppData\Local\ms-playwright`, so the browser was copied to `~/.cache/ms-playwright` and `PLAYWRIGHT_BROWSERS_PATH` points there.

## 3. Architecture

```
Browser (React, src/pointzero)  --/api + Bearer token-->  PointZero server (Fastify, daemon/src/pointzero)
                                                            |-- SQLite  <home>/pointzero.db
                                                            |-- files   <home>/attachments, media, backups
                                                            |-- Ollama  (local model, proxied at /api/ollama)
                                                            '-- SearXNG (user's own, web research, opt-in)
```

### Server (`daemon/src/pointzero/server.ts`)

Fastify, started by `npm run pointzero` in `daemon/` (`tsx src/pointzero/server.ts`). In development, `npm run dev:pointzero` runs Vite on 5181 and proxies `/api` to 5180.

Environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `POINTZERO_PORT` | 5180 | Server port |
| `POINTZERO_HOME` | `~/.pointzero` | Data folder |
| `POINTZERO_DB` | `<home>/pointzero.db` | Database file |
| `POINTZERO_LEGACY_DB` | `~/.flowagent/jobs.db` | One-time FlowAgent import; `none` skips it |
| `POINTZERO_DIST` | `dist-pointzero/` | Built app to serve |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Local model |
| `SEARXNG_URL` | `http://127.0.0.1:8888` | Web search |
| `POINTZERO_MODEL` | `qwen2.5:7b` | Server-side model calls |
| `IDEA_SCOUT`, `POINTZERO_BACKUP` | on | `off` stops the scheduled jobs |
| `POINTZERO_TAILNET_HOST` | unset | Turns on Tailscale access |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `COMFYUI_URL` | unset | Image generation providers |

API routes, all under `/api`. Every route needs the Bearer token except `health` and `info`.

- `GET /health`, `GET /info`: liveness, and the token, handed to loopback callers only.
- `/sprints` (list, get, PUT upsert, DELETE), `/sprints/import`, `/sprints/scout`, `/sprints/:id/export-pdf`, `/export/html-pdf`, `/export/slides-pdf` (`sprints/routes.ts`).
- `/sprints/:id/attachments/...`: upload with a permission ("read" or "stored only"), text, notes, passage retrieval for .0 (`attachments/store.ts`).
- `/research/...` and `/sprints/:id/research/...`: SearXNG runs (202 then poll), cancel, settings, health (`research/routes.ts`).
- `GET|PUT /model`: the saved model choice.
- `ALL /ollama/*`: streamed pass-through to Ollama, same-origin only, fixed target.
- `/covers/...` (Unsplash), `/images/...` (generation, quota, saved images), `/backups/...` (daily, 7 kept, check and restore).
- `/copilot/audit` (append-only log of .0 actions), `/preferences` (trust level), `/proposal/settings` (company and rates).
- `/models/onnx-community/whisper-base/...`: the dictation model, downloaded once and cached.
- `GET /outside`: every service that can send data off the computer, with its state.
- Static app from `dist-pointzero/pointzero.html` for the app routes; other paths 404.

On disk, under `<home>`:

- `pointzero.db`: SQLite (Node's built-in `node:sqlite` through `daemon/src/pointzero/sqlite.ts`, WAL; better-sqlite3 until 2026-12-17). The `sprints` table (columns in `sprints/fields.ts`, schema version 20), plus `pz_meta`, `pz_media`, `pz_image_usage` and the audit table. A project is a "sprint" in the code.
- `attachments/<sprintId>/<id>`, `media/images/`, `backups/<id>/`, `models/`.
- Settings files: `server.json` (token), `model.json`, `research.json`, `unsplash.json`, `images.json`, `proposal-settings.json`, preferences. Files holding secrets are locked to the current user (`config.ts`, `lockdown`).
- The browser keeps a localStorage fallback (`pz_sprints`, capped at 100) and queues failed saves (`core/storage.js`).

Security: one random 32-byte token compared in constant time; a DNS-rebinding guard (wrong Host gets 421); the Ollama proxy refuses other origins and cross-host paths; 50 MB body limit; image generation limited to 6 a minute, one at a time, with a daily cap; research has a 10 s timeout and 2 at once. There is no general rate limiter.

Tailscale (`tailnet.ts`): off unless `POINTZERO_TAILNET_HOST` is set. Then the server listens on that address only, accepts 100.64.0.0/10 peers only, and pairs a device once through a `?pair=CODE` link (an HttpOnly `pz_device` cookie after that). Ten wrong codes lock pairing until restart.

### Model and analysis

- The browser calls the model through `/api/ollama` (`lib/llm/ollama.js`, `callModel.js`, at most 2 calls at once; chat streams, stage calls do not). The server has its own client for research, cover phrases and Idea Scout.
- Default model `qwen2.5:7b`. `lib/llm/modelSelector.js` picks the best installed model from a preferred list unless the person chose one. The context window is capped at 4096 tokens; "thinking" is off for qwen3 and deepseek-r1. A separate model reads screenshots.
- `core/runner.js` runs six stages in order, prompts in `core/prompts.js`, JSON schema plus one repair attempt in `core/stageCall.js`, parsers in `core/stages/`:
  1. Problem statement and framing (who has it, five whys, root cause).
  2. Pain point map with severity.
  3. Solution concepts.
  4. Feasibility matrix.
  5. Scorecard and verdict (composite computed in code, `shared.js`).
  6. Executive summary and report.
- Client projects run their own pipeline (`core/clientRun.js`): business context, intents, personas, hypotheses, journeys, heuristic review, research questions.
- Web research (`research/runner.ts`) saves results as unconfirmed evidence drafts. It never touches the score or verdict.

### Frontend

- Entry `src/pointzero/main.jsx`, routes in `PointZeroApp.jsx` (lazy loaded): `/`, `/ideas`, `/sprints/:id` (with `?phase=` and `?part=`; no phase means the project overview), `/sprints/:id/print/...`, `/settings`, `/help`, `/review`, `/design-system`, and a not-found page. The sign-in page shows whenever there is no session.
- Views (`src/pointzero/views`): `auth`, `home` (the composer), `ideas` (project list, Scout suggestions), `project` (overview, stage rail), `sprint` (the workspace tabs, evidence, research, attachments), `client` (the client workspace: intents, empathy maps, hypotheses, conflicts), `components`, `path`, `proposal`, `review`, `settings`, `help`, `copilot` (the .0 panel, Do it for me, guide and control layers), `comments`, `team`, `design-system`.
- `core/` holds the logic without React: navigation, stages, scoring, provenance, hypotheses, questions, conflicts, reuse, exports. Most of it has unit tests.
- Manifest: `*.pz.json` files next to the views, merged by `manifest/manifest.js` and collected at build time. They drive .0, Help, tooltips and "Show me".

### Exports

- Server: PDF through Playwright, byte-stable (`report/htmlPdf.ts`); project report `sprintPdf.ts`, client report `clientPdf.ts`, Markdown versions, embedded fonts.
- Browser: PowerPoint (`core/exportPptx.js`), single outputs as Markdown, HTML or PDF (`core/artifactExport.js`), the proposal as 16:9 slides printed to PDF.
- There is no Word (DOCX) export; DOCX is an upload type only.

## 4. The project flow

A project opens on an **overview** of stage cards. Each stage holds tabs, and each tab holds sub-tabs. Which tabs and sub-tabs a project shows depends on its type (client discovery or your own idea) and on the outputs its path uses. The path is chosen at the start ("Recommend for me" is pre-selected) and can be changed.

| Stage | Question | Tabs |
|---|---|---|
| Brief & files | What do you already know? | Define, Business context |
| Discovery | Who has the problem, and what happens to them? | Problem definition, CX research |
| Ideation | What could solve it, and why would they want it? | Ideate |
| Validation | What has to be true, and how will you check it? | Hypotheses & validation plan |
| Decision | Is it worth doing? | Decide |
| Build & hand over | What do you hand over? | Build |

Sub-tabs (from `core/navigation.js`, `PARTS`):

- **CX research:** User interview, Personas & empathy maps, Intent map, Screen inventory (client), Experience review (client), Competitors & market.
- **Problem definition:** Problem framing, Journey maps (client), Pain points, Intent discovery (idea).
- **Ideate:** Solution concepts, Value proposition (client).
- **Hypotheses & validation plan:** Hypotheses, Questions to ask, Research plan (client), Research sources.
- **Decide:** Pillars and evidence, Priority matrix, Assumptions, Leadership decision.
- **Build:** Launch readiness tasks, Complete PRD, Report, Export.

Scoring: five pillars (Desirability 25, Feasibility 25, Viability 20, Defensibility 15, Responsibility 15), each scored 1 to 10 with three sub-factors. The composite score and the verdict are computed by PointZero's code from the pillar scores and the evidence; the model's own composite and weights are ignored. The "Build line" is 7 on every pillar, a score of 70. Only evidence that is not the model's own counts toward backing a pillar.

## 5. Concepts that run through the app

- **Provenance.** Every generated field records who wrote it: the AI (with the model name), the person, or the AI edited by the person. AI content shows an "AI" chip; the same labels go into exports.
- **Never overwrite people.** Validated, client-reported, human-entered or sourced information is never overwritten, deleted or edited when the system redrafts or regenerates. This is a standing user rule; treat any change that could break it as a bug.
- **Hypotheses** carry stable labels (H-01, H-02 …). A client answer that confirms one makes it "Client reported"; only the person marks it Validated.
- **Questions to ask:** at most 5 per audience and 24 in all on the first run; 3 or more dependents lift a question's priority; only High priority open questions go into the proposal.
- **Conflicts.** Facts from client documents that disagree with each other, or with validated facts, are flagged and stay flagged until resolved.
- **Reuse.** Sources and hypotheses from the user's other projects are offered (matched by keywords and tags in code, no model). They count for nothing until accepted; accepting copies them, and the copy never updates. Client work shows a "check your engagement terms" reminder.
- **Assumptions and the review queue.** What .0 drafts for you is an assumption until you review it; until then the verdict shows as Provisional. Unattended runs put their output in a review queue.
- **What you know.** The Define tracker shows the intake facts as a 12-square unit chart: from client (solid teal), public source (magenta), assumed (light teal, dashed), unknown, and can't find out.
- **Anonymize.** Names, emails, phones, addresses, company names (separate switch) and ID numbers are replaced with consistent placeholders, with a preview and per-item undo, before any AI step, report or proposal. Labelled "Review before sharing", never "Safe".
- **No dead ends.** Every empty state offers the action that resolves it.

### The .0 agent on a page

- Each page has one .0 button, at the far right of the title row. If the page has one action, the button is that action. If it has several, the button opens "What should .0 do?" with the choices side by side.
- Agent buttons inside a page register with the page store (`design/components/pageAgent.js`, `views/sprint/PageAgent.jsx`) instead of drawing themselves. Dialogs keep their own buttons; `agentInline` opts a button out.
- The side panel (Ctrl/Cmd+K) has the tabs Ask .0, Help, Audit and Comments. Ask .0 drafts text for review, explains scores and verdicts, and runs "Do it for me" tasks with a plan, gates and a visible cursor.

## 6. Design system

- **Tokens** live in `src/pointzero/design/tokens.css`, the only file allowed literal colour values. Components are in `src/pointzero/design/components`. The library page is at `/design-system`, reached from Help.
- **Type:** Public Sans for headings, Hanken Grotesk for everything else. 14 px is the floor (named exceptions: 13 px chips, 12 px card labels); 18 px lead text; body ink #333E48, headings #231F20; weights 300 to 700; buttons semibold; page titles 32 px.
- **Colour:** neutral chrome with one sparing accent. Primary teal #006E74; filled buttons #008AAF (a recorded user exception at 4.0:1); .0 and AI content in magenta (`--color-copilot`, aliased as `--color-agent`). No Tailwind default palette classes, no literal hex in views.
- **Shape:** project containers 10 px corners, cards 8 px, square 0 px buttons, 20 px pills, light field edges. Calls to action are 48, 40 or 32 px tall.
- **Layout:** left rail, canvas, .0 panel. Roomy and scannable: summaries above wide content, not beside it. One title per page. No coloured or thick left borders, no coloured top borders.
- **Writing:** sentence case, plain words, no em dashes, no emojis. The agent is ".0", never "Copilot" or "Agent .0". Use "Stage", not "Sprint". Wording pairs: Delete, Reject, Discard, Dismiss; Try again for a failure, Regenerate for a redo; Cancel, Close, Done; "Go to <place>".
- **Anchors:** every interactive element has a `data-pz-id` with an entry in a `*.pz.json` manifest next to its view. .0 and Help read the manifest; a gate checks it.

## 7. Privacy, data and access rules

- Project text never leaves the machine. Approved exception: Unsplash card-photo search (a 2 to 4 word topic query, client names refused), only once an access key is saved. Pixabay sound effects are also approved; the code makes no Pixabay calls today. Any other outbound call that carries project text needs the owner's OK first. The owner declined a cloud model option; analysis stays on local Ollama.
- Other outbound calls, each listed with its state at `/api/outside`: the dictation model download from huggingface.co (first use), page-date fetches of research results (during a research run only), remote image providers (Cloudflare Workers AI, Pollinations; nothing runs until one is configured), and Ollama itself if `OLLAMA_BASE_URL` points at another machine.
- Web research goes through the user's own SearXNG and runs only after the person approves it at the research gate.
- The server hands its token only to the local machine. Tailscale access listens on the tailnet address only, accepts only 100.64.0.0/10 peers and needs a pairing code. Never bind to 0.0.0.0 or the Wi-Fi address.
- Tests use fake data only. Fake keys in tests are split strings (`'sk_' + 'live_…'`), because GitHub push protection blocks real-looking secrets.
- The local data includes a real client project (`vf_mxdo0vvl_s0q1`). Never open or modify it. The demo project `vf_mxg5djzk_kjhs` has fake data and may be changed, not deleted.

## 8. Repository and branches

- **Remote:** `pointzero` = `https://thetwinnovators@github.com/thetwinnovators/PointZero.git`. Keep `thetwinnovators@` in the URL, or Git signs in as another account and gets a 403. Never push to, delete on or rewrite `origin` (FM-AI).
- **Branches:** `pointzero-main` (tracks `pointzero/main`) has a cleaned history. Never merge the older branches (the extraction branch, image generation) into it; cherry-pick instead. Current feature work is on `claude/pointzero-first-time-fixes`, open as PR thetwinnovators/PointZero#1.
- **Never commit:** `.claude/launch.json`, `memory-index.json`, `memory-index.md`, `docs/pointzero/pitch/`, `docs/pointzero/usability/ia-audit/`, `design-pass/before/`, `explainer/`, `docs/pointzero/screens/`, `docs/pointzero/screenshots/`, `docs/pointzero/design-system/figjam/` and its screenshots.
- Commit and push only when the owner asks.

## 9. Quality gates

`npm run ci:pointzero` builds, then runs (scripts in `scripts/pointzero/`):

| Gate | What it checks |
|---|---|
| `check-bundle` | Every module in the bundle comes from `src/pointzero` |
| `check-names` | No retired product names in source, bundle or real PDF/PPTX exports |
| `check-design` | No literal colours outside tokens, radius 0 to 24 px, weights 300 to 700, text at least 14 px (named exceptions), no thick or coloured left borders, no dark mode |
| `check-reuse` | One-off controls that should use the library, against an allow list that can only shrink |
| `check-terms` | One name per concept, from `manifest/terminology.json` |
| `check-words` | A word budget and repeated sentences, against `docs/pointzero/usability/word-budget-baseline.json` |
| `check-manifest` | Every anchor has an entry with help text, no orphans |
| Lint | `eslint.pointzero.config.js`, including the anchor rule |
| Tests | Vitest: about 170 app test files, 35 server test files (about 1,700 app tests) |

`audit-show-me.mjs` is a separate audit against a running app, not part of CI. Re-take the manifest snapshot (`manifest-diff.mjs`, `docs/pointzero/manifest-snapshot.json`) each release; it also feeds What's new.

## 10. Current state and open work

### Branch state

`claude/pointzero-first-time-fixes` is 3 commits ahead of its remote (`704cf68f`, `a3f3e411`, `b20f4908`, not pushed), with a large set of uncommitted changes from 9 December. All gates pass on the uncommitted state. The uncommitted work:

- One .0 button per page with a chooser dialog; one title per page, 32 px; the open sub-tab names the page.
- The rename from "Agent .0" to ".0" everywhere, the "Interactive Research Agent" tooltip and the "Ask .0" panel tab.
- "CX research" for the research tab; per-answer Edit on answer cards; AI chips beside each question and answer; "Regenerate questions".
- Larger panel headers with icons; Competitive research's header merged into the page title; "From your other projects" collapsed.
- Empathy map in one grid at 14 px; three-column personas; journey map toolbar above the map.
- Project overview: stage card footer, 28 px solid avatars, file count on Brief & files; projects list toolbar on one row.
- What you know colours (public source magenta, assumed light teal); labelled file icons (DOC, PDF, XLS, PPT).

### Waiting on the owner

- **Decision stage redesign.** Mockup `docs/pointzero/mockups/decide-leadership-summary.html` (a summary for leadership written by code, with the pillar chart moved to "Assumptions and evidence"). The owner's direction: the Decision page should be very simple, an executive verdict with a clear, honest account of what the project has compiled. Not built; needs an approved mockup.
- **Project kind** (client discovery or your idea) cannot be changed after the start. Needs a decision on whether it should be.
- **Reply formatting for .0** (branch `claude/pensive-aryabhata-33ca1a`): phases 4 and 5 done, uncommitted; open points listed in that work's notes.

### Deferred by decision

- Promote to library (reuse R6), user-defined presets, phone layouts (phone is read and approve only, later), OS notifications, runbooks.

### Known limitations

- Sign-in is a demo: the SSO buttons do no real check, and the session is a localStorage key (`core/session.js`).
- Team presence, the Claude MCP connector and Claude review are simulated (`core/team.js`, `claudeConnector.js`, `claudeReview.js`).
- Unattended runs need the window open and the computer awake.
- The context window is pinned at 4096 tokens; larger models are left out of the preferred list on purpose.
- Pollinations image generation is experimental. The image quota is per installation.
- `views/SprintPrint.jsx` is a stub that points at an old endpoint; the real PDF comes from `/export-pdf`.
- `lib/llm/ollamaConfig.js` still says to edit `vite.config.js` to change the Ollama target; the server now uses `OLLAMA_BASE_URL`.
- `src/pointzero/mechanism` is empty and may be a leftover.
- No DOCX export.

## 11. Working with the owner

- Work goes phase by phase with approval between phases; new screens need an approved mockup first.
- Home and sign-in are frozen, except the approved "How it runs" block.
- Every change to a screen is checked in the browser before it is reported, with a screenshot as proof.
- Ask before installing packages, and before any new outbound network call.
