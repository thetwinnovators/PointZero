# FlowAgent — Workflow Outputs v2: Right Destination, Real Value

**Date:** 2026-05-27
**Repo:** github.com/thetwinnovators/FM-AI @ master (688fc85)
**Scope:** Replace generic "Local log" / "PDF for everything" with **destination-appropriate output per workflow**, plus a sharpened workflow catalog where every workflow has a clear "Why you need this" rationale and produces something the user can actually hold onto.

Supersedes v1 (FlowAgent-Workflow-Tangible-Output.md). Same architecture, smarter mapping, broader catalog.

---

## 1. Principles

1. **The destination matches the deliverable.** A LinkedIn post is not a PDF. A health scan is not a document. An idea brief belongs in Venture Flow, not Generated Docs.
2. **Every workflow has a "Why you need this".** Two sentences, user-facing, on the card and at the top of the drawer. If we can't articulate the value in two sentences, the workflow shouldn't ship.
3. **Every workflow produces something tangible.** The result lands somewhere the user can navigate to within one click and reuse — never "Local log."
4. **Workflows are routable, not just runnable.** Each workflow has an `output.kind` and an `output.deepLink` so the run modal can ship users straight to their result.
5. **No workflow ships without an "off switch."** Every scheduled workflow surfaces a toggle in Settings → Integrations → Workflows (carried over from the news digest fix).

---

## 2. The five destination patterns

These are the only output kinds. Anything not in this table doesn't get built.

| `output.kind` | Lives in | Use it for | Example workflow |
|---|---|---|---|
| `health_panel` | Site Map → new health tabs (Avast-style dashboard) | Periodic checks of a system the user owns | Repo Health Scan, Daemon Health Routine, Self-Debug Analyzer |
| `content_draft` | New **Content Drafts** view at `/content-drafts` | Short-form social copy the user will copy/paste | LinkedIn / Instagram posts, weekly brand engine, content queue |
| `venture_idea` | Venture Flow idea list (existing) | Opportunity-shaped output — something worth iterating on as a product idea | Research → Opportunity Brief |
| `generated_doc` | My Documents → Generated Docs folder, with downloadable PDF | A real document the user might share/print/store | Topic → Deck, Project Status Report, CSV Analysis Report |
| `notification` | In-app Alerts + optional Telegram | Action that already happened — user needs a receipt, not a file | File Cleanup Assistant, Notes → Tasks, DM Reply Assistant |

The drawer's destination label is derived from `output.kind`:

```js
function destinationLabel(workflow) {
  switch (workflow.output?.kind) {
    case 'health_panel':   return `Health: ${workflow.output.panelName}`
    case 'content_draft':  return 'Content Drafts'
    case 'venture_idea':   return 'Venture Flow'
    case 'generated_doc':  return 'Generated Docs (PDF + Markdown)'
    case 'notification':   return workflow.output.viaTelegram ? 'In-app + Telegram' : 'In-app notification'
    default:               return 'In-app notification'   // never 'Local log' again
  }
}
```

---

## 3. Per-workflow plan — your 5 reassignments

Confirming what you told me, with the Instagram DM flow detailed:

### 3.1 Repo Health Scan → Site Map "Repo Health" tab

**Why you need this:** Spot regressions, stale branches, big files, secret leaks, and broken builds in your repos before they bite you. One scan beats reading 200 commits manually.

- `output.kind`: `health_panel`
- `output.panelName`: "Repo Health"
- Site Map gets a new **Repo Health** tab. Layout:
  - **Hero card** — green ✓ "Healthy" / amber ⚠ "Issues detected" / red ✗ "Critical" — with last scan timestamp and a **Run Scan** button.
  - **Metric grid** (4 cards, Avast-style with mini sparkline showing last 6 scans):
    - Open critical issues
    - Stale branches (>30 days)
    - Files >1 MB
    - Last commit age (hours)
  - **Issue list** — table of findings with severity badge, file/branch link, "Fix" or "Dismiss" actions.
  - **Trend** — line chart of overall health score over last 30 scans (reuses existing `lightweight-charts`).
