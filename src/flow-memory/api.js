// src/flow-memory/api.js
// Client for the permissioned memory API. Mirrors flow-trade/api.js: reads the
// daemon port + token via the Vite proxy, then talks to the daemon.

let _infoCache = null
let _infoCacheTs = 0
const INFO_TTL = 30_000

async function getDaemonInfo() {
  const now = Date.now()
  if (_infoCache && now - _infoCacheTs < INFO_TTL) return _infoCache
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) { _infoCache = null; return null }
    _infoCache = await r.json()
    _infoCacheTs = now
    return _infoCache
  } catch {
    _infoCache = null
    return null
  }
}

async function req(method, path, body) {
  const info = await getDaemonInfo()
  if (!info) {
    // Distinguishable on purpose — a caller must be able to tell "daemon
    // unreachable" from "you have no memories".
    const err = new Error('FlowAgent daemon not running')
    err.code = 'daemon_unreachable'
    throw err
  }
  const headers = { authorization: `Bearer ${info.token}` }
  if (body != null) headers['content-type'] = 'application/json'
  const res = await fetch(`/api/daemon-proxy${path}`, {
    method, headers, body: body != null ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let detail = ''
    try { const j = await res.json(); detail = j?.error ?? j?.message ?? '' } catch {}
    const err = new Error(detail || `${method} ${path} → ${res.status}`)
    err.status = res.status
    throw err
  }
  if (res.status === 204) return undefined
  return res.json()
}

export const flowMemoryApi = {
  // Catalogue + counts
  getCategories: ()          => req('GET', '/flow-memory/categories'),
  getStats:      ()          => req('GET', '/flow-memory/stats'),

  // The permission gate
  suggest:       (input)     => req('POST', '/flow-memory/suggest', input),
  preview:       (input)     => req('POST', '/flow-memory/preview', input),

  // Pending review queue
  getSuggestions: (all = false) => req('GET', `/flow-memory/suggestions${all ? '?all=true' : ''}`),
  approve:       (id, edits) => req('POST', `/flow-memory/suggestions/${id}/approve`, { edits }),
  reject:        (id, reason) => req('POST', `/flow-memory/suggestions/${id}/reject`, { reason }),
  defer:         (id, hours) => req('POST', `/flow-memory/suggestions/${id}/defer`, { hours }),
  clearQueue:    ()          => req('POST', '/flow-memory/suggestions/clear', {}),

  // Memories
  getMemories:   (q = {})    => req('GET', `/flow-memory/memories?${new URLSearchParams(q)}`),
  getUsable:     (domain)    => req('GET', `/flow-memory/usable${domain ? `?domain=${domain}` : ''}`),
  getMemory:     (id)        => req('GET', `/flow-memory/memories/${id}`),
  createMemory:  (input)     => req('POST', '/flow-memory/memories', input),
  updateMemory:  (id, patch) => req('PATCH', `/flow-memory/memories/${id}`, patch),
  pause:         (id, reason) => req('POST', `/flow-memory/memories/${id}/pause`, { reason }),
  archive:       (id)        => req('POST', `/flow-memory/memories/${id}/archive`, {}),
  restore:       (id)        => req('POST', `/flow-memory/memories/${id}/restore`, {}),
  remove:        (id, reason) => req('POST', `/flow-memory/memories/${id}/delete`, { reason }),
  undo:          (id)        => req('POST', `/flow-memory/memories/${id}/undo`, {}),
  revalidate:    (id, v)     => req('POST', `/flow-memory/memories/${id}/revalidate`, v),
  markUsed:      (ids, reason) => req('POST', '/flow-memory/used', { ids, reason }),
  sweepRevalidation: ()      => req('POST', '/flow-memory/sweep-revalidation', {}),

  // Settings
  getSettings:   ()          => req('GET', '/flow-memory/settings'),
  patchSettings: (patch)     => req('PATCH', '/flow-memory/settings', patch),
  setAutosave:   (category, enabled) => req('POST', '/flow-memory/settings/autosave', { category, enabled }),
  disableAllAutosave: ()     => req('POST', '/flow-memory/settings/autosave/disable-all', {}),
  setMuted:      (category, muted) => req('POST', '/flow-memory/settings/mute', { category, muted }),

  // Research topics
  getTopics:     (status)    => req('GET', `/flow-memory/topics${status ? `?status=${status}` : ''}`),
  createTopic:   (t)         => req('POST', '/flow-memory/topics', t),
  updateTopic:   (id, patch) => req('PATCH', `/flow-memory/topics/${id}`, patch),
  deleteTopic:   (id)        => req('DELETE', `/flow-memory/topics/${id}`),

  // Trends
  recordSignal:  (sig)       => req('POST', '/flow-memory/signals', sig),
  getTrends:     (q = {})    => req('GET', `/flow-memory/trends?${new URLSearchParams(q)}`),
  declineTrend:  (subject)   => req('POST', '/flow-memory/trends/decline', { subject }),

  // Audit + privacy
  getAudit:      (q = {})    => req('GET', `/flow-memory/audit?${new URLSearchParams(q)}`),
  exportAll:     ()          => req('GET', '/flow-memory/export'),
  purge:         (domain)    => req('POST', '/flow-memory/purge', { domain }),
}

export const CATEGORY_LABEL = {
  strategy_rule:       'Strategy Rule',
  pattern_performance: 'Pattern Performance',
  market_context:      'Market Context',
  risk_rule:           'Risk Rule',
  trade_lesson:        'Trade Lesson',
  user_preference:     'User Preference',
  research_topic:      'Research Topic',
  research_finding:    'Confirmed Finding',
  trend_topic:         'Trend Topic',
  source_preference:   'Source Preference',
}

export const CONFIDENCE_STYLE = {
  experimental:      { label: 'Experimental',       color: '#9ca3af', bg: 'rgba(156,163,175,0.12)' },
  emerging:          { label: 'Emerging',           color: '#fbbf24', bg: 'rgba(251,191,36,0.12)' },
  validated:         { label: 'Validated',          color: '#38bdf8', bg: 'rgba(56,189,248,0.12)' },
  high_confidence:   { label: 'High Confidence',    color: '#34d399', bg: 'rgba(52,211,153,0.12)' },
  needs_revalidation:{ label: 'Needs Revalidation', color: '#fb7185', bg: 'rgba(251,113,133,0.12)' },
}

export const STATUS_STYLE = {
  active:             { label: 'Active',             color: '#34d399' },
  pending_review:     { label: 'Pending review',     color: '#fbbf24' },
  paused:             { label: 'Paused',             color: '#9ca3af' },
  needs_revalidation: { label: 'Needs revalidation', color: '#fb7185' },
  archived:           { label: 'Archived',           color: '#6b7280' },
  deleted:            { label: 'Deleted',            color: '#6b7280' },
}

/**
 * Show the autosave confirmation required by the spec: non-blocking, with Undo
 * and a way through to the record. Kept here so every caller produces the same
 * confirmation rather than inventing its own.
 */
export async function showAutosaveToast(memory, { showToast, navigate, onUndone }) {
  showToast({
    severity: 'success',
    title: `Saved to ${memory.domain === 'flow_trade' ? 'Flow Trade' : 'Research'} Memory`,
    body: memory.title,
    durationMs: 12_000,
    actions: [
      {
        label: 'Undo',
        onClick: async (toastId) => {
          try {
            await flowMemoryApi.undo(memory.id)
            onUndone?.(memory)
            showToast({ severity: 'info', title: 'Save undone', body: memory.title, durationMs: 4_000 })
          } catch (e) {
            showToast({ severity: 'warning', title: 'Could not undo', body: e?.message ?? String(e) })
          }
          import('../notifications/toastStore.js').then((m) => m.dismissToast(toastId))
        },
      },
      {
        label: 'View Memory',
        onClick: (toastId) => {
          // Memory Center is a section of the Knowledge Base, not its own page.
          navigate?.(`/memory?tab=flowai&mtab=${memory.domain}&focus=${memory.id}`)
          import('../notifications/toastStore.js').then((m) => m.dismissToast(toastId))
        },
      },
    ],
  })
}
