import { useEffect, useState } from 'react'
import { flowTradeApi } from './api.js'

export function ProviderStatusBadge() {
  const [config, setConfig]   = useState(null)
  const [health, setHealth]   = useState(null)
  const [status, setStatus]   = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [cfg, h, st] = await Promise.all([
          flowTradeApi.getProviderConfig(),
          flowTradeApi.getProviderHealth().catch(() => null),
          flowTradeApi.getStatus().catch(() => null),
        ])
        if (!cancelled) { setConfig(cfg); setHealth(h); setStatus(st) }
      } catch {
        if (!cancelled) setConfig(null) // daemon/provider config unreadable
      } finally { if (!cancelled) setLoading(false) }
    }
    load()
    const timer = setInterval(load, 30_000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [])

  // Only stay invisible on the very first paint before any attempt resolves.
  if (loading && !config) return null

  // Couldn't read provider config — show an explicit unknown badge rather than
  // vanishing. A disappearing LIVE/SIM cue is itself a safety gap.
  if (!config) {
    return (
      <span
        title="Provider status unavailable — daemon unreachable"
        className="inline-flex items-center gap-1 text-[11px] font-bold tracking-widest px-2 py-[3px] rounded-full border uppercase text-amber-300 bg-amber-500/10 border-amber-400/30"
      >
        ⚠ STATUS?
      </span>
    )
  }

  const provider = config.provider ?? 'local'
  const env      = config.environment ?? 'sim'
  const isLive   = env === 'live'
  // Unknown health (no payload) is amber, not green — never imply "healthy".
  const healthState = health == null ? 'unknown' : health.healthy === false ? 'down' : 'ok'
  const healthDot   = healthState === 'ok' ? 'bg-emerald-400' : healthState === 'down' ? 'bg-red-400' : 'bg-amber-400'
  const sipDown     = status?.sipVolumeAvailable === false

  return (
    <div className="flex items-center gap-1.5">
      {/* Combined environment + provider badge */}
      <span
        className={`inline-flex items-center gap-1.5 text-[11px] font-bold tracking-widest px-2 py-[3px] rounded-full border uppercase ${
          isLive
            ? 'text-red-300 bg-red-500/15 border-red-400/40'
            : 'text-emerald-300 bg-emerald-500/10 border-emerald-400/25'
        }`}
        title={provider !== 'local' ? (health?.message ?? (healthState === 'unknown' ? 'Provider health unknown' : `Alpaca account active`)) : undefined}
      >
        {isLive ? '⚠ LIVE' : 'SIM'}
        {provider !== 'local' && (
          <>
            <span className="opacity-25 font-light">·</span>
            <span className={`h-1.5 w-1.5 rounded-full ${healthDot} flex-shrink-0`} />
            <span className="font-normal tracking-normal normal-case opacity-70">{provider}</span>
          </>
        )}
      </span>

      {/* SIP degradation — volume gating is running on IEX only */}
      {sipDown && (
        <span
          className="inline-flex items-center gap-1 text-[10px] text-amber-300/80"
          title="SIP feed unavailable (free tier) — volume confirmation is running on IEX volume only"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          IEX vol
        </span>
      )}
    </div>
  )
}
