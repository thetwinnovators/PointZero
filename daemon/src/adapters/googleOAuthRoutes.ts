// OAuth routes for Google Drive — no bearer auth on /callback (browser redirect).
import type { FastifyInstance } from 'fastify'
import type { createGoogleDriveAdapter } from './googleDriveOAuthAdapter.js'

type DriveAdapter = ReturnType<typeof createGoogleDriveAdapter>

export function registerGoogleOAuthRoutes(
  app: FastifyInstance,
  adapter: DriveAdapter,
  getPort: () => number,
  requireAuth: (req: any, reply: any) => boolean,
): void {
  // POST /oauth/google/credentials — store clientId + clientSecret (authenticated)
  app.post('/oauth/google/credentials', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { clientId, clientSecret } = (req.body ?? {}) as any
    if (!clientId?.trim() || !clientSecret?.trim()) {
      return reply.code(400).send({ error: 'clientId and clientSecret are required' })
    }
    adapter.setCredentials(clientId, clientSecret)
    return reply.send({ ok: true })
  })

  // GET /oauth/google/start-url — returns the OAuth URL (authenticated)
  app.get('/oauth/google/start-url', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      const url = adapter.getStartUrl(getPort())
      return reply.send({ url })
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  // GET /oauth/google/callback — browser redirect after user approves OAuth (NO auth)
  app.get('/oauth/google/callback', async (req, reply) => {
    const { code, error } = (req.query ?? {}) as any
    if (error || !code) {
      return reply.type('text/html').send(
        `<html><body><h3>Authorization failed: ${error ?? 'no code'}</h3>
         <p>You can close this window.</p></body></html>`,
      )
    }
    try {
      await adapter.handleCallback(code, getPort())
      return reply.type('text/html').send(
        `<html><body><h3>&#10003; Google Drive connected!</h3>
         <p>You can close this tab and return to FlowAgent.</p>
         <script>window.close()</script></body></html>`,
      )
    } catch (err: any) {
      return reply.type('text/html').send(
        `<html><body><h3>Connection failed</h3><p>${err.message}</p>
         <p>You can close this window.</p></body></html>`,
      )
    }
  })

  // GET /oauth/google/status — poll for connection status (authenticated)
  app.get('/oauth/google/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send(adapter.getStatus())
  })

  // DELETE /oauth/google/disconnect (authenticated)
  app.delete('/oauth/google/disconnect', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    adapter.disconnect()
    return reply.send({ ok: true })
  })
}