- Storage: `localStorage['flowagent.repoHealth.history']` — last 30 scans as `{ ts, score, findings[], metrics{} }`. Cap at 30 entries.
- Scan loop reuses existing `git.status` / `git.log` / `file.list` daemon tools — no new daemon work needed.

### 3.2 Instagram DM Reply Assistant → Telegram approval flow

**Why you need this:** Stop staring at a blank reply box. Get a draft response within seconds of receiving a DM, approve it from your phone, and have it sent — without ever opening Instagram.

- `output.kind`: `notification`
- `output.viaTelegram`: true
- **Trigger options** (user picks one at workflow setup):
  - **Manual paste** (default v1): User pastes the inbound DM text into the workflow run modal. Most reliable, no extra integration risk.
  - **Future: Telegram bridge** — User forwards screenshot of DM to FlowAgent's Telegram bot, OCR pulls text. Behind a feature flag, only build if v1 lands.
- **Flow:**
  1. User triggers workflow, pastes inbound DM (or selects from a saved DM list if a Telegram bridge exists)
  2. Ollama drafts 2 reply variants matched to message intent + your stored voice memory
  3. Telegram message sent to user: `[FlowAgent] New DM reply ready\n\n*Inbound:* "{their msg}"\n\n*Option A:* {reply 1}\n\n*Option B:* {reply 2}\n\n👇 Choose:`
  4. **Inline buttons** on the Telegram message: `[Send A] [Send B] [Edit] [Reject]`
  5. On Send: workflow sends approved text back via `telegram_send_message` to the configured chat (or, future: posts directly to Instagram via browser automation). Receipt notification in app: "✓ Replied to @username at 10:42 AM"
- **Why inline Telegram buttons:** This requires the Telegram bot to handle callback_query — verify with `grep -n "callback_query\|inline_keyboard" daemon/src/adapters/`. If not implemented yet, fall back to "reply with A/B/edit/reject as text" parsing, which is uglier but works with current bot.
- In-app: an Alerts entry is created on draft-ready and on send-confirmed. No PDF, no Generated Docs entry.

### 3.3 Research → Opportunity Brief → Venture Flow idea card

**Why you need this:** Turn a topic you've been following into a fully-scored product opportunity in 60 seconds — automatically dropped into Venture Flow alongside your other ideas so you can compare, pick, and pursue.

- `output.kind`: `venture_idea`
- `output.deepLink`: `/venture-flow/{ideaId}`
- Skip the entire "Generated Docs" flow. At workflow end, call existing `addVentureFlowItem()` (or directly write to `localStorage['fm_vf_items']` via the same pattern `directDocumentStorage.js` uses for documents).
- Run modal success state shows: **"View in Venture Flow"** button + a preview card with the title, score, and one-line summary.
- The Venture Flow detail page already handles markdown rendering (once the crash fix from `FlowAgent-VentureFlow-Crash-Fix.md` is applied).
- **Source attribution:** Save with `source: 'workflow:wf_research_to_opportunity_brief'` so users can filter "ideas from workflows" vs "ideas I wrote."

> **Verify before implementing:** find the helper that adds an idea — search `grep -rn "fm_vf_items\|setItem.*fm_vf\|saveItem" src/venture-flow/`. If it's all React-hook-based, write a `directVentureFlowStorage.js` mirroring `directDocumentStorage.js`.

### 3.4 Output Validator → REMOVE

Delete the entry from `workflowData.js`. Update `workflowSeed.js` so existing installs don't re-seed it. Add a migration in `workflowStorage.js` that prunes any saved `wf_output_validator` user instance.

### 3.5 File Cleanup Assistant → Local action + in-app/Telegram notification

**Why you need this:** Reclaim disk space and find what matters. The assistant scans your Downloads, Desktop, and other clutter zones, groups files by type/age/size, archives or deletes by your rules, and tells you exactly what changed — no risky one-shot deletes.

