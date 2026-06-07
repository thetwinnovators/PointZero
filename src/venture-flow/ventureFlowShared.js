// src/venture-flow/ventureFlowShared.js
// Constants and small helpers shared between VentureFlow.jsx and VentureFlowDetail.jsx.
// Single source of truth — update here, both views pick it up.

// ── Wedge taxonomy ────────────────────────────────────────────────────────────

export const WEDGE_LABELS = {
  TRUCKING:         '🚛 Trucking',
  LAW:              '⚖️ Law',
  REAL_ESTATE:      '🏠 Real Estate',
  PERSONAL_FINANCE: '💰 Personal Finance',
  CONSUMER_FINANCE: '💰 Consumer Finance',
  FINTECH:          '💳 Fintech',
  HEALTHCARE:       '🏥 Healthcare',
  EDUCATION:        '📚 Education',
  ECOMMERCE:        '🛒 E-Commerce',
  HOSPITALITY:      '🏨 Hospitality',
  // Prompt-defined tags
  LOGISTICS_OPS:    '🚚 Logistics & Ops',
  CREATOR_ECONOMY:  '🎨 Creator Economy',
  B2B_SAAS:         '💼 B2B SaaS',
  HEALTH_WELLNESS:  '🏃 Health & Wellness',
  LEGAL_COMPLIANCE: '⚖️ Legal & Compliance',
  HR_PRODUCTIVITY:  '🧑‍💼 HR & Productivity',
  EDTECH:           '📚 EdTech',
}

export function wedgeLabel(wedge) {
  if (!wedge) return null
  if (WEDGE_LABELS[wedge]) return WEDGE_LABELS[wedge]
  // Unknown tag — "PERSONAL_FINANCE" → "Personal Finance"
  return wedge
    .replace(/[\s-]+/g, '_')
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
}

// ── Scorecard driver/detractor normalization ──────────────────────────────────
// Backward-compat: older scorecards stored drivers/detractors as plain strings;
// newer ones store { label, detail }. Normalize either shape to { label, detail }.
export function normalizeScoreEntry(entry) {
  if (entry && typeof entry === 'object') {
    return {
      label:  entry.label ?? entry.title ?? entry.name ?? '',
      detail: entry.detail ?? entry.description ?? null,
    }
  }
  return { label: String(entry ?? ''), detail: null }
}

// ── Time formatting ───────────────────────────────────────────────────────────

export function timeAgo(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

// ── Status badge definitions ──────────────────────────────────────────────────
// C3: 'partial' is renamed to 'legacy' so it cannot be confused with a runtime
// status. Backward-compat alias keeps old stored items rendering correctly.

export const STATUS_BADGE = {
  draft:    { label: 'Draft',    bg: 'rgba(148,163,184,0.12)', color: '#94a3b8',              border: 'rgba(148,163,184,0.2)'  },
  legacy:   { label: 'Legacy',   bg: 'rgba(148,163,184,0.12)', color: '#94a3b8',              border: 'rgba(148,163,184,0.2)'  },
  running:  { label: 'Running',  bg: 'rgba(99,102,241,0.12)',  color: 'var(--color-info)',     border: 'rgba(99,102,241,0.25)'  },
  complete: { label: 'Complete', bg: 'rgba(13,148,136,0.12)',  color: 'var(--color-success)',  border: 'rgba(45,212,191,0.2)'   },
  partial:  { label: 'Partial',  bg: 'rgba(245,158,11,0.12)', color: 'var(--color-warning)',  border: 'rgba(245,158,11,0.3)'   },
  failed:   { label: 'Failed',   bg: 'rgba(239,68,68,0.12)',   color: 'var(--color-danger)',   border: 'rgba(239,68,68,0.2)'    },
}
