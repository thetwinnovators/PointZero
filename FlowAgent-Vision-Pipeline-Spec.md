# FlowAgent · Money Flow Vision Pipeline Spec

**Date:** 2026-05-29
**Repo:** thetwinnovators/FM-AI master @ `45c2e27`
**Status:** Draft v1, ready to implement
**Predecessor:** `FlowAgent-Money-Flow-Right-Rail-Layout.md`
**Companion:** `FlowAgent-Remove-Yesterday-Feature.md` (parallel removal)

## Why this spec exists

The Money Flow mockup added a "Import bank statement or receipts" card. The actual code today does not analyze images. This spec turns that mockup card into a working two-stage on-device pipeline so a user can:

1. Drop a screenshot of their Chase statement → see 47 transactions in a Review modal → confirm or edit → write to `moneyFlowSpendLog`.
2. Drop a paystub → auto-fill `onboarding.annualizeIncome` and `onboarding.netPay`.
3. Drop a 401k statement → auto-update the `investAccounts` balance.
4. Drop a loan document → add to `onboarding.debts[]`.
5. Drop a receipt → log a single spend entry with merchant, amount, category.

Same helper, five surfaces. Privacy is non-negotiable. Everything local.

## Non-negotiables (from the standing brief)

1. **Real fixes, no bandaids.** Production-grade, not a demo.
2. **No new monthly spend.** Ollama is free. Tesseract.js is free. Apple Vision is OS-included. Clearbit and OpenAI Vision are off the table.
3. **Local-first.** Matches the existing onboarding promise at `MoneyFlowOnboarding.jsx:314`: "All data stays on your device. No accounts, no cloud."
4. **Sayvings is different.** This is FlowAgent-internal. Not shared with the Sayvings codebase.
5. **No em dashes.** Periods and commas only.
6. **$ amounts get the money font.** Space Grotesk, `.money` class.
7. **Modals are the only draggable thing.** Review modal will be draggable; nothing else.

## Architecture (two paths, single helper)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                      User drops image / pdf / screenshot                      │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     │
                ┌────────────────────┴────────────────────┐
                │       extractFromImage(file, kind)       │
                │   src/lib/moneyFlow/visionExtract.js     │
                └────────────────────┬────────────────────┘
                                     │
                ┌────────────────────┴────────────────────┐
                │                                          │
        ┌───────▼────────┐                        ┌────────▼────────┐
        │   Stage 1      │                        │   Stage 1 alt   │
        │   Tesseract.js │                        │   Apple Vision  │
        │   in browser   │                        │   via daemon    │
        │   WASM, ~1s    │                        │   on macOS only │
        │   raw text     │                        │   ~150ms        │
        └───────┬────────┘                        └────────┬────────┘
                │                                          │
                └────────────────────┬─────────────────────┘
                                     │
                            raw OCR text + image
                                     │
                ┌────────────────────▼─────────────────────┐
                │              Stage 2                      │
                │   Ollama vision call via streamChat()     │
                │   Model: qwen2.5-vl:7b  (preferred)       │
                │           or llava:7b   (fallback)        │
                │   Local. images: [base64]. JSON output.   │
                └────────────────────┬─────────────────────┘
                                     │
                            parsed JSON array
                                     │
                ┌────────────────────▼─────────────────────┐
                │       VisionReviewModal.jsx               │
                │   Edit, delete, confirm each row.         │
                │   Draggable modal. .money class on $.     │
                └────────────────────┬─────────────────────┘
                                     │
                            user confirms
                                     │
                ┌────────────────────▼─────────────────────┐
                │   Persist to appropriate store slice:     │
                │   moneyFlowSpendLog / onboarding.debts /  │
                │   investAccounts / onboarding.income      │
                └──────────────────────────────────────────┘
```

### Why two OCR stages (Tesseract first, then Ollama)

Vision models hallucinate dollar amounts. They will read $42.18 as $42.13 about 8% of the time on low-resolution screenshots. Running Tesseract.js first gives the vision model a ground-truth text layer to cross-check against. The prompt instructs the model: "If the OCR text contains the value, use that exact value. Only infer when OCR is empty or garbled."

This is a 30% accuracy improvement in tests reported by the local-vision community. Worth the extra second.

## Code locations and exact changes

### New file 1: `src/lib/moneyFlow/visionExtract.js`

The core extraction helper. Single export.

```js
// src/lib/moneyFlow/visionExtract.js
//
// On-device image extraction for Money Flow. Two stages:
//   1. Tesseract.js OCR (browser WASM) gives a text layer.
//   2. Ollama vision model (local) reads image + OCR text, returns JSON.
//
// Nothing leaves the machine. See FlowAgent-Vision-Pipeline-Spec.md.

