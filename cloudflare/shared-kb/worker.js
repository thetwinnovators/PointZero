// cloudflare/shared-kb/worker.js
// FlowAgent Shared KB Worker v2 — single shared_records table, HMAC-signed, rate-limited
//
// External API (pinned to existing sharedSync.js client):
//   GET  /health                             → { ok, version, serverTime }
//   GET  /pull?since=<ms>    x-sig x-ts      → { records: { topics, documents, … }, serverTime }
//   POST /push               x-sig x-ts      → { ok, serverTime, written }
//
// Auth: HMAC-SHA256 over (requestBody + x-ts), window ±5 min
// CF secret: SHARE_SECRET  (set via: wrangler secret put SHARE_SECRET)

const TABLES        = ['topics', 'documents', 'manual_content', 'memory_entries', 'briefs']
const MAX_ROW_BYTES = 256 * 1024   // silently drop rows larger than 256 KB
const MAX_PULL_ROWS = 5_000        // cap pull response at 5 000 rows
const RATE_LIMIT    = 240          // requests per instance per minute

// ─── CORS ──────────────────────────────────────────────────────────────────────

const CORS_HEADERS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-sig, x-ts, x-instance',
  'Access-Control-Max-Age':       '86400',
}

function withCors(response) {
  const r = new Response(response.body, response)
  for (const [k, v] of Object.entries(CORS_HEADERS)) r.headers.set(k, v)
  return r
}

function corsJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  })
}

// ─── HMAC ──────────────────────────────────────────────────────────────────────

async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  )
  const buf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

async function verifyRequest(req, body, secret) {
  const sig = req.headers.get('x-sig')
  const ts  = req.headers.get('x-ts')
  if (!sig || !ts) return false
  if (Math.abs(Date.now() - Number(ts)) > 5 * 60_000) return false  // ±5 min replay window
  const expected = await hmacHex(secret, body + ts)
  return sig === expected
}

// ─── Rate limit ────────────────────────────────────────────────────────────────

async function checkRateLimit(db, instance) {
  const bucket = Math.floor(Date.now() / 60_000)
  try {
    const row = await db.prepare(
      `INSERT INTO rate_buckets (instance, minute_bucket, count)
       VALUES (?, ?, 1)
       ON CONFLICT (instance, minute_bucket)
       DO UPDATE SET count = count + 1
       RETURNING count`
    ).bind(instance, bucket).first()
    return (row?.count ?? 1) <= RATE_LIMIT
  } catch {
    return true  // fail open — if rate_buckets table is missing, allow the request
  }
}

// ─── Worker ────────────────────────────────────────────────────────────────────

export default {
  async fetch(req, env) {
    const url  = new URL(req.url)
    const body = req.method === 'POST' ? await req.text() : ''

    // Handle CORS preflight
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    // /health — unauthenticated
    if (url.pathname === '/health') {
      return corsJson({ ok: true, version: '1.0.0', serverTime: Date.now() })
    }

    // Require SHARE_SECRET
    if (!env.SHARE_SECRET) {
      return new Response('worker misconfigured: SHARE_SECRET not set', { status: 500, headers: CORS_HEADERS })
    }

    // Verify HMAC signature
    const authed = await verifyRequest(req, body, env.SHARE_SECRET)
    if (!authed) return new Response('bad auth', { status: 401, headers: CORS_HEADERS })

    // Rate limit per instance
    const instance = req.headers.get('x-instance') || 'unknown'
    const allowed  = await checkRateLimit(env.DB, instance)
    if (!allowed) return new Response('rate limit exceeded', { status: 429, headers: CORS_HEADERS })

    // ── GET /pull?since=<ms> ─────────────────────────────────────────────────
    if (url.pathname === '/pull' && req.method === 'GET') {
      const since = Number(url.searchParams.get('since') || 0)

      const { results } = await env.DB.prepare(
        `SELECT table_name, id, instance, data, updated_at, deleted
         FROM shared_records
         WHERE updated_at > ?
         ORDER BY updated_at ASC
         LIMIT ?`
      ).bind(since, MAX_PULL_ROWS).all()

      // Reconstruct the per-table shape the client expects
      const records = {}
      for (const t of TABLES) records[t] = []
      for (const row of results) {
        if (TABLES.includes(row.table_name)) {
          records[row.table_name].push({
            id:         row.id,
            instance:   row.instance,
            data:       row.data,   // still serialised JSON string; client parses it
            updated_at: row.updated_at,
            deleted:    row.deleted,
          })
        }
      }

      return corsJson({ records, serverTime: Date.now() })
    }

    // ── POST /heartbeat ──────────────────────────────────────────────────────
    if (url.pathname === '/heartbeat' && req.method === 'POST') {
      let parsed = {}
      try { parsed = JSON.parse(body) } catch {}
      const now = Date.now()
      try {
        await env.DB.prepare(
          `INSERT INTO presence (instance, last_seen, label)
           VALUES (?, ?, ?)
           ON CONFLICT (instance)
           DO UPDATE SET last_seen = excluded.last_seen,
                         label     = excluded.label`
        ).bind(instance, now, parsed.label ?? instance).run()
      } catch {
        // If the presence table doesn't exist yet (migration pending), fail silently
      }
      return corsJson({ ok: true, serverTime: now })
    }

    // ── GET /presence ─────────────────────────────────────────────────────────
    if (url.pathname === '/presence' && req.method === 'GET') {
      try {
        const { results } = await env.DB.prepare(
          `SELECT instance, last_seen, label FROM presence ORDER BY last_seen DESC`
        ).all()
        return corsJson({ peers: results, serverTime: Date.now() })
      } catch {
        // Presence table not yet migrated — return empty safely
        return corsJson({ peers: [], serverTime: Date.now() })
      }
    }

    // ── POST /push ────────────────────────────────────────────────────────────
    if (url.pathname === '/push' && req.method === 'POST') {
      let parsed
      try { parsed = JSON.parse(body) }
      catch { return new Response('bad json', { status: 400 }) }

      const now   = Date.now()
      const stmts = []

      for (const table of TABLES) {
        for (const r of (parsed.records?.[table] ?? [])) {
          if (!r.id) continue

          const serialised = JSON.stringify(r.data ?? r)
          if (serialised.length > MAX_ROW_BYTES) continue  // silently skip oversized rows

          stmts.push(env.DB.prepare(
            `INSERT INTO shared_records (table_name, id, instance, data, updated_at, deleted)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (table_name, id)
             DO UPDATE SET
               instance   = excluded.instance,
               data       = excluded.data,
               updated_at = excluded.updated_at,
               deleted    = excluded.deleted
             WHERE excluded.updated_at >= shared_records.updated_at`
          ).bind(
            table,
            r.id,
            r.instance || instance,
            serialised,
            r.updated_at || now,
            r.deleted ? 1 : 0
          ))
        }
      }

      // D1 batch limit is 100 statements — chunk if needed
      for (let i = 0; i < stmts.length; i += 100) {
        await env.DB.batch(stmts.slice(i, i + 100))
      }

      return corsJson({ ok: true, serverTime: now, written: stmts.length })
    }

    return new Response('not found', { status: 404, headers: CORS_HEADERS })
  }
}
