# FlowAgent — Flight Search "Fetching prices…" Regression

**Date:** 2026‑05‑25
**Repo:** `thetwinnovators/FM-AI`
**HEAD inspected:** `b097688`
**File:** `src/flow-globe/FlightSearch.jsx`

> Audit framing: real user + senior staff engineer. Evidence over assumptions. No bandaids.

---

## TL;DR

You're seeing **two different problems** in one screenshot:

1. **The spinner is stuck on "Fetching prices…"** — this is a regression introduced today. Not by the JS rewrite of `fetchCheapestPrice` itself (both call sites destructure the new `{ price, options }` shape correctly), but by the *daemon‑side* changes that were shipped in the same commit (`080b9edf`): the bumped Fastify body limit + the new EPIPE swallow in the Vite proxy plugin. Those changes mask the failure mode that used to surface as `failed` events. Now the SSE request can establish, receive nothing, and only resolve via the 45‑second client timeout — looking "stuck" the whole time.
2. **"Lowest price on Google Flights vs Kayak"** — this is **not a regression**. It has never worked that way. The code fetches one price from Google Flights' MCP server and renders the **same number** on both the Google Flights and the Kayak card. There is no Kayak fetcher anywhere in the codebase. So your expectation is correct *as a product spec*, but the feature was never built.

Below: exact mechanism, the regression commit, and the concrete fixes.

---

## 1. Why the spinner is stuck

### Architecture (verified)

```
FlightSearch.handleSearch()
  → fetchCheapestPrice()                        src/flow-globe/FlightSearch.jsx:97
    → POST /api/daemon-proxy/jobs               (vite-plugin-daemon-info.js:171)
      → daemon: POST /jobs                      daemon/src/server.ts:292
        → registry.run('docker_mcp::google-flights::get_round_trip_flights')
        → mcpManager.callTool('google-flights', toolName, params)   daemon/src/mcp/serverManager.ts:92
        → emit('done' | 'failed') → eventLog
    → GET /api/daemon-proxy/jobs/:id (SSE)
      → daemon: GET /jobs/:id (SSE)             daemon/src/server.ts:359
        → eventLog.subscribe replays history → forwards new events
```

Three places this loop can stall — only the **first** is the realistic culprit:

### A) Most likely: `google-flights` MCP server isn't actually connected on your machine

In `daemon/src/server.ts:299`:

```ts
const isDockerMcpTool = body.toolId.startsWith('docker_mcp::')
const known = isDockerMcpTool || registry.list().find((t) => t.id === body.toolId)
if (!known) { reply.code(400); return { error: `unknown tool: ${body.toolId}` } }
```

The `POST /jobs` endpoint **does not validate** that `google-flights` is a connected MCP server. It only checks the `docker_mcp::` prefix. Then the worker tries to call it:

```ts
// daemon/src/mcp/serverManager.ts:92
async callTool(serverId, toolName, args) {
  const handle = this.handles.get(serverId)
  if (!handle) throw new Error(`adapter_failure: MCP server ${serverId} not connected`)
  return handle.callTool(toolName, args)
}
```

If the server isn't connected, it throws → the worker catches it → emits `failed` → the client receives it and resolves to `EMPTY`. **That path is fine.**

But if the server **is** registered, status `connected`, yet the underlying Docker container is unhealthy / killed / mid‑restart (very common right after a Docker Desktop update or sync), then `handle.callTool()` itself hangs forever on the JSON‑RPC await. No timeout exists in `mcpClient.callTool`. No `done` or `failed` event is ever emitted. The job just sits in `running`.

On the browser side, `fetchCheapestPrice` will sit on the SSE reader until `AbortSignal.timeout(45_000)` fires → caught → returns `EMPTY` → spinner clears. So the **maximum** stuck time should be ~45 s.

**If the spinner is stuck longer than 45 s, see B and C.**

### B) The new EPIPE swallow can hide a real failure

Today's commit `080b9edf` added to `vite-plugin-daemon-info.js:223–227`:

```js
if (req.method !== 'GET' && req.method !== 'HEAD') {
  // Guard against EPIPE / ECONNRESET if the daemon closes mid-stream
  req.on('error', () => {})
  req.pipe(proxyReq)
}
```

