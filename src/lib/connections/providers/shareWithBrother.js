// src/lib/connections/providers/shareWithBrother.js
//
// Share-with-Brother provider (§1.5). Wraps the existing edge-sync client
// (src/lib/sync/sharedSync.js + the Cloudflare worker). Health = can we reach
// the worker's unauthenticated /health endpoint.

import { Users } from 'lucide-react'

const WORKER_URL = import.meta.env.VITE_SHARE_WORKER_URL
const SECRET = import.meta.env.VITE_SHARE_SECRET

export default {
  id: 'share_with_brother',
  label: 'Share with Brother',
  description: 'Sync goals, transactions, and insights with your brother.',
  category: 'sync',
  Icon: Users,
  backend_label: 'edge sync (Cloudflare)',
  isConfigured: () => Boolean(WORKER_URL && SECRET),
  async checkHealth() {
    if (!WORKER_URL || !SECRET) {
      return { status: 'not_configured', detail: 'Set VITE_SHARE_WORKER_URL and VITE_SHARE_SECRET to enable.' }
    }
    try {
      const res = await fetch(`${WORKER_URL}/health`, { method: 'GET' })
      if (res.ok) {
        const j = await res.json().catch(() => ({}))
        return { status: 'connected', detail: 'Edge sync reachable.', metadata: { version: j.version || null } }
      }
      return { status: 'configured_offline', detail: `Worker returned ${res.status}.` }
    } catch {
      return { status: 'configured_offline', detail: 'Worker unreachable right now. Will retry.' }
    }
  },
  setup: {
    title: 'Set up Share with Brother',
    steps: [
      'Deploy the Cloudflare Worker in cloudflare/shared-kb/ (see §1 runbook).',
      'Set VITE_SHARE_WORKER_URL, VITE_SHARE_SECRET, and VITE_INSTANCE_ID in .env.local.',
      'Use the same secret on both instances, then restart the dev server.',
    ],
    note: 'Only records you mark as shared are synced. Everything else stays on your device.',
  },
}
