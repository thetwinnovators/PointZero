// src/components/moneyFlow/v2/LinkBankButton.jsx
//
// Opens Plaid Link (their hosted, secure pop-up) to connect a bank. On success
// it exchanges the public_token through our worker and triggers a sync, then
// calls onLinked(). Always visible — shows a setup tooltip when not configured.

import { useState, useCallback } from 'react'
import { Landmark, Loader2, Info } from 'lucide-react'
import { createLinkToken, exchangePublicToken, isPlaidConfigured } from '../../../lib/money/plaidClient.js'

const PLAID_SCRIPT = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'

function loadPlaid() {
  return new Promise((resolve, reject) => {
    if (window.Plaid) return resolve(window.Plaid)
    let s = document.querySelector('script[data-plaid-link]')
    if (s) {
      s.addEventListener('load', () => resolve(window.Plaid))
      s.addEventListener('error', () => reject(new Error('Failed to load Plaid Link')))
      return
    }
    s = document.createElement('script')
    s.src = PLAID_SCRIPT
    s.async = true
    s.setAttribute('data-plaid-link', '')
    s.onload = () => resolve(window.Plaid)
    s.onerror = () => reject(new Error('Failed to load Plaid Link'))
    document.head.appendChild(s)
  })
}

function humanErr(e) {
  const m = String(e?.message || e)
  if (m.includes('not configured')) return 'Bank linking isn’t configured.'
  return m
}

export default function LinkBankButton({ onLinked, countryCodes = ['US'], label = 'Link a bank' }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  const open = useCallback(async () => {
    setErr(null)
    setBusy(true)
    try {
      const Plaid = await loadPlaid()
      const token = await createLinkToken(countryCodes)
      const handler = Plaid.create({
        token,
        onSuccess: async (publicToken) => {
          try {
            const r = await exchangePublicToken(publicToken)
            onLinked?.(r)
          } catch (e) {
            setErr(humanErr(e))
          } finally {
            setBusy(false)
          }
        },
        onExit: (e) => {
          setBusy(false)
          if (e && e.error_code) setErr(e.display_message || e.error_message || null)
        },
      })
      handler.open()
    } catch (e) {
      setErr(humanErr(e))
      setBusy(false)
    }
  }, [countryCodes, onLinked])

  if (!isPlaidConfigured()) {
    return (
      <div className="relative inline-flex flex-col items-end gap-1 group">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(45,212,191,0.25)] bg-[rgba(45,212,191,0.07)] px-3 py-1.5 text-sm font-medium text-white/50 cursor-default"
          tabIndex={-1}
        >
          <Landmark size={15} />
          {label}
        </button>
        <div className="absolute top-full right-0 mt-1.5 hidden group-hover:flex z-50 w-64 flex-col gap-1.5 rounded-lg border border-white/[0.10] bg-[#1a1a2e] p-3 shadow-xl text-left">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-teal-400/80">
            <Info size={11} /> Plaid not configured
          </div>
          <p className="text-[12px] text-white/55 leading-relaxed">
            To link a real bank account, add your Plaid credentials to{' '}
            <code className="font-mono text-white/70">~/.flowagent/plaid.json</code>:
          </p>
          <pre className="text-[11px] font-mono text-white/40 bg-black/30 rounded px-2 py-1.5 leading-relaxed">{`{
  "clientId": "...",
  "secret": "...",
  "env": "sandbox"
}`}</pre>
        </div>
      </div>
    )
  }

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button aria-label="Open"
        type="button"
        onClick={open}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(45,212,191,0.4)] bg-[rgba(45,212,191,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(45,212,191,0.24)] disabled:opacity-50"
      >
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Landmark size={15} />}
        {busy ? 'Connecting…' : label}
      </button>
      {err ? <p className="max-w-[220px] text-right text-xs text-rose-400">{err}</p> : null}
    </div>
  )
}
