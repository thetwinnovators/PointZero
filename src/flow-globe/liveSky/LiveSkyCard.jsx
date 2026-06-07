// src/flow-globe/liveSky/LiveSkyCard.jsx
// Collapsed + expanded flight card for the Live Sky side panel.
// Collapsed: airline/flight badge + route row + dep/arr progress bar.
// Expanded: adds relevance reason + 4 actions.

import { Bookmark, Navigation, MapPin, MessageSquare } from 'lucide-react'
import { openChatWithMessage } from '../../lib/chatPanelState.js'

// ── Airplane SVG (top-down, heading-right when rotated 90°) ──────────────────
const PLANE_PATH = 'M462.947 792.686C432.816 787.396 407.19 782.095 406 780.904C403.868 778.772 418.149 698.614 420.661 698.614C423.061 698.614 507.613 764.091 515.852 772.33C524.168 780.646 526.569 793.465 520.877 799.157C519.146 800.888 493.078 797.976 462.947 792.686ZM718.981 578.641C712.166 575.843 645.073 544.068 569.886 508.03C494.699 471.992 431.762 442.172 430.027 441.762C428.292 441.352 426.894 400.416 426.921 350.792L426.97 260.566L441.728 272.159C449.844 278.535 460.634 287.882 465.706 292.93C474.675 301.846 475.021 301.855 478.323 293.025C481.172 285.406 483.605 283.667 493.431 282.228C499.872 281.284 509.155 282.417 514.059 284.746C522.104 288.566 522.991 291.489 523.136 314.661L523.296 340.344L556.14 367.657L588.984 394.97L594.152 387.219C600.22 378.116 618.751 374.617 629.027 380.632C634.083 383.593 635.887 390.739 636.422 409.94L637.13 435.333L682.38 472.468C707.267 492.892 729.844 513.25 732.552 517.708C738.099 526.84 739.734 575.366 734.666 580.434C732.854 582.246 725.796 581.439 718.981 578.641ZM368.942 834.311C359.604 834.311 353.891 817.741 341.956 756.049C334.757 718.84 327.797 680.426 326.49 670.687C322.976 644.517 322.468 117.682 325.926 86.0122C329.956 49.0991 338.712 24.0401 352.344 10.4082C358.427 4.32575 365.877 -0.348691 368.9 0.0204649C386.08 2.11776 400.771 23.7349 408.87 58.8318C414.168 81.7959 416.953 621.313 412.003 666.014C407.078 710.499 383.234 823.308 377.557 828.986C374.628 831.915 370.751 834.311 368.942 834.311ZM278.579 792.225C243.245 798.313 220.654 800.338 217.972 797.656C215.62 795.304 215.002 788.731 216.599 783.049C219.221 773.716 224.178 769.142 267.925 735.687C294.558 715.319 317.024 698.646 317.849 698.634C318.675 698.622 322.851 717.492 327.13 740.566L334.91 782.518L278.579 792.225ZM163.248 511.013C82.2622 549.44 13.7436 581.4 10.9848 582.033C2.97928 583.872 1.27341 579.805 0.28938 556.535C-1.18689 521.619 1.05017 518.221 54.8474 473.68L101.071 435.41L101.244 412.52C101.444 386.133 107.887 376.901 125.713 377.457C134.559 377.733 138.889 379.955 143.206 386.431L148.944 395.037L181.594 368.331L214.244 341.625L214.961 315.899C215.356 301.749 217.496 288.356 219.717 286.134C224.572 281.279 251.279 280.741 255.839 285.408C257.613 287.235 259.678 291.446 260.416 294.779C261.553 299.913 265.537 297.814 286.485 281.047L311.212 261.255L311.542 350.978C311.723 400.326 311.562 440.801 311.183 440.923C310.805 441.044 244.233 472.585 163.248 511.013Z'

// ── Tier colours ─────────────────────────────────────────────────────────────
const TIER_COLORS = {
  teal:   { hex: '#2dd4bf', bg: 'rgba(45,212,191,0.14)', border: 'rgba(45,212,191,0.3)',  text: '#8df3e3' },
  indigo: { hex: '#818cf8', bg: 'rgba(129,140,248,0.14)', border: 'rgba(129,140,248,0.3)', text: '#c4ccff' },
  rose:   { hex: '#fb7185', bg: 'rgba(251,113,133,0.14)', border: 'rgba(251,113,133,0.3)', text: '#fcaebd' },
}

const BADGE_LABEL = {
  route:        'matched route',
  place:        'arriving',
  place_nearby: 'nearby arrival',
  alert:        'fare alert',
  tracked:      'tracked',
}

function AirplaneSVG({ color, size = 20, style = {} }) {
  return (
    <svg
      viewBox="0 0 738 835"
      width={size}
      height={size}
      style={{ color, ...style }}
      aria-hidden="true"
    >
      <path fill="currentColor" d={PLANE_PATH} />
    </svg>
  )
}

function fmt(v, unit) {
  if (v == null || v === 0) return '—'
  return `${Number(v).toLocaleString()} ${unit}`
}