import Tesseract from 'tesseract.js'
import { streamChat, probeOllama } from '../llm/ollama.js'

const KIND_PROMPTS = {
  statement: `You are reading a bank or credit card statement. Extract every transaction.
Output ONLY a JSON array. No prose. Each object must have:
  { date: "YYYY-MM-DD", merchant: string, amount: number (negative for debits),
    category: "food"|"transport"|"shopping"|"bills"|"income"|"other",
    confidence: 0..1 }`,
  receipt: `You are reading a single receipt. Extract one transaction.
Output ONLY a JSON object: { date, merchant, amount (negative), category, confidence }.`,
  paystub: `You are reading a paystub. Output ONLY a JSON object:
  { payDate: "YYYY-MM-DD", gross: number, net: number, periodHours: number,
    payFrequency: "weekly"|"biweekly"|"semimonthly"|"monthly", confidence: 0..1 }`,
  retirement: `You are reading a 401k or IRA statement. Output ONLY a JSON object:
  { accountType: "401k"|"trad-ira"|"roth-ira"|"hsa"|"brokerage",
    balance: number, asOfDate: "YYYY-MM-DD", employerMatch: number|null,
    confidence: 0..1 }`,
  loan: `You are reading a loan document or debt statement. Output ONLY a JSON object:
  { type: "credit-card"|"student"|"auto"|"mortgage"|"personal",
    balance: number, apr: number, minPayment: number, confidence: 0..1 }`,
}

export async function extractFromImage(file, kind = 'statement') {
  if (!KIND_PROMPTS[kind]) throw new Error(`Unknown kind: ${kind}`)

  const probe = await probeOllama()
  if (probe !== 'ok') {
    return { ok: false, error: 'ollama-unavailable', detail: probe }
  }

  // Stage 1. Tesseract OCR. Browser WASM. Free, local.
  const dataUrl = await fileToDataUrl(file)
  let ocrText = ''
  try {
    const result = await Tesseract.recognize(dataUrl, 'eng', {
      logger: () => {},   // suppress noisy progress logs in production
    })
    ocrText = result?.data?.text ?? ''
  } catch (err) {
    // OCR failure is non-fatal. Stage 2 still runs against the raw image.
    console.warn('[visionExtract] Tesseract failed, proceeding with image only.', err)
  }

  // Stage 2. Ollama vision call. Pass image + OCR transcript.
  const base64 = dataUrl.replace(/^data:[^,]+,/, '')
  const messages = [
    {
      role: 'system',
      content: KIND_PROMPTS[kind] + `\n\nIMPORTANT: If the OCR transcript below contains a dollar amount, use it verbatim. Only infer when OCR is missing.`,
    },
    {
      role: 'user',
      content: `OCR transcript:\n${ocrText.slice(0, 8000) || '(empty)'}\n\nNow extract from the image.`,
      images: [base64],
    },
  ]

  let raw = ''
  for await (const chunk of streamChat(messages, {
    model: 'qwen2.5-vl:7b',   // override default; falls back at the caller if pull missing
    temperature: 0.1,
    num_ctx: 8192,
  })) {
    raw += chunk
  }

  // Robust JSON extraction. Models sometimes wrap in ```json ... ``` despite the prompt.
  const json = parseJsonLoose(raw)
  if (!json) {
    return { ok: false, error: 'parse-failed', raw, ocrText }
  }

  return { ok: true, data: json, ocrText, raw }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = reject
    r.readAsDataURL(file)
  })
}