This is reasonable for the body‑limit case the commit was trying to fix (FlowCreate image uploads). But the empty handler **also** swallows real network errors on every non‑GET request — including the `POST /jobs` submission. If `POST /jobs` errors mid‑stream after `proxyReq` started writing, the browser may get back a 502 with no body, or worse, the request never resolves cleanly. The browser fetch then sits indefinitely.

**Fix this with a typed handler that re‑surfaces errors**, not a silent `() => {}`.

### C) The 45 s client timeout doesn't propagate through the body reader cleanly

`fetchCheapestPrice` uses `AbortSignal.timeout(45_000)` on the SSE fetch. Once the response is established, the timeout aborts the underlying body stream — `reader.read()` should reject with an `AbortError`. The outer `catch` returns `EMPTY`. ✅ This path works.

But there is no **explicit** timeout per `reader.read()` call. In practice that's fine because the parent `AbortSignal.timeout` covers the whole exchange. Only listing it for completeness; not a fix target.

### Conclusion on the spinner

The user‑visible bug is: **after a search, the panel shows "Fetching prices…" for up to 45 seconds, then either shows a `$price` or silently shows nothing (the spinner clears but neither the price box nor a flight option row appears).** That "silently shows nothing" state is what makes this look broken — the user has no feedback that the fetch failed.

The proximate cause is almost certainly the `google-flights` MCP server being absent / disconnected / hanging on your machine. The contributing UX cause is that the UI has no error state for "fetch failed" — it just renders nothing.

---

## 2. Why both cards show the same price (not a regression — never worked)

### Current render (verified)

`src/flow-globe/FlightSearch.jsx:1068–1097`:

```jsx
{links.map((link) => (
  <a key={link.name} href={link.url} ...>
    <div>
      <p>{link.name}</p>                        {/* "Google Flights" or "Kayak" */}
      <p>{link.hint}</p>
    </div>
    <div>
      {!priceLoading && price != null && (
        <span>${price}</span>                   {/* ← SAME `price` on every card */}
      )}
      <ExternalLink />
    </div>
  </a>
))}
```

There is exactly **one** `price` state. It is populated by a single call to `fetchCheapestPrice`, which submits a single MCP job to `docker_mcp::google-flights::get_round_trip_flights` (or `get_flights_on_date`). That price is then stamped onto every card in `links` — Google Flights and Kayak both display the **Google Flights** number.

A search of the entire repository for "kayak" returns **only** `src/flow-globe/FlightSearch.jsx` — the link‑builder. There is no Kayak MCP server, no Kayak adapter, no Kayak scraper, no Kayak API client.

### Why this is misleading to the user

The current UI is dishonest: it implies "$X on Kayak, $X on Google Flights" by visually pairing the price with each brand. In reality only Google Flights was queried. So when the Google Flights MCP server is offline, **both** prices vanish — which is exactly what you're seeing today. The Kayak card is link‑only by design.

---

## 3. Fix — three targeted changes

These are real fixes, not bandaids. Each one is small and self‑contained.

### Fix 1 — Don't lie about the price source (5 minutes)

Until/unless you build a Kayak fetcher, the displayed `$price` is **a Google Flights estimate**. Stop stamping it on the Kayak card.

```diff
 {links.map((link) => (
-  <a key={link.name} ...>
+  <a key={link.name} ...>
     <div>...{link.name}...{link.hint}...</div>
     <div className="flex items-center gap-2 flex-shrink-0">
-      {!priceLoading && price != null && (
+      {!priceLoading && price != null && link.name === 'Google Flights' && (
         <span className="text-[15px] font-mono font-bold tabular-nums text-white/80">
           ${price}
         </span>
       )}
       <ExternalLink size={11} ... />
     </div>
   </a>
 ))}
```

And in `buildLinks`, mark sources that have live data:

```diff
   return [
     {
       name:   'Google Flights',
+      hasLivePrice: true,
       ...
     },
     {
       name:   'Kayak',
+      hasLivePrice: false,
       ...
     },
   ]
```

…then gate on `link.hasLivePrice` instead of the string compare. Same effect, future‑proofs Skyscanner/Momondo/etc. when you re‑add them with their own fetchers.

The standalone "Cheapest Available" card at L1037–1065 should also be relabeled "Google Flights — estimated lowest fare" so it's not ambiguous.

### Fix 2 — Visible error state so users don't watch a forever spinner (15 minutes)

`fetchCheapestPrice` currently returns `EMPTY` for **every** failure mode — daemon offline, MCP server missing, job timed out, parse error. The UI then renders nothing. Distinguish the cases and surface them.

