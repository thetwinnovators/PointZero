# FlowAgent

**Personal AI research & knowledge workspace.** Think deeper. Move faster. Stay ahead.

`LOCAL-FIRST` · `PRIVATE BY DESIGN` · `NO CLOUD REQUIRED`

FlowAgent is a single-user "personal intelligence" workspace that pulls your topics, documents, finances, markets, travel, and learning into one dark, fast, installable app. It runs entirely on your machine — your data lives in your own browser and a local file, an optional local LLM powers the assistant, and nothing leaves your computer unless you explicitly wire up an integration.

---

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Optional local services](#optional-local-services)
- [Architecture](#architecture)
- [Data & privacy](#data--privacy)
- [Project structure](#project-structure)
- [Scripts](#scripts)
- [Development](#development)
- [License](#license)

---

## Features

| Area | What it does |
|------|--------------|
| **Flow Graph** | An interactive 3D relational network of your topic intelligence — typed, weighted edges that learn from what you save, view, and search. |
| **Knowledge Base / My Topics** | Follow topics, capture sources, and build a living memory of articles, videos, posts, and notes. |
| **My Documents** | Import and read PDFs, Word docs, spreadsheets, and pasted notes — with in-browser parsing and OCR, organized into folders. |
| **Money Flow** | Personal-finance command center: accounts, transactions, budgets, goals, 401(k)/investments, property, and an agentic planning advisor. |
| **Flow Trade** | Paper-trading workspace with live charts, signals, and an AI trendline/SMC analysis agent over a personal watchlist. |
| **Flow Globe** | A 3D globe with flight search, saved routes, price alerts, "My Places," and **Live Sky** — live aircraft tracking that surfaces flights arriving near your saved places. |
| **Flow Create / Workflows / Flow Drafts** | Compose content, build multi-step workflows, and manage drafts. |
| **Venture Flow** | Turn an idea into a structured venture blueprint. |
| **Flow Academy / Flow Code** | Guided courses and a hands-on coding/Python curriculum. |
| **Ask Flow.AI** | A retrieval-augmented assistant over your own topics, documents, and memory — with tool use (add a place, save a route, update your watchlist, navigate), optional voice input, and a ReAct-style agent loop. |
| **Connections** | Model Context Protocol (MCP) integrations (e.g. Telegram) and other external tools. |
| **Alerts & Messaging / Notifications** | Alerts, briefs, a "Shared with me" inbox, delivery log, channels, and quiet hours. |

> FlowAgent favours deterministic, rules-first behaviour with **selective** AI — the assistant and agents are optional layers on top of a fully usable app.

## Tech stack

**Frontend**
- [React 19](https://react.dev) + [React Router 7](https://reactrouter.com)
- [Vite 8](https://vite.dev) (Rolldown) + [Tailwind CSS 4](https://tailwindcss.com)
- Installable, offline-capable **PWA** (`vite-plugin-pwa`)
- Visualization: [three.js](https://threejs.org) + `react-globe.gl`, `recharts`, `lightweight-charts`, `leaflet`
- Documents: `pdfjs-dist`, `mammoth` (DOCX), `xlsx`, `tesseract.js` (OCR), `pdf-lib`, `jszip`
- State: a small custom store (`useSyncExternalStore` + a Web Worker for hydration) persisted to `localStorage`

**Assistant & data sources (optional, self-hosted)**
- [Ollama](https://ollama.com) for the local LLM, Whisper for voice-to-text
- [SearXNG](https://github.com/searxng/searxng) metasearch, plus Yahoo Finance / Reddit / Hacker News / Stack Exchange / GitHub via dev-server proxies

**Operator daemon** (`daemon/`, optional Node + TypeScript backend)
- [Fastify](https://fastify.dev) HTTP server, `better-sqlite3` storage
- [MCP SDK](https://modelcontextprotocol.io) tool host, `croner` scheduling
- Playwright (browser automation), email (`nodemailer` / `imapflow` / `mailparser`), document generation (`docx` / `pptxgenjs` / `pdf-lib`)

**Tooling:** Vitest + Testing Library (jsdom), ESLint.

## Getting started

### Prerequisites
- **Node.js 20.19+ (or 22+)** and npm
- Optional: Docker, for the local AI/search services below

### Quick start (frontend only)
```bash
npm install
npm run dev
```
Open **http://localhost:5173**. The app is fully usable on its own — AI, live flight data, and other server-backed features simply stay quiet until you start the optional services.

> The port is configurable via the `PORT` env var (e.g. `PORT=5273`). Vite uses `strictPort`, so pick a free port. Because browser storage is scoped per origin (per port), stick to one port to keep your data.

### Full stack (frontend + operator daemon)
```bash
# one-time: install daemon dependencies
npm run daemon:install      # (cd daemon && npm install)

# run the daemon and the web app together
npm start
```
The daemon powers Live Sky (ADS-B), Flow Trade signals, globe persistence, MCP tools, scheduling, and email.

## Optional local services

All of these are self-hosted and entirely optional — the app degrades gracefully when they aren't running. The Vite dev server proxies to them on localhost.

**Local LLM (Ask Flow.AI) — Ollama**
```bash
docker run -d -p 11434:11434 -v ollama:/root/.ollama --name ollama ollama/ollama
docker exec -it ollama ollama pull qwen2.5:7b-instruct   # or llama3.2:3b
```

**Web search — SearXNG**
```bash
docker run -d -p 8888:8080 searxng/searxng
```

**Voice (speech-to-text) — Whisper**
```bash
docker run -d --name whisper-accurate -p 9000:9000 \
  -e ASR_MODEL=base.en -e ASR_ENGINE=faster_whisper \
  onerahmet/openai-whisper-asr-webservice:latest-gpu
```

**Image generation (PointZero Copilot) — Cloudflare Workers AI or ComfyUI**
Set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (or `COMFYUI_URL` for a local ComfyUI) for the PointZero server, or enter them in Settings, Image generation. Setup steps, the ComfyUI workflow file and the limits are in [`docs/pointzero/image-generation.md`](docs/pointzero/image-generation.md).

To point at different hosts/ports, edit the `server.proxy` targets in [`vite.config.js`](vite.config.js) and restart the dev server.

## Architecture

```
┌─────────────────────────────────────────────┐
│  Browser (PWA)                               │
│  React 19 · Vite · Tailwind                  │
│  state → localStorage (flowagent.v1)         │
└───────────────┬─────────────────────────────┘
                │ dev-server proxies + middleware
                ▼
   ┌───────────────────────┐   ┌──────────────────────┐
   │ Operator daemon        │   │ Local services        │
   │ Fastify · SQLite · MCP │   │ Ollama · SearXNG ·    │
   │ email · cron · browser │   │ Whisper               │
   └───────────────────────┘   └──────────────────────┘

   (optional) Cloudflare Worker + D1 — opt-in user-to-user sharing
```

- **Frontend** is the source of truth for your personal data and works offline.
- **Cross-browser sync** (same machine): the store mirrors to `~/.flowagent/state.json` via a Vite middleware, so multiple browsers on your machine converge while the dev server runs.
- **Daemon** is an optional backend for anything that needs a server (live data, automation, scheduled jobs).
- **Sharing** between users is opt-in and routes through a self-deployed Cloudflare Worker (`VITE_SHARE_WORKER_URL` / `VITE_SHARE_SECRET`).

## Data & privacy

- **Local-first:** your data is stored in the browser under the `flowagent.v1` key, plus the local `~/.flowagent/state.json` sync file. There is no required account, backend, or cloud.
- **Private by design:** nothing leaves your machine unless you opt in (the LLM is local via Ollama; SearXNG can be self-hosted; user-to-user sharing requires a worker you deploy yourself).
- **Heads-up:** browser storage is per-origin (per port). Serving a different build on the same port can overwrite saved data — back up before switching builds on a port that holds data you care about.

## Project structure

```
.
├── src/                # React app
│   ├── views/          # top-level pages (GlobeView, FlowTrade, Money*, …)
│   ├── components/     # shared UI (share, memory, moneyFlow, settings, …)
│   ├── flow-globe/     # globe, flights, Live Sky
│   ├── flow-trade/     # paper trading + AI agent
│   ├── store/          # useStore (flowagent.v1) + sync
│   ├── lib/            # sync, llm, flowAI, search, share, money, …
│   ├── mcp/            # Model Context Protocol integrations
│   └── notifications/  # alerts & messaging
├── daemon/             # optional operator backend (Fastify + SQLite + MCP)
├── cloudflare/         # optional shared-kb Worker (user-to-user sharing)
├── docs/               # design specs & implementation plans
└── public/             # static assets + PWA manifest
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the Vite dev server (frontend only) |
| `npm start` | Run the daemon **and** the web app together (`concurrently`) |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview the production build |
| `npm run ship` | Build, then preview |
| `npm test` / `npm run test:run` | Run the test suite (Vitest) |
| `npm run lint` | Lint with ESLint |
| `npm run daemon` | Start only the daemon |
| `npm run daemon:install` | Install daemon dependencies |

## Development

- Tests live alongside source in `__tests__/` folders; run `npm run test:run` for a one-shot pass.
- The app is local-first — most features work without the daemon or any external service, so you can develop the UI in isolation with just `npm run dev`.
- See [`docs/`](docs/) for the design specs and implementation plans behind each feature.

## License

© 2026 The Twinnovators. Personal project — all rights reserved.
