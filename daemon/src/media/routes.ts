// daemon/src/media/routes.ts
import type { FastifyInstance } from 'fastify'
import type { MediaService } from './mediaService.js'

export function registerMediaRoutes(
  app: FastifyInstance,
  svc: MediaService,
  requireAuth: (req: any, reply: any) => boolean,
): void {
  // Note: media route errors use { code, message } rather than the codebase-standard
  // { error } shape, so the browser client can perform typed error handling by code.

  app.post('/media/generate-image', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.provider || !body?.model || !body?.prompt) {
      return reply.code(400).send({ code: 'invalid_request', message: 'provider, model, and prompt are required' })
    }
    try {
      return await svc.generateImage({ provider: body.provider, model: body.model, prompt: body.prompt, width: body.width, height: body.height })
    } catch (err: any) {
      return reply.code(400).send({ code: err.code ?? 'error', message: err.message ?? String(err) })
    }
  })

  app.post('/media/generate-video', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.provider || !body?.model || !body?.prompt || !body?.mode) {
      return reply.code(400).send({ code: 'invalid_request', message: 'provider, model, prompt, and mode are required' })
    }
    try {
      return await svc.generateVideo({ provider: body.provider, model: body.model, prompt: body.prompt, mode: body.mode, sourceImageUrl: body.sourceImageUrl ?? null })
    } catch (err: any) {
      return reply.code(400).send({ code: err.code ?? 'error', message: err.message ?? String(err) })
    }
  })

  app.get('/media/job/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const job = svc.getJob((req.params as any).id)
    if (!job) return reply.code(404).send({ error: 'not found' })
    return job
  })

  // SSE stream — browser opens this instead of polling /media/job/:id every 2 s.
  // Follows the same pattern as the agent-job SSE endpoint at /jobs/:id.
  // Note: reply.raw.writeHead() bypasses Fastify's reply pipeline so CORS headers
  // must be set manually here; safe because the daemon binds to 127.0.0.1.
  app.get('/media/job/:id/events', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id
    const job = svc.getJob(id)
    if (!job) return reply.code(404).send({ error: 'not found' })

    const origin = (req.headers.origin as string | undefined) ?? '*'
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
    })

    // Send current state immediately so the browser doesn't have to wait for
    // the next provider poll to know what it's looking at.
    reply.raw.write(`data: ${JSON.stringify(job)}\n\n`)

    // If already in a terminal state, close right away — no point keeping open.
    if (['done', 'error', 'cancelled'].includes(job.status)) {
      reply.raw.end()
      return
    }

    const unsub = svc.subscribeJob(id, (updated) => {
      reply.raw.write(`data: ${JSON.stringify(updated)}\n\n`)
      // Close the stream once the job reaches a terminal state.
      if (['done', 'error', 'cancelled'].includes(updated.status)) {
        reply.raw.end()
      }
    })

    req.raw.on('close', unsub)
    // Keep the promise pending so Fastify doesn't close the response.
    await new Promise<void>(() => {})
  })

  app.get('/media/jobs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return { jobs: svc.listJobs(q.limit ? Number(q.limit) : 50) }
  })

  app.post('/media/job/:id/cancel', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const job = svc.cancelJob((req.params as any).id)
    if (!job) return reply.code(404).send({ error: 'not found' })
    return job
  })

  app.delete('/media/job/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id
    const job = svc.getJob(id)
    if (!job) return reply.code(404).send({ error: 'not found' })
    svc.deleteJob(id)
    return { ok: true }
  })

  app.get('/media/providers', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.getProviderStatus()
  })
}
