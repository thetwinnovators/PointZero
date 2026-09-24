// daemon/src/flow-academy/routes.ts
//
// One route, and it takes its data in the request.
//
// Every other exporter here reads from a table the daemon owns. Flow Academy
// courses live in the browser's localStorage and the daemon has never seen
// them, so the lesson is posted in rather than looked up. That is the whole
// reason this is a POST: there is no `:id` to GET, because there is no row.
//
// Nothing is stored. The body is rendered and dropped — a lesson that arrives
// here to be turned into a PDF has not thereby been filed with the daemon, and
// a user who exports one has not moved their course out of their browser.

import type { FastifyInstance } from 'fastify'

export function registerFlowAcademyRoutes(
  app: FastifyInstance,
  requireAuth: (req: any, reply: any) => boolean,
): void {
  /**
   * A lesson as a PDF, in the same design as the repository report and the
   * innovation sprint.
   *
   * Playwright is imported at call time rather than at module scope: it pulls
   * in a browser, and a daemon that will not start because one is missing is
   * worse than an export that fails with a message saying which.
   */
  app.post('/flow-academy/lesson/export-pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const body = req.body as { course?: unknown; lesson?: unknown } | undefined
    const course = body?.course
    const lesson = body?.lesson
    if (!course || typeof course !== 'object' || !lesson || typeof lesson !== 'object') {
      return reply.code(400).send({ error: 'course and lesson objects are required' })
    }

    const { renderLessonPdf } = await import('./report/lessonPdf.js')
    try {
      const bytes = await renderLessonPdf({ course, lesson } as never)
      const slug = (s: unknown): string => String(s ?? '')
        .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()
      const name = [slug((course as any).title), slug((lesson as any).title)]
        .filter(Boolean).join('-').slice(0, 80) || 'lesson'
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${name}.pdf"`)
        .send(bytes)
    } catch (err: any) {
      req.log.error({ err }, 'flow-academy lesson pdf export failed')
      return reply.code(500).send({ error: String(err?.message ?? err) })
    }
  })

  /**
   * A whole course as a lesson plan — every lesson, no quizzes.
   *
   * A separate route rather than a flag on the one above, because it is a
   * different document: the lesson export is one lesson with its quiz and
   * answer key, this is the material without either.
   */
  app.post('/flow-academy/course/export-pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const course = (req.body as { course?: unknown } | undefined)?.course
    if (!course || typeof course !== 'object') {
      return reply.code(400).send({ error: 'a course object is required' })
    }
    if (!Array.isArray((course as any).lessons) || (course as any).lessons.length === 0) {
      return reply.code(400).send({ error: 'the course has no lessons to print' })
    }

    const { renderCoursePdf } = await import('./report/coursePdf.js')
    try {
      const bytes = await renderCoursePdf(course as never)
      const name = String((course as any).title ?? '')
        .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 70)
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${name || 'course'}-lesson-plan.pdf"`)
        .send(bytes)
    } catch (err: any) {
      req.log.error({ err }, 'flow-academy course pdf export failed')
      return reply.code(500).send({ error: String(err?.message ?? err) })
    }
  })
}
