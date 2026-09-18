// src/components/settings/useApiServices.jsx
//
// Resolves the live connection status of the API-key services (Higgsfield,
// ElevenLabs, Buffer, VirusTotal, Tickblaze, Massive, Gmail IMAP) from the
// in-memory config singletons and /api/connections. Returns plain data only
// (icons are rendered by ServiceCard via iconKey) so this stays a clean,
// component-free hook module. `connected` is `null` while checks run.

import { useState, useEffect } from 'react'
import { VT_CONFIG } from '../../lib/virustotal.js'
import { ELEVEN_CONFIG } from '../../lib/voice/elevenLabsConfig.js'
import { BUFFER_CONFIG } from '../../lib/bufferConfig.js'
import { getMassiveApiKey } from '../../flow-trade/massiveDataLayer.js'
import { flowTradeApi } from '../../flow-trade/api.js'

const TICKBLAZE_LS_KEY = 'fm_tickblaze_bridge_url'
export function getTickblazeBridgeUrl() { return localStorage.getItem(TICKBLAZE_LS_KEY) ?? '' }
export function setTickblazeBridgeUrl(url) { localStorage.setItem(TICKBLAZE_LS_KEY, url) }

export function useApiServices() {
  const [remote, setRemote] = useState(undefined) // /api/connections result
  const [alpacaConnected, setAlpacaConnected] = useState(null)

  // Re-read whenever a credential is saved, and when the tab is focused again.
  // Reading once on mount meant saving a key left the card showing the state it
  // had before the save — indistinguishable, on screen, from a key that did not
  // work.
  useEffect(() => {
    let cancelled = false
    function load() {
      fetch('/api/connections')
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}))
        .then((d) => { if (!cancelled) setRemote(d || {}) })
    }
    load()
    window.addEventListener('fm-connections-changed', load)
    window.addEventListener('focus', load)
    return () => {
      cancelled = true
      window.removeEventListener('fm-connections-changed', load)
      window.removeEventListener('focus', load)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    flowTradeApi.getCredentials()
      .then((d) => { if (!cancelled) setAlpacaConnected(Boolean(d?.configured)) })
      .catch(() => { if (!cancelled) setAlpacaConnected(false) })
    return () => { cancelled = true }
  }, [])

  const remoteConnected = (present) => (remote === undefined ? null : present)

  return [
    { id: 'higgsfield', name: 'Higgsfield AI', desc: 'Image & video generation — text-to-video, image-to-video.', env: 'HIGGSFIELD_KEY_ID', iconKey: 'higgsfield', connected: remoteConnected(Boolean(remote?.higgsfield?.keyId && remote?.higgsfield?.keySecret)) },
    { id: 'elevenlabs', name: 'ElevenLabs', desc: 'Voice responses — text-to-speech for Flow.AI replies.', env: 'ELEVENLABS_API_KEY', iconKey: 'elevenlabs', connected: Boolean(ELEVEN_CONFIG.key) },
    { id: 'buffer', name: 'Buffer', desc: 'Schedule and publish social posts from any workflow.', env: 'BUFFER_ACCESS_TOKEN', iconKey: 'buffer', connected: Boolean(BUFFER_CONFIG.key) },
    { id: 'virustotal', name: 'VirusTotal', desc: 'URL and file threat intelligence scanning.', env: 'VIRUSTOTAL_API_KEY', iconKey: 'virustotal', connected: Boolean(VT_CONFIG.apiKey) },
    { id: 'tickblaze', name: 'Tickblaze', desc: 'Simulation and execution engine for Flow Trade paper trading.', env: 'TICKBLAZE_BRIDGE_URL', iconKey: 'tickblaze', connected: Boolean(getTickblazeBridgeUrl()) },
    { id: 'alpaca', name: 'Alpaca Markets', desc: 'Real-time IEX market data feed and paper-trading layer for Flow Trade.', env: 'ALPACA_API_KEY', iconKey: 'alpaca', connected: alpacaConnected },
    { id: 'massive', name: 'Massive (Polygon.io)', desc: 'Real-time market data feed for Flow Trade signals and bar data.', env: 'MASSIVE_API_KEY', iconKey: 'massive', connected: Boolean(getMassiveApiKey()) },
    // Read by the DAEMON, not the browser, so its connected state is the
    // presence of the key in connections.json — the same file the daemon reads.
    // A key held anywhere else would show Connected here and fail every pull.
    { id: 'poschi_errors', name: 'Poschi error feed', desc: 'Pull grouped production errors and turn them into a triaged worklist.', env: 'poschi_agent_feed', iconKey: 'poschi_errors', connected: remoteConnected(Boolean(remote?.poschi_agent_feed?.key)) },
    { id: 'gmail_imap', name: 'Gmail (IMAP)', desc: 'Read inbox and create drafts via an App Password.', env: 'GMAIL_IMAP_USER', iconKey: 'gmail_imap', connected: remoteConnected(Boolean(remote?.gmail_imap?.user)) },
  ]
}