- `output.kind`: `notification`
- `output.viaTelegram`: optional (user toggle)
- **Flow:**
  1. Scans configured directories (default: `~/Downloads`)
  2. Categorizes: installers (>30 days), screenshots (>30 days), duplicates, large files (>100 MB) untouched for 90+ days
  3. Generates a **plan** — shows user every file with proposed action (move to `~/Downloads/_Archive/{category}`, or delete, or keep)
  4. **Requires approval** before any destructive action (uses existing `approval` step)
  5. After approval, executes via `file.delete` / `file.write` (move) daemon tools
  6. Posts an **Alerts entry**: `📁 Cleaned 47 files · 2.3 GB freed · Moved 31 · Deleted 16 · [View report]`
  7. **View report** opens an in-app summary modal (not a PDF) listing what was done, with an **Undo** button that's active for 24 h (rebuilds files from `_Archive`).
- Storage: `localStorage['flowagent.fileCleanup.history']` — last 10 cleanup operations with full file lists for the undo window.
- **Safety:** never delete anything outside the configured directories. Hard-coded allowlist of suffix-paths the workflow can touch. Verified by daemon-side `file.delete` accepting only paths within the user's configured cleanup roots.

---

## 4. Per-workflow plan — your other 11 workflows

Each gets the same treatment: **why**, **destination**, **flow shape**, **storage**.

### 4.1 LinkedIn Thought Leadership Writer

**Why you need this:** Build authority without staring at a blank page. Turn one research signal into a tight, first-person LinkedIn post in your voice — ready to copy, edit, and post in under 90 seconds.

- `output.kind`: `content_draft`
- `output.deepLink`: `/content-drafts/{draftId}`
- Saves to new **Content Drafts** view (see §5). Card shows: hook, body preview, CTA, character count, copy-to-clipboard.
- One draft per run. User can star/archive/delete from the Drafts view.

### 4.2 Instagram Post Builder

**Why you need this:** Generate 3 caption variants (different hooks, same core message) so you can A/B test what lands with your audience instead of guessing.

- `output.kind`: `content_draft`
- 3 variants per run, surfaced as 3 cards in the Drafts view grouped under one **run**.
- Slot for an Instagram-ratio image preview if the user later attaches one (future: hook into `media.generate_image` for cover art).

### 4.3 Weekly Brand Engine

**Why you need this:** Stop scrambling Monday morning. Every Sunday at 9am, FlowAgent reviews your week's research signals and drops a full content packet (LinkedIn + Instagram + X thread) into Content Drafts — ready to schedule.

- `output.kind`: `content_draft`
- Output is a **packet**: one parent run with 3 platform-specific drafts attached. Drafts view shows them grouped under "Weekly Brand · {date}."
- Scheduled (Sun 09:00). Honors the workflow off-switch from the news digest fix.

### 4.4 Outreach Reply Recommender

**Why you need this:** Inbound partnership / press / collab messages need fast, thoughtful replies — but a wrong tone can torch the opportunity. Get 2 response paths (warm-but-firm, exploratory) plus a recommended next step, in 15 seconds.

- `output.kind`: `content_draft`
- Sub-type: `reply` (the Drafts view shows the inbound text + draft replies side by side)
- v2: optional Gmail integration — if the inbound came in as an email, workflow accepts an email-id input and the approved reply uses `gmail.draft` to create a draft in Gmail.

### 4.5 Topic → Deck

**Why you need this:** Turn a topic you know cold into a sharable deck in under a minute. Eight slides: hook → context → insight 1-3 → why now → CTA → next steps. Ready to refine and present.

- `output.kind`: `generated_doc`
- `output.format`: `pdf` **and** `pptx` (uses both `document.create_pdf` and `document.create_pptx` — daemon already supports both)
- Saved to **Generated Docs → Decks** subfolder. Download buttons for both formats.
- Layout hint: `deck` — slide-style sections, larger headings, bullets only.

### 4.6 Notes → Content Queue

