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
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    const { code, error } = (req.query ?? {}) as any
    if (error || !code) {
      if (error === 'redirect_uri_mismatch') {
        return reply.type('text/html').send(
          `<html>
          <head><title>FlowAgent — OAuth Error</title>
          <style>
            body { font-family: system-ui, sans-serif; background: #160c28; color: #fff;
                   max-width: 600px; margin: 60px auto; padding: 0 20px; }
            h3 { color: #f87171; }
            .box { background: rgba(168,85,247,0.1); border: 1px solid rgba(168,85,247,0.3);
                   border-radius: 8px; padding: 16px; margin: 16px 0; }
            code { background: rgba(255,255,255,0.08); padding: 2px 6px; border-radius: 4px; }
          </style></head>
          <body>
            <h3>Wrong OAuth client type</h3>
            <p>Google rejected the redirect because the client is set to <strong>Web application</strong>
               instead of <strong>Desktop app</strong>.</p>
            <div class="box">
              <strong>Fix:</strong> In Google Cloud Console:<br>
              Credentials → Create Credentials → OAuth client ID →<br>
              <strong>Application type: Desktop app</strong> ← this is the correct choice.<br>
              Then paste the new Client ID and Client Secret into FlowAgent.
            </div>
            <p>You can close this tab and return to FlowAgent.</p>
          </body></html>`,
        )
      }
      return reply.type('text/html').send(
        `<html><body><h3>Authorization failed: ${esc(error ?? 'no code')}</h3>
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
        `<html><body><h3>Connection failed</h3><p>${esc(err.message)}</p>
         <p>You can close this window.</p></body></html>`,
      )
    }
  })

  // GET /oauth/google/status — poll for connection status (authenticated)
  app.get('/oauth/google/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send(adapter.getStatus())
  })

  // GET /oauth/google/health — USE the grant rather than read a field.
  //
  // Separate from /status on purpose. /status is cheap and answers "has anyone
  // ever connected"; this one costs a round trip to Google and answers "does it
  // work right now". A live connection reported from a stored string is how a
  // grant stays dead for three months without anyone noticing.
  app.get('/oauth/google/health', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send(await adapter.verify())
  })

  // DELETE /oauth/google/disconnect (authenticated)
  app.delete('/oauth/google/disconnect', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    adapter.disconnect()
    return reply.send({ ok: true })
  })
}