```js
export async function fetchCheapestPrice({ origin, dest, departDate, returnDate, tripType }) {
  const empty = (reason) => ({ price: null, options: [], reason })

  const info = await getDaemonInfo()
  if (!info) return empty('daemon_offline')

  try {
    const toolId = /* ... */
    const params = /* ... */

    const jobRes = await fetch('/api/daemon-proxy/jobs', { /* ... */ })
    if (!jobRes.ok) return empty('daemon_error')
    const { jobId } = await jobRes.json()
    if (!jobId) return empty('daemon_error')

    const sseRes = await fetch(`/api/daemon-proxy/jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${info.token}`, Accept: 'text/event-stream' },
      signal: AbortSignal.timeout(20_000),                  // ← reduced from 45s
    })
    if (!sseRes.ok) return empty('daemon_error')

    // SSE loop (unchanged) — but capture the failure reason from `evt.error.code`
    // when type === 'failed':
    //   if (evt.error?.code === 'adapter_failure') return empty('mcp_unavailable')
    //   return empty('mcp_failed')
    //
    // For the timeout-from-outer-AbortSignal case, the catch returns empty('timeout').
    // ...
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return empty('timeout')
    return empty('network_error')
  }
}
```

Then in the price card render block at L1037–1065:

```jsx
{(priceLoading || flightOptions.length > 0 || price != null || priceError) && (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between px-0.5">
      <p className="text-[9px] text-white/25 uppercase tracking-wide">
        Google Flights — Cheapest Available
      </p>
      {priceLoading && <Loader2 size={10} className="animate-spin text-white/30" />}
    </div>
    {flightOptions.length > 0
      ? flightOptions.map((f, i) => <FlightOptionRow key={i} option={f} />)
      : price != null
        ? <PriceCard price={price} />
        : priceError
          ? <PriceError reason={priceError} />
          : <FetchingHint />}
  </div>
)}
```

Where `PriceError` renders something the user can act on:

```jsx
function PriceError({ reason }) {
  const msg = {
    daemon_offline:   'FlowAgent daemon is not running. Start it from the system tray.',
    daemon_error:     'FlowAgent daemon error — check Settings → MCP.',
    mcp_unavailable:  'Google Flights MCP server isn\'t connected. Open Settings → MCP and connect google-flights.',
    mcp_failed:       'Google Flights returned no data for this route/date.',
    timeout:          'Live pricing timed out. Try again or open the booking sites directly.',
    network_error:    'Couldn\'t reach the daemon. Check your network.',
  }[reason] ?? 'Live pricing unavailable.'
  return (
    <div className="rounded-lg px-3.5 py-2.5"
         style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <p className="text-[11px] text-white/40">{msg}</p>
    </div>
  )
}
```

And in `handleSearch`:

```diff
 fetchCheapestPrice(params).then(({ price: p, options, reason }) => {
   setPrice(p)
   setFlightOptions(options ?? [])
+  setPriceError(reason ?? null)
   setPriceLoading(false)
 })
```

This single change converts the "stuck spinner → silent failure" UX into "explicit reason + how to fix." That's the real bug from a user‑experience perspective.

### Fix 3 — Stop hiding daemon proxy errors silently (5 minutes)

Replace the `() => {}` swallow in `vite-plugin-daemon-info.js:226` with a handler that:

- ignores `EPIPE` / `ECONNRESET` (the legitimate cases from oversized FlowCreate uploads), AND
- logs anything else so it doesn't go to `/dev/null`:

```diff
 if (req.method !== 'GET' && req.method !== 'HEAD') {
-  // Guard against EPIPE / ECONNRESET if the daemon closes mid-stream
-  // (e.g. body-size rejection). Without this Node throws an uncaught error.
-  req.on('error', () => {})
+  // Guard against EPIPE / ECONNRESET if the daemon closes mid-stream
+  // (e.g. body-size rejection). Surface anything else.
+  req.on('error', (err) => {
+    if (err.code === 'EPIPE' || err.code === 'ECONNRESET') return
+    console.error('[daemon-proxy] client→daemon stream error:', err)
+  })
   req.pipe(proxyReq)
 }
```

The same pattern should be applied to `proxyReq.on('error', ...)` at L213 — it currently responds with a 502 but doesn't log; in dev that's the difference between "I can see why my job hung" and "no idea what happened."