**Why you need this:** Stop losing ideas. FlowAgent reads your most recent notes, surfaces 5 ideas worth publishing, ranks them by recency + signal strength, and queues them in Content Drafts — pre-tagged for which platform fits each idea best.

- `output.kind`: `content_draft`
- One run can produce 5 drafts (one per idea). Each draft carries a `platformHint` field: `'linkedin'|'instagram'|'x'|'blog'`.

### 4.7 Self-Debug Analyzer → Site Map "Diagnostics" tab

**Why you need this:** When FlowAgent throws an error or behaves oddly, this scans your recent execution logs, console captures, and last 24 h of failed tool calls to surface the actual root cause — instead of you grepping random files.

- `output.kind`: `health_panel`
- `output.panelName`: "Diagnostics"
- Shares the **Diagnostics** tab with Daemon Health (§4.11). Avast-style layout: hero status, metric cards (errors last 24h, top failing tool, slowest tool), recent errors table with stack-trace preview.
- Storage: `localStorage['flowagent.diagnostics.history']`, last 50 runs.

### 4.8 Notes → Tasks → FlowTask integration

**Why you need this:** Capture is the easy part. The pain is turning rambling notes into clean, dated, owner-tagged tasks. FlowAgent reads your notes, extracts every commitment ("I need to…", "we should…", "remind me to…"), proposes due dates from context, and drops them into FlowTask — ready for review.

- `output.kind`: `notification`
- Side effect: writes tasks directly into FlowTask (existing app surface — `src/views/FlowTask.jsx`)
- Alerts entry: `📋 Extracted 7 tasks from notes · [Open in FlowTask]`
- Approval step shows the proposed tasks before they're written, so users can deselect false positives.

### 4.9 CSV Analysis Runner → In-app analysis view + optional PDF

**Why you need this:** Upload a CSV, get summary stats, distributions, outliers, and key correlations in seconds — no Excel, no Python, no pivot tables.

- `output.kind`: `generated_doc` (PDF + Markdown saved to Generated Docs → Analyses)
- **Plus** an in-app **CSV Analysis** view (`/csv-analysis/{runId}`) with interactive table + sparklines for each numeric column. Reuse `lightweight-charts` for the visualizations.
- Run modal success state surfaces both "View interactive analysis" and "Download PDF report" buttons.
- Storage of run metadata + summary in `localStorage['flowagent.csvAnalysis.history']`. The raw CSV stays on disk; we don't duplicate it.

### 4.10 Project Status Report → Generated Docs PDF

**Why you need this:** Weekly status reports that don't lie. Pulls from git commits, Notes, recent execution history, and your stated goals to produce a real "what shipped, what's stuck, what's risky, what I need" report — sharable as a PDF.

- `output.kind`: `generated_doc`
- `output.format`: `pdf`
- Layout: cover page → Done → In Progress → Risks → Asks → Metrics. Uses `document.create_pdf` with the brand colors set via cover image.
- Optional Gmail step at the end: "Email this to my team?" with the team distro pre-filled in `gmail.draft`.

### 4.11 Daemon Health Routine → Site Map "Diagnostics" tab

**Why you need this:** Don't find out the daemon is wedged when you try to run a workflow. Periodic checks (every 6 h or on-demand) verify Ollama is reachable, Telegram bot is alive, Google OAuth tokens are fresh, and disk space is sane.

- `output.kind`: `health_panel`
- `output.panelName`: "Diagnostics" (shared with Self-Debug Analyzer)
- Different section of the same tab — top half = system checks (this workflow), bottom half = error analysis (Self-Debug).
- Scheduled: every 6 hours. Honors off-switch.
- On red status: posts an Alerts entry. If user has Telegram + has opted in to "critical alerts", also sends Telegram.

---

## 5. New app surfaces required

### 5.1 Site Map — new tabs

Add two tabs to `src/views/Sitemap.jsx`:

- **Repo Health** (powered by `wf_repo_health_scan`)
- **Diagnostics** (powered by `wf_self_debug_analyzer` + `wf_daemon_health_routine` + future ones)

