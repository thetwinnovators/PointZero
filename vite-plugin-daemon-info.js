import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { request as httprequest } from 'node:http'
import { request as httpsrequest } from 'node:https'
import { LauncherService, daemonLogTail } from './launcher/LauncherService.js'
import { loadEnv } from 'vite'

// Exposes the local operator daemon's connection info ({port, token}) to the
// browser via Vite dev middleware. Also manages the daemon lifecycle via
// LauncherService: start-or-adopt on Vite boot and 5 HTTP control routes
// under /api/launcher/*. The daemon deliberately OUTLIVES this dev server —
// it runs detached so the trading engine covers market hours even when the
// app is closed (a logon scheduled task provides morning coverage; see
// daemon/scripts/install-startup-task.ps1).
export default function daemonInfo() {
  const launcher = new LauncherService()
  let env = {}

  return {
    name: 'flowagent-daemon-info',
    config(_userConfig, { mode }) {
      // Capture ALL env vars (incl. non-VITE server-side keys) so /api/env-keys
      // can report which credentials are present in .env / .env.local.
      env = loadEnv(mode, process.cwd(), '')
    },
    configureServer(server) {
      launcher.start()
      // No stop-on-close and no kill-on-exit: closing the app must never take
      // the daemon down with it. Stop/Restart remain explicit user actions.

      // ── /api/daemon/info — daemon connection details ──────────────────────
      server.middlewares.use('/api/daemon/info', async (_req, res) => {
        // Prefer the launcher's live state for a definitive answer.
        // During the ~1 s startup window before the first adoption poll fires,
        // fall back to an inline health-check so the first page load doesn't
        // get a 404 that flashes the "daemon offline" banner unnecessarily.
        const liveStates = ['online', 'paused', 'degraded']
        const launcherKnowsUp = liveStates.includes(launcher.state)

        try {
          const file = join(homedir(), '.flowagent', 'daemon.json')
          if (!existsSync(file)) {
            res.statusCode = 404
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: 'daemon not started' }))
            return
          }
          const cfg = JSON.parse(readFileSync(file, 'utf8'))

          // If the launcher already knows the daemon is up, serve immediately.
          // Otherwise do a quick inline ping so we don't 404 during startup.
          if (!launcherKnowsUp) {
            const alive = await new Promise((resolve) => {
              const req2 = httprequest(
                { hostname: '127.0.0.1', port: cfg.port, path: '/health', method: 'GET' },
                (r) => { resolve(r.statusCode === 200); r.resume() },
              )
              req2.on('error', () => resolve(false))
              req2.setTimeout(1_500, () => { req2.destroy(); resolve(false) })
              req2.end()
            })
            if (!alive) {
              res.statusCode = 404
              res.setHeader('content-type', 'application/json')
              res.end(JSON.stringify({ error: `daemon not started (state: ${launcher.state})` }))
              return
            }
          }

          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ port: cfg.port, token: cfg.token }))
        } catch (err) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ error: String(err) }))
        }
      })

      // ── /api/connections — durable API-key store in ~/.flowagent/connections.json
      // All non-secret-level keys (Higgsfield, ElevenLabs, Fal, VirusTotal,
      // YouTube) are persisted here so they survive browser localStorage clears.
      const CONNECTIONS_FILE = join(homedir(), '.flowagent', 'connections.json')

      function readConnections() {
        try {
          if (!existsSync(CONNECTIONS_FILE)) return {}
          return JSON.parse(readFileSync(CONNECTIONS_FILE, 'utf8'))
        } catch { return {} }
      }

      server.middlewares.use('/api/connections', (req, res) => {
        if (req.method === 'GET') {
          json(res, readConnections())
          return
        }
        if (req.method !== 'POST') { json(res, { error: 'method not allowed' }, 405); return }
        let body = ''
        req.on('data', (chunk) => { body += chunk })
        req.on('end', () => {
          try {
            const incoming = JSON.parse(body || '{}')
            const current  = readConnections()
            // Deep-merge: top-level keys are provider names, values are objects.
            for (const [provider, creds] of Object.entries(incoming)) {
              current[provider] = { ...(current[provider] ?? {}), ...creds }
            }
            // Scrub empty strings so the file stays clean.
            for (const [provider, creds] of Object.entries(current)) {
              for (const [k, v] of Object.entries(creds)) {
                if (v === '' || v == null) delete creds[k]
              }
              if (!Object.keys(creds).length) delete current[provider]
            }
            mkdirSync(join(homedir(), '.flowagent'), { recursive: true })
            writeFileSync(CONNECTIONS_FILE, JSON.stringify(current, null, 2), 'utf-8')
            json(res, { saved: true })
          } catch (err) {
            json(res, { error: String(err) }, 500)
          }
        })
      })

      // ── /api/env-keys — which server-side .env credentials are present ──────
      // Lets the System panel reflect .env directly (the browser can't read
      // non-VITE_ env vars). Returns booleans only — never the values.
      server.middlewares.use('/api/env-keys', (_req, res) => {
        const has = (k) => typeof env[k] === 'string' && env[k].trim().length > 0
        json(res, {
          elevenlabs: has('ELEVENLABS_API_KEY'),
          buffer:     has('BUFFER_ACCESS_TOKEN'),
          virustotal: has('VIRUSTOTAL_API_KEY'),
          higgsfield: has('HIGGSFIELD_KEY_ID') && has('HIGGSFIELD_KEY_SECRET'),
          alpaca:     has('ALPACA_API_KEY') && has('ALPACA_API_SECRET'),
          gmail_imap: has('GMAIL_IMAP_USER') && has('GMAIL_IMAP_APP_PASSWORD'),
        })
      })

      // ── /api/save-alpaca-creds — write credentials file directly ────────────
      // Bypasses the daemon so the AlpacaCard can save even when daemon is offline.
      server.middlewares.use('/api/save-alpaca-creds', (req, res) => {
        if (req.method !== 'POST') { json(res, { error: 'method not allowed' }, 405); return }
        let body = ''
        req.on('data', (chunk) => { body += chunk })
        req.on('end', () => {
          try {
            const { key, secret } = JSON.parse(body)
            if (!key?.trim() || !secret?.trim()) { json(res, { error: 'key and secret required' }, 400); return }
            const dir  = join(homedir(), '.flowagent')
            const file = join(dir, 'alpaca-paper.json')
            mkdirSync(dir, { recursive: true })
            writeFileSync(file, JSON.stringify({ key: key.trim(), secret: secret.trim() }, null, 2), 'utf-8')
            json(res, { saved: true })
          } catch (err) {
            json(res, { error: String(err) }, 500)
          }
        })
      })

      // ── /api/launcher/* — lifecycle control ───────────────────────────────

      function json(res, obj, status = 200) {
        res.statusCode = status
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(obj))
      }

      server.middlewares.use('/api/launcher/status', (_req, res) => {
        json(res, launcher.getStatus())
      })

      server.middlewares.use('/api/launcher/start-daemon', (req, res) => {
        if (req.method !== 'POST') { json(res, { error: 'method not allowed' }, 405); return }
        launcher.start()
        json(res, launcher.getStatus())
      })

      server.middlewares.use('/api/launcher/stop-daemon', (req, res) => {
        if (req.method !== 'POST') { json(res, { error: 'method not allowed' }, 405); return }
        launcher.stop().catch(() => {})
        json(res, launcher.getStatus())
      })

      server.middlewares.use('/api/launcher/restart-daemon', (req, res) => {
        if (req.method !== 'POST') { json(res, { error: 'method not allowed' }, 405); return }
        launcher.restart().catch(() => {})
        json(res, launcher.getStatus())
      })

      server.middlewares.use('/api/launcher/logs', (_req, res) => {
        // Launcher lifecycle lines + the detached daemon's own output
        // (~/.flowagent/daemon.log — the daemon no longer writes to our stdio).
        json(res, { logs: [...launcher.logs, ...daemonLogTail(100).map((l) => `[daemon] ${l}`)] })
      })

      // ── /api/daemon-proxy — transparent HTTP proxy to daemon ──────────────
      server.middlewares.use('/api/daemon-proxy', (req, res) => {
        const file = join(homedir(), '.flowagent', 'daemon.json')
        let cfg
        try {
          if (!existsSync(file)) throw new Error('not found')
          cfg = JSON.parse(readFileSync(file, 'utf8'))
        } catch {
          res.statusCode = 503
          res.setHeader('content-type', 'application/json')
          res.end('{"error":"daemon not running"}')
          return
        }

        const targetPath = (req.url ?? '/').replace(/^\/api\/daemon-proxy/, '') || '/'

        // Strip hop-by-hop headers
        const forwardHeaders = { ...req.headers }
        delete forwardHeaders['host']
        delete forwardHeaders['connection']
        delete forwardHeaders['transfer-encoding']
        delete forwardHeaders['upgrade']

        const proxyReq = httprequest({
          hostname: '127.0.0.1',
          port: cfg.port,
          path: targetPath,
          method: req.method,
          headers: forwardHeaders,
        }, (proxyRes) => {
          const isSSE = proxyRes.headers['content-type']?.includes('text/event-stream')
          const outHeaders = { ...proxyRes.headers }
          delete outHeaders['transfer-encoding']
          if (isSSE) {
            outHeaders['x-accel-buffering'] = 'no'
            outHeaders['cache-control'] = 'no-cache'
            outHeaders['connection'] = 'keep-alive'
          }
          res.writeHead(proxyRes.statusCode || 200, outHeaders)
          proxyRes.pipe(res)
          req.on('close', () => { proxyReq.destroy(); proxyRes.destroy() })
        })

        proxyReq.on('error', (err) => {
          console.error('[daemon-proxy] proxy→daemon error:', err.message)
          if (!res.headersSent) {
            res.statusCode = 502
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: `Daemon proxy error: ${err.message}` }))
          } else {
            res.destroy()
          }
        })

        if (req.method !== 'GET' && req.method !== 'HEAD') {
          // Guard against EPIPE / ECONNRESET if the daemon closes mid-stream
          // (e.g. body-size rejection from oversized uploads). Surface anything else.
          req.on('error', (err) => {
            if (err.code === 'EPIPE' || err.code === 'ECONNRESET') return
            console.error('[daemon-proxy] client→daemon stream error:', err)
          })
          req.pipe(proxyReq)
        } else {
          proxyReq.end()
        }
      })

      // ── /api/higgsfield — HTTPS proxy to platform.higgsfield.ai ──────────
      // Vite's built-in proxy uses undici which fails on some Windows setups
      // with SSL errors. This middleware uses Node's native https.request which
      // correctly resolves system CA certs and avoids the issue.
      server.middlewares.use('/api/higgsfield', (req, res) => {
        const targetPath = (req.url ?? '/').replace(/^\/api\/higgsfield/, '') || '/'

        const forwardHeaders = { ...req.headers }
        delete forwardHeaders['host']
        delete forwardHeaders['connection']
        delete forwardHeaders['transfer-encoding']
        delete forwardHeaders['upgrade']

        const proxyReq = httpsrequest({
          hostname: 'platform.higgsfield.ai',
          port: 443,
          path: targetPath,
          method: req.method,
          headers: forwardHeaders,
        }, (proxyRes) => {
          const outHeaders = { ...proxyRes.headers }
          delete outHeaders['transfer-encoding']
          res.writeHead(proxyRes.statusCode || 200, outHeaders)
          proxyRes.pipe(res)
          req.on('close', () => { proxyReq.destroy(); proxyRes.destroy() })
        })

        proxyReq.on('error', (err) => {
          if (!res.headersSent) {
            res.statusCode = 502
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: `Higgsfield proxy error: ${err.message}` }))
          } else {
            res.destroy()
          }
        })

        if (req.method !== 'GET' && req.method !== 'HEAD') {
          req.pipe(proxyReq)
        } else {
          proxyReq.end()
        }
      })

      // ── /api/alpaca/* — Alpaca Markets HTTPS proxies ─────────────────────
      // Credentials come from .env (ALPACA_API_KEY / ALPACA_API_SECRET) with a
      // fallback to ~/.flowagent/alpaca-paper.json (written by the Credentials UI).
      // Two separate mounts because data.alpaca.markets ≠ paper-api.alpaca.markets.
      function getAlpacaCreds() {
        if (env.ALPACA_API_KEY && env.ALPACA_API_SECRET)
          return { key: env.ALPACA_API_KEY, secret: env.ALPACA_API_SECRET }
        try {
          const f = join(homedir(), '.flowagent', 'alpaca-paper.json')
          if (existsSync(f)) {
            const c = JSON.parse(readFileSync(f, 'utf8'))
            if (c.key && c.secret) return c
          }
        } catch { /* ignore */ }
        return null
      }

      function makeAlpacaProxy(mountPrefix, alpacaHost) {
        server.middlewares.use(mountPrefix, (req, res) => {
          const creds = getAlpacaCreds()
          if (!creds) {
            res.statusCode = 401
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: 'Alpaca credentials not configured — add ALPACA_API_KEY / ALPACA_API_SECRET to .env' }))
            return
          }
          // Connect strips mountPrefix from req.url before calling this handler.
          const targetPath = req.url || '/'
          const fwd = { ...req.headers }
          delete fwd['host']; delete fwd['connection']
          delete fwd['transfer-encoding']; delete fwd['upgrade']
          fwd['APCA-API-KEY-ID']     = creds.key
          fwd['APCA-API-SECRET-KEY'] = creds.secret

          const pr = httpsrequest(
            { hostname: alpacaHost, port: 443, path: targetPath, method: req.method, headers: fwd },
            (proxyRes) => {
              const outH = { ...proxyRes.headers }
              delete outH['transfer-encoding']
              res.writeHead(proxyRes.statusCode || 200, outH)
              proxyRes.pipe(res)
              req.on('close', () => { pr.destroy(); proxyRes.destroy() })
            },
          )
          pr.on('error', (err) => {
            if (!res.headersSent) {
              res.statusCode = 502
              res.setHeader('content-type', 'application/json')
              res.end(JSON.stringify({ error: `Alpaca proxy error: ${err.message}` }))
            } else { res.destroy() }
          })
          if (req.method !== 'GET' && req.method !== 'HEAD') req.pipe(pr)
          else pr.end()
        })
      }

      makeAlpacaProxy('/api/alpaca/data',  'data.alpaca.markets')
      makeAlpacaProxy('/api/alpaca/paper', 'paper-api.alpaca.markets')

      // ── /api/buffer — HTTPS proxy to api.bufferapp.com ────────────────────
      // Buffer's API doesn't send CORS headers for browser origins, so route
      // browser calls through this dev middleware (mirrors /api/higgsfield).
      // The browser supplies the access_token in the query/body; the proxy just
      // forwards — it never stores or injects the token.
      server.middlewares.use('/api/buffer', (req, res) => {
        const targetPath = (req.url ?? '/').replace(/^\/api\/buffer/, '') || '/'

        const forwardHeaders = { ...req.headers }
        delete forwardHeaders['host']
        delete forwardHeaders['connection']
        delete forwardHeaders['transfer-encoding']
        delete forwardHeaders['upgrade']

        const proxyReq = httpsrequest({
          hostname: 'api.bufferapp.com',
          port: 443,
          path: targetPath,
          method: req.method,
          headers: forwardHeaders,
        }, (proxyRes) => {
          const outHeaders = { ...proxyRes.headers }
          delete outHeaders['transfer-encoding']
          res.writeHead(proxyRes.statusCode || 200, outHeaders)
          proxyRes.pipe(res)
          req.on('close', () => { proxyReq.destroy(); proxyRes.destroy() })
        })

        proxyReq.on('error', (err) => {
          if (!res.headersSent) {
            res.statusCode = 502
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: `Buffer proxy error: ${err.message}` }))
          } else {
            res.destroy()
          }
        })

        if (req.method !== 'GET' && req.method !== 'HEAD') {
          req.pipe(proxyReq)
        } else {
          proxyReq.end()
        }
      })
    },
  }
}
