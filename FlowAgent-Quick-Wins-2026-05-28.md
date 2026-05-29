# FlowAgent — Quick Wins

**Time horizon:** Each item below ships in under 4 hours. Most ship in 1–2.
**Constraint:** Existing repo, no new spend, no new vendors.

The first item is Desktop Commander — you said it hasn't fully worked, and the code shows why. The fix is concrete and small.

---

## 1. Fix Desktop Commander — the foundation quick win (~3h)

### Current state on `49bbc8b`

I traced the DC wiring across the repo:

- **Six workflows** declare `requiredIntegrations: ['desktop_commander']` (`daemon/src/workflows/systemWorkflows.ts:23-28`) — Repo Health Scan, Markdown Notes to Tasks, File Cleanup Assistant, CSV Analysis Runner, Project Status Report, Daemon Health Routine
- **All six are marked `isRunnable: false, isTemplate: true`** in `src/views/workflows/workflowData.js:405,435,463,492,522`
- **DC tool lookup works correctly** — `src/diagnostics/errorFixer.js:183-220` has a robust three-tier fingerprint (unique tool `give_feedback_to_desktop_commander` → read_file+edit_block pair → legacy ID match)
- **Status mapping is wired** — `src/views/workflows/useWorkflowStatus.js:14` maps the integration ID

**So what's broken:** the plumbing exists, the tool lookup is robust, but the workflows themselves can never *execute* because `isRunnable: false`. The button is greyed out by design. Nothing wires those six workflows to their actual file/dir/system tool calls.

### The fix (3 hours, three commits)

**Commit 1 — Flip the runnability flag with a guarded check** (~30m)

In `src/views/workflows/workflowData.js`, change all six DC entries:

```diff
- isRunnable: false,
+ isRunnable: true,  // gated at run-time by integration check
```

In the workflow card render path, gate the *Run* button on an integration-connected check that uses the existing `findDesktopCommanderTool('read_file')` from `errorFixer.js`. If absent, the button shows "Connect Desktop Commander →" deep-link instead of "Run."

**Commit 2 — Wire one workflow end-to-end as the reference** (~90m)

Start with **Repo Health Scan** (lowest-risk, read-only). Add a `daemon/src/workflows/runners/repoHealthScan.ts`:

```ts
// Pseudo-shape; mirror your existing workflow runner pattern
export async function runRepoHealthScan(opts: { rootPath: string; userId: string }) {
  // 1. Use DC's dir.list to walk repos under rootPath (depth 2)
  // 2. For each .git folder found, read HEAD + last 10 commit messages via DC's file.read
  // 3. File-size check: flag any non-binary file > 5MB
  // 4. Secret scan: regex for AWS keys, GitHub tokens, .env strings
  // 5. Stale branch check: any branch with HEAD > 60 days old
  // 6. Generate markdown report, write to ~/FlowAgent/reports/repo-health-{date}.md
  // 7. Persist a workflow_run row with summary stats
}
```

The route handler emits progress events through the existing workflow run pipeline so the UI already knows how to render it.

**Commit 3 — Make the other five workflows clone the pattern** (~60m)

Once Repo Health Scan works, the other five are 90% boilerplate variations:

| Workflow | DC tools used | Output |
|---|---|---|
| Markdown Notes → Tasks | `file.read`, `dir.list` | Posts to `flowtask` table via daemon |
| File Cleanup Assistant | `dir.list`, `file.read`, `file.move` | Diff report + dry-run mode |
| CSV Analysis Runner | `file.read`, `system.exec` | Calls a local Python script; falls back to llama if Python unavailable |
| Project Status Report | `file.read`, `dir.list`, `file.write` | Markdown report, shared via existing asset path |
| Daemon Health Routine | `system.exec`, `file.read` | Pings daemon endpoints, writes status JSON |

**Why this is a quick win:** six workflows go from broken-by-design to working in three hours. Each one independently saves you time once shipped. This is probably the highest concrete-value-per-hour fix in the whole repo right now.

---

## 2. Other quick wins (each under 4h)

### Q2 · Universal "Save to Knowledge Base" Action (~1h)
**Outcome:** Right-click any chat message, asset, or web result → "Save to Knowledge Base." Today saving requires reopening files or pasting into Notion.

**How:** Add a `Save` button to the existing chat message component + asset card. POST to the daemon's existing knowledge endpoint. Pre-tags by source (chat / asset / web).

**Where:** `src/components/chat/MessageActions.jsx`, `src/components/cards/AssetCard.jsx`

---

### Q3 · One-Tap "Continue This in Telegram" (~1h)
**Outcome:** Every chat has a "→ Continue in Telegram" button. Tap, and the last 5 messages get piped to your Telegram bot so you can reply on your phone while away from the desk.

**How:** Add an endpoint `POST /chat/handoff/telegram`. Reuses your existing Telegram bot. The chat thread ID syncs both directions — replies on Telegram flow back to the web app.

**Time saved:** the "I'll continue this later" tax — today you screenshot or copy/paste. Now it's one tap.

---

### Q4 · Pin Important Chats to Sidebar (~1.5h)
**Outcome:** Star a chat thread. Pinned threads sit at the top of the sidebar with unread badges. Today every chat is equal — important conversations get buried.

**How:** Add `is_pinned BOOLEAN` to chats table. Star icon on chat header. Sort sidebar by `is_pinned DESC, last_message_at DESC`.

---

