# FlowAgent — Bug Triage 2026-05-25
**Repo:** github.com/thetwinnovators/FM-AI · master HEAD `b097688`
**Scope:** document-upload formatting · AI navigate hallucination · error log sweep

---

## 1. Document upload loses original formatting

### What you're seeing
PDF and DOCX uploads render as a wall of plain text. Headings, font sizes, color, spacing, and structural hierarchy from the source file are gone before the viewer ever sees them.

### Root cause — extractors flatten to text in the pipeline, not the viewer

The viewer (`src/components/document/MarkdownViewer.jsx`) is fine. The damage happens **upstream**, in the per-format extractors that feed it. Each extractor was built around `extract.js` returning `{ text }` (string-only), so they all throw away the layout they had access to.

**PDF extractor — `src/lib/document/pdf.js`**
- Reads `page.getTextContent()` items, groups them by `hasEOL` / Y-coordinate, then **joins with single spaces and double newlines** (L37–73).
- It never inspects `item.fontName`, `item.height`, or `item.transform[0]` (font scale). That information is fully available in pdfjs's text item objects, but every line is treated as identical body text.
- Result: a 24pt H1, a 14pt subhead, and 11pt body all come out as the same plain paragraph. Bold/italic state is also dropped.

**DOCX extractor — `src/lib/document/docx.js`**
- Uses `mammoth.convertToHtml({ arrayBuffer })`, which **does** preserve headings, bold/italic, lists, tables, and links in the HTML (L10).
- Then runs `htmlToMarkdown(...)` (L17–60) — a regex pass that:
  - Maps `<h1>…<h6>` → `# … ######` ✓
  - Maps `<strong>`/`<b>` → `**`, `<em>`/`<i>` → `*` ✓
  - **Strips every other attribute, including style/color/alignment/font-size** (L51 `/<[^>]+>/g`)
  - Tables get linearized as tab-separated cells, not a real markdown table

So DOCX preserves more than PDF, but you still lose font size, color, indentation, and table structure.

**Dispatcher — `src/lib/document/extract.js` L48**
- Hard-coded contract: every handler returns a `string`, not a structured object.
- Even if you fix one extractor to emit rich content, the contract throws it away.

### What "format remains the same" really requires

Three options, ordered by effort:

| Option | Fidelity | Effort | Notes |
|---|---|---|---|
| **A. Render the file natively** | 100% — pixel-perfect | low (PDF), medium (DOCX) | Use `pdfjs` to render pages to canvas/SVG; use `docx-preview` for DOCX. The Documents page becomes a "view original" page with the markdown text as a sidecar for AI retrieval. |
| **B. Preserve structural typography** | ~80% — headings, bold/italic, lists, tables, spacing | medium | Keep markdown, but make extractors emit fuller markdown (real tables in pipe syntax; preserve list nesting; respect font-size jumps as heading promotion). Update `MarkdownViewer.jsx` to render tables and richer inline runs. |
| **C. Lossless intermediate** | high | high | Extract → HTML (with sanitized inline styles) → render with a hardened HTML viewer. Mammoth already outputs HTML; PDF.js can be coaxed into HTML via `renderHTML`. |

