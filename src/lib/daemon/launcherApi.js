// Browser client for /api/launcher/* — wired by the Vite plugin.
const BASE = '/api/launcher'

async function call(path, method = 'GET') {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
  })
  if (!res.ok) throw new Error(`launcher ${path} failed: HTTP ${res.status}`)
  return res.json()
}

export const getLauncherStatus  = () => call('/status')
export const startDaemon        = () => call('/start-daemon',   'POST')
export const stopDaemon         = () => call('/stop-daemon',    'POST')
export const restartDaemon      = () => call('/restart-daemon', 'POST')
export const getLauncherLogs    = () => call('/logs')