### Q5 · Voice Quick-Capture (~3h)
**Outcome:** Cmd+Shift+V from anywhere → records your voice → llama transcribes → routes to the right place automatically (Flow Task if it sounds like a todo, Knowledge Base if it sounds like a fact, Venture Flow if it sounds like an idea).

**How:** Web Speech API in a tiny floating widget. Llama classifier on the transcript (3-line prompt). Existing daemon endpoints for each destination.

**Why unique:** every voice-to-text tool just transcribes. This *routes*. Closest comparison is Apple's Action Button on iPhones, but agent-aware.

**Time saved:** ~10 minutes/day of "let me open the right tab to capture this."

---

### Q6 · Telegram Daily Digest at 8 AM (~1.5h)
**Outcome:** Every morning at 8 AM ET, your Telegram bot DMs you a 200-word digest: overnight Flow Trade signals, GitHub PRs awaiting review, scheduled Flow Tasks for today, top Venture Flow card, any Sayvings alerts. One scrollable message.

**How:** A new scheduled workflow + the digest template. Uses every system you already have. Sends via your existing Telegram bot.

**Why unique:** replaces 6 separate notification streams with one curated morning brief.

---

### Q7 · The "Yesterday" Button (~2h)
**Outcome:** A persistent "← Yesterday" button at the top of the app. Tap it: see everything you did yesterday in one timeline — commits, chats, tasks completed, drafts written, signals acted on, money saved/spent.

**How:** Single aggregating query across daemon tables filtered by `created_at` between yesterday's 00:00 and 23:59 local time. Render as a vertical timeline.

**Time saved:** turns "what was I doing yesterday?" from a 5-minute archaeology session into a 5-second glance.

---

### Q8 · Smart Paste (~2h)
**Outcome:** Paste anything anywhere in FlowAgent. Llama looks at what you pasted (URL, image, code, address, phone, calendar event) and offers contextual actions in a popover:
- URL → "Add to Knowledge Base / Summarize / Open in Venture Flow"
- Code → "Explain / Find bugs / Add to repo X"
- Address → "Save to contact / Get directions"
- Ticker symbol → "Add to Flow Trade watchlist"

**How:** Global paste listener → llama classifier → action-set lookup table → popover render.

**Why unique:** Notion has slash commands; nobody has "smart paste." Captures intent at the moment of paste.

---

### Q9 · The "Why" Button on Every Suggestion (~1h)
**Outcome:** Every time the agent recommends something (a Flow Trade signal, a draft, a Venture Flow validation score), there's a small "why?" button that expands to show the actual reasoning + data sources.

**How:** When llama generates a recommendation, also persist a `reasoning` field with the 2-sentence justification. Display behind the button.

**Why unique:** builds the trust that wins users over from generic "AI assistant" tools. Every output is auditable.

---

### Q10 · Pin Workflows to Telegram Bot Menu (~1.5h)
**Outcome:** Your 5 most-used workflows show as quick buttons in your Telegram bot. Tap "Run Repo Health" — works from anywhere.

**How:** Telegram has inline keyboard buttons (free). Persist pinned workflows in user prefs. Render on `/start` or `/menu`.

**Time saved:** the workflows you fire 5x/week become one tap instead of opening the desktop.

---

### Q11 · Diff View for AI-Generated Content (~2h)
**Outcome:** When you ask the agent to revise a draft, you see a git-style diff (red removed / green added) instead of the full new text. You scan the diff in 5 seconds vs. re-reading 200 words.

**How:** Use the `diff-match-patch` library (free, MIT-licensed, ~30KB). Wrap revisions in a `<DraftDiff>` component.

**Time saved:** ~3 minutes per revision cycle. Across all your content drafts, hours per week.

---

### Q12 · "Forget This" Memory Cleanup (~1h)
**Outcome:** Right-click any chat message or stored memory → "Forget this." Removes it from context. Today the memory grows monotonically — you can't prune.

**How:** Soft-delete flag on memory rows. Excluded from agent context but kept for audit.

**Why unique:** users actually trust agents with memory more when they can curate it. Privacy + accuracy in one feature.

---

## What I'd ship this weekend

If I had a weekend (~10 hours), I'd ship in this order:

| Order | Item | Hours | Cumulative | Daily value once shipped |
|---|---|---|---|---|
| 1 | **Q1 Desktop Commander fix** | 3 | 3 | Unlocks 6 workflows that have been dead — biggest single concrete unlock |
| 2 | **Q7 Yesterday button** | 2 | 5 | ~5 minutes/day on context reload, every day |
| 3 | **Q8 Smart Paste** | 2 | 7 | ~5 minutes/day, feels magical the first time |
| 4 | **Q6 Telegram daily digest** | 1.5 | 8.5 | Replaces 6 notification streams with one |
| 5 | **Q9 "Why" button** | 1 | 9.5 | Builds trust in every output across the app |

**One weekend = 5 features that compound on each other. Desktop Commander alone justifies the trip.**

---

## Open questions

1. **For Desktop Commander — is the issue that the workflows are flagged `isRunnable: false`, or is the MCP connection itself failing on your machine?** If the latter, walk me through the symptom (e.g. "tool list is empty" vs. "tool calls timeout") and I'll spec the MCP debug path.
2. **Voice Quick-Capture (Q5) — bind to Cmd+Shift+V or something else?** Mac vs. Windows hotkey differs.
3. **Telegram digest (Q6) timing — 8 AM ET fixed, or read your timezone from Sayvings?**
4. **Diff view (Q11) — show by default, or behind a toggle?** Some users prefer the full text.

Pick the top 1–3 and I'll write the file-by-file diff next, same depth as this morning's Claude handoff doc.
