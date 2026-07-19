// src/components/moneyFlow/v2/AccountDetailModal.jsx
//
// Detail view for an account card (Money Flow Accounts). Shows the balance,
// institution/type/mask, and recent transactions for the account. For a linked
// (Plaid) account it offers Unlink — which removes the whole bank item (all its
// accounts) via the worker, with a confirmation step.

import { useState } from 'react'
import { Loader2, Unlink } from 'lucide-react'
import MoneyModal from './MoneyModal.jsx'
import MoneyAmount from './MoneyAmount.jsx'
import { getPlaidTransactions, removePlaidItem } from '../../../lib/money/plaidClient.js'
import { fmtSignedDollar } from '../../../lib/money/format.js'

export default function AccountDetailModal({ account, onClose, onRemoved, onDeleteManual }) {
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [err, setErr] = useState(null)

  const p = account?.plaid // raw Plaid account (account_id, item_id, type, subtype, mask, current, …)
  const txns = p ? getPlaidTransactions().filter((t) => t.account_id === p.account_id).slice(0, 6) : []

  const reset = () => { setConfirm(false); setErr(null); setBusy(false) }
  const close = () => { reset(); onClose?.() }

  const unlink = async () => {
    if (!p?.item_id) return
    setErr(null)
    setBusy(true)
    try {
      await removePlaidItem(p.item_id)
      onRemoved?.(p.item_id)
      close()
    } catch (e) {
      setErr(String(e?.message || e))
      setBusy(false)
    }
  }

  return (
    <MoneyModal open={Boolean(account)} onClose={close} title={account?.label || 'Account'}>
      {account ? (
        <div className="space-y-5">
          <div>
            <MoneyAmount value={Math.abs(account.value)} full size="xl" />
            <p className="meta-text mt-1">{account.sub}</p>
            {(account.value || 0) < 0 ? <p className="meta-text mt-0.5 text-[#f3a4af]">Counts as debt against net worth.</p> : null}
          </div>

          {p ? (
            <div>
              <p className="meta-text mb-1.5">Recent transactions</p>
              {txns.length ? (
                <div className="divide-y divide-[rgba(255,255,255,0.06)] rounded-lg border border-[rgba(255,255,255,0.08)]">
                  {txns.map((t) => (
                    <div key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <span className="money w-20 shrink-0 text-xs text-[rgba(255,255,255,0.45)]">{t.date}</span>
                      <span className="flex-1 truncate text-white">{t.name}</span>
                      <span className="money shrink-0 text-[rgba(255,255,255,0.85)]">{fmtSignedDollar(-t.amount)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="meta-text">No recent transactions on this account.</p>
              )}
            </div>
          ) : null}

          {p?.item_id ? (
            <div className="border-t border-[rgba(255,255,255,0.08)] pt-4">
              {!confirm ? (
                <button
                  type="button"
                  onClick={() => setConfirm(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(158,42,59,0.5)] px-3 py-1.5 text-sm font-medium text-[#f3a4af] transition-colors hover:bg-[rgba(158,42,59,0.15)]"
                >
                  <Unlink size={14} /> Unlink {p.institution || 'this bank'}
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-[rgba(255,255,255,0.8)]">
                    Unlink <strong>{p.institution || 'this bank'}</strong>? This removes <strong>all</strong> of its accounts and their transactions from Money Flow.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={unlink}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#9e2a3b] px-3 py-1.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <Unlink size={14} />} Yes, unlink
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirm(false)}
                      disabled={busy}
                      className="rounded-lg border border-[rgba(255,255,255,0.15)] px-3 py-1.5 text-sm text-white/80 transition-colors hover:bg-white/5 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                  {err ? <p className="text-xs text-rose-400">{err}</p> : null}
                </div>
              )}
            </div>
          ) : null}

          {!p && account.manualId && onDeleteManual ? (
            <div className="border-t border-[rgba(255,255,255,0.08)] pt-4">
              <button
                type="button"
                onClick={() => onDeleteManual(account.manualId)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(158,42,59,0.5)] px-3 py-1.5 text-sm font-medium text-[#f3a4af] transition-colors hover:bg-[rgba(158,42,59,0.15)]"
              >
                <Unlink size={14} /> Remove this account
              </button>
              <p className="meta-text mt-2">Manually added — removing it only deletes this entry, nothing at your bank.</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </MoneyModal>
  )
}
