// Browser client for /os/* — the FlowAgent OS runtime.
//
// Follows the same shape as systemApi.js: proxy prefix, token from
// /api/daemon/info, bearer header. Nothing here caches. Agent Watch has to
// report what the runtime is doing right now, and a cached snapshot is the
// mechanism by which a dashboard starts describing a system it is no longer
// connected to.

import { signal, signalResponse } from '../telemetry/signals.js'

const BASE = '/api/daemon-proxy'

async function getToken() {
  const r = await fetch('/api/daemon/info')
  if (!r.ok) throw new Error('daemon info unavailable')
  const info = await r.json()
  return info.token
}

async function call(path, method = 'GET', body) {
  const token = await getToken()
  // ── The content-type goes on only when there is content ────────────────────
  //
  // Fastify rejects `Content-Type: application/json` with an empty body before
  // the route is ever reached: FST_ERR_CTP_EMPTY_JSON_BODY, 400. Every POST
  // here that takes no body — advance, retry, refresh tools, pause, resume —
  // was sending exactly that, so none of them worked.
  //
  // It failed silently in the way that matters most: those are the buttons on a
  // blocked task's card. A person watching an agent sit blocked could press
  // Retry or Advance and get "Bad Request", with the daemon's own routes — which
  // handle a refusal carefully and explain themselves — never invoked at all.
  // The one path out of a blockage was the path that did not work.
  const headers = { Authorization: `Bearer ${token}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  if (!res.ok) {
    // Carry the daemon's own message through. A refusal to retry, or an
    // approval that was already answered, is a real answer the user needs to
    // read — flattening it into "HTTP 409" hides what happened.
    let detail = ''
    try { detail = (await res.json())?.error ?? '' } catch { /* no body */ }
    // Recorded as well as thrown. A thrown error reaches whichever component
    // made the call and no further, and some of these are made by a poll with
    // nowhere to put it — which is how every bodyless POST failing at 400 went
    // unnoticed while the buttons that used them did nothing.
    signalResponse('daemon', res, `The daemon (${path})`)
    if (detail) {
      signal({
        level: 'error', source: 'daemon',
        title: detail.slice(0, 120),
        detail: `${path} · HTTP ${res.status}`,
      })
    }
    throw new Error(detail || `${path} failed: HTTP ${res.status}`)
  }
  return res.json()
}

export const getOsStatus     = () => call('/os/status')
export const getOsAgents     = () => call('/os/agents')
export const getOsAgent      = (id) => call(`/os/agents/${encodeURIComponent(id)}`)
export const getOsTools      = () => call('/os/tools')
export const refreshOsTools  = () => call('/os/tools/refresh', 'POST')
export const getOsTasks      = (status) => call(`/os/tasks${status ? `?status=${encodeURIComponent(status)}` : ''}`)
export const getOsTask       = (id) => call(`/os/tasks/${encodeURIComponent(id)}`)
export const advanceOsTask   = (id) => call(`/os/tasks/${encodeURIComponent(id)}/advance`, 'POST')
export const cancelOsTask    = (id, reason) => call(`/os/tasks/${encodeURIComponent(id)}/cancel`, 'POST', { reason })
export const retryOsTask     = (id) => call(`/os/tasks/${encodeURIComponent(id)}/retry`, 'POST')
export const getOsEvents     = (limit = 100) => call(`/os/events?limit=${limit}`)
export const getOsApprovals  = (status) => call(`/os/approvals${status ? `?status=${encodeURIComponent(status)}` : ''}`)
export const resolveApproval = (id, decision, note) =>
  call(`/os/approvals/${encodeURIComponent(id)}`, 'POST', { decision, note })
export const getOsLearning   = () => call('/os/learning')
export const getOsScoreboard = () => call('/os/scoreboard')
export const getOsGoals      = () => call('/os/goals')

// Giving the agents work. Until these existed the only way to start anything
// was an API call by hand, so the runtime could be watched but not directed.
export const createOsTask    = ({ title, objective, type, goalIds, priority }) =>
  call('/os/tasks', 'POST', { title, objective, type, goalIds, priority })
export const createOsGoal    = ({ title, area, description, priority }) =>
  call('/os/goals', 'POST', { title, area, description, priority })

// One assembled read for the operations landscape. Deliberately a single call:
// a scene stitched from six responses shows six different moments, and an agent
// can appear to be working on a task another response already reported finished.
export const getOsLandscape  = () => call('/os/landscape')

/** Every recorded action, by day. `query` carries `day` and optionally a range.
 *  The response includes the coverage window, so the page can tell a quiet day
 *  from one before the record began. */
export const getOsHistory    = (query = '') => call(`/os/history${query ? `?${query}` : ''}`)

export const getOsDriver     = () => call('/os/driver')
export const pauseOsDriver   = () => call('/os/driver/pause', 'POST')
export const resumeOsDriver  = () => call('/os/driver/resume', 'POST')

// Asking about the runtime. Read-only by design on the daemon side: a question
// never starts work, so the line between "tell me" and "go do" stays intact.
export const askOs = (question) => call('/os/ask', 'POST', { question })

// Handing FlowAgent a Poschi report by hand.
//
// The manual door onto the same gate the email path uses — same schema check,
// same refusal of raw records, same dedupe. It exists because the Gmail grant
// can be dead while the reports are not, and waiting on OAuth to look at a file
// somebody already has is a poor reason to stop.
//
// Sends the file as text rather than multipart: the payload is a JSON document
// measured in kilobytes, and multipart would add a parser to the daemon for no
// gain. `content` is the raw file, unparsed, so the hash the daemon records
// describes what was actually uploaded.
export const importPoschiReport = ({ content, filename, uploadedBy }) =>
  call('/os/poschi/reports/import', 'POST', { content, filename, uploadedBy })
