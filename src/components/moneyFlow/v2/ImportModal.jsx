// src/components/moneyFlow/v2/ImportModal.jsx
//
// Statement / receipt import flow launched from the dashboard. Three steps:
// upload → extracting → done (review extracted items). On done, a "See
// transactions" CTA routes to the Transactions screen. Mock extraction for now
// (on-device parsing lands with the data layer); the UX + handoff are real.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Upload, ScanLine, Loader2, Check, ArrowRight } from 'lucide-react'
import MoneyModal from './MoneyModal.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'

const EXTRACTED = [
  { merchant: 'Payroll deposit', amount: 2400, category: 'Income', date: 'May 1' },
  { merchant: 'Whole Foods', amount: -84.2, category: 'Groceries', date: 'May 3' },
  { merchant: 'Shell', amount: -52.1, category: 'Transit', date: 'May 4' },
  { merchant: 'Netflix', amount: -15.49, category: 'Subscriptions', date: 'May 5' },
  { merchant: 'Sweetgreen', amount: -18.75, category: 'Dining', date: 'May 6' },
]

export default function ImportModal({ mode = 'statement', onClose }) {
  const navigate = useNavigate()
  const [step, setStep] = useState('upload') // 'upload' | 'extracting' | 'done'
  const isReceipt = mode === 'receipt'

  const startExtract = () => {
    setStep('extracting')
    // Simulate on-device parsing; replaced by the real extractor with the data layer.
    setTimeout(() => setStep('done'), 1100)
  }
  const seeTransactions = () => {
    onClose?.()
    navigate('/money-flow/transactions', { state: { imported: EXTRACTED.length } })
  }

  return (
    <MoneyModal open onClose={onClose} title={isReceipt ? 'Scan receipt' : 'Import statement'}>
      {step === 'upload' ? (
        <div>
          <button
            type="button"
            onClick={startExtract}
            className="flex w-full flex-col items-center rounded-xl border border-dashed border-[rgba(217,70,239,0.45)] bg-[rgba(217,70,239,0.08)] px-6 py-10 text-center transition-colors hover:bg-[rgba(217,70,239,0.12)]"
          >
            {isReceipt ? <ScanLine size={22} className="text-[#d946ef]" /> : <Upload size={22} className="text-[#d946ef]" />}
            <span className="mt-2 text-sm text-[rgba(255,255,255,0.85)]">
              {isReceipt ? 'Take a photo or drop a receipt image' : 'Drop a bank or card statement, or click to choose'}
            </span>
            <span className="meta-text mt-1">
              {isReceipt ? 'JPG · PNG · HEIC' : 'PDF · CSV · QBO'} · processed on-device, nothing leaves your machine
            </span>
          </button>
          <p className="meta-text mt-3">I&apos;ll read it, extract each transaction, and let you review before anything is saved.</p>
        </div>
      ) : null}

      {step === 'extracting' ? (
        <div className="flex flex-col items-center py-10 text-center">
          <Loader2 size={26} className="animate-spin text-[#d946ef]" />
          <p className="mt-3 text-sm text-white">Reading your {isReceipt ? 'receipt' : 'statement'}…</p>
          <p className="meta-text mt-1">Extracting transactions and guessing categories.</p>
        </div>
      ) : null}

      {step === 'done' ? (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[rgba(45,212,191,0.16)]">
              <Check size={15} className="text-[#2dd4bf]" />
            </span>
            <p className="text-sm font-medium text-white">Found {EXTRACTED.length} transactions</p>
          </div>
          <div className="max-h-60 overflow-y-auto rounded-xl border border-[rgba(255,255,255,0.08)]">
            {EXTRACTED.map((t, i) => (
              <div
                key={`${t.merchant}-${i}`}
                className={`flex items-center justify-between gap-3 px-4 py-2.5 ${i % 2 === 1 ? 'bg-[rgba(255,255,255,0.03)]' : ''}`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-white">{t.merchant}</p>
                  <p className="meta-text">{t.date} · {t.category}</p>
                </div>
                <span className={`money shrink-0 text-sm ${t.amount < 0 ? 'text-white' : 'text-[#5eead4]'}`}>
                  {t.amount < 0 ? '' : '+'}
                  {fmtDollarFull(t.amount)}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[rgba(255,255,255,0.12)] px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:text-white"
            >
              Close
            </button>
            <button type="button" onClick={seeTransactions} className="btn-magenta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium">
              See transactions <ArrowRight size={15} />
            </button>
          </div>
        </div>
      ) : null}
    </MoneyModal>
  )
}
