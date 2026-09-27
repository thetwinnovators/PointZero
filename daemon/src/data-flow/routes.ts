// daemon/src/data-flow/routes.ts
//
// The HTTP surface for Data Flow projects.
//
// ── Nothing here reads or writes a file ──────────────────────────────────────
//
// A project arrives as JSON in a request body. The daemon never opens the user's
// spreadsheet — the browser did that — so there is no path to canonicalize, no
// directory to bound and no file to refuse. That is a property of the design
// worth keeping: the only thing this endpoint touches is its own database.
//
// ── A refusal says what was wrong ────────────────────────────────────────────
//
// A project too large to store is refused with its own size in the message, and a
// malformed one is refused naming the field. "400 Bad Request" with nothing else
// leaves somebody with unsaved work and no idea why.

import type { FastifyInstance } from 'fastify'
import type { DataFlowStore, SaveProjectInput } from './store.js'

/** The body of a save, checked before anything is stored. Returns the reason it
 *  is unacceptable, or null. */
function problemWith(body: unknown): string | null {
  if (!body || typeof body !== 'object') return 'The request body is not an object.'
  const b = body as Record<string, unknown>
  if (typeof b.name !== 'string' || b.name.trim() === '') {
    return 'A project needs a name.'
  }
  if (b.dataset === undefined || b.dataset === null) {
    return 'A project needs its data — a chart saved without it would reopen as an empty frame.'
  }
  if (b.charts !== undefined && !Array.isArray(b.charts)) {
    return 'charts must be a list.'
  }
  return null
}

const toInput = (b: Record<string, unknown>): SaveProjectInput => ({
  name: String(b.name).slice(0, 200),
  sourceType: typeof b.sourceType === 'string' ? b.sourceType : 'paste',
  sourceFileName: typeof b.sourceFileName === 'string' ? b.sourceFileName : null,
  rowCount: Number(b.rowCount) || 0,
  fieldCount: Number(b.fieldCount) || 0,
  dataset: b.dataset,
  charts: Array.isArray(b.charts) ? b.charts : [],
  read: b.read ?? null,
})

export function registerDataFlowRoutes(
  app: FastifyInstance,
  store: DataFlowStore,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  app.get('/data-flow/projects', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return reply.send({ projects: store.listProjects() })
  })

  app.get('/data-flow/projects/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const project = store.getProject(id)
    if (!project) return reply.code(404).send({ error: 'There is no project with that id.' })
    return reply.send({ project })
  })

  app.post('/data-flow/projects', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const problem = problemWith(req.body)
    if (problem) return reply.code(400).send({ error: problem })
    try {
      const project = store.createProject(toInput(req.body as Record<string, unknown>))
      return reply.code(201).send({ project })
    } catch (e) {
      // The size refusal carries its own number; passing the message through is
      // the whole point of raising it that way.
      return reply.code(413).send({ error: (e as Error).message })
    }
  })

  app.put('/data-flow/projects/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const b = (req.body ?? {}) as Record<string, unknown>
    if (b.name !== undefined && (typeof b.name !== 'string' || b.name.trim() === '')) {
      return reply.code(400).send({ error: 'A project needs a name.' })
    }
    if (b.charts !== undefined && !Array.isArray(b.charts)) {
      return reply.code(400).send({ error: 'charts must be a list.' })
    }
    try {
      const patch: Partial<SaveProjectInput> = {}
      if (b.name !== undefined) patch.name = String(b.name).slice(0, 200)
      if (b.sourceType !== undefined) patch.sourceType = String(b.sourceType)
      if (b.sourceFileName !== undefined) {
        patch.sourceFileName = b.sourceFileName === null ? null : String(b.sourceFileName)
      }
      if (b.rowCount !== undefined) patch.rowCount = Number(b.rowCount) || 0
      if (b.fieldCount !== undefined) patch.fieldCount = Number(b.fieldCount) || 0
      if (b.dataset !== undefined) patch.dataset = b.dataset
      if (b.charts !== undefined) patch.charts = b.charts as unknown[]
      if (b.read !== undefined) patch.read = b.read

      const project = store.updateProject(id, patch)
      if (!project) return reply.code(404).send({ error: 'There is no project with that id.' })
      return reply.send({ project })
    } catch (e) {
      return reply.code(413).send({ error: (e as Error).message })
    }
  })

  app.delete('/data-flow/projects/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    // Saying which happened lets the interface tell "removed" from "it was
    // already gone" rather than reporting success for both.
    const removed = store.deleteProject(id)
    if (!removed) return reply.code(404).send({ error: 'There is no project with that id.' })
    return reply.send({ ok: true })
  })
}