export function LiveSkyCard({ flight, expanded, onToggle, onSave, onWatchRoute, onOpenDest }) {
  const tier  = TIER_COLORS[flight.tier] ?? TIER_COLORS.teal
  const pct   = Math.max(0, Math.min(1, flight.progress ?? 0.5))

  function handleAskFlowAI() {
    const msg = [
      `I'm looking at a live flight: ${flight.flightNo}`,
      flight.origin && flight.destination
        ? `flying from ${flight.origin} to ${flight.destination} (${flight.destCity ?? flight.destination}).`
        : '',
      flight.matchReason ? `Context: ${flight.matchReason}.` : '',
      'Can you give me travel or budget guidance for this destination?',
    ].filter(Boolean).join(' ')
    openChatWithMessage(msg)
  }

  return (
    <div
      className="rounded-xl mb-2 overflow-hidden cursor-pointer transition-all"
      style={{
        background:  expanded
          ? `linear-gradient(180deg, ${tier.bg}, rgba(255,255,255,0.02))`
          : 'rgba(255,255,255,0.03)',
        border:      expanded ? `1px solid ${tier.border}` : '1px solid rgba(255,255,255,0.07)',
        boxShadow:   expanded ? `0 4px 20px rgba(0,0,0,0.3)` : 'none',
      }}
      onClick={onToggle}
    >
      <div className="px-3 pt-3 pb-3">
        {/* ── Header row ───────────────────────────────────────────────── */}
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[12px] font-bold text-white/85">{flight.airline}</span>
          <span className="text-[11px] text-white/45 font-mono">{flight.flightNo}</span>
          <span
            className="ml-auto text-[10px] font-semibold px-2 py-0.5 rounded-full"
            style={{ background: tier.bg, color: tier.text, border: `1px solid ${tier.border}` }}
          >
            {BADGE_LABEL[flight.matchType] ?? flight.matchType}
          </span>
        </div>

        {/* ── Route + stats row ─────────────────────────────────────────── */}
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <div className="text-[16px] font-bold text-white leading-tight truncate">
            {flight.origin ?? '??'}{' '}
            <span className="text-white/35 font-normal mx-1">→</span>
            {flight.destination ?? '??'}{' '}
            <span className="text-[12px] font-medium text-white/50">{flight.destCity}</span>
          </div>
          <div className="text-[11px] text-white/50 flex-shrink-0 flex gap-2.5 tabular-nums">
            {flight.altitude > 0 && <span><span className="text-white/75 font-semibold">{flight.altitude.toLocaleString()}</span> ft</span>}
            {flight.speed    > 0 && <span><span className="text-white/75 font-semibold">{Math.round(flight.speed)}</span> kts</span>}
          </div>
        </div>

        {/* ── Progress bar ─────────────────────────────────────────────── */}
        <div className="flex items-center gap-2">
          <div className="text-[10px] text-white/40 flex-shrink-0">
            <span className="text-[9px] uppercase tracking-widest text-white/25 mr-1">DEP</span>
            {flight.depTime ?? '–:–'}
          </div>
          <div className="flex-1 relative" style={{ height: 4 }}>
            {/* Track */}
            <div className="absolute inset-0 rounded-full" style={{ background: 'rgba(255,255,255,0.1)' }} />
            {/* Fill */}
            <div
              className="absolute left-0 top-0 bottom-0 rounded-full"
              style={{ width: `${pct * 100}%`, background: tier.hex, opacity: 0.55 }}
            />
            {/* Airplane thumb */}
            <div
              className="absolute top-1/2"
              style={{
                left:      `${pct * 100}%`,
                transform: 'translate(-50%, -50%) rotate(90deg)',
                filter:    `drop-shadow(0 0 4px ${tier.hex})`,
              }}
            >
              <AirplaneSVG color={tier.hex} size={18} />
            </div>
          </div>
          <div className="text-[10px] text-white/40 flex-shrink-0">
            <span className="text-[9px] uppercase tracking-widest text-white/25 mr-1">ARR</span>
            {flight.arrTime ?? '–:–'}
          </div>
        </div>
      </div>

      {/* ── Expanded section ─────────────────────────────────────────────────── */}
      {expanded && (
        <div
          className="px-3 pb-3"
          onClick={e => e.stopPropagation()}
        >
          {/* Relevance reason */}
          {flight.matchReason && (
            <div className="flex items-start gap-1.5 mb-3 text-[11px]" style={{ color: tier.hex }}>
              <span className="flex-shrink-0 mt-px">◆</span>
              <span className="text-white/60">{flight.matchReason}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => onSave?.(flight)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors"
              style={{ background: 'rgba(129,140,248,0.18)', border: '1px solid rgba(129,140,248,0.35)', color: '#c4ccff' }}
            >
              <Bookmark size={11} /> Save flight
            </button>
            <button
              onClick={() => onWatchRoute?.(flight)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
              style={{ border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' }}
            >
              <Navigation size={11} /> Watch route
            </button>
            <button
              onClick={() => onOpenDest?.(flight)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
              style={{ border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' }}
            >
              <MapPin size={11} /> Open destination
            </button>
            <button
              onClick={handleAskFlowAI}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
              style={{ border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' }}
            >
              <MessageSquare size={11} /> Ask FlowAI
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
