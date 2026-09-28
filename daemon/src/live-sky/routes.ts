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

  /**
   * The scored, enriched flight list for the user's saved data.
   *
   * ── Whose saved data, and why the caller may send it ────────────────────────
   *
   * There are two stores, and only one of them has anything in it. The Flights
   * tab writes routes, places and watches into the browser's own store; this
   * daemon has its own SQLite tables of the same name, which nothing fills. So
   * this endpoint scored against an empty set while the user had a home
   * airport, seven places, two routes and a price watch — and Live Sky answered
   * "No relevant flights yet", above a checklist telling them to add the things
   * they had already added.
   *
   * Rather than sync two stores and inherit the drift, the caller may send what
   * it has. Live Sky is a panel in the browser, so the browser is where the
   * current answer lives. Anything not sent falls back to the daemon's own
   * tables, which keeps the plain GET working for a background caller that has
   * no browser state to offer.
   */
  const flightsFor = async (given: any) => {
    const asArray = (v: unknown) => (Array.isArray(v) ? v : null)
    const routes      = asArray(given?.routes)  ?? globeSvc.listRoutes()
    const places      = asArray(given?.places)  ?? globeSvc.listPlaces()
    const watches     = asArray(given?.watches) ?? globeSvc.listWatches()
    const homeSetting = typeof given?.homeAirport === 'string' && given.homeAirport.trim()
      ? given.homeAirport.trim()
      : globeSvc.getSetting('home_airport')
    const { flights, debug } = await svc.getScoredFlightsWithDebug(routes, places, watches, homeSetting)
    return {
      flights,
      updatedAt: new Date().toISOString(),
      // Said plainly, because "0 routes" in the debug block was the clue that
      // took longest to spot: it is a fact about which store was read, not
      // about what the user has saved.
      debug: { ...debug, savedDataFrom: asArray(given?.routes) ? 'caller' : 'daemon store' },
    }
  }

  // GET /live-sky/flights — scored against whatever the daemon itself knows.
  app.get('/live-sky/flights', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      return reply.send(await flightsFor(null))
    } catch (err: any) {
      return reply.code(500).send({ error: err?.message ?? 'Failed to fetch flights' })
    }
  })

  // POST /live-sky/flights — scored against the saved data the caller sends.
  app.post('/live-sky/flights', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      return reply.send(await flightsFor(req.body ?? null))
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
