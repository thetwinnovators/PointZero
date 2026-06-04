// src/components/moneyFlow/v2/ConnectionCard.jsx
//
// One Flow.AI connection card (§1.5), rendered identically to the MCP
// IntegrationCard ("FlowAgent" card) so every card on the Connections page
// shares one design: a clickable glass-panel with a square icon tile, name +
// one-line description, a status badge top-right, and a muted footer line.
// Clicking the card opens the shared ConnectionModal (how to connect when
// disconnected, what Flow AI can do when connected).

// Palette mirrors the shared IntegrationStatusBadge (teal / grey / rose /
// amber) so the status dot + label are visually identical across all cards.
const STATE = {
  connected:          { dot: '#2dd4bf', text: '#5eead4', label: 'Connected' },
  configured_offline: { dot: 'rgba(255,255,255,0.30)', text: 'rgba(255,255,255,0.40)', label: 'Offline' },
  needs_reauth:       { dot: '#fbbf24', text: '#fcd34d', label: 'Needs reconnect', pulse: true },
  not_configured:     { dot: 'rgba(255,255,255,0.30)', text: 'rgba(255,255,255,0.40)', label: 'Not set up' },
  error:              { dot: '#fb7185', text: '#fda4af', label: 'Error' },
  unknown:            { dot: '#fbbf24', text: '#fcd34d', label: 'Checking…', pulse: true },
}

function timeAgo(iso) {
  if (!iso) return null
  const ms = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(ms) || ms < 0) return null
  const m = Math.floor(ms / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export default function ConnectionCard({ provider, status, onOpen }) {
  const s = status?.status || 'unknown'
  const meta = STATE[s] || STATE.unknown
  const Icon = provider.Icon
  const rel = timeAgo(status?.last_success)

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.() } }}
      className="glass-panel cursor-pointer rounded-lg p-4 shadow-none transition-all hover:brightness-110 hover:shadow-[0_8px_40px_rgba(0,0,0,0.45)] focus:outline-none focus-visible:ring-1 focus-visible:ring-white/20"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.06] text-white/70">
            {Icon ? <Icon size={18} aria-hidden="true" /> : null}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-white/90">{provider.label}</div>
            <div className="mt-0.5 line-clamp-1 text-[11px] text-white/45">{provider.description}</div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium" style={{ color: meta.text }}>
          <span
            className={`h-1.5 w-1.5 rounded-full ${meta.pulse ? 'animate-pulse' : ''}`}
            style={{ background: meta.dot }}
            aria-hidden="true"
          />
          {meta.label}
        </span>
      </div>

      <div className="mt-3 line-clamp-1 text-[11px] text-white/35">
        {status?.detail || provider.backend_label}
        {rel ? ` · ${rel}` : ''}
      </div>
    </div>
  )
}