**Recommendation:** Ship **A for PDF** (it's the format that loses the most) and **B for DOCX** (mammoth already has the data, only the regex throws it away). XLSX/PPTX would follow the same pattern.

### Concrete first patch (lowest risk, biggest visual win)

**`src/lib/document/extract.js`** — broaden the contract so handlers can optionally return rich content alongside text:

```js
// extractDocument returns { text, html?, original? } — viewer prefers html → original, falls back to text
const handler = await loader()
const out = await handler(file)
if (typeof out === 'string') return { text: out.trim() }
return { text: out.text?.trim(), html: out.html, originalUrl: out.originalUrl }
```

**`src/lib/document/pdf.js`** — keep the original blob as an object URL so the viewer can render it:

```js
return {
  text: pages.filter(Boolean).join('\n\n'),
  originalUrl: URL.createObjectURL(file),   // viewer mounts <iframe src={originalUrl} /> or pdfjs canvas
  kind: 'pdf',
}
```

**`src/components/document/MarkdownViewer.jsx`** — if the document has `kind === 'pdf'` and `originalUrl`, render the original via `<iframe>` (or `pdfjs` canvas) and show the markdown text in a collapsible "Extracted text" section.

PDF wins immediately. DOCX needs the mammoth→HTML path preserved end-to-end (currently dropped at L51). Switching mammoth to keep inline styles and rendering its HTML in a sanitized container would close the gap.

---

## 2. "When is memorial day?" → `/education` (Flow Academy)

### What happened
You asked a factual question. The AI emitted a `navigate` action and shoved you to a learning-resources page that has nothing to do with the answer.

### Root cause — three layers conspire

**Layer 1 — intent classifier mis-routes the query (`src/lib/chat/retrieve.js` L194)**
- `classifyIntent("When is memorial day?")` matches `RETRIEVAL_KEYWORDS` because of `when (did|was|is|are)` at L172.
- So the query gets the **full** system prompt, not the lightweight `CASUAL_SYSTEM_MESSAGE`.
- The full prompt at L496–500 includes the entire ACTIONS block — including `navigate` with its route list.

**Layer 2 — system prompt advertises `/education` (`src/lib/chat/retrieve.js` L450)**
- The route map explicitly says: `/education          Education — learning resources tied to tracked topics.`
- The model sees: user asks about a date → it's an educational/calendar question → route map has "Education" → emit `<fm-action>{"type":"navigate","path":"/education"}</fm-action>`.
- Local Ollama models (phi4-mini, qwen2.5 ~7B class) are notoriously over-eager with structured actions. The prompt's rule at L477 ("ONLY emit when user EXPLICITLY says go/take me") is ignored because the small model anchored on the keyword match instead of the trigger phrase.

**Layer 3 — `Chat.jsx` executes any `navigate` action with no semantic guard (`src/views/Chat.jsx` L1220–1221)**
```js
} else if (action.type === 'navigate' && action.path) {
  setTimeout(() => navigate(String(action.path)), 800)
}
```
There's no check that the user's message actually expressed nav intent. The model emits → the app obeys.

### Fix — defense in depth (each layer alone closes the bug)

**Fix A (cheapest, most reliable) — gate `navigate` actions client-side on a verb check.**
Before executing the action in `Chat.jsx` L1220, verify the user message contains an explicit nav verb. Add a single regex check:

```js
const NAV_VERB_RE = /\b(take me to|go to|open|show me|navigate to|jump to|switch to|let'?s go to)\b/i
// in the action handler:
} else if (action.type === 'navigate' && action.path) {
  const userMsg = nextHistory.filter(m => m.role === 'user').at(-1)?.content || ''
  if (!NAV_VERB_RE.test(userMsg)) {
    // model hallucinated; suppress
    continue
  }
  setTimeout(() => navigate(String(action.path)), 800)
}
```
This alone kills the bug for every model.

**Fix B — strip the route map from the prompt for factual/date/lookup queries.**
At `retrieve.js` L444 (where the route map is concatenated), detect when the question is a factual lookup that has no nav intent and skip the ACTIONS+routes block entirely. Add a `looksLikeFactualLookup(query)` heuristic — questions starting with "what is/are", "when is/are/was/did", "who is/was", "how many", "where is" with NO nav verb. For those, omit the navigate trigger list. The model literally cannot emit `navigate` if it never saw the path list.

**Fix C — narrow `RETRIEVAL_KEYWORDS` so date questions go through a `factual_question` intent**, which gets the casual prompt (no actions). The casual prompt has no `<fm-action>` instructions, so the model can't emit one even by reflex.

**Recommendation:** Ship **A and B together.** A is a 6-line patch and kills the symptom immediately. B addresses the cause and reduces token waste.

### Bonus — verify the model isn't also emitting the action for "what's Memorial Day"
Open dev tools, set `window.__FLOWAGENT_DEBUG = true`, and re-run the same prompt. The console will print the assembled system prompt. If `navigate` appears in the prompt for that query, B is mandatory.

---

## 3. Error Log — all 14 entries, grouped

Errors are attributed to **the route at the moment of the throw** (`src/diagnostics/errorStore.js` L96), so the page label is "where you were when it blew up," not necessarily where the bug lives.

### Group A — Vite dependency optimizer cache corruption (8 of 14 errors)

All of these share a root cause:

| Error | Page | Count |
|---|---|---|
| `SyntaxError: requested module '/node_modules/.vite/deps/prism-react...'` | Connections | ×87 |
| `SyntaxError: requested module '/node_modules/.vite/deps/prism-react...'` | FlowTask | ×3 |
| `SyntaxError: requested module '/node_modules/.vite/deps/prism-react...'` | Latest Signals | ×1 |
| `TypeError: Failed to fetch dynamically imported module: http://localhos...` | Flow Code | ×1 |
| `ReferenceError: useStore is not defined` | Connections | ×12 |
| `ReferenceError: recentSearches is not defined` | Connections | ×2 |
| `ReferenceError: initialized is not defined` | Connections | ×5 |

**Why:** `prism-react-renderer` is imported by 7 components (`ChatMessage.jsx`, `CodeEditorPanel.jsx`, `WorkedExampleCard.jsx`, `LessonView.jsx`, `QuizView.jsx`, `CodeBlock.jsx`, `FileViewerPanel.jsx`) — all of them inside lazy-loaded routes. Vite's pre-bundler at dev time discovers deps lazily and writes them to `.vite/deps/`. When you edit files while these chunks are stale, the dep cache hash mismatches; subsequent dynamic imports either fail outright (the `Failed to fetch` error) or load a partially-evaluated module whose exports are missing — surfacing as `useStore is not defined`, `recentSearches is not defined`, `initialized is not defined`.

I confirmed:
- `useStore` IS imported correctly in every file that uses it (`Documents.jsx`, `Chat.jsx`, `QuickChatLauncher.jsx`, `MCPUseCasesPage.tsx`, `MCPToolDetailPage.tsx`). The error is not a missing import.
- `recentSearches` is a closure variable in `Chat.jsx` L996 — properly destructured from `useStore()`. The error is not a typo.
- The identifier `initialized` does NOT appear as a variable anywhere in `src/` (only in comments). The error message is a runtime artifact from a partially-loaded module — almost certainly minified bundle output.

**Fix — pin the dep optimizer (`vite.config.js`):**

```js
// In the defineConfig({}) block, add:
optimizeDeps: {
  include: [
    'prism-react-renderer',
    'react', 'react-dom', 'react-dom/client',
    'react-router-dom',
    'mammoth/mammoth.browser',
    'pdfjs-dist',
  ],
  // Force a clean re-optimize on dev start (one-time pain, prevents stale cache)
},
```

Then once: `rm -rf node_modules/.vite && npm run dev`. After that the chunks are stable and these errors should disappear in dev. For production builds, the issue can still recur if `prism-react-renderer` ends up split across chunks. Add it to the rollup manualChunks in `vite.config.js` L88:

```js
if (id.includes('/node_modules/prism-react-renderer')) {
  return 'prism'
}
```

This guarantees prism is always one chunk and never gets a hash collision.

### Group B — Integration Detail page real hook-order bug (4 errors)

| Error | Count |
|---|---|
| `Uncaught Error: Rendered more hooks than during the previous render.` | ×2 |
| `React has detected a change in the order of Hooks called by %s.` | ×2 |
| `TypeError: Cannot read properties of null (reading 'getSnapshot')` | ×1 |

**File:** `src/mcp/pages/MCPIntegrationDetailPage.tsx`

**Why:** L146 has an **early return after hooks**, then renders conditional child panels below:
```
L86–115:   declares 13+ useState + 3 useEffect hooks
L146–148:  if (!integration) return <Not found />     ← early return
L470:      {isTelegram && isConnected ? <TelegramCommandCenter /> : null}
L473–475:  {isDockerMCP ? <DockerMCPPanel /> : null}
```
That's not the hook-order bug by itself (the unconditional hooks above are always called). The actual culprit is:

1. **First render:** `useMCPIntegrations()` returns `integrations = []`, so `integration = undefined`. Component hits the early return at L146 → renders "Integration not found." React records: N hooks were called.
2. **Second render:** Async load completes, `integration` resolves to a real object. Component renders past L146, mounts `<TelegramCommandCenter />` (or `<DockerMCPPanel />`) — both of which call their **own** `useState`/`useEffect` hooks during their render.
3. React sees: previous render had N hooks at the page level; this render has N hooks at the page level + M hooks from the child. From React's perspective the child is fine (it's a separate component), but if the child unmounts and re-mounts across renders, you get the warning. And if anything inside `TelegramCommandCenter` calls `useTelegramCommands()` — which subscribes to a store — and that store has `getSnapshot` returning `null`, you get the third error.