Each tab follows the Avast layout pattern:

```
┌────────────────────────────────────────────────┐
│  [Hero status card — ✓/⚠/✗ — "Last scan: 6m"  │
│   with [Run Scan] button]                      │
├────────────────────────────────────────────────┤
│  [Metric card] [Metric card] [Metric card] …  │
│   each with a 6-point sparkline                │
├────────────────────────────────────────────────┤
│  [Issue/finding table]                         │
│   severity · what · where · action             │
├────────────────────────────────────────────────┤
│  [Trend chart — overall score over time]       │
└────────────────────────────────────────────────┘
```

Brand-anchored: dark purple base, teal accents on healthy status, amber/red on issues. Reuse existing tokens (do not invent new ones — UX audit Phase 0 anchors).

### 5.2 New view — Content Drafts at `/content-drafts`

A dedicated, lightweight inbox for all generated short-form content:

- **List view** grouped by workflow run, sorted newest first
- Each draft card: platform badge (LinkedIn / Instagram / X / Blog) · hook · body preview (truncated 120 chars) · character count · [Copy] [Edit] [Archive] [Delete] actions
- **Filter chips:** All / LinkedIn / Instagram / X / Blog / Replies / Starred
- **Detail panel** on click: full text in monospace-friendly editable area, copy-to-clipboard with success toast, link back to source workflow run
- **Storage:** `localStorage['flowagent.contentDrafts']` — array of `{ id, workflowId, runId, platform, hook, body, cta, createdAt, status: 'draft|posted|archived', starred }`
- Hook into existing nav (left rail) under a new "Drafts" entry, or as a sub-tab of the existing FlowCreate view if that's a better fit

### 5.3 In-app Alerts already exist

`src/views/Alerts.jsx` is the Alerts page. Workflows that emit `notification`-kind output post to it via a new helper `addAlert({ icon, title, body, deepLink, timestamp, severity })` — reuse if it exists, otherwise create at `src/store/directAlertsStorage.js` following the same direct-storage pattern as documents.

---

## 6. Workflow definition schema additions

Extend each workflow in `workflowData.js`:

```js
{
  id: 'wf_linkedin_thought_leader',
  name: 'LinkedIn Thought Leadership Writer',

  // NEW: user-facing value prop, two sentences, shows on the card and top of drawer
  whyYouNeedThis: 'Build authority without staring at a blank page. Turn one research signal into a tight, first-person LinkedIn post in your voice — ready to copy, edit, and post in under 90 seconds.',

  // NEW: destination definition
  output: {
    kind: 'content_draft',            // health_panel | content_draft | venture_idea | generated_doc | notification
    deepLink: '/content-drafts',      // where the Run modal links to
    label: 'Content Drafts',          // human-friendly destination label (optional, derived if missing)
    // Kind-specific extras:
    format: undefined,                // 'pdf'|'pptx'|'docx' for generated_doc
    panelName: undefined,             // 'Repo Health'|'Diagnostics' for health_panel
    viaTelegram: undefined,           // bool for notification
  },

  // …existing fields
}
```

The `inferOutputDestination()` function becomes:

```js
function inferOutputDestination(workflow) {
  // Prefer explicit output.label, then derive from kind, then sensible fallback
  if (workflow.output?.label) return workflow.output.label
  switch (workflow.output?.kind) {
    case 'health_panel':  return `Health: ${workflow.output.panelName || 'Dashboard'}`
    case 'content_draft': return 'Content Drafts'
    case 'venture_idea':  return 'Venture Flow'
    case 'generated_doc': return 'Generated Docs (PDF + Markdown)'
    case 'notification':  return workflow.output.viaTelegram ? 'In-app + Telegram' : 'In-app notification'
    default:              return 'In-app notification'
  }
}
```

No code path returns "Local log" — ever.

---

## 7. New workflow ideas — using the full tool surface

The current 20 use ~30% of what the daemon exposes. Here are 8 more that exploit untapped capabilities. Each has a real value prop and a concrete destination.

