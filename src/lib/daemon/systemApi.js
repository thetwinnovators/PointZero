// Browser client for /api/daemon-proxy/system/* — token fetched from /api/daemon/info.
const BASE = '/api/daemon-proxy/system'

async function getToken() {
  const r = await fetch('/api/daemon/info')
  if (!r.ok) throw new Error('daemon info unavailable')
  const info = await r.json()
  return info.token
}

async function call(path, method = 'GET') {
  const token = await getToken()
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  })
  if (!res.ok) throw new Error(`system ${path} failed: HTTP ${res.status}`)
  return res.json()
}

export const getDaemonHealth         = () => call('/health')
export const getDaemonStatus         = () => call('/status')
export const pauseScheduler          = () => call('/pause-scheduler',          'POST')
export const resumeScheduler         = () => call('/resume-scheduler',         'POST')
export const getDaemonLogs           = () => call('/logs')
export const shutdownDaemon          = () => call('/shutdown',                 'POST')
export const startOllama             = () => call('/ollama/start',             'POST')
export const enableOllamaAutoRestart = () => call('/ollama/enable-autorestart','POST')
