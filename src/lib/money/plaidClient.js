// src/lib/money/plaidClient.js
//
// Client for the FlowAgent Plaid worker (read-only bank balances + transactions).
// Mirrors sharedSync.js's HMAC signing exactly. All functions no-op / throw a
// clear "not configured" error when VITE_PLAID_WORKER_URL / _AUTH_SECRET are unset.
//
//   VITE_PLAID_WORKER_URL   — https://flowagent-plaid.<you>.workers.dev
//   VITE_PLAID_AUTH_SECRET  — shared HMAC secret (matches the worker's AUTH_SECRET)
//
// The worker holds the Plaid access_tokens; this client never sees them. Synced
// accounts + transactions are cached in localStorage so the tools + Money Flow
// screens can read them synchronously.

const WORKER_URL = import.meta.env.VITE_PLAID_WORKER_URL
const SECRET     = import.meta.env.VITE_PLAID_AUTH_SECRET
const CACHE_KEY  = 'flowagent_plaid_data'

export function isPlaidConfigured() {
  return Boolean(WORKER_URL && SECRET)
}

async function sign(body) {
  const ts = String(Date.now())
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body + ts))
  const hex = [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('')
  return { 'x-sig': hex, 'x-ts': ts }
}

async function call(path, method = 'POST', payload = null) {
  if (!isPlaidConfigured()) throw new Error('Bank linking is not configured.')
  const body    = method === 'POST' ? JSON.stringify(payload || {}) : ''
  const headers = { ...(await sign(body)) }
  if (method === 'POST') headers['Content-Type'] = 'application/json'
  const res  = await fetch(`${WORKER_URL}${path}`, { method, headers, ...(method === 'POST' ? { body } : {}) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `bank worker error (HTTP ${res.status})`)
  return json
}

// ── localStorage cache ──────────────────────────────────────────────────────
export function getPlaidCache() {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    if (c && c.accounts && c.transactions) return c
  } catch { /* ignore */ }
  return { items: [], accounts: {}, transactions: {}, lastSync: null }
}
function saveCache(c) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)) } catch { /* ignore */ } }

/** Linked accounts as a flat array (each carries its institution + item id). */
export function getPlaidAccounts() {
  return Object.values(getPlaidCache().accounts).map(a => ({ ...a.account, institution: a.institution, item_id: a.item_id }))
}
/** All cached transactions, newest first. */
export function getPlaidTransactions() {
  return Object.values(getPlaidCache().transactions).sort((a, b) => (a.date < b.date ? 1 : -1))
}

/**
 * Net worth derived from linked accounts. Credit cards + loans count as debts
 * (negative). Returns the mapped accounts, net worth, and asset/debt totals.
 * `linked` is false when no bank is connected (caller falls back to demo data).
 */
export function getPlaidNetWorth() {
  const accounts = getPlaidAccounts().map((a) => {
    const cur = Number(a.current) || 0
    const isLiability = a.type === 'credit' || a.type === 'loan'
    return {
      label: a.name,
      value: isLiability ? -cur : cur,
      kind: a.type === 'depository' ? 'liquid' : 'locked',
      type: a.type,
      institution: a.institution || null,
    }
  })
  const assets = accounts.filter((a) => a.value > 0).reduce((s, a) => s + a.value, 0)
  const debts = accounts.filter((a) => a.value < 0).reduce((s, a) => s + Math.abs(a.value), 0)
  return { accounts, netWorth: assets - debts, assets, debts, linked: accounts.length > 0, history: getPlaidCache().netWorthHistory || [] }
}

/**
 * Net-worth change derived from the daily snapshot history (syncPlaid appends one
 * point per day). Returns { pct, days } comparing the latest snapshot to the one
 * nearest ~a month earlier, or null when there isn't enough history yet (e.g. the
 * first day of tracking, or balances that haven't moved). Lets the UI show a
 * "vs last month" delta without fabricating a prior value.
 */
export function getNetWorthMoM() {
  const hist = getPlaidCache().netWorthHistory || []
  if (hist.length < 2) return null
  const latest = hist[hist.length - 1]
  const latestMs = new Date(latest.d).getTime()
  let prior = hist[0]
  for (let i = hist.length - 2; i >= 0; i -= 1) {
    prior = hist[i]
    if ((latestMs - new Date(hist[i].d).getTime()) / 86_400_000 >= 25) break
  }
  if (!prior || prior === latest || !Number.isFinite(prior.v) || prior.v === 0 || prior.v === latest.v) return null
  const days = Math.max(1, Math.round((latestMs - new Date(prior.d).getTime()) / 86_400_000))
  return { pct: ((latest.v - prior.v) / Math.abs(prior.v)) * 100, days }
}

// Categories that just move money between the user's own accounts or pay down a
// debt — net-worth-neutral, so they're excluded from the reconstructed trend.
const NEUTRAL_CAT = /TRANSFER|LOAN_PAYMENT|^PAYMENT$|CREDIT_CARD_PAYMENT/i

/**
 * Reconstruct a daily net-worth series for the last `days` days. Today's net worth
 * is known exactly; each earlier day is walked backward by removing that day's net
 * cash flow (income − expenses), since for a cash/credit profile net worth moves
 * with cash flow. Transfers between own accounts and debt payments are excluded
 * (net-worth-neutral). Plaid sign convention: positive = money out, negative = in,
 * so a day's net flow = −Σ(amount). Returns [{ d:'YYYY-MM-DD', v }] oldest→newest
 * (newest = today = current net worth), or null when no bank is linked. Gives the
 * dashboard a real, daily-moving trend instead of waiting for snapshots to build.
 */
