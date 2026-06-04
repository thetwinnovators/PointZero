/**
 * connectionsSync.js
 *
 * Durable API-key persistence: read from / write to ~/.flowagent/connections.json
 * via the Vite dev-server endpoint. This means API keys survive browser
 * localStorage clears, profile switches, and Vite restarts.
 *
 * Flow:
 *   1. Call loadConnectionsFromServer() once at app startup (App.jsx).
 *      It fetches /api/connections and populates all config singletons.
 *   2. Each card's save handler calls saveConnectionToServer(provider, creds)
 *      to persist the key to disk. Secrets are kept in memory only — never
 *      written to localStorage.
 */

import { setElevenKey } from './voice/elevenLabsConfig.js'
import { setVtApiKey }         from './virustotal.js'
import { setBufferKey }        from './bufferConfig.js'
import { setYoutubeKey }       from './youtubeConfig.js'

// Legacy localStorage keys that used to hold plaintext secrets. Purge on boot so
// secrets live only in memory + the server file.
const LEGACY_SECRET_LS_KEYS = [
  'fm_alpaca_paper_creds',
  'flowagent.youtube.key',
  'flowagent.vt.apikey',
  'flowagent.elevenlabs.key',
  'flowagent.buffer.key',
  'flowagent.hf.token',
]
function purgeLegacySecrets() {
  if (typeof localStorage === 'undefined') return
  for (const k of LEGACY_SECRET_LS_KEYS) {
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  }
}

/**
 * Fetch saved connections from the server and hydrate each config module.
 * Silent failure — if the dev server isn't up yet or the file doesn't exist,
 * we fall back to whatever is already in localStorage.
 */
export async function loadConnectionsFromServer() {
  purgeLegacySecrets()
  try {
    const r = await fetch('/api/connections')
    if (!r.ok) return
    const data = await r.json()

    if (data.elevenlabs?.key) {
      setElevenKey(data.elevenlabs.key)
    }
    if (data.virustotal?.key) {
      setVtApiKey(data.virustotal.key)
    }
    if (data.buffer?.key) {
      setBufferKey(data.buffer.key)
    }
    if (data.youtube?.key) {
      setYoutubeKey(data.youtube.key)
    }
  } catch { /* silent — keys load from server; nothing cached in localStorage */ }
}

/**
 * Persist a single provider's credentials to disk.
 * provider: 'higgsfield' | 'elevenlabs' | 'fal' | 'virustotal' | 'buffer'
 * creds: plain object of key/value pairs for that provider
 */
export async function saveConnectionToServer(provider, creds) {
  try {
    await fetch('/api/connections', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [provider]: creds }),
    })
  } catch { /* silent — localStorage is the fallback */ }
}
