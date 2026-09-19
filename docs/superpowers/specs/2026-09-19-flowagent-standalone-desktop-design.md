# FlowAgent as a standalone desktop application

**Date** 2026-09-19
**Status** Design, approved in outline; awaiting spec review
**Goal** Run FlowAgent without Claude Code, without a terminal, without losing any data.

---

## Why this is worth doing, and it is not the app icon

FlowAgent stores everything in `localStorage`: 11 keys, ~1.7 MB, of which
`flowagent.v1` alone is ~1,697 KB. `localStorage` is scoped to an **origin** —
scheme, host and port together — so the address of that data is
`http://localhost:5273`.

That port is not configured anywhere in the project. It comes from
`.claude/launch.json`:

```json
{ "name": "Vite Dev (trusting-bhaskara)", "port": 5273, "autoPort": true }
```

`autoPort: true` means Claude Code allocates it. 5273 is what it happened to
pick. `vite.config.js` itself defaults to 5173 and only uses `process.env.PORT`
when something sets it.

So today the user's entire dataset is addressed by a port chosen at launch by a
tool we are trying to stop depending on. Start Vite any other way — `npm run
dev` in a terminal, a different Claude Code session, 5273 already in use — and
FlowAgent opens completely empty while the data sits on disk, unreachable.

**The primary goal of this work is to give that data a permanent address.** The
desktop-app experience is the secondary benefit.

---

## What Vite is actually doing

The obvious reading of "make it an app" is "serve `dist/` from somewhere". That
is about 5% of the work. The Vite dev server currently provides twenty-one
server-side jobs the application depends on at runtime.

**Twelve endpoints** (`vite-plugin-daemon-info.js`):

| Endpoint | What depends on it |
| --- | --- |
| `/api/daemon/info` | Every daemon call — it is how the browser learns the port and token |
| `/api/connections` | The credential store: MCP integrations, the POSCHI feed kill switch |
| `/api/env-keys` | The System panel's view of server-side `.env` keys |
| `/api/save-alpaca-creds` | Flow Trade credentials |
| `/api/launcher/status` | Whether the daemon is up |
| `/api/launcher/start-daemon`, `/stop-daemon`, `/restart-daemon` | Daemon lifecycle from the UI |
| `/api/launcher/logs` | Daemon log viewer |
| `/api/daemon-proxy/*` | Every POSCHI Reports call, authenticated with the token |
| `/api/higgsfield`, `/api/buffer` | Those integrations |

**Nine proxies** (`vite.config.js`), all present to bypass CORS:
`yahoo-finance`, `reddit`, `hn`, `stackexchange`, `github`, `searxng`, `ollama`,
`stt-fast`, `stt`.

Serving `dist/` without porting these produces an application that loads and
then fails on nearly every action — the worst possible failure shape, because it
looks like it works.

---

## Architecture

### One origin, in production

The daemon becomes the only server FlowAgent needs. It already runs Fastify,
already starts at logon via the `FlowAgentDaemon` scheduled task, and already
survives without Claude Code. It gains:

- static serving of `dist/`, with SPA fallback so a refresh on a client-side
  route returns `index.html` rather than 404
- nine of the twelve endpoints above
- the nine proxies above

Development is unchanged. Vite keeps `vite.config.js` and the plugin exactly as
they are. The two modes are mutually exclusive by construction — they want the
same port — and that is correct, because nobody runs both at once.

### The port is pinned to 5273, and this is the whole design

The production daemon binds **`http://127.0.0.1:5273`** — the address the data
is already at. This is the entire data-migration strategy: there is no
migration, because the origin never changes.

Consequences, all deliberate:

- **5273 is not a preference, it is a data address.** It gets a comment saying
  so, because a future reader will otherwise see an arbitrary number and
  "tidy" it.
- **If 5273 is unavailable, the daemon fails loudly and refuses to serve the
  UI.** It does not pick another port. Picking another port *is* the data-loss
  event, so falling back would automate the exact failure this design exists to
  prevent. The error names the conflict and says what it means.
- The daemon's existing API port (`cfg.port || 0`, ephemeral) collapses into
  5273, so there is one port and one origin. See *Decision taken* below for why,
  and for the alternative that was rejected.
- `~/.flowagent/daemon.json` continues to record the live port and token, so
  anything reading it keeps working.

### Authentication gets simpler, not weaker

Today the browser fetches a token from Vite, then sends it to the daemon through
`/api/daemon-proxy`. Once the daemon serves the page, that indirection is
pointless: the request is same-origin.

- Same-origin requests to `/os/*` may drop the Bearer token.
- `/api/daemon-proxy/X` collapses to `X` in the frontend.
- The token stays for any non-same-origin caller.
- **The security boundary does not move.** It is, and remains, that the daemon
  binds `127.0.0.1` only. Nothing in this design exposes a new surface to the
  network.

### The launcher routes stay out of the daemon

