// src/views/moneyFlow/v2/MoneyAccounts.jsx
//
// Accounts / Net Worth surface (Redesign Spec §4). When banks are linked via
// Plaid, real balances drive everything (net worth, asset mix, liquidity), and
// credit cards + loans count as debts so net worth is accurate. Until the first
// bank is linked (or an account is added manually), demo numbers are shown.

import { useState, useEffect, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { Plus, X, RefreshCw, CheckCircle2 } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import GradientLineGraph from '../../../components/moneyFlow/v2/GradientLineGraph.jsx'
import DeltaChip from '../../../components/moneyFlow/v2/DeltaChip.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import Autocomplete from '../../../components/moneyFlow/v2/Autocomplete.jsx'
import LinkBankButton from '../../../components/moneyFlow/v2/LinkBankButton.jsx'
import { BANK_PRESETS } from '../../../lib/money/presets.js'
import { isPlaidConfigured, getPlaidAccounts, getPlaidCache, getPlaidTransactions, getNetWorthMoM, getNetWorthSeries, syncPlaid } from '../../../lib/money/plaidClient.js'
import { useStore } from '../../../store/useStore.js'
import AccountDetailModal from '../../../components/moneyFlow/v2/AccountDetailModal.jsx'

const NET_TREND = [98000, 101000, 104500, 110000, 112500, 118000, 121000, 124830]
const TREND_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtTrendDay = (key) => {
  const [, m, d] = String(key).split('-')
  return `${TREND_MONTHS[Number(m) - 1] || ''} ${Number(d)}`
}
const COLORS = ['teal', 'magenta', 'purple', 'lavender', 'rose']
const INIT_ACCOUNTS = [
  { label: 'Bank', value: 47830, color: 'teal', kind: 'liquid', sub: '3 accounts · synced today' },
  { label: 'Investments', value: 38000, color: 'magenta', kind: 'liquid', sub: '+4.2% YTD · 9 holdings' },
  { label: '401k', value: 24000, color: 'purple', kind: 'locked', sub: 'Match: full · 8% rate' },
  { label: 'Property', value: 15000, color: 'lavender', kind: 'locked', sub: 'Equity · payoff 2038' },
]
const KIND_OPTS = [
  { value: 'liquid', label: 'Liquid' },
  { value: 'locked', label: 'Locked' },
]
const BLANK_ACCT = { label: '', value: '', kind: 'liquid' }

const usd = (n) => '$' + Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-US')

// Map a synced Plaid account into the screen's shape. Credit cards + loans
// become negative so they subtract from net worth.
function mapPlaid(plaidAccts) {
  return plaidAccts.map((a, i) => {
    const cur = Number(a.current) || 0
    const isLiability = a.type === 'credit' || a.type === 'loan'
    return {
      label: a.name,
      value: isLiability ? -cur : cur,
      kind: a.type === 'depository' ? 'liquid' : 'locked',
      color: COLORS[i % COLORS.length],
      sub: `${a.institution || 'Bank'} · ${a.subtype || a.type}${a.mask ? ' ••' + a.mask : ''}`,
      synced: true,
      plaid: a,
    }
  })
}

export default function MoneyAccounts() {
  const [manualAccounts, setManualAccounts] = useState([])
  const [plaidAccounts, setPlaidAccounts] = useState(() => mapPlaid(getPlaidAccounts()))
  const [lastSync, setLastSync] = useState(() => getPlaidCache().lastSync)
  const [syncing, setSyncing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState(BLANK_ACCT)
  const [detail, setDetail] = useState(null)
  const { importPlaidTransactions } = useStore()

  const refreshFromCache = useCallback(() => {
    setPlaidAccounts(mapPlaid(getPlaidAccounts()))
    setLastSync(getPlaidCache().lastSync)
  }, [])

  const doSync = useCallback(async () => {
    if (!isPlaidConfigured()) return
    setSyncing(true)
    try {
      await syncPlaid()
      refreshFromCache()
    } catch {
      /* keep cached data on failure */
    } finally {
      setSyncing(false)
    }
  }, [refreshFromCache])

  // Refresh balances on mount if a bank is already linked.
  useEffect(() => {
    if (isPlaidConfigured()) doSync()
  }, [doSync])

  // Open the add-account form when routed here with the "add" intent (from the
  // Link/Add buttons on the Dashboard or Transactions).
  const location = useLocation()
  useEffect(() => {
    if (location.state?.action === 'add') setAdding(true)
  }, [location.state])

  const isLive = plaidAccounts.length > 0 || manualAccounts.length > 0
  const accounts = isLive ? [...plaidAccounts, ...manualAccounts] : INIT_ACCOUNTS

  const assets = accounts.filter((a) => (a.value || 0) > 0)
  const liabilities = accounts.filter((a) => (a.value || 0) < 0)
  const totalAssets = assets.reduce((s, a) => s + a.value, 0)
  const totalDebt = liabilities.reduce((s, a) => s + Math.abs(a.value), 0)
  const netWorth = totalAssets - totalDebt
  const liquid = assets.filter((a) => a.kind === 'liquid').reduce((s, a) => s + a.value, 0)
  const lockedAssets = totalAssets - liquid
  const liquidPct = totalAssets ? Math.round((liquid / totalAssets) * 100) : 0
  const assetMix = assets.map((a) => ({ label: a.label, value: a.value }))

  const canAdd = draft.label.trim() && Number(String(draft.value).replace(/[^0-9.]/g, '')) > 0
  const addAccount = () => {
    if (!canAdd) return
    const val = Number(String(draft.value).replace(/[^0-9.]/g, ''))
    setManualAccounts((list) => [
      ...list,
      {
        label: draft.label.trim(),
        value: val,
        kind: draft.kind,
        color: COLORS[(plaidAccounts.length + list.length) % COLORS.length],
        sub: draft.kind === 'liquid' ? 'Liquid account' : 'Locked account',
      },
    ])
    setDraft(BLANK_ACCT)
    setAdding(false)
  }

  const syncedAt = lastSync ? new Date(lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null
  // 30-day daily net-worth trend, reconstructed from today's net worth + the
  // day-by-day income/expense flow (mirrors the dashboard graph).
  const nwSeries = isLive ? getNetWorthSeries(30) : null
  const nwTrend = nwSeries && nwSeries.length >= 2 ? nwSeries.map((p) => p.v) : (isLive ? [netWorth, netWorth] : NET_TREND)
  const nwXLabels = nwSeries && nwSeries.length >= 2
    ? [fmtTrendDay(nwSeries[0].d), fmtTrendDay(nwSeries[Math.floor((nwSeries.length - 1) / 2)].d), 'Today']
    : (isLive ? undefined : ['Jun', 'Sep', 'Dec', 'Mar', 'now'])
  const nwMoM = isLive
    ? (nwSeries && nwSeries.length >= 2 && nwSeries[0].v !== nwSeries[nwSeries.length - 1].v
        ? { pct: ((nwSeries[nwSeries.length - 1].v - nwSeries[0].v) / Math.abs(nwSeries[0].v || 1)) * 100, days: nwSeries.length - 1 }
        : getNetWorthMoM())
    : null

  return (
    <div className="space-y-6">
      <SectionHeader
        overline="Accounts"
        title="Net worth"
        subtitle={
          isLive
            ? `Across ${accounts.length} account${accounts.length === 1 ? '' : 's'}${syncedAt ? ` · synced ${syncedAt}` : ''}.`
            : `Across ${accounts.length} accounts.`
        }
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {isPlaidConfigured() && plaidAccounts.length > 0 ? (
              <button
                type="button"
                onClick={doSync}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(255,255,255,0.15)] px-3 py-1.5 text-sm font-medium text-white/80 transition-colors hover:bg-white/5 disabled:opacity-50"
              >
                <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing…' : 'Sync'}
              </button>
            ) : null}
            <LinkBankButton onLinked={refreshFromCache} />
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
            >
              <Plus size={15} /> Add account
            </button>
          </div>
        }
      />

      {adding ? (
        <MoneyCard>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-white">Add an account</p>
            <button type="button" onClick={() => setAdding(false)} aria-label="Close" className="text-[rgba(255,255,255,0.4)] hover:text-white">
              <X size={16} />
            </button>
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="meta-text mb-1.5">Account name</p>
              <Autocomplete value={draft.label} onChange={(v) => setDraft((d) => ({ ...d, label: v }))} presets={BANK_PRESETS} fieldKey="bank" placeholder="e.g. HYSA at Ally" className="w-full" />
            </div>
            <div>
              <p className="meta-text mb-1.5">Balance</p>
              <input inputMode="decimal" value={draft.value} onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))} placeholder="$0" className="glass-input money w-full text-sm" />
            </div>
            <div>
              <p className="meta-text mb-1.5">Liquidity</p>
              <PillRow options={KIND_OPTS} value={draft.kind} onChange={(v) => setDraft((d) => ({ ...d, kind: v }))} />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={addAccount}
                disabled={!canAdd}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#a855f7] px-4 py-1.5 text-sm font-medium text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </div>
        </MoneyCard>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <MoneyCard className="lg:col-span-2">
          <p className="meta-text">Net worth</p>
          <div className="mt-1 flex flex-wrap items-end gap-3">
            <MoneyAmount value={netWorth} full size="xl" />
            {!isLive ? (
              <span className="mb-1 text-sm">
                <MoneyAmount value={2140} signed size="xs" /> this month
              </span>
            ) : nwMoM ? (
              <DeltaChip
                value={nwMoM.pct}
                format="percent"
                goodDirection="up"
                label={nwMoM.days >= 25 ? 'vs last month' : `vs ${nwMoM.days}d ago`}
                className="mb-1.5"
              />
            ) : null}
          </div>
          <div className="mt-4">
            <GradientLineGraph
              data={nwTrend}
              color="teal"
              width={540}
              height={120}
              axis
              showEndpoints
              endMarker
              xLabels={nwXLabels}
              pointLabels={nwSeries && nwSeries.length >= 2 ? nwSeries.map((p) => fmtTrendDay(p.d)) : undefined}
              className="w-full"
            />
          </div>
          {isLive ? (
            <CoachNote tone="positive" label="Live." className="mt-3">
              {totalDebt > 0
                ? `Net worth is ${usd(totalAssets)} in assets minus ${usd(totalDebt)} in debts — pulled straight from your linked banks. The line tracks the last 30 days of income and spending.`
                : `Pulled live from your linked banks. The line tracks the last 30 days of income and spending.`}
            </CoachNote>
          ) : (
            <CoachNote tone="positive" label="On track." className="mt-3">
              Up $2,140 this month and growing 8 months straight. Hold this pace and you&apos;ll cross $130k by early fall.
            </CoachNote>
          )}
        </MoneyCard>

        <MoneyCard className="flex flex-col">
          <p className="meta-text">Liquidity</p>
          <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.06)]">
            <div style={{ width: `${liquidPct}%`, background: '#2dd4bf' }} />
            <div style={{ width: `${100 - liquidPct}%`, background: '#a855f7' }} />
          </div>
          <div className="mt-3 flex items-center justify-between">
            <div>
              <p className="meta-text flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2dd4bf]" /> Liquid
              </p>
              <MoneyAmount value={liquid} full size="sm" />
            </div>
            <div className="text-right">
              <p className="meta-text flex items-center justify-end gap-1.5">
                Locked <span className="h-2 w-2 rounded-full bg-[#a855f7]" />
              </p>
              <MoneyAmount value={lockedAssets} full size="sm" />
            </div>
          </div>
          {totalDebt > 0 ? (
            <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-3">
              <p className="meta-text flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#9e2a3b]" /> Debts
              </p>
              <MoneyAmount value={totalDebt} full size="sm" />
            </div>
          ) : null}
          <CoachNote className="mt-auto pt-4">
            {liquidPct}% of your assets are reachable within days{totalDebt > 0 ? `, against ${usd(totalDebt)} of debt` : ' — a healthy cushion'}.
          </CoachNote>
        </MoneyCard>
      </div>

      <MoneyCard>
        <p className="meta-text mb-4">Asset mix</p>
        <RoundGraph segments={assetMix} hue="teal" size={150} striped />
        {liquidPct >= 55 ? (
          <CoachNote tone="caution" label="Cash-heavy." className="mt-4">
            {liquidPct}% of your assets sit in liquid accounts. Past a 3–6 month emergency fund, idle cash quietly loses to inflation — putting the surplus to work could add thousands a year.
          </CoachNote>
        ) : null}
      </MoneyCard>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {accounts.map((a, i) => {
          const isLiab = (a.value || 0) < 0
          const denom = isLiab ? totalDebt : totalAssets
          const share = denom ? Math.round((Math.abs(a.value) / denom) * 100) : 0
          return (
            <MoneyCard key={`${a.label}-${i}`} interactive onClick={() => setDetail(a)}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-white">{a.label}</p>
                {a.synced ? (
                  <span className="meta-text inline-flex shrink-0 items-center gap-1 text-[#2dd4bf]">
                    <CheckCircle2 size={11} /> live
                  </span>
                ) : null}
              </div>
              <div className="mt-1">
                <MoneyAmount value={Math.abs(a.value)} full size="base" />
              </div>
              <p className="meta-text mt-1">{a.sub}</p>
              <p className="meta-text mt-0.5 text-[rgba(255,255,255,0.5)]">{isLiab ? `${share}% of debt` : `${share}% of assets`}</p>
              <FlowRing variant="corner" value={share} size="lg" color={isLiab ? 'rose' : a.color} ariaLabel={`${a.label} is ${share}% of ${isLiab ? 'debt' : 'assets'}`} />
            </MoneyCard>
          )
        })}
      </div>

      <AccountDetailModal
        account={detail}
        onClose={() => setDetail(null)}
        onRemoved={() => {
          refreshFromCache()
          importPlaidTransactions(getPlaidTransactions())
        }}
      />
    </div>
  )
}
