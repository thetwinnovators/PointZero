// Browser client for /api/daemon-proxy/system/* — auth injected by the Vite proxy.
const BASE = '/api/daemon-proxy/system'

async function call(path, method = 'GET') {
  const res = await fetch(`${BASE}${path}`, { method })
  if (!res.ok) throw new Error(`system ${path} failed: HTTP ${res.status}`)
  return res.json()
}

export const getDaemonHealth    = () => call('/health')
export const getDaemonStatus    = () => call('/status')
export const pauseScheduler     = () => call('/pause-scheduler',  'POST')
export const resumeScheduler    = () => call('/resume-scheduler', 'POST')
export const getDaemonLogs      = () => call('/logs')
export const shutdownDaemon     = () => call('/shutdown', 'POST')