Three of the twelve must **not** move into the daemon:
`/api/launcher/start-daemon`, `/stop-daemon` and `/restart-daemon`. A process
that serves the endpoint which kills it can only get that wrong. They stay where
they can act on the daemon from outside — the existing PowerShell scripts in
`daemon/scripts/`, invoked from the shortcut or a small tray helper.

The other two launcher routes are reads and move safely: `/api/launcher/status`
becomes trivially true (the daemon answering *is* the status), and
`/api/launcher/logs` reads a file the daemon already owns.

The UI's launcher panel therefore degrades in production: it can report status
(by polling the daemon) but cannot restart it. That is honest and visible rather
than a button that silently does nothing. Restarting stays
`Start-ScheduledTask -TaskName FlowAgentDaemon`.

### Launching it

A Start Menu shortcut to:

```
msedge.exe --app=http://localhost:5273 --window-size=1600,1000
```

This gives a real window: no tabs, no address bar, its own taskbar icon,
pinnable. It uses the browser already installed rather than bundling a second
one. Chrome works identically if preferred.

Nothing is packaged, signed, or installed.

---

## What this deliberately does not do

- **No Electron or Tauri.** Both change the origin, forcing the 1.7 MB
  migration this design exists to avoid; both need `better-sqlite3` rebuilt per
  ABI bump; and Electron would ship a second Chromium beside Playwright's.
- **No installer, no code signing, no auto-updater.** Updating is `git pull &&
  npm run build`.
- **Not portable to another machine.** This produces an application for *this*
  machine. If FlowAgent ever needs to go to a second machine, that is a
  different project and Electron becomes the right answer.

---

## Build order

Each step is independently shippable and leaves the app working.

1. **Back up `localStorage` to disk.** Export all 11 keys to a timestamped JSON
   file before anything else changes. Cheap insurance against every risk below.
2. **Pin the port.** Set the production origin to 5273, fail loudly on conflict.
   Ships alone and fixes the latent data-loss bug on its own merits, whatever
   happens to the rest of this.
3. **Port nine of the twelve endpoints** into the daemon, behind the same paths.
   The three lifecycle routes (`start-daemon`, `stop-daemon`, `restart-daemon`)
   are deliberately left out — see *The launcher routes stay out of the daemon*.
4. **Port the nine proxies.**
5. **Serve `dist/`** with `@fastify/static` (a new dependency) and SPA fallback.
6. **Drop the proxy indirection** in the frontend: `/api/daemon-proxy/X` → `X`,
   and stop fetching the token for same-origin calls.
7. **Shortcut and icon**, into the Start Menu.

Steps 2 and 3 carry the risk. Steps 4–7 are routine.

---

## Testing

- **Port pinning:** a test asserting the daemon refuses to start on a different
  port rather than falling back, and that the refusal names the data
  consequence.
- **Every ported endpoint:** a test per endpoint asserting the daemon's
  response matches the Vite plugin's for the same input. This is the step where
  a silent behavioural difference would be most expensive.
- **SPA fallback:** a deep client-side route returns `index.html`, and a genuine
  404 under `/api/` still returns 404 rather than the app shell.
- **Same-origin auth:** a request without a Bearer token from the app's own
  origin succeeds; the same request cross-origin does not.
- **The backup:** a test that the export contains all keys present, and that
  re-importing restores them exactly.

## Error handling

- Port conflict: refuse, name the process holding 5273, state that continuing
  on another port would hide the user's documents.
- `dist/` missing: serve a plain page saying the UI has not been built and give
  the command, rather than 404ing into a blank window.
- Daemon down when the shortcut opens: the browser shows a connection error.
  Acceptable for now; a tray helper that starts it is a possible later addition,
  not part of this.

---

## Decision taken, flagged for review

**The daemon's API port collapses into 5273.** One port, one origin, and
`/api/daemon/info` stops being a round-trip the app has to make before it can do
anything.

The alternative — keeping the API on its own ephemeral port — preserves today's
shape and would let the API keep working if 5273 were contested. It is rejected
because two ports exist today only for one reason: Vite owned one of them. That
reason disappears with this change, and carrying the split forward would mean
keeping `/api/daemon/info` alive purely to tell the app where its own server is.

Say so at review if you want the split kept; it changes step 6 and nothing else.

---

## Risks

| Risk | Mitigation |
| --- | --- |
| A ported endpoint behaves subtly differently from the Vite original | A per-endpoint comparison test (step 3), plus the backup from step 1 |
| 5273 taken by something else on a future boot | Fail loudly; the message tells the user exactly what to do |
| `localStorage` lost despite all this | The step-1 backup, plus an import path |
| Edge/Chrome changes `--app` behaviour | The app still works in an ordinary tab; only the window styling is lost |
| Someone "tidies" the hardcoded 5273 | A comment at the constant explaining it is a data address, and the test from step 2 |

---

## Success criteria

1. Claude Code is closed, the machine is rebooted, the Start Menu shortcut opens
   FlowAgent in its own window, and every document and topic is present.
2. No terminal is involved at any point.
3. `git pull && npm run build` is the entire update procedure.
4. Nothing under `~/.flowagent` or in `localStorage` was migrated, converted, or
   moved.
