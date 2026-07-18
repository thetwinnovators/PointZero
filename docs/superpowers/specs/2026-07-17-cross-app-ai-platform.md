# Cross-App AI Platform — Persona, Voice, Context, Retrieval, Inter-App Rules

Date: 2026-07-17. Grounded in a full audit of the shared infrastructure: `src/lib/llm/**`, `src/flow-ai/**`,
`src/lib/voice/**`, `src/mcp/**`, `daemon/src/server.ts`, `daemon/src/mcp/**`, search adapters, sync layer.

## 1. Ground truth

- **One LLM provider (local Ollama), browser-only.** The daemon makes zero LLM calls; every AI feature —
  including "scheduled" workflow AI steps and the Telegram agent — requires an open tab. Default
  `qwen2.5:7b-instruct`, num_ctx clamp 4096, 2 concurrent requests.
- **Voice is nearly complete**: Whisper dictation (2 containers), Web Speech conversational mode with
  barge-in, wake word ("FlowAgent"), ElevenLabs TTS with speechSynthesis fallback, captions, latency metrics.
- **A real RAG stack exists** (IndexedDB embeddings, hybrid keyword+semantic, RRF k=60, six-factor rerank,
  typed context blocks capped 8×400 chars) — but a legacy keyword stack and a second `<tool_call>` text
  protocol run in parallel with it.
- **No global event surface**: flow-trade has a private SSE hub; notifications are 5s polling; ≥8 duplicated
  copies of the daemon token/fetch wrapper; all `/api/*` proxies are Vite-dev middleware (TTS, Alpaca,
  state sync die without `vite dev`).
- Persistence: localStorage canonical + file mirror; 10 daemon SQLite stores. (Known Phase-1 debt; the
  SQL-canonical direction is already decided — this spec assumes it.)

## 2. Platform moves (the enablers everything else needs)

### 2.1 Daemon LLM bridge — the single highest-leverage change
A daemon-side Ollama client (same API the browser adapter wraps; base URL/model in daemon config) exposed
internally to modules and externally as `POST /ai/generate|chat` (+ SSE stream). Unlocks: real scheduled
workflow AI steps (workflows spec §3.2), daemon-side Venture sprints, headless Telegram agent, nightly
Flow Trade recap. Browser keeps its adapter for interactive chat; both honor one shared config (model,
ctx, concurrency budget).

### 2.2 One daemon client, one event bus
- Extract the 8+ copies of getDaemonInfo/token/fetch into `src/lib/daemon/client.js`; every app API file
  becomes endpoint definitions only.
- Generalize the flow-trade SSE hub into a daemon-wide topic bus: `GET /events?topics=trade,workflow,money,
  venture,notify`. Modules publish typed events (`trade.position_closed`, `workflow.run_completed`,
  `money.large_transaction`, `venture.sprint_complete`). Notifications ride it (polling remains fallback).
  This is the substrate for event-triggered workflows and cross-app awareness.

### 2.3 One retrieval stack, one tool protocol
- The flow-ai hybrid pipeline is the retrieval stack; the legacy keyword path becomes its internal
  degraded mode (Ollama down), not a parallel implementation.
- The JSON agent loop is the tool protocol; the `<tool_call>` text parser is retired after QuickChatLauncher
  migrates. One approval gate (the existing `approvalBridge` deny-by-default) guards both chat and workflows.

## 3. Persona & explanation

- One persona module (`src/lib/flowAI/persona.js`): the butler register already in use ("Good day, Sir"),
  tone rules, and per-app one-line addenda (Trade: cites levels and R; Money: plain-language, compliance
  gate applies; Venture: evidence-first; Workflows: states trigger/actions/risk). All system-prompt builders
  import it — today each feature hand-rolls tone.
- **Reasoning exposure rule**: agents explain with *grounded because-clauses* — the inputs and the rule/
  formula that fired (`{rule_id, inputs}` pattern from the Money/Trade specs) — never raw chain-of-thought.
  Money Flow's insight validator (every $ amount must exist in the snapshot) generalizes: any user-facing
  number must be traceable to local data or carry a source URL.

## 4. Voice UX rules

```
READ-BACK CONFIRMATION (required)   — trade actions (flatten, manual order, kill switch), money mutations,
                                      deletions, anything crossing an approval gate:
                                      speak {action + key params + $ impact} → require "confirm" (or button).
                                      DROP-verdicts and breaker resets are never voice-auto-applied.
ANNOUNCE (no confirmation)          — position closed, breaker tripped, workflow finished, insight fired:
                                      one sentence + optional "want details?"
NEVER SPEAK                         — secrets, full account numbers, raw tool output.
```

Barge-in already works; keep it. Voice adds no capabilities beyond chat — it's a modality with a stricter
confirmation tier.

## 5. Unified context model & data-access matrix

Single `ContextBroker` (daemon, over the SQL-canonical stores) serving **scoped read views**; writes happen
only through each app's own API or through workflow actions (which carry approval gates).

| Agent / surface | Reads | Writes | Never |
|---|---|---|---|
| Flow Trade | market data, own tables, `money.riskBudget` (read-only field) | own tables | money accounts, KB docs |
| Money Flow | own store, Plaid | own store (approval-gated via chat) | trades, orders |
| Workflows | event payloads + step inputs | via tool registry w/ approval gates | direct module mutators |
| Venture Flow | own items, KB/topics, web (deep-research mode) | own items | money, trade |
| Ask Flow.AI / voice | broker views per current route + KB retrieval | only via approval-gated tools | — |

Cross-app awareness = **reading each other's published fields and reacting to each other's events** —
e.g. Flow Trade reads `money.riskBudget`; a workflow subscribes to `trade.breaker_tripped` and sends a
Telegram digest. No synchronous agent-to-agent conversations; no chains deeper than one workflow hop
(a workflow reacting to an event may not emit that same event type — cycle rule, workflows spec §3.4).

RAG strategy: continue indexing documents/saves/topics/memory (existing ingestion worker); add per-app
structured retrievers (trade journal, money insights, venture items) as typed context blocks rather than
embedding rows — structured data answers better through fields than through vectors at this scale.

## 6. Web search & external data policy

| App | Allowed | Guardrails |
|---|---|---|
| Flow Trade | market news/calendar via feed adapters, off the hot path | never inside signal evaluation; recap/brief only; sources cited |
| Money Flow | reference data (IRS limits, benchmark rates) | source URL required; user-account math from local data only |
| Venture Flow | deep-research mode (SearXNG primary, Jina fallback) | findings enter evidence with `source: web` + URL |
| Workflows | only via allowlisted step adapters | search results never auto-executed (no URL→code paths) |
| Ask Flow.AI | on request or when local retrieval is insufficient | answer labels which claims are web-sourced |

SearXNG is the primary broad-web engine (existing direction); Jina keyless fallback. All external claims
carry a source; anything numeric about the user's own money/positions must come from local data.

## 7. Build order

1. Daemon LLM bridge (§2.1) — unblocks the Workflows and Venture redesigns.
2. Shared daemon client + event bus (§2.2) — unblocks event triggers and live notifications.
3. Persona module + reasoning rule (§3) — cheap, immediate consistency win.
4. Voice confirmation tiers (§4) wired into the existing approval bridge.
5. Retrieval/tool-protocol consolidation (§2.3), then ContextBroker as the SQL migration lands.
6. (With SQL migration) move the Vite-dev-only proxies the daemon actually needs into the daemon so core
   features survive without `vite dev`.
