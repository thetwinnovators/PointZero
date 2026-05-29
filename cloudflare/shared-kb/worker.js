// Cloudflare Worker — FlowAgent Shared KB + Connections sync
// Setup: wrangler d1 create flowagent-shared-kb → copy DB_ID to wrangler.toml
//        wrangler secret put SHARED_SECRET
//        wrangler deploy

const TABLES = ['topics', 'documents', 'manual_content', 'memory_entries', 'briefs']

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const sig = req.headers.get('x-sig')
    const ts  = req.headers.get('x-ts')
    if (!sig || !ts || Math.abs(Date.now() - Number(ts)) > 60_000) {
      return new Response('bad auth', { status: 401 })
    }
    const body = req.method === 'POST' ? await req.text() : ''
    const expected = await hmac(env.SHARED_SECRET, body + ts)
    if (sig !== expected) return new Response('bad sig', { status: 401 })

    if (url.pathname === '/pull' && req.method === 'GET') {
      const since = Number(url.searchParams.get('since') || 0)
      const out = {}
      for (const t of TABLES) {
        const { results } = await env.DB.prepare(
          `SELECT id, instance, data, updated_at, deleted FROM ${t} WHERE updated_at > ?`
        ).bind(since).all()
        out[t] = results
      }
      return Response.json({ records: out, serverTime: Date.now() })
    }

    if (url.pathname === '/push' && req.method === 'POST') {
      const { records } = JSON.parse(body)
      const now = Date.now()
      const stmts = []
      for (const t of TABLES) {
        for (const r of (records[t] || [])) {
          stmts.push(env.DB.prepare(
            `INSERT INTO ${t} (id, instance, data, updated_at, deleted) VALUES (?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET
               instance=excluded.instance, data=excluded.data,
               updated_at=excluded.updated_at, deleted=excluded.deleted
             WHERE excluded.updated_at > ${t}.updated_at`
          ).bind(r.id, r.instance, JSON.stringify(r.data), r.updated_at || now, r.deleted ? 1 : 0))
        }
      }
      if (stmts.length) await env.DB.batch(stmts)
      return Response.json({ ok: true, serverTime: now })
    }

    if (url.pathname === '/health') return Response.json({ ok: true })

    return new Response('not found', { status: 404 })
  }
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('')
}