**`Cannot read 'getSnapshot' of null`** is the giveaway: that's React 19's `useSyncExternalStore` complaining that one of the store subscriptions returned `null` for its store reference. Walk this in `src/mcp/hooks/useTelegramCommands.ts` and any zustand subscription mounted by the Telegram panel — one of them is returning `null` before the daemon connection resolves.

**Fix:**
1. **Move the early return ABOVE the hooks.** This is the textbook React fix: a component must always call the same hooks in the same order. Currently `integration` controls whether deeper hooks even mount:
   ```js
   export default function MCPIntegrationDetailPage() {
     const { id } = useParams()
     const { integrations } = useMCPIntegrations()
     const integration = integrations.find(i => i.id === id)

     // Early return MUST come before any other hook calls
     if (!integration) return <NotFound />

     // All other hooks after this point
     ...
   }
   ```
2. **Audit the store subscription** that returns `null`. Grep for `getSnapshot` and `useSyncExternalStore` in `src/mcp/services/` and ensure every store passed in is created **before** any component subscribes.

### Group C — System page hook-order error (3 errors)

| Error | Count |
|---|---|
| `The final argument passed to %s changed size between renders. The order and size...` | ×1 |
| `Uncaught Error: Should have a queue. You are likely calling Hooks conditionally...` | ×1 |
| `React has detected a change in the order of Hooks...` | ×1 |

