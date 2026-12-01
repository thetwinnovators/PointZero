// The sprint PDF is rendered by a headless browser on the server, from text
// the model and the user wrote. That text must stay text: it cannot add
// markup or attributes, and the render page runs no script and reaches no
// network, whatever ends up in the HTML.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { renderSprintHtml, type SprintItem } from '../sprintPdf.js'
import { htmlToPdf } from '../htmlPdf.js'

const ATTACK = `"><img src=x onerror="alert(1)"><script>alert(2)</script>' onload='x`

describe('sprint text cannot become markup', () => {
  it('quotes and angle brackets are escaped, numbers included', () => {
    const item = {
      id: 'x', title: ATTACK, problemStatement: ATTACK, conceptTitle: ATTACK, shortSummary: ATTACK, verdict: 'VALIDATE',
      stage3: [{ id: 's1', title: ATTACK, pitch: ATTACK, addressesPainIds: ['p1'] }],
      stage2: [{ id: 'p1', title: ATTACK, description: ATTACK, severity: ATTACK }],
      stage4: [{ name: ATTACK, weightPct: 20, modelScore: ATTACK, userScore: ATTACK }],
      stage5: { pillars: { Desirability: { score: 7, weight: 25 } } },
    } as unknown as SprintItem
    const html = renderSprintHtml(item, '2026-11-01')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('<script>alert')
    expect(html).not.toMatch(/"\s*onerror=/)
    expect(html).not.toMatch(/'\s*onload=/)
    expect(html).toContain('&quot;&gt;&lt;img')
  })
})

describe('the render page', () => {
  let server: Server
  let hits: string[]
  let base: string
  beforeAll(async () => {
    hits = []
    server = createServer((req, res) => { hits.push(req.url ?? ''); res.end('ok') })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => new Promise<void>((r) => server.close(() => r())))

  it('makes no network request and runs no script', async () => {
    const html = `<!doctype html><html><head>
      <link rel="stylesheet" href="${base}/css">
      </head><body><section class="sheet"><p>Hello</p>
      <img src="${base}/img">
      <script>fetch('${base}/script-fetch'); document.title = 'ran'</script>
      <svg><image href="${base}/svg-image"/></svg>
      </section></body></html>`
    const pdf = await htmlToPdf(html, { title: 't', stamp: new Date('2026-11-01') })
    expect(pdf.length).toBeGreaterThan(500)
    expect(hits).toEqual([])
  }, 60_000)
})
