import { useEffect, useState } from 'react'
import { flowTradeApi } from './api.js'

export function ProviderStatusBadge() {
  const [config, setConfig]   = useState(null)
  const [health, setHealth]   = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [cfg, h] = await Promise.all([
          flowTradeApi.getProviderConfig(),
          flowTradeApi.getProviderHealth(),
        ])
        if (!cancelled) { setConfig(cfg); setHealth(h) }
      } catch { /* daemon offline */ }
      finally { if (!cancelled) setLoading(false) }
    }
    load()
    const timer = setInterval(load, 30_000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [])

  if (loading || !config) return null

  const provider = config.provider ?? 'local'
  const env      = config.environment ?? 'sim'
  const isLive   = env === 'live'
  const healthy  = health?.healthy !== false

  return (
    <div className="flex items-center gap-1.5">
      {/* Environment badge */}
      <span
        className={`inline-flex items-center gap-1 text-[10px] font-bold tracking-widest px-2 py-0.5 rounded-full border uppercase ${
          isLive
            ? 'text-red-300 bg-red-500/15 border-red-400/40'
            : 'text-emerald-300 bg-emerald-500/10 border-emerald-400/25'
        }`}
      >
        {isLive ? '⚠ LIVE' : 'SIM'}
      </span>

      {/* Provider name + health dot */}
      {provider !== 'local' && (
        <span
          className="inline-flex items-center gap-1 text-[10px] text-white/50"
          title={health?.message ?? ''}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${healthy ? 'bg-emerald-400' : 'bg-red-400'}`}
          />
          {provider}
        </span>
      )}
    </div>
  )
}
