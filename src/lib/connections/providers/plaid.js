// src/lib/connections/providers/plaid.js
//
// Plaid provider (§1.5 / §0). Bank linking is transactions + balances only,
// READ-ONLY — Flow.AI never moves money. Reports live health from the deployed
// worker (src/lib/money/plaidClient.js).

import { Landmark } from 'lucide-react'
import { isPlaidConfigured, checkPlaidHealth, getPlaidCache } from '../../money/plaidClient.js'

export default {
  id: 'plaid',
  label: 'Bank (Plaid)',
  description: 'Securely link bank accounts to import balances and transactions.',
  category: 'data_source',
  Icon: Landmark,
  backend_label: 'Plaid + edge worker',
  isConfigured: () => isPlaidConfigured(),
  async checkHealth() {
    if (!isPlaidConfigured()) {
      return { status: 'not_configured', detail: 'Link a bank to import transactions automatically.' }
    }
    try {
      const h = await checkPlaidHealth()
      if (!h.ok) return { status: 'error', detail: 'Bank worker unreachable.' }
      const n = getPlaidCache().items.length
      return {
        status: 'connected',
        detail: n
          ? `${n} bank${n > 1 ? 's' : ''} linked · ${h.env} mode.`
          : `Ready to link a bank · ${h.env} mode.`,
      }
    } catch {
      return { status: 'error', detail: 'Bank worker unreachable.' }
    }
  },
  setup: {
    title: 'Set up bank linking',
    steps: [
      'Bank linking runs through a deployed edge worker (already configured here).',
      'Click Link account and choose your bank.',
      'Transactions + balances sync read-only on demand.',
    ],
    note: 'Transactions-only. Flow.AI never moves money: no transfers, no payments.',
  },
}
