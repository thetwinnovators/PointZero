# PointZero

A local-first workspace for taking a client problem or your own idea from first brief to a decision and a build plan. Project text stays on your computer; the analysis runs on a local model through Ollama.

## What is where

| Folder | What it holds |
|---|---|
| `src/pointzero/` | The app (React). Entry: `pointzero.html` → `src/pointzero/main.jsx` |
| `daemon/src/pointzero/` | The PointZero server: storage (`~/.pointzero`), model and research calls, exports |
| `scripts/pointzero/` | Build checks: bundle, names, design, reuse, terms, words, manifest |
| `docs/pointzero/` | Brand, design system, handoff notes and usability work |
| `questions-to-ask/`, `approval-log/` | Approved feature plans and mockups |

## Getting started

Needs Node 24 and, for the analysis, [Ollama](https://ollama.com) running locally.

```sh
npm install
npm --prefix daemon install
npm run pointzero        # build the app and start the server on http://localhost:5180
```

For development, `npm run dev` starts the server and Vite on http://localhost:5181 with hot reload.

## Checks

`npm run ci:pointzero` runs everything CI runs: build, bundle and name checks, design, reuse, terms, words and manifest checks, lint, and the app and server tests.
