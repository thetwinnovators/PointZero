// src/venture-intel/api.js
// Client for the Venture Flow intelligence loop.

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

export const ventureIntelApi = {
  getStats:      ()      => req('GET', '/venture-intel/stats'),
  getCandidates: ()      => req('GET', '/venture-intel/candidates'),
  getCandidate:  (id)    => req('GET', `/venture-intel/candidates/${id}`),
  ingest:        (s)     => req('POST', '/venture-intel/signals', s),
  recordContradictions: (id, contradictions) =>
    req('POST', `/venture-intel/candidates/${id}/contradictions`, { contradictions }),
  dismiss:       (id, reason) => req('POST', `/venture-intel/candidates/${id}/dismiss`, { reason }),
  draft:         (id)    => req('POST', `/venture-intel/candidates/${id}/draft`, {}),
  reject:        (id, reason) => req('POST', `/venture-intel/candidates/${id}/reject`, { reason }),

  approveProblem: (problem, card, edits) =>
    req('POST', '/venture-intel/problems/approve', { problem, card, edits }),
  getProblems:   (status) => req('GET', `/venture-intel/problems${status ? `?status=${status}` : ''}`),
  crossCheck:    (id)     => req('GET', `/venture-intel/problems/${id}/cross-check`),
  startSprint:   (id)     => req('POST', `/venture-intel/problems/${id}/start-sprint`, {}),

  getSolutions:  ()       => req('GET', '/venture-intel/solutions'),
  recordSolution:(s)      => req('POST', '/venture-intel/solutions', s),
  approvePatterns:(id, approved = true) =>
    req('POST', `/venture-intel/solutions/${id}/approve-patterns`, { approved }),

  recordOutcome: (o)      => req('POST', '/venture-intel/outcomes', o),
  getOutcomes:   (pid)    => req('GET', `/venture-intel/outcomes${pid ? `?problemId=${pid}` : ''}`),
  getLearning:   ()       => req('GET', '/venture-intel/learning'),

  getSettings:   ()       => req('GET', '/venture-intel/settings'),
  patchSettings: (p)      => req('PATCH', '/venture-intel/settings', p),
  setAutosave:   (category, enabled) => req('POST', '/venture-intel/settings/autosave', { category, enabled }),
  getAudit:      (q = {}) => req('GET', `/venture-intel/audit?${new URLSearchParams(q)}`),
}

/** The maturity ladder, spelled out for the UI. Showing the rungs is the point:
 *  the user should be able to see that a complaint is not yet a problem. */
export const MATURITY = {
  single_observation:      { label: 'Single observation',   color: '#6b7280', rank: 0 },
  recurring_signal:        { label: 'Recurring signal',     color: '#fbbf24', rank: 1 },
  validated_pain_point:    { label: 'Validated pain point', color: '#38bdf8', rank: 2 },
  high_confidence_problem: { label: 'High-confidence',      color: '#34d399', rank: 3 },
  confirmed_opportunity:   { label: 'Confirmed opportunity', color: '#6ee7b7', rank: 4 },
}

export const RECOMMENDATION = {
  monitor_signal:            { label: 'Monitor',                  color: '#6b7280' },
  collect_more_evidence:     { label: 'Collect more evidence',    color: '#fbbf24' },
  research_market:           { label: 'Research the market',      color: '#fbbf24' },
  validate_with_users:       { label: 'Validate with users',      color: '#38bdf8' },
  review_historical_solutions:{ label: 'Review past solutions',   color: '#a78bfa' },
  create_problem_brief:      { label: 'Create a problem brief',   color: '#34d399' },
  start_innovation_sprint:   { label: 'Start an innovation sprint', color: '#6ee7b7' },
  prototype_solution:        { label: 'Prototype',                color: '#34d399' },
  run_pilot:                 { label: 'Run a pilot',              color: '#34d399' },
  do_not_pursue:             { label: 'Do not pursue',            color: '#6b7280' },
}

export const MATCH_TYPE = {
  direct_match:          { label: 'Direct match',          color: '#34d399' },
  similar_pattern:       { label: 'Similar pattern',       color: '#38bdf8' },
  partial_match:         { label: 'Partial match',         color: '#fbbf24' },
  contradictory_evidence:{ label: 'Argues against',        color: '#fb7185' },
  no_relevant_history:   { label: 'No relevant history',   color: '#6b7280' },
}

export const CONFIDENCE = {
  weak:            { label: 'Weak',            color: '#6b7280' },
  emerging:        { label: 'Emerging',        color: '#fbbf24' },
  validated:       { label: 'Validated',       color: '#38bdf8' },
  high_confidence: { label: 'High confidence', color: '#34d399' },
}
