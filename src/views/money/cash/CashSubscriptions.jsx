import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'

// ─── Constants ────────────────────────────────────────────────────────────────

const CASH_SUB_NAV = [
  { label: 'Overview',      path: '/money/cash' },
  { label: 'Transactions',  path: '/money/cash/transactions' },
  { label: 'Budgets',       path: '/money/cash/budgets' },
  { label: 'Subscriptions', path: '/money/cash/subscriptions' },
  { label: 'Goals',         path: '/money/cash/goals' },
  { label: 'Accounts',      path: '/money/cash/accounts' },
]

const CADENCE_OPTIONS = [
  { value: 'daily',     label: 'Daily',     multiplier: 365 },
  { value: 'weekly',    label: 'Weekly',    multiplier: 52 },
  { value: 'biweekly',  label: 'Bi-weekly', multiplier: 26 },
  { value: 'monthly',   label: 'Monthly',   multiplier: 12 },
  { value: 'quarterly', label: 'Quarterly', multiplier: 4 },
  { value: 'annual',    label: 'Annual',    multiplier: 1 },
]

const STATUS_OPTIONS = ['active', 'paused', 'cancelled']

const STATUS_STYLES = {
  active:    { background: 'rgba(74,222,128,0.1)',  color: '#4ade80' },
  paused:    { background: 'rgba(45,212,191,0.1)',  color: '#2dd4bf' },
  cancelled: { background: 'rgba(248,113,113,0.1)', color: '#f87171' },
}

// Known merchant cancel guides (static, read-only info only)
const CANCEL_GUIDES = {
  Netflix: `1. Go to netflix.com and sign in.\n2. Click your profile icon → Account.\n3. Scroll to Membership & Billing → Cancel Membership.\n4. Confirm cancellation. Access continues until the end of your billing period.`,
  Spotify: `1. Go to spotify.com/account and sign in.\n2. Click Your plan → Change plan.\n3. Scroll down and click Cancel Premium.\n4. Follow the prompts to confirm. You keep Premium until billing period ends.`,
  'Amazon Prime': `1. Go to amazon.com → Account & Lists → Prime Membership.\n2. Click Manage Membership → End Membership.\n3. Choose when to cancel (immediately or at period end) and confirm.`,
  Hulu: `1. Go to hulu.com → Account → Cancel.\n2. Select a cancellation reason and click Continue.\n3. Confirm cancellation. Access continues to billing period end.`,
  'Disney+': `1. Go to disneyplus.com → Profile → Account.\n2. Click Cancel Subscription.\n3. Confirm. Subscription remains active until billing date.`,
}

const GENERIC_CANCEL_GUIDE = `General steps to cancel a subscription:\n1. Log in to the service's website or app.\n2. Navigate to Account Settings → Subscription or Billing.\n3. Look for a "Cancel" or "Manage Plan" option.\n4. Follow the prompts — look for confirmation emails as proof.\n5. If you can't find the cancel option, contact support directly.\n6. Check your bank statement 30 days later to confirm the charge stopped.`

function getCancelGuide(merchant) {
  const key = Object.keys(CANCEL_GUIDES).find(k =>
    merchant.toLowerCase().includes(k.toLowerCase())
  )
  return key ? CANCEL_GUIDES[key] : GENERIC_CANCEL_GUIDE
}

function cadenceMultiplier(cadence) {
  return CADENCE_OPTIONS.find(c => c.value === cadence)?.multiplier ?? 12
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0)
}

