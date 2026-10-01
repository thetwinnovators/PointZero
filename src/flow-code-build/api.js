// src/flow-code-build/api.js
//
// The Build API client. Same shape as flow-trade/api.js — daemon info from the
// Vite proxy, bearer token, requests through /api/daemon-proxy so the browser
// never makes a cross-origin call.
//
// The event stream uses fetch + ReadableStream rather than EventSource, for the
// same reason every other stream in this app does: EventSource cannot set an
// Authorization header, and the daemon accepts nothing else.

let infoCache = null
let infoCacheAt = 0
const INFO_TTL = 30_000

async function daemonInfo() {
  const now = Date.now()
  if (infoCache && now - infoCacheAt < INFO_TTL) return infoCache
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) { infoCache = null; return null }
    infoCache = await r.json()
    infoCacheAt = now
    return infoCache
  } catch {
    infoCache = null
    return null
  }
}

async function req(method, path, body) {
  const info = await daemonInfo()
  if (!info) throw new Error('The FlowAgent daemon is not running, so Build has nothing to talk to.')
  const headers = { authorization: `Bearer ${info.token}` }
  if (body != null) headers['content-type'] = 'application/json'

  const res = await fetch(`/api/daemon-proxy${path}`, {
    method,
    headers,
    body: body != null ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let detail = ''
    try { const j = await res.json(); detail = j?.error ?? j?.message ?? '' } catch { /* no body */ }
    if (res.status === 404) throw new Error('This daemon does not serve Flow Code › Build yet — restart it to pick up the new routes.')
    throw new Error(detail || `${method} ${path} → ${res.status}`)
  }
  if (res.status === 204) return undefined
  return res.json()
}

const base = '/api/flow-code/build'

export const buildApi = {
  listProjects: () => req('GET', `${base}/projects`),
  createProject: (slug, name) => req('POST', `${base}/projects`, { slug, name }),
  renameProject: (id, name) => req('PATCH', `${base}/projects/${encodeURIComponent(id)}`, { name }),
  // Removes the records *and* the workspace on disk. There is no undo, which
  // is why the only caller asks first.
  deleteProject: (id) => req('DELETE', `${base}/projects/${encodeURIComponent(id)}`),
  // HTML, CSS and token files the build should work from. Sent as text, since
  // that is what they are; the daemon writes them into the workspace.
  uploadFiles: (projectId, files) =>
    req('POST', `${base}/projects/${encodeURIComponent(projectId)}/files`, { files }),
  models: () => req('GET', `${base}/models`),

  listRuns: (projectId) => req('GET', `${base}/runs${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),
  startRun: (projectId, input) => req('POST', `${base}/runs`, { projectId, input }),
  getRun: (id) => req('GET', `${base}/runs/${encodeURIComponent(id)}`),
  // A file a phase wrote into the run's workspace — the Gate 0 scores, the
  // three directions, the critique. Served through the daemon's path jail.
  getArtifact: (id, path) =>
    req('GET', `${base}/runs/${encodeURIComponent(id)}/artifact?path=${encodeURIComponent(path)}`),

  gateDecision: (id, decision) => req('POST', `${base}/runs/${encodeURIComponent(id)}/gate-decision`, decision),
  directionDecision: (id, decision) => req('POST', `${base}/runs/${encodeURIComponent(id)}/direction`, decision),
  critiqueDecision: (id, decision) => req('POST', `${base}/runs/${encodeURIComponent(id)}/critique-decision`, decision),
  decideApproval: (id, decision) => req('POST', `${base}/approvals/${encodeURIComponent(id)}`, { decision }),

  // Iterating with the model against the workspace.
  chatHistory: (id) => req('GET', `${base}/runs/${encodeURIComponent(id)}/chat`),
  chatSend: (id, message) => req('POST', `${base}/runs/${encodeURIComponent(id)}/chat`, { message }),
  chatClear: (id) => req('DELETE', `${base}/runs/${encodeURIComponent(id)}/chat`),

  // The dev server, started on demand rather than held open for every project.
  previewStatus: (id) => req('GET', `${base}/runs/${encodeURIComponent(id)}/preview`),
  previewStart: (id) => req('POST', `${base}/runs/${encodeURIComponent(id)}/preview/start`),
  previewStop: (id) => req('POST', `${base}/runs/${encodeURIComponent(id)}/preview/stop`),
  previewLogs: (id) => req('GET', `${base}/runs/${encodeURIComponent(id)}/preview/logs`),
  rerunPhase: (id, phase) => req('POST', `${base}/runs/${encodeURIComponent(id)}/phases/${encodeURIComponent(phase)}/rerun`),
  cancel: (id) => req('POST', `${base}/runs/${encodeURIComponent(id)}/cancel`),
}

/**
 * Subscribe to a run's events.
 *
 * Returns an abort function. The caller gets every event including the opening
 * snapshot, so a component that mounts mid-run does not need a separate fetch
 * to find out where things stand.
 */
export async function subscribeToRun(runId, onEvent, onError) {
  const info = await daemonInfo()
  if (!info) throw new Error('The FlowAgent daemon is not running.')

  const controller = new AbortController()
  const url = `/api/daemon-proxy${base}/runs/${encodeURIComponent(runId)}/events`

  ;(async () => {
    try {
      const res = await fetch(url, {
        headers: { authorization: `Bearer ${info.token}`, accept: 'text/event-stream' },
        signal: controller.signal,
      })
      if (!res.ok || !res.body) throw new Error(`the event stream returned ${res.status}`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        // SSE frames are separated by a blank line; a partial frame stays in
        // the buffer until the rest of it arrives.
        let split
        while ((split = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, split)
          buffer = buffer.slice(split + 2)
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data:')) continue
            try { onEvent(JSON.parse(line.slice(5).trim())) } catch { /* keep-alive or a partial frame */ }
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return
      onError?.(err instanceof Error ? err : new Error(String(err)))
    }
  })()

  return () => controller.abort()
}
