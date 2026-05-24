// src/diagnostics/connectionHealthCheck.js
// Runs on startup (once, after connections load) to detect false connections.
//
// "False connection" = a provider marked as connected/having credentials stored
// but whose actual credential fields are empty, invalid, or structurally missing.
//
// These are surfaced as 'manual' errors in the error store so they appear in
// the Sitemap error log attributed to the /connections page.

import { captureError } from './errorStore.js'
import { localMCPStorage } from '../mcp/storage/localMCPStorage.js'

const PAGE_ROUTE = '/connections'
const PAGE_ID    = 'connections'

// ── MCP integration check ─────────────────────────────────────────────────────
// An MCP integration is a false connection if its status is 'connected' but
// it has zero non-empty config values (config is the record of key→value pairs).
function checkMcpIntegrations() {
  try {
    const integrations = localMCPStorage.listIntegrations()
    integrations.forEach(integ => {
      if (integ.status !== 'connected') return
      const config     = integ.config ?? {}
      const configKeys = Object.keys(config)
      // Only flag if the integration has declared credential fields but ALL are empty.
      // An empty config object means the integration intentionally needs no credentials
      // (e.g. local services like FlowAgent daemon, Docker MCP, Local Operator).
      if (configKeys.length === 0) return
      const hasValue = configKeys.some(k => config[k] && String(config[k]).trim() !== '')
      if (!hasValue) {
        captureError({
          type:      'manual',
          message:   `Connection health: "${integ.name ?? integ.id}" is marked as connected but has no credential data.`,
          routePath:  PAGE_ROUTE,
          pageId:     PAGE_ID,
        })
      }
    })
  } catch { /* never throw — this is diagnostic code */ }
}

// ── API key provider check ────────────────────────────────────────────────────
// A connections.json provider is suspicious if it has a 'connected' flag (bool
// true) but all other string values are empty — meaning the user saved the
// "connected" state without entering actual keys.
function checkApiKeyProviders(data) {
  try {
    Object.entries(data).forEach(([provider, creds]) => {
      if (!creds || typeof creds !== 'object') return
      const values    = Object.entries(creds)
      const nonBool   = values.filter(([, v]) => typeof v !== 'boolean')
      const hasValue  = nonBool.some(([, v]) => v && String(v).trim() !== '')
      const connected = Boolean(creds.connected ?? creds.isConnected ?? creds.status === 'connected')
      // Marked connected but no real credential value
      if (connected && !hasValue) {
        const label = provider.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
        captureError({
          type:      'manual',
          message:   `Connection health: "${label}" is marked as connected but credential fields are empty.`,
          routePath:  PAGE_ROUTE,
          pageId:     PAGE_ID,
        })
      }
    })
  } catch { /* never throw */ }
}

// ── Alpaca check ──────────────────────────────────────────────────────────────
// Two-path check:
//  a) Credentials present in localStorage → verify them directly against the
//     real Alpaca paper API (https://paper-api.alpaca.markets/v2/account).
//     A 401/403 means the keys are invalid or revoked.
//  b) Credentials absent → ask the daemon whether it has credentials loaded.
//     If so, the browser was cleared and the user needs to re-enter keys.
const ALPACA_DEFAULT_BASE = 'https://paper-api.alpaca.markets'

async function checkAlpaca() {
  try {
    const stored = localStorage.getItem('fm_alpaca_paper_creds')
    const parsed = stored ? JSON.parse(stored) : null
    const key    = parsed?.key?.trim()
    const secret = parsed?.secret?.trim()
    const base   = (parsed?.baseUrl ?? ALPACA_DEFAULT_BASE).replace(/\/$/, '')

    if (key && secret) {
      // Verify the stored credentials are still accepted by Alpaca.
      const r = await fetch(`${base}/v2/account`, {
        method:  'GET',
        headers: {
          'APCA-API-KEY-ID':     key,
          'APCA-API-SECRET-KEY': secret,
        },
      }).catch(() => null)
      if (r && (r.status === 401 || r.status === 403)) {
        captureError({
          type:      'manual',
          message:   'Connection health: "Alpaca Paper Trading" credentials are invalid or expired. Re-enter your API keys in Connections.',
          routePath:  PAGE_ROUTE,
          pageId:     PAGE_ID,
        })
      }
    } else {
      // No local credentials — check if the daemon has a credentials file loaded.
      // Daemon returns { setupRequired: true } when no file exists.
      // If setupRequired is false the daemon has keys but the browser doesn't — mismatch.
      fetch('/api/daemon-proxy/flow-trade/status', { method: 'GET' })
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          if (data && data.setupRequired === false) {
            captureError({
              type:      'manual',
              message:   'Connection health: "Alpaca Paper Trading" has credentials on the server but local keys are missing. Re-enter your API keys in Connections.',
              routePath:  PAGE_ROUTE,
              pageId:     PAGE_ID,
            })
          }
        })
        .catch(() => {})
    }
  } catch { /* never throw */ }
}

// ── Public entrypoint ─────────────────────────────────────────────────────────
/** Call once on app startup (after loadConnectionsFromServer resolves). */
export async function validateConnectionHealth() {
  // MCP integrations (localStorage)
  checkMcpIntegrations()

  // Alpaca — verifies credentials against paper-api.alpaca.markets/v2 when present,
  // or checks daemon status for a server-side credential mismatch when absent.
  checkAlpaca()

  // API key providers (connections.json)
  try {
    const r = await fetch('/api/connections')
    if (r.ok) {
      const data = await r.json()
      checkApiKeyProviders(data)
    }
  } catch { /* server offline — skip */ }
}