export function getNetWorthSeries(days = 30) {
  const nw = getPlaidNetWorth()
  if (!nw.linked) return null
  const n = Math.max(2, Math.round(days))
  const base = new Date()
  base.setHours(0, 0, 0, 0)
  const dayKeys = []
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(base)
    d.setDate(base.getDate() - i)
    dayKeys.push(d.toISOString().slice(0, 10))
  }
  const inWindow = new Set(dayKeys)
  const flow = {}
  for (const t of getPlaidTransactions()) {
    const day = String(t.date || '').slice(0, 10)
    if (!inWindow.has(day)) continue
    if (NEUTRAL_CAT.test(String(t.category || ''))) continue
    flow[day] = (flow[day] || 0) + -(Number(t.amount) || 0)
  }
  const out = new Array(n)
  let running = nw.netWorth
  for (let i = n - 1; i >= 0; i -= 1) {
    out[i] = { d: dayKeys[i], v: Math.round(running) }
    running -= flow[dayKeys[i]] || 0
  }
  return out
}

// ── worker API ────────────────────────────────────────────────────────────────
export async function checkPlaidHealth() {
  if (!WORKER_URL) return { ok: false, configured: false }
  try {
    const r = await fetch(`${WORKER_URL}/health`)
    return { ...(await r.json()), configured: isPlaidConfigured() }
  } catch {
    return { ok: false, configured: isPlaidConfigured() }
  }
}

/** Create a Plaid Link token to open the Link UI. */
export async function createLinkToken(countryCodes = ['US']) {
  const r = await call('/link_token', 'POST', { country_codes: countryCodes })
  return r.link_token
}

/** Exchange a Link public_token for a server-side item, then sync it in. */
export async function exchangePublicToken(publicToken) {
  const r = await call('/exchange', 'POST', { public_token: publicToken })
  const cache = getPlaidCache()
  if (!cache.items.find(i => i.item_id === r.item_id)) {
    cache.items.push({ item_id: r.item_id, institution: r.institution })
    saveCache(cache)
  }
  await syncPlaid()
  return r
}

/** Pull latest balances + incremental transactions for all linked banks. */
export async function syncPlaid() {
  const r = await call('/sync', 'POST', {})
  const cache = getPlaidCache()
  const items = []
  // Balances are a full snapshot each sync, so rebuild accounts from scratch —
  // this drops accounts belonging to a bank that's no longer linked.
  const accounts = {}
  // NOTE: the deployed worker returns only the incremental delta (added/modified/
  // removed). A staged worker upgrade (cloudflare/plaid/worker.js) persists txns in
  // KV and returns the full set per item — once that's deployed (needs a fresh CF
  // token) this merge stays correct, since re-adding the full set is idempotent by id.
  for (const it of (r.items || [])) {
    items.push({ item_id: it.item_id, institution: it.institution })
    for (const acc of (it.accounts || [])) {
      accounts[acc.account_id] = { account: acc, item_id: it.item_id, institution: it.institution }
    }
    for (const t of (it.added || []))    cache.transactions[t.id] = { ...t, institution: it.institution, _item: it.item_id }
    for (const t of (it.modified || [])) cache.transactions[t.id] = { ...t, institution: it.institution, _item: it.item_id }
    for (const id of (it.removed || [])) delete cache.transactions[id]
  }
  // Transactions are incremental, so prune any whose bank is no longer linked.
  const liveItems = new Set(items.map((i) => i.item_id))
  for (const [tid, t] of Object.entries(cache.transactions)) {
    if (t._item && !liveItems.has(t._item)) delete cache.transactions[tid]
  }
  cache.accounts = accounts
  cache.items    = items
  // Net-worth snapshot (one per day) so the dashboard/accounts can chart a trend.
  const nwNow = Math.round(Object.values(accounts).reduce((s, a) => {
    const cur = Number(a.account?.current) || 0
    const liab = a.account?.type === 'credit' || a.account?.type === 'loan'
    return s + (liab ? -cur : cur)
  }, 0))
  const day = new Date().toISOString().slice(0, 10)
  const hist = (Array.isArray(cache.netWorthHistory) ? cache.netWorthHistory : []).filter((h) => h && h.d !== day)
  hist.push({ d: day, v: nwNow })
  cache.netWorthHistory = hist.slice(-12)
  cache.lastSync = Date.now()
  saveCache(cache)
  return {
    accounts:     Object.keys(accounts).length,
    transactions: Object.keys(cache.transactions).length,
    lastSync:     cache.lastSync,
  }
}

export async function listPlaidItems() {
  return (await call('/items', 'GET')).items || []
}

/** Unlink a bank: remove it on Plaid + the worker, and prune the local cache. */
export async function removePlaidItem(itemId) {
  await call('/remove', 'POST', { item_id: itemId })
  const cache = getPlaidCache()
  cache.items = cache.items.filter(i => i.item_id !== itemId)
  for (const [aid, a] of Object.entries(cache.accounts))    if (a.item_id === itemId) delete cache.accounts[aid]
  for (const [tid, t] of Object.entries(cache.transactions)) if (t._item === itemId)  delete cache.transactions[tid]
  saveCache(cache)
  return { ok: true }
}
