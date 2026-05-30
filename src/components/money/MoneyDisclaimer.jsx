// Money Flow — Compliance Disclaimer
// Non-dismissable. Renders in sticky full-bar mode for the first 30 days after
// first use, then collapses to a condensed one-liner once the user is familiar.
//
// localStorage key: 'flow_money_first_use' — stores timestamp (ms) of first render.

import { useState } from 'react'

const STORAGE_KEY = 'flow_money_first_use'
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

const FULL_TEXT =
  'ⓘ Money Flow provides educational information and tools only. It is not investment, tax, legal, or financial advice. For decisions specific to your situation, consult a licensed professional. Past performance does not guarantee future results.'

const SHORT_TEXT =
  'ⓘ Money Flow is educational only — not investment, tax, legal, or financial advice.'

// Read localStorage synchronously during initial render — avoids flash on
// post-30-day renders that would otherwise show the full bar for one frame.
function getIsNew() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored || !Number.isFinite(Number(stored))) {
      localStorage.setItem(STORAGE_KEY, String(Date.now()))
      return true
    }
    return (Date.now() - Number(stored)) < THIRTY_DAYS_MS
  } catch {
    return true
  }
}

export default function MoneyDisclaimer() {
  const [isNew] = useState(getIsNew) // lazy initializer — runs once synchronously

  if (isNew) {
    return (
      <div
        className="mt-8 w-full border-t border-[#0f766e]/30 bg-[#042f2e]/40 px-3 py-3 rounded-lg"
        role="note"
        aria-label="Financial disclaimer"
      >
        <p className="text-center text-xs leading-relaxed text-[#99f6e4]/80">
          {FULL_TEXT}
        </p>
      </div>
    )
  }

  return (
    <div
      className="mt-8 px-3 py-2 text-center"
      role="note"
      aria-label="Financial disclaimer"
    >
      <p className="text-[10px] text-white/40">
        {SHORT_TEXT}
      </p>
    </div>
  )
}
