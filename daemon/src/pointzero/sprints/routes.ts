// daemon/src/pointzero/sprints/routes.ts
//
//   GET    /sprints                 list (limit, offset)
//   GET    /sprints/:id             one sprint, 404 when absent
//   GET    /sprints/:id/export-pdf  the sprint as a PDF
//   POST   /export/html-pdf         one output's HTML (made in the browser) as a PDF
//   POST   /export/slides-pdf       a slide deck (the client proposal) as a 16:9 PDF
//   PUT    /sprints/:id             upsert; fields outside FIELDS are dropped with a warning
//   DELETE /sprints/:id
//   POST   /sprints/import          bulk upsert of items the browser held while the server was down
//   POST   /sprints/scout           Idea Scout, on demand
//
// Registered under /api by the server.

import type { FastifyInstance } from 'fastify'
import { mergeServerOwned } from './merge.js'
import type { SprintService, Sprint } from './service.js'
import { FIELD_KEYS, FIELDS, VALID_STATUS } from './fields.js'

export interface ScoutRunner {
  runOnce(extras?: { signals?: any[]; clusters?: any[] }): Promise<unknown>
}

type Guard = (req: any, reply: any) => boolean

const REQUIRED = FIELDS.filter((f) => f.required).map((f) => f.key)

/** Keep only known fields; report the rest so a missing FIELDS entry is visible. */
function known(body: Record<string, any>): Sprint {
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(body)) {
    if (FIELD_KEYS.has(k)) out[k] = v
    else console.warn(`[PointZero] project field "${k}" is not in FIELDS and was not saved`)
  }
  return out as Sprint
}

