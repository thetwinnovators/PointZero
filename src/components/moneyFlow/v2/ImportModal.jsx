// src/components/moneyFlow/v2/ImportModal.jsx
//
// Statement / receipt import flow (dashboard + Transactions). REAL extraction:
// Tesseract OCR + local Ollama vision via visionExtract (redesign fix #5 — no
// more setTimeout theater, no hardcoded rows). Steps: upload → working (OCR →
// AI parse, live progress) → review (edit every extracted row) → saved.
// On confirm, rows persist through the store: spend entries via addSpendEntry
// (provenance 'ocr_import') and recurring rows via addMoneyFlowBill
// (provenance 'ocr_import'). Failures are explicit — Ollama down or the vision
// model missing shows the exact model to pull, never fake data.

import { useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Upload, ScanLine, Loader2, Check, ArrowRight, AlertTriangle, RotateCcw } from 'lucide-react'
import MoneyModal from './MoneyModal.jsx'
import Dropdown from './Dropdown.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'
import { extractFromFile, VISION_INSTALL_HINT, PDF_MAX_PAGES } from '../../../lib/moneyFlow/visionExtract.js'
import { useStoreActions, useStoreSelector } from '../../../store/useStore.js'

const CATEGORY_OPTIONS = [
  'Groceries', 'Dining', 'Transport', 'Shopping', 'Internet', 'Utilities',
  'Health', 'Entertainment', 'Subscriptions', 'Housing', 'Income', 'Transfer', 'Other',
].map((c) => ({ value: c, label: c }))

// Vision-model categories → app categories.
const MODEL_CAT = {
  food: 'Groceries',
  transport: 'Transport',
  shopping: 'Shopping',
  bills: 'Utilities',
  income: 'Income',
  other: 'Other',
}

// Merchants that read as recurring bills/subscriptions — pre-checks the
// "recurring" toggle on the review row (user can always flip it).
const BILLISH = /netflix|spotify|hulu|disney|hbo|max\b|paramount|peacock|youtube prem|apple (tv|music|one)|icloud|google (one|storage)|dropbox|onedrive|chatgpt|openai|claude|anthropic|midjourney|copilot|insurance|internet|comcast|xfinity|spectrum|verizon|t-mobile|at&t|electric|water|gas co|utility|utilities|rent\b|mortgage|gym|fitness|planet fit|peloton|subscription/i

const todayISO = () => new Date().toISOString().slice(0, 10)

function toISODate(v) {
  if (!v) return ''
  const s = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10)
}

/** Vision output (object | array) → editable review rows. */
function normalizeRows(data, kind) {
  // Models occasionally wrap the array despite the prompt: {transactions:[…]}.
  const unwrapped = !Array.isArray(data) && data && typeof data === 'object'
    ? (Array.isArray(data.transactions) ? data.transactions
      : Array.isArray(data.items) ? data.items
        : Array.isArray(data.rows) ? data.rows : data)
    : data
  const arr = kind === 'receipt'
    ? [unwrapped].flat()
    : (Array.isArray(unwrapped) ? unwrapped : [unwrapped])
  const counts = {}
  for (const x of arr) {
    const key = String(x?.merchant || '').trim().toLowerCase()
    if (key) counts[key] = (counts[key] || 0) + 1
  }
  return arr
    .filter((x) => x && typeof x === 'object' && (x.merchant || x.amount != null))
    .map((x, i) => {
      const amt = Number(x.amount)
      const merchant = String(x.merchant || '').trim() || 'Unknown merchant'
      const key = merchant.toLowerCase()
      return {
        id: `row_${i}`,
        date: toISODate(x.date) || todayISO(),
        merchant,
        amount: Number.isFinite(amt) ? amt : 0, // vision convention: negative = debit
        category: MODEL_CAT[String(x.category || '').toLowerCase()] || 'Other',
        confidence: Number.isFinite(Number(x.confidence)) ? Math.max(0, Math.min(1, Number(x.confidence))) : 0.5,
        include: Number.isFinite(amt) && amt !== 0,
        asBill: Number.isFinite(amt) && amt < 0 && (BILLISH.test(merchant) || (counts[key] || 0) >= 2),
      }
    })
}

