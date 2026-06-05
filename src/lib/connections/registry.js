// src/lib/connections/registry.js
//
// Connection provider registry (§1.5). Adding a future connection is a one-file
// change: drop a provider in providers/ and add it here. Order here is the
// display order on the Connections page (within each category).

import plaid from './providers/plaid.js'
import shareWithBrother from './providers/shareWithBrother.js'
import ollama from './providers/ollama.js'

// Telegram and Email are intentionally NOT providers here — the app already has
// canonical Telegram (MCP integ_telegram) and Gmail integrations on the
// Connections page. The §8 Telegram + Email notification channels route through
// those, so a separate connection card would be redundant.
const PROVIDERS = [plaid, shareWithBrother, ollama]

export function all() {
  return PROVIDERS
}

export function get(id) {
  return PROVIDERS.find((p) => p.id === id) || null
}
