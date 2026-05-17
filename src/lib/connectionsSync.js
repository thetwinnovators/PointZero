/**
 * connectionsSync.js
 *
 * Durable API-key persistence: read from / write to ~/.flowmap/connections.json
 * via the Vite dev-server endpoint. This means API keys survive browser
 * localStorage clears, profile switches, and Vite restarts.
 *
 * Flow:
 *   1. Call loadConnectionsFromServer() once at app startup (App.jsx).
 *      It fetches /api/connections and populates all config singletons.
 *   2. Each card's save handler calls saveConnectionToServer(provider, creds)
 *      to persist the key to disk.  localStorage is still written too as a
 *      fast read-cache for the same session.
 */

import { setHiggsfieldCreds } from './higgsfieldConfig.js'
import { setElevenKey }        from './voice/elevenLabsConfig.js'
import { setFalKey }           from './falConfig.js'
import { setVtApiKey }         from './virustotal.js'
import { setYoutubeKey }       from './youtubeConfig.js'

/**
 * Fetch saved connections from the server and hydrate each config module.
 * Silent failure — if the dev server isn't up yet or the file doesn't exist,
 * we fall back to whatever is already in localStorage.
 */
export async function loadConnectionsFromServer() {
  try {
    const r = await fetch('/api/connections')
    if (!r.ok) return
    const data = await r.json()

    if (data.higgsfield?.keyId && data.higgsfield?.keySecret) {
      setHiggsfieldCreds(data.higgsfield.keyId, data.higgsfield.keySecret)
    }
    if (data.elevenlabs?.key) {
      setElevenKey(data.elevenlabs.key)
    }
    if (data.fal?.key) {
      setFalKey(data.fal.key)
    }
    if (data.virustotal?.key) {
      setVtApiKey(data.virustotal.key)
    }
    if (data.youtube?.key) {
      setYoutubeKey(data.youtube.key)
    }
  } catch { /* silent — local-first fallback is localStorage */ }
}

/**
 * Persist a single provider's credentials to disk.
 * provider: 'higgsfield' | 'elevenlabs' | 'fal' | 'virustotal' | 'youtube'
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