const ERROR_TITLES = {
  'ollama-unavailable': 'Ollama is not reachable',
  'vision-model-missing': 'No vision model installed',
  'parse-failed': 'Could not parse the reply',
  'pdf-failed': 'Could not read the PDF',
  'empty': 'Nothing extractable found',
}

export default function ImportModal({ mode = 'statement', onClose }) {
  const navigate = useNavigate()
  const location = useLocation()
  const isReceipt = mode === 'receipt'
  const [step, setStep] = useState('upload') // 'upload' | 'working' | 'review' | 'saved' | 'error'
  const [progress, setProgress] = useState(null) // { stage, pct?, page?, pages? }
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null) // { error, detail, raw? }
  const [savedCounts, setSavedCounts] = useState({ txns: 0, bills: 0 })
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef(null)
  const busyRef = useRef(false)

  const { addSpendEntry, addMoneyFlowBill } = useStoreActions()
  const billsMap = useStoreSelector((s) => s.moneyFlowBills) || {}

  const startExtract = async (file) => {
    if (!file || busyRef.current) return
    busyRef.current = true
    setStep('working')
    setProgress({ stage: 'probe' })
    try {
      const res = await extractFromFile(file, isReceipt ? 'receipt' : 'statement', {
        onProgress: (p) => setProgress(p),
      })
      if (!res.ok) {
        setError(res)
        setStep('error')
        return
      }
      const next = normalizeRows(res.data, isReceipt ? 'receipt' : 'statement')
      if (!next.length) {
        setError({ error: 'empty', detail: 'The model read the file but found no transactions in it.', raw: res.raw })
        setStep('error')
        return
      }
      setRows(next)
      setStep('review')
    } catch (err) {
      setError({ error: 'ollama-unavailable', detail: err?.message || 'Unexpected extraction failure.' })
      setStep('error')
    } finally {
      busyRef.current = false
    }
  }

  const onFiles = (files) => {
    const file = files?.[0]
    if (file) startExtract(file)
  }

  const patchRow = (id, patch) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const included = rows.filter((r) => r.include && Number.isFinite(Number(r.amount)) && Number(r.amount) !== 0)

  const confirmSave = () => {
    if (!included.length) return
    const existingBillLabels = new Set(
      Object.values(billsMap).map((b) => String(b.label || '').trim().toLowerCase()),
    )
    let billCount = 0
    for (const r of included) {
      const amt = Number(r.amount) || 0
      // Vision: negative = debit. Spend log: + = money out; income entries are
      // typed and negative so spend aggregations skip them.
      addSpendEntry({
        date: r.date || todayISO(),
        merchant: r.merchant,
        category: r.category,
        amount: -amt,
        type: amt > 0 ? 'income' : 'expense',
        confidence: r.confidence,
        provenance: 'ocr_import',
        _source: 'ocr_import',
      })
      if (r.asBill && amt < 0) {
        const label = r.merchant.trim().toLowerCase()
        if (!existingBillLabels.has(label)) {
          existingBillLabels.add(label)
          const abs = Math.abs(amt)
          addMoneyFlowBill({
            label: r.merchant,
            amount_cents: Math.round(abs * 100),
            dueDay: Number(String(r.date || '').slice(8, 10)) || 1,
            kind: r.category === 'Subscriptions' || abs < 35 ? 'subscription' : 'bill',
            fixed: true,
            provenance: 'ocr_import',
          })
          billCount += 1
        }
      }
    }
    setSavedCounts({ txns: included.length, bills: billCount })
    setStep('saved')
  }

  const seeTransactions = () => {
    onClose?.()
    navigate('/money-flow/transactions', { state: { imported: savedCounts.txns } })
  }
  const alreadyOnTransactions = location.pathname.startsWith('/money-flow/transactions')

  const progressLine = (() => {
    if (!progress) return 'Warming up…'
    const pageBit = progress.pages > 1 ? ` (page ${progress.page} of ${progress.pages})` : ''
    if (progress.stage === 'probe') return 'Checking the local vision model…'
    if (progress.stage === 'render') return `Rendering PDF page ${progress.page} of ${progress.pages}…`
    if (progress.stage === 'ocr') return `Reading text (OCR)${pageBit} — ${Math.round((progress.pct || 0) * 100)}%`
    if (progress.stage === 'ai') return `AI parse${pageBit}${progress.chars ? ` — ${progress.chars} chars` : '…'}`
    return 'Working…'
  })()
  const ocrPct = progress?.stage === 'ocr' ? Math.round((progress.pct || 0) * 100) : progress?.stage === 'ai' ? 100 : 0

  return (
    <MoneyModal open onClose={onClose} title={isReceipt ? 'Scan receipt' : 'Import statement'} maxWidth={step === 'review' ? 'max-w-2xl' : 'max-w-lg'}>
      {step === 'upload' ? (
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => onFiles(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); onFiles(e.dataTransfer?.files) }}
            className={`flex w-full flex-col items-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
              dragOver
                ? 'border-[#d946ef] bg-[rgba(217,70,239,0.16)]'
                : 'border-[rgba(217,70,239,0.45)] bg-[rgba(217,70,239,0.08)] hover:bg-[rgba(217,70,239,0.12)]'
            }`}
          >
            {isReceipt ? <ScanLine size={22} className="text-[#d946ef]" /> : <Upload size={22} className="text-[#d946ef]" />}
            <span className="mt-2 text-sm text-[rgba(255,255,255,0.85)]">
              {isReceipt ? 'Drop a receipt image, or click to choose' : 'Drop a bank or card statement, or click to choose'}
            </span>
            <span className="meta-text mt-1">
              JPG · PNG · WebP · PDF{isReceipt ? '' : ` (first ${PDF_MAX_PAGES} pages)`} · OCR + local vision model — nothing leaves your machine
            </span>
          </button>
          <p className="meta-text mt-3">
            I&apos;ll read it with on-device OCR and the local vision model, then you review and edit every row before anything is saved.
          </p>
        </div>
      ) : null}

      {step === 'working' ? (
        <div className="flex flex-col items-center py-10 text-center">
          <Loader2 size={26} className="animate-spin text-[#d946ef]" />
          <p className="mt-3 text-sm text-white">Reading your {isReceipt ? 'receipt' : 'statement'}…</p>
          <p className="meta-text mt-1">{progressLine}</p>
          <div className="mt-4 h-1.5 w-56 overflow-hidden rounded-full bg-[rgba(255,255,255,0.08)]">
            <div
              className="h-full rounded-full bg-[#d946ef] transition-all duration-300"
              style={{ width: `${progress?.stage === 'ai' ? 100 : ocrPct}%`, opacity: progress?.stage === 'ai' ? 0.5 : 1 }}
            />
          </div>
          {progress?.stage === 'ai' ? <p className="meta-text mt-2">The vision model is slower than OCR — hang tight.</p> : null}
        </div>
      ) : null}

      {step === 'error' ? (
        <div>
          <div className="flex items-start gap-3 rounded-xl border border-[rgba(193,74,92,0.4)] bg-[rgba(193,74,92,0.1)] px-4 py-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[#e8798c]" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">{ERROR_TITLES[error?.error] || 'Extraction failed'}</p>
              <p className="mt-1 text-sm text-[rgba(255,255,255,0.75)]">{error?.detail || 'Something went wrong reading the file.'}</p>
              {error?.error === 'vision-model-missing' ? (
                <p className="money mt-2 rounded-md bg-[rgba(0,0,0,0.3)] px-2 py-1 text-xs text-[rgba(255,255,255,0.7)]">{VISION_INSTALL_HINT}</p>
              ) : null}
              {error?.raw ? (
                <details className="mt-2">
                  <summary className="meta-text cursor-pointer">Show the raw model reply</summary>
                  <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded-md bg-[rgba(0,0,0,0.3)] p-2 text-[11px] text-[rgba(255,255,255,0.6)]">{String(error.raw).slice(0, 2000)}</pre>
                </details>
              ) : null}
            </div>
          </div>
          <p className="meta-text mt-3">Nothing was saved. No sample rows are shown in place of real data.</p>
          <div className="mt-4 flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-[rgba(255,255,255,0.12)] px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:text-white">
              Close
            </button>
            <button type="button" onClick={() => { setError(null); setStep('upload') }} className="btn-magenta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium">
              <RotateCcw size={14} /> Try again
            </button>
          </div>
        </div>
      ) : null}

      {step === 'review' ? (
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-white">
              Found {rows.length} transaction{rows.length === 1 ? '' : 's'} — review before saving
            </p>
            <p className="meta-text">Uncheck anything wrong</p>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-[rgba(255,255,255,0.08)]">
            {rows.map((r, i) => (
              <div key={r.id} className={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${i % 2 === 1 ? 'bg-[rgba(255,255,255,0.03)]' : ''}`}>
                <input
                  type="checkbox"
                  checked={r.include}
                  onChange={(e) => patchRow(r.id, { include: e.target.checked })}
                  aria-label={`Include ${r.merchant}`}
                  className="h-4 w-4 shrink-0 accent-[#d946ef]"
                />
                <input
                  type="date"
                  value={r.date}
                  onChange={(e) => patchRow(r.id, { date: e.target.value })}
                  className="glass-input w-[8.6rem] shrink-0 text-xs"
                />
                <input
                  type="text"
                  value={r.merchant}
                  onChange={(e) => patchRow(r.id, { merchant: e.target.value })}
                  className="glass-input min-w-[110px] flex-1 text-sm"
                />
                <div className="w-32 shrink-0">
                  <Dropdown options={CATEGORY_OPTIONS} value={r.category} onChange={(v) => patchRow(r.id, { category: v })} />
                </div>
                <input
                  inputMode="decimal"
                  value={String(r.amount)}
                  onChange={(e) => {
                    // Keep the raw string while typing (so "-", "3." work);
                    // every consumer parses with Number() at use time.
                    const raw = e.target.value.replace(/[$,\s]/g, '')
                    if (/^-?\d*\.?\d*$/.test(raw)) patchRow(r.id, { amount: raw })
                  }}
                  aria-label="Amount (negative = money out)"
                  className={`glass-input money w-24 shrink-0 text-right text-sm ${Number(r.amount) > 0 ? 'text-[#5eead4]' : ''}`}
                />
                <button
                  type="button"
                  onClick={() => patchRow(r.id, { asBill: !r.asBill })}
                  disabled={!(Number(r.amount) < 0)}
                  title="Also save as a recurring bill/subscription"
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
                    r.asBill ? 'bg-[rgba(167,139,250,0.2)] text-[#c4b5fd]' : 'bg-[rgba(255,255,255,0.06)] text-[rgba(255,255,255,0.45)]'
                  }`}
                >
                  recurring
                </button>
                {r.confidence < 0.6 ? (
                  <span className="shrink-0 rounded-full bg-[rgba(251,191,36,0.14)] px-2 py-0.5 text-[11px] text-[#fbbf24]" title={`Model confidence ${Math.round(r.confidence * 100)}% — double-check this row`}>
                    check
                  </span>
                ) : null}
              </div>
            ))}
          </div>
          <p className="meta-text mt-2">
            Negative amount = money out. Rows marked <span className="text-[#c4b5fd]">recurring</span> also save to Bills + Subscriptions.
          </p>
          <div className="mt-4 flex items-center justify-between gap-2">
            <p className="meta-text">
              {included.length} selected · net {fmtDollarFull(included.reduce((s, r) => s + (Number(r.amount) || 0), 0))}
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => { setRows([]); setStep('upload') }} className="rounded-lg border border-[rgba(255,255,255,0.12)] px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:text-white">
                Start over
              </button>
              <button
                type="button"
                onClick={confirmSave}
                disabled={!included.length}
                className="btn-magenta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Check size={15} /> Save {included.length} transaction{included.length === 1 ? '' : 's'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {step === 'saved' ? (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[rgba(45,212,191,0.16)]">
              <Check size={15} className="text-[#2dd4bf]" />
            </span>
            <div>
              <p className="text-sm font-medium text-white">
                Saved {savedCounts.txns} transaction{savedCounts.txns === 1 ? '' : 's'}
                {savedCounts.bills ? ` · ${savedCounts.bills} recurring bill${savedCounts.bills === 1 ? '' : 's'}` : ''}
              </p>
              <p className="meta-text">Stored with provenance &quot;ocr_import&quot; — edit or delete them any time.</p>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-[rgba(255,255,255,0.12)] px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:text-white">
              Close
            </button>
            {!alreadyOnTransactions ? (
              <button type="button" onClick={seeTransactions} className="btn-magenta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium">
                See transactions <ArrowRight size={15} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </MoneyModal>
  )
}