### 7.1 wf_inbox_triage — Gmail Inbox Triage (NEW)

**Why you need this:** Your inbox isn't a to-do list. Each morning, FlowAgent reads your unread Gmail, categorizes every message (Action / FYI / Newsletter / Spam-ish), drafts a one-line reply for anything needing a response, and surfaces the top 5 things actually worth your attention.

- **Tools used:** `gmail.search`, `gmail.draft`, Ollama
- **Output:** `notification` — in-app Alerts entry with summary + deep link to a new `/inbox-triage/{runId}` panel showing categorized list and one-click "Approve draft" per item
- **Trigger:** Scheduled · Daily 07:30 (off-switch honored)
- **Category:** Messaging
- **Risk:** Medium (drafts only, never auto-sends)

### 7.2 wf_calendar_prep — Daily Calendar Prep (NEW)

**Why you need this:** Walk into every meeting prepared. Each morning, FlowAgent pulls your day's calendar, finds relevant docs/notes for each meeting, drafts talking points or questions to ask, and delivers a single brief — so you're never the person who forgot why this meeting exists.

- **Tools used:** Google Calendar via `gdrive` family (needs `gcal` adapter — flag as new-dep, or fall back to `gmail.search` for accepted invites)
- **Output:** `generated_doc` — daily PDF in Generated Docs → Daily Briefs
- **Trigger:** Scheduled · Daily 06:00
- **Category:** Intelligence
- **Note:** Requires a `gcal` adapter the daemon doesn't have today. **Flag as Phase 3** — build only after Phase 1 destinations land.

### 7.3 wf_competitor_watch — Competitor Site Watcher (NEW)

**Why you need this:** Find out the moment a competitor launches, repositions, or changes pricing — without manually checking 12 sites. FlowAgent diffs competitor pages weekly and only pings you when something material actually changed.

- **Tools used:** `browser.open`, `browser.navigate`, `browser.extract`, Ollama (diff summarization)
- **Output:** `notification` — Telegram + in-app Alerts on material changes, no notification on noise
- **Trigger:** Scheduled · Weekly Mon 08:00
- **Category:** Intelligence
- **Storage:** previous-snapshot hashes in `localStorage['flowagent.competitorWatch.snapshots']` so diff is meaningful

### 7.4 wf_voice_journal — Voice Journal → Insights (NEW)

**Why you need this:** Talk for 60 seconds, get back your week's themes, recurring blockers, and one concrete next-action recommendation. Voice in, insight out — no journaling discipline required.

- **Tools used:** existing voice transcription (FlowAgent already has it per `<user_background>`), Ollama
- **Output:** `generated_doc` — weekly recap PDF saved to Generated Docs → Journal
- **Trigger:** Manual after each journal entry, plus weekly summarization scheduled Sun 18:00
- **Category:** Personal Brand

### 7.5 wf_ticker_pulse — Watchlist Pulse (NEW)

**Why you need this:** Get a one-paragraph reality check on your watchlist tickers before you make a move — price action, news, and what changed since yesterday. Designed for FlowTrade users who already have a watchlist.

- **Tools used:** `http.get` (with custom credentials for a data API or the existing FlowTrade data source), Ollama, `lightweight-charts` for snapshots
- **Output:** `notification` — Alerts entry with deep link into FlowTrade for each flagged ticker; optional Telegram for big moves
- **Trigger:** Scheduled · Weekdays 08:00 (market-day aware)
- **Category:** Intelligence

### 7.6 wf_github_pr_recap — Weekly PR Recap (NEW)

**Why you need this:** Know what shipped, what stalled, and who blocked who, across all your repos — without reading 80 PR threads.

- **Tools used:** `git.log` + `http.get` to GitHub API (`api_credentials=["github"]`) + Ollama
- **Output:** `generated_doc` — PDF report saved to Generated Docs → Engineering
- **Trigger:** Scheduled · Friday 17:00
- **Category:** Work Automations

### 7.7 wf_doc_audit — Document Freshness Audit (NEW)

