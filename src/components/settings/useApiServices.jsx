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
import { fetchConnectionStatuses } from '../../mcp/services/connectionStatusApi.js'

const TICKBLAZE_LS_KEY = 'fm_tickblaze_bridge_url'
export function getTickblazeBridgeUrl() { return localStorage.getItem(TICKBLAZE_LS_KEY) ?? '' }
export function setTickblazeBridgeUrl(url) { localStorage.setItem(TICKBLAZE_LS_KEY, url) }

export function useApiServices() {
  const [remote, setRemote] = useState(undefined) // /api/connections result
  const [alpacaConnected, setAlpacaConnected] = useState(null)
  /** The daemon's verdict on GitHub. Undefined until asked, null when the
   *  daemon could not be reached — which is not the same as "not connected",
   *  and must not collapse into it. */
  const [githubState, setGithubState] = useState(undefined)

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

  // GitHub is asked rather than assumed. Every other card here reports the
  // presence of a credential; a token is the one kind that routinely stops
  // working while still sitting in the file — revoked, expired, or scoped away
  // from the repository somebody needs — so this one is verified by use.
  useEffect(() => {
    let cancelled = false
    // A save re-checks from scratch; a focus or a first load takes the cache.
    function check(fresh) {
      fetchConnectionStatuses({ fresh: fresh === true })
        .then((rows) => {
          if (cancelled) return
          setGithubState(rows === null ? null : (rows.find((r) => r.type === 'github') ?? null))
        })
        .catch(() => { if (!cancelled) setGithubState(null) })
    }
    const onSaved = () => check(true)
    const onFocus = () => check(false)
    check(false)
    window.addEventListener('fm-connections-changed', onSaved)
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      window.removeEventListener('fm-connections-changed', onSaved)
      window.removeEventListener('focus', onFocus)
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

  // Null while the check is running OR when the daemon could not answer. Both
  // mean "nobody knows yet", and the card renders that as checking rather than
  // as a failure the person is expected to act on.
  const githubConnected = githubState === undefined || githubState === null
    ? null
    : githubState.state === 'connected'

  // A short line for the card; the full sentence lives in the modal. Written
  // from the count rather than by truncating the prose, because the card clips
  // to one line and the clipped half is where the problem would have been.
  const githubDetail = (() => {
    if (githubState === undefined) return null
    if (githubState === null) return 'Daemon unreachable — reach unknown'
    const n = githubState.reachable
    if (n === undefined) return null
    if (n === null) return 'Could not list repositories'
    if (n === 0) return 'Token valid, reaches 0 repositories'
    return `${n} repositor${n === 1 ? 'y' : 'ies'} reachable`
  })()

  // Amber when the count itself is the problem, so the line reads as something
  // to act on rather than as a statistic.
  const githubTone = githubState && githubState.reachable !== undefined
    && (githubState.reachable === 0 || githubState.reachable === null)
    ? 'warn'
    : undefined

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
    // Verified by using the token, not by its presence. A revoked token still
    // sits in the file, and a card that reads the file would call it Connected.
    { id: 'github', name: 'GitHub', desc: 'Read-only access to a repository, so error reports can name real code.', env: 'github', iconKey: 'github', connected: githubConnected, detail: githubDetail, detailTone: githubTone },
    { id: 'gmail_imap', name: 'Gmail (IMAP)', desc: 'Read inbox and create drafts via an App Password.', env: 'GMAIL_IMAP_USER', iconKey: 'gmail_imap', connected: remoteConnected(Boolean(remote?.gmail_imap?.user)) },
  ]
}
