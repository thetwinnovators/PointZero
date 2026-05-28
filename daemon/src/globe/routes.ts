// daemon/src/globe/routes.ts
import type { FastifyInstance } from 'fastify'
import type { GlobeService } from './service.js'

// Helper: convert DB row snake_case back to camelCase for the client
function rowToWatch(r: any) {
  return {
    id:           r.id,
    origin:       r.origin,
    dest:         r.dest,
    departDate:   r.depart_date,
    returnDate:   r.return_date ?? null,
    tripType:     r.trip_type,
    targetPrice:  r.target_price,
    currentPrice: r.current_price,
    lowestSeen:   r.lowest_seen,
    lastChecked:  r.last_checked,
    triggered:    r.triggered === 1,
    tgRemind:     r.tg_remind === 1,
  }
}
function rowToRoute(r: any) {
  return { id: r.id, origin: r.origin, dest: r.dest, tripType: r.trip_type }
}

export function registerGlobeRoutes(
  app: FastifyInstance,
  svc: GlobeService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Places ────────────────────────────────────────────────────────────────
  app.get('/globe/places', (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send(svc.listPlaces())
  })
  app.post('/globe/places', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const p = req.body as any
    return reply.send(svc.addPlace(p))
  })
  app.delete('/globe/places/:id', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as any
    return reply.send(svc.deletePlace(id))
  })

  // ── Settings ──────────────────────────────────────────────────────────────
  app.get('/globe/settings/:key', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { key } = req.params as any
    const value = svc.getSetting(key)
    if (value == null) return reply.code(404).send({ error: 'not found' })
    return reply.send({ key, value })
  })
  app.put('/globe/settings/:key', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { key } = req.params as any
    const { value } = req.body as any
    if (value) svc.setSetting(key, value)
    else svc.deleteSetting(key)
    return reply.send({ ok: true })
  })

  // ── Saved routes ──────────────────────────────────────────────────────────
  app.get('/globe/routes', (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send(svc.listRoutes().map(rowToRoute))
  })
  app.post('/globe/routes', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const r = req.body as any
    return reply.send(svc.addRoute(r).map(rowToRoute))
  })
  app.delete('/globe/routes/:id', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as any
    return reply.send(svc.deleteRoute(id).map(rowToRoute))
  })

  // ── Price watches ─────────────────────────────────────────────────────────
  app.get('/globe/watches', (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send(svc.listWatches().map(rowToWatch))
  })
  app.post('/globe/watches', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const w = req.body as any
    return reply.send(svc.addWatch(w).map(rowToWatch))
  })
  app.patch('/globe/watches/:id', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as any
    const updates = req.body as any
    return reply.send(svc.patchWatch(id, updates).map(rowToWatch))
  })
  app.delete('/globe/watches/:id', (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as any
    return reply.send(svc.deleteWatch(id).map(rowToWatch))
  })
}