**Why you need this:** Find every doc that's gone stale — old README, ancient pricing page, untouched onboarding guide — so you fix what matters before a customer notices.

- **Tools used:** `file.list`, `file.read`, Ollama (relevance/staleness scoring), existing My Documents data
- **Output:** `health_panel` — adds a "Document Health" tab to Site Map. Hero: % docs fresh. Metrics: stale docs, missing summaries, duplicate titles. Issue list with "Open" / "Mark fresh" / "Archive."
- **Trigger:** Scheduled · Weekly Sun 12:00
- **Category:** Reliability

### 7.8 wf_visual_post_generator — Visual Post Generator (NEW)

**Why you need this:** Caption + matching cover image, generated together. Stop spending 20 minutes hunting for a stock photo that almost fits.

- **Tools used:** Ollama (caption + image prompt), `media.generate_image`, `media.generate_video` (optional for reels)
- **Output:** `content_draft` — draft card includes both the caption and the generated image preview
- **Trigger:** Manual
- **Category:** Personal Brand
- **Note:** Image generation is async (`jobId` flow per the daemon registry). Workflow polls until done before saving the draft.

---

## 8. Final workflow catalog (post-changes)

19 active workflows (Output Validator removed, 8 new added — so net 27). Grouped by category, each with its destination:

### Personal Brand (5)
| Workflow | Destination |
|---|---|
| LinkedIn Thought Leadership Writer | Content Drafts |
| Instagram Post Builder | Content Drafts |
| Weekly Brand Engine | Content Drafts |
| Voice Journal → Insights ★NEW | Generated Docs → Journal |
| Visual Post Generator ★NEW | Content Drafts (caption + image) |

### Messaging (3)
| Workflow | Destination |
|---|---|
| Instagram DM Reply Assistant | Telegram approval + In-app receipt |
| Outreach Reply Recommender | Content Drafts (with Gmail draft option) |
| Inbox Triage ★NEW | In-app + Gmail drafts |

### Intelligence (5)
| Workflow | Destination |
|---|---|
| Topic Opportunity Recommender | Telegram + In-app Alerts |
| Research → Opportunity Brief | Venture Flow idea card |
| Weekly Opportunity Radar | Telegram + In-app Alerts |
| Competitor Site Watcher ★NEW | In-app + Telegram on material change |
| Watchlist Pulse ★NEW | In-app Alerts + FlowTrade deep links |

### Work Automations (4)
| Workflow | Destination |
|---|---|
| Topic → Deck | Generated Docs → Decks (PDF + PPTX) |
| Notes → Content Queue | Content Drafts |
| Research Digest with Actions | Telegram + Generated Docs |
| GitHub PR Recap ★NEW | Generated Docs → Engineering |

### Reliability (4)
| Workflow | Destination |
|---|---|
| ~~Output Validator~~ | **REMOVED** |
| Self-Debug Analyzer | Site Map → Diagnostics |
| Integration Health Watcher | Telegram + In-app |
| Document Freshness Audit ★NEW | Site Map → Document Health |

### Local Execution (6)
| Workflow | Destination |
|---|---|
| Repo Health Scan | Site Map → Repo Health |
| Notes → Tasks | FlowTask + In-app receipt |
| File Cleanup Assistant | In-app + optional Telegram, with Undo |
| CSV Analysis Runner | In-app analysis view + PDF report |
| Project Status Report | Generated Docs + optional Gmail draft |
| Daemon Health Routine | Site Map → Diagnostics |

★ = new workflows added in this revision

---

## 9. Implementation order

Same architecture as v1, broader catalog. Ship in 5 phases:

**Phase 0 — Schema & label cleanup (1 hour)**
- Add `whyYouNeedThis` and `output` fields to every workflow definition
- Replace `inferOutputDestination` with the new kind-based version
- "Local log" string removed from the entire codebase
- Drawer renders `whyYouNeedThis` above the meta chips

