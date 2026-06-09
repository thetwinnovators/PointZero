// daemon/src/live-sky/routes.ts
import type { FastifyInstance } from 'fastify'
import type { LiveSkyService } from './service.js'
import type { GlobeService } from '../globe/service.js'

export function registerLiveSkyRoutes(
  app: FastifyInstance,
  svc: LiveSkyService,
  globeSvc: GlobeService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // GET /live-sky/flights
  // Returns the scored, enriched flight list for the user's saved data.
  app.get('/live-sky/flights', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      const routes      = globeSvc.listRoutes()
      const places      = globeSvc.listPlaces()
      const watches     = globeSvc.listWatches()
      const homeSetting = globeSvc.getSetting('home_airport')
      const { flights, debug } = await svc.getScoredFlightsWithDebug(routes, places, watches, homeSetting)
      return reply.send({ flights, updatedAt: new Date().toISOString(), debug })
    } catch (err: any) {
      return reply.code(500).send({ error: err?.message ?? 'Failed to fetch flights' })
    }
  })

  // GET /live-sky/tracked
  app.get('/live-sky/tracked', (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send(svc.listTracked())
  })

  // POST /live-sky/track  { callsign, label? }
  app.post('/live-sky/track', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { callsign, label } = req.body as any
    if (!callsign) return reply.code(400).send({ error: 'callsign required' })
    svc.addTracked(String(callsign).toUpperCase(), label)
    return reply.send({ ok: true })
  })

  // DELETE /live-sky/track/:callsign
  app.delete('/live-sky/track/:callsign', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { callsign } = req.params as any
    svc.removeTracked(callsign)
    return reply.send({ ok: true })
  })

  // GET /live-sky/settings/:key
  app.get('/live-sky/settings/:key', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { key } = req.params as any
    const value = svc.getSetting(key)
    if (value == null) return reply.code(404).send({ error: 'not found' })
    return reply.send({ key, value })
  })

  // PUT /live-sky/settings/:key  { value }
  app.put('/live-sky/settings/:key', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { key } = req.params as any
    const { value } = req.body as any
    if (!value) return reply.code(400).send({ error: 'value required' })
    svc.setSetting(key, String(value))
    return reply.send({ ok: true })
  })
}
