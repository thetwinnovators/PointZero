// src/lib/money/palette.js
//
// Flow Agent — Money Flow brand palette. Single source of truth for the v2
// color language. Rules of thumb:
//   • PURPLE on primary actions only (buttons, key CTAs).
//   • TEAL reserved for data accents (graphs, positive / on-track).
//   • MAGENTA is the signature highlight (FlowRing, saved / completed).
//   • MAROON is the only negative / over-budget color (never bright red/orange).
//   • No yellow, orange, vivid red, or glow.

export const PALETTE = {
  // ── Surfaces (dark -> light) ──
  canvas: '#05070f', // app background
  deep: '#0b0d18', // popovers, raised panels, dropdowns
  glass: 'rgba(255,255,255,0.04)', // standard card fill (.glass-panel)
  glassStrong: 'rgba(255,255,255,0.06)', // modals / floating menus
  border: 'rgba(255,255,255,0.11)',

  // ── Brand accents ──
  purple: '#a855f7', // PRIMARY ACTIONS only
  magenta: '#d946ef', // signature highlight — FlowRing, saved / completed
  teal: '#2dd4bf', // DATA ACCENTS only — graphs, positive, on-track
  lavender: '#a78bfa', // secondary data / projections

  // ── Semantic ──
  success: '#22c55e', // confirmations (green)
  danger: '#9e2a3b', // negative / over-budget (maroon)

  // ── Text on dark ──
  textPrimary: 'rgba(255,255,255,0.92)',
  textSecondary: 'rgba(255,255,255,0.62)',
  textTertiary: 'rgba(255,255,255,0.38)',
}

// Ordered groups for rendering a swatch reference.
export const PALETTE_GROUPS = [
  {
    label: 'Surfaces',
    swatches: [
      { name: 'canvas', value: PALETTE.canvas, note: 'app background' },
      { name: 'deep', value: PALETTE.deep, note: 'popovers / raised' },
      { name: 'glass', value: PALETTE.glass, note: 'card fill' },
      { name: 'glass+', value: PALETTE.glassStrong, note: 'modals / floating' },
    ],
  },
  {
    label: 'Brand',
    swatches: [
      { name: 'purple', value: PALETTE.purple, note: 'primary actions' },
      { name: 'teal', value: PALETTE.teal, note: 'data accents' },
      { name: 'magenta', value: PALETTE.magenta, note: 'highlight / FlowRing' },
      { name: 'lavender', value: PALETTE.lavender, note: 'secondary data' },
    ],
  },
  {
    label: 'Semantic',
    swatches: [
      { name: 'success', value: PALETTE.success, note: 'confirmations' },
      { name: 'danger', value: PALETTE.danger, note: 'maroon · negative' },
    ],
  },
]