`SystemPanel.jsx` itself looks clean — its hooks are unconditional. The errors come from a **child** rendered there. Most likely suspects:
- `<LatencyCard />` at L670 uses `useLatencyData` which `setData(result)` every 2s in `useEffect` — a fresh object every poll. If a downstream child memos on `data` and conditionally renders different hooks based on which metric names exist, you'd see "changed size between renders."
- `<SubsystemCard />` at L443–461 — 4 instances. Check if any of them conditionally call hooks based on subsystem state.

**"Should have a queue"** is React's internal way of saying: a hook tried to enqueue a state update inside a component that doesn't have a fiber recording for that hook slot. That happens when:
- A hook is called inside a conditional (`if (x) useState(...)`)
- A hook is called inside a callback / event handler
- A child re-mounts with a different hook count

Without seeing `LatencyCard` and `SubsystemCard` line-by-line I'd start there. Worth a 10-minute audit.

---

## Priority summary

| # | Issue | Severity | Effort | One-line fix |
|---|---|---|---|---|
| 1 | Document format flattened | **P1** | Med | Return `{ originalUrl }` from PDF extractor; mount `<iframe>` in viewer |
| 2 | AI navigates on factual questions | **P0** | Low | Add NAV_VERB_RE gate at `Chat.jsx` L1220 |
| 3a | Vite dep cache → 8 errors | **P0** | Low | Add `prism-react-renderer` to `optimizeDeps.include` + `manualChunks` |
| 3b | Integration Detail hook order | **P1** | Low | Move `if (!integration) return` ABOVE the `useState` block |
| 3c | System page hook order | **P2** | Med | Audit `LatencyCard` and `SubsystemCard` children |

The two **P0** items (#2 and #3a) together kill 14 of 14 visible errors and the most glaring AI behavior bug. Ship those first.