function fmtAnnual(n) {
  if (!n) return '$0/yr'
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}K/yr`
  return `${fmt(n)}/yr`
}

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

function CashSideNav({ active }) {
  const navigate = useNavigate()
  return (
    <aside className="flex-shrink-0 self-start sticky top-6" style={{ width: 148 }}>
      <p className="text-[10px] uppercase tracking-widest px-2 mb-1.5" style={{ color: 'var(--color-text-tertiary)' }}>
        Cash
      </p>
      <div className="flex flex-col gap-0.5">
        {CASH_SUB_NAV.map(item => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className="px-3 py-2 text-xs font-medium rounded-lg text-left transition-all"
            style={
              active === item.path
                ? { background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }
                : { background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid transparent' }
            }
          >
            {item.label}
          </button>
        ))}
      </div>
    </aside>
  )
}

// ─── Cancel guide modal ───────────────────────────────────────────────────────

function CancelGuideModal({ merchant, onClose }) {
  const guide = getCancelGuide(merchant)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
      <div
        className="rounded-xl p-6 max-w-md w-full"
        style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid var(--color-border-subtle)' }}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">
            Cancel Guide — {merchant}
          </h3>
          <button
            onClick={onClose}
            className="text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] text-lg leading-none"
          >
            ×
          </button>
        </div>
        <p className="text-[11px] text-[color:var(--color-text-tertiary)] mb-3 italic">
          Read-only guidance — no action is taken by FlowMap. Always confirm directly with the service.
        </p>
        <pre
          className="text-xs whitespace-pre-wrap leading-relaxed"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          {guide}
        </pre>
        <div className="mt-5 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs rounded-lg"
            style={{ background: 'rgba(255,255,255,0.07)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Add subscription modal ───────────────────────────────────────────────────

function AddSubModal({ onAdd, onClose }) {
  const [form, setForm] = useState({ merchant: '', amount: '', cadence: 'monthly', status: 'active', notes: '' })
  const set = (k, v) => setForm(prev => ({ ...prev, [k]: v }))

  function handleSubmit() {
    if (!form.merchant.trim() || !form.amount) return
    onAdd({ ...form, amount: parseFloat(form.amount) || 0 })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
      <div
        className="rounded-xl p-6 max-w-sm w-full"
        style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid var(--color-border-subtle)' }}
      >
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)] mb-4">Add Subscription</h3>
        {[
          { label: 'Merchant / Service', key: 'merchant', type: 'text', placeholder: 'Netflix' },
          { label: 'Amount ($)', key: 'amount', type: 'number', placeholder: '15.99' },
        ].map(f => (
          <div key={f.key} className="mb-3">
            <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">{f.label}</label>
            <input
              type={f.type}
              value={form[f.key]}
              onChange={e => set(f.key, e.target.value)}
              placeholder={f.placeholder}
              className="w-full text-sm rounded-lg px-3 py-2"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }}
            />
          </div>
        ))}
        <div className="mb-3">
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Cadence</label>
          <select value={form.cadence} onChange={e => set('cadence', e.target.value)}
            className="w-full text-sm rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}>
            {CADENCE_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <div className="mb-4">
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Notes (optional)</label>
          <input type="text" value={form.notes} onChange={e => set('notes', e.target.value)}
            className="w-full text-sm rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }} />
        </div>
        <div className="flex gap-2">
          <button onClick={handleSubmit}
            className="px-4 py-1.5 text-xs font-medium rounded-lg"
            style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}>
            Add
          </button>
          <button onClick={onClose} className="px-3 py-1.5 text-xs rounded-lg"
            style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Auto-scan helper (pure function, no hooks) ───────────────────────────────

function detectSubscriptions(transactions) {
  const merchantBuckets = {}
  Object.values(transactions).forEach(t => {
    if ((Number(t.amount) || 0) >= 0) return
    const key = t.merchant.toLowerCase().trim()
    if (!merchantBuckets[key]) merchantBuckets[key] = { merchant: t.merchant, amounts: [], dates: [] }
    merchantBuckets[key].amounts.push(Math.abs(t.amount))
    merchantBuckets[key].dates.push(t.date)
  })

  const candidates = []
  Object.values(merchantBuckets).forEach(b => {
    if (b.dates.length < 2) return
    const sorted = [...b.amounts].sort((a, c) => a - c)
    const min = sorted[0], max = sorted[sorted.length - 1]
    if (max / min > 1.05) return
    const sortedDates = [...b.dates].sort()
    const gaps = []
    for (let i = 1; i < sortedDates.length; i++) {
      const diff = (new Date(sortedDates[i]) - new Date(sortedDates[i - 1])) / (24 * 60 * 60 * 1000)
      gaps.push(diff)
    }
    const avgGap = gaps.reduce((a, g) => a + g, 0) / gaps.length
    if (avgGap > 400) return
    let cadence = 'monthly'
    if (avgGap < 10)       cadence = 'weekly'
    else if (avgGap < 20)  cadence = 'biweekly'
    else if (avgGap < 50)  cadence = 'monthly'
    else if (avgGap < 100) cadence = 'quarterly'
    else                   cadence = 'annual'
    candidates.push({
      merchant: b.merchant,
      amount: sorted[Math.floor(sorted.length / 2)],
      cadence,
      lastChargeAt: sortedDates[sortedDates.length - 1],
      status: 'active',
    })
  })
  return candidates
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function CashSubscriptions() {
  const subs    = useStoreSelector(s => s.cashSubscriptions)
  const txns    = useStoreSelector(s => s.cashTransactions)
  const actions = useStoreActions()

  const [guideFor,   setGuideFor]   = useState(null)
  const [showAdd,    setShowAdd]    = useState(false)
  const [scanResult, setScanResult] = useState(null)

  const list = useMemo(
    () => Object.values(subs).sort((a, b) => {
      const ac = (Number(a.amount) || 0) * cadenceMultiplier(a.cadence)
      const bc = (Number(b.amount) || 0) * cadenceMultiplier(b.cadence)
      return bc - ac
    }),
    [subs]
  )

  const totalAnnual = useMemo(
    () => list.filter(s => s.status !== 'cancelled')
      .reduce((sum, s) => sum + (Number(s.amount) || 0) * cadenceMultiplier(s.cadence), 0),
    [list]
  )

  function handleScan() {
    const candidates = detectSubscriptions(txns)
    if (candidates.length === 0) { setScanResult({ count: 0, added: 0 }); return }
    const existing = new Set(Object.values(subs).map(s => s.merchant.toLowerCase().trim()))
    const toAdd = candidates.filter(c => !existing.has(c.merchant.toLowerCase().trim()))
    toAdd.forEach(c => actions.addCashSubscription(c))
    setScanResult({ count: candidates.length, added: toAdd.length })
  }

  return (
    <MoneyLayout activeTab="cash">
      <div className="flex gap-6">
        <CashSideNav active="/money/cash/subscriptions" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
            <div>
              <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
                Subscriptions
              </h2>
              {list.length > 0 && (
                <p className="text-xs text-[color:var(--color-text-tertiary)] mt-0.5">
                  Total: <strong style={{ color: '#f87171' }}>{fmtAnnual(totalAnnual)}</strong>
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleScan}
                className="px-3 py-1.5 text-xs rounded-lg"
                style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }}
              >
                Scan transactions
              </button>
              <button
                onClick={() => setShowAdd(true)}
                className="px-3 py-1.5 text-xs rounded-lg"
                style={{ background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}
              >
                + Add
              </button>
            </div>
          </div>

          {scanResult !== null && (
            <div
              className="mb-4 px-4 py-2.5 rounded-xl text-xs"
              style={{ background: scanResult.added > 0 ? 'rgba(74,222,128,0.08)' : 'rgba(255,255,255,0.05)', border: '1px solid var(--color-border-subtle)' }}
            >
              {scanResult.count === 0
                ? 'No subscription patterns detected in your transactions.'
                : `Found ${scanResult.count} potential subscription${scanResult.count !== 1 ? 's' : ''} — added ${scanResult.added} new.`}
              <button onClick={() => setScanResult(null)} className="ml-3 opacity-60 hover:opacity-100">×</button>
            </div>
          )}

          {list.length === 0 ? (
            <div
              className="rounded-xl p-8 text-center text-sm text-[color:var(--color-text-tertiary)]"
              style={{ background: 'var(--color-bg-glass)', border: '1px dashed var(--color-border-subtle)' }}
            >
              No subscriptions tracked yet. Use "Scan transactions" to auto-detect or add manually.
            </div>
          ) : (
            <div
              className="rounded-xl overflow-hidden"
              style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
            >
              <table className="w-full text-sm">
                <thead>
                  <tr
                    className="text-[10px] text-[color:var(--color-text-tertiary)] uppercase tracking-wide border-b"
                    style={{ borderColor: 'var(--color-border-subtle)' }}
                  >
                    <th className="px-4 py-2.5 text-left">Merchant</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-left">Cadence</th>
                    <th className="px-4 py-2.5 text-right">Annual</th>
                    <th className="px-4 py-2.5 text-left">Last Charge</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                    <th className="px-4 py-2.5 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map(sub => {
                    const annual = (Number(sub.amount) || 0) * cadenceMultiplier(sub.cadence)
                    const st = STATUS_STYLES[sub.status] || STATUS_STYLES.active
                    return (
                      <tr
                        key={sub.id}
                        className="border-t hover:bg-white/[0.02] transition-colors"
                        style={{ borderColor: 'var(--color-border-subtle)' }}
                      >
                        <td className="px-4 py-3 text-[color:var(--color-text-primary)] font-medium">{sub.merchant}</td>
                        <td className="px-4 py-3 text-right">{fmt(sub.amount)}</td>
                        <td className="px-4 py-3">
                          <select
                            value={sub.cadence}
                            onChange={e => actions.updateCashSubscription(sub.id, { cadence: e.target.value })}
                            className="text-xs rounded px-1.5 py-1"
                            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
                          >
                            {CADENCE_OPTIONS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                          </select>
                        </td>
                        <td className="px-4 py-3 text-right font-medium" style={{ color: '#f87171' }}>
                          {fmtAnnual(annual)}
                        </td>
                        <td className="px-4 py-3 text-[color:var(--color-text-tertiary)] text-xs">
                          {sub.lastChargeAt || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            value={sub.status}
                            onChange={e => actions.updateCashSubscription(sub.id, { status: e.target.value })}
                            className="text-xs rounded px-1.5 py-1"
                            style={{ background: st.background, color: st.color, border: `1px solid ${st.color}33` }}
                          >
                            {STATUS_OPTIONS.map(s => (
                              <option key={s} value={s} style={{ background: '#1a1a2e', color: '#fff' }}>{s}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setGuideFor(sub.merchant)}
                              className="text-[11px] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] transition-colors"
                            >
                              Cancel guide
                            </button>
                            <button
                              onClick={() => actions.removeCashSubscription(sub.id)}
                              className="text-[11px] text-[color:var(--color-text-tertiary)] hover:text-[#f87171] transition-colors"
                            >
                              ✕
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
                    <td colSpan={3} className="px-4 py-3 text-xs text-[color:var(--color-text-tertiary)]">
                      Active subscriptions total
                    </td>
                    <td className="px-4 py-3 text-right font-bold" style={{ color: '#f87171' }}>
                      {fmtAnnual(totalAnnual)}
                    </td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {guideFor !== null && (
            <CancelGuideModal merchant={guideFor} onClose={() => setGuideFor(null)} />
          )}
          {showAdd && (
            <AddSubModal
              onAdd={data => actions.addCashSubscription(data)}
              onClose={() => setShowAdd(false)}
            />
          )}
        </div>
      </div>
    </MoneyLayout>
  )
}
