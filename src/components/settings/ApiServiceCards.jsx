// src/components/settings/ApiServiceCards.jsx
//
// One read-only API-key service status card (Higgsfield, ElevenLabs, Buffer,
// VirusTotal, Tickblaze, Gmail IMAP). Keys live in .env / connections.json, so this
// is a status-only card (no secret inputs) using the same layout as the MCP
// IntegrationCard. Data (incl. the iconKey) comes from the useApiServices hook;
// clicking the card opens the shared ConnectionModal via onOpen.

import { SERVICE_ICONS } from './serviceIcons.jsx'

export function ServiceCard({ service, onOpen }) {
  const checking = service.connected === null
  const ok = service.connected === true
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
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.06]">
            {SERVICE_ICONS[service.iconKey]}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-white/90">{service.name}</div>
            <div className="mt-0.5 line-clamp-1 text-[11px] text-white/45">{service.desc}</div>
          </div>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium ${ok ? 'text-teal-300' : 'text-white/40'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-teal-400' : 'bg-white/30'} ${checking ? 'animate-pulse' : ''}`} />
          {checking ? 'Checking…' : ok ? 'Connected' : 'Not connected'}
        </span>
      </div>
      {/* The env name, unless the service knows something more useful. A green
          dot alone cannot distinguish a token that works from one that works
          and reaches nothing, and that difference is the whole point of the
          card. */}
      <div className={`mt-3 line-clamp-1 text-[11px] ${service.detailTone === 'warn' ? 'text-amber-300/70' : 'text-white/35'}`}>
        {service.detail || service.env}
      </div>
    </div>
  )
}
