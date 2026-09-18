import { useCallback, useEffect, useRef, useState } from 'react'
import type { MCPIntegration } from '../types.js'
import { localMCPStorage } from '../storage/localMCPStorage.js'
import { discoverTools } from '../services/mcpToolRegistry.js'
import { fetchConnectionStatuses, type DaemonConnectionStatus } from '../services/connectionStatusApi.js'

/**
 * Connection state, derived rather than remembered.
 *
 * ── The loop this ends ───────────────────────────────────────────────────────
 *
 * Status lived only in localStorage, seeded to "disconnected" for Gmail,
 * Drive, Docker and Telegram, with nothing tying it to whether the credential
 * worked. So a different port, cleared site data or a quota eviction reset
 * every card while the credentials sat untouched in the daemon — and the one
 * response the screen offered was Connect, which rewrote the same string that
 * had just been thrown away. Reconnecting every session was the only way to
 * make the screen agree with reality, and it never stuck.
 *
 * The credential lives in the daemon, so the daemon is asked. localStorage
 * keeps what it is actually good at — this browser's own configuration — and
 * stops being the record of whether something works.
 *
 * ── A daemon that is down must not mark everything broken ────────────────────
 *
 * That would be the same defect with a new cause. `fetchConnectionStatuses`
 * returns null when it cannot reach the daemon, and null leaves every stored
 * value exactly as it was. A status is only overwritten when the daemon says
 * it is `authoritative` — that it can actually see that credential.
 */

/** Live status ages. Long enough not to hammer a token refresh, short enough
 *  that a reconnect shows while the person is still looking at the screen. */
const REFRESH_MS = 60_000

function merge(
  stored: MCPIntegration[],
  live: DaemonConnectionStatus[] | null,
): MCPIntegration[] {
  if (!live) return stored
  const byType = new Map(live.filter((s) => s.authoritative).map((s) => [s.type, s]))
  return stored.map((i) => {
    const s = byType.get(i.type)
    if (!s || s.state === i.status) return i
    return { ...i, status: s.state }
  })
}

export function useMCPIntegrations() {
  const [integrations, setIntegrations] = useState<MCPIntegration[]>([])
  const [loading, setLoading] = useState(true)
  /** The daemon's last answer, kept so a local reload does not lose it and
   *  briefly flash the stored (stale) status. */
  const live = useRef<DaemonConnectionStatus[] | null>(null)

  const reload = useCallback(() => {
    setIntegrations(merge(localMCPStorage.listIntegrations(), live.current))
  }, [])

  const refreshLive = useCallback(async () => {
    live.current = await fetchConnectionStatuses()
    setIntegrations(merge(localMCPStorage.listIntegrations(), live.current))
  }, [])

  useEffect(() => {
    reload()
    setLoading(false)
    void refreshLive()

    const timer = setInterval(() => { void refreshLive() }, REFRESH_MS)
    // Coming back to the tab is exactly when a stale status is most visible,
    // and the cheapest moment to correct it.
    const onFocus = () => { void refreshLive() }
    window.addEventListener('focus', onFocus)
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [reload, refreshLive])

  async function connect(
    integrationId: string,
    config?: Record<string, string>
  ): Promise<void> {
    const integration = localMCPStorage.getIntegration(integrationId)
    if (!integration) return
    // Written as `pending`, not `connected`. Whether it worked is the daemon's
    // to say, and the refresh below asks — claiming success here is how the
    // stored string came to disagree with reality in the first place.
    const updated = localMCPStorage.updateIntegration(integrationId, {
      status: 'pending',
      connectedAt: new Date().toISOString(),
      config: config ?? integration.config,
    })
    await discoverTools(updated)
    await refreshLive()
  }

  function disconnect(integrationId: string): void {
    localMCPStorage.updateIntegration(integrationId, {
      status: 'disconnected',
      config: undefined,
    })
    // Deliberately no live refresh: the daemon may still hold a working
    // credential, and this is the user saying they no longer want it used.
    // Re-deriving here would immediately overwrite their decision.
    live.current = (live.current ?? []).filter(
      (s) => s.type !== localMCPStorage.getIntegration(integrationId)?.type,
    )
    setIntegrations(merge(localMCPStorage.listIntegrations(), live.current))
  }

  function updateConfig(
    integrationId: string,
    config: Record<string, string>
  ): void {
    localMCPStorage.updateIntegration(integrationId, { config })
    reload()
  }

  return { integrations, loading, connect, disconnect, updateConfig, reload, refreshLive }
}
