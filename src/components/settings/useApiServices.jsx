// src/components/settings/useApiServices.jsx
//
// Resolves the live connection status of the API-key services (Higgsfield,
// ElevenLabs, Buffer, VirusTotal, Alpaca, Gmail IMAP) from the in-memory config
// singletons, /api/connections, and the Flow Trade daemon (Alpaca). Returns
// plain data only (icons are rendered by ServiceCard via iconKey) so this stays
// a clean, component-free hook module. `connected` is `null` while checks run.

import { useState, useEffect } from 'react'
import { VT_CONFIG } from '../../lib/virustotal.js'
import { ELEVEN_CONFIG } from '../../lib/voice/elevenLabsConfig.js'
import { BUFFER_CONFIG } from '../../lib/bufferConfig.js'
import { flowTradeApi } from '../../flow-trade/api.js'
import { getMassiveApiKey } from '../../flow-trade/massiveDataLayer.js'

export function useApiServices() {
  const [remote, setRemote] = useState(undefined) // /api/connections result
  const [alpaca, setAlpaca] = useState(undefined)

  useEffect(() => {
    let cancelled = false
    fetch('/api/connections')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((d) => { if (!cancelled) setRemote(d || {}) })
    flowTradeApi.getCredentials()
      .then((c) => { if (!cancelled) setAlpaca(Boolean(c?.keyHint)) })
      .catch(() => { if (!cancelled) setAlpaca(false) })
    return () => { cancelled = true }
  }, [])

  const remoteConnected = (present) => (remote === undefined ? null : present)

  return [
    { id: 'higgsfield', name: 'Higgsfield AI', desc: 'Image & video generation — text-to-video, image-to-video.', env: 'HIGGSFIELD_KEY_ID', iconKey: 'higgsfield', connected: remoteConnected(Boolean(remote?.higgsfield?.keyId && remote?.higgsfield?.keySecret)) },
    { id: 'elevenlabs', name: 'ElevenLabs', desc: 'Voice responses — text-to-speech for Flow.AI replies.', env: 'ELEVENLABS_API_KEY', iconKey: 'elevenlabs', connected: Boolean(ELEVEN_CONFIG.key) },
    { id: 'buffer', name: 'Buffer', desc: 'Schedule and publish social posts from any workflow.', env: 'BUFFER_ACCESS_TOKEN', iconKey: 'buffer', connected: Boolean(BUFFER_CONFIG.key) },
    { id: 'virustotal', name: 'VirusTotal', desc: 'URL and file threat intelligence scanning.', env: 'VIRUSTOTAL_API_KEY', iconKey: 'virustotal', connected: Boolean(VT_CONFIG.apiKey) },
    { id: 'alpaca', name: 'Alpaca Paper Trading', desc: 'Simulated stock trading for the Flow Trade workspace.', env: 'ALPACA_API_KEY', iconKey: 'alpaca', connected: alpaca === undefined ? null : alpaca },
    { id: 'massive', name: 'Massive (Polygon.io)', desc: 'Data-integrity cross-check — validates Alpaca bars before new entries.', env: 'MASSIVE_API_KEY', iconKey: 'massive', connected: Boolean(getMassiveApiKey()) },
    { id: 'gmail_imap', name: 'Gmail (IMAP)', desc: 'Read inbox and create drafts via an App Password.', env: 'GMAIL_IMAP_USER', iconKey: 'gmail_imap', connected: remoteConnected(Boolean(remote?.gmail_imap?.user)) },
  ]
}