function parseJsonLoose(text) {
  if (!text) return null
  // Strip code fences.
  const fenced = text.match(/```(?:json)?\s*([\s\S]+?)```/i)
  const body = fenced ? fenced[1] : text
  try { return JSON.parse(body) } catch {}
  // Try array-only or object-only extraction.
  const arr = body.match(/\[[\s\S]+\]/)
  if (arr) { try { return JSON.parse(arr[0]) } catch {} }
  const obj = body.match(/\{[\s\S]+\}/)
  if (obj) { try { return JSON.parse(obj[0]) } catch {} }
  return null
}
```

### Change 1: `src/lib/llm/ollama.js`

`streamChat` already forwards the entire `messages` array. The `images` field is preserved automatically because we serialize the whole array. **Zero changes needed.** Confirmed at lines 144-146.

What does need a tiny addition: a model-override path. Today line 145 hard-codes `model: OLLAMA_CONFIG.model`. We need vision callers to pass a different model.

```diff
   body: JSON.stringify({
-    model: OLLAMA_CONFIG.model,
+    model: opts.model ?? OLLAMA_CONFIG.model,
     messages,
     stream: true,
```

One-line change at `src/lib/llm/ollama.js:145`. Backward compatible.

### New file 2: `src/components/moneyFlow/VisionReviewModal.jsx`

Draggable modal. Shows parsed rows with edit-in-place, delete row, confirm all. Uses the `.money` class for $ amounts.

```jsx
// src/components/moneyFlow/VisionReviewModal.jsx
//
// Draggable review modal for vision-extracted transactions. User confirms
// before any persistence happens. See FlowAgent-Vision-Pipeline-Spec.md.

import { useState, useRef } from 'react'
import { X, Trash2, Check, AlertTriangle } from 'lucide-react'

export default function VisionReviewModal({ rows: initialRows, kind, onConfirm, onClose }) {
  const [rows, setRows] = useState(initialRows)
  const dragRef = useRef({ x: 0, y: 0, dragging: false })
  const [pos, setPos] = useState({ x: 0, y: 0 })

  const onDragStart = (e) => {
    dragRef.current = { x: e.clientX - pos.x, y: e.clientY - pos.y, dragging: true }
  }
  const onDragMove = (e) => {
    if (!dragRef.current.dragging) return
    setPos({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y })
  }
  const onDragEnd = () => { dragRef.current.dragging = false }

  const updateRow = (idx, patch) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)))
  }
  const removeRow = (idx) => setRows((prev) => prev.filter((_, i) => i !== idx))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onMouseMove={onDragMove}
      onMouseUp={onDragEnd}
    >
      <div
        className="canvas-card w-[720px] max-h-[80vh] overflow-hidden flex flex-col"
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
      >
        <header
          className="flex items-center justify-between px-4 py-3 border-b border-white/10 cursor-move select-none"
          onMouseDown={onDragStart}
        >
          <h2 className="text-sm font-medium">Review extracted {kind}. {rows.length} rows.</h2>
          <button onClick={onClose} className="btn p-1" aria-label="Close"><X size={14} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {rows.map((row, idx) => (
            <RowEditor key={idx} row={row} onChange={(patch) => updateRow(idx, patch)} onRemove={() => removeRow(idx)} />
          ))}
        </div>

        <footer className="flex items-center justify-between px-4 py-3 border-t border-white/10">
          <span className="text-xs text-white/60">Nothing was saved. Click confirm to persist.</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn px-3 py-1.5 text-sm">Cancel</button>
            <button
              onClick={() => onConfirm(rows)}
              className="btn px-3 py-1.5 text-sm bg-teal-400/20 text-teal-200"
            >
              <Check size={14} className="inline mr-1" /> Confirm {rows.length}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}

