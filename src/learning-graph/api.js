// src/learning-graph/api.js
// Client for the persistent learning graph.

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
  } catch { _infoCache = null; return null }
}

async function req(method, path, body) {
  const info = await getDaemonInfo()
  if (!info) {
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
    try { const j = await res.json(); detail = j?.error ?? '' } catch {}
    const err = new Error(detail || `${method} ${path} → ${res.status}`)
    err.status = res.status
    throw err
  }
  return res.status === 204 ? undefined : res.json()
}

export const learningGraphApi = {
  getStats:   ()        => req('GET', '/learning-graph/stats'),
  getGraph:   (q = {})  => req('GET', `/learning-graph/graph?${new URLSearchParams(q)}`),
  learn:      (input)   => req('POST', '/learning-graph/learn', input),

  /** Everything held for a decision, regardless of when it was learned. Not
   *  the brief's needsReview, which is window-scoped and only ever contained
   *  contradictions. */
  getPending: ()        => req('GET', '/learning-graph/pending'),

  getNode:    (id)      => req('GET', `/learning-graph/nodes/${id}`),
  confirmNode:(id)      => req('POST', `/learning-graph/nodes/${id}/confirm`, {}),
  setNodeStatus: (id, status, reason) => req('POST', `/learning-graph/nodes/${id}/status`, { status, reason }),

  edgeEvidence: (id)    => req('GET', `/learning-graph/edges/${id}/evidence`),
  confirmEdge:  (id)    => req('POST', `/learning-graph/edges/${id}/confirm`, {}),
  rejectEdge:   (id, reason) => req('POST', `/learning-graph/edges/${id}/reject`, { reason }),

  getEvents:  (q = {})  => req('GET', `/learning-graph/events?${new URLSearchParams(q)}`),
  markRead:   (ids)     => req('POST', '/learning-graph/events/read', { ids }),
  acknowledge:(id)      => req('POST', `/learning-graph/events/${id}/acknowledge`, {}),

  getBrief:   (q = {})  => req('GET', `/learning-graph/brief?${new URLSearchParams(q)}`),
  markVisited:()        => req('POST', '/learning-graph/visited', {}),

  getDuplicates: ()     => req('GET', '/learning-graph/duplicates'),
  merge:      (keepId, mergeId) => req('POST', '/learning-graph/merge', { keepId, mergeId }),
  keepSeparate: (aId, bId) => req('POST', '/learning-graph/keep-separate', { aId, bId }),
  runMaintenance: ()    => req('POST', '/learning-graph/maintenance', {}),

  /** What runs on its own, when it last ran, and what it found. Separate from
   *  the graph itself: an empty graph and a stopped ingest loop look identical
   *  from the outside, and they call for completely different responses. */
  getProducerStatus: () => req('GET', '/producers/status'),

  getSettings:()        => req('GET', '/learning-graph/settings'),
  patchSettings: (p)    => req('PATCH', '/learning-graph/settings', p),
  setAutosave: (category, enabled) => req('POST', '/learning-graph/settings/autosave', { category, enabled }),
}

/** How each confidence band is drawn. A weak inference must never look like a
 *  confirmed fact — that is the whole point of banding. */
export const BAND_STYLE = {
  candidate: { label: 'Candidate', color: '#6b7280', dash: '3 3', opacity: 0.25, width: 1 },
  inferred:  { label: 'Inferred',  color: '#a78bfa', dash: '4 3', opacity: 0.5,  width: 1 },
  supported: { label: 'Supported', color: '#38bdf8', dash: null,  opacity: 0.75, width: 2 },
  strong:    { label: 'Confirmed', color: '#34d399', dash: null,  opacity: 1,    width: 3 },
}

export const EVENT_STYLE = {
  node_created:            { label: 'New',           color: '#34d399' },
  topic_detected:          { label: 'New topic',     color: '#34d399' },
  problem_detected:        { label: 'Problem',       color: '#fb7185' },
  insight_generated:       { label: 'Insight',       color: '#fbbf24' },
  relationship_discovered: { label: 'New link',      color: '#38bdf8' },
  edge_created:            { label: 'New link',      color: '#38bdf8' },
  edge_strengthened:       { label: 'Strengthened',  color: '#34d399' },
  edge_weakened:           { label: 'Weakened',      color: '#9ca3af' },
  edge_contradicted:       { label: 'Contradicted',  color: '#fb7185' },
  evidence_added:          { label: 'More evidence', color: '#7dd3fc' },
  solution_matched:        { label: 'Pattern match', color: '#a78bfa' },
  node_confirmed:          { label: 'Confirmed',     color: '#34d399' },
  user_approved:           { label: 'Approved',      color: '#34d399' },
  user_rejected:           { label: 'Rejected',      color: '#9ca3af' },
  revalidation_required:   { label: 'Check again',   color: '#fbbf24' },
  nodes_merged:            { label: 'Merged',        color: '#a78bfa' },
  node_archived:           { label: 'Archived',      color: '#6b7280' },
  node_updated:            { label: 'Updated',       color: '#7dd3fc' },
  node_deleted:            { label: 'Deleted',       color: '#6b7280' },
  edge_removed:            { label: 'Removed',       color: '#6b7280' },
}

export const relativeTime = (iso) => {
  if (!iso) return '—'
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms)) return '—'
  const m = Math.floor(ms / 60_000), h = Math.floor(m / 60), d = Math.floor(h / 24)
  if (d > 0) return `${d}d ago`
  if (h > 0) return `${h}h ago`
  if (m > 0) return `${m}m ago`
  return 'just now'
}