export function registerSprintRoutes(
  app: FastifyInstance,
  svc: SprintService,
  requireAuth: Guard,
  opts: {
    scout?: () => ScoutRunner | null | undefined
    /** The files attached to a project, for the report's appendix. */
    attachments?: (id: string) => Array<{ name: string; ext?: string; size?: number; pages?: number | null; permission?: string; status?: string; uploadedAt?: string }>
  } = {},
): void {
  app.get('/sprints', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return { items: svc.listItems({ limit: q.limit ? Number(q.limit) : 100, offset: q.offset ? Number(q.offset) : 0 }) }
  })

  app.get('/sprints/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const item = svc.getItem((req.params as any).id)
    if (!item) return reply.code(404).send({ error: 'not found' })
    return item
  })

  app.get('/sprints/:id/export-pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const item = svc.getItem((req.params as any).id)
    if (!item) return reply.code(404).send({ error: 'not found' })
    // Loaded on demand: it pulls in Playwright, and a server that will not
    // start because a browser is missing is worse than an export that says so.
    // An Understand a client project gets its own report, masked when Anonymize is on.
    try {
      let attachments
      try { attachments = opts.attachments?.(item.id as string) } catch { attachments = undefined }
      // The sections you left out in the report panel (user, 2026-12-03): ?skip=key,key.
      const skipRaw = String((req.query as any)?.skip ?? '')
      const skip = new Set(skipRaw.split(',').map((k) => k.trim()).filter((k) => /^[a-z]{2,20}$/.test(k)))
      let bytes: Buffer, file: string
      // The client report as HTML or Markdown too, same structure (user, 2026-12-07).
      const format = String((req.query as any)?.format ?? 'pdf')
      if (item['projectMode'] === 'client_discovery' && (format === 'html' || format === 'md')) {
        const { renderClientHtml, clientFileName } = await import('../report/clientPdf.js')
        const stamp = new Date(String(item['updatedAt'] || item['createdAt'] || 0))
        const at = Number.isNaN(stamp.getTime()) ? '' : stamp.toISOString().slice(0, 10)
        const base = clientFileName(item as never).replace(/\.pdf$/, '')
        if (format === 'md') {
          const { renderClientMarkdown } = await import('../report/clientMarkdown.js')
          return reply.header('content-type', 'text/markdown; charset=utf-8')
            .header('content-disposition', `attachment; filename="${base}.md"`).send(renderClientMarkdown(item as never, at))
        }
        return reply.header('content-type', 'text/html; charset=utf-8')
          .header('content-disposition', `attachment; filename="${base}.html"`).send(renderClientHtml(item as never, at, { attachments, skip }))
      }
      if (item['projectMode'] === 'client_discovery') {
        const { renderClientPdf, clientFileName } = await import('../report/clientPdf.js')
        bytes = await renderClientPdf(item as never, { attachments, skip })
        file = clientFileName(item as never)
      } else {
        const { renderSprintPdf, projectNameOf } = await import('../report/sprintPdf.js')
        bytes = await renderSprintPdf(item as never, { attachments, skip })
        const name = projectNameOf(item as never)
          .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'sprint'
        file = `${name}-sprint.pdf`
      }
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${file}"`)
        .send(bytes)
    } catch (err: any) {
      req.log.error({ err }, 'project pdf export failed')
      return reply.code(500).send({ error: String(err?.message ?? err) })
    }
  })

  // One output of a project as a PDF (user, 2026-12-04: download any artifact as
  // PDF, HTML or Markdown). The browser builds the artifact's HTML, the same file
  // it offers as HTML; this prints it. The page runs no script and reaches no
  // network (htmlToPdf), so the HTML it is sent cannot fetch or do anything.
  app.post('/export/html-pdf', { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = (req.body ?? {}) as Record<string, unknown>
    const html = typeof body['html'] === 'string' ? body['html'] : ''
    if (!html.trim()) return reply.code(400).send({ error: 'html required' })
    const title = String(body['title'] ?? 'PointZero export').replace(/[\r\n]+/g, ' ').slice(0, 200)
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const small = 'font-family: Arial, sans-serif; font-size: 8pt; color: #5C6670; width: 100%; padding: 0 14mm;'
    try {
      const { htmlToPdf } = await import('../report/htmlPdf.js')
      const bytes = await htmlToPdf(html, {
        title,
        subject: 'PointZero project export',
        stamp: new Date(0),
        running: {
          header: `<div style="${small}">${esc(title)}</div>`,
          footer: `<div style="${small} text-align: right;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`,
          margin: { top: '16mm', right: '14mm', bottom: '16mm', left: '14mm' },
        },
      })
      return reply.header('content-type', 'application/pdf').send(bytes)
    } catch (err: any) {
      req.log.error({ err }, 'artifact pdf export failed')
      return reply.code(500).send({ error: String(err?.message ?? err) })
    }
  })

  // A slide deck (the client proposal, user, 2026-12-07) as a PDF: one 16:9
  // landscape page per slide, each slide drawing its own footer, the brand
  // faces embedded so the text stays selectable, and bookmarks from each
  // slide's title. Printed like html-pdf: no script, no network. Only events
  // are logged, never the proposal's text.
  app.post('/export/slides-pdf', { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = (req.body ?? {}) as Record<string, unknown>
    const html = typeof body['html'] === 'string' ? body['html'] : ''
    if (!html.trim()) return reply.code(400).send({ error: 'html required' })
    const title = String(body['title'] ?? 'Proposal').replace(/[\r\n]+/g, ' ').slice(0, 200)
    const author = typeof body['author'] === 'string' ? body['author'].replace(/[\r\n]+/g, ' ').slice(0, 120) : ''
    const outline = Array.isArray(body['outline']) && body['outline'].length <= 40
      ? body['outline'].map((t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 200))
      : undefined
    try {
      const { htmlToPdf } = await import('../report/htmlPdf.js')
      const { fontFace } = await import('../report/brand.js')
      const faces = `<style>${fontFace().css}</style>`
      const withFonts = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${faces}</head>`) : faces + html
      const bytes = await htmlToPdf(withFonts, {
        title,
        subject: 'Client proposal',
        stamp: new Date(0),
        page: { widthMm: 338.67, heightMm: 190.5 },
        outline: true,
        author: author || undefined,
        outlineTitles: outline,
      })
      req.log.info({ bytes: bytes.length }, 'proposal pdf exported')
      return reply.header('content-type', 'application/pdf').send(bytes)
    } catch (err: any) {
      req.log.error({ err }, 'proposal pdf export failed')
      return reply.code(500).send({ error: String(err?.message ?? err) })
    }
  })

  app.put('/sprints/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = (req.body ?? {}) as Record<string, any>
    const missing = REQUIRED.filter((k) => !body[k])
    if (missing.length) return reply.code(400).send({ error: `${missing.join(', ')} required` })
    if (body['id'] !== (req.params as any).id) return reply.code(400).send({ error: 'id in the body does not match the URL' })
    if (body['status'] && !VALID_STATUS.has(body['status'])) return reply.code(400).send({ error: `Invalid status '${body['status']}'` })
    // Research runs and evidence written by the server survive a save from an
    // older copy of the page (merge.ts).
    return svc.upsertItem(mergeServerOwned(known(body), svc.getItem(body['id'])) as never)
  })

  app.delete('/sprints/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    if (!svc.deleteItem((req.params as any).id)) return reply.code(404).send({ error: 'not found' })
    return reply.code(204).send()
  })

  app.post('/sprints/import', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const items = (req.body as any)?.items
    if (!Array.isArray(items)) return reply.code(400).send({ error: 'items array required' })
    const valid = items.filter((it: any) => REQUIRED.every((k) => it?.[k]))
    svc.importItems(valid.map(known))
    return { imported: valid.length, skipped: items.length - valid.length }
  })

  app.post('/sprints/scout', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const scout = opts.scout?.()
    if (!scout) return reply.code(503).send({ error: 'Idea Scout is not available on this server' })
    return scout.runOnce()
  })
}