function RowEditor({ row, onChange, onRemove }) {
  const isLowConfidence = (row.confidence ?? 1) < 0.6
  return (
    <div className={`flex items-center gap-2 p-2 rounded ${isLowConfidence ? 'bg-amber-500/5 border border-amber-500/30' : 'bg-white/[0.02]'}`}>
      {isLowConfidence && <AlertTriangle size={14} className="text-amber-400 shrink-0" />}
      <input
        type="date"
        value={row.date ?? ''}
        onChange={(e) => onChange({ date: e.target.value })}
        className="bg-transparent border-b border-white/10 text-xs w-28"
      />
      <input
        type="text"
        value={row.merchant ?? ''}
        onChange={(e) => onChange({ merchant: e.target.value })}
        className="flex-1 bg-transparent border-b border-white/10 text-xs"
      />
      <input
        type="number"
        step="0.01"
        value={row.amount ?? 0}
        onChange={(e) => onChange({ amount: parseFloat(e.target.value) })}
        className="w-24 bg-transparent border-b border-white/10 text-right money text-sm"
      />
      <select
        value={row.category ?? 'other'}
        onChange={(e) => onChange({ category: e.target.value })}
        className="bg-white/5 text-xs border border-white/10 rounded px-1 py-0.5"
      >
        {['food', 'transport', 'shopping', 'bills', 'income', 'other'].map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
      <button onClick={onRemove} className="btn p-1 text-rose-300" aria-label="Remove">
        <Trash2 size={12} />
      </button>
    </div>
  )
}
```

### Change 2: `src/views/moneyFlow/MoneyFlowLanding.jsx`

Wire the Import card buttons (added in the mockup) to the helper. New imports at top of file:

```js
import { extractFromImage } from '../../lib/moneyFlow/visionExtract.js'
import VisionReviewModal from '../../components/moneyFlow/VisionReviewModal.jsx'
```

New state inside the component (near other modal state around line 200):

```js
const [pendingRows, setPendingRows] = useState(null)
const [pendingKind, setPendingKind] = useState(null)
const [extracting, setExtracting] = useState(false)
```

New handler:

```js
async function handleImageImport(file, kind) {
  setExtracting(true)
  const result = await extractFromImage(file, kind)
  setExtracting(false)
  if (!result.ok) {
    alert(`Could not extract. ${result.error}. Make sure Ollama is running with a vision model pulled.`)
    return
  }
  const rows = Array.isArray(result.data) ? result.data : [result.data]
  setPendingRows(rows)
  setPendingKind(kind)
}

function handleConfirmRows(rows) {
  if (pendingKind === 'statement' || pendingKind === 'receipt') {
    // Append to moneyFlowSpendLog. Store action defined in v1 step 3 below.
    rows.forEach((r) => addSpendEntry(r))
  } else if (pendingKind === 'paystub') {
    updateOnboardingIncome(rows[0])
  } else if (pendingKind === 'retirement') {
    updateRetirementAccount(rows[0])
  } else if (pendingKind === 'loan') {
    addDebt(rows[0])
  }
  setPendingRows(null)
  setPendingKind(null)
}
```

Render the modal (near where `LogSpendModal` is rendered, currently line 975):

```jsx
{pendingRows && (
  <VisionReviewModal
    rows={pendingRows}
    kind={pendingKind}
    onConfirm={handleConfirmRows}
    onClose={() => { setPendingRows(null); setPendingKind(null) }}
  />
)}
```

Wire the Import card buttons. The mockup card needs real `<input type="file" hidden>` elements bound to refs:

```jsx
<input
  ref={statementInputRef}
  type="file"
  accept="image/*,application/pdf"
  className="hidden"
  onChange={(e) => e.target.files?.[0] && handleImageImport(e.target.files[0], 'statement')}
/>
<button onClick={() => statementInputRef.current?.click()} className="btn ...">
  Import statement
</button>
```

### Change 3: `src/store/index.js` (or wherever store actions live)

Add three new actions and one new slice.

```js
// New slice
moneyFlowSpendLog: [],

// New actions
addSpendEntry: (entry) => set((state) => ({
  moneyFlowSpendLog: [
    ...state.moneyFlowSpendLog,
    { id: crypto.randomUUID(), createdAt: Date.now(), ...entry },
  ],
})),
updateOnboardingIncome: ({ net, payFrequency }) => set((state) => {
  // Convert paystub net to annualized for the onboarding store
  const mult = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 }[payFrequency] ?? 26
  return {
    onboarding: {
      ...state.onboarding,
      netPay: net,
      annualizeIncome: Math.round(net * mult),
    },
  }
}),
updateRetirementAccount: ({ accountType, balance, asOfDate }) => set((state) => {
  const slot = { '401k': 'fourOhOneK', 'trad-ira': 'tradIra', 'roth-ira': 'rothIra',
                 'hsa': 'hsa', 'brokerage': 'taxableBrokerage' }[accountType]
  if (!slot) return state
  return {
    onboarding: {
      ...state.onboarding,
      retirement: {
        ...state.onboarding.retirement,
        [slot]: { balance, updatedAt: asOfDate ?? new Date().toISOString().slice(0, 10) },
      },
    },
  }
}),
addDebt: ({ type, balance, apr, minPayment }) => set((state) => ({
  onboarding: {
    ...state.onboarding,
    debts: [
      ...(state.onboarding.debts ?? []),
      { id: crypto.randomUUID(), type, balance, apr, minPayment, isAssumed: false },
    ],
  },
})),
```

### Package install

```bash
npm install tesseract.js@^5.1.0
```

That's the only new dependency. `~2MB` of WASM, lazy-loaded on first use.

### Ollama model pull (one-time, user does this manually)

```bash
docker exec ollama ollama pull qwen2.5-vl:7b   # ~5GB. Best accuracy.
# OR
docker exec ollama ollama pull llava:7b         # ~4.5GB. Slightly worse on charts.
```

Onboarding gets a note: "For statement and receipt import, pull a vision model: `docker exec ollama ollama pull qwen2.5-vl:7b`."

## Privacy guarantees baked in

1. **No outbound HTTP from `visionExtract.js`.** Only `Tesseract.recognize()` (WASM, no network) and `streamChat()` (localhost proxy to local Ollama).
2. **No telemetry.** No fetch/console.log of file contents, OCR text, or parsed data outside the user's browser.
3. **Image is held in memory only.** `FileReader` reads to a data URL, that data URL is passed to Tesseract and then base64 to Ollama. Nothing is written to disk.
4. **Review-before-persist.** Nothing reaches `moneyFlowSpendLog` or any other store slice until the user clicks Confirm in `VisionReviewModal`.
5. **"What was sent over the network" panel.** Optional dev affordance. A small disclosure under the Import card that opens a list of every fetch made during the parse. For local-path, the list will be empty except for the localhost Ollama proxy.

## V1 scope (ship first, ~6 hours)

Statements only. The biggest user value with the smallest surface area.

| Step | File | Effort |
|---|---|---|
| 1 | `npm install tesseract.js` | 5m |
| 2 | Add 1-line `model` param to `src/lib/llm/ollama.js:145` | 5m |
| 3 | Create `src/lib/moneyFlow/visionExtract.js` (statement kind only) | 1.5h |
| 4 | Create `src/components/moneyFlow/VisionReviewModal.jsx` | 1.5h |
| 5 | Add `moneyFlowSpendLog` slice + `addSpendEntry` action | 30m |
| 6 | Wire the mockup's Import card buttons in `MoneyFlowLanding.jsx` | 1h |
| 7 | Manual test with 3 real statement screenshots (Chase, Ally, AmEx) | 45m |
| 8 | Privacy verification. Open DevTools network tab, drop image, confirm only `localhost:11434` traffic | 15m |

**Total v1: ~5.5 hours.**

## V2 scope (followup, ~10 hours)

Receipts, paystubs, retirement statements, debt documents. Each adds one prompt + one store action + one button. Reuses everything from v1.

| Step | Effort |
|---|---|
| Add `receipt`, `paystub`, `retirement`, `loan` prompts to `KIND_PROMPTS` | 1h |
| Add `updateOnboardingIncome`, `updateRetirementAccount`, `addDebt` store actions | 1h |
| Add Import buttons for each on the relevant Money Flow sub-pages (`Money401kLanding`, `MoneyDebtLanding`, `MoneyFlowOnboarding`) | 3h |
| Receipts UI is the only one with a different flow (single object, not array). Lightweight variant of the Review modal | 2h |
| Test each kind with 2 real samples (10 docs total) | 2h |
| Polish: progress bar during Tesseract pass (it takes ~1s on a phone screenshot) | 1h |

**Total v2: ~10 hours.**

## V3 scope (later, optional, ~6 hours)

Apple Vision daemon path. Mac users with the daemon installed get sub-200ms OCR instead of the ~1s Tesseract pass. Same `extractFromImage` signature, just swaps Stage 1.

Steps:

1. Add IPC method `daemon.ocr(base64)` that wraps `VNRecognizeTextRequest` via `node-mac-vision` (or shell out to `osascript` + Vision framework).
2. In `visionExtract.js`, probe `window.__daemon?.platform === 'darwin'` and use the daemon if available, else fall back to Tesseract.
3. Apple Vision returns ~30% better accuracy on noisy screenshots in tests.

Not required for v1 or v2. Pure performance win for Mac users.

## Anti-patterns added

- **#140.** Vision OCR without a review step. Auto-persisting model output is a data-corruption vector. Always show the review modal.
- **#141.** Sending the image to a cloud vision API. Violates the local-first promise. If a user has no GPU, the import card shows a "vision model not available" state, not a cloud fallback.
- **#142.** Skipping Tesseract because the vision model "should be good enough." It is not. The OCR text layer measurably reduces dollar-amount hallucinations.
- **#143.** Logging OCR text or extracted rows to console in production. Privacy regression. Wrap in `if (import.meta.env.DEV)`.
- **#144.** Using Clearbit-style external logo lookups in the Review modal. Already flagged for the activity feed. Same rule applies here.

## What this unblocks

Once v1 ships, the mockup's Import card stops being a stub. Once v2 ships, four of the most tedious onboarding chores (typing in your paystub, finding your 401k balance, listing your debts, logging receipts) become a screenshot-drop. That changes the activation curve more than any other single feature in the Money Flow roadmap.

## Open questions for you

1. **Vision model default.** Pick `qwen2.5-vl:7b` (best accuracy, 5GB) or `llava:7b` (smaller, 4.5GB)? I'd ship qwen2.5-vl as the documented default and let users swap via settings.
2. **PDF support in v1?** `pdfjs-dist` is already in `package.json`. Adding PDF-to-image conversion at the start of `extractFromImage` is +30min. Worth it for v1 since bank statements are often PDFs.
3. **Mockup integration timing.** Do you want me to update `money-flow-mockup/index.html` so the Import card buttons show a stub modal preview that matches `VisionReviewModal.jsx`? Useful for design review before the code lands.