**Phase 1 — Document-kind workflows (2 hours)**
- Implement `workflowArtifacts.js`, `generatedDocsFolder.js`, executor wiring from v1
- Add daemon `/documents/:fileId` route + Vite proxy
- Wire **Topic → Deck**, **Project Status Report**, **CSV Analysis Runner** (PDF half), **Research Digest** (PDF half)

**Phase 2 — Content Drafts surface (3 hours)**
- New view `/content-drafts` with list + detail + filters + copy actions
- New `directContentDraftsStorage.js` mirroring `directDocumentStorage.js`
- Wire **LinkedIn**, **Instagram Post Builder**, **Weekly Brand**, **Outreach Reply**, **Notes → Content Queue**
- Add to left rail

**Phase 3 — Venture Flow + Notification kinds (2 hours)**
- `directVentureFlowStorage.js` for `wf_research_to_opportunity_brief`
- Alerts wiring for **File Cleanup**, **Notes → Tasks**, **Instagram DM Reply**
- Wire the Telegram inline-button flow for DM Reply (verify callback_query support in bot first)

**Phase 4 — Health panels (4 hours)**
- New Site Map tabs **Repo Health** and **Diagnostics** with Avast-style layout
- Reusable `<HealthHero>`, `<MetricCard>`, `<IssueTable>`, `<TrendChart>` primitives
- Wire **Repo Health Scan**, **Self-Debug Analyzer**, **Daemon Health Routine**
- History persistence (last 30 scans per panel)

**Phase 5 — New workflows (8 hours, can be split)**
- Build the 8 new workflow definitions one by one, in priority order:
  1. **Inbox Triage** — Gmail is already integrated, high daily value
  2. **GitHub PR Recap** — github connector already available
  3. **Voice Journal** — voice tooling already exists per user background
  4. **Document Freshness Audit** — uses existing tools
  5. **Visual Post Generator** — exercises media.generate_image
  6. **Watchlist Pulse** — depends on FlowTrade data source
  7. **Competitor Site Watcher** — exercises browser automation
  8. **Daily Calendar Prep** — last, because it needs a new `gcal` adapter

---

## 10. Verification checklist

After all 5 phases:

- [ ] `grep -rn "Local log" src/` returns **zero** matches
- [ ] Every workflow card and drawer shows a "Why you need this" value prop
- [ ] Every workflow's drawer destination label points to a real, navigable surface
- [ ] Each `output.kind` has a working storage helper that mirrors `directDocumentStorage.js` pattern
- [ ] Each kind has a working run-modal success state ("View result" button)
- [ ] Site Map shows new **Repo Health** and **Diagnostics** tabs with Avast-style layout in brand colors
- [ ] `/content-drafts` exists, lists drafts, supports copy/edit/archive
- [ ] Running **Research → Opportunity Brief** drops a real idea into Venture Flow and the detail page renders (post crash fix)
- [ ] Running **File Cleanup Assistant** shows the proposed plan, requires approval, posts an Alerts receipt with Undo
- [ ] Running **Instagram DM Reply Assistant** sends a Telegram message with the draft and approval buttons
- [ ] No workflow ever runs and leaves the user without something to navigate to
- [ ] Every scheduled workflow has an off-switch in Settings (carried from news digest fix)

---

## 11. Anti-patterns this revision adds

- **#29 — Don't ship workflows without a value prop the user can read in 5 seconds.** "Why you need this" is not optional copy. If you can't write it, the workflow doesn't ship.
- **#30 — Don't force every workflow output into the same shape.** A LinkedIn post wants Content Drafts. A health scan wants a dashboard. A product idea wants Venture Flow. One-size-fits-all is a smell.
- **#31 — Don't build PDF-as-a-default.** PDFs are heavyweight. Only use them when the user will plausibly share, print, or archive the artifact. Otherwise put it in an in-app surface they can reach in one click.
- **#32 — Use the full tool surface.** If the daemon exposes Gmail, browser automation, image generation, and Git, the workflow catalog should *show that*. The 8 new workflows in §7 close that gap.