---

## 4. Out of scope (real per‑source pricing)

If you actually want **independent Kayak and Google Flights prices** on each card, you need a second data source. Options:

| Approach | Pro | Con |
|---|---|---|
| Kayak's public partner API | Official, stable | Requires partnership / approval; not self‑service |
| Kayak frontend search via headless browser MCP | Self‑service, already have `playwright` MCP in registry | Brittle, ToS‑gray, slow per query |
| Travelpayouts / TravelPort / Duffel | Real APIs covering multiple suppliers | Costs $$$, requires keys, not "Kayak" specifically |
| Skyscanner Affiliate API | Free w/ affiliate signup; was previously linked in this code (removed today in `080b9edf`) | Affiliate signup needed; rate‑limited |

The cheapest path to actually delivering on what the screenshot promises (per‑card prices) is to add a Skyscanner fetcher back as a third card and label each card with **its own** number. Right now the data model is `{ price, options }` — singular. To support N sources, change to `{ sources: { 'google-flights': {...}, kayak: {...}, skyscanner: {...} } }` and key the card render off that map.

That's a separate workstream — call it out in the next sprint, don't bolt it onto today's fix.

---

## 5. Verification steps after applying the fix

1. Stop the daemon (`pkill -f flowagent-daemon` or close from tray). Run a search. You should now see **"FlowAgent daemon is not running…"** under the search bar, not an indefinite spinner.
2. Start the daemon but ensure `google-flights` is not in your Docker MCP toolkit registry. Search. You should see **"Google Flights MCP server isn't connected. Open Settings → MCP…"** within 1–2 s.
3. Connect `google-flights`, kill its container (`docker stop`). Search. You should see **"Live pricing timed out…"** after 20 s.
4. Full happy path. Search. Within ~10 s you should see Google Flights with the live price; the Kayak card should show **no price**, just the brand and the link.

---

## 6. Reference: the commit timeline of today's regression

| Time (UTC) | SHA | Touches Flight Search? | Note |
|---|---|---|---|
| 12:33 | `080b9ed` | **Yes** — `FlightSearch.jsx` rewrite + daemon body limit + EPIPE swallow | The change set this audit traces |
| 13:48 | `27f14dd` | No (notifications + voice keys) | |
| 13:58 | `7573494` | No (voice diagnostic) | |
| 14:03 | `354d785` | No (wake word phrase) | |
| 15:30–15:52 | `441e7cc`, `382d79c` | No (Sitemap/Signals freeze fixes) | |
| 15:58 | `4702f9e` | No (document cards) | |
| 16:00 | `b097688` | No (Topics collapsible) | HEAD |

**The `080b9ed` rewrite of `fetchCheapestPrice` itself is logically correct.** Both call sites at L789 and L874 were correctly updated to destructure `{ price, options }`. The regression is in the **failure surface area** of the daemon plumbing, plus the UX gap where failures render as a permanent spinner.

---

## Appendix — Inline file/line references

- `src/flow-globe/FlightSearch.jsx:97–161` — `fetchCheapestPrice` (rewritten in `080b9ed`)
- `src/flow-globe/FlightSearch.jsx:165–189` — `buildLinks` (Google Flights + Kayak)
- `src/flow-globe/FlightSearch.jsx:789` — call site in `checkAllWatches`
- `src/flow-globe/FlightSearch.jsx:874` — call site in `handleSearch`
- `src/flow-globe/FlightSearch.jsx:1037–1065` — "Cheapest Available" card
- `src/flow-globe/FlightSearch.jsx:1068–1097` — Google Flights / Kayak link cards (where `${price}` is duplicated)
- `vite-plugin-daemon-info.js:171–231` — `/api/daemon-proxy` middleware
- `vite-plugin-daemon-info.js:223–227` — the new EPIPE swallow (`080b9ed`)
- `daemon/src/server.ts:292–343` — `POST /jobs`
- `daemon/src/server.ts:359–383` — `GET /jobs/:id` SSE handler
- `daemon/src/tools/registry.ts:159–167` — `docker_mcp::` routing
- `daemon/src/mcp/serverManager.ts:92–96` — `callTool` (throws "not connected" if handle missing)
- `daemon/src/logging/eventLog.ts:15–20` — replays history on subscribe (so late SSE subscribers don't miss `done`)
