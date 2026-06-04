// src/lib/flowAI/tools/plaid.js
//
// Plaid tools (§3 / §0). Read from the local Plaid cache populated by the worker
// sync (src/lib/money/plaidClient.js). When no bank is linked / not configured,
// they return empty + source:'not_configured' rather than fabricating data.

import { isPlaidConfigured, getPlaidCache, getPlaidAccounts } from '../../money/plaidClient.js'

export function getLinkedInstitutions() {
  if (!isPlaidConfigured()) return { institutions: [], linked: false, source: 'not_configured' }
  const cache = getPlaidCache()
  const institutions = [...new Set(cache.items.map(i => i.institution).filter(Boolean))]
  return { institutions, linked: cache.items.length > 0, source: 'plaid' }
}

export function getAccountBalances() {
  if (!isPlaidConfigured()) return { accounts: [], total: 0, source: 'not_configured' }
  const accounts = getPlaidAccounts().map(a => ({
    name:        a.name,
    type:        a.type,
    subtype:     a.subtype,
    current:     a.current,
    available:   a.available,
    currency:    a.currency,
    institution: a.institution,
  }))
  // "Assets" total = depository + investment balances (excludes credit/loan liabilities).
  const total = accounts
    .filter(a => a.type === 'depository' || a.type === 'investment')
    .reduce((s, a) => s + (Number(a.current) || 0), 0)
  return { accounts, total, source: 'plaid' }
}

export function getTransactionFreshness() {
  if (!isPlaidConfigured()) return { linked: false, last_sync: null, accounts: [], source: 'not_configured' }
  const cache = getPlaidCache()
  return {
    linked:    cache.items.length > 0,
    last_sync: cache.lastSync,
    accounts:  getPlaidAccounts().map(a => a.name),
    source:    'plaid',
  }
}
